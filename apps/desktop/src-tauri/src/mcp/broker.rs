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
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader, Interest},
    net::{UnixListener, UnixStream},
    sync::{oneshot, Semaphore},
    task::JoinSet,
    time::Instant,
};
use tokio_util::sync::CancellationToken;

const ACCEPT_RETRY_MIN: Duration = Duration::from_millis(100);
const ACCEPT_RETRY_MAX: Duration = Duration::from_secs(5);
const ACCEPT_LOG_EVERY: Duration = Duration::from_secs(60);
/// How often a request whose client stopped sending checks whether the client closed its socket.
const PEER_PROBE: Duration = Duration::from_millis(50);

/// Paces retries after failed accepts: the wait doubles up to a cap and
/// resets on success. A failure streak logs its first failure, then at most
/// once per `ACCEPT_LOG_EVERY`.
#[derive(Default)]
struct AcceptBackoff {
    wait: Option<Duration>,
    failures: u64,
    unlogged: u64,
    logged_at: Option<Instant>,
}
struct AcceptFailure {
    wait: Duration,
    /// `Some(failures not logged since the last log line)` when this failure should be logged.
    log: Option<u64>,
}
impl AcceptBackoff {
    fn failed(&mut self, now: Instant) -> AcceptFailure {
        let wait = self
            .wait
            .map_or(ACCEPT_RETRY_MIN, |wait| (wait * 2).min(ACCEPT_RETRY_MAX));
        self.wait = Some(wait);
        self.failures += 1;
        let due = self
            .logged_at
            .is_none_or(|at| now.duration_since(at) >= ACCEPT_LOG_EVERY);
        let log = if due {
            self.logged_at = Some(now);
            Some(std::mem::take(&mut self.unlogged))
        } else {
            self.unlogged += 1;
            None
        };
        AcceptFailure { wait, log }
    }
    /// Returns the length of the failure streak this success ended, if any.
    fn succeeded(&mut self) -> Option<u64> {
        let failures = std::mem::take(self).failures;
        (failures > 0).then_some(failures)
    }
}

/// Whether the client fully closed its socket (not just its write side).
async fn peer_closed(stream: &UnixStream) -> bool {
    match tokio::time::timeout(Duration::ZERO, stream.ready(Interest::WRITABLE)).await {
        Ok(Ok(ready)) => ready.is_write_closed(),
        Ok(Err(_)) => true,
        Err(_) => false,
    }
}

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
    /// descriptors, an aborted connection) is retried with backoff and
    /// rate-limited logging, so the listener never stops while Settings still
    /// shows it on.
    async fn accept_loop<A: Acceptor>(self: &Arc<Self>, listener: &A, stopped: CancellationToken) {
        let mut jobs = JoinSet::new();
        let mut backoff = AcceptBackoff::default();
        loop {
            tokio::select! {
                _ = stopped.cancelled() => break,
                _ = jobs.join_next(), if !jobs.is_empty() => {},
                connection = listener.accept() => {
                    let mut stream = match connection {
                        Ok(stream) => {
                            if let Some(failures) = backoff.succeeded() {
                                log::info!("Local MCP accepts again after {failures} failed attempts");
                            }
                            stream
                        }
                        Err(error) => {
                            let failure = backoff.failed(Instant::now());
                            match failure.log {
                                Some(0) => log::warn!("Local MCP accept failed: {error}"),
                                Some(unlogged) => log::warn!("Local MCP accept failed: {error} ({unlogged} more failures not logged)"),
                                None => {}
                            }
                            tokio::select! {
                                _ = stopped.cancelled() => break,
                                _ = tokio::time::sleep(failure.wait) => {},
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
                    // The client is gone on a read error or once its socket is
                    // fully closed: drop the request so it frees its slot. End
                    // of input alone (a closed write side) or extra bytes still
                    // get the reply.
                    let stream = reader.get_ref();
                    let mut extra = [0u8; 1];
                    let mut reading = true;
                    let mut probe = tokio::time::interval(PEER_PROBE);
                    let dispatching = tokio::time::timeout_at(deadline, self.dispatch(request));
                    tokio::pin!(dispatching);
                    loop {
                        tokio::select! {
                            reply = &mut dispatching => break reply.unwrap_or_else(|_| ReadReply::error(ErrorCode::Timeout, "Stagistic did not respond in time.")),
                            readable = stream.readable(), if reading => {
                                if readable.is_err() {
                                    return Ok(());
                                }
                                match stream.try_read(&mut extra) {
                                    Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {}
                                    Err(_) => return Ok(()),
                                    Ok(_) => reading = false,
                                }
                            },
                            _ = probe.tick(), if !reading => {
                                if peer_closed(stream).await {
                                    return Ok(());
                                }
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

    #[test]
    fn accept_backoff_grows_to_a_cap_and_resets_on_success() {
        let start = Instant::now();
        let mut backoff = AcceptBackoff::default();
        let waits: Vec<_> = (0..8)
            .map(|_| backoff.failed(start).wait.as_millis())
            .collect();
        assert_eq!(waits, [100, 200, 400, 800, 1600, 3200, 5000, 5000]);
        assert_eq!(backoff.succeeded(), Some(8));
        assert_eq!(backoff.succeeded(), None);
        assert_eq!(backoff.failed(start).wait, ACCEPT_RETRY_MIN);
    }

    #[test]
    fn accept_backoff_logs_the_first_failure_then_once_per_interval() {
        let start = Instant::now();
        let mut backoff = AcceptBackoff::default();
        assert_eq!(backoff.failed(start).log, Some(0));
        assert_eq!(backoff.failed(start + Duration::from_secs(1)).log, None);
        assert_eq!(backoff.failed(start + Duration::from_secs(30)).log, None);
        assert_eq!(backoff.failed(start + ACCEPT_LOG_EVERY).log, Some(2));
        assert_eq!(backoff.failed(start + ACCEPT_LOG_EVERY).log, None);
        backoff.succeeded();
        assert_eq!(backoff.failed(start + ACCEPT_LOG_EVERY).log, Some(0));
    }
}
