//! The address on this computer that AI chats (extension/mcp.ts) talk to. Counterpart of extension/bridge.ts: same registry
//! file, same requests, same answers and error sentences, same rules for edit locks.
//!
//! Each request runs on a thread of its own, so one that waits (for a page, for a save) holds up nobody else. No lock is
//! held while waiting or while calling the host. What the program tells the bridge (`focused`, `loaded`, `closed`,
//! `moved`, `on_page_message`) never calls the host back on the caller's thread: the keeper thread does that.
use crate::{assets, files, now_ms};
use base64::Engine;
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::io::{Read, Seek, SeekFrom, Write};
use std::net::TcpListener;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicI64, AtomicU64, AtomicUsize, Ordering};
use std::sync::{mpsc, Arc, Mutex, MutexGuard};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};
use tiny_http::{Header, Method, Request, Response, Server};

/// What the bridge needs from the program. Called from the bridge's own threads; may block.
pub trait BridgeHost: Send + Sync + 'static {
    /// Open designs: (path, has unsaved changes, the editor has loaded it).
    fn open_designs(&self) -> Vec<OpenDesign>;
    /// Designs the program knows and that are not open (recent ones, and those beside open ones).
    fn closed_designs(&self) -> Vec<PathBuf>;
    /// Opens a design in a window of its own without taking the focus, and returns once it was asked for.
    fn open_in_background(&self, path: &Path) -> Result<(), String>;
    /// Sends a message to the design's page.
    fn post(&self, path: &Path, message: Value);
    fn save(&self, path: &Path) -> Result<bool, String>;
    /// Version history of an open design.
    fn versions(&self, path: &Path) -> Result<Value, String>;
    fn ai_due(&self, path: &Path) -> bool;
    fn ai_done(&self, path: &Path);
}
#[derive(Clone, Debug)]
pub struct OpenDesign {
    pub path: PathBuf,
    pub dirty: bool,
    pub loaded: bool,
}

/// How long things may take. The tests make them short.
#[doc(hidden)]
#[derive(Clone, Debug)]
pub struct Timing {
    /// How long a lock survives without heartbeats (the MCP process sends one every 15 s).
    pub lock_ttl: Duration,
    /// A holder idle for longer than this can be taken over with a warning, without force.
    pub takeover_idle: Duration,
    pub sweep: Duration,
    pub call: Duration,
    pub video: Duration,
    /// aiPenPending and commentsPending, all designs together: a chat waits 10 s for the answer.
    pub pending: Duration,
    /// For a page that is still loading when it is asked something.
    pub load: Duration,
    /// For a design that is opened because a chat selected it.
    pub open: Duration,
    /// For edits on their way from the page before a save.
    pub settle: Duration,
    /// All pictures of one export.
    pub export: Duration,
}
impl Default for Timing {
    fn default() -> Self {
        let s = Duration::from_secs;
        Timing {
            lock_ttl: s(45),
            takeover_idle: s(120),
            sweep: s(10),
            call: s(60),
            video: s(280),
            pending: s(8),
            load: s(15),
            open: s(30),
            settle: Duration::from_millis(120),
            export: s(240),
        }
    }
}

const MAX_BODY: u64 = 200 * 1024 * 1024;
/// Requests answered at the same time; most of them only wait for a page.
const MAX_WORKERS: usize = 256;
const VIDEO_TYPES: [&str; 7] = ["mp4", "m4v", "mov", "webm", "mkv", "ogv", "avi"];
const MAX_VIDEO_BYTES: u64 = 1024 * 1024 * 1024;
const MAX_CHUNK: u64 = 8 * 1024 * 1024;
/// A chat that lost its lock is told why when it comes back within this time.
const LOST_KEPT_MS: i64 = 24 * 3_600_000;
const CLOSING: &str = "Superpencil is closing";

/// A page's answer; None when it answered without a result.
type Answer = Result<Option<Value>, String>;

#[derive(Clone)]
struct Session {
    id: String,
    label: String,
}
struct Lock {
    path: PathBuf,
    session: String,
    label: String,
    since: i64,
    last_active: i64,
    heartbeat: i64,
}
struct Lost {
    why: String,
    at: i64,
}
/// A question a page has not answered yet.
struct Pending {
    path: PathBuf,
    answer: mpsc::Sender<(PathBuf, Answer)>,
}

#[derive(Default)]
struct State {
    closed: bool,
    /// By design (`key_of`).
    locks: HashMap<String, Lock>,
    /// Why a session lost a lock, reported on its next write attempt. By (session, design).
    lost: HashMap<(String, String), Lost>,
    pending: HashMap<u64, Pending>,
    /// Video files an MCP call asked the editor to read: ticket -> file. The page can only read what is listed here.
    media: HashMap<String, (PathBuf, u64)>,
}

/// Work for the keeper thread.
enum Job {
    Registry,
    /// Tells a design's page who holds its lock.
    Locks(PathBuf),
    Stop,
}

struct Inner {
    host: Arc<dyn BridgeHost>,
    window: String,
    token: String,
    port: u16,
    file: PathBuf,
    timing: Timing,
    closed: AtomicBool,
    state: Mutex<State>,
    seq: AtomicU64,
    workers: AtomicUsize,
    last_focused: AtomicI64,
    /// Held while the registry file is written or removed.
    registry: Mutex<()>,
    jobs: mpsc::Sender<Job>,
    server: Mutex<Option<Arc<Server>>>,
}

pub struct Bridge {
    inner: Arc<Inner>,
    listening: Mutex<Option<JoinHandle<()>>>,
}

