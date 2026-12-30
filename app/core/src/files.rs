//! Designs as files: reading, saving, the list of recent ones, names.
use base64::{alphabet, engine::general_purpose as b64, engine::DecodePaddingMode, Engine};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::ffi::OsString;
use std::fs;
use std::io::{self, ErrorKind, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

pub const EMPTY_DESIGN: &str = "{\n  \"version\": \"2.21\",\n  \"children\": []\n}";
const MAX_RECENTS: usize = 30;
const MAX_PROJECTS: usize = 60;
const MAX_EXPORT_FOLDERS: usize = 100;
/// Windows and macOS take "Shop.spen" and "shop.spen" for the same file.
pub(crate) const ANY_CASE: bool = cfg!(any(windows, target_os = "macos"));

pub fn is_design(p: &Path) -> bool {
    let name = p.as_os_str().to_string_lossy().to_lowercase();
    name.ends_with(".spen") || name.ends_with(".pen")
}

/// Same place on disk (case does not matter on Windows and macOS).
pub fn same_path(a: &Path, b: &Path) -> bool {
    path_key(a) == path_key(b) || path_key(&real(a)) == path_key(&real(b))
}

/// The text of a design, without a byte order mark. Errors are sentences for the user.
pub fn read_design(p: &Path) -> Result<String, String> {
    let name = name_of(p);
    if p.is_dir() {
        return Err(format!("{name} is a folder, not a design."));
    }
    let bytes = patiently(|| fs::read(p)).map_err(|e| match e.kind() {
        ErrorKind::NotFound => format!("{name} is not there any more."),
        _ if in_use(&e) => format!("{name} could not be opened: another program is using it."),
        ErrorKind::PermissionDenied => format!("{name} could not be opened: you are not allowed to read it."),
        _ => format!("{name} could not be opened ({e})."),
    })?;
    // Never guessed at: a design read wrongly would be saved wrongly.
    decode_text(bytes).ok_or_else(|| format!("{name} could not be opened: it is damaged or not a design (it is not text)."))
}

/// Writes the whole file or nothing: beside it first, then moved into place (through a link: the file it points to).
pub fn save_whole(p: &Path, data: &[u8]) -> Result<(), String> {
    let name = name_of(p);
    replace_file(p, data).map_err(|NotSaved { io: e, kept }| {
        if let Some(copy) = kept {
            return format!("{name} was only partly saved ({e}). A complete copy is in {}: keep that file.", copy.display());
        }
        match e.kind() {
            ErrorKind::StorageFull | ErrorKind::QuotaExceeded => format!("{name} was not saved: the disk is full. The file on disk is as it was."),
            ErrorKind::IsADirectory => format!("{name} was not saved: a folder with this name is in the way."),
            ErrorKind::ReadOnlyFilesystem => format!("{name} was not saved: this place is read-only."),
            _ if in_use(&e) => format!("{name} was not saved: another program is using it."),
            ErrorKind::PermissionDenied => format!("{name} was not saved: the file is read-only, open in another program, or its folder is protected."),
            ErrorKind::NotFound => format!("{name} was not saved: its folder is not there any more."),
            _ => format!("{name} was not saved ({e})."),
        }
    })
}

/// The bytes of a `data:` URL (base64 or percent-encoded).
pub fn decode_data_url(url: &str) -> Result<Vec<u8>, String> {
    const LENIENT: b64::GeneralPurpose = b64::GeneralPurpose::new(
        &alphabet::STANDARD,
        b64::GeneralPurposeConfig::new().with_decode_allow_trailing_bits(true).with_decode_padding_mode(DecodePaddingMode::Indifferent),
    );
    let (meta, body) = url.split_once(',').ok_or("this is not a data: address")?;
    if !meta.get(..5).is_some_and(|s| s.eq_ignore_ascii_case("data:")) {
        return Err("this is not a data: address".into());
    }
    if !meta.to_ascii_lowercase().contains(";base64") {
        return Ok(percent_encoding::percent_decode_str(body).collect());
    }
    LENIENT.decode(body).or_else(|_| {
        // Line breaks, percent-encoding and the URL-safe alphabet are all in use.
        let plain: Vec<u8> = percent_encoding::percent_decode_str(body)
            .filter(|c| !c.is_ascii_whitespace())
            .map(|c| match c {
                b'-' => b'+',
                b'_' => b'/',
                c => c,
            })
            .collect();
        LENIENT.decode(plain).map_err(|_| "the data in this data: address is damaged".to_string())
    })
}

pub fn to_data_url(mime: &str, data: &[u8]) -> String {
    let mut s = format!("data:{mime};base64,");
    b64::STANDARD.encode_string(data, &mut s);
    s
}

/// "Shop.spen" -> "Shop.pen" beside it.
pub fn with_ext(p: &Path, ext: &str) -> PathBuf {
    let stem = if is_design(p) { p.file_stem() } else { p.file_name() };
    let mut name = stem.map(OsString::from).unwrap_or_default();
    name.push(".");
    name.push(ext.trim_start_matches('.'));
    p.with_file_name(name)
}

/// "Shop 2026-12-30 17.05.spen": the name offered for a copy of an earlier version (local time).
pub fn version_copy_name(p: &Path, t_ms: i64) -> PathBuf {
    let t = chrono::DateTime::from_timestamp_millis(t_ms).unwrap_or_default().with_timezone(&chrono::Local);
    let mut name = p.file_stem().map(OsString::from).unwrap_or_default();
    name.push(t.format(" %Y-%m-%d %H.%M").to_string());
    if let Some(ext) = p.extension() {
        name.push(".");
        name.push(ext);
    }
    p.with_file_name(name)
}

// ---------- what the app remembers ----------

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
    /// folders (projects.rs)
    pub projects: Vec<Recent>,
    pub settings: Map<String, Value>,
    /// design path -> folder it exports into
    pub export_folders: Map<String, Value>,
    #[serde(flatten)]
    pub other: Map<String, Value>,
}

