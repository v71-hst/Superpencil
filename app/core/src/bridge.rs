//! The address on this computer that AI chats (extension/mcp.ts) talk to. Counterpart of extension/bridge.ts: same registry
//! file, same requests, same answers and error sentences, same rules for edit locks.
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

/// What the bridge needs from the program. Called from the bridge's own threads; may block.
pub trait BridgeHost: Send + Sync + 'static {
    /// Open designs: (path, has unsaved changes, the editor has loaded it).
    fn open_designs(&self) -> Vec<OpenDesign>;
    /// Designs the program knows and that are not open (recent ones, and those beside open ones).
    fn closed_designs(&self) -> Vec<PathBuf>;
    /// Opens a design in a window of its own without taking the focus, and returns once it was asked for.
    fn open_in_background(&self, path: &Path) -> Result<(), String>;
    /// Sends a message to the design's page.
    fn post(&self, path: &Path, message: Value);
    fn save(&self, path: &Path) -> Result<bool, String>;
    /// Version history of an open design.
    fn versions(&self, path: &Path) -> Result<Value, String>;
    fn ai_due(&self, path: &Path) -> bool;
    fn ai_done(&self, path: &Path);
}
#[derive(Clone, Debug)]
pub struct OpenDesign {
    pub path: PathBuf,
    pub dirty: bool,
    pub loaded: bool,
}

pub struct Bridge { _p: () }

impl Bridge {
    /// Starts listening on 127.0.0.1 and writes the registry file into `bridges_dir`. `window`: the name chats are shown.
    pub fn start(_host: Arc<dyn BridgeHost>, _bridges_dir: &Path, _window: &str) -> Result<Arc<Self>, String> { todo!() }
    /// A window of the program got the focus: chats prefer the program used last.
    pub fn focused(&self) { todo!() }
    /// 'mcpResult' and 'revokeLock' from a design's page. True when it was one of those.
    pub fn on_page_message(&self, _design: &Path, _m: &Value) -> bool { todo!() }
    /// The page of a design has loaded: it is told who holds the lock.
    pub fn loaded(&self, _design: &Path) { todo!() }
    pub fn closed(&self, _design: &Path) { todo!() }
    /// Save As: locks follow the design.
    pub fn moved(&self, _from: &Path, _to: &Path) { todo!() }
    /// 'mediaChunk': a piece of a video as base64, or { error }.
    pub fn media_chunk(&self, _token: &str, _offset: u64, _length: u64) -> Value { todo!() }
    /// Asks a design's page something, as an AI chat's request would ('call' in bridge.ts, without a lock).
    pub fn ask_page(&self, _design: &Path, _method: &str, _params: Value, _timeout: Duration) -> Result<Value, String> { todo!() }
    /// Stops listening and removes the registry file.
    pub fn stop(&self) { todo!() }
}
