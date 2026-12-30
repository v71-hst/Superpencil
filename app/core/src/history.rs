//! Version history. Counterpart of extension/history.ts (on disk, the very same folders and files: both programs use them
//! at the same time) and of HistorySession / thin / sameAgain in src/editor/historyCore.ts (when a version is kept).
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::sync::Arc;

/// `~/.pen-editor/history`
pub fn history_root() -> PathBuf { crate::pen_home().join("history") }

/// The history of one open design. All methods take `&self`, return quickly unless they say otherwise, and never panic;
/// storing happens on a thread of its own, in turn.
pub struct DesignHistory { _p: () }

impl DesignHistory {
    /// `text` is the design as it was opened: kept only once it changes ('opened').
    pub fn new(_file: &Path, _root: &Path, _text: Arc<str>) -> Self { todo!() }
    /// The design's text is `text` now.
    pub fn changed(&self, _text: Arc<str>) { todo!() }
    /// The user saved.
    pub fn saved(&self) { todo!() }
    /// An AI's next edit needs a version first.
    pub fn ai_due(&self) -> bool { todo!() }
    /// The AI's change is in the design.
    pub fn ai_done(&self) { todo!() }
    /// The page's 'history' request (DesignHistory.handle in history.ts): setPicture, beforeAi, keep, beforeRestore, list,
    /// text, picture, rename, remove. Waits for what it asks. ('openCopy', 'settled' and 'putBack' are the program's.)
    pub fn handle(&self, _m: &Value) -> Result<Value, String> { todo!() }
    /// Save As: from now on this is the history of another file (the old file keeps its own).
    pub fn now_at(&self, _file: &Path, _text: Arc<str>) { todo!() }
    /// The window is closing: keeps what is not kept yet and waits for it (a few seconds at most).
    pub fn close(&self) { todo!() }
}

/// Oldest first, for a design that need not be open.
pub fn list(_file: &Path, _root: &Path) -> Result<Vec<Value>, String> { todo!() }
/// The newest picture of a design, as a data: URL.
pub fn latest_picture(_file: &Path, _root: &Path) -> Option<String> { todo!() }
/// sweepHistory: versions of designs deleted a year ago.
pub fn sweep(_root: &Path, _now_ms: i64) { todo!() }
