//! Version history. Counterpart of extension/history.ts (on disk, the very same folders and files: both programs use them
//! at the same time) and of HistorySession / thin / sameAgain in src/editor/historyCore.ts (when a version is kept).
//! A folder per design, `<hash of its path>/`: each version is the design's own text, gzipped (`<id>.json.gz`), with a small
//! picture (`<id>.jpg`) and one list for all of them (index.json, and index.bak.json from the change before).
//! A change here that touches the format has to be made in history.ts too; tests/history-rust.mjs runs one against the other.
use base64::engine::general_purpose::{GeneralPurpose, GeneralPurposeConfig, STANDARD};
use base64::Engine;
use chrono::{Datelike, TimeZone, Timelike};
use serde_json::{json, Map, Value};
use sha1::{Digest, Sha1};
use std::collections::{HashMap, HashSet, VecDeque};
use std::fs;
use std::io::{self, ErrorKind, Read, Write};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{channel, Receiver, Sender};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, OnceLock, PoisonError};
use std::time::{Duration, Instant, SystemTime};

const DATA: &str = ".json.gz";
const LOCK_STALE_MS: u128 = 15_000;
const DAMAGED: &str = "the file of that version is damaged, so it cannot be opened";
const LIST_IN_USE: &str = "the version history is in use by another program, try again in a moment";
const VERSION_IN_USE: &str = "that version is in use by another program, try again in a moment";

/// Versions removed for their age in one go, and the pause after which none are (the clock may simply be wrong).
const MOST_BY_AGE: usize = 5;
const HOUR: i64 = 3_600_000;
const DAY: i64 = 24 * HOUR;
const JUMP_MS: i64 = 7 * DAY;
const GONE_MS: i64 = 365 * DAY;
/// The newest versions the size limits never touch, however large they are.
const ALWAYS: usize = 5;

const AUTO_MS: u64 = 10 * 60_000;
const BURST_MS: i64 = 2 * 60_000;
/// An AI that never pauses still gets a new "Before AI edit" this often.
const BURST_MAX_MS: i64 = 30 * 60_000;
/// How long a closing window waits for its last version.
const CLOSE_MS: u64 = 4000;

#[derive(Clone, Copy)]
pub(crate) struct Caps {
    pub count: usize,
    pub bytes: f64,
}
pub(crate) const CAPS: Caps = Caps { count: 200, bytes: 200.0 * 1024.0 * 1024.0 };

/// The time in milliseconds; tests bring their own.
pub(crate) type Clock = Arc<dyn Fn() -> i64 + Send + Sync>;
fn real_clock() -> Clock {
    Arc::new(crate::now_ms)
}

/// `~/.pen-editor/history`
pub fn history_root() -> PathBuf {
    crate::pen_home().join("history")
}

fn complain(e: &str) {
    // Not eprintln!: that panics when nobody listens any more.
    let _ = writeln!(io::stderr(), "[pen-editor] version history: {e}");
}

// ---------- small things JavaScript does its own way ----------

/// `String(v)`, for what the page sends.
fn js_string(v: Option<&Value>) -> String {
    match v {
        None => "undefined".into(),
        Some(Value::String(s)) => s.clone(),
        Some(v) => v.to_string(),
    }
}

/// `String(v ?? '')`
fn js_text(v: Option<&Value>) -> String {
    match v {
        None | Some(Value::Null) => String::new(),
        v => js_string(v),
    }
}

fn js_trim(s: &str) -> &str {
    s.trim_matches(|c: char| c == '\u{feff}' || (c.is_whitespace() && c != '\u{85}'))
}

/// `s.slice(0, most)`, which counts UTF-16 units; a character is never cut in half.
fn js_cut(s: &str, most: usize) -> String {
    let mut n = 0;
    s.chars()
        .take_while(|c| {
            n += c.len_utf16();
            n <= most
        })
        .collect()
}

fn truthy(v: Option<&Value>) -> bool {
    match v {
        None | Some(Value::Null) => false,
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64() != Some(0.0),
        Some(Value::String(s)) => !s.is_empty(),
        Some(_) => true,
    }
}

/// A number the way JSON.stringify writes it: 5, not 5.0.
fn number(n: f64) -> Value {
    if n.fract() == 0.0 && n.abs() < 9e15 {
        Value::from(n as i64)
    } else {
        Value::from(n)
    }
}

fn base36(t: i64) -> String {
    let mut n = t.max(0) as u64;
    let mut out = Vec::new();
    loop {
        out.push(b"0123456789abcdefghijklmnopqrstuvwxyz"[(n % 36) as usize]);
        n /= 36;
        if n == 0 {
            break;
        }
    }
    out.iter().rev().map(|&b| b as char).collect()
}

fn from_base36(s: &str) -> f64 {
    s.chars().fold(0.0, |a, c| a * 36.0 + f64::from(c.to_digit(36).unwrap_or(0)))
}

/// `Buffer.from(s, 'base64')`: takes what it can read.
fn lenient_base64(s: &str) -> Vec<u8> {
    let mut b: Vec<u8> = s
        .bytes()
        .take_while(|&c| c != b'=')
        .filter_map(|c| match c {
            b'-' => Some(b'+'),
            b'_' => Some(b'/'),
            c if c.is_ascii_alphanumeric() || c == b'+' || c == b'/' => Some(c),
            _ => None,
        })
        .collect();
    if b.len() % 4 == 1 {
        b.pop();
    }
    let loose = GeneralPurposeConfig::new().with_encode_padding(false).with_decode_allow_trailing_bits(true).with_decode_padding_mode(base64::engine::DecodePaddingMode::Indifferent);
    GeneralPurpose::new(&base64::alphabet::STANDARD, loose).decode(b).unwrap_or_default()
}