impl Bridge {
    /// Starts listening on 127.0.0.1 and writes the registry file into `bridges_dir`. `window`: the name chats are shown.
    pub fn start(host: Arc<dyn BridgeHost>, bridges_dir: &Path, window: &str) -> Result<Arc<Self>, String> {
        Self::start_with(host, bridges_dir, window, Timing::default())
    }

    #[doc(hidden)]
    pub fn start_with(host: Arc<dyn BridgeHost>, bridges_dir: &Path, window: &str, timing: Timing) -> Result<Arc<Self>, String> {
        let no = |e: &dyn std::fmt::Display| format!("AI chats cannot reach the app: {e}");
        std::fs::create_dir_all(bridges_dir).map_err(|e| no(&e))?;
        let listener = TcpListener::bind(("127.0.0.1", 0)).map_err(|e| no(&e))?;
        let port = listener.local_addr().map_err(|e| no(&e))?.port();
        let server = serve(&listener).map_err(|e| no(&e))?;
        let (jobs, todo) = mpsc::channel();
        let inner = Arc::new(Inner {
            host,
            window: window.to_string(),
            token: random_hex(24)?,
            port,
            file: bridges_dir.join(format!("{}-{}.json", std::process::id(), random_hex(3)?)),
            timing,
            closed: AtomicBool::new(false),
            state: Mutex::default(),
            seq: AtomicU64::new(0),
            workers: AtomicUsize::new(0),
            last_focused: AtomicI64::new(now_ms()),
            registry: Mutex::new(()),
            jobs,
            server: Mutex::new(Some(server)),
        });
        inner.write_registry(&[]).map_err(|e| no(&e))?;
        let bridge = Arc::new(Bridge { inner: inner.clone(), listening: Mutex::new(None) });
        let i = inner.clone();
        thread::Builder::new().name("bridge-keeper".into()).spawn(move || i.keep(todo)).map_err(|e| no(&e))?;
        let i = inner.clone();
        let listening = thread::Builder::new().name("bridge".into()).spawn(move || i.listen(listener)).map_err(|e| no(&e))?;
        *lock(&bridge.listening) = Some(listening);
        inner.job(Job::Registry);
        Ok(bridge)
    }

    /// A window of the program got the focus: chats prefer the program used last.
    pub fn focused(&self) {
        self.inner.last_focused.store(now_ms(), Ordering::Relaxed);
        self.inner.job(Job::Registry);
    }

    /// 'mcpResult' and 'revokeLock' from a design's page. True when it was one of those.
    pub fn on_page_message(&self, design: &Path, m: &Value) -> bool {
        match m["type"].as_str() {
            Some("mcpResult") => {
                let id = m["id"].as_u64().or_else(|| m["id"].as_f64().map(|n| n as u64));
                let waiting = id.and_then(|id| lock(&self.inner.state).pending.remove(&id));
                if let Some(p) = waiting {
                    let answer = match &m["error"] {
                        e if truthy(e) => Err(string_of(e)),
                        _ => Ok(m.get("result").cloned()),
                    };
                    let _ = p.answer.send((p.path, answer));
                }
                true
            }
            Some("revokeLock") => {
                let key = key_of(design);
                let mut st = lock(&self.inner.state);
                if let Some(l) = st.locks.remove(&key) {
                    st.lost.insert((l.session, key), Lost { why: "the user revoked your lock in the editor".into(), at: now_ms() });
                    drop(st);
                    self.inner.job(Job::Locks(design.to_path_buf()));
                }
                true
            }
            _ => false,
        }
    }

    /// The page of a design has loaded: it is told who holds the lock.
    pub fn loaded(&self, design: &Path) {
        self.inner.job(Job::Locks(design.to_path_buf()));
        self.inner.job(Job::Registry);
    }

    pub fn closed(&self, design: &Path) {
        let key = key_of(design);
        let mut st = lock(&self.inner.state);
        st.locks.remove(&key);
        // Nobody will answer these any more.
        let gone: Vec<u64> = st.pending.iter().filter(|(_, p)| key_of(&p.path) == key).map(|(id, _)| *id).collect();
        for p in gone.iter().filter_map(|id| st.pending.remove(id)) {
            let why = format!("{} was closed before the editor answered", name_of(&p.path));
            let _ = p.answer.send((p.path, Err(why)));
        }
        drop(st);
        self.inner.job(Job::Registry);
    }

    /// Save As: locks follow the design.
    pub fn moved(&self, from: &Path, to: &Path) {
        let (old, new) = (key_of(from), key_of(to));
        let mut st = lock(&self.inner.state);
        if old != new {
            if let Some(mut l) = st.locks.remove(&old) {
                l.path = to.to_path_buf();
                st.locks.insert(new.clone(), l);
            }
            let lost: Vec<_> = st.lost.keys().filter(|(_, k)| *k == old).cloned().collect();
            for k in lost {
                if let Some(why) = st.lost.remove(&k) {
                    st.lost.insert((k.0, new.clone()), why);
                }
            }
            for p in st.pending.values_mut().filter(|p| key_of(&p.path) == old) {
                p.path = to.to_path_buf();
            }
        }
        drop(st);
        self.inner.job(Job::Locks(to.to_path_buf()));
        self.inner.job(Job::Registry);
    }

