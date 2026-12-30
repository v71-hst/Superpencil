//! The open windows and designs.
use crate::{bridge_host::Host, watch};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex, MutexGuard, OnceLock};
use std::time::Duration;
use superpencil_core::{bridge::Bridge, connect, files, files::AppStore, history, history::DesignHistory, now_ms, pen_home, projects, update};
use tauri::{ipc::Channel, path::BaseDirectory, AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind, MessageDialogResult};

/// A lock another thread died with is still good enough to go on: what is behind it is replaced whole.
pub fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

pub struct Texts {
    /// The design as the editor has it.
    pub now: Arc<str>,
    /// As it was saved or read last.
    pub saved: Arc<str>,
    /// The user was told that another program changed the file.
    pub told: bool,
}

pub struct Design {
    path: Mutex<PathBuf>,
    /// The folder its page may show files from (assets::asset_root).
    root: Mutex<PathBuf>,
    pub texts: Mutex<Texts>,
    pub loaded: AtomicBool,
    pub history: DesignHistory,
    pub last_export: Mutex<Option<PathBuf>>,
    watcher: Mutex<Option<watch::Watcher>>,
    /// One save at a time, its questions included.
    saving: Mutex<()>,
}

impl Design {
    pub fn path(&self) -> PathBuf {
        lock(&self.path).clone()
    }
    pub fn root(&self) -> PathBuf {
        lock(&self.root).clone()
    }
    pub fn dir(&self) -> PathBuf {
        self.path().parent().map(Path::to_path_buf).unwrap_or_default()
    }
    pub fn name(&self) -> String {
        name_of(&self.path())
    }
    pub fn dirty(&self) -> bool {
        let t = lock(&self.texts);
        !Arc::ptr_eq(&t.now, &t.saved) && t.now != t.saved
    }
    /// The design's text is `text` now. False when it was already.
    pub fn set_text(&self, text: Arc<str>) -> bool {
        {
            let mut t = lock(&self.texts);
            if t.now == text {
                return false;
            }
            t.now = text.clone();
        }
        self.history.changed(text);
        true
    }
}

pub fn name_of(p: &Path) -> String {
    p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()
}

pub struct Win {
    pub label: String,
    channel: Mutex<Option<Channel<Value>>>,
    design: Mutex<Option<Arc<Design>>>,
    inbox: Mutex<mpsc::Sender<Value>>,
    pub ready: AtomicBool,
    closing: AtomicBool,
    flushes: Mutex<HashMap<u64, mpsc::Sender<()>>>,
}

impl Win {
    pub fn connect(&self, channel: Channel<Value>) {
        *lock(&self.channel) = Some(channel);
    }
    pub fn enqueue(&self, m: Value) {
        let _ = lock(&self.inbox).send(m);
    }
    pub fn post(&self, m: Value) {
        let channel = lock(&self.channel).clone();
        if let Some(c) = channel {
            let _ = c.send(m);
        }
    }
    pub fn design(&self) -> Option<Arc<Design>> {
        lock(&self.design).clone()
    }
    pub fn flushed(&self, id: u64) {
        if let Some(done) = lock(&self.flushes).remove(&id) {
            let _ = done.send(());
        }
    }
}

pub struct App {
    pub handle: AppHandle,
    wins: Mutex<HashMap<String, Arc<Win>>>,
    /// Opening a design looks for it among the open ones first: one at a time, or two clicks open it twice.
    opening: Mutex<()>,
    pub store: Mutex<AppStore>,
    store_file: PathBuf,
    bridge: OnceLock<Arc<Bridge>>,
    /// Copy / paste style, shared by every open design.
    pub style: Mutex<Value>,
    node: Mutex<Option<Option<String>>>,
    count: AtomicU32,
    seq: AtomicU64,
    shown: AtomicBool,
    /// Held while the app gets a newer version of itself.
    updating: Mutex<()>,
}