/// JavaScript may cut a name in the middle of an emoji and writes the half that is left as `\ud83d`, which is no
/// character: without this the whole list would count as damaged.
fn without_half_characters(text: &str) -> String {
    let b = text.as_bytes();
    let unit = |i: usize| (b.get(i) == Some(&b'\\') && b.get(i + 1) == Some(&b'u')).then(|| text.get(i + 2..i + 6).and_then(|h| u32::from_str_radix(h, 16).ok())).flatten();
    let mut out = String::with_capacity(text.len());
    let (mut i, mut from) = (0, 0);
    while i < b.len() {
        if b[i] != b'\\' {
            i += 1;
            continue;
        }
        let Some(u) = unit(i) else {
            i += 2;
            continue;
        };
        if (0xd800..0xdc00).contains(&u) && unit(i + 6).is_some_and(|l| (0xdc00..0xe000).contains(&l)) {
            i += 12;
            continue;
        }
        if (0xd800..0xe000).contains(&u) {
            out.push_str(&text[from..i]);
            out.push_str("\\ufffd");
            from = i + 6;
        }
        i += 6;
    }
    out.push_str(text.get(from..).unwrap_or(""));
    out
}

fn random_hex() -> String {
    let mut b = [0u8; 3];
    if getrandom::fill(&mut b).is_err() {
        let n = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).map(|d| d.subsec_nanos()).unwrap_or(0);
        b.copy_from_slice(&(n / 100).to_le_bytes()[..3]);
    }
    hex(&b)
}

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

fn sha1_hex(s: &str) -> String {
    hex(&Sha1::digest(s.as_bytes()))
}

// ---------- the folder of a design ----------

/// The path as text, without the `\\?\` Rust's `canonicalize` puts before it on Windows.
fn plain(file: &Path) -> String {
    let s = file.to_string_lossy();
    if cfg!(windows) {
        if let Some(rest) = s.strip_prefix(r"\\?\UNC\") {
            return format!(r"\\{rest}");
        }
        if let Some(rest) = s.strip_prefix(r"\\?\") {
            return rest.to_string();
        }
    }
    s.into_owned()
}

