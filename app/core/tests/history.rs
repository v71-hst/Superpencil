//! Version history (src/history.rs), after tests/history-unit.mjs. The module is compiled into this test, so that the parts
//! nobody else needs (the store, the clock) can be reached, and so that its home folder is not the real one.
#[allow(dead_code)]
#[path = "../src/history.rs"]
mod history;

use history::*;
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicI64, Ordering};
use std::sync::Arc;
use std::thread::sleep;
use std::time::{Duration, Instant, SystemTime};
use tempfile::TempDir;

pub fn pen_home() -> PathBuf {
    std::env::temp_dir().join("superpencil-no-home")
}
pub use superpencil_core::now_ms;

const MIN: i64 = 60_000;
const HOUR: i64 = 60 * MIN;
const DAY: i64 = 24 * HOUR;
const PIC: &str = "data:image/jpeg;base64,YSBwaWN0dXJl"; // "a picture"

fn t(n: usize) -> String {
    format!("{{\n  \"version\": \"2.21\",\n  \"children\": [{{ \"id\": \"r{n}\" }}]\n}}")
}
fn pic(of: &str) -> Picture {
    Picture { data_url: PIC.into(), of: of.into() }
}
fn at(t: i64) -> Opts<'static> {
    Opts { t: Some(t), ..Default::default() }
}
fn files(dir: &Path) -> Vec<String> {
    let mut n: Vec<String> = fs::read_dir(dir).map(|d| d.flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect()).unwrap_or_default();
    n.sort();
    n
}
fn stored(dir: &Path) -> usize {
    files(dir).iter().filter(|n| n.ends_with(".gz")).count()
}
/// "Good one" or "saved": what a list looks like at a glance.
fn labels(list: &[Value]) -> String {
    list.iter().map(|v| v["name"].as_str().or(v["reason"].as_str()).unwrap_or("?")).collect::<Vec<_>>().join(",")
}
fn shown(list: Vec<Version>) -> Vec<Value> {
    list.into_iter().map(|v| Value::Object(v.0)).collect()
}
fn set_age(file: &Path, when: SystemTime) {
    fs::OpenOptions::new().write(true).open(file).unwrap().set_modified(when).unwrap();
}

struct Disk {
    tmp: TempDir,
    design: PathBuf,
    root: PathBuf,
}
fn disk() -> Disk {
    let tmp = tempfile::tempdir().unwrap();
    Disk { design: tmp.path().join("My design.spen"), root: tmp.path().join("history"), tmp }
}
impl Disk {
    fn store(&self) -> DiskStore {
        DiskStore::new(&self.design, &self.root)
    }
}

// ---------- which versions go ----------

fn v(id: &str, t: i64, reason: &str) -> Version {
    let Value::Object(o) = json!({ "id": id, "t": t, "reason": reason, "hash": id, "bytes": 1000 }) else { unreachable!() };
    Version(o)
}
fn with(mut v: Version, k: &str, x: impl Into<Value>) -> Version {
    v.0.insert(k.into(), x.into());
    v
}
fn local(days: i64, h: u32, m: u32) -> i64 {
    use chrono::TimeZone;
    let d = chrono::NaiveDate::from_ymd_opt(2026, 12, 28).unwrap() - chrono::Duration::days(days);
    chrono::Local.from_local_datetime(&d.and_hms_opt(h, m, 0).unwrap()).unwrap().timestamp_millis()
}
fn kept_of(list: &[Version], now: i64) -> Vec<Version> {
    let gone = thin(list, now, CAPS, usize::MAX);
    list.iter().filter(|v| !gone.iter().any(|g| g == v.id())).cloned().collect()
}
fn ids(list: &[Version]) -> String {
    list.iter().map(Version::id).collect::<Vec<_>>().join(",")
}

