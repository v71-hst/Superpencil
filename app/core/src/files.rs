//! Designs as files: reading, saving, the list of recent ones, names.
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::path::{Path, PathBuf};

pub const EMPTY_DESIGN: &str = "{\n  \"version\": \"2.21\",\n  \"children\": []\n}";

pub fn is_design(_p: &Path) -> bool { todo!() }
/// Same place on disk (case does not matter on Windows and macOS).
pub fn same_path(_a: &Path, _b: &Path) -> bool { todo!() }
/// The text of a design, without a byte order mark. Errors are sentences for the user.
pub fn read_design(_p: &Path) -> Result<String, String> { todo!() }
/// Writes the whole file or nothing: beside it first, then moved into place (through a link: the file it points to).
pub fn save_whole(_p: &Path, _data: &[u8]) -> Result<(), String> { todo!() }
/// The bytes of a `data:` URL (base64 or percent-encoded).
pub fn decode_data_url(_url: &str) -> Result<Vec<u8>, String> { todo!() }
pub fn to_data_url(_mime: &str, _data: &[u8]) -> String { todo!() }
/// "Shop.spen" -> "Shop.pen" beside it.
pub fn with_ext(_p: &Path, _ext: &str) -> PathBuf { todo!() }
/// "Shop 2026-12-30 17.05.spen": the name offered for a copy of an earlier version (local time).
pub fn version_copy_name(_p: &Path, _t_ms: i64) -> PathBuf { todo!() }

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Recent {
    pub path: String,
    pub t: i64,
}

/// What the app remembers between runs, in one JSON file. A damaged file is set aside, never a reason not to start.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct AppStore {
    pub recents: Vec<Recent>,
    pub settings: Map<String, Value>,
    /// design path -> folder it exports into
    pub export_folders: Map<String, Value>,
    #[serde(flatten)]
    pub other: Map<String, Value>,
}
impl AppStore {
    pub fn load(_file: &Path) -> Self { todo!() }
    pub fn save(&self, _file: &Path) -> Result<(), String> { todo!() }
    /// Puts a design first (at most 30 are kept, one entry each).
    pub fn opened(&mut self, _p: &Path, _t: i64) { todo!() }
    pub fn forget(&mut self, _p: &Path) { todo!() }
    pub fn export_folder(&self, _design: &Path) -> Option<PathBuf> { todo!() }
    /// The last 100 designs' folders are kept, like rememberFolder in extension/exportFolder.ts.
    pub fn set_export_folder(&mut self, _design: &Path, _folder: &Path) { todo!() }
    /// For AppState.recents: { path, name, dir, t, exists }.
    pub fn recents_json(&self) -> Value { todo!() }
}