/// Node's `path.resolve`. Not `std::path::absolute`: Windows drops dots and spaces at the end of a name, Node does not.
#[cfg(windows)]
fn resolve(file: &Path) -> String {
    let mut s = plain(file).replace('/', "\\");
    let drive = |s: &str| s.len() >= 2 && s.as_bytes()[0].is_ascii_alphabetic() && s.as_bytes()[1] == b':';
    if !s.starts_with(r"\\") && !(drive(&s) && s[2..].starts_with('\\')) {
        let cwd = std::env::current_dir().map(|d| plain(&d)).unwrap_or_default();
        s = if s.starts_with('\\') {
            format!("{}{s}", cwd.get(..2).unwrap_or("C:"))
        } else if !drive(&s) {
            format!("{cwd}\\{s}")
        } else if cwd.get(..2).is_some_and(|d| d.eq_ignore_ascii_case(&s[..2])) {
            format!("{cwd}\\{}", &s[2..])
        } else {
            format!("{}\\{}", &s[..2], &s[2..])
        };
    }
    let (root, rest) = if s.starts_with(r"\\") {
        let mut parts = s.trim_start_matches('\\').splitn(3, '\\');
        let (server, share) = (parts.next().unwrap_or(""), parts.next().unwrap_or(""));
        (format!(r"\\{server}\{share}\"), parts.next().unwrap_or("").to_string())
    } else {
        (s[..3].to_string(), s[3..].to_string())
    };
    root + &tidied(&rest, '\\')
}

#[cfg(not(windows))]
fn resolve(file: &Path) -> String {
    let s = plain(file);
    let whole = if s.starts_with('/') { s } else { format!("{}/{s}", std::env::current_dir().map(|d| plain(&d)).unwrap_or_default()) };
    format!("/{}", tidied(&whole, '/'))
}

/// A path without its root: no empty parts, no `.` and no `..`.
fn tidied(rest: &str, sep: char) -> String {
    let mut out: Vec<&str> = Vec::new();
    for p in rest.split(sep) {
        match p {
            "" | "." => {}
            ".." => {
                out.pop();
            }
            p => out.push(p),
        }
    }
    out.join(&sep.to_string())
}

fn path_key(file: &Path) -> String {
    let p = resolve(file);
    // Rust and JavaScript follow the same Unicode rules here, those for more than one character included.
    if cfg!(windows) {
        p.to_lowercase()
    } else {
        p
    }
}

pub(crate) fn history_dir_of(file: &Path, root: &Path) -> PathBuf {
    root.join(&sha1_hex(&path_key(file))[..20])
}

// ---------- files ----------

/// ENOENT or ENOTDIR, as Node names them.
fn is_missing(e: &io::Error) -> bool {
    // An impossible name, an impossible path.
    matches!(e.kind(), ErrorKind::NotFound | ErrorKind::NotADirectory) || (cfg!(windows) && matches!(e.raw_os_error(), Some(123 | 161)))
}

/// Virus scanners and backup programs hold a file for a moment: try again shortly. "Not there" is an answer.
fn patiently<T>(mut f: impl FnMut() -> io::Result<T>) -> io::Result<T> {
    let mut i = 0;
    loop {
        match f() {
            Err(e) if !is_missing(&e) && i < 8 => {
                i += 1;
                std::thread::sleep(Duration::from_millis(20 * i));
            }
            r => return r,
        }
    }
}

/// Whether the file is gone now.
fn erased(file: &Path) -> bool {
    match patiently(|| fs::remove_file(file)) {
        Ok(()) => true,
        Err(e) => is_missing(&e),
    }
}

fn rename_over(from: &Path, to: &Path) -> io::Result<()> {
    patiently(|| fs::rename(from, to)).inspect_err(|_| {
        let _ = fs::remove_file(from);
    })
}

/// Writes beside the target and renames, so another program never reads half a file.
fn write_whole(target: &Path, data: &[u8]) -> io::Result<()> {
    let mut tmp = target.as_os_str().to_owned();
    tmp.push(format!(".{}-{}.tmp", std::process::id(), random_hex()));
    let tmp = PathBuf::from(tmp);
    fs::write(&tmp, data).inspect_err(|_| {
        let _ = fs::remove_file(&tmp);
    })?;
    rename_over(&tmp, target)
}

/// How long ago a file was written, whichever way the clock was wrong.
fn age_ms(m: &fs::Metadata) -> Option<u128> {
    let t = m.modified().ok()?;
    Some(match SystemTime::now().duration_since(t) {
        Ok(d) => d.as_millis(),
        Err(e) => e.duration().as_millis(),
    })
}

fn is_id(s: &str) -> bool {
    s.split_once('-').is_some_and(|(t, r)| {
        !t.is_empty() && !r.is_empty() && t.bytes().all(|c| c.is_ascii_digit() || c.is_ascii_lowercase()) && r.bytes().all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
    })
}

/// One entry of the list: `{ id, t, reason, name?, hash, bytes, pic? }`. Kept as it was read, so what another release
/// of the extension adds to it stays.
#[derive(Clone, Debug)]
pub(crate) struct Version(pub Map<String, Value>);

impl Version {
    fn str(&self, k: &str) -> &str {
        self.0.get(k).and_then(Value::as_str).unwrap_or("")
    }
    pub fn id(&self) -> &str {
        self.str("id")
    }
    pub fn t(&self) -> f64 {
        self.0.get("t").and_then(Value::as_f64).unwrap_or(0.0)
    }
    pub fn reason(&self) -> &str {
        self.str("reason")
    }
    fn hash(&self) -> &str {
        self.str("hash")
    }
    fn bytes(&self) -> f64 {
        self.0.get("bytes").and_then(Value::as_f64).unwrap_or(0.0)
    }
    fn named(&self) -> bool {
        truthy(self.0.get("name"))
    }
    fn has_picture(&self) -> bool {
        truthy(self.0.get("pic"))
    }
    /// Kept until the user deletes it: named, or kept by hand.
    fn pinned(&self) -> bool {
        self.named() || self.reason() == "manual"
    }
    /// Kept by the clock or a save: over the limits these go before the ones that mark a moment worth going back to.
    fn routine(&self) -> bool {
        matches!(self.reason(), "auto" | "saved")
    }
    fn set(&mut self, k: &str, v: impl Into<Value>) {
        self.0.insert(k.into(), v.into());
    }

    fn read(v: &Value) -> Option<Version> {
        let o = v.as_object()?;
        let t = o.get("t")?.as_f64()?;
        if !o.get("id")?.as_str().is_some_and(is_id) {
            return None;
        }
        let bytes = match o.get("bytes") {
            Some(Value::String(s)) => s.trim().parse().ok().filter(|n: &f64| n.is_finite()),
            b => b.and_then(Value::as_f64),
        };
        let mut v = Version(o.clone());
        v.set("t", number(t));
        v.set("bytes", number(bytes.unwrap_or(0.0)));
        v.set("hash", js_text(o.get("hash")));
        Some(v)
    }
}

fn sort(list: &mut [Version]) {
    list.sort_by(|a, b| a.t().total_cmp(&b.t()));
}

fn values(list: Vec<Version>) -> Vec<Value> {
    list.into_iter().map(|v| Value::Object(v.0)).collect()
}

/// Where the version to compare a new one with is: the newest, leaving out any from the future (a clock that was wrong once).
fn latest(list: &[Version], t: i64) -> Option<usize> {
    list.iter().rposition(|v| v.t() <= t as f64 + 300_000.0)
}

struct Index {
    file: String,
    versions: Vec<Version>,
}

/// The list of versions in a folder; None when there is none or it is damaged. One that cannot be read now is an error.
fn read_index(file: &Path) -> Result<Option<Index>, String> {
    let data = match patiently(|| fs::read(file)) {
        Ok(d) => d,
        Err(e) if is_missing(&e) => return Ok(None),
        Err(_) => return Err(LIST_IN_USE.into()),
    };
    let text = String::from_utf8_lossy(&data);
    let Ok(o) = serde_json::from_str::<Value>(&text).or_else(|_| serde_json::from_str(&without_half_characters(&text))) else { return Ok(None) };
    let Some(list) = o.get("versions").and_then(Value::as_array) else { return Ok(None) };
    Ok(Some(Index { file: o.get("file").and_then(Value::as_str).unwrap_or("").into(), versions: list.iter().filter_map(Version::read).collect() }))
}

// ---------- which versions go ----------

/// The ids to let go of; see `thin` in historyCore.ts, which this follows line by line.
pub(crate) fn thin(versions: &[Version], now: i64, caps: Caps, most_by_age: usize) -> Vec<String> {
    let now = now as f64;
    let mut list: Vec<&Version> = versions.iter().collect();
    list.sort_by(|a, b| a.t().total_cmp(&b.t()));
    let mut order = Vec::new();
    let mut gone: HashSet<&str> = HashSet::new();
    let newest: HashSet<&str> = list.iter().rev().take(ALWAYS).map(|v| v.id()).collect();

    // Everything is kept for a day, then one an hour for a week, then one a day.
    let mut buckets: Vec<Vec<&Version>> = Vec::new();
    let mut bucket_of = HashMap::new();
    for (i, v) in list.iter().enumerate() {
        let age = now - v.t();
        if age <= DAY as f64 || v.pinned() || i + 1 == list.len() {
            continue;
        }
        let d = if v.t() >= 0.0 { chrono::Local.timestamp_millis_opt(v.t() as i64).earliest() } else { None };
        let key = d.map(|d| (d.year(), d.ordinal(), if age <= (7 * DAY) as f64 { Some(d.hour()) } else { None }));
        let at = *bucket_of.entry(key).or_insert_with(|| {
            buckets.push(Vec::new());
            buckets.len() - 1
        });
        buckets[at].push(v);
    }
    for b in &buckets {
        let stays = b.iter().position(|v| v.reason() == "ai").unwrap_or(b.len() - 1);
        for (i, v) in b.iter().enumerate() {
            if i != stays && gone.len() < most_by_age && gone.insert(v.id()) {
                order.push(v.id().to_string());
            }
        }
    }

    // Over the limits: routine versions first, and of those the ones closest to their neighbours.
    let mut left: Vec<&Version> = list.into_iter().filter(|v| !gone.contains(v.id())).collect();
    let mut bytes: f64 = left.iter().map(|v| v.bytes()).sum();
    while left.len() > caps.count || bytes > caps.bytes {
        let free = |v: &Version| !v.pinned() && !newest.contains(v.id());
        let routine = left.iter().any(|v| v.routine() && free(v));
        let mut pick = None;
        let mut least = f64::INFINITY;
        for (i, v) in left.iter().enumerate() {
            if !free(v) || (routine && !v.routine()) {
                continue;
            }
            // How much of the past it alone stands for, against how long ago that was. The oldest goes last of all.
            let score = if i > 0 { (left.get(i + 1).map_or(now, |n| n.t()) - left[i - 1].t()) / (now - v.t() + 60_000.0) } else { f64::MAX };
            if score < least {
                least = score;
                pick = Some(i);
            }
        }
        let Some(pick) = pick else { break };
        let v = left.remove(pick);
        bytes -= v.bytes();
        order.push(v.id().to_string());
    }
    order
}

/// The design has not changed since the newest version, and there is a new reason to keep it: the entry stays one entry,
/// but tells the reason that matters most. None when nothing changes.
fn same_again(last: &Version, reason: &str, name: Option<&str>, t: i64) -> Option<Version> {
    let weak = matches!(last.reason(), "saved" | "auto" | "opened" | "found") && !last.named() && matches!(reason, "ai" | "restore");
    if reason != "manual" && !weak {
        return None;
    }
    let mut v = last.clone();
    v.set("reason", reason);
    v.set("t", t);
    if let (Some(n), "manual") = (name, reason) {
        v.set("name", n);
    }
    Some(v)
}

// ---------- the versions of one design on disk ----------

#[derive(Clone)]
pub(crate) struct Picture {
    pub data_url: String,
    pub of: String,
}

#[derive(Default)]
pub(crate) struct Opts<'a> {
    pub name: Option<&'a str>,
    pub picture: Option<&'a Picture>,
    pub t: Option<i64>,
}

enum ReadError {
    Gone,
    InUse,
    Damaged,
}

/// The file that says a change is being made; gone again when this is dropped.
struct Lock(PathBuf);
impl Drop for Lock {
    fn drop(&mut self) {
        erased(&self.0);
    }
}

/// Whether a lock file that could not be made may be possible in a moment (EEXIST, EPERM and EBUSY in Node).
fn lock_is_taken(e: &io::Error) -> bool {
    let raw = e.raw_os_error();
    e.kind() == ErrorKind::AlreadyExists || if cfg!(windows) { matches!(raw, Some(5 | 32 | 33)) } else { matches!(raw, Some(1 | 16)) }
}

pub(crate) struct DiskStore {
    file: String,
    key: String,
    pub dir: PathBuf,
    caps: Caps,
    clock: Clock,
}

impl DiskStore {
    pub fn new(file: &Path, root: &Path) -> Self {
        Self::with(file, root, CAPS, real_clock())
    }

    pub fn with(file: &Path, root: &Path, caps: Caps, clock: Clock) -> Self {
        DiskStore { file: plain(file), key: path_key(file), dir: history_dir_of(file, root), caps, clock }
    }

    fn at(&self, id: &str, ext: &str) -> Result<PathBuf, String> {
        if !is_id(id) {
            return Err("no such version".into());
        }
        Ok(self.dir.join(format!("{id}{ext}")))
    }

    /// Oldest first.
    pub fn list(&self) -> Result<Vec<Version>, String> {
        let names = match patiently(|| fs::read_dir(&self.dir)?.map(|e| e.map(|e| e.file_name().to_string_lossy().into_owned())).collect::<io::Result<Vec<_>>>()) {
            Ok(n) => n,
            Err(e) if is_missing(&e) => return Ok(Vec::new()),
            Err(_) => return Err(LIST_IN_USE.into()),
        };
        let stored: Vec<&str> = names.iter().filter_map(|n| n.strip_suffix(DATA)).filter(|id| is_id(id)).collect();
        let index = match read_index(&self.dir.join("index.json"))? {
            Some(i) => Some(i),
            None => read_index(&self.dir.join("index.bak.json"))?,
        };
        let there: HashSet<&str> = stored.iter().copied().collect();
        let mut list: Vec<Version> = index.map(|i| i.versions).unwrap_or_default().into_iter().filter(|v| there.contains(v.id())).collect();
        // Versions the list does not know (it was damaged, or a crash came before it was written): their ids start with the time.
        let known: HashSet<String> = list.iter().map(|v| v.id().to_string()).collect();
        for id in stored.into_iter().filter(|id| !known.contains(*id)) {
            let size = fs::metadata(self.at(id, DATA)?).map(|m| m.len()).unwrap_or(0);
            let mut v = Map::new();
            v.insert("id".into(), id.into());
            v.insert("t".into(), number(from_base36(id.split('-').next().unwrap_or(""))));
            v.insert("reason".into(), "found".into());
            v.insert("hash".into(), "".into());
            v.insert("bytes".into(), size.into());
            if names.iter().any(|n| n.strip_suffix(".jpg") == Some(id)) {
                v.insert("pic".into(), "the design".into());
            }
            list.push(Version(v));
        }
        sort(&mut list);
        Ok(list)
    }

    /// Keeps a version. The same text as the newest one makes no new entry: that one is returned (see `same_again`).
    pub fn add(&self, text: &str, reason: &str, opts: Opts) -> Result<Version, String> {
        let hash = sha1_hex(text);
        let t = opts.t.unwrap_or_else(|| (self.clock)());
        // Usually nothing changed since the last one: found out before compressing anything.
        let list = self.list()?;
        if latest(&list, t).is_some_and(|i| list[i].hash() == hash) {
            let _lock = self.lock()?;
            if let Some(v) = self.again(self.list()?, &hash, reason, opts.name, t)? {
                return Ok(v);
            }
        }
        fs::create_dir_all(&self.dir).map_err(|e| e.to_string())?;
        let id = format!("{}-{}", base36(t), random_hex());
        let mut gz = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::default());
        let data = gz.write_all(text.as_bytes()).and_then(|_| gz.finish()).map_err(|e| e.to_string())?;
        let tmp = self.dir.join(format!("{id}.new.tmp"));
        let unwritten = |e: String| {
            erased(&tmp);
            e
        };
        fs::write(&tmp, &data).map_err(|e| unwritten(e.to_string()))?;

        let _lock = self.lock().map_err(unwritten)?;
        let mut list = self.list().map_err(unwritten)?;
        // Another window of this design kept the same thing meanwhile?
        if let Some(twin) = self.again(list.clone(), &hash, reason, opts.name, t).map_err(unwritten)? {
            erased(&tmp);
            return Ok(twin);
        }
        rename_over(&tmp, &self.at(&id, DATA)?).map_err(|e| e.to_string())?;
        let mut v = Version(Map::new());
        v.set("id", id.as_str());
        v.set("t", t);
        v.set("reason", reason);
        v.set("hash", hash);
        v.set("bytes", data.len());
        if let Some(n) = opts.name.filter(|n| !n.is_empty()) {
            v.set("name", n);
        }
        if let Some(p) = opts.picture {
            let _ = self.write_picture(&mut v, p);
        }
        let now = (self.clock)();
        let jumped = now as f64 - latest(&list, t).map_or(0.0, |i| list[i].t()) > JUMP_MS as f64;
        list.push(v.clone());
        sort(&mut list);
        if let Err(e) = self.write(&list) {
            // Not in the list: it would come back later as a version nobody asked for.
            self.erase(&id);
            return Err(e);
        }
        let mut gone: HashSet<String> = thin(&list, t.max(now), self.caps, if jumped { 0 } else { MOST_BY_AGE }).into_iter().filter(|x| *x != id).collect();
        if !gone.is_empty() {
            // One that cannot be deleted right now stays in the list, for the next time.
            gone.retain(|x| self.erase(x));
            list.retain(|x| !gone.contains(x.id()));
            let _ = self.write(&list);
        }
        self.tidy();
        Ok(v)
    }

    /// The newest version when it is this very text and can still be read, with the new reason if that one matters more.
    fn again(&self, mut list: Vec<Version>, hash: &str, reason: &str, name: Option<&str>, t: i64) -> Result<Option<Version>, String> {
        let Some(i) = latest(&list, t).filter(|&i| list[i].hash() == hash && self.intact(list[i].id())) else { return Ok(None) };
        if let Some(next) = same_again(&list[i], reason, name.filter(|n| !n.is_empty()), t) {
            list[i] = next;
            self.write(&list)?;
        }
        Ok(Some(list.swap_remove(i)))
    }

    fn data(&self, file: &Path) -> Result<Vec<u8>, ReadError> {
        let data = patiently(|| fs::read(file)).map_err(|e| if is_missing(&e) { ReadError::Gone } else { ReadError::InUse })?;
        let mut out = Vec::new();
        flate2::read::GzDecoder::new(&data[..]).read_to_end(&mut out).map_err(|_| ReadError::Damaged)?;
        Ok(out)
    }

    pub fn read(&self, id: &str) -> Result<String, String> {
        match self.data(&self.at(id, DATA)?) {
            Ok(b) => Ok(String::from_utf8(b).unwrap_or_else(|e| String::from_utf8_lossy(e.as_bytes()).into_owned())),
            Err(ReadError::Gone) => Err("that version is no longer there".into()),
            Err(ReadError::InUse) => Err(VERSION_IN_USE.into()),
            Err(ReadError::Damaged) => Err(DAMAGED.into()),
        }
    }

    /// Whether a version can still be read back; only a file that is damaged or gone says no.
    fn intact(&self, id: &str) -> bool {
        self.at(id, DATA).is_ok_and(|f| matches!(self.data(&f), Ok(_) | Err(ReadError::InUse)))
    }

    pub fn picture(&self, id: &str) -> Result<Option<String>, String> {
        let b = fs::read(self.at(id, ".jpg")?).ok();
        Ok(b.map(|b| format!("data:image/jpeg;base64,{}", STANDARD.encode(b))))
    }

    pub fn set_picture(&self, id: &str, picture: &Picture) -> Result<(), String> {
        self.change(id, |v| self.write_picture(v, picture))
    }

    pub fn rename(&self, id: &str, name: &str) -> Result<(), String> {
        self.change(id, |v| {
            let n = js_cut(js_trim(name), 80);
            if n.is_empty() {
                v.0.shift_remove("name");
            } else {
                v.set("name", n);
            }
            Ok(())
        })
    }

    pub fn remove(&self, id: &str) -> Result<(), String> {
        self.at(id, DATA)?;
        let _lock = self.lock()?;
        if !self.erase(id) {
            return Err(VERSION_IN_USE.into());
        }
        let mut list = self.list()?;
        list.retain(|v| v.id() != id);
        self.write(&list)
    }

    fn write_picture(&self, v: &mut Version, picture: &Picture) -> Result<(), String> {
        let Some(b64) = picture.data_url.strip_prefix("data:image/jpeg;base64,").filter(|s| !s.is_empty() && !s.contains(['\n', '\r'])) else { return Ok(()) };
        let b = lenient_base64(b64);
        write_whole(&self.at(v.id(), ".jpg")?, &b).map_err(|e| e.to_string())?;
        let of = js_cut(&picture.of, 60);
        v.set("pic", if of.is_empty() { "the design".into() } else { of });
        v.set("bytes", number(v.bytes() + b.len() as f64));
        Ok(())
    }

    fn change(&self, id: &str, f: impl FnOnce(&mut Version) -> Result<(), String>) -> Result<(), String> {
        let _lock = self.lock()?;
        let mut list = self.list()?;
        let Some(v) = list.iter_mut().find(|v| v.id() == id) else { return Ok(()) };
        f(v)?;
        self.write(&list)
    }

    fn write(&self, list: &[Version]) -> Result<(), String> {
        let index = self.dir.join("index.json");
        // Only a list that can be read replaces the spare copy.
        if read_index(&index)?.is_some() {
            let _ = fs::copy(&index, self.dir.join("index.bak.json"));
        }
        let o = json!({ "file": self.file, "versions": list.iter().map(|v| &v.0).collect::<Vec<_>>() });
        let mut out = Vec::new();
        let mut json = serde_json::Serializer::with_formatter(&mut out, serde_json::ser::PrettyFormatter::with_indent(b" "));
        serde::Serialize::serialize(&o, &mut json).map_err(|e| e.to_string())?;
        write_whole(&index, &out).map_err(|e| e.to_string())
    }

    /// Deletes a version's files; false when it is still there.
    fn erase(&self, id: &str) -> bool {
        let (Ok(data), Ok(picture)) = (self.at(id, DATA), self.at(id, ".jpg")) else { return false };
        if !erased(&data) {
            return false;
        }
        erased(&picture);
        true
    }

    /// What a crash left half written, and pictures without their version. Never a version: `list` finds those again.
    fn tidy(&self) {
        let Ok(dir) = fs::read_dir(&self.dir) else { return };
        let names: HashSet<String> = dir.flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect();
        for n in &names {
            if !n.ends_with(".tmp") && !n.strip_suffix(".jpg").is_some_and(|id| !names.contains(&format!("{id}{DATA}"))) {
                continue;
            }
            let f = self.dir.join(n);
            let old = fs::metadata(&f).and_then(|m| m.modified()).ok().and_then(|t| SystemTime::now().duration_since(t).ok());
            if old.is_some_and(|d| d.as_millis() > HOUR as u128) {
                erased(&f);
            }
        }
    }

    /// One change at a time, across every window of the app and of VS Code that has the design open.
    fn lock(&self) -> Result<Lock, String> {
        let lock = self.dir.join("lock");
        fs::create_dir_all(&self.dir).map_err(|e| e.to_string())?;
        let mut i = 0;
        loop {
            match fs::OpenOptions::new().write(true).create_new(true).open(&lock) {
                Ok(_) => return Ok(Lock(lock)),
                Err(e) if !lock_is_taken(&e) => return Err(e.to_string()),
                Err(_) => {}
            }
            // Left behind by a window that crashed (from the future: the clock was wrong then, or is now).
            if fs::metadata(&lock).ok().and_then(|m| age_ms(&m)).is_some_and(|age| age > LOCK_STALE_MS) {
                let _ = fs::remove_file(&lock);
            } else if i > 400 {
                return Err("the version history is busy in another window".into());
            }
            i += 1;
            let r = u64::from_str_radix(&random_hex(), 16).unwrap_or(0) % 40;
            std::thread::sleep(Duration::from_millis(20 + r));
        }
    }
}