    /// 'mediaChunk': a piece of a video as base64, or { error }.
    pub fn media_chunk(&self, token: &str, offset: u64, length: u64) -> Value {
        let found = lock(&self.inner.state).media.get(token).cloned();
        let Some((file, size)) = found else { return json!({ "error": "the video is no longer being read" }) };
        match read_piece(&file, offset, length.min(MAX_CHUNK).min(size.saturating_sub(offset))) {
            Ok(data) => Value::String(base64::engine::general_purpose::STANDARD.encode(data)),
            Err(e) => json!({ "error": format!("the video could not be read ({e})") }),
        }
    }

    /// Asks a design's page something, as an AI chat's request would ('call' in bridge.ts, without a lock).
    /// Blocks and calls the host on the caller's thread.
    pub fn ask_page(&self, design: &Path, method: &str, params: Value, timeout: Duration) -> Result<Value, String> {
        self.inner.call(design, method, params, false, None, timeout).map(Option::unwrap_or_default)
    }

    /// Stops listening and removes the registry file.
    pub fn stop(&self) {
        let i = &self.inner;
        i.closed.store(true, Ordering::SeqCst);
        {
            let _writing = lock(&i.registry);
            let _ = std::fs::remove_file(&i.file);
        }
        let waiting = {
            let mut st = lock(&i.state);
            st.closed = true;
            st.locks.clear();
            st.media.clear();
            std::mem::take(&mut st.pending)
        };
        for p in waiting.into_values() {
            let _ = p.answer.send((p.path, Err(CLOSING.into())));
        }
        i.job(Job::Stop);
        let server = lock(&i.server).take();
        if let Some(s) = server {
            s.unblock();
        }
        // That thread never calls the host, so this cannot wait for something the caller holds.
        let listening = lock(&self.listening).take();
        if let Some(t) = listening {
            let _ = t.join();
        }
    }
}

impl Drop for Bridge {
    fn drop(&mut self) {
        self.stop();
    }
}

// ---------- listening ----------

fn serve(listener: &TcpListener) -> Result<Arc<Server>, String> {
    let own = listener.try_clone().map_err(|e| e.to_string())?;
    Server::from_listener(own, None).map(Arc::new).map_err(|e| e.to_string())
}

impl Inner {
    fn is_closed(&self) -> bool {
        self.closed.load(Ordering::SeqCst)
    }

    fn job(&self, j: Job) {
        let _ = self.jobs.send(j);
    }

    fn listen(self: Arc<Self>, listener: TcpListener) {
        while !self.is_closed() {
            let Some(server) = lock(&self.server).clone() else { break };
            match server.recv() {
                Ok(req) => self.clone().work(req),
                Err(_) if self.is_closed() => break,
                // tiny_http gives up listening after any error on one connection: go on with a new one, on the same port.
                Err(_) => {
                    thread::sleep(Duration::from_millis(100));
                    if let Ok(again) = serve(&listener) {
                        let mut slot = lock(&self.server);
                        if slot.is_some() {
                            *slot = Some(again);
                        }
                    }
                }
            }
        }
    }

    fn work(self: Arc<Self>, req: Request) {
        struct Busy(Arc<Inner>);
        impl Drop for Busy {
            fn drop(&mut self) {
                self.0.workers.fetch_sub(1, Ordering::SeqCst);
            }
        }
        let before = self.workers.fetch_add(1, Ordering::SeqCst);
        let busy = Busy(self);
        if before >= MAX_WORKERS {
            drop(req);
            return;
        }
        // Without a thread the request is dropped, which answers it with status 500.
        let _ = thread::Builder::new().name("bridge-request".into()).spawn(move || busy.0.handle(req));
    }

    fn handle(&self, mut req: Request) {
        if !from_this_computer(&req) {
            return refuse(req, 403, "not from this computer");
        }
        let given = req.headers().iter().find(|h| h.field.equiv("x-pen-token")).map(|h| h.value.as_str().to_string());
        if !same_secret(given.as_deref().unwrap_or(""), &self.token) {
            return refuse(req, 403, "bad token");
        }
        if *req.method() != Method::Post {
            return refuse(req, 405, "POST only");
        }
        if req.body_length().is_some_and(|n| n as u64 > MAX_BODY) {
            return refuse(req, 413, "the request is too large");
        }
        let mut body = Vec::new();
        if req.as_reader().take(MAX_BODY + 1).read_to_end(&mut body).is_err() {
            return refuse(req, 400, "the request did not arrive whole");
        }
        if body.len() as u64 > MAX_BODY {
            return refuse(req, 413, "the request is too large");
        }
        let Some(Value::Object(mut msg)) = parse(&body) else { return refuse(req, 400, "bad json") };
        drop(body);
        let method = msg.get("method").and_then(Value::as_str).unwrap_or("").to_string();
        let params = match msg.remove("params") {
            Some(Value::Object(p)) => p,
            _ => Map::new(),
        };
        let session = msg.get("session").and_then(|s| {
            let id = s["id"].as_str().filter(|id| !id.is_empty())?.to_string();
            Some(Session { id, label: s["label"].as_str().unwrap_or("AI chat").to_string() })
        });
        let run = std::panic::AssertUnwindSafe(|| self.dispatch(&method, params, session.as_ref()));
        let answer = std::panic::catch_unwind(run).unwrap_or_else(|_| Err(format!("something went wrong in Superpencil while it handled {method}")));
        let mut out = Map::new();
        match answer {
            Ok(Some(v)) => drop(out.insert("result".into(), v)),
            Ok(None) => {}
            Err(e) => drop(out.insert("error".into(), e.into())),
        }
        reply(req, &serde_json::to_vec(&out).unwrap_or_default());
    }

    // ---------- the keeper: what happens beside the requests ----------

