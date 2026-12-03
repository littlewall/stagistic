use super::endpoint::open_endpoint;
use stagistic_mcp_protocol::{
    parse_request, ErrorCode, LocalRequest, ReadReply, UiReply, UiRequest, MAX_ACTIVE, REPLY_BYTES,
    REQUEST_BYTES,
};
use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    time::Duration,
};
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    net::{UnixListener, UnixStream},
    sync::{oneshot, Semaphore},
    task::JoinSet,
};
use tokio_util::sync::CancellationToken;

const ACCEPT_RETRY: Duration = Duration::from_millis(100);

/// Source of incoming connections; a seam so tests can inject accept failures.
trait Acceptor {
    fn accept(&self) -> impl std::future::Future<Output = std::io::Result<UnixStream>> + Send;
}
impl Acceptor for UnixListener {
    async fn accept(&self) -> std::io::Result<UnixStream> {
        UnixListener::accept(self).await.map(|(stream, _)| stream)
    }
}

type UiDispatch = dyn Fn(UiRequest) -> Result<(), ()> + Send + Sync;
type Pending = HashMap<String, (String, oneshot::Sender<ReadReply>)>;
type Running = Option<(CancellationToken, tokio::task::JoinHandle<()>)>;

pub struct McpBroker {
    paths: Vec<PathBuf>,
    ui: Arc<UiDispatch>,
    enabled: AtomicBool,
    generation: Mutex<Option<String>>,
    pending: Mutex<Pending>,
    running: tokio::sync::Mutex<Running>,
    permits: Arc<Semaphore>,
}
struct PendingGuard {
    broker: Arc<McpBroker>,
    id: String,
}
impl Drop for PendingGuard {
    fn drop(&mut self) {
        self.broker.pending.lock().unwrap().remove(&self.id);
    }
}
impl McpBroker {
    pub fn new(path: PathBuf, ui: Arc<UiDispatch>) -> Arc<Self> {
        Self::with_candidates(vec![path], ui)
    }
    /// `paths` are tried in order; a later one is bound only when an earlier
    /// folder is unusable (wrong owner or mode, or cannot be created).
    pub fn with_candidates(paths: Vec<PathBuf>, ui: Arc<UiDispatch>) -> Arc<Self> {
        Arc::new(Self {
            paths,
            ui,
            enabled: AtomicBool::new(false),
            generation: Mutex::new(None),
            pending: Mutex::new(HashMap::new()),
            running: tokio::sync::Mutex::new(None),
            permits: Arc::new(Semaphore::new(MAX_ACTIVE)),
        })
    }
    pub fn enabled(&self) -> bool {
        self.enabled.load(Ordering::SeqCst)
    }
    pub fn ready(&self) -> bool {
        self.generation.lock().unwrap().is_some()
    }

