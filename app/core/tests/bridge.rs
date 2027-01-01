//! The bridge AI chats talk to, with a fake program and fake pages behind it: locks, waiting, refusals, files.
use serde_json::{json, Value};
use std::collections::HashSet;
use std::io::{Read, Write};
use std::net::TcpStream;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock, Weak};
use std::thread;
use std::time::{Duration, Instant};
use superpencil_core::bridge::{Bridge, BridgeHost, OpenDesign, Timing};

const PNG: &str = "data:image/png;base64,UE5H";

#[derive(Default)]
struct Fake {
    open: Mutex<Vec<OpenDesign>>,
    closed: Vec<PathBuf>,
    /// Every message a page got.
    posts: Mutex<Vec<(PathBuf, Value)>>,
    /// ai_due, ai_done, open, save: in the order they happened.
    calls: Mutex<Vec<String>>,
    bridge: OnceLock<Weak<Bridge>>,
    /// Pages that never answer.
    mute: Mutex<HashSet<PathBuf>>,
    never_loads: bool,
}
impl Fake {
    fn bridge(&self) -> Option<Arc<Bridge>> {
        self.bridge.get()?.upgrade()
    }
    fn note(&self, s: impl Into<String>) {
        self.calls.lock().unwrap().push(s.into());
    }
    fn locks_shown(&self, p: &Path) -> Option<Value> {
        self.posts.lock().unwrap().iter().rev().find(|(d, m)| d == p && m["type"] == "locks").map(|(_, m)| m["locks"].clone())
    }
}

struct Host(Arc<Fake>);
impl BridgeHost for Host {
    fn open_designs(&self) -> Vec<OpenDesign> {
        self.0.open.lock().unwrap().clone()
    }
    fn closed_designs(&self) -> Vec<PathBuf> {
        self.0.closed.clone()
    }
    fn open_in_background(&self, path: &Path) -> Result<(), String> {
        self.0.note("open");
        if name(path).starts_with("broken") {
            return Err("this file is not a design".into());
        }
        let (f, path) = (self.0.clone(), path.to_path_buf());
        thread::spawn(move || {
            thread::sleep(Duration::from_millis(120));
            f.open.lock().unwrap().push(OpenDesign { path: path.clone(), dirty: false, loaded: !f.never_loads });
            if let Some(b) = f.bridge() {
                b.loaded(&path);
            }
        });
        Ok(())
    }
    fn post(&self, path: &Path, m: Value) {
        self.0.posts.lock().unwrap().push((path.to_path_buf(), m.clone()));
        if m["type"] != "mcp" || self.0.mute.lock().unwrap().contains(path) {
            return;
        }
        let (f, path) = (self.0.clone(), path.to_path_buf());
        thread::spawn(move || {
            let answer = page(&f, &path, &m);
            let mut out = json!({ "type": "mcpResult", "id": m["id"] });
            match answer {
                Ok(Some(v)) => out["result"] = v,
                Ok(None) => {}
                Err(e) => out["error"] = e.into(),
            }
            if let Some(b) = f.bridge() {
                assert!(b.on_page_message(&path, &out));
            }
        });
    }
    fn save(&self, _: &Path) -> Result<bool, String> {
        self.0.note("save");
        Ok(true)
    }
    fn versions(&self, _: &Path) -> Result<Value, String> {
        Ok(json!([{ "id": "a-1" }]))
    }
    fn ai_due(&self, _: &Path) -> bool {
        self.0.note("due");
        true
    }
    fn ai_done(&self, _: &Path) {
        self.0.note("done");
    }
}

