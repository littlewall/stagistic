use stagistic_editor::mcp::broker::McpBroker;
use stagistic_mcp_protocol::{parse_request, ErrorCode, ReadReply, UiReply};
use std::sync::Arc;

fn private_dir() -> tempfile::TempDir {
    use std::os::unix::fs::PermissionsExt;
    let directory = tempfile::Builder::new()
        .prefix("stg-mcp-")
        .tempdir_in("/tmp")
        .unwrap();
    std::fs::set_permissions(directory.path(), std::fs::Permissions::from_mode(0o700)).unwrap();
    directory
}

#[tokio::test(start_paused = true)]
async fn bounds_concurrency_times_out_and_reuses_released_slots() {
    let dir = private_dir();
    let (send, mut receive) = tokio::sync::mpsc::unbounded_channel();
    let broker = McpBroker::new(
        dir.path().join("run.sock"),
        Arc::new(move |request| send.send(request).map_err(|_| ())),
    );
    broker.enable().await.unwrap();
    broker.attach();
    let request = parse_request(
        br#"{"protocol_version":1,"operation":{"tool":"list_scripts","arguments":{}}}"#,
    )
    .unwrap();
    let mut calls = Vec::new();
    for _ in 0..8 {
        let cloned = broker.clone();
        let request = request.clone();
        calls.push(tokio::spawn(async move { cloned.dispatch(request).await }));
    }
    for _ in 0..8 {
        receive.recv().await.unwrap();
    }
    let busy = broker.dispatch(request.clone()).await;
    assert!(matches!(
        busy,
        ReadReply::Failure {
            error: stagistic_mcp_protocol::McpReadError {
                code: ErrorCode::Busy,
                ..
            },
            ..
        }
    ));
    tokio::time::advance(std::time::Duration::from_secs(10)).await;
    for call in calls {
        assert!(matches!(
            call.await.unwrap(),
            ReadReply::Failure {
                error: stagistic_mcp_protocol::McpReadError {
                    code: ErrorCode::Timeout,
                    ..
                },
                ..
            }
        ));
    }
    let cloned = broker.clone();
    let next = tokio::spawn(async move { cloned.dispatch(request).await });
    let ui = receive.recv().await.unwrap();
    broker
        .submit_reply(UiReply {
            generation: ui.generation,
            request_id: ui.request_id,
            reply: ReadReply::Success {
                ok: true,
                page: stagistic_mcp_protocol::ReadPage {
                    format: "metadata".into(),
                    scope: serde_json::json!({"kind":"library"}),
                    revision: "r".into(),
                    items: vec![],
                    next_cursor: None,
                    incomplete: false,
                },
            },
        })
        .unwrap();
    assert!(matches!(next.await.unwrap(), ReadReply::Success { .. }));
    broker.disable().await;
}

#[tokio::test]
async fn endpoint_rejects_symlinks_second_instances_and_cleans_stale_socket() {
    use stagistic_editor::mcp::endpoint::open_endpoint;
    use std::os::unix::fs::{symlink, PermissionsExt};
    let dir = private_dir();
    let path = dir.path().join("run.sock");
    let endpoint = open_endpoint(&path).await.unwrap();
    assert_eq!(
        std::fs::metadata(&path).unwrap().permissions().mode() & 0o777,
        0o600
    );
    assert!(open_endpoint(&path).await.is_err());
    drop(endpoint);
    assert!(!path.exists());
    let stale = std::os::unix::net::UnixListener::bind(&path).unwrap();
    drop(stale);
    let endpoint = open_endpoint(&path).await.unwrap();
    drop(endpoint);
    let destination = dir.path().join("private-file");
    std::fs::write(&destination, "keep").unwrap();
    symlink(&destination, &path).unwrap();
    assert!(open_endpoint(&path).await.is_err());
    assert_eq!(std::fs::read_to_string(destination).unwrap(), "keep");
}

