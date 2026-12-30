//! Projects: a folder of designs that has a name, the game it is for and a description, kept in `superpencil.json` in that
//! folder, so they travel with it. Any folder can be opened as one; the file is only written once something is said
//! about it. Which projects the start page lists is remembered in `AppStore`.
use crate::files::{is_design, name_of, normal, read_text, save_whole, AppStore, Recent};
use serde_json::{json, Map, Value};
use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::time::{Duration, Instant, UNIX_EPOCH};

pub const FILE: &str = "superpencil.json";
/// A folder may be anything, a whole drive included: this deep, this many entries looked at, this many designs shown.
const DEEP: usize = 5;
const LOOK: usize = 8000;
const SHOW: usize = 300;
const FIELDS: [&str; 3] = ["name", "game", "description"];

fn said(v: &Value, key: &str) -> String {
    v[key].as_str().map(str::trim).unwrap_or_default().chars().take(4000).collect()
}
/// What the file says; `None` when there is no file.
fn kept(dir: &Path) -> Result<Option<Map<String, Value>>, String> {
    let file = dir.join(FILE);
    if !file.is_file() {
        return Ok(None);
    }
    match read_text(&file).and_then(|t| serde_json::from_str(&t).ok()) {
        Some(Value::Object(m)) => Ok(Some(m)),
        _ => Err(format!("{FILE} in {} could not be read.", dir.display())),
    }
}

/// Writes name, game and description from `v`. What else is in the file stays.
pub fn save(dir: &Path, v: &Value) -> Result<(), String> {
    if said(v, "name").is_empty() {
        return Err("A project needs a name.".into());
    }
    let mut all = kept(dir)?.unwrap_or_default();
    for k in FIELDS {
        all.insert(k.into(), said(v, k).into());
    }
    save_whole(&dir.join(FILE), format!("{:#}\n", Value::Object(all)).as_bytes())
}

/// A file or folder name out of what somebody typed.
pub fn file_name(name: &str, otherwise: &str) -> String {
    let clean: String = name.chars().map(|c| if c.is_control() || r#"\/:*?"<>|"#.contains(c) { ' ' } else { c }).take(80).collect();
    let clean = clean.trim().trim_end_matches(['.', ' ']).trim_start_matches('.').trim();
    // Windows' own names for devices.
    let device = clean.split('.').next().is_some_and(|s| {
        let s = s.trim().to_ascii_uppercase();
        matches!(s.as_str(), "CON" | "PRN" | "AUX" | "NUL") || (s.len() == 4 && (s.starts_with("COM") || s.starts_with("LPT")) && s.ends_with(|c: char| c.is_ascii_digit()))
    });
    if clean.is_empty() { otherwise.into() } else if device { format!("{clean}_") } else { clean.into() }
}

/// Makes a folder for a new project in `parent`: one that is not there yet.
pub fn create(parent: &Path, v: &Value) -> Result<PathBuf, String> {
    if said(v, "name").is_empty() {
        return Err("A project needs a name.".into());
    }
    let wrong = |e: std::io::Error| format!("The folder could not be made in {} ({e}).", parent.display());
    std::fs::create_dir_all(parent).map_err(wrong)?;
    let name = file_name(&said(v, "name"), "Project");
    for i in 1..1000 {
        let dir = parent.join(if i == 1 { name.clone() } else { format!("{name} {i}") });
        match std::fs::create_dir(&dir) {
            Ok(()) => return save(&dir, v).map(|_| dir),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(e) => return Err(wrong(e)),
        }
    }
    Err(format!("There are too many folders called {name}."))
}

/// The project a design lies in: the nearest folder above it that has the file.
pub fn of(design: &Path) -> Option<PathBuf> {
    normal(design).ancestors().skip(1).take(DEEP + 1).find(|d| d.join(FILE).is_file()).map(Path::to_path_buf)
}

/// The designs in a folder and the ones below it with when they were changed, the newest first.
fn designs(dir: &Path) -> Vec<(PathBuf, i64)> {
    let (mut found, mut left) = (Vec::new(), LOOK);
    let mut open = std::collections::VecDeque::from([(dir.to_path_buf(), 0)]);
    while let Some((d, deep)) = open.pop_front() {
        for e in std::fs::read_dir(&d).into_iter().flatten().flatten() {
            if left == 0 {
                break;
            }
            left -= 1;
            let (path, name) = (e.path(), e.file_name().to_string_lossy().to_lowercase());
            let Ok(kind) = e.file_type() else { continue };
            if name.starts_with('.') || matches!(name.as_str(), "node_modules" | "target" | "$recycle.bin") {
                continue;
            }
            if kind.is_dir() {
                if deep < DEEP {
                    open.push_back((path, deep + 1));
                }
            } else if is_design(&path) {
                let t = e.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok());
                found.push((path, t.map_or(0, |t| t.as_millis() as i64)));
            }
        }
    }
    found.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    found
}