    fn keep(&self, todo: mpsc::Receiver<Job>) {
        let mut next = Instant::now() + self.timing.sweep;
        while !self.is_closed() {
            let job = todo.recv_timeout(next.saturating_duration_since(Instant::now()));
            // The host is the program's own code: should it panic, the bridge goes on.
            let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| match job {
                Ok(Job::Registry) => {
                    let mut folders: Vec<String> = Vec::new();
                    for f in self.host.open_designs().iter().filter_map(|d| d.path.parent()).map(text_of) {
                        if !folders.contains(&f) {
                            folders.push(f);
                        }
                    }
                    let _ = self.write_registry(&folders);
                }
                Ok(Job::Locks(design)) => {
                    let locks: Vec<Value> = lock(&self.state)
                        .locks
                        .get(&key_of(&design))
                        .map(|l| json!({ "session": l.session, "label": l.label, "since": l.since, "lastActive": l.last_active }))
                        .into_iter()
                        .collect();
                    self.host.post(&design, json!({ "type": "locks", "locks": locks }));
                }
                Ok(Job::Stop) | Err(_) => {}
            }));
            if Instant::now() >= next {
                self.sweep();
                next = Instant::now() + self.timing.sweep;
            }
        }
    }

    fn sweep(&self) {
        let now = now_ms();
        let ttl = ms(self.timing.lock_ttl);
        let mut gone = Vec::new();
        let mut st = lock(&self.state);
        st.locks.retain(|_, l| {
            let alive = now - l.heartbeat <= ttl;
            if !alive {
                gone.push(l.path.clone());
            }
            alive
        });
        st.lost.retain(|_, l| now - l.at < LOST_KEPT_MS);
        drop(st);
        for design in gone {
            self.job(Job::Locks(design));
        }
    }

    /// Whole or not at all: a chat may be reading it.
    fn write_registry(&self, folders: &[String]) -> std::io::Result<()> {
        let info = json!({
            "port": self.port,
            "token": self.token,
            "pid": std::process::id(),
            "window": self.window,
            "folders": folders,
            "lastFocused": self.last_focused.load(Ordering::Relaxed),
        });
        let _writing = lock(&self.registry);
        if self.is_closed() {
            return Ok(());
        }
        let tmp = self.file.with_extension("tmp");
        let _ = std::fs::remove_file(&tmp);
        let mut how = std::fs::OpenOptions::new();
        how.write(true).create_new(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut how, 0o600);
        let written = how.open(&tmp).and_then(|mut f| f.write_all(info.to_string().as_bytes())).and_then(|_| {
            // Windows refuses while another program has the file open: try again shortly.
            let mut tries = 0;
            loop {
                match std::fs::rename(&tmp, &self.file) {
                    Err(_) if tries < 8 => {
                        tries += 1;
                        thread::sleep(Duration::from_millis(10 * tries));
                    }
                    r => return r,
                }
            }
        });
        if written.is_err() {
            let _ = std::fs::remove_file(&tmp);
        }
        written
    }

    // ---------- requests ----------

    fn dispatch(&self, method: &str, mut params: Map<String, Value>, session: Option<&Session>) -> Answer {
        let path = params.get("path").and_then(Value::as_str).filter(|p| !p.is_empty()).map(PathBuf::from);
        let need = || path.clone().ok_or_else(|| "missing path".to_string());
        let some = |v: Value| Ok(Some(v));
        match method {
            "ping" => some(json!({ "ok": true, "window": self.window })),
            "listFiles" => some(self.list_files(params.get("includeClosed").is_some_and(truthy), session)),
            "claim" => self.claim(&need()?, params.get("force").is_some_and(truthy), session).map(Some),
            "release" => {
                if let Some(s) = session {
                    let only = path.as_deref().map(key_of);
                    let mut gone = Vec::new();
                    lock(&self.state).locks.retain(|key, l| {
                        let mine = l.session == s.id && only.as_ref().is_none_or(|o| o == key);
                        if mine {
                            gone.push(l.path.clone());
                        }
                        !mine
                    });
                    for design in gone {
                        self.job(Job::Locks(design));
                    }
                }
                some(json!({ "ok": true }))
            }
            "heartbeat" => {
                let mut held = 0;
                if let Some(s) = session {
                    for l in lock(&self.state).locks.values_mut().filter(|l| l.session == s.id) {
                        l.heartbeat = now_ms();
                        held += 1;
                    }
                }
                some(json!({ "held": held }))
            }
            "call" => {
                let what = params.get("method").and_then(Value::as_str).unwrap_or("").to_string();
                let write = params.get("write").is_some_and(truthy);
                self.call(&need()?, &what, object(params.remove("params")), write, session, self.timing.call)
            }
            "readVideo" => {
                let file = params.get("file").and_then(Value::as_str).unwrap_or("").to_string();
                self.read_video(&need()?, &file, object(params.remove("params")), session)
            }
            // AI Pen requests waiting in every loaded design (read-only, no lock needed).
            "aiPenPending" => some(self.ask_all("aiPenRequests", session, "requests", |r| {
                r["requests"].as_array().map(|a| a.iter().filter(|q| q["status"] == "waiting").cloned().collect()).unwrap_or_default()
            })),
            // Comments the user sent to Claude from an open design (read-only, no lock needed).
            "commentsPending" => some(self.ask_all("sentComments", session, "comments", |r| r.as_array().cloned().unwrap_or_default())),
            "save" => {
                let d = self.require(&need()?)?;
                self.assert_lock(&d.path, session)?;
                thread::sleep(self.timing.settle);
                some(json!({ "saved": self.host.save(&d.path)? }))
            }
            "versions" => some(self.host.versions(&self.require(&need()?)?.path)?),
            "restoreVersion" => {
                let d = self.require(&need()?)?;
                self.assert_lock(&d.path, session)?;
                // The editor does it the way its Restore button does: what it has not sent yet is kept too.
                let version = params.get("version").map(string_of).unwrap_or_default();
                self.call(&d.path, "restoreVersion", json!({ "version": version }), true, session, self.timing.call)
            }
            "readAsset" => {
                let d = self.require(&need()?)?;
                assets::read_text_asset(&d.path, &params.get("rel").map(string_of).unwrap_or_default()).map(Some)
            }
            "writeAsset" => {
                let d = self.require(&need()?)?;
                self.assert_lock(&d.path, session)?;
                let content = params.get("content").map(string_of).unwrap_or_default();
                assets::write_text_asset(&d.path, &params.get("rel").map(string_of).unwrap_or_default(), &content).map(Some)
            }
            "export" => {
                let d = self.require(&need()?)?;
                let target = params.get("target").and_then(Value::as_str).filter(|t| !t.is_empty()).map(str::to_string);
                let what = object(params.remove("params"));
                match what["ids"].is_array() {
                    true => self.export_many(&d.path, target, what, session).map(Some),
                    false => self.export_one(&d.path, target, what, session).map(Some),
                }
            }
            _ => Err(format!("unknown method {method}")),
        }
    }

    fn find(&self, file: &Path) -> Option<OpenDesign> {
        let (open, key) = (self.host.open_designs(), key_of(file));
        // By name first: same_path asks the disk about every design that is another one.
        let at = open.iter().position(|d| key_of(&d.path) == key).or_else(|| open.iter().position(|d| files::same_path(&d.path, file)));
        at.and_then(|i| open.into_iter().nth(i))
    }

    fn require(&self, file: &Path) -> Result<OpenDesign, String> {
        self.find(file).ok_or_else(|| format!("{} is not open in this window. Call select_file first.", name_of(file)))
    }

    fn list_files(&self, include_closed: bool, session: Option<&Session>) -> Value {
        let open = self.host.open_designs();
        let closed = if include_closed { self.host.closed_designs() } else { Vec::new() };
        let st = lock(&self.state);
        let mut seen: Vec<String> = Vec::new();
        let mut out = Vec::new();
        for d in &open {
            let key = key_of(&d.path);
            let held = st.locks.get(&key).map(|l| {
                let you = session.is_some_and(|s| s.id == l.session);
                json!({ "session": l.session, "label": l.label, "you": you, "idleSeconds": seconds(now_ms() - l.last_active) })
            });
            out.push(json!({ "path": text_of(&d.path), "name": name_of(&d.path), "open": true, "dirty": d.dirty, "window": self.window, "lock": held }));
            seen.push(key);
        }
        for p in closed.iter().take(500) {
            let key = key_of(p);
            if !seen.contains(&key) {
                out.push(json!({ "path": text_of(p), "name": name_of(p), "open": false, "dirty": false, "window": self.window, "lock": null }));
                seen.push(key);
            }
        }
        Value::Array(out)
    }

    fn claim(&self, file: &Path, force: bool, session: Option<&Session>) -> Result<Value, String> {
        let session = session.ok_or("missing session")?;
        let mut found = self.find(file);
        if found.is_none() {
            // Open it without taking the focus and wait for its editor to load.
            if !file.extension().is_some_and(|e| e.eq_ignore_ascii_case("spen") || e.eq_ignore_ascii_case("pen")) {
                return Err(format!("{} is not a design (.spen or .pen)", name_of(file)));
            }
            if !file.is_file() {
                return Err(format!("could not open {}: there is no such file", file.display()));
            }
            self.host.open_in_background(file)?;
            let until = Instant::now() + self.timing.open;
            loop {
                found = self.find(file);
                if found.as_ref().is_some_and(|d| d.loaded) || Instant::now() >= until {
                    break;
                }
                self.nap()?;
            }
        }
        let design = found.ok_or_else(|| format!("could not open {}", file.display()))?.path;
        let key = key_of(&design);
        let name = name_of(&design);
        let mut out = json!({ "path": text_of(&design), "name": name });
        {
            let mut guard = lock(&self.state);
            let st = &mut *guard;
            if st.closed {
                return Err(CLOSING.into());
            }
            let now = now_ms();
            let mut since = now;
            if let Some(cur) = st.locks.get(&key) {
                if cur.session == session.id {
                    since = cur.since;
                } else if now - cur.heartbeat < ms(self.timing.lock_ttl) {
                    let idle = now - cur.last_active;
                    if !force && idle < ms(self.timing.takeover_idle) {
                        return Err(format!(
                            "{name} is locked by another AI session \"{}\" (active {}s ago). Ask the user before interrupting it; call select_file again with force: true to take over.",
                            cur.label,
                            seconds(idle)
                        ));
                    }
                    let how = if force { "forced".to_string() } else { format!("idle for {}s", seconds(idle)) };
                    out["warning"] = format!("Took over the lock from session \"{}\" ({how}). That session can no longer edit this file.", cur.label).into();
                    let why = format!("session \"{}\" took over the lock", session.label);
                    st.lost.insert((cur.session.clone(), key.clone()), Lost { why, at: now });
                }
            }
            st.lost.remove(&(session.id.clone(), key.clone()));
            let l = Lock { path: design.clone(), session: session.id.clone(), label: session.label.clone(), since, last_active: now, heartbeat: now };
            st.locks.insert(key, l);
        }
        self.job(Job::Locks(design));
        Ok(out)
    }

    fn assert_lock(&self, design: &Path, session: Option<&Session>) -> Result<(), String> {
        let key = key_of(design);
        let name = name_of(design);
        let mut st = lock(&self.state);
        let held = st.locks.get_mut(&key);
        if let (Some(l), Some(s)) = (&held, session) {
            if l.session == s.id {
                if let Some(l) = held {
                    l.last_active = now_ms();
                    l.heartbeat = l.last_active;
                }
                return Ok(());
            }
        }
        let holder = held.map(|l| l.label.clone());
        if let Some(lost) = session.and_then(|s| st.lost.get(&(s.id.clone(), key))) {
            return Err(format!("You no longer hold the lock on {name}: {}. Call select_file (with force: true if needed) to continue editing.", lost.why));
        }
        Err(match holder {
            Some(label) => format!("{name} is locked by session \"{label}\". Call select_file with force: true to take over."),
            None => format!("You do not hold the edit lock on {name}. Call select_file first."),
        })
    }

    /// Reading counts as being active too, for the chat that holds the lock.
    fn touch(&self, design: &Path, session: Option<&Session>) {
        if let (Some(s), Some(l)) = (session, lock(&self.state).locks.get_mut(&key_of(design))) {
            if l.session == s.id {
                l.last_active = now_ms();
            }
        }
    }

    /// A short pause while waiting for the program; an error once the bridge stops.
    fn nap(&self) -> Result<(), String> {
        thread::sleep(Duration::from_millis(100).min(self.timing.load));
        if self.is_closed() { Err(CLOSING.into()) } else { Ok(()) }
    }

    fn call(&self, file: &Path, method: &str, params: Value, write: bool, session: Option<&Session>, timeout: Duration) -> Answer {
        let mut d = self.require(file)?;
        if write {
            self.assert_lock(&d.path, session)?;
        } else {
            self.touch(&d.path, session);
        }
        let until = Instant::now() + self.timing.load;
        while !d.loaded && Instant::now() < until {
            self.nap()?;
            d = self.find(&d.path).ok_or("editor is not open")?;
        }
        // The design goes into the version history before an AI's first change, and again when someone else changed it
        // since the AI's last one. The editor asks for it (host.ts), after sending edits it still had to itself.
        let keep = write && self.host.ai_due(&d.path);
        let (design, answer) = match self.ask(&d.path, method, params, write, keep) {
            Ok(q) => q.wait(method, timeout, timeout),
            Err(e) => (d.path, Err(e)),
        };
        if write {
            self.host.ai_done(&design);
        }
        answer
    }

    fn ask(&self, design: &Path, method: &str, params: Value, write: bool, keep: bool) -> Result<Question<'_>, String> {
        let id = self.seq.fetch_add(1, Ordering::Relaxed) + 1;
        let (answer, rx) = mpsc::channel();
        {
            let mut st = lock(&self.state);
            if st.closed {
                return Err(CLOSING.into());
            }
            st.pending.insert(id, Pending { path: design.to_path_buf(), answer });
        }
        let q = Question { inner: self, id, rx, design: design.to_path_buf() };
        self.host.post(design, json!({ "type": "mcp", "id": id, "method": method, "params": params, "write": write, "keep": keep }));
        Ok(q)
    }

    /// Asks every loaded design at once; the ones that do not answer in time are left out.
    fn ask_all(&self, method: &str, session: Option<&Session>, field: &str, pick: impl Fn(&Value) -> Vec<Value>) -> Value {
        let until = Instant::now() + self.timing.pending;
        let asked: Vec<(PathBuf, Question<'_>)> = self
            .host
            .open_designs()
            .into_iter()
            .filter(|d| d.loaded)
            .filter_map(|d| {
                self.touch(&d.path, session);
                self.ask(&d.path, method, json!({}), false, false).ok().map(|q| (d.path, q))
            })
            .collect();
        let mut out = Vec::new();
        for (design, q) in asked {
            let (_, answer) = q.wait(method, until.saturating_duration_since(Instant::now()), self.timing.pending);
            let found = pick(&answer.ok().flatten().unwrap_or_default());
            if !found.is_empty() {
                out.push(json!({ "path": text_of(&design), "name": name_of(&design), field: found }));
            }
        }
        Value::Array(out)
    }

    /// The editor decodes the video, but a page cannot open files: it gets a ticket and asks for the file in pieces
    /// (media_chunk). The ticket is for this one file and ends with the call.
    fn read_video(&self, design: &Path, file: &str, params: Value, session: Option<&Session>) -> Answer {
        let file = resolve(&std::env::current_dir().unwrap_or_default(), file);
        let ext = file.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
        if !VIDEO_TYPES.contains(&ext.as_str()) {
            return Err("not a video file (mp4, m4v, mov, webm, mkv, ogv, avi)".into());
        }
        let size = match std::fs::metadata(&file) {
            Ok(m) if m.is_file() => m.len(),
            _ => return Err(format!("file not found: {}", file.display())),
        };
        if size > MAX_VIDEO_BYTES {
            return Err("the video is larger than 1 GB: cut out the part you need first".into());
        }
        struct Ticket<'a>(&'a Inner, String);
        impl Drop for Ticket<'_> {
            fn drop(&mut self) {
                lock(&self.0.state).media.remove(&self.1);
            }
        }
        let ticket = Ticket(self, random_hex(16)?);
        let mut params = params;
        params["token"] = ticket.1.clone().into();
        params["size"] = size.into();
        params["name"] = name_of(&file).into();
        lock(&self.state).media.insert(ticket.1.clone(), (file, size));
        self.call(design, "readVideo", params, false, session, self.timing.video)
    }

    fn picture(&self, design: &Path, params: Value, session: Option<&Session>) -> Result<(String, Vec<u8>), String> {
        let out = self.call(design, "exportNode", params, false, session, self.timing.call)?.unwrap_or_default();
        let url = out["dataUrl"].as_str().ok_or("the editor did not return a picture")?;
        Ok((out["name"].as_str().unwrap_or("").to_string(), files::decode_data_url(url)?))
    }

    fn export_one(&self, design: &Path, target: Option<String>, what: Value, session: Option<&Session>) -> Result<Value, String> {
        let dir = design.parent().unwrap_or(Path::new("")).to_path_buf();
        let (name, data) = self.picture(design, what, session)?;
        let target = match target {
            Some(t) => resolve(&dir, &t),
            None => dir.join("exports").join(Path::new(&name).file_name().ok_or("the editor did not name the picture")?),
        };
        let no = |e: std::io::Error| format!("{} could not be written ({e})", target.display());
        if let Some(folder) = target.parent() {
            std::fs::create_dir_all(folder).map_err(no)?;
        }
        std::fs::write(&target, data).map_err(no)?;
        Ok(json!({ "path": text_of(&target) }))
    }

    /// export_node with several layers or sizes: one picture per message, written into a folder inside the design's.
    fn export_many(&self, design: &Path, target: Option<String>, what: Value, session: Option<&Session>) -> Result<Value, String> {
        let dir = design.parent().unwrap_or(Path::new("")).to_path_buf();
        let folder = target.unwrap_or_else(|| "exports".into()).replace('\\', "/");
        let folder = folder.strip_prefix("./").unwrap_or(&folder).trim_end_matches('/').to_string();
        let parts = assets::safe_parts(&folder).ok_or("path must be a folder inside the design's own folder, such as \"exports/icons\"")?;
        let format = what.get("format").cloned();
        let plan = self.call(design, "exportPlan", what, false, session, self.timing.call)?.unwrap_or_default();
        let planned = plan["files"].as_array().ok_or("the editor did not say what to export")?;
        if planned.len() > 200 {
            return Err(format!("that is {} files: ask for at most 200 at a time", planned.len()));
        }
        let until = Instant::now() + self.timing.export;
        let (mut written, mut failed) = (Vec::new(), Vec::new());
        for f in planned {
            let rel = f["path"].as_str().unwrap_or("");
            if Instant::now() > until {
                failed.push(format!("{rel}: out of time, ask for it again"));
                continue;
            }
            let mut ask = json!({ "id": f["id"], "size": f["size"] });
            if let Some(format) = &format {
                ask["format"] = format.clone();
            }
            let done = self.picture(design, ask, session).and_then(|(_, data)| match assets::write_export(&dir, &format!("{folder}/{rel}"), &data, true) {
                assets::Wrote::Ok(_) => Ok(()),
                assets::Wrote::Exists => Err("already there".into()),
                assets::Wrote::Error { error, .. } => Err(error),
            });
            match done {
                Ok(()) => written.push(rel.to_string()),
                Err(e) => failed.push(format!("{rel}: {e}")),
            }
        }
        let full = parts.iter().fold(dir, |at, p| at.join(p));
        Ok(json!({ "folder": text_of(&full), "written": written, "failed": failed }))
    }
}