#[test]
fn thins_by_age() {
    let now = local(0, 15, 30);
    let list: Vec<_> = (0..60).map(|i| v(&format!("d{i}"), now - i * 20 * MIN, "auto")).collect();
    assert_eq!(kept_of(&list, now).len(), 60, "everything from the last day stays");
    let list = [v("a", local(3, 10, 5), "auto"), v("b", local(3, 10, 40), "auto"), v("c", local(3, 11, 2), "auto"), v("now", now, "auto")];
    assert_eq!(ids(&kept_of(&list, now)), "b,c,now", "one an hour, the last of the hour");
    let list = [v("a", local(3, 10, 5), "auto"), v("ai1", local(3, 10, 20), "ai"), v("ai2", local(3, 10, 40), "ai"), v("s", local(3, 10, 55), "saved"), v("now", now, "auto")];
    assert_eq!(ids(&kept_of(&list, now)), "ai1,now", "the one from before the first AI edit stays");
    let list = [
        v("a", local(20, 9, 0), "auto"),
        v("b", local(20, 13, 0), "auto"),
        with(v("n", local(20, 14, 0), "auto"), "name", "Good one"),
        v("m", local(20, 14, 5), "manual"),
        v("c", local(20, 18, 0), "auto"),
        v("d", local(21, 9, 0), "auto"),
        v("now", now, "auto"),
    ];
    let once = kept_of(&list, now);
    assert_eq!(ids(&once), "n,m,c,d,now", "one a day; named and hand-kept ones always stay");
    assert!(thin(&once, now, CAPS, usize::MAX).is_empty());
    assert!(thin(&[v("x", now - 900 * DAY, "auto")], now, CAPS, usize::MAX).is_empty(), "the only version stays");
    let list: Vec<_> = (0..40).map(|i| v(&format!("t{i}"), now - (40 - i) * 10 * MIN, "auto")).collect();
    assert_eq!(thin(&list, now + 365 * DAY, CAPS, 5).join(","), "t0,t1,t2,t3,t4", "a limit on how many go, the oldest first");
    assert!(thin(&list, now + 365 * DAY, CAPS, 0).is_empty());
}

#[test]
fn thins_over_the_limits() {
    let now = local(0, 15, 30);
    let mut list: Vec<_> = (0..300).map(|i| v(&format!("x{i}"), now - (300 - i) * 4 * MIN, "auto")).collect();
    list[7] = with(list[7].clone(), "name", "kept");
    let k = kept_of(&list, now);
    assert!(k.len() == 200 && k.iter().any(|v| v.id() == "x7") && k[199].id() == "x299");
    assert!(k[0].t() < (now - 18 * HOUR) as f64 && k.iter().filter(|v| v.t() > (now - HOUR) as f64).count() >= 10, "coarser, not cut off");
    let mb = 1024 * 1024;
    let list: Vec<_> = (0..40).map(|i| with(v(&format!("b{i}"), now - (40 - i) * 30 * MIN, "auto"), "bytes", 20 * mb)).collect();
    let k = kept_of(&list, now);
    assert!(k.len() == 10 && k[0].id() == "b0" && k[9].id() == "b39", "at most 200 MB: {}", ids(&k));
    let mut list: Vec<_> = (0..12).map(|i| with(with(v(&format!("n{i}"), now - DAY - i * HOUR, "auto"), "bytes", 30 * mb), "name", "n")).collect();
    list.extend((0..8).map(|i| with(v(&format!("u{i}"), now - i * MIN, "auto"), "bytes", 1024)));
    let k = kept_of(&list, now);
    assert!(k.iter().filter(|v| v.0.contains_key("name")).count() == 12 && k.len() == 17, "named ones do not push out the newest five");
    let reason = |i: i64| if i % 13 != 0 { ["auto", "saved"][(i % 2) as usize] } else if i % 26 != 0 { "restore" } else { "ai" };
    let list: Vec<_> = (0..260).map(|i| v(&format!("x{i}"), now - (260 - i) * 5 * MIN, reason(i))).collect();
    let k = kept_of(&list, now);
    assert!(k.len() == 200 && ["ai", "restore"].iter().all(|r| k.iter().filter(|v| v.reason() == *r).count() == 10), "saves and pauses go first");
}

// ---------- on disk ----------

