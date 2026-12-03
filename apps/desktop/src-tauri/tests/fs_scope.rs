//! The webview may write anywhere in app data except the MCP state that only
//! the Rust side manages (`mcp/enabled`, the installed server). The macOS data
//! volume is case-insensitive, and a debug build keeps that state under
//! `development/`, so the deny list must hold for every letter case and must
//! also stop the webview from renaming `development/` out of the way.

const APPDATA: &str = "/Users/u/Library/Application Support/com.stagistic.editor";

fn deny_patterns() -> Vec<glob::Pattern> {
    let capability: serde_json::Value =
        serde_json::from_str(include_str!("../capabilities/default.json")).unwrap();
    capability["permissions"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|permission| permission["identifier"] == "fs:scope")
        .flat_map(|scope| scope["deny"].as_array().unwrap())
        .map(|entry| {
            let path = entry["path"].as_str().unwrap();
            let path = path.replace("$APPDATA", &glob::Pattern::escape(APPDATA));
            glob::Pattern::new(&path).unwrap()
        })
        .collect()
}

fn denied(patterns: &[glob::Pattern], relative: &str) -> bool {
    // The options Tauri's fs scope matches with.
    let options = glob::MatchOptions {
        case_sensitive: true,
        require_literal_separator: true,
        require_literal_leading_dot: true,
    };
    let path = std::path::PathBuf::from(format!("{APPDATA}/{relative}"));
    patterns
        .iter()
        .any(|pattern| pattern.matches_path_with(&path, options))
}

#[test]
fn denies_mcp_state_in_any_letter_case() {
    let patterns = deny_patterns();
    for path in [
        "mcp",
        "mcp/enabled",
        "mcp/server/stagistic-mcp",
        "MCP",
        "MCP/enabled",
        "Mcp/server/stagistic-mcp",
        "development",
        "development/mcp/enabled",
        "Development",
        "DEVELOPMENT/MCP/enabled",
        "development/anything",
    ] {
        assert!(denied(&patterns, path), "{path} must be denied");
    }
}

#[test]
fn allows_the_rest_of_app_data() {
    let patterns = deny_patterns();
    for path in [
        "attachments/a.png",
        "backups/b.stagistic",
        "mcpx/file",
        "developments",
        "restore/r",
    ] {
        assert!(!denied(&patterns, path), "{path} must stay allowed");
    }
}
