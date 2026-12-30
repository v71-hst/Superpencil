//! The app's page from a folder instead of from inside the program, so that a change to it needs no installer. The program
//! would run whatever lies in that folder, so only a build made with `--features live-page` looks there: the owner's copy.
//! What is given to others is built without it. `npm run app:page` (app/page.mjs) fills the folder:
//!
//!   ~/.pen-editor/app-page/page.json      { "dir": "<build>", "host": 1, "made": <ms>, "keep": ["<build>", ...] }
//!   ~/.pen-editor/app-page/<build>/...    what Vite built: app.html, theme.js, assets/<name>-<hash>.<ext>
//!
//! Older builds stay for a while (`keep`), for windows that are open and fetch the rest of their page later.
use serde_json::Value;
use std::path::{Component, Path, PathBuf};
use std::time::UNIX_EPOCH;

/// What the page may expect of this program (docs/APP.md). Raise it when a page needs something new of Rust: older
/// programs then keep the page they came with.
pub const HOST: u64 = 1;

#[derive(Clone, Debug, PartialEq)]
pub struct Page {
    pub made: i64,
    /// The folders of the builds, the current one first.
    dirs: Vec<PathBuf>,
}

/// A file or folder below another one: no way up, no drive, no stream.
fn inside(p: &str) -> bool {
    !p.is_empty() && !p.contains([':', '\\']) && Path::new(p).components().all(|c| matches!(c, Component::Normal(_)))
}

/// The page in `root`, if there is one that is newer than the program (a new installer brings a newer page) and that it
/// can run.
pub fn current(root: &Path, program: i64) -> Option<Page> {
    let v: Value = serde_json::from_slice(&std::fs::read(root.join("page.json")).ok()?).ok()?;
    let (dir, made) = (v["dir"].as_str().filter(|d| inside(d))?, v["made"].as_i64()?);
    if made <= program || v["host"].as_u64()? > HOST || !root.join(dir).join("app.html").is_file() {
        return None;
    }
    let kept = v["keep"].as_array().into_iter().flatten().filter_map(Value::as_str).filter(|d| inside(d) && *d != dir);
    Some(Page { made, dirs: std::iter::once(dir).chain(kept).map(|d| root.join(d)).collect() })
}

impl Page {
    /// A file of the page. Names under `assets/` have a hash of what is in them, so an older build's are as good; the rest
    /// is the current build's or nobody's.
    pub fn read(&self, path: &str) -> Option<Vec<u8>> {
        let path = path.trim_start_matches('/');
        if !inside(path) {
            return None;
        }
        let from = if path.starts_with("assets/") { &self.dirs[..] } else { &self.dirs[..1] };
        from.iter().find_map(|d| std::fs::read(d.join(path)).ok())
    }
}

/// When this program was built: installers keep the file's time.
pub fn program_time() -> i64 {
    let time = std::env::current_exe().and_then(std::fs::metadata).and_then(|m| m.modified()).ok();
    time.and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(i64::MAX, |d| d.as_millis() as i64)
}