#[test]
fn keeps_and_reads_back() {
    let d = disk();
    let st = d.store();
    let now = now_ms();
    assert!(st.list().unwrap().is_empty() && !d.root.exists(), "no history yet: no folder");
    let text = t(1) + "\r\n é 日本 \u{2028} 🙂";
    let a = st.add(&text, "saved", at(now - 3000)).unwrap();
    assert_eq!(st.read(a.id()).unwrap(), text);
    assert_eq!(st.add(&text, "auto", at(now - 2000)).unwrap().id(), a.id(), "the same text makes no new version");
    assert_eq!(labels(&shown(st.list().unwrap())), "saved");
    assert_eq!(st.add(&text, "ai", at(now - 1000)).unwrap().id(), a.id());
    assert_eq!(labels(&shown(st.list().unwrap())), "ai", "\"Saved\" becomes \"Before AI edit\"");
    let b = st.add(&t(2), "saved", Opts { t: Some(now), picture: Some(&pic("Home")), name: None }).unwrap();
    assert_eq!(st.picture(b.id()).unwrap().as_deref(), Some(PIC));
    assert_eq!(st.picture(a.id()).unwrap(), None);
    assert_eq!(st.list().unwrap()[1].0["pic"], "Home");
    st.set_picture(a.id(), &pic("Shop")).unwrap();
    assert_eq!(st.picture(a.id()).unwrap().as_deref(), Some(PIC));
    st.rename(a.id(), "  Before the redesign \u{feff}").unwrap();
    assert_eq!(st.list().unwrap()[0].0["name"], "Before the redesign");
    st.rename(a.id(), " ").unwrap();
    assert!(!st.list().unwrap()[0].0.contains_key("name"));
    st.rename(a.id(), &"é".repeat(100)).unwrap();
    assert_eq!(st.list().unwrap()[0].0["name"].as_str().unwrap().chars().count(), 80);
    let mut want = vec![format!("{}.jpg", a.id()), format!("{}.json.gz", a.id()), format!("{}.jpg", b.id()), format!("{}.json.gz", b.id()), "index.bak.json".into(), "index.json".into()];
    want.sort();
    assert_eq!(files(&st.dir), want, "nothing is left behind");
    for id in ["../../x", "", "A-ff", "1-", "1-xyz"] {
        assert_eq!(st.read(id).unwrap_err(), "no such version");
    }
    assert_eq!(st.read("none-ff").unwrap_err(), "that version is no longer there");
    // The list is written the way JSON.stringify(…, null, 1) does.
    let index = fs::read_to_string(st.dir.join("index.json")).unwrap();
    assert!(index.starts_with(&format!("{{\n \"file\": {},\n \"versions\": [\n  {{\n   \"id\": \"{}\",\n   \"t\": {},\n", Value::from(d.design.to_str().unwrap()), a.id(), now - 1000)), "{index}");
    st.remove(b.id()).unwrap();
    assert!(ids(&st.list().unwrap()) == a.id() && !files(&st.dir).iter().any(|n| n.starts_with(b.id())));
}

#[test]
fn survives_a_damaged_list() {
    let d = disk();
    let st = d.store();
    let now = now_ms();
    let a = st.add(&t(1), "ai", Opts { t: Some(now - 3000), picture: Some(&pic("")), name: Some("Kept") }).unwrap();
    let b = st.add(&t(2), "saved", at(now)).unwrap();
    fs::write(st.dir.join("index.json"), "{\"versions\": [{\"id\"").unwrap();
    let l = shown(st.list().unwrap());
    assert_eq!(labels(&l), "Kept,found", "the copy from before is used, the rest is found by its files");
    assert_eq!((l[1]["id"].as_str(), l[1]["t"].as_i64()), (Some(b.id()), Some(now)));
    fs::remove_file(st.dir.join("index.json")).unwrap();
    fs::write(st.dir.join("index.bak.json"), "nonsense").unwrap();
    let l = shown(st.list().unwrap());
    assert!(labels(&l) == "found,found" && l[0]["t"] == now - 3000 && l[0]["pic"] == "the design" && l[1].get("pic").is_none());
    st.add(&t(3), "saved", at(now + 1000)).unwrap();
    let o: Value = serde_json::from_str(&fs::read_to_string(st.dir.join("index.json")).unwrap()).unwrap();
    assert_eq!(o["versions"].as_array().unwrap().len(), 3, "the next one writes a good list again");

    // Half an emoji at the end of a name, as JavaScript cuts and writes it, and a key this release does not know.
    let half = json!({ "file": "x", "versions": [{ "id": a.id(), "t": now - 3000, "reason": "ai", "name": "HALF", "hash": "", "bytes": "12", "later": [1] }] });
    fs::write(st.dir.join("index.json"), half.to_string().replace("HALF", r"a\\ud83d \ud83d\ude42 \uD83D")).unwrap();
    let l = shown(st.list().unwrap());
    assert_eq!(l[0]["name"], "a\\ud83d 🙂 \u{fffd}");
    assert!(l[0]["bytes"] == 12 && l[0]["later"] == json!([1]));

    // A version missing from the list is listed again, never deleted, however old its file.
    let lone = format!("{}-abcdef", a.id().split('-').next().unwrap());
    fs::copy(st.dir.join(format!("{}.json.gz", a.id())), st.dir.join(format!("{lone}.json.gz"))).unwrap();
    for n in [format!("{lone}.json.gz"), "left.tmp".into(), "1-ff.jpg".into()] {
        let f = st.dir.join(n);
        if !f.exists() {
            fs::write(&f, "x").unwrap();
        }
        set_age(&f, SystemTime::now() - Duration::from_secs(9 * 86400));
    }
    st.add(&t(4), "saved", at(now + 2000)).unwrap();
    assert_eq!(st.read(&lone).unwrap(), t(1));
    assert!(st.list().unwrap().iter().any(|v| v.id() == lone && v.reason() == "found"));
    assert!(!files(&st.dir).iter().any(|n| n == "left.tmp" || n == "1-ff.jpg"), "what a crash left is cleared out");
}

