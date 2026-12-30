//! Files beside a design: pictures, shaders, scripts, libraries; and exported pictures. Counterpart of
//! extension/copyAssets.ts, extension/exportFolder.ts and the asset parts of extension.ts and bridge.ts.
use serde_json::Value;
use std::path::{Path, PathBuf};

/// The folder whose files a design may show: the nearest folder above it with a project in it (.git, package.json,
/// default.project.json, *.code-workspace), at most 6 up and never the home folder, a drive or anything above; else its own.
pub fn asset_root(_design: &Path) -> PathBuf { todo!() }
/// A file the page asks for (absolute path), if it is inside `root` (links followed) and of a type a design uses: its
/// path and MIME type.
pub fn servable(_root: &Path, _file: &Path) -> Option<(PathBuf, &'static str)> { todo!() }
/// 'writeFile': rel is inside the design's folder, no "..".
pub fn write_beside(_design: &Path, _rel: &str, _data: &[u8]) -> Result<(), String> { todo!() }
/// 'copyAssets' (copyAssets.ts): { map, copied }.
pub fn copy_assets(_source_dir: &Path, _target_dir: &Path, _paths: &[String]) -> Value { todo!() }
/// 'listDesigns': other designs under asset_root as paths relative to this one ("./a.spen", "../kit/b.pen"), at most 300,
/// skipping node_modules, .git and target.
pub fn list_designs(_design: &Path) -> Vec<String> { todo!() }

pub enum Wrote {
    Ok(PathBuf),
    Exists,
    /// `stop`: every other file would fail too.
    Error { error: String, stop: bool },
}
/// exportFolder.ts safeParts / placeIn / existingIn / writeExport, with the same refusals.
pub fn safe_parts(_rel: &str) -> Option<Vec<String>> { todo!() }
pub fn existing_in(_folder: &Path, _rels: &[String]) -> Vec<String> { todo!() }
pub fn write_export(_folder: &Path, _rel: &str, _data: &[u8], _overwrite: bool) -> Wrote { todo!() }
#[derive(PartialEq, Debug)]
pub enum Recently { New, Replaced }
/// Written by write_export in the last 10 seconds (the file watcher asks).
pub fn recent_export(_file: &Path) -> Option<Recently> { todo!() }

/// bridge 'readAsset' / 'writeAsset': text files inside the design's folder. Answers as extension/bridge.ts does.
pub fn read_text_asset(_design: &Path, _rel: &str) -> Result<Value, String> { todo!() }
pub fn write_text_asset(_design: &Path, _rel: &str, _content: &str) -> Result<Value, String> { todo!() }