    pub async fn enable(self: &Arc<Self>) -> Result<(), String> {
        let mut running = self.running.lock().await;
        if running.is_some() {
            return Ok(());
        }
        let mut opened = None;
        for path in &self.paths {
            match open_endpoint(path).await {
                Ok(endpoint) => {
                    opened = Some(endpoint);
                    break;
                }
                // Unusable location (e.g. a folder another user created): try the next one.
                Err(error) if error.kind() == std::io::ErrorKind::PermissionDenied => {
                    log::warn!("Local MCP endpoint {} is unusable: {error}", path.display());
                }
                // Anything else (another instance running, ...) must not move the endpoint.
                Err(_) => break,
            }
        }
        let endpoint = opened.ok_or("Local MCP endpoint could not be opened.")?;
        let cancel = CancellationToken::new();
        let stopped = cancel.clone();
        let broker = self.clone();
        self.enabled.store(true, Ordering::SeqCst);
        let task = tokio::spawn(async move {
            broker.accept_loop(&endpoint.listener, stopped).await;
            drop(endpoint);
        });
        *running = Some((cancel, task));
        Ok(())
    }
    /// Serves connections until `stopped`. A failed accept (out of file
    /// descriptors, an aborted connection) is logged and retried, so the
    /// listener never stops while Settings still shows it on.
    async fn accept_loop<A: Acceptor>(self: &Arc<Self>, listener: &A, stopped: CancellationToken) {
        let mut jobs = JoinSet::new();
        loop {
            tokio::select! {
                _ = stopped.cancelled() => break,
                _ = jobs.join_next(), if !jobs.is_empty() => {},
                connection = listener.accept() => {
                    let mut stream = match connection {
                        Ok(stream) => stream,
                        Err(error) => {
                            log::warn!("Local MCP accept failed: {error}");
                            tokio::select! {
                                _ = stopped.cancelled() => break,
                                _ = tokio::time::sleep(ACCEPT_RETRY) => {},
                            }
                            continue;
                        }
                    };
                    let permit = match self.permits.clone().try_acquire_owned() {
                        Ok(permit) => permit,
                        Err(_) => {
                            let data = serde_json::to_string(&ReadReply::error(ErrorCode::Busy, "Local MCP is busy.")).unwrap() + "\n";
                            let _ = tokio::time::timeout(Duration::from_millis(100), stream.write_all(data.as_bytes())).await;
                            continue;
                        }
                    };
                    let broker = self.clone();
                    jobs.spawn(async move {
                        let _permit = permit;
                        let _ = tokio::time::timeout(Duration::from_secs(11), broker.serve_connection(stream)).await;
                    });
                }
            }
        }
        jobs.abort_all();
        while jobs.join_next().await.is_some() {}
    }
    pub async fn disable(&self) {
        let mut running = self.running.lock().await;
        self.enabled.store(false, Ordering::SeqCst);
        self.pending.lock().unwrap().clear();
        if let Some((cancel, task)) = running.take() {
            cancel.cancel();
            let _ = task.await;
        }
    }
    pub fn attach(&self) -> String {
        let mut current = self.generation.lock().unwrap();
        let generation = uuid::Uuid::new_v4().to_string();
        self.pending.lock().unwrap().clear();
        *current = Some(generation.clone());
        generation
    }
    pub fn detach(&self, generation: &str) {
        let mut current = self.generation.lock().unwrap();
        if current.as_deref() == Some(generation) {
            *current = None;
            self.pending.lock().unwrap().clear();
        }
    }
    pub fn invalidate(&self) {
        let mut current = self.generation.lock().unwrap();
        *current = None;
        self.pending.lock().unwrap().clear();
    }
    pub fn submit_reply(&self, reply: UiReply) -> Result<(), String> {
        if !self.enabled() {
            return Err("Integration disabled".into());
        }
        if serde_json::to_vec(&reply.reply).map_or(true, |bytes| bytes.len() > REPLY_BYTES) {
            return Err("Invalid reply".into());
        }
        let valid = match &reply.reply {
            ReadReply::Success { ok, .. } => *ok,
            ReadReply::Failure { ok, .. } => !ok,
        };
        if !valid {
            return Err("Invalid reply".into());
        }
        let current = self.generation.lock().unwrap();
        if current.as_deref() != Some(&reply.generation) {
            return Err("Expired generation".into());
        }
        let mut pending = self.pending.lock().unwrap();
        if pending
            .get(&reply.request_id)
            .is_none_or(|(generation, _)| generation != &reply.generation)
        {
            return Err("Unknown request".into());
        }
        if let Some((_, sender)) = pending.remove(&reply.request_id) {
            let _ = sender.send(reply.reply);
        }
        Ok(())
    }
    pub async fn dispatch(self: &Arc<Self>, request: LocalRequest) -> ReadReply {
        if !self.enabled() {
            return ReadReply::error(
                ErrorCode::IntegrationDisabled,
                "Enable local MCP access in Stagistic.",
            );
        }
        let bytes = serde_json::to_vec(&request).unwrap_or_default();
        if parse_request(&bytes).is_err() {
            return ReadReply::error(ErrorCode::InvalidArgument, "Invalid read request.");
        }
        let id = uuid::Uuid::new_v4().to_string();
        let (sender, receiver) = oneshot::channel();
        let generation = {
            let current = self.generation.lock().unwrap();
            let Some(generation) = current.clone() else {
                return ReadReply::error(
                    ErrorCode::AppNotReady,
                    "Stagistic is starting or reloading.",
                );
            };
            let mut pending = self.pending.lock().unwrap();
            if !self.enabled() {
                return ReadReply::error(
                    ErrorCode::IntegrationDisabled,
                    "Local MCP access is disabled.",
                );
            }
            if pending.len() >= MAX_ACTIVE {
                return ReadReply::error(ErrorCode::Busy, "Local MCP is busy.");
            }
            pending.insert(id.clone(), (generation.clone(), sender));
            generation
        };
        let _guard = PendingGuard {
            broker: self.clone(),
            id: id.clone(),
        };
        if (self.ui)(UiRequest {
            generation,
            request_id: id,
            request,
        })
        .is_err()
        {
            return ReadReply::error(ErrorCode::AppNotReady, "Stagistic is not ready.");
        }
        match tokio::time::timeout(Duration::from_secs(10), receiver).await {
            Ok(Ok(reply)) => reply,
            Ok(Err(_)) => ReadReply::error(
                ErrorCode::AppNotReady,
                "Stagistic disconnected or reloaded.",
            ),
            Err(_) => ReadReply::error(ErrorCode::Timeout, "Stagistic did not respond in time."),
        }
    }
    async fn serve_connection(self: Arc<Self>, stream: UnixStream) -> std::io::Result<()> {
        let deadline = tokio::time::Instant::now() + Duration::from_secs(10);
        let mut reader = BufReader::new(stream);
        let mut frame = Vec::new();
        let framed = tokio::time::timeout_at(
            deadline,
            (&mut reader)
                .take((REQUEST_BYTES + 2) as u64)
                .read_until(b'\n', &mut frame),
        )
        .await;
        if framed.is_err() {
            let data = serde_json::to_string(&ReadReply::error(
                ErrorCode::Timeout,
                "Local MCP request timed out.",
            ))
            .unwrap()
                + "\n";
            return reader.get_mut().write_all(data.as_bytes()).await;
        }
        framed.unwrap()?;
        let reply = if frame.last() != Some(&b'\n') {
            ReadReply::error(ErrorCode::InvalidArgument, "Incomplete request.")
        } else {
            frame.pop();
            match parse_request(&frame) {
                Ok(request) => {
                    // Only a read error means the client is gone. End of input
                    // (a closed write side) or extra bytes still get the reply.
                    let mut extra = [0u8; 1];
                    let mut watching = true;
                    let dispatching = tokio::time::timeout_at(deadline, self.dispatch(request));
                    tokio::pin!(dispatching);
                    loop {
                        tokio::select! {
                            reply = &mut dispatching => break reply.unwrap_or_else(|_| ReadReply::error(ErrorCode::Timeout, "Stagistic did not respond in time.")),
                            read = reader.read(&mut extra), if watching => match read {
                                Err(_) => return Ok(()),
                                Ok(_) => watching = false,
                            },
                        }
                    }
                }
                Err(code) => ReadReply::error(
                    if code == "VERSION_MISMATCH" {
                        ErrorCode::VersionMismatch
                    } else {
                        ErrorCode::InvalidArgument
                    },
                    "Invalid local MCP request.",
                ),
            }
        };
        let mut data = serde_json::to_vec(&reply)?;
        data.push(b'\n');
        reader.get_mut().write_all(&data).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::VecDeque;

    struct Scripted(Mutex<VecDeque<std::io::Result<UnixStream>>>);
    impl Acceptor for Scripted {
        async fn accept(&self) -> std::io::Result<UnixStream> {
            let next = self.0.lock().unwrap().pop_front();
            match next {
                Some(next) => next,
                None => std::future::pending().await,
            }
        }
    }

    #[tokio::test]
    async fn keeps_serving_after_a_failed_accept() {
        let (client, server) = UnixStream::pair().unwrap();
        let acceptor = Scripted(Mutex::new(VecDeque::from([
            Err(std::io::Error::other("too many open files")),
            Ok(server),
        ])));
        let broker = McpBroker::new(PathBuf::from("/unused"), Arc::new(|_| Ok(())));
        let stopped = CancellationToken::new();
        let looping = {
            let (broker, stopped) = (broker.clone(), stopped.clone());
            tokio::spawn(async move { broker.accept_loop(&acceptor, stopped).await })
        };
        let mut client = BufReader::new(client);
        client
            .write_all(
                br#"{"protocol_version":1,"operation":{"tool":"list_scripts","arguments":{}}}"#,
            )
            .await
            .unwrap();
        client.write_all(b"\n").await.unwrap();
        let mut line = String::new();
        tokio::time::timeout(Duration::from_secs(3), client.read_line(&mut line))
            .await
            .expect("no reply after the failed accept")
            .unwrap();
        assert!(line.contains("INTEGRATION_DISABLED"), "{line}");
        stopped.cancel();
        looping.await.unwrap();
    }
}