#[test]
fn damaged_newest_version_is_not_reused() {
    let d = disk();
    let st = d.store();
    let a = st.add(&t(1), "saved", Opts::default()).unwrap();
    let f = st.dir.join(format!("{}.json.gz", a.id()));
    let whole = fs::read(&f).unwrap();
    fs::write(&f, &whole[..40]).unwrap();
    let b = st.add(&t(1), "manual", Opts::default()).unwrap();
    assert!(a.id() != b.id() && st.read(b.id()).unwrap() == t(1));
    assert_eq!(st.read(a.id()).unwrap_err(), "the file of that version is damaged, so it cannot be opened");
}

#[test]
fn a_lock_left_behind_does_not_block() {
    let d = disk();
    let st = d.store();
    let a = st.add(&t(1), "saved", Opts::default()).unwrap();
    let lock = st.dir.join("lock");
    for (when, name) in [(SystemTime::now() - Duration::from_secs(60), "After a crash"), (SystemTime::now() + Duration::from_secs(400 * 86400), "After a wrong clock")] {
        fs::write(&lock, "").unwrap();
        set_age(&lock, when);
        let began = Instant::now();
        st.rename(a.id(), name).unwrap();
        assert!(began.elapsed() < Duration::from_secs(2) && st.list().unwrap()[0].0["name"] == name && !lock.exists());
    }
    // One that is held is waited for.
    fs::write(&lock, "").unwrap();
    let l = lock.clone();
    let other = std::thread::spawn(move || {
        sleep(Duration::from_millis(300));
        fs::remove_file(l).unwrap();
    });
    let began = Instant::now();
    st.rename(a.id(), "Waited").unwrap();
    assert!(began.elapsed() >= Duration::from_millis(250));
    other.join().unwrap();
}