impl App {
    pub fn new(handle: AppHandle) -> Arc<Self> {
        let store_file = handle.path().app_config_dir().unwrap_or_else(|_| pen_home()).join("app.json");
        let app = Arc::new(Self {
            store: Mutex::new(AppStore::load(&store_file)),
            store_file,
            handle,
            wins: Mutex::default(),
            opening: Mutex::new(()),
            bridge: OnceLock::new(),
            style: Mutex::new(Value::Null),
            node: Mutex::new(None),
            count: AtomicU32::new(0),
            seq: AtomicU64::new(1),
            shown: AtomicBool::new(false),
            updating: Mutex::new(()),
        });
        let later = app.clone();
        std::thread::spawn(move || {
            if let Err(e) = later.install_server() {
                write_log("app", "warn", &format!("the MCP server could not be installed: {e}"));
            }
            std::thread::sleep(Duration::from_secs(60));
            history::sweep(&history::history_root(), now_ms());
            // The installer that brought this version.
            if let Ok(_none) = later.updating.try_lock() {
                let _ = std::fs::remove_dir_all(later.updates_folder());
            }
        });
        app
    }

    pub fn start_bridge(self: &Arc<Self>) {
        match Bridge::start(Arc::new(Host(self.clone())), &pen_home().join("bridges"), "Superpencil app") {
            Ok(b) => drop(self.bridge.set(b)),
            Err(e) => write_log("app", "error", &format!("AI chats cannot connect: {e}")),
        }
    }
    pub fn bridge(&self) -> Option<&Arc<Bridge>> {
        self.bridge.get()
    }
    pub fn stop(&self) {
        if let Some(b) = self.bridge() {
            b.stop();
        }
    }
    pub fn may_exit(&self) -> bool {
        self.shown.load(Ordering::SeqCst)
    }
    pub fn focused(&self) {
        #[cfg(feature = "live-page")]
        crate::live_page::look(self);
        if let Some(b) = self.bridge() {
            b.focused();
        }
    }

    // ---------- windows ----------

    pub fn win(&self, label: &str) -> Option<Arc<Win>> {
        lock(&self.wins).get(label).cloned()
    }
    pub fn wins(&self) -> Vec<Arc<Win>> {
        lock(&self.wins).values().cloned().collect()
    }
    pub fn window(&self, w: &Win) -> Option<WebviewWindow> {
        self.handle.get_webview_window(&w.label)
    }
    /// The window that shows this design.
    pub fn showing(&self, path: &Path) -> Option<(Arc<Win>, Arc<Design>)> {
        self.wins().into_iter().find_map(|w| w.design().filter(|d| files::same_path(&d.path(), path)).map(|d| (w, d)))
    }

    fn new_window(self: &Arc<Self>, design: Option<Arc<Design>>, focus: bool) -> Result<Arc<Win>, String> {
        let n = self.count.fetch_add(1, Ordering::SeqCst) + 1;
        let (send, inbox) = mpsc::channel();
        let win = Arc::new(Win {
            label: format!("design-{n}"),
            channel: Mutex::new(None),
            design: Mutex::new(design.clone()),
            inbox: Mutex::new(send),
            ready: AtomicBool::new(false),
            closing: AtomicBool::new(false),
            flushes: Mutex::default(),
        });
        lock(&self.wins).insert(win.label.clone(), win.clone());
        // Ends by itself once the window, and with it the sender, is gone.
        let (app, weak) = (self.clone(), Arc::downgrade(&win));
        std::thread::spawn(move || {
            for m in inbox {
                let Some(w) = weak.upgrade() else { break };
                crate::messages::handle(&app, &w, m);
            }
        });
        let size = lock(&self.store).other.get("window").cloned().unwrap_or(Value::Null);
        let side = |k: &str, least: f64, usual: f64| size[k].as_f64().filter(|v| (least..10_000.0).contains(v)).unwrap_or(usual);
        let light = lock(&self.store).settings.get("theme").is_some_and(|t| t == "light");
        let title = design.as_ref().map_or("Superpencil".into(), |d| format!("{} - Superpencil", d.name()));
        let window = WebviewWindowBuilder::new(&self.handle, &win.label, WebviewUrl::App("app.html".into()))
            .title(title)
            .inner_size(side("w", 640.0, 1440.0), side("h", 480.0, 900.0))
            .min_inner_size(640.0, 480.0)
            .prevent_overflow()
            .maximized(size["maximized"].as_bool().unwrap_or(false) && focus)
            .focused(focus)
            // What is there before the page has drawn anything: never a white flash.
            .background_color(if light { tauri::window::Color(242, 242, 247, 255) } else { tauri::window::Color(12, 12, 15, 255) })
            // Files dropped on the page go to the page.
            .disable_drag_drop_handler()
            .enable_clipboard_access()
            // Links in a design or its previews never take the place of the editor.
            .on_navigation(|url| matches!(url.host_str(), Some("tauri.localhost")) || matches!(url.scheme(), "tauri" | "about" | "blob" | "data"))
            // A link that wants a window of its own gets it in the browser.
            .on_new_window(|url, _| {
                if url.scheme() == "https" {
                    let _ = tauri_plugin_opener::open_url(url.as_str(), None::<&str>);
                }
                tauri::webview::NewWindowResponse::Deny
            });
        // On Windows the page draws the window's buttons and moves it (src/app/frame.ts).
        #[cfg(windows)]
        let window = window.decorations(false).shadow(true);
        let built = window.build();
        self.shown.store(true, Ordering::SeqCst);
        match built {
            Ok(_) => Ok(win),
            Err(e) => {
                lock(&self.wins).remove(&win.label);
                write_log("app", "error", &format!("no window: {e}"));
                Err(format!("The window could not be opened ({e})."))
            }
        }
    }