#[tokio::test]
async fn rejects_late_generation_replies_and_routes_live_responses() {
    let dir = tempfile::tempdir().unwrap();
    use std::os::unix::fs::PermissionsExt;
    std::fs::set_permissions(dir.path(), std::fs::Permissions::from_mode(0o700)).unwrap();
    let (send, mut receive) = tokio::sync::mpsc::unbounded_channel();
    let broker = McpBroker::new(
        dir.path().join("run.sock"),
        Arc::new(move |request| send.send(request).map_err(|_| ())),
    );
    broker.enable().await.unwrap();
    let old = broker.attach();
    let cloned = broker.clone();
    let call = tokio::spawn(async move {
        cloned
            .dispatch(
                parse_request(
                    br#"{"protocol_version":1,"operation":{"tool":"list_scripts","arguments":{}}}"#,
                )
                .unwrap(),
            )
            .await
    });
    let request = tokio::time::timeout(std::time::Duration::from_millis(200), receive.recv())
        .await
        .unwrap()
        .unwrap();
    let new = broker.attach();
    assert_ne!(old, new);
    assert!(broker
        .submit_reply(UiReply {
            generation: old.clone(),
            request_id: request.request_id,
            reply: ReadReply::error(ErrorCode::NotFound, "late")
        })
        .is_err());
    broker.detach(&old);
    let result = call.await.unwrap();
    assert!(matches!(result, ReadReply::Failure { .. }));
    broker.disable().await;
    assert!(!dir.path().join("run.sock").exists());
}

#[tokio::test]
async fn replies_when_the_client_closes_its_write_side_after_the_request() {
    use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
    let dir = private_dir();
    let path = dir.path().join("run.sock");
    let (send, mut receive) = tokio::sync::mpsc::unbounded_channel();
    let broker = McpBroker::new(
        path.clone(),
        Arc::new(move |request| send.send(request).map_err(|_| ())),
    );
    broker.enable().await.unwrap();
    broker.attach();
    let answering = broker.clone();
    tokio::spawn(async move {
        let ui = receive.recv().await.unwrap();
        // The UI answers after the client's end of input has been seen.
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
        answering
            .submit_reply(UiReply {
                generation: ui.generation,
                request_id: ui.request_id,
                reply: ReadReply::Success {
                    ok: true,
                    page: stagistic_mcp_protocol::ReadPage {
                        format: "metadata".into(),
                        scope: serde_json::json!({"kind":"library"}),
                        revision: "r".into(),
                        items: vec![],
                        next_cursor: None,
                        incomplete: false,
                    },
                },
            })
            .unwrap();
    });
    let mut client = tokio::net::UnixStream::connect(&path).await.unwrap();
    client
        .write_all(
            b"{\"protocol_version\":1,\"operation\":{\"tool\":\"list_scripts\",\"arguments\":{}}}\n",
        )
        .await
        .unwrap();
    client.shutdown().await.unwrap();
    let mut line = String::new();
    tokio::time::timeout(
        std::time::Duration::from_secs(3),
        BufReader::new(client).read_line(&mut line),
    )
    .await
    .expect("no reply after the client closed its write side")
    .unwrap();
    let reply: ReadReply = serde_json::from_str(&line).unwrap();
    assert!(matches!(reply, ReadReply::Success { .. }), "{line}");
    broker.disable().await;
}