/// Something a page was asked. Forgotten when dropped.
struct Question<'a> {
    inner: &'a Inner,
    id: u64,
    rx: mpsc::Receiver<(PathBuf, Answer)>,
    design: PathBuf,
}
impl Question<'_> {
    /// The answer, and where the design is now. `limit` is the time named when there is none.
    fn wait(self, method: &str, timeout: Duration, limit: Duration) -> (PathBuf, Answer) {
        if let Ok(a) = self.rx.recv_timeout(timeout) {
            return a;
        }
        let asked = lock(&self.inner.state).pending.remove(&self.id);
        // It may have come at the very last moment.
        self.rx.try_recv().unwrap_or_else(|_| {
            let why = format!("the editor did not respond to {method} within {}s", seconds(ms(limit)));
            (asked.map_or_else(|| self.design.clone(), |p| p.path), Err(why))
        })
    }
}
impl Drop for Question<'_> {
    fn drop(&mut self) {
        lock(&self.inner.state).pending.remove(&self.id);
    }
}

// ---------- HTTP ----------

/// Web pages must not reach the bridge, whatever they know: a browser names the page (Origin), and a name that was made
/// to point at this computer shows up as the Host.
fn from_this_computer(req: &Request) -> bool {
    let mut host = None;
    for h in req.headers() {
        if h.field.equiv("Origin") {
            return false;
        }
        if h.field.equiv("Host") {
            if host.is_some() {
                return false;
            }
            host = Some(h.value.as_str().trim());
        }
    }
    let Some(host) = host else { return false };
    let name = match host.split_once(':') {
        Some((name, port)) if port.bytes().all(|b| b.is_ascii_digit()) => name,
        Some(_) => return false,
        None => host,
    };
    name == "127.0.0.1" || name.eq_ignore_ascii_case("localhost")
}