/// Oldest first, for a design that need not be open.
pub fn list(file: &Path, root: &Path) -> Result<Vec<Value>, String> {
    DiskStore::new(file, root).list().map(values)
}

/// The newest picture of a design, as a data: URL.
pub fn latest_picture(file: &Path, root: &Path) -> Option<String> {
    let store = DiskStore::new(file, root);
    let list = store.list().ok()?;
    list.iter().rev().filter(|v| v.has_picture()).find_map(|v| store.picture(v.id()).ok().flatten())
}

/// Versions of designs deleted a year ago are deleted, unless one of them was named or saved by hand. A design counts as
/// deleted only when its folder is there and it is not: a drive that is not plugged in or a server that is off is not.
pub fn sweep(root: &Path, now_ms: i64) {
    let Ok(dir) = fs::read_dir(root) else { return };
    for d in dir.flatten().map(|e| e.path()) {
        let Ok(Some(index)) = read_index(&d.join("index.json")) else { continue };
        let last = index.versions.iter().map(Version::t).fold(0.0, f64::max);
        if index.file.is_empty() || index.versions.iter().any(Version::pinned) || now_ms as f64 - last <= GONE_MS as f64 {
            continue;
        }
        let file = Path::new(&index.file);
        let gone = fs::metadata(file).is_err_and(|e| is_missing(&e));
        if gone && file.parent().is_some_and(|p| p.is_dir()) {
            let _ = fs::remove_dir_all(&d);
        }
    }
}