/// A virus scanner or a backup program holding a file: Windows then refuses everyone else.
#[cfg(windows)]
#[test]
fn files_held_by_another_program() {
    use std::os::windows::fs::OpenOptionsExt;
    let hold = |f: PathBuf| fs::OpenOptions::new().read(true).share_mode(0).open(f).unwrap();
    let d = disk();
    let st = d.store();
    let a = st.add(&t(1), "saved", Opts { name: Some("Named"), ..Default::default() }).unwrap();
    let index = st.dir.join("index.json");
    let held = hold(index.clone());
    assert_eq!(st.list().unwrap_err(), "the version history is in use by another program, try again in a moment");
    assert!(st.add(&t(2), "saved", Opts::default()).unwrap_err().contains("in use"));
    drop(held);
    assert!(stored(&st.dir) == 1 && labels(&shown(st.list().unwrap())) == "Named", "not taken for a damaged list");
    let held = hold(index.clone());
    let other = std::thread::spawn(move || {
        sleep(Duration::from_millis(100));
        drop(held);
    });
    assert_eq!(st.list().unwrap().len(), 1, "held for a moment only: nobody notices");
    other.join().unwrap();
    // Readable, but nobody may put another in its place.
    let held = fs::OpenOptions::new().read(true).share_mode(1).open(&index).unwrap();
    assert!(st.add(&t(3), "saved", Opts::default()).is_err());
    drop(held);
    assert_eq!(files(&st.dir).iter().filter(|n| n.ends_with(".gz") || n.ends_with(".tmp") || *n == "lock").count(), 1, "a version whose entry cannot be written leaves nothing behind: {:?}", files(&st.dir));
    let held = hold(st.dir.join(format!("{}.json.gz", a.id())));
    assert_eq!(st.read(a.id()).unwrap_err(), "that version is in use by another program, try again in a moment");
    assert_eq!(st.remove(a.id()).unwrap_err(), "that version is in use by another program, try again in a moment");
    assert_eq!(st.add(&t(1), "saved", Opts::default()).unwrap().id(), a.id(), "in use is not damaged");
    drop(held);
    assert_eq!(st.list().unwrap().len(), 1);
}

#[test]
fn a_clock_that_jumps_does_not_clear_the_history() {
    let d = disk();
    let skew = Arc::new(AtomicI64::new(0));
    let s = skew.clone();
    let st = DiskStore::with(&d.design, &d.root, CAPS, Arc::new(move || now_ms() + s.load(Ordering::SeqCst)));
    let now = now_ms();
    for i in 0..20 {
        st.add(&t(i), "auto", at(now - (20 - i as i64) * 2 * MIN)).unwrap();
    }
    skew.store(365 * DAY, Ordering::SeqCst);
    st.add(&t(50), "auto", Opts::default()).unwrap();
    st.add(&t(51), "auto", Opts::default()).unwrap();
    skew.store(0, Ordering::SeqCst);
    let after = st.list().unwrap().len();
    st.add(&t(52), "saved", Opts::default()).unwrap();
    let again = st.add(&t(52), "saved", Opts::default()).unwrap();
    assert!(after >= 17 && st.list().unwrap().len() == after + 1 && again.t() < (now_ms() + 1000) as f64, "{after}");
}

#[test]
fn versions_over_the_limit_go_from_disk_too() {
    let d = disk();
    let st = DiskStore::with(&d.design, &d.root, Caps { count: 8, bytes: 1e9 }, Arc::new(now_ms));
    for i in 0..20 {
        st.add(&t(i), "auto", at(now_ms() - (20 - i as i64) * MIN)).unwrap();
    }
    assert!(st.list().unwrap().len() == 8 && stored(&st.dir) == 8);
}

#[test]
fn windows_writing_at_once_lose_nothing() {
    let d = disk();
    std::thread::scope(|s| {
        for w in ["x", "y", "z"] {
            let d = &d;
            s.spawn(move || {
                let st = d.store();
                for i in 0..15 {
                    st.add(&format!("{w}{i}"), "auto", Opts::default()).unwrap();
                }
            });
        }
    });
    let st = d.store();
    let l = st.list().unwrap();
    let texts: std::collections::HashSet<_> = l.iter().map(|v| st.read(v.id()).unwrap()).collect();
    assert!(l.len() == 45 && texts.len() == 45 && l.iter().all(|v| v.reason() == "auto") && !st.dir.join("lock").exists());
}

#[test]
fn the_folder_does_not_depend_on_how_the_path_is_written() {
    let d = disk();
    let dir = |f: &Path| history_dir_of(f, &d.root);
    let name = dir(&d.design).file_name().unwrap().to_string_lossy().into_owned();
    assert!(name.len() == 20 && name.bytes().all(|c| c.is_ascii_hexdigit()));
    assert_eq!(dir(&d.design), dir(&d.tmp.path().join("a").join("..").join(".").join("My design.spen")));
    assert_eq!(dir(Path::new("x.spen")), dir(&std::env::current_dir().unwrap().join("x.spen")));
    #[cfg(windows)]
    {
        let s = d.design.to_str().unwrap();
        assert_eq!(dir(&d.design), dir(Path::new(&s.to_uppercase())));
        assert_eq!(dir(&d.design), dir(Path::new(&s.replace('\\', "/"))));
        assert_eq!(dir(&d.design), dir(Path::new(&format!(r"\\?\{s}"))));
        assert_eq!(dir(Path::new(r"\\server\share\a.spen")), dir(Path::new(r"\\?\UNC\server\share\a.spen")));
        assert_eq!(dir(Path::new(r"C:\Designs\sub\..\ÉTÉ.spen")), dir(Path::new(r"c:\designs\été.spen")));
    }
}