impl AppStore {
    pub fn load(file: &Path) -> Self {
        let Ok(bytes) = patiently(|| fs::read(file)) else { return Self::default() };
        let mut damaged = false;
        let store = match decode_text(bytes).and_then(|t| serde_json::from_str::<Value>(&t).ok()) {
            Some(Value::Object(all)) => Self::from_json(all, &mut damaged),
            _ => {
                damaged = true;
                Self::default()
            }
        };
        if damaged {
            let mut aside = file.as_os_str().to_owned();
            aside.push(".damaged");
            let _ = fs::copy(file, aside);
        }
        store
    }

    /// Keeps every part that can be read; `damaged` when some could not.
    fn from_json(all: Map<String, Value>, damaged: &mut bool) -> Self {
        let mut s = Self::default();
        for (k, v) in all {
            match (k.as_str(), v) {
                (k @ ("recents" | "projects"), Value::Array(list)) => {
                    let to = if k == "recents" { &mut s.recents } else { &mut s.projects };
                    for r in list {
                        match serde_json::from_value(r) {
                            Ok(r) => to.push(r),
                            Err(_) => *damaged = true,
                        }
                    }
                }
                ("settings", Value::Object(m)) => s.settings = m,
                ("exportFolders", Value::Object(m)) => s.export_folders = m,
                ("recents" | "projects" | "settings" | "exportFolders", _) => *damaged = true,
                (_, v) => {
                    s.other.insert(k, v);
                }
            }
        }
        s
    }

    pub fn save(&self, file: &Path) -> Result<(), String> {
        let text = serde_json::to_string_pretty(self).map_err(|e| e.to_string())?;
        save_whole(file, text.as_bytes())
    }

    /// Puts a design first (at most 30 are kept, one entry each).
    pub fn opened(&mut self, p: &Path, t: i64) {
        self.forget(p);
        self.recents.insert(0, Recent { path: normal(p).to_string_lossy().into_owned(), t });
        self.recents.truncate(MAX_RECENTS);
    }

    pub fn forget(&mut self, p: &Path) {
        let key = path_key(p);
        self.recents.retain(|r| path_key(Path::new(&r.path)) != key);
    }

    /// Puts a project first, one entry each.
    pub fn project_opened(&mut self, dir: &Path, t: i64) {
        self.forget_project(dir);
        self.projects.insert(0, Recent { path: normal(dir).to_string_lossy().into_owned(), t });
        self.projects.truncate(MAX_PROJECTS);
    }
    pub fn forget_project(&mut self, dir: &Path) {
        let key = path_key(dir);
        self.projects.retain(|r| path_key(Path::new(&r.path)) != key);
    }
    /// The listed project a design lies in, the nearest one.
    pub fn project_of(&self, design: &Path) -> Option<PathBuf> {
        normal(design).ancestors().skip(1).find(|d| self.projects.iter().any(|r| path_key(Path::new(&r.path)) == path_key(d))).map(Path::to_path_buf)
    }