// ---------- an open design ----------

struct Snapshot {
    rev: u64,
    text: Arc<str>,
    t: Option<i64>,
}

/// The version kept last (or about to be), to know whether the design changed since and to give it a picture later.
struct Kept {
    rev: u64,
    store: Arc<DiskStore>,
    id: OnceLock<String>,
    pic: AtomicBool,
}

/// The AI's burst of edits: when it began, when the last call was, and the design as that call left it.
struct Burst {
    from: i64,
    last: i64,
    rev: u64,
}

enum Job {
    Keep { at: Snapshot, t: i64, reason: &'static str, name: Option<String>, picture: Option<Arc<Picture>>, kept: Arc<Kept>, answer: Sender<Option<Version>> },
    Attach(Arc<Kept>, Arc<Picture>),
    /// Everything before this has been stored.
    Tell(Sender<()>),
}

struct State {
    text: Arc<str>,
    /// Another number whenever the text is another.
    rev: u64,
    store: Arc<DiskStore>,
    first: Option<Snapshot>,
    kept: Option<Arc<Kept>>,
    pic: Option<(u64, Arc<Picture>)>,
    burst: Option<Burst>,
    /// When to keep what was changed since the last version.
    timer: Option<Instant>,
    queue: VecDeque<Job>,
    working: bool,
    stop: bool,
}

pub(crate) struct Timing {
    pub clock: Clock,
    pub auto_ms: u64,
    pub close_ms: u64,
}

struct Inner {
    state: Mutex<State>,
    wake: Condvar,
    timing: Timing,
    root: PathBuf,
}

/// The history of one open design. All methods take `&self`, return quickly unless they say otherwise, and never panic;
/// storing happens on a thread of its own, in turn.
pub struct DesignHistory {
    inner: Arc<Inner>,
}

impl DesignHistory {
    /// `text` is the design as it was opened: kept only once it changes ('opened').
    pub fn new(file: &Path, root: &Path, text: Arc<str>) -> Self {
        Self::with(file, root, text, Timing { clock: real_clock(), auto_ms: AUTO_MS, close_ms: CLOSE_MS })
    }