/// Takes the same time wherever the first difference is.
fn same_secret(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0, |d, (x, y)| std::hint::black_box(d | (x ^ y))) == 0
}

fn refuse(req: Request, status: u16, why: &str) {
    let mut res = Response::from_string(json!({ "error": why }).to_string()).with_status_code(status);
    if let Ok(h) = Header::from_bytes("content-type", "application/json") {
        res.add_header(h);
    }
    let _ = req.respond(res);
}

/// Written by hand because tiny_http does not let an answer end its connection: a connection kept open would leave a chat
/// waiting for an answer that never comes once the app has stopped listening.
fn reply(req: Request, body: &[u8]) {
    let mut w = req.into_writer();
    let head = format!("HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n", body.len());
    let _ = w.write_all(head.as_bytes()).and_then(|_| w.write_all(body)).and_then(|_| w.flush());
}

/// JavaScript may send half of a surrogate pair (a label cut in the middle of an emoji), which serde_json refuses.
fn parse(body: &[u8]) -> Option<Value> {
    serde_json::from_slice(body).ok().or_else(|| serde_json::from_slice(&without_half_pairs(body)).ok())
}

fn without_half_pairs(s: &[u8]) -> Vec<u8> {
    let unit = |at: usize| -> Option<u32> {
        let hex = s.get(at..at + 6)?.strip_prefix(b"\\u")?;
        u32::from_str_radix(std::str::from_utf8(hex).ok()?, 16).ok()
    };
    let mut out = Vec::with_capacity(s.len());
    let mut i = 0;
    while i < s.len() {
        let len = match (s[i], unit(i)) {
            (b'\\', Some(0xD800..=0xDBFF)) if matches!(unit(i + 6), Some(0xDC00..=0xDFFF)) => 12,
            (b'\\', Some(0xD800..=0xDFFF)) => {
                out.extend_from_slice(b"\\ufffd");
                i += 6;
                continue;
            }
            (b'\\', _) => 2,
            _ => 1,
        };
        let end = (i + len).min(s.len());
        out.extend_from_slice(&s[i..end]);
        i = end;
    }
    out
}