    pub fn open_all(self: &Arc<Self>, paths: Vec<PathBuf>) {
        for p in &paths {
            if let Err(e) = self.open(p, None, true) {
                write_log(&name_of(p), "error", &e);
                self.message(None, &e);
            }
        }
        let wins = self.wins();
        if wins.is_empty() {
            if let Err(e) = self.new_window(None, true) {
                // Nothing to show: say so instead of staying behind unseen.
                self.message(None, &e);
                self.handle.exit(1);
            }
        } else if paths.is_empty() {
            // Started again without a design: show what is there.
            if let Some(w) = wins.iter().find(|w| w.design().is_none()).or(wins.first()) {
                self.bring_up(w);
            }
        }
    }

    pub fn bring_up(&self, w: &Win) {
        if let Some(window) = self.window(w) {
            let _ = window.unminimize();
            let _ = window.set_focus();
        }
    }

    /// Shows a design: in the window that has it, in `from` when that shows the start page, or in a new one.
    pub fn open(self: &Arc<Self>, path: &Path, from: Option<&Arc<Win>>, focus: bool) -> Result<(), String> {
        let _one = lock(&self.opening);
        if let Some((w, _)) = self.showing(path) {
            if focus {
                self.bring_up(&w);
            }
            return Ok(());
        }
        if !files::is_design(path) {
            return Err(format!("{} is not a .spen or .pen design.", name_of(path)));
        }
        let text: Arc<str> = files::read_design(path)?.into();
        let design = Arc::new(Design {
            path: Mutex::new(path.to_path_buf()),
            root: Mutex::new(superpencil_core::assets::asset_root(path)),
            texts: Mutex::new(Texts { now: text.clone(), saved: text.clone(), told: false }),
            loaded: AtomicBool::new(false),
            history: DesignHistory::new(path, &history::history_root(), text),
            last_export: Mutex::new(None),
            watcher: Mutex::new(None),
            saving: Mutex::new(()),
        });
        let empty = |w: &Arc<Win>| w.design().is_none() && !w.closing.load(Ordering::SeqCst);
        let start = from.cloned().filter(empty).or_else(|| if focus { self.wins().into_iter().find(empty) } else { None });
        let win = match start {
            Some(w) => {
                *lock(&w.design) = Some(design.clone());
                if w.ready.load(Ordering::SeqCst) {
                    self.send_load(&w, &design);
                }
                if focus {
                    self.bring_up(&w);
                }
                w
            }
            None => self.new_window(Some(design.clone()), focus)?,
        };
        *lock(&design.watcher) = watch::start(self, &win, &design);
        self.remember(path);
        self.title(&win);
        Ok(())
    }

    pub fn send_load(&self, w: &Win, d: &Design) {
        let (text, path) = (lock(&d.texts).now.clone(), d.path());
        w.post(json!({ "type": "load", "text": &*text, "fileName": name_of(&path), "path": path.to_string_lossy(), "baseUri": crate::scheme::base_uri(&d.dir()), "memoryGb": memory_gb(), "dirty": d.dirty() }));
        d.loaded.store(true, Ordering::SeqCst);
        if let Some(b) = self.bridge() {
            b.loaded(&path);
        }
    }