    pub(crate) fn with(file: &Path, root: &Path, text: Arc<str>, timing: Timing) -> Self {
        let store = Arc::new(DiskStore::with(file, root, CAPS, timing.clock.clone()));
        let first = Some(Snapshot { rev: 1, text: text.clone(), t: Some((timing.clock)()) });
        let state = State { text, rev: 1, store, first, kept: None, pic: None, burst: None, timer: None, queue: VecDeque::new(), working: false, stop: false };
        DesignHistory { inner: Arc::new(Inner { state: Mutex::new(state), wake: Condvar::new(), timing, root: root.to_path_buf() }) }
    }

    /// The design's text is `text` now.
    pub fn changed(&self, text: Arc<str>) {
        let mut s = self.inner.state();
        self.inner.changed(&mut s, text);
    }

    /// The user saved.
    pub fn saved(&self) {
        self.inner.keep(&mut self.inner.state(), "saved");
    }

    /// An AI's next edit needs a version first.
    pub fn ai_due(&self) -> bool {
        self.inner.ai_due(&self.inner.state())
    }

    /// The AI's change is in the design.
    pub fn ai_done(&self) {
        let mut s = self.inner.state();
        let t = self.inner.now();
        s.burst = Some(Burst { from: s.burst.as_ref().map_or(t, |b| b.from), last: t, rev: s.rev });
    }