/// What the editor in a fake page answers.
fn page(f: &Fake, path: &Path, m: &Value) -> Result<Option<Value>, String> {
    let p = &m["params"];
    Ok(Some(match m["method"].as_str().unwrap() {
        "echo" => p.clone(),
        "nothing" => return Ok(None),
        "bad" => return Err("there is no layer with that id".into()),
        "slow" => {
            thread::sleep(Duration::from_millis(p["ms"].as_u64().unwrap()));
            json!("slept")
        }
        "aiPenRequests" => json!({ "requests": [{ "request_id": "r1", "status": "waiting" }, { "request_id": "r2", "status": "done" }] }),
        "sentComments" => {
            if name(path) == "a.spen" { json!([{ "id": "c1", "text": "bigger" }]) } else { json!([]) }
        }
        "restoreVersion" => json!({ "restored": p["version"], "notes": [] }),
        "exportPlan" => {
            let n = if p["ids"][0] == "many" { 201 } else { 3 };
            let names = ["Coin@2x.png", "Icons/Gem@2x.png", "../out.png"];
            json!({ "files": (0..n).map(|i| json!({ "id": format!("n{i}"), "path": names[i % 3], "size": { "w": 8 } })).collect::<Vec<_>>() })
        }
        "exportNode" => {
            if p["id"] == "n1" && p["size"].is_object() {
                return Err("It is hidden.".into());
            }
            json!({ "name": "Coin.png", "dataUrl": if p["format"] == "svg" { "data:image/svg+xml;charset=utf-8,%3Csvg%2F%3E" } else { PNG } })
        }
        "readVideo" => {
            let b = f.bridge().unwrap();
            let t = p["token"].as_str().unwrap();
            let past = b.media_chunk(t, 1 << 40, 10);
            json!({ "name": p["name"], "size": p["size"], "count": p["count"], "token": t, "first": b.media_chunk(t, 0, 4), "rest": b.media_chunk(t, 4, 1 << 30), "past": past })
        }
        other => return Err(format!("unknown method {other}")),
    }))
}

struct World {
    dir: tempfile::TempDir,
    fake: Arc<Fake>,
    bridge: Arc<Bridge>,
    port: u16,
    token: String,
}

fn name(p: &Path) -> String {
    p.file_name().unwrap().to_string_lossy().into_owned()
}

fn quick() -> Timing {
    let ms = Duration::from_millis;
    Timing { call: ms(1500), video: ms(3000), pending: ms(700), load: ms(400), open: ms(1500), settle: ms(5), ..Timing::default() }
}

/// a.spen and b.pen are open, c.spen is closed.
fn world_with(timing: Timing, never_loads: bool) -> World {
    let dir = tempfile::tempdir().unwrap();
    let design = |n: &str| {
        let p = dir.path().join("designs").join(n);
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(&p, "{\"children\":[]}").unwrap();
        p
    };
    let open = |p| OpenDesign { path: p, dirty: false, loaded: true };
    let (a, b, c) = (design("a.spen"), design("b.pen"), design("c.spen"));
    let fake = Arc::new(Fake { open: Mutex::new(vec![open(a.clone()), open(b)]), closed: vec![c, a], never_loads, ..Default::default() });
    let bridge = Bridge::start_with(Arc::new(Host(fake.clone())), &dir.path().join("bridges"), "Superpencil", timing).unwrap();
    fake.bridge.set(Arc::downgrade(&bridge)).unwrap();
    let info = registry(dir.path()).unwrap();
    World { port: info["port"].as_u64().unwrap() as u16, token: info["token"].as_str().unwrap().into(), dir, fake, bridge }
}
fn world() -> World {
    world_with(quick(), false)
}

fn registry(dir: &Path) -> Option<Value> {
    let mut files: Vec<PathBuf> = std::fs::read_dir(dir.join("bridges")).ok()?.map(|e| e.unwrap().path()).collect();
    files.retain(|f| f.extension().is_some_and(|e| e == "json"));
    assert!(files.len() < 2, "{files:?}");
    serde_json::from_str(&std::fs::read_to_string(files.first()?).ok()?).ok()
}