// ---------- designs that are gone, and the start page ----------

#[test]
fn sweeps_deleted_designs() {
    let d = disk();
    let p = d.tmp.path();
    let put = |f: PathBuf, name: Option<&str>| {
        let s = DiskStore::new(&f, &d.root);
        s.add("x", "saved", Opts { name, ..Default::default() }).unwrap();
        s.dir
    };
    let gone = put(p.join("gone.spen"), None);
    let named = put(p.join("gone too.spen"), Some("Named"));
    fs::write(&d.design, "x").unwrap();
    let exists = put(d.design.clone(), None);
    let unplugged = put(p.join("not plugged in").join("usb.spen"), None);
    sweep(&d.root, now_ms() + 360 * DAY);
    assert!(gone.exists(), "not before a year");
    sweep(&d.root, now_ms() + 900 * DAY);
    assert!(!gone.exists() && named.exists() && exists.exists() && unplugged.exists());
    sweep(&p.join("no such folder"), 0);
}

#[test]
fn newest_picture() {
    let d = disk();
    let st = d.store();
    assert_eq!(latest_picture(&d.design, &d.root), None);
    let picture = |data: &str| Picture { data_url: format!("data:image/jpeg;base64,{data}"), of: "x".into() };
    let mut last = String::new();
    for (i, p) in [Some("AAAA"), Some("BBBB"), None].iter().enumerate() {
        let p = p.map(picture);
        last = st.add(&t(i), "saved", Opts { t: Some(now_ms() + i as i64), picture: p.as_ref(), name: None }).unwrap().id().into();
    }
    assert_eq!(latest_picture(&d.design, &d.root).as_deref(), Some("data:image/jpeg;base64,BBBB"));
    // Not a JPEG: ignored. Broken base64: what can be read of it.
    st.set_picture(&last, &Picture { data_url: "data:image/png;base64,CCCC".into(), of: "x".into() }).unwrap();
    assert_eq!(st.picture(&last).unwrap(), None);
    st.set_picture(&last, &picture("DD D\tD-_=x")).unwrap();
    assert_eq!(st.picture(&last).unwrap().as_deref(), Some("data:image/jpeg;base64,DDDD+w=="));
    assert_eq!(list(&d.design, &d.root).unwrap().len(), 3);
}

// ---------- an open design ----------

struct Open {
    d: Disk,
    h: DesignHistory,
    skew: Arc<AtomicI64>,
}
fn open_with(auto_ms: u64, close_ms: u64) -> Open {
    let d = disk();
    let skew = Arc::new(AtomicI64::new(0));
    let (s, start) = (skew.clone(), now_ms());
    let timing = Timing { clock: Arc::new(move || start + s.load(Ordering::SeqCst)), auto_ms, close_ms };
    let h = DesignHistory::with(&d.design, &d.root, "v1".into(), timing);
    Open { d, h, skew }
}
fn open() -> Open {
    open_with(600_000, 4000)
}
impl Open {
    fn wait(&self, ms: i64) {
        self.skew.fetch_add(ms, Ordering::SeqCst);
    }
    fn edit(&self, text: &str, ms: i64) {
        self.wait(ms);
        self.h.changed(text.into());
    }
    fn ai(&self, text: &str, ms: i64) {
        self.ask("beforeAi", json!({}));
        self.edit(text, ms);
        self.h.ai_done();
    }
    fn ask(&self, op: &str, mut m: Value) -> Value {
        m["op"] = op.into();
        self.h.handle(&m).unwrap()
    }
    fn list(&self) -> Vec<Value> {
        self.ask("list", json!({})).as_array().unwrap().clone()
    }
    /// "opened:v1 saved:v3"
    fn seen(&self) -> String {
        self.list().iter().map(|v| format!("{}:{}", v["name"].as_str().or(v["reason"].as_str()).unwrap(), self.ask("text", json!({ "version": v["id"] })).as_str().unwrap())).collect::<Vec<_>>().join(" ")
    }
}