    pub fn title(&self, w: &Win) {
        let (Some(window), Some(d)) = (self.window(w), w.design()) else { return };
        let _ = window.set_title(&format!("{}{} - Superpencil", if d.dirty() { "● " } else { "" }, d.name()));
    }

    // ---------- saving ----------

    /// Writes the design. `asks`: a person is there to answer when another program changed the file meanwhile.
    pub fn save(&self, w: &Win, d: &Design, asks: bool) -> Result<bool, String> {
        let _one = lock(&d.saving);
        let path = d.path();
        let (now, saved) = {
            let t = lock(&d.texts);
            (t.now.clone(), t.saved.clone())
        };
        if let Ok(disk) = files::read_design(&path) {
            if *disk != *saved && *disk != *now {
                if !asks {
                    return Err(format!("{} was changed on disk by another program, so it was not saved. Ask the user to save it: they are asked which one to keep.", name_of(&path)));
                }
                let (keep, theirs) = ("Save mine", "Use the one on disk");
                let answer = self.ask(w, &format!("{} was changed by another program since you opened it.\n\nWhich one do you want to keep? The other one stays in the version history.", name_of(&path)), (keep, theirs, "Cancel"));
                if answer == theirs {
                    self.take_from_disk(w, d, disk.into());
                    return Ok(false);
                }
                if answer != keep {
                    return Ok(false);
                }
                // What the other program wrote is kept as a version, then the design as it is here again.
                d.history.changed(disk.into());
                let _ = d.history.handle(&json!({ "op": "beforeRestore" }));
                d.history.changed(now.clone());
            }
        }
        files::save_whole(&path, now.as_bytes())?;
        {
            let mut t = lock(&d.texts);
            t.saved = now;
            t.told = false;
        }
        d.history.saved();
        // Edited while it was being written: the editor would take those edits for saved.
        if !d.dirty() {
            w.post(json!({ "type": "saved" }));
        }
        self.title(w);
        Ok(true)
    }

    /// The file on disk is the design now; what was here goes into the version history.
    pub fn take_from_disk(&self, w: &Win, d: &Design, text: Arc<str>) {
        if d.dirty() {
            let _ = d.history.handle(&json!({ "op": "beforeRestore" }));
        }
        lock(&d.texts).saved = text.clone();
        lock(&d.texts).told = false;
        if d.set_text(text.clone()) {
            w.post(json!({ "type": "update", "text": &*text, "dirty": d.dirty() }));
        }
        self.title(w);
    }

    /// Save As: the design is another file from now on.
    pub fn moved(self: &Arc<Self>, w: &Arc<Win>, d: &Arc<Design>, to: &Path, text: Arc<str>) {
        let from = d.path();
        *lock(&d.path) = to.to_path_buf();
        *lock(&d.root) = superpencil_core::assets::asset_root(to);
        *lock(&d.texts) = Texts { now: text.clone(), saved: text.clone(), told: false };
        d.history.now_at(to, text);
        if let Some(b) = self.bridge() {
            b.moved(&from, to);
        }
        *lock(&d.watcher) = watch::start(self, w, d);
        self.remember(to);
        w.post(json!({ "type": "moved", "fileName": name_of(to), "path": to.to_string_lossy(), "baseUri": crate::scheme::base_uri(&d.dir()) }));
        w.post(json!({ "type": "saved" }));
        self.title(w);
    }

    // ---------- closing ----------

    /// Quit: every window closes as if the user closed it, so unsaved designs are asked about.
    #[cfg_attr(not(target_os = "macos"), allow(dead_code))]
    pub fn quit(&self) {
        for w in self.wins() {
            if let Some(window) = self.window(&w) {
                let _ = window.close();
            }
        }
    }

    /// The user closes a window. True: not yet, its design is looked after first.
    pub fn closing(self: &Arc<Self>, label: &str) -> bool {
        let Some(w) = self.win(label) else { return false };
        self.remember_size(&w);
        let Some(d) = w.design() else { return false };
        if !w.closing.swap(true, Ordering::SeqCst) {
            let app = self.clone();
            std::thread::spawn(move || {
                if app.ready_to_close(&w, &d) {
                    drop(lock(&d.watcher).take());
                    d.history.close();
                    if let Some(window) = app.window(&w) {
                        let _ = window.destroy();
                    }
                } else {
                    w.closing.store(false, Ordering::SeqCst);
                }
            });
        }
        true
    }