// ---------- small things ----------

/// The state stays usable when a thread panicked while it held the lock.
fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

fn random_hex(bytes: usize) -> Result<String, String> {
    let mut b = vec![0u8; bytes];
    getrandom::fill(&mut b).map_err(|e| format!("no random numbers from the system ({e})"))?;
    Ok(b.iter().map(|b| format!("{b:02x}")).collect())
}

fn ms(d: Duration) -> i64 {
    d.as_millis() as i64
}
fn seconds(ms: i64) -> i64 {
    (ms.max(0) + 500) / 1000
}

/// One name per design, however its path was written (case does not matter on Windows and macOS).
fn key_of(p: &Path) -> String {
    let full = text_of(&resolve(Path::new(""), &p.to_string_lossy()));
    let full = full.strip_prefix(r"\\?\").map(str::to_string).unwrap_or(full);
    if cfg!(any(windows, target_os = "macos")) { full.to_lowercase() } else { full }
}
fn text_of(p: &Path) -> String {
    p.to_string_lossy().into_owned()
}
fn name_of(p: &Path) -> String {
    p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| text_of(p))
}

/// Like Node's path.resolve(dir, p): "." and ".." are worked out without asking the disk.
fn resolve(dir: &Path, p: &str) -> PathBuf {
    let mut out = PathBuf::new();
    for c in dir.join(p).components() {
        match c {
            Component::CurDir => {}
            Component::ParentDir => drop(out.pop()),
            c => out.push(c),
        }
    }
    out
}