#[test]
fn keeps_what_was_opened_and_saved() {
    let o = open();
    o.h.saved();
    // TypeScript's session does the same: a save is a reason of its own, only looking is not.
    assert_eq!(o.seen(), "saved:v1");
    let o = open();
    o.h.close();
    assert!(o.seen().is_empty() && !o.d.root.exists(), "only looking at a design keeps nothing");
    let opened = now_ms();
    o.edit("v2", 3 * HOUR);
    o.edit("v3", 0);
    o.h.saved();
    o.h.saved();
    assert_eq!(o.seen(), "saved:v3", "after closing nothing of the opening is left");
    let o = open();
    o.edit("v2", 3 * HOUR);
    o.edit("v3", 0);
    o.h.saved();
    o.h.saved();
    assert_eq!(o.seen(), "opened:v1 saved:v3");
    assert!((o.list()[0]["t"].as_i64().unwrap() - opened).abs() < 5000, "the time it was opened, not of the first change");
    o.h.changed("v3".into());
    o.h.close();
    assert_eq!(o.seen(), "opened:v1 saved:v3", "the same text is no change");
}

#[test]
fn ai_bursts() {
    let o = open();
    assert!(o.h.ai_due());
    o.ai("ai1", 1000);
    assert!(!o.h.ai_due());
    o.ai("ai2", MIN);
    o.ai("ai3", 100_000);
    assert_eq!(o.seen(), "ai:v1");
    o.wait(130_000);
    assert!(o.h.ai_due());
    o.ai("ai4", 0);
    assert_eq!(o.seen(), "ai:v1 ai:ai3", "another before the next burst");

    let o = open();
    o.ai("ai1", 1000);
    o.ai("ai2", 1000);
    o.edit("mine", 1000);
    assert!(o.h.ai_due());
    o.ai("ai3", 1000);
    o.ai("ai4", 1000);
    assert_eq!(o.seen(), "ai:v1 ai:mine", "the user's edit between two AI edits is kept");

    let o = open();
    for i in 1..=65 {
        o.ai(&format!("ai{i}"), MIN);
    }
    assert_eq!(o.seen(), "ai:v1 ai:ai31 ai:ai62", "an AI that never pauses gets a new version every half hour");
}

#[test]
fn keeps_one_while_working_and_on_closing() {
    let o = open_with(150, 4000);
    o.edit("v2", 1);
    o.edit("v3", 1);
    assert_eq!(o.seen(), "opened:v1");
    sleep(Duration::from_millis(500));
    assert_eq!(o.seen(), "opened:v1 auto:v3");
    sleep(Duration::from_millis(300));
    assert_eq!(o.seen(), "opened:v1 auto:v3", "none while nothing changes");
    o.edit("v4", 1);
    o.h.saved();
    sleep(Duration::from_millis(300));
    assert_eq!(o.seen(), "opened:v1 auto:v3 saved:v4", "a save starts the wait anew");
    let o = open();
    o.edit("v2", 1);
    o.h.close();
    assert_eq!(labels(&list(&o.d.design, &o.d.root).unwrap()), "opened,auto");
    o.h.close();
}

#[test]
fn pictures_go_to_the_version_they_show() {
    let o = open();
    let picture = |of: &str| o.ask("setPicture", json!({ "dataUrl": PIC, "of": of }));
    picture("Home");
    o.edit("v2", 1);
    o.h.saved();
    let pics = |o: &Open| o.list().iter().map(|v| v["pic"].as_str().unwrap_or("-").to_string()).collect::<Vec<_>>().join(",");
    assert_eq!(pics(&o), "Home,-");
    picture("Shop");
    picture("Later");
    assert_eq!(pics(&o), "Home,Shop", "also when it comes later, and only once");
    assert_eq!(o.ask("picture", json!({ "version": o.list()[1]["id"] })), PIC);
    o.edit("v3", 1);
    picture("Third");
    assert_eq!(o.ask("keep", json!({}))["reason"], "manual");
    assert_eq!(pics(&o), "Home,Shop,Third");
}