    fn ready_to_close(&self, w: &Win, d: &Design) -> bool {
        self.flush(w);
        while d.dirty() {
            let (save, drop) = ("Save", "Don't save");
            let answer = self.ask(w, &format!("Save the changes to {}?", d.name()), (save, drop, "Cancel"));
            if answer == drop {
                return true;
            }
            if answer != save {
                return false;
            }
            match self.save(w, d, true) {
                Ok(true) => {}
                Ok(false) => return false,
                Err(e) => {
                    self.message(Some(w), &e);
                    return false;
                }
            }
        }
        true
    }

    /// Has the page send edits it still holds, and waits for them (a page that hangs must not keep the window open).
    pub fn flush(&self, w: &Win) {
        if !w.ready.load(Ordering::SeqCst) {
            return;
        }
        let id = self.seq.fetch_add(1, Ordering::SeqCst);
        let (send, done) = mpsc::channel();
        lock(&w.flushes).insert(id, send);
        w.post(json!({ "type": "flush", "id": id }));
        let _ = done.recv_timeout(Duration::from_millis(2500));
        lock(&w.flushes).remove(&id);
    }

    /// Home: the design in this window is closed as if its window were, and the window shows the start page.
    pub fn go_home(&self, w: &Win) -> Result<Value, String> {
        let Some(d) = w.design() else { return Ok(json!({ "ok": true })) };
        if w.closing.swap(true, Ordering::SeqCst) {
            return Ok(json!({ "cancelled": true }));
        }
        let go = self.ready_to_close(w, &d);
        if go {
            drop(lock(&d.watcher).take());
            d.history.close();
            // The page starts over: nothing of the design stays behind in it.
            w.ready.store(false, Ordering::SeqCst);
            *lock(&w.design) = None;
            if let Some(b) = self.bridge() {
                b.closed(&d.path());
            }
            if let Some(window) = self.window(w) {
                let _ = window.set_title("Superpencil");
                let _ = window.reload();
            }
        }
        w.closing.store(false, Ordering::SeqCst);
        Ok(if go { json!({ "ok": true }) } else { json!({ "cancelled": true }) })
    }

    // ---------- a newer version ----------

    fn updates_folder(&self) -> PathBuf {
        self.handle.path().app_local_data_dir().unwrap_or_else(|_| pen_home()).join("updates")
    }
    /// The owner's copy gets its installers from here (superpencil_core::update::in_folder).
    #[cfg(feature = "live-page")]
    pub fn own_update(&self) -> Option<(String, PathBuf, String)> {
        update::in_folder(&pen_home().join("app-setup"), &self.handle.package_info().version.to_string())
    }
    fn say_updating(&self, step: Value) {
        for w in self.wins() {
            w.post(json!({ "type": "updating", "step": step }));
        }
    }

    /// "Update now": gets the installer, has unsaved designs looked after, and hands over to it. It starts the app again,
    /// which opens the designs that were open. { cancelled } when the user kept a design open.
    pub fn update(self: &Arc<Self>, version: &str) -> Result<Value, String> {
        // Another window was faster.
        let Ok(_one) = self.updating.try_lock() else { return Ok(json!({ "ok": true })) };
        let r = self.update_now(version);
        if !matches!(&r, Ok(v) if v["ok"] == true) {
            self.say_updating(Value::Null);
        }
        if let Err(e) = &r {
            write_log("app", "warn", &format!("no update to {version}: {e}"));
        }
        r
    }