fn truthy(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64() != Some(0.0),
        Value::String(s) => !s.is_empty(),
        _ => true,
    }
}
fn string_of(v: &Value) -> String {
    match v {
        Value::Null => String::new(),
        Value::String(s) => s.clone(),
        v => v.to_string(),
    }
}
fn object(v: Option<Value>) -> Value {
    v.filter(Value::is_object).unwrap_or_else(|| json!({}))
}

fn read_piece(file: &Path, offset: u64, len: u64) -> std::io::Result<Vec<u8>> {
    let mut f = std::fs::File::open(file)?;
    f.seek(SeekFrom::Start(offset))?;
    let mut data = Vec::with_capacity(len as usize);
    f.take(len).read_to_end(&mut data)?;
    // As long as was promised, even when the file became shorter meanwhile.
    data.resize(len as usize, 0);
    Ok(data)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn half_pairs_are_replaced_and_whole_ones_kept() {
        let v = parse(br#"{"a":"x\ud83d","b":"\ud83d\ude00","c":"\\ud83d","d":"\ude00\u00e9"}"#).unwrap();
        assert_eq!(v, json!({ "a": "x\u{fffd}", "b": "\u{1f600}", "c": "\\ud83d", "d": "\u{fffd}\u{e9}" }));
        assert!(parse(br#"{"a":"\ud83"#).is_none());
        assert!(parse(b"\\").is_none());
    }

    #[test]
    fn paths_are_worked_out_like_node_does() {
        let dir = std::env::temp_dir();
        assert_eq!(resolve(&dir, "a/./b/../c.png"), resolve(&dir, "").join("a").join("c.png"));
        assert_eq!(resolve(&dir, &text_of(&dir.join("x"))), resolve(&dir, "x"));
        assert_eq!(key_of(&dir.join("A").join("..").join("b.pen")), key_of(&dir.join("b.pen")));
    }

    #[test]
    fn secrets_are_compared_whole() {
        assert!(same_secret("abc", "abc"));
        assert!(!same_secret("abd", "abc") && !same_secret("", "abc") && !same_secret("abcd", "abc"));
    }
}