    pub fn export_folder(&self, design: &Path) -> Option<PathBuf> {
        let key = path_key(design);
        let (_, folder) = self.export_folders.iter().find(|(k, _)| path_key(Path::new(k)) == key)?;
        Some(PathBuf::from(folder.as_str()?)).filter(|f| f.is_dir())
    }

    /// The last 100 designs' folders are kept, like rememberFolder in extension/exportFolder.ts.
    pub fn set_export_folder(&mut self, design: &Path, folder: &Path) {
        let key = path_key(design);
        let mut all: Vec<_> = std::mem::take(&mut self.export_folders).into_iter().filter(|(k, _)| path_key(Path::new(k)) != key).collect();
        all.push((normal(design).to_string_lossy().into_owned(), plain(folder).to_string_lossy().into()));
        self.export_folders = all.split_off(all.len().saturating_sub(MAX_EXPORT_FOLDERS)).into_iter().collect();
    }

    /// For AppState.recents: { path, name, dir, t, exists }.
    pub fn recents_json(&self) -> Value {
        // A network drive that is switched off can take half a minute to answer: the start page does not wait for it.
        let (tx, rx) = std::sync::mpsc::channel();
        for (i, r) in self.recents.iter().enumerate() {
            let (tx, path) = (tx.clone(), r.path.clone());
            let _ = std::thread::Builder::new().spawn(move || {
                let _ = tx.send((i, Path::new(&path).is_file()));
            });
        }
        drop(tx);
        let mut exists = vec![true; self.recents.len()];
        let until = Instant::now() + Duration::from_millis(1500);
        while let Ok((i, there)) = rx.recv_timeout(until.saturating_duration_since(Instant::now())) {
            exists[i] = there;
        }
        let one = |(r, exists): (&Recent, bool)| {
            let p = Path::new(&r.path);
            let dir = p.parent().map(|d| d.to_string_lossy().into_owned()).unwrap_or_default();
            json!({ "path": r.path, "name": name_of(p), "dir": dir, "t": r.t, "exists": exists })
        };
        self.recents.iter().zip(exists).map(one).collect()
    }
}

// ---------- writing ----------

static SAVING: [Mutex<()>; 16] = [const { Mutex::new(()) }; 16];

pub(crate) struct NotSaved {
    pub io: io::Error,
    /// The file itself is damaged; this is a complete copy of what should be in it.
    pub kept: Option<PathBuf>,
}
impl From<io::Error> for NotSaved {
    fn from(io: io::Error) -> Self {
        NotSaved { io, kept: None }
    }
}

/// save_whole, with the error as it came.
pub(crate) fn replace_file(p: &Path, data: &[u8]) -> Result<(), NotSaved> {
    let target = &follow(p)?;
    // Two saves of one file take turns.
    let _turn = SAVING[path_key(target).bytes().fold(0usize, |a, b| a.wrapping_mul(31).wrapping_add(b as usize)) % SAVING.len()].lock().unwrap_or_else(|e| e.into_inner());
    let old = fs::metadata(target).ok();
    if let Some(m) = &old {
        if m.is_dir() {
            return Err(io::Error::from(ErrorKind::IsADirectory).into());
        }
        if m.permissions().readonly() {
            return Err(io::Error::from(ErrorKind::PermissionDenied).into());
        }
    }
    let dir = target.parent().unwrap_or(Path::new(""));
    if !dir.as_os_str().is_empty() {
        fs::create_dir_all(dir)?;
    }
    let mut hex = [0u8; 6];
    getrandom::fill(&mut hex).map_err(|e| io::Error::other(e.to_string()))?;
    let temp = format!(".superpencil-{}-{:x}.tmp", std::process::id(), hex.iter().fold(0u64, |a, b| a << 8 | *b as u64));
    let mut copy = dir.join(&temp);
    match write_new(&copy, data) {
        Ok(()) => {
            #[cfg(unix)]
            if let Some(m) = &old {
                let _ = fs::set_permissions(&copy, m.permissions());
            }
            if patiently(|| fs::rename(&copy, target)).is_ok() {
                #[cfg(unix)]
                if let Ok(d) = fs::File::open(dir) {
                    let _ = d.sync_all();
                }
                return Ok(());
            }
        }
        // A file that may be changed in a folder that may not: the complete copy goes elsewhere.
        Err(e) if e.kind() == ErrorKind::PermissionDenied && old.is_some() => {
            copy = std::env::temp_dir().join(&temp);
            write_new(&copy, data)?;
        }
        Err(e) => return Err(e.into()),
    }
    // The complete copy is on disk, and something (a program that has the file open) keeps it from taking the file's place.
    let kept = match write_in_place(target, data) {
        Ok(()) => None,
        Err((e, true)) => return Err(NotSaved { io: e, kept: Some(copy) }),
        Err((e, false)) => Some(e),
    };
    let _ = patiently(|| fs::remove_file(&copy));
    kept.map_or(Ok(()), |e| Err(e.into()))
}

