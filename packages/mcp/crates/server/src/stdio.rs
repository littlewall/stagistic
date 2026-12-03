use futures::{SinkExt, StreamExt};
use rmcp::{
    service::{RxJsonRpcMessage, TxJsonRpcMessage},
    transport::{async_rw::JsonRpcMessageCodec, Transport},
    RoleServer,
};
use stagistic_mcp_protocol::MCP_BYTES;
use std::{io, sync::Arc};
use tokio::{
    io::{Stdin, Stdout},
    sync::Mutex,
};
use tokio_util::{
    bytes::BytesMut,
    codec::{Decoder, FramedRead, FramedWrite},
};

/// Turns a malformed or oversized line into a skipped frame (`Ok(None)` item)
/// instead of an error. After an error `FramedRead` would not decode the bytes
/// it already holds until more input arrives, which could stall a valid
/// request that followed the bad line in the same read.
struct SkipBadFrames(JsonRpcMessageCodec<RxJsonRpcMessage<RoleServer>>);
impl Decoder for SkipBadFrames {
    type Item = Option<RxJsonRpcMessage<RoleServer>>;
    type Error = io::Error;
    fn decode(&mut self, buf: &mut BytesMut) -> io::Result<Option<Self::Item>> {
        Ok(match self.0.decode(buf) {
            Ok(frame) => frame.map(Some),
            Err(_) => Some(None),
        })
    }
    fn decode_eof(&mut self, buf: &mut BytesMut) -> io::Result<Option<Self::Item>> {
        Ok(match self.0.decode_eof(buf) {
            Ok(frame) => frame.map(Some),
            Err(_) => Some(None),
        })
    }
}

pub struct BoundedStdio {
    input: FramedRead<Stdin, SkipBadFrames>,
    output: Arc<Mutex<FramedWrite<Stdout, JsonRpcMessageCodec<TxJsonRpcMessage<RoleServer>>>>>,
}
impl BoundedStdio {
    pub fn new() -> Self {
        Self {
            input: FramedRead::new(
                tokio::io::stdin(),
                SkipBadFrames(JsonRpcMessageCodec::new_with_max_length(MCP_BYTES)),
            ),
            output: Arc::new(Mutex::new(FramedWrite::new(
                tokio::io::stdout(),
                JsonRpcMessageCodec::new_with_max_length(MCP_BYTES),
            ))),
        }
    }
}
impl Transport<RoleServer> for BoundedStdio {
    type Error = io::Error;
    fn send(
        &mut self,
        item: TxJsonRpcMessage<RoleServer>,
    ) -> impl std::future::Future<Output = io::Result<()>> + Send + 'static {
        let output = self.output.clone();
        async move {
            if serde_json::to_vec(&item)?.len() > MCP_BYTES {
                return Err(io::Error::new(
                    io::ErrorKind::InvalidData,
                    "MCP frame too large",
                ));
            }
            output
                .lock()
                .await
                .send(item)
                .await
                .map_err(io::Error::other)
        }
    }
    async fn receive(&mut self) -> Option<RxJsonRpcMessage<RoleServer>> {
        // A skipped frame is `Ok(None)`; only a read error or end of input ends the stream.
        loop {
            match self.input.next().await? {
                Ok(Some(message)) => return Some(message),
                Ok(None) => {}
                Err(_) => return None,
            }
        }
    }
    async fn close(&mut self) -> io::Result<()> {
        self.output
            .lock()
            .await
            .close()
            .await
            .map_err(io::Error::other)
    }
}
