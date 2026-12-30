//! Connecting AI chats: puts the MCP server where they can start it and writes it into their settings, carefully.
//! Counterpart of extension/claudeConfig.ts and of registerMcp / registerMcpCodex / installAiPenHook in extension.ts.
use serde_json::Value;
use std::path::{Path, PathBuf};

/// Where the settings of the chats are. Tests make one with temp folders.
#[derive(Clone, Debug)]
pub struct Places {
    pub pen_home: PathBuf,
    pub claude_code_config: PathBuf,
    pub claude_code_settings: PathBuf,
    /// None: the Claude app is not on this computer.
    pub claude_desktop_config: Option<PathBuf>,
    pub codex_home: PathBuf,
}
impl Places {
    pub fn of_this_computer() -> Self { todo!() }
}

/// Copies the bundled server to `pen_home/mcp.cjs` unless a newer one is there (the extension puts its own there too).
pub fn install_server(_bundled: &Path, _pen_home: &Path) -> Result<PathBuf, String> { todo!() }
/// The program that runs it: node's command, or None when there is no Node.js 18 or later.
pub fn find_node() -> Option<String> { todo!() }
/// AppState.chats: { node, claudeCode, claudeDesktop, codex }.
pub fn state(_places: &Places, _node: Option<&str>) -> Value { todo!() }
/// `to`: "claude-code" | "claude-desktop" | "codex". A sentence that says what to do next (start a new chat...).
pub fn connect(_to: &str, _places: &Places, _node: Option<&str>) -> Result<String, String> { todo!() }