/// A file that was not there, complete and on the disk; nothing is left of it when that fails.
pub(crate) fn write_new(p: &Path, data: &[u8]) -> io::Result<()> {
    let mut f = fs::OpenOptions::new().write(true).create_new(true).open(p)?;
    let done = f.write_all(data).and_then(|()| flush(&f));
    drop(f);
    if done.is_err() {
        let _ = patiently(|| fs::remove_file(p));
    }
    done
}

/// Over the old content. The room is taken first, so a full disk is noticed before anything is lost.
/// The flag: the old content is damaged.
fn write_in_place(p: &Path, data: &[u8]) -> Result<(), (io::Error, bool)> {
    let is_new = !p.exists();
    let mut f = fs::OpenOptions::new().write(true).create(true).truncate(false).open(p).map_err(|e| (e, false))?;
    let (old, new) = (f.metadata().map_err(|e| (e, false))?.len(), data.len() as u64);
    if new > old {
        if let Err(e) = f.set_len(new) {
            let as_it_was = f.set_len(old).is_ok();
            drop(f);
            if is_new {
                let _ = fs::remove_file(p);
            }
            return Err((e, !as_it_was));
        }
    }
    f.write_all(data).and_then(|()| f.set_len(new)).and_then(|()| flush(&f)).map_err(|e| (e, true))
}

fn flush(f: &fs::File) -> io::Result<()> {
    match f.sync_all() {
        // Some network and virtual drives have nothing to flush.
        Err(e) if matches!(e.kind(), ErrorKind::Unsupported | ErrorKind::InvalidInput) => Ok(()),
        r => r,
    }
}

/// The file a link stands for, there or not; anything else is itself.
fn follow(p: &Path) -> io::Result<PathBuf> {
    let mut at = p.to_path_buf();
    for _ in 0..40 {
        if !fs::symlink_metadata(&at).is_ok_and(|m| m.is_symlink()) {
            return Ok(at);
        }
        let to = fs::read_link(&at)?;
        at = at.parent().unwrap_or(Path::new("")).join(to);
    }
    Err(io::Error::other("the link leads round in a circle"))
}

/// Another program has the file open and shares it with nobody.
pub(crate) fn in_use(e: &io::Error) -> bool {
    e.kind() == ErrorKind::ResourceBusy || cfg!(windows) && matches!(e.raw_os_error(), Some(32 | 33))
}

/// Virus scanners and backup programs hold a file for a moment: try again shortly.
pub(crate) fn patiently<T>(mut f: impl FnMut() -> io::Result<T>) -> io::Result<T> {
    for i in 1..=8 {
        match f() {
            Err(e) if in_use(&e) || cfg!(windows) && e.kind() == ErrorKind::PermissionDenied => std::thread::sleep(Duration::from_millis(20 * i)),
            r => return r,
        }
    }
    f()
}

/// UTF-8, or UTF-16 with its mark (Windows PowerShell writes that); None when it is not text.
/// A small text file, whatever its encoding. `None` when it cannot be read.
pub(crate) fn read_text(p: &Path) -> Option<String> {
    patiently(|| fs::read(p)).ok().and_then(decode_text)
}

fn decode_text(mut bytes: Vec<u8>) -> Option<String> {
    let wide = |f: fn([u8; 2]) -> u16| {
        let units = bytes[2..].chunks(2).map(|c| Some(f(c.try_into().ok()?))).collect::<Option<Vec<_>>>()?;
        String::from_utf16(&units).ok()
    };
    match &bytes[..] {
        [0xff, 0xfe, ..] => return wide(u16::from_le_bytes),
        [0xfe, 0xff, ..] => return wide(u16::from_be_bytes),
        [0xef, 0xbb, 0xbf, ..] => drop(bytes.drain(..3)),
        _ => {}
    }
    String::from_utf8(bytes).ok()
}

// ---------- paths ----------