#[test]
fn requests_of_the_page() {
    let o = open();
    o.ai("v2", 1);
    o.ai("v3", 1);
    o.h.saved();
    let l = o.list();
    let back = o.ask("text", json!({ "version": l[0]["id"] }));
    o.edit("v4", 1);
    assert_eq!(o.ask("beforeRestore", json!({}))["reason"], "restore");
    o.edit(back.as_str().unwrap(), 1);
    let mine = o.ask("keep", json!({ "name": "  Back again  " }));
    assert_eq!(mine["name"], "Back again");
    assert_eq!(o.seen(), "ai:v1 saved:v3 restore:v4 Back again:v1");
    o.wait(1);
    assert_eq!(o.ask("keep", json!({ "name": null }))["id"], mine["id"], "nothing changed: the same entry");
    o.ask("rename", json!({ "version": mine["id"], "name": "Other" }));
    o.ask("remove", json!({ "version": l[0]["id"] }));
    assert_eq!(o.seen(), "saved:v3 restore:v4 Other:v1");
    let e = |m: Value| o.h.handle(&m).unwrap_err();
    assert_eq!(e(json!({ "op": "nope" })), "unknown history request nope");
    assert_eq!(e(json!(null)), "unknown history request undefined");
    assert_eq!(e(json!({ "op": "text", "version": "../x" })), "no such version");
    assert_eq!(e(json!({ "op": "text", "version": l[0]["id"] })), "that version is no longer there");
}

#[test]
fn save_as_starts_the_history_of_the_new_file() {
    let o = open();
    let new = o.d.tmp.path().join("New.spen");
    o.edit("v2", 1);
    o.h.now_at(&new, "v2".into());
    assert_eq!(o.seen(), "");
    assert!(o.h.ai_due());
    assert_eq!(labels(&list(&o.d.design, &o.d.root).unwrap()), "opened,auto", "the old file keeps its own, the last work included");
    o.edit("v3", 1);
    o.h.saved();
    assert_eq!(o.seen(), "opened:v2 saved:v3");
    assert_eq!(list(&o.d.design, &o.d.root).unwrap().len(), 2);
    o.h.now_at(&new, "v4".into());
    assert_eq!(o.seen(), "opened:v2 saved:v3 saved:v4", "onto itself: a save");
}

#[test]
fn a_disk_that_refuses_never_stops_the_editor() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("history");
    fs::write(&root, "a file where the folder should be").unwrap();
    let h = DesignHistory::new(&tmp.path().join("a.spen"), &root, "v1".into());
    h.changed("v2".into());
    h.saved();
    assert_eq!(h.handle(&json!({ "op": "keep" })).unwrap_err(), "the version could not be written to disk");
    assert_eq!(h.handle(&json!({ "op": "beforeRestore" })).unwrap_err(), "the version could not be written to disk");
    fs::remove_file(&root).unwrap();
    assert_eq!(h.handle(&json!({ "op": "keep" })).unwrap()["reason"], "manual", "and it goes on when it can again");
    h.close();
}

#[test]
fn closing_waits_only_so_long_and_dropping_not_at_all() {
    let o = open_with(600_000, 300);
    let dir = o.d.store().dir;
    fs::create_dir_all(&dir).unwrap();
    fs::write(dir.join("lock"), "").unwrap(); // someone else is busy
    o.edit("v2", 1);
    assert!(o.h.ai_due(), "nothing here waits for the disk");
    let began = Instant::now();
    o.h.close();
    let closed = began.elapsed();
    assert!(closed >= Duration::from_millis(250) && closed < Duration::from_millis(2000), "{closed:?}");
    let Open { d, h, .. } = o;
    let began = Instant::now();
    h.changed("v3".into());
    drop(h);
    assert!(began.elapsed() < Duration::from_millis(200));
    fs::remove_file(dir.join("lock")).unwrap();
    // What was asked for is still stored, the last work too.
    for _ in 0..100 {
        if labels(&list(&d.design, &d.root).unwrap()) == "opened,auto,auto" {
            return;
        }
        sleep(Duration::from_millis(50));
    }
    panic!("{}", labels(&list(&d.design, &d.root).unwrap()));
}
