mod operations;
mod results;
pub use operations::*;
pub use results::*;
pub const PROTOCOL_VERSION: u32 = 1;
pub const BRIDGE_VERSION: &str = env!("CARGO_PKG_VERSION");
pub const REQUEST_BYTES: usize = 16 * 1024;
pub const REPLY_BYTES: usize = 32 * 1024;
pub const MCP_BYTES: usize = 64 * 1024;
pub const MAX_ACTIVE: usize = 8;

pub fn parse_request(bytes: &[u8]) -> Result<LocalRequest, String> {
    if bytes.len() > REQUEST_BYTES {
        return Err("INVALID_ARGUMENT".into());
    }
    let request: LocalRequest = serde_json::from_slice(bytes).map_err(|_| "INVALID_ARGUMENT")?;
    if request.protocol_version != PROTOCOL_VERSION {
        return Err("VERSION_MISMATCH".into());
    }
    request.operation.validate()?;
    Ok(request)
}

/// Unix socket paths must stay below this many bytes (`sun_path` is 104 on macOS).
const MAX_SOCKET_PATH: usize = 104;

/// Socket paths shared by the app and the MCP executable, in the order to try.
/// The first is the legacy `/tmp/stagistic-mcp-<uid>/run.sock`, which older
/// installed executables use exclusively. The second is in the per-user temp
/// folder (private to this user): the app binds it only when the legacy folder
/// is unusable (e.g. another local user created it first), and the executable
/// tries it when the legacy socket is missing or fails its checks. It is left
/// out when the folder is unknown or the path would be too long.
pub fn endpoint_paths() -> Vec<std::path::PathBuf> {
    let channel = if cfg!(debug_assertions) { "-dev" } else { "" };
    endpoint_paths_in(user_temp_dir().as_deref(), channel, current_uid())
}

fn endpoint_paths_in(
    user_temp: Option<&std::path::Path>,
    channel: &str,
    uid: u32,
) -> Vec<std::path::PathBuf> {
    let mut paths = vec![std::path::PathBuf::from(format!(
        "/tmp/stagistic-mcp{channel}-{uid}/run.sock"
    ))];
    if let Some(base) = user_temp.filter(|base| base.is_absolute()) {
        let path = base
            .join(format!("stagistic-mcp{channel}"))
            .join("run.sock");
        if path.as_os_str().len() < MAX_SOCKET_PATH {
            paths.push(path);
        }
    }
    paths
}

/// `confstr(_CS_DARWIN_USER_TEMP_DIR)`, e.g. `/var/folders/xx/yyyy/T/`.
#[cfg(target_os = "macos")]
fn user_temp_dir() -> Option<std::path::PathBuf> {
    use std::os::unix::ffi::OsStringExt;
    const CS_DARWIN_USER_TEMP_DIR: i32 = 65537;
    unsafe extern "C" {
        fn confstr(name: i32, buf: *mut u8, len: usize) -> usize;
    }
    let mut buffer = [0u8; 256];
    // Returns the size needed including the NUL; 0 on failure.
    let needed = unsafe { confstr(CS_DARWIN_USER_TEMP_DIR, buffer.as_mut_ptr(), buffer.len()) };
    if needed < 2 || needed > buffer.len() {
        return None;
    }
    Some(std::path::PathBuf::from(std::ffi::OsString::from_vec(
        buffer[..needed - 1].to_vec(),
    )))
}

#[cfg(not(target_os = "macos"))]
fn user_temp_dir() -> Option<std::path::PathBuf> {
    None
}

pub fn current_uid() -> u32 {
    unsafe { libc_uid::getuid() }
}

#[cfg(unix)]
mod libc_uid {
    unsafe extern "C" {
        pub fn getuid() -> u32;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::{Path, PathBuf};

    #[test]
    fn legacy_path_comes_first() {
        let paths = endpoint_paths();
        assert!(paths[0].starts_with("/tmp"), "{paths:?}");
        assert!(paths[0].ends_with("run.sock"));
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn second_path_lives_in_the_per_user_temp_folder() {
        let paths = endpoint_paths();
        assert_eq!(paths.len(), 2, "{paths:?}");
        assert!(!paths[1].starts_with("/tmp"), "{:?}", paths[1]);
        assert!(paths[1].as_os_str().len() < 104, "{:?}", paths[1]);
        assert!(paths[1].ends_with("run.sock"));
    }

    #[test]
    fn adds_the_user_temp_path_after_the_legacy_one() {
        let base = Path::new("/var/folders/ab/cdef/T/");
        assert_eq!(
            endpoint_paths_in(Some(base), "", 501),
            vec![
                PathBuf::from("/tmp/stagistic-mcp-501/run.sock"),
                PathBuf::from("/var/folders/ab/cdef/T/stagistic-mcp/run.sock"),
            ]
        );
        assert_eq!(
            endpoint_paths_in(Some(base), "-dev", 501)[1],
            PathBuf::from("/var/folders/ab/cdef/T/stagistic-mcp-dev/run.sock")
        );
    }

    #[test]
    fn only_the_legacy_path_when_the_user_folder_is_unknown_too_long_or_relative() {
        let legacy = vec![PathBuf::from("/tmp/stagistic-mcp-501/run.sock")];
        assert_eq!(endpoint_paths_in(None, "", 501), legacy);
        let long = PathBuf::from(format!("/var/folders/{}/T/", "x".repeat(90)));
        assert_eq!(endpoint_paths_in(Some(&long), "", 501), legacy);
        assert_eq!(
            endpoint_paths_in(Some(Path::new("relative/")), "", 501),
            legacy
        );
    }
}