    fn update_now(self: &Arc<Self>, version: &str) -> Result<Value, String> {
        if !cfg!(windows) {
            return Err("On this computer the update has to be downloaded and installed by hand.".into());
        }
        self.say_updating(json!({ "done": 0 }));
        #[cfg(feature = "live-page")]
        let own = self.own_update();
        #[cfg(not(feature = "live-page"))]
        let own: Option<(String, PathBuf, String)> = None;
        let setup = match own {
            Some((_, file, sha256)) if update::is_whole(&file, &sha256) => file,
            Some(_) => return Err("The installer in ~/.pen-editor/app-setup is damaged.".into()),
            None if cfg!(feature = "live-page") => return Err("There is nothing newer in ~/.pen-editor/app-setup.".into()),
            None => {
                if !update::is_newer(version, &self.handle.package_info().version.to_string()) {
                    return Err("This version is installed already.".into());
                }
                let found = update::installer(&update::releases(update::LIST)?, version, update::FILES)?;
                update::download(&found, &self.updates_folder(), |n| self.say_updating(json!({ "done": n as f64 / found.size as f64 })))?
            }
        };
        self.say_updating(json!({ "done": 1 }));

        // From here on as if every window were closed.
        let mut held: Vec<Arc<Win>> = vec![];
        let free = |held: &[Arc<Win>]| held.iter().for_each(|w| w.closing.store(false, Ordering::SeqCst));
        for w in self.wins() {
            let Some(d) = w.design() else { continue };
            if w.closing.swap(true, Ordering::SeqCst) {
                free(&held);
                return Ok(json!({ "cancelled": true }));
            }
            held.push(w.clone());
            self.flush(&w);
            if d.dirty() {
                self.bring_up(&w);
            }
            if !self.ready_to_close(&w, &d) {
                free(&held);
                return Ok(json!({ "cancelled": true }));
            }
        }
        let designs: Vec<Arc<Design>> = held.iter().filter_map(|w| w.design()).collect();
        for d in &designs {
            d.history.close();
        }
        for w in &held {
            self.remember_size(w);
        }
        self.reopen_later(designs.iter().map(|d| d.path().to_string_lossy().into_owned()).collect());
        // Its own window shows how far it is; it asks nothing, and starts the app again.
        if let Err(e) = std::process::Command::new(&setup).args(["/P", "/R", "/UPDATE"]).current_dir(std::env::temp_dir()).spawn() {
            self.reopen_later(vec![]);
            free(&held);
            return Err(format!("The installer could not be started ({e})."));
        }
        write_log("app", "info", &format!("updating with {}", setup.display()));
        self.handle.exit(0);
        Ok(json!({ "ok": true }))
    }

    fn reopen_later(&self, designs: Vec<String>) {
        let mut store = lock(&self.store);
        store.other.insert("reopen".into(), json!(designs));
        self.write_store(&store);
    }
    /// The designs that were open when an update began, once.
    pub fn take_reopen(&self) -> Vec<PathBuf> {
        let mut store = lock(&self.store);
        let Some(list) = store.other.remove("reopen") else { return vec![] };
        self.write_store(&store);
        list.as_array().into_iter().flatten().filter_map(Value::as_str).map(PathBuf::from).filter(|p| files::is_design(p) && p.is_file()).collect()
    }

    /// The window is gone.
    pub fn gone(&self, label: &str) {
        let Some(w) = lock(&self.wins).remove(label) else { return };
        let design = lock(&w.design).take();
        if let (Some(d), Some(b)) = (design, self.bridge()) {
            b.closed(&d.path());
        }
    }

    fn remember_size(&self, w: &Win) {
        let Some(window) = self.window(w) else { return };
        let maximized = window.is_maximized().unwrap_or(false);
        let mut store = lock(&self.store);
        let mut size = store.other.get("window").cloned().filter(Value::is_object).unwrap_or(json!({}));
        size["maximized"] = maximized.into();
        if !maximized && !window.is_minimized().unwrap_or(false) {
            if let (Ok(s), Ok(k)) = (window.inner_size(), window.scale_factor()) {
                let s = s.to_logical::<f64>(k);
                size["w"] = s.width.round().into();
                size["h"] = s.height.round().into();
            }
        }
        store.other.insert("window".into(), size);
        self.write_store(&store);
    }

    // ---------- remembered ----------

    pub fn write_store(&self, store: &AppStore) {
        if let Err(e) = store.save(&self.store_file) {
            write_log("app", "warn", &format!("settings could not be saved: {e}"));
        }
    }
    fn remember(&self, path: &Path) {
        let mut store = lock(&self.store);
        store.opened(path, now_ms());
        if let Some(project) = projects::of(path).or_else(|| store.project_of(path)) {
            store.project_opened(&project, now_ms());
        }
        self.write_store(&store);
    }