pub(crate) fn name_of(p: &Path) -> String {
    p.file_name().unwrap_or(p.as_os_str()).to_string_lossy().into_owned()
}

/// Without the `\\?\` that Windows puts before resolved paths.
pub(crate) fn plain(p: &Path) -> PathBuf {
    if cfg!(windows) {
        if let Some(rest) = p.to_str().and_then(|s| s.strip_prefix(r"\\?\")) {
            if rest.get(..4).is_some_and(|s| s.eq_ignore_ascii_case(r"UNC\")) {
                return PathBuf::from(format!(r"\\{}", &rest[4..]));
            }
            if matches!(rest.as_bytes(), [d, b':', b'\\', ..] if d.is_ascii_alphabetic()) {
                return PathBuf::from(rest);
            }
        }
    }
    p.to_path_buf()
}

/// "." and ".." worked out in the text of the path, without looking at the disk.
pub(crate) fn fold(p: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for c in p.components() {
        match c {
            Component::CurDir => {}
            Component::ParentDir => {
                if matches!(out.components().next_back(), Some(Component::Normal(_))) {
                    out.pop();
                } else if !out.has_root() {
                    out.push("..");
                }
            }
            c => out.push(c),
        }
    }
    out
}

/// The full path, written the usual way. Links are left as they are.
pub(crate) fn normal(p: &Path) -> PathBuf {
    let p = plain(p);
    fold(&std::path::absolute(&p).unwrap_or(p))
}

/// Equal for two spellings of one path.
pub(crate) fn path_key(p: &Path) -> String {
    let s = normal(p).to_string_lossy().into_owned();
    if ANY_CASE { s.to_lowercase() } else { s }
}

/// Links followed; a file that is not there yet by the folder it would be in.
fn real(p: &Path) -> PathBuf {
    let p = normal(p);
    fs::canonicalize(&p)
        .or_else(|e| match (p.parent(), p.file_name()) {
            (Some(dir), Some(name)) => fs::canonicalize(dir).map(|d| d.join(name)),
            _ => Err(e),
        })
        .map(|r| plain(&r))
        .unwrap_or(p)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn folds_dots_in_the_text_only() {
        let sep = |s: &str| PathBuf::from(s.replace('/', std::path::MAIN_SEPARATOR_STR));
        assert_eq!(fold(Path::new("a/./b/../c")), sep("a/c"));
        assert_eq!(fold(Path::new("/a/../../../b")), sep("/b"));
        assert_eq!(fold(Path::new("../a")), sep("../a"));
        assert_eq!(fold(Path::new("../../a")), sep("../../a"));
    }

    #[cfg(windows)]
    #[test]
    fn resolved_windows_paths_read_the_usual_way() {
        assert_eq!(plain(Path::new(r"\\?\C:\a\b.spen")), Path::new(r"C:\a\b.spen"));
        assert_eq!(plain(Path::new(r"\\?\UNC\srv\share\b.spen")), Path::new(r"\\srv\share\b.spen"));
        for odd in [r"\\?\GLOBALROOT\Device\x", r"\\.\C:\x", r"\\?\Volume{1}\x"] {
            assert_eq!(plain(Path::new(odd)), Path::new(odd));
        }
    }

    /// A junction stands in for a file link, which Windows does not let everyone make.
    #[cfg(windows)]
    #[test]
    fn follows_links() {
        let t = tempfile::tempdir().unwrap();
        let (to, at) = (t.path().join("to"), t.path().join("at"));
        fs::create_dir(&to).unwrap();
        assert!(std::process::Command::new("cmd").args(["/c", "mklink", "/J"]).arg(&at).arg(&to).output().unwrap().status.success());
        assert_eq!(path_key(&follow(&at).unwrap()), path_key(&to));
        assert_eq!(follow(&to).unwrap(), to);
        // To a place that is gone, too: that is where the file belongs.
        fs::remove_dir(&to).unwrap();
        assert_eq!(path_key(&follow(&at).unwrap()), path_key(&to));
    }

    #[test]
    fn in_place_writes_leave_nothing_of_a_longer_file() {
        let dir = tempfile::tempdir().unwrap();
        let f = dir.path().join("a.spen");
        assert!(write_in_place(&f, b"a long first text").is_ok());
        assert!(write_in_place(&f, b"short").is_ok());
        assert_eq!(fs::read(&f).unwrap(), b"short");
        assert!(write_in_place(&f, b"longer than that").is_ok());
        assert_eq!(fs::read(&f).unwrap(), b"longer than that");
    }
}