    /// The page's 'history' request (DesignHistory.handle in history.ts): setPicture, beforeAi, keep, beforeRestore, list,
    /// text, picture, rename, remove. Waits for what it asks. ('openCopy', 'settled' and 'putBack' are the program's.)
    pub fn handle(&self, m: &Value) -> Result<Value, String> {
        let op = js_string(m.get("op"));
        match op.as_str() {
            "setPicture" => {
                let picture = Picture { data_url: js_string(m.get("dataUrl")), of: js_text(m.get("of")) };
                self.inner.picture(&mut self.inner.state(), picture);
                return Ok(Value::Null);
            }
            // Before an AI's edit: the text is taken now and stored later, so the edit does not wait.
            "beforeAi" => {
                self.inner.before_ai(&mut self.inner.state());
                return Ok(Value::Null);
            }
            "keep" | "beforeRestore" => {
                let name = js_cut(js_trim(&js_text(m.get("name"))), 80);
                let answer = {
                    let mut s = self.inner.state();
                    let now = s.now();
                    if op == "keep" {
                        self.inner.put(&mut s, now, "manual", (!name.is_empty()).then_some(name))
                    } else {
                        self.inner.put(&mut s, now, "restore", None)
                    }
                };
                let v = answer.recv().ok().flatten().ok_or("the version could not be written to disk")?;
                return Ok(Value::Object(v.0));
            }
            _ => {}
        }
        let store = self.inner.state().store.clone();
        let _ = self.idle().recv();
        let id = js_text(m.get("version"));
        match op.as_str() {
            "list" => store.list().map(|l| values(l).into()),
            "text" => store.read(&id).map(Value::from),
            "picture" => store.picture(&id).map(Value::from),
            "rename" => store.rename(&id, &js_text(m.get("name"))).map(|_| Value::Null),
            "remove" => store.remove(&id).map(|_| Value::Null),
            _ => Err(format!("unknown history request {op}")),
        }
    }

    /// Save As: from now on this is the history of another file (the old file keeps its own).
    pub fn now_at(&self, file: &Path, text: Arc<str>) {
        let store = Arc::new(DiskStore::with(file, &self.inner.root, CAPS, self.inner.timing.clock.clone()));
        let mut s = self.inner.state();
        if s.store.key == store.key {
            self.inner.changed(&mut s, text);
            self.inner.keep(&mut s, "saved");
            return;
        }
        // As if the old file were closed. What is on its way to its history still goes there.
        if s.timer.is_some() {
            self.inner.keep(&mut s, "auto");
        }
        if *s.text != *text {
            s.rev += 1;
            s.text = text;
        }
        s.store = store;
        s.kept = None;
        s.burst = None;
        s.first = Some(Snapshot { t: Some(self.inner.now()), ..s.now() });
    }

    /// The window is closing: keeps what is not kept yet and waits for it (a few seconds at most).
    pub fn close(&self) {
        {
            let mut s = self.inner.state();
            if s.timer.is_some() {
                self.inner.keep(&mut s, "auto");
            }
            s.first = None;
        }
        let _ = self.idle().recv_timeout(Duration::from_millis(self.inner.timing.close_ms));
    }

    /// Hears (or is hung up on) when everything asked for so far has been stored.
    fn idle(&self) -> Receiver<()> {
        let (tell, told) = channel();
        let mut s = self.inner.state();
        if s.working {
            self.inner.enqueue(&mut s, Job::Tell(tell));
        }
        told
    }
}

impl Drop for DesignHistory {
    /// The thread finishes what it has and ends by itself: nobody waits here.
    fn drop(&mut self) {
        let mut s = self.inner.state();
        if s.timer.is_some() {
            self.inner.keep(&mut s, "auto");
        }
        s.stop = true;
        self.inner.wake.notify_all();
    }
}

impl State {
    fn now(&self) -> Snapshot {
        Snapshot { rev: self.rev, text: self.text.clone(), t: None }
    }