    /// Where a new project goes unless the user says otherwise: beside the last one.
    pub fn projects_folder(&self) -> PathBuf {
        let last = lock(&self.store).projects.first().and_then(|r| Path::new(&r.path).parent().map(Path::to_path_buf));
        last.filter(|d| d.is_dir()).unwrap_or_else(|| self.handle.path().document_dir().unwrap_or_default().join("Superpencil"))
    }
    /// The start page, in a window of its own unless there is one already.
    pub fn show_start(self: &Arc<Self>) -> Result<(), String> {
        match self.wins().into_iter().find(|w| w.design().is_none() && !w.closing.load(Ordering::SeqCst)) {
            Some(w) => self.bring_up(&w),
            None => drop(self.new_window(None, true)?),
        }
        Ok(())
    }

    // ---------- AI chats ----------

    pub fn install_server(&self) -> Result<PathBuf, String> {
        let bundled = self.handle.path().resolve("mcp.cjs", BaseDirectory::Resource).map_err(|e| e.to_string())?;
        connect::install_server(&bundled, &pen_home())
    }
    /// Looking for Node starts a program, so what was found is remembered until `again`.
    pub fn node(&self, again: bool) -> Option<String> {
        let mut known = lock(&self.node);
        if again || known.is_none() {
            *known = Some(connect::find_node());
        }
        known.clone().flatten()
    }

    pub fn state(&self) -> Value {
        let node = self.node(false);
        let chats = connect::state(&connect::Places::of_this_computer(), node.as_deref());
        // Looking whether recent files are still there can wait for a network drive: not while others need the store.
        let store = lock(&self.store).clone();
        #[cfg(feature = "live-page")]
        let page = crate::live_page::page().map(|p| p.made);
        #[cfg(not(feature = "live-page"))]
        let page: Option<i64> = None;
        json!({
            "version": self.handle.package_info().version.to_string(),
            "page": page,
            "own": cfg!(feature = "live-page"),
            "updatesItself": cfg!(windows),
            "arch": std::env::consts::ARCH,
            "platform": std::env::consts::OS,
            "memoryGb": memory_gb(),
            "recents": store.recents_json(),
            "projects": projects::list(&store),
            "projectsFolder": self.projects_folder().to_string_lossy(),
            "settings": store.settings,
            "chats": chats,
        })
    }

    // ---------- questions ----------

    /// Asks with three buttons and returns the text of the one pressed (the last one when it was closed).
    pub fn ask(&self, w: &Win, text: &str, buttons: (&str, &str, &str)) -> String {
        let (a, b, c) = buttons;
        let mut q = self.handle.dialog().message(text).title("Superpencil").kind(MessageDialogKind::Warning);
        q = q.buttons(MessageDialogButtons::YesNoCancelCustom(a.into(), b.into(), c.into()));
        if let Some(window) = self.window(w) {
            q = q.parent(&window);
        }
        match q.blocking_show_with_result() {
            MessageDialogResult::Custom(s) => s,
            MessageDialogResult::Yes | MessageDialogResult::Ok => a.into(),
            MessageDialogResult::No => b.into(),
            MessageDialogResult::Cancel => c.into(),
        }
    }
    pub fn message(&self, w: Option<&Win>, text: &str) {
        let mut q = self.handle.dialog().message(text).title("Superpencil").kind(MessageDialogKind::Error);
        if let Some(window) = w.and_then(|w| self.window(w)) {
            q = q.parent(&window);
        }
        q.blocking_show();
    }
}

pub fn memory_gb() -> f64 {
    static GB: OnceLock<f64> = OnceLock::new();
    *GB.get_or_init(|| {
        let mut s = sysinfo::System::new();
        s.refresh_memory();
        s.total_memory() as f64 / (1u64 << 30) as f64
    })
}

/// ~/.pen-editor/logs/app.log, started over past 2 MB.
pub fn write_log(file: &str, level: &str, message: &str) {
    static ONE: Mutex<()> = Mutex::new(());
    let _one = lock(&ONE);
    let log = pen_home().join("logs").join("app.log");
    let _ = std::fs::create_dir_all(pen_home().join("logs"));
    if std::fs::metadata(&log).is_ok_and(|m| m.len() > 2_000_000) {
        let _ = std::fs::rename(&log, log.with_extension("log.old"));
    }
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(&log) {
        let _ = writeln!(f, "{} [{level}] {file}: {message}", now_ms());
    }
}