fn about(dir: &Path, t: i64) -> Map<String, Value> {
    let v = Value::Object(kept(dir).ok().flatten().unwrap_or_default());
    let name = Some(said(&v, "name")).filter(|n| !n.is_empty()).unwrap_or_else(|| if name_of(dir).is_empty() { dir.display().to_string() } else { name_of(dir) });
    let mut all = Map::new();
    all.insert("path".into(), dir.to_string_lossy().into());
    all.insert("name".into(), name.into());
    all.insert("game".into(), said(&v, "game").into());
    all.insert("description".into(), said(&v, "description").into());
    all.insert("t".into(), t.into());
    all
}
fn one(path: &Path, t: i64) -> Value {
    json!({ "path": path.to_string_lossy(), "name": name_of(path), "dir": path.parent().map(|d| d.to_string_lossy()), "t": t, "exists": true })
}

/// For the list: `{ path, name, game, description, t, exists, count, newest }`, `newest` like a recent design.
fn card(dir: &Path, t: i64) -> Value {
    let (mut all, list) = (about(dir, t), designs(dir));
    all.insert("exists".into(), dir.is_dir().into());
    all.insert("count".into(), list.len().into());
    all.insert("newest".into(), list.first().map_or(Value::Null, |(p, t)| one(p, *t)));
    Value::Object(all)
}

/// For the project's own page: the same with `designs`.
pub fn page(dir: &Path) -> Result<Value, String> {
    let dir = normal(dir);
    if !dir.is_dir() {
        return Err(format!("{} is not there any more.", dir.display()));
    }
    kept(&dir)?;
    let list = designs(&dir);
    let mut all = about(&dir, list.first().map_or(0, |d| d.1));
    all.insert("exists".into(), true.into());
    all.insert("count".into(), list.len().into());
    all.insert("newest".into(), list.first().map_or(Value::Null, |(p, t)| one(p, *t)));
    all.insert("designs".into(), list.iter().take(SHOW).map(|(p, t)| one(p, *t)).collect());
    Ok(Value::Object(all))
}

/// AppState.projects. A folder on a drive that does not answer is listed by its name.
pub fn list(store: &AppStore) -> Value {
    let (tx, rx) = mpsc::channel();
    for (i, r) in store.projects.iter().cloned().enumerate() {
        let tx = tx.clone();
        let _ = std::thread::Builder::new().spawn(move || drop(tx.send((i, card(Path::new(&r.path), r.t)))));
    }
    drop(tx);
    let slow = |r: &Recent| json!({ "path": r.path, "name": name_of(Path::new(&r.path)), "game": "", "description": "", "t": r.t, "exists": true, "count": 0, "newest": null });
    let mut all: Vec<Value> = store.projects.iter().map(slow).collect();
    let until = Instant::now() + Duration::from_millis(1500);
    while let Ok((i, v)) = rx.recv_timeout(until.saturating_duration_since(Instant::now())) {
        all[i] = v;
    }
    all.into()
}