    /// The picture a stored version still lacks, if there is one that shows it. Whoever is given it writes it.
    fn missing_picture(&self, k: &Kept) -> Option<Arc<Picture>> {
        let (rev, p) = self.pic.as_ref()?;
        (*rev == k.rev && k.id.get().is_some() && !k.pic.swap(true, Ordering::Relaxed)).then(|| p.clone())
    }
}

impl Inner {
    fn state(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn now(&self) -> i64 {
        (self.timing.clock)()
    }

    fn changed(self: &Arc<Self>, s: &mut State, text: Arc<str>) {
        if *s.text == *text {
            return;
        }
        s.text = text;
        s.rev += 1;
        if let Some(f) = s.first.take() {
            self.put(s, f, "opened", None);
        }
        if s.timer.is_none() {
            s.timer = Instant::now().checked_add(Duration::from_millis(self.timing.auto_ms));
            if self.work(s) {
                self.wake.notify_all();
            }
        }
    }

    fn ai_due(&self, s: &State) -> bool {
        let t = self.now();
        s.burst.as_ref().is_none_or(|b| s.rev != b.rev || t - b.last > BURST_MS || t - b.from > BURST_MAX_MS)
    }

    fn before_ai(self: &Arc<Self>, s: &mut State) {
        if !self.ai_due(s) {
            return;
        }
        let t = self.now();
        s.burst = Some(Burst { from: t, last: t, rev: s.rev });
        let now = s.now();
        self.put(s, now, "ai", None);
    }

    /// A picture of the design as it is now, for the version kept next or just now.
    fn picture(self: &Arc<Self>, s: &mut State, picture: Picture) {
        s.pic = Some((s.rev, Arc::new(picture)));
        let Some(k) = s.kept.clone() else { return };
        if let Some(p) = s.missing_picture(&k) {
            self.enqueue(s, Job::Attach(k, p));
        }
    }

    fn keep(self: &Arc<Self>, s: &mut State, reason: &'static str) {
        s.timer = None;
        if s.kept.as_ref().is_some_and(|k| k.rev == s.rev) {
            return;
        }
        let now = s.now();
        self.put(s, now, reason, None);
    }

    fn put(self: &Arc<Self>, s: &mut State, at: Snapshot, reason: &'static str, name: Option<String>) -> Receiver<Option<Version>> {
        if at.rev == s.rev {
            s.timer = None;
        }
        if s.first.as_ref().is_some_and(|f| f.rev == at.rev) {
            s.first = None;
        }
        let kept = Arc::new(Kept { rev: at.rev, store: s.store.clone(), id: OnceLock::new(), pic: AtomicBool::new(false) });
        s.kept = Some(kept.clone());
        let picture = s.pic.as_ref().filter(|(rev, _)| *rev == at.rev).map(|(_, p)| p.clone());
        let t = at.t.unwrap_or_else(|| self.now());
        let (answer, answered) = channel();
        self.enqueue(s, Job::Keep { at, t, reason, name, picture, kept, answer });
        answered
    }

    fn enqueue(self: &Arc<Self>, s: &mut State, job: Job) {
        if self.work(s) {
            s.queue.push_back(job);
            self.wake.notify_all();
        } else if matches!(job, Job::Keep { .. }) {
            s.kept = None; // whoever waits for the job is told by its going away
        }
    }

    /// Starts the thread that stores versions, if it is not there yet (a design that is only looked at needs none).
    fn work(self: &Arc<Self>, s: &mut State) -> bool {
        if !s.working {
            let me = self.clone();
            match std::thread::Builder::new().name("version history".into()).spawn(move || me.store_in_turn()) {
                Ok(_) => s.working = true,
                Err(e) => complain(&e.to_string()),
            }
        }
        s.working
    }

    fn store_in_turn(self: Arc<Self>) {
        while let Some(job) = self.next() {
            // A mistake in here must not take the thread along: others wait for its answers.
            if catch_unwind(AssertUnwindSafe(|| self.run(job))).is_err() {
                complain("a version was not stored");
            }
        }
    }

    fn next(self: &Arc<Self>) -> Option<Job> {
        let mut s = self.state();
        loop {
            if let Some(j) = s.queue.pop_front() {
                return Some(j);
            }
            if s.stop {
                return None;
            }
            s = match s.timer {
                None => self.wake.wait(s).unwrap_or_else(PoisonError::into_inner),
                Some(at) => {
                    let left = at.saturating_duration_since(Instant::now());
                    if left.is_zero() {
                        self.keep(&mut s, "auto");
                        continue;
                    }
                    self.wake.wait_timeout(s, left).unwrap_or_else(PoisonError::into_inner).0
                }
            };
        }
    }

    fn run(&self, job: Job) {
        match job {
            Job::Tell(tell) => {
                let _ = tell.send(());
            }
            Job::Attach(k, p) => self.attach(&k, &p),
            Job::Keep { at, t, reason, name, picture, kept, answer } => {
                let stored = kept.store.add(&at.text, reason, Opts { name: name.as_deref(), picture: picture.as_deref(), t: Some(t) });
                let v = match stored {
                    Ok(v) => v,
                    Err(e) => {
                        let mut s = self.state();
                        if s.kept.as_ref().is_some_and(|k| Arc::ptr_eq(k, &kept)) {
                            s.kept = None;
                        }
                        drop(s);
                        complain(&e);
                        let _ = answer.send(None);
                        return;
                    }
                };
                let missing = {
                    let s = self.state();
                    kept.pic.store(v.has_picture(), Ordering::Relaxed);
                    let _ = kept.id.set(v.id().to_string());
                    s.missing_picture(&kept)
                };
                if let Some(p) = missing {
                    self.attach(&kept, &p);
                }
                let _ = answer.send(Some(v));
            }
        }
    }

    fn attach(&self, k: &Kept, p: &Picture) {
        if let Some(Err(e)) = k.id.get().map(|id| k.store.set_picture(id, p)) {
            complain(&e);
        }
    }
}