#[tokio::test]
async fn frees_the_slot_when_the_client_closes_its_socket() {
    use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
    const REQUEST: &[u8] =
        b"{\"protocol_version\":1,\"operation\":{\"tool\":\"list_scripts\",\"arguments\":{}}}\n";
    let dir = private_dir();
    let path = dir.path().join("run.sock");
    let (send, mut receive) = tokio::sync::mpsc::unbounded_channel();
    let broker = McpBroker::new(
        path.clone(),
        Arc::new(move |request| send.send(request).map_err(|_| ())),
    );
    broker.enable().await.unwrap();
    broker.attach();
    // Fill every slot with a client that sends a request and closes its socket;
    // the UI never answers them.
    for _ in 0..8 {
        let mut client = tokio::net::UnixStream::connect(&path).await.unwrap();
        client.write_all(REQUEST).await.unwrap();
        receive.recv().await.unwrap();
        drop(client);
    }
    tokio::time::sleep(std::time::Duration::from_millis(500)).await;
    let mut client = tokio::net::UnixStream::connect(&path).await.unwrap();
    client.write_all(REQUEST).await.unwrap();
    let ui = tokio::time::timeout(std::time::Duration::from_secs(3), receive.recv())
        .await
        .expect("the closed clients still hold every slot")
        .unwrap();
    broker
        .submit_reply(UiReply {
            generation: ui.generation,
            request_id: ui.request_id,
            reply: ReadReply::error(ErrorCode::NotFound, "none"),
        })
        .unwrap();
    let mut line = String::new();
    tokio::time::timeout(
        std::time::Duration::from_secs(3),
        BufReader::new(client).read_line(&mut line),
    )
    .await
    .expect("no reply")
    .unwrap();
    assert!(line.contains("NOT_FOUND"), "{line}");
    broker.disable().await;
}

fn candidates_broker(paths: Vec<std::path::PathBuf>) -> Arc<McpBroker> {
    McpBroker::with_candidates(paths, Arc::new(|_| Ok(())))
}

#[tokio::test]
async fn binds_the_first_candidate_and_leaves_the_others_alone() {
    let first = private_dir();
    let second = private_dir();
    let broker = candidates_broker(vec![
        first.path().join("run.sock"),
        second.path().join("run.sock"),
    ]);
    broker.enable().await.unwrap();
    assert!(first.path().join("run.sock").exists());
    assert!(!second.path().join("run.sock").exists());
    broker.disable().await;
}

#[tokio::test]
async fn falls_back_when_the_first_folder_has_the_wrong_mode() {
    use std::os::unix::fs::PermissionsExt;
    let squatted = private_dir();
    std::fs::set_permissions(squatted.path(), std::fs::Permissions::from_mode(0o755)).unwrap();
    let second = private_dir();
    let broker = candidates_broker(vec![
        squatted.path().join("run.sock"),
        second.path().join("run.sock"),
    ]);
    broker.enable().await.unwrap();
    assert!(!squatted.path().join("run.sock").exists());
    assert!(second.path().join("run.sock").exists());
    broker.disable().await;
}

#[tokio::test]
async fn falls_back_when_the_first_folder_cannot_be_created() {
    let base = private_dir();
    let second = private_dir();
    let broker = candidates_broker(vec![
        base.path().join("missing-parent/stagistic-mcp/run.sock"),
        second.path().join("run.sock"),
    ]);
    broker.enable().await.unwrap();
    assert!(second.path().join("run.sock").exists());
    broker.disable().await;
}

#[tokio::test]
async fn does_not_fall_back_when_another_instance_holds_the_first_endpoint() {
    let first = private_dir();
    let second = private_dir();
    let paths = vec![
        first.path().join("run.sock"),
        second.path().join("run.sock"),
    ];
    let running = candidates_broker(paths.clone());
    running.enable().await.unwrap();
    let other = candidates_broker(paths);
    assert!(other.enable().await.is_err());
    assert!(!second.path().join("run.sock").exists());
    running.disable().await;
}

#[tokio::test]
async fn enable_fails_when_no_candidate_is_usable() {
    use std::os::unix::fs::PermissionsExt;
    let squatted = private_dir();
    std::fs::set_permissions(squatted.path(), std::fs::Permissions::from_mode(0o755)).unwrap();
    let broker = candidates_broker(vec![squatted.path().join("run.sock")]);
    assert!(broker.enable().await.is_err());
    assert!(!broker.enabled());
}