/// One request as written, and the status and body that came back.
fn raw(port: u16, head: &str, body: &[u8]) -> (u16, Value) {
    let mut s = TcpStream::connect(("127.0.0.1", port)).unwrap();
    s.set_read_timeout(Some(Duration::from_secs(20))).unwrap();
    s.write_all(format!("{head}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len()).as_bytes()).unwrap();
    let _ = s.write_all(body);
    let mut all = Vec::new();
    let _ = s.read_to_end(&mut all);
    let text = String::from_utf8_lossy(&all);
    let status = text.split(' ').nth(1).and_then(|c| c.parse().ok()).unwrap_or(0);
    (status, text.split_once("\r\n\r\n").and_then(|(_, b)| serde_json::from_str(b).ok()).unwrap_or_default())
}

impl World {
    fn path(&self, n: &str) -> PathBuf {
        self.dir.path().join("designs").join(n)
    }
    fn send(&self, who: &str, method: &str, params: Value) -> Value {
        let session = if who.is_empty() { Value::Null } else { json!({ "id": format!("id-{who}"), "label": format!("{who} chat") }) };
        let body = json!({ "method": method, "params": params, "session": session }).to_string();
        let head = format!("POST /rpc HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nX-Pen-Token: {}\r\nContent-Type: application/json", self.port, self.token);
        let (status, v) = raw(self.port, &head, body.as_bytes());
        assert_eq!(status, 200, "{method}: {v}");
        v
    }
    fn ok(&self, who: &str, method: &str, params: Value) -> Value {
        let mut v = self.send(who, method, params);
        assert!(v.get("error").is_none(), "{method}: {v}");
        v["result"].take()
    }
    fn err(&self, who: &str, method: &str, params: Value) -> String {
        let v = self.send(who, method, params);
        v["error"].as_str().unwrap_or_else(|| panic!("{method} worked: {v}")).to_string()
    }
    fn claim(&self, who: &str, file: &str, force: bool) -> Value {
        self.send(who, "claim", json!({ "path": self.path(file), "force": force }))
    }
    fn call(&self, who: &str, file: &str, method: &str, params: Value, write: bool) -> Value {
        self.send(who, "call", json!({ "path": self.path(file), "method": method, "params": params, "write": write }))
    }
}

fn until(what: &str, mut is: impl FnMut() -> bool) {
    let t0 = Instant::now();
    while !is() {
        assert!(t0.elapsed() < Duration::from_secs(5), "never happened: {what}");
        thread::sleep(Duration::from_millis(10));
    }
}

#[test]
fn registry_file_says_where_to_find_the_app() {
    let w = world();
    until("folders of the open designs", || registry(w.dir.path()).is_some_and(|r| r["folders"] == json!([w.dir.path().join("designs")])));
    let r = registry(w.dir.path()).unwrap();
    assert_eq!((r["pid"].as_u64(), &r["window"]), (Some(std::process::id() as u64), &json!("Superpencil")));
    assert_eq!(r["token"].as_str().unwrap().len(), 48);
    #[cfg(unix)]
    for f in std::fs::read_dir(w.dir.path().join("bridges")).unwrap() {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(f.unwrap().metadata().unwrap().permissions().mode() & 0o777, 0o600);
    }
    thread::sleep(Duration::from_millis(5));
    w.bridge.focused();
    until("lastFocused moves on", || registry(w.dir.path()).is_some_and(|n| n["lastFocused"].as_i64() > r["lastFocused"].as_i64()));
    assert_eq!(w.ok("", "ping", json!({})), json!({ "ok": true, "window": "Superpencil" }));

    w.bridge.stop();
    assert_eq!(std::fs::read_dir(w.dir.path().join("bridges")).unwrap().count(), 0);
    // The server lets go of its port on a thread of its own, a moment after it was told to.
    until("nothing listens", || TcpStream::connect(("127.0.0.1", w.port)).is_err());
    w.bridge.focused();
    w.bridge.stop();
    thread::sleep(Duration::from_millis(50));
    assert!(registry(w.dir.path()).is_none(), "the file came back");
}

#[test]
fn strangers_and_web_pages_are_refused() {
    let w = world();
    let body = br#"{"method":"ping"}"#;
    let ask = |lines: String, body: &[u8]| raw(w.port, &lines, body);
    let good = format!("POST /rpc HTTP/1.1\r\nHost: localhost:{}\r\nx-pen-token: {}", w.port, w.token);
    assert_eq!(ask(good.clone(), body).0, 200);

    for token in ["", "x", &w.token[1..], &format!("{}0", w.token), &w.token.replace(|c: char| c.is_ascii_digit(), "f")] {
        assert_eq!(ask(format!("POST / HTTP/1.1\r\nHost: 127.0.0.1\r\nx-pen-token: {token}"), body), (403, json!({ "error": "bad token" })), "{token}");
    }
    assert_eq!(ask("POST / HTTP/1.1\r\nHost: 127.0.0.1".into(), body).0, 403);
    for origin in ["https://example.com", "null", "http://127.0.0.1:1"] {
        assert_eq!(ask(format!("{good}\r\nOrigin: {origin}"), body).0, 403, "{origin}");
    }
    for host in ["example.com", "127.0.0.1.example.com", "localhost.evil.com:80", "127.0.0.1:80@evil.com", ""] {
        assert_eq!(ask(format!("POST / HTTP/1.1\r\nHost: {host}\r\nx-pen-token: {}", w.token), body).0, 403, "{host}");
    }
    assert_eq!(ask(format!("POST / HTTP/1.1\r\nx-pen-token: {}", w.token), body).0, 403);
    assert_eq!(ask(format!("{good}\r\nHost: evil.com"), body).0, 403);

    assert_eq!(ask(good.replace("POST", "GET"), b""), (405, json!({ "error": "POST only" })));
    for bad in [&b"{"[..], b"", b"[1]", b"null", b"\xff\xfe"] {
        assert_eq!(ask(good.clone(), bad), (400, json!({ "error": "bad json" })));
    }
    assert_eq!(w.err("a", "format_disk", json!({})), "unknown method format_disk");
    assert_eq!(w.err("a", "claim", json!({})), "missing path");

    // A label cut in the middle of an emoji is what JavaScript really sends.
    let (s, v) = ask(good.clone(), br#"{"method":"heartbeat","session":{"id":"x","label":"Shop \ud83d"}}"#);
    assert_eq!((s, v), (200, json!({ "result": { "held": 0 } })));

    // Too large: refused from its length, before it is read.
    let mut s = TcpStream::connect(("127.0.0.1", w.port)).unwrap();
    s.write_all(format!("{good}\r\nContent-Length: {}\r\n\r\n", 300u64 << 20).as_bytes()).unwrap();
    s.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
    let mut buf = [0u8; 64];
    let n = s.read(&mut buf).unwrap();
    assert!(String::from_utf8_lossy(&buf[..n]).starts_with("HTTP/1.1 413"));
}

#[test]
fn list_files_shows_open_and_closed_ones_and_who_holds_them() {
    let w = world();
    w.claim("A", "a.spen", false);
    let mine = w.ok("A", "listFiles", json!({}));
    assert_eq!(mine.as_array().unwrap().len(), 2);
    assert_eq!(mine[0], json!({ "path": w.path("a.spen"), "name": "a.spen", "open": true, "dirty": false, "window": "Superpencil",
        "lock": { "session": "id-A", "label": "A chat", "you": true, "idleSeconds": 0 } }));
    let all = w.ok("B", "listFiles", json!({ "includeClosed": true }));
    let names: Vec<_> = all.as_array().unwrap().iter().map(|f| (f["name"].as_str().unwrap(), f["open"].as_bool().unwrap())).collect();
    assert_eq!(names, [("a.spen", true), ("b.pen", true), ("c.spen", false)]);
    assert_eq!((&all[0]["lock"]["you"], &all[1]["lock"]), (&json!(false), &Value::Null));
}

#[test]
fn a_lock_keeps_others_out_until_forced() {
    let w = world();
    let a = w.path("a.spen");
    assert_eq!(w.err("A", "save", json!({ "path": a })), "You do not hold the edit lock on a.spen. Call select_file first.");
    assert_eq!(w.claim("A", "a.spen", false)["result"], json!({ "path": a, "name": "a.spen" }));
    until("the page is told", || w.fake.locks_shown(&a).is_some_and(|l| l[0]["label"] == "A chat" && l[0]["session"] == "id-A" && l[0]["since"].is_i64()));
    assert_eq!(w.ok("A", "heartbeat", json!({})), json!({ "held": 1 }));
    assert_eq!(w.ok("B", "heartbeat", json!({})), json!({ "held": 0 }));

    assert_eq!(
        w.claim("B", "a.spen", false)["error"],
        "a.spen is locked by another AI session \"A chat\" (active 0s ago). Ask the user before interrupting it; call select_file again with force: true to take over."
    );
    assert_eq!(w.call("B", "a.spen", "echo", json!({}), true)["error"], "a.spen is locked by session \"A chat\". Call select_file with force: true to take over.");
    assert_eq!(w.call("B", "a.spen", "echo", json!({ "x": 1 }), false)["result"], json!({ "x": 1 }), "reading needs no lock");

    assert_eq!(w.claim("B", "a.spen", true)["result"]["warning"], "Took over the lock from session \"A chat\" (forced). That session can no longer edit this file.");
    let lost = "You no longer hold the lock on a.spen: session \"B chat\" took over the lock. Call select_file (with force: true if needed) to continue editing.";
    assert_eq!(w.call("A", "a.spen", "echo", json!({}), true)["error"], lost);

    // The user takes it away in the editor.
    assert!(w.bridge.on_page_message(&a, &json!({ "type": "revokeLock" })));
    until("the page shows no lock", || w.fake.locks_shown(&a) == Some(json!([])));
    assert!(w.err("B", "save", json!({ "path": a })).contains("the user revoked your lock in the editor"));
    assert_eq!(w.call("A", "a.spen", "echo", json!({}), true)["error"], lost, "each chat keeps its own reason");
    w.claim("B", "a.spen", false);
    assert_eq!(w.ok("B", "save", json!({ "path": a })), json!({ "saved": true }));

    // Release: one design, or all of a session's.
    w.claim("B", "b.pen", false);
    w.ok("A", "release", json!({}));
    assert_eq!(w.ok("B", "heartbeat", json!({}))["held"], 2);
    w.ok("B", "release", json!({ "path": a.to_string_lossy().replace('\\', "/") }));
    assert_eq!(w.ok("B", "heartbeat", json!({}))["held"], 1);
    w.ok("B", "release", json!({}));
    assert_eq!(w.ok("B", "heartbeat", json!({}))["held"], 0);
    assert!(w.claim("A", "a.spen", false)["result"]["warning"].is_null());
    assert_eq!(w.claim("", "a.spen", false)["error"], "missing session");
    assert!(!w.bridge.on_page_message(&a, &json!({ "type": "edit" })));
    assert!(!w.bridge.on_page_message(&a, &json!(5)));
}

#[test]
fn an_idle_holder_is_taken_over_and_a_silent_one_loses_the_lock() {
    let ms = Duration::from_millis;
    let w = world_with(Timing { lock_ttl: ms(1200), takeover_idle: ms(600), sweep: ms(50), ..quick() }, false);
    let a = w.path("a.spen");
    w.claim("A", "a.spen", false);
    assert!(w.claim("B", "a.spen", false)["error"].is_string());
    thread::sleep(ms(700));
    let r = w.claim("B", "a.spen", false);
    assert_eq!(r["result"]["warning"], "Took over the lock from session \"A chat\" (idle for 1s). That session can no longer edit this file.");
    // Heartbeats keep it; without them it is gone and the page is told.
    for _ in 0..8 {
        thread::sleep(ms(200));
        assert_eq!(w.ok("B", "heartbeat", json!({}))["held"], 1);
    }
    until("the lock ends", || w.fake.locks_shown(&a) == Some(json!([])));
    assert_eq!(w.ok("B", "heartbeat", json!({}))["held"], 0);
    assert_eq!(w.err("B", "save", json!({ "path": a })), "You do not hold the edit lock on a.spen. Call select_file first.");
}

#[test]
fn claiming_a_closed_design_opens_it() {
    let w = world();
    let r = w.claim("A", "c.spen", false);
    assert_eq!(r["result"]["name"], "c.spen", "{r}");
    assert_eq!(*w.fake.calls.lock().unwrap(), ["open"]);
    assert_eq!(w.call("A", "c.spen", "echo", json!({ "y": 2 }), true)["result"]["y"], 2);

    assert!(w.claim("A", "gone.spen", false)["error"].as_str().unwrap().starts_with("could not open"));
    assert_eq!(w.claim("A", "notes.txt", false)["error"], "notes.txt is not a design (.spen or .pen)");
    std::fs::write(w.path("broken.pen"), "").unwrap();
    assert_eq!(w.claim("A", "broken.pen", false)["error"], "this file is not a design");
    assert_eq!(w.call("A", "other.spen", "echo", json!({}), false)["error"], "other.spen is not open in this window. Call select_file first.");
    // It opens but its editor never loads: claimed all the same, as in VS Code.
    let w = world_with(Timing { open: Duration::from_millis(400), ..quick() }, true);
    assert_eq!(w.claim("A", "c.spen", false)["result"]["name"], "c.spen");
}

#[test]
fn calls_reach_the_page_and_its_answers_come_back() {
    let w = world();
    let a = w.path("a.spen");
    w.claim("A", "a.spen", false);
    assert_eq!(w.call("A", "a.spen", "echo", json!({ "id": "n1" }), true)["result"], json!({ "id": "n1" }));
    let sent = w.fake.posts.lock().unwrap().iter().rev().find(|(_, m)| m["type"] == "mcp").unwrap().1.clone();
    assert!(sent["id"].is_u64());
    assert_eq!((&sent["method"], &sent["params"], &sent["write"], &sent["keep"]), (&json!("echo"), &json!({ "id": "n1" }), &json!(true), &json!(true)));
    assert_eq!(*w.fake.calls.lock().unwrap(), ["due", "done"]);

    w.fake.calls.lock().unwrap().clear();
    assert_eq!(w.call("A", "a.spen", "bad", json!({}), false)["error"], "there is no layer with that id");
    assert_eq!(w.call("A", "a.spen", "nothing", json!({}), false), json!({}), "no result stays no result");
    assert!(w.fake.calls.lock().unwrap().is_empty(), "reading is no business of the version history");
    w.call("A", "a.spen", "bad", json!({}), true);
    assert_eq!(*w.fake.calls.lock().unwrap(), ["due", "done"], "also after an error");

    assert_eq!(w.ok("A", "versions", json!({ "path": a })), json!([{ "id": "a-1" }]));
    assert_eq!(w.ok("A", "restoreVersion", json!({ "path": a, "version": "a-1" })), json!({ "restored": "a-1", "notes": [] }));
    assert!(w.err("B", "restoreVersion", json!({ "path": a, "version": "a-1" })).contains("is locked by session"));
    assert_eq!(w.bridge.ask_page(&a, "echo", json!([1]), Duration::from_secs(1)), Ok(json!([1])));
    assert_eq!(w.bridge.ask_page(&a, "nothing", json!({}), Duration::from_secs(1)), Ok(Value::Null));
    // An answer nobody waits for (any more).
    assert!(w.bridge.on_page_message(&a, &json!({ "type": "mcpResult", "id": 999, "result": 1 })));
    assert!(w.bridge.on_page_message(&a, &json!({ "type": "mcpResult" })));
}

#[test]
fn a_page_that_does_not_answer_ends_in_a_timeout() {
    let w = world();
    let (a, b) = (w.path("a.spen"), w.path("b.pen"));
    w.claim("A", "a.spen", false);
    w.fake.mute.lock().unwrap().insert(a.clone());
    let t0 = Instant::now();
    assert_eq!(w.call("A", "a.spen", "echo", json!({}), true)["error"], "the editor did not respond to echo within 2s");
    assert!(t0.elapsed() < Duration::from_secs(3));
    assert_eq!(*w.fake.calls.lock().unwrap(), ["due", "done"]);

    // The designs that answer are still reported.
    let t0 = Instant::now();
    let r = w.ok("A", "aiPenPending", json!({}));
    assert_eq!(r, json!([{ "path": b, "name": "b.pen", "requests": [{ "request_id": "r1", "status": "waiting" }] }]));
    assert!(t0.elapsed() < Duration::from_millis(1400));

    // Closing the design ends the wait at once, and its lock.
    thread::scope(|s| {
        let waiting = s.spawn(|| w.call("A", "a.spen", "echo", json!({}), false));
        thread::sleep(Duration::from_millis(150));
        w.fake.open.lock().unwrap().remove(0);
        w.bridge.closed(&a);
        assert_eq!(waiting.join().unwrap()["error"], "a.spen was closed before the editor answered");
    });
    assert_eq!(w.ok("A", "heartbeat", json!({}))["held"], 0);

    // So does stopping.
    w.fake.mute.lock().unwrap().insert(b.clone());
    thread::scope(|s| {
        let waiting = s.spawn(|| w.call("A", "b.pen", "echo", json!({}), false));
        thread::sleep(Duration::from_millis(150));
        w.bridge.stop();
        assert_eq!(waiting.join().unwrap()["error"], "Superpencil is closing");
    });
    assert!(w.bridge.ask_page(&b, "echo", json!({}), Duration::from_secs(5)).is_err());
}

#[test]
fn a_page_still_loading_is_waited_for() {
    let w = world_with(Timing { load: Duration::from_secs(3), ..quick() }, false);
    w.fake.open.lock().unwrap()[0].loaded = false;
    thread::scope(|s| {
        let waiting = s.spawn(|| w.call("A", "a.spen", "echo", json!({ "z": 3 }), false));
        thread::sleep(Duration::from_millis(250));
        assert!(!w.fake.posts.lock().unwrap().iter().any(|(_, m)| m["type"] == "mcp"));
        w.fake.open.lock().unwrap()[0].loaded = true;
        assert_eq!(waiting.join().unwrap()["result"]["z"], 3);
    });
    assert_eq!(w.ok("A", "commentsPending", json!({})), json!([{ "path": w.path("a.spen"), "name": "a.spen", "comments": [{ "id": "c1", "text": "bigger" }] }]));
}

#[test]
fn a_slow_call_holds_up_nobody() {
    let w = world();
    w.claim("A", "a.spen", false);
    w.claim("B", "b.pen", false);
    let t0 = Instant::now();
    thread::scope(|s| {
        let slow: Vec<_> = (0..20).map(|_| s.spawn(|| w.call("A", "a.spen", "slow", json!({ "ms": 1000 }), false))).collect();
        thread::sleep(Duration::from_millis(50));
        let quick: Vec<_> = (0..40)
            .map(|i| {
                let w = &w;
                s.spawn(move || {
                    assert_eq!(w.call("B", "b.pen", "echo", json!({ "i": i }), true)["result"]["i"], i);
                    assert_eq!(w.ok("A", "heartbeat", json!({}))["held"], 1);
                })
            })
            .collect();
        quick.into_iter().for_each(|t| t.join().unwrap());
        assert!(t0.elapsed() < Duration::from_millis(950), "{:?}", t0.elapsed());
        for t in slow {
            assert_eq!(t.join().unwrap()["result"], "slept");
        }
    });
    assert!(t0.elapsed() < Duration::from_millis(1900), "{:?}", t0.elapsed());
}

#[test]
fn locks_follow_save_as() {
    let w = world();
    let (from, to) = (w.path("a.spen"), w.path("renamed.spen"));
    w.claim("B", "a.spen", false);
    w.claim("A", "a.spen", true);
    w.fake.mute.lock().unwrap().insert(from.clone());
    thread::scope(|s| {
        let waiting = s.spawn(|| w.call("A", "a.spen", "echo", json!({}), true));
        until("the page is asked", || w.fake.posts.lock().unwrap().iter().any(|(_, m)| m["type"] == "mcp"));
        w.fake.open.lock().unwrap()[0].path = to.clone();
        w.bridge.moved(&from, &to);
        let id = w.fake.posts.lock().unwrap().iter().find(|(_, m)| m["type"] == "mcp").unwrap().1["id"].clone();
        w.bridge.on_page_message(&to, &json!({ "type": "mcpResult", "id": id, "result": "late" }));
        assert_eq!(waiting.join().unwrap()["result"], "late");
    });
    assert_eq!(w.call("A", "renamed.spen", "echo", json!({}), true)["result"], json!({}));
    assert!(w.call("B", "renamed.spen", "echo", json!({}), true)["error"].as_str().unwrap().contains("took over"));
    until("the page is told", || w.fake.locks_shown(&to).is_some_and(|l| l[0]["label"] == "A chat"));
}

#[test]
fn text_files_beside_the_design() {
    let w = world();
    let a = w.path("a.spen");
    let write = |who: &str, rel: &str| w.send(who, "writeAsset", json!({ "path": a, "rel": rel, "content": "void main(){}" }));
    assert_eq!(write("A", "x.glsl")["error"], "You do not hold the edit lock on a.spen. Call select_file first.");
    w.claim("A", "a.spen", false);
    assert_eq!(write("A", "shaders/x.glsl")["result"]["url"], "./shaders/x.glsl");
    assert_eq!(w.ok("B", "readAsset", json!({ "path": a, "rel": "shaders/x.glsl" }))["content"], "void main(){}");
    assert_eq!(w.err("B", "readAsset", json!({ "path": a, "rel": "no.txt" })), "no.txt does not exist");
    for bad in ["../x.txt", "a/../../x.txt", "/x.txt", "", "run.exe"] {
        assert!(write("A", bad)["error"].is_string(), "{bad}");
    }
    // Elsewhere "C:" is a name like any other.
    #[cfg(windows)]
    assert!(write("A", "C:/x.txt")["error"].is_string());
    assert!(!w.dir.path().join("x.txt").exists());
}

#[test]
fn exports_one_file_or_many() {
    let w = world();
    let a = w.path("a.spen");
    let one = |params: Value, target: Value| w.send("A", "export", json!({ "path": a, "params": params, "target": target }));
    assert_eq!(one(json!({ "id": "n1" }), Value::Null)["result"]["path"], json!(w.path("exports").join("Coin.png")));
    assert_eq!(std::fs::read(w.path("exports").join("Coin.png")).unwrap(), b"PNG");
    assert_eq!(one(json!({ "id": "n1", "format": "svg" }), json!("art/./sub/c.svg"))["result"]["path"], json!(w.path("art").join("sub").join("c.svg")));
    assert_eq!(std::fs::read_to_string(w.path("art").join("sub").join("c.svg")).unwrap(), "<svg/>");

    let many = |ids: Value, target: Value| w.send("A", "export", json!({ "path": a, "params": { "ids": ids, "format": "png" }, "target": target }));
    let r = many(json!(["n0"]), json!("./exports/icons/"))["result"].clone();
    assert_eq!(r["folder"], json!(w.path("exports").join("icons")));
    assert_eq!(r["written"], json!(["Coin@2x.png"]));
    assert_eq!(r["failed"][0], "Icons/Gem@2x.png: It is hidden.");
    assert!(r["failed"][1].as_str().unwrap().starts_with("../out.png: "), "{r}");
    assert!(w.path("exports").join("icons").join("Coin@2x.png").is_file());
    for bad in ["../elsewhere", "C:\\x", "/x", "a/../b"] {
        assert_eq!(many(json!(["n0"]), json!(bad))["error"], "path must be a folder inside the design's own folder, such as \"exports/icons\"", "{bad}");
    }
    assert_eq!(many(json!(["many"]), Value::Null)["error"], "that is 201 files: ask for at most 200 at a time");
}

#[test]
fn a_video_is_read_with_a_ticket_that_ends_with_the_call() {
    let w = world();
    let a = w.path("a.spen");
    let clip = w.path("clip.MP4");
    std::fs::write(&clip, b"0123456789").unwrap();
    let r = w.ok("A", "readVideo", json!({ "path": a, "file": clip, "params": { "count": 5 } }));
    assert_eq!((&r["name"], &r["size"], &r["count"]), (&json!("clip.MP4"), &json!(10), &json!(5)));
    assert_eq!((&r["first"], &r["rest"], &r["past"]), (&json!("MDEyMw=="), &json!("NDU2Nzg5"), &json!("")));
    let ticket = r["token"].as_str().unwrap();
    assert_eq!(w.bridge.media_chunk(ticket, 0, 4), json!({ "error": "the video is no longer being read" }));
    assert_eq!(w.bridge.media_chunk("", 0, 4)["error"], "the video is no longer being read");
    assert_eq!(w.err("A", "readVideo", json!({ "path": a, "file": a })), "not a video file (mp4, m4v, mov, webm, mkv, ogv, avi)");
    assert!(w.err("A", "readVideo", json!({ "path": a, "file": w.path("no.mp4") })).starts_with("file not found: "));
}

#[test]
fn a_host_that_panics_does_not_take_the_bridge_down() {
    struct Bad;
    impl BridgeHost for Bad {
        fn open_designs(&self) -> Vec<OpenDesign> {
            panic!("on purpose, for this test")
        }
        fn closed_designs(&self) -> Vec<PathBuf> { Vec::new() }
        fn open_in_background(&self, _: &Path) -> Result<(), String> { Ok(()) }
        fn post(&self, _: &Path, _: Value) {}
        fn save(&self, _: &Path) -> Result<bool, String> { Ok(false) }
        fn versions(&self, _: &Path) -> Result<Value, String> { Ok(Value::Null) }
        fn ai_due(&self, _: &Path) -> bool { false }
        fn ai_done(&self, _: &Path) {}
    }
    let mut w = world();
    let dir = tempfile::tempdir().unwrap();
    let bridge = Bridge::start(Arc::new(Bad), &dir.path().join("bridges"), "Bad").unwrap();
    let info = registry(dir.path()).unwrap();
    (w.port, w.token) = (info["port"].as_u64().unwrap() as u16, info["token"].as_str().unwrap().into());
    for _ in 0..3 {
        assert_eq!(w.err("A", "listFiles", json!({})), "something went wrong in Superpencil while it handled listFiles");
    }
    assert_eq!(w.ok("A", "ping", json!({}))["window"], "Bad");
    drop(bridge);
    assert_eq!(std::fs::read_dir(dir.path().join("bridges")).unwrap().count(), 0);
}
