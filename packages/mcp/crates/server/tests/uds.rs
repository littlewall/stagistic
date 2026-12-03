use stagistic_mcp::transport::call_local;
use stagistic_mcp_protocol::{parse_request, ErrorCode, ReadReply};
use std::os::unix::fs::PermissionsExt;
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::UnixListener,
};

#[tokio::test]
async fn refuses_endpoint_with_public_directory_before_accepting_a_reply() {
    let directory = tempfile::tempdir().unwrap();
    std::fs::set_permissions(directory.path(), std::fs::Permissions::from_mode(0o755)).unwrap();
    let path = directory.path().join("run.sock");
    let listener = UnixListener::bind(&path).unwrap();
    std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600)).unwrap();
    let fake = tokio::spawn(async move {
        let (mut stream, _) = listener.accept().await.unwrap();
        let mut data = [0u8; 4096];
        let _ = stream.read(&mut data).await;
        let reply = ReadReply::error(ErrorCode::NotFound, "untrusted responder");
        let line = serde_json::to_string(&reply).unwrap() + "\n";
        let _ = stream.write_all(line.as_bytes()).await;
    });
    let request = parse_request(
        br#"{"protocol_version":1,"operation":{"tool":"list_scripts","arguments":{}}}"#,
    )
    .unwrap();
    let reply = call_local(&[path], &request).await;
    fake.abort();
    assert!(matches!(
        reply,
        ReadReply::Failure {
            error: stagistic_mcp_protocol::McpReadError {
                code: ErrorCode::InternalError,
                ..
            },
            ..
        }
    ));
}

fn private_dir() -> tempfile::TempDir {
    let directory = tempfile::tempdir().unwrap();
    std::fs::set_permissions(directory.path(), std::fs::Permissions::from_mode(0o700)).unwrap();
    directory
}

fn success() -> ReadReply {
    ReadReply::Success {
        ok: true,
        page: stagistic_mcp_protocol::ReadPage {
            format: "metadata".into(),
            scope: serde_json::json!({"kind":"library"}),
            revision: "r".into(),
            items: vec![],
            next_cursor: None,
            incomplete: false,
        },
    }
}

fn serve_one(path: &std::path::Path) -> tokio::task::JoinHandle<()> {
    let listener = UnixListener::bind(path).unwrap();
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600)).unwrap();
    tokio::spawn(async move {
        let (mut stream, _) = listener.accept().await.unwrap();
        let mut data = [0u8; 4096];
        let _ = stream.read(&mut data).await;
        let line = serde_json::to_string(&success()).unwrap() + "\n";
        let _ = stream.write_all(line.as_bytes()).await;
    })
}

fn request() -> stagistic_mcp_protocol::LocalRequest {
    parse_request(br#"{"protocol_version":1,"operation":{"tool":"list_scripts","arguments":{}}}"#)
        .unwrap()
}

#[tokio::test]
async fn finds_the_socket_at_the_second_path_when_the_first_is_missing() {
    let missing = tempfile::tempdir().unwrap().path().join("run.sock");
    let directory = private_dir();
    let second = directory.path().join("run.sock");
    let server = serve_one(&second);
    let reply = call_local(&[missing, second], &request()).await;
    server.abort();
    assert!(matches!(reply, ReadReply::Success { .. }), "{reply:?}");
}

#[tokio::test]
async fn finds_the_socket_at_the_second_path_when_the_first_is_unsafe() {
    let unsafe_dir = tempfile::tempdir().unwrap();
    std::fs::set_permissions(unsafe_dir.path(), std::fs::Permissions::from_mode(0o755)).unwrap();
    let first = unsafe_dir.path().join("run.sock");
    let squatter = UnixListener::bind(&first).unwrap();
    std::fs::set_permissions(&first, std::fs::Permissions::from_mode(0o600)).unwrap();
    let directory = private_dir();
    let second = directory.path().join("run.sock");
    let server = serve_one(&second);
    let reply = call_local(&[first, second], &request()).await;
    server.abort();
    drop(squatter);
    assert!(matches!(reply, ReadReply::Success { .. }), "{reply:?}");
}

#[tokio::test]
async fn prefers_the_first_path_when_both_work() {
    let first_dir = private_dir();
    let first = first_dir.path().join("run.sock");
    let server = serve_one(&first);
    let second_dir = private_dir();
    let second = second_dir.path().join("run.sock");
    let other = UnixListener::bind(&second).unwrap();
    std::fs::set_permissions(&second, std::fs::Permissions::from_mode(0o600)).unwrap();
    let reply = call_local(&[first, second], &request()).await;
    server.abort();
    drop(other);
    assert!(matches!(reply, ReadReply::Success { .. }), "{reply:?}");
}
