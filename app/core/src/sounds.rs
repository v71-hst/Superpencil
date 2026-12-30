//! Sounds that take the place of the app's own without building or installing anything: files in `~/.pen-editor/sounds`,
//! named like the sound they replace (`pour.mp3`). The page asks each time a window with sound comes to the front and
//! says which ones it has, so usually nothing is sent. The names are in src/app/sound.ts.
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Map, Value};
use std::path::Path;
use std::time::UNIX_EPOCH;

/// The better one first, if there are several of one name.
const KINDS: [&str; 6] = ["wav", "flac", "ogg", "m4a", "mp3", "opus"];
/// A sound here takes seconds. Larger files are something else.
const LARGEST: u64 = 12 * 1024 * 1024;
const MOST: usize = 64;

fn is_name(s: &str) -> bool {
    !s.is_empty() && s.len() <= 32 && s.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

/// `{ name: { stamp, data? } }` for every sound in the folder; `data` (base64) only when `have[name]` is another stamp.
/// No folder is no sounds.
pub fn own_sounds(dir: &Path, have: &Value) -> Value {
    let mut found: Vec<(String, usize, std::path::PathBuf, u64, u128)> = Vec::new();
    for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let p = e.path();
        let lower = |s: Option<&std::ffi::OsStr>| s.map(|s| s.to_string_lossy().to_lowercase()).unwrap_or_default();
        let (name, kind) = (lower(p.file_stem()), lower(p.extension()));
        let (Some(rank), true) = (KINDS.iter().position(|k| *k == kind), is_name(&name)) else { continue };
        let Ok(m) = std::fs::metadata(&p) else { continue };
        if !m.is_file() || m.len() == 0 || m.len() > LARGEST {
            continue;
        }
        let t = m.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis());
        found.push((name, rank, p, m.len(), t));
    }
    found.sort();
    found.dedup_by(|b, a| a.0 == b.0);
    let mut all = Map::new();
    for (name, rank, path, size, t) in found.into_iter().take(MOST) {
        let stamp = format!("{}-{size}-{t}", KINDS[rank]);
        if have[&name] == stamp.as_str() {
            all.insert(name, json!({ "stamp": stamp }));
        } else if let Ok(data) = std::fs::read(&path) {
            all.insert(name, json!({ "stamp": stamp, "data": STANDARD.encode(data) }));
        }
    }
    Value::Object(all)
}
