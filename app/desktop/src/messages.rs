//! What the page asks for (docs/APP.md). Each window's messages come one after the other, on a thread of their own; what
//! waits for the user or the network goes to another one, so edits are never held up by it.
use crate::app::{lock, name_of, write_log, App, Design, Win};
use crate::clipboard;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::{atomic::Ordering, Arc};
use superpencil_core::{assets, assets::Wrote, connect, fetch_page, files, history, now_ms, pen_home, projects, sounds};
use tauri_plugin_dialog::{DialogExt, FilePath};
use tauri_plugin_opener as opener;

type Answer = Result<Value, String>;

fn text<'a>(m: &'a Value, key: &str) -> &'a str {
    m[key].as_str().unwrap_or_default()
}
fn texts(m: &Value, key: &str) -> Vec<String> {
    m[key].as_array().map(|a| a.iter().filter_map(|v| v.as_str().map(String::from)).collect()).unwrap_or_default()
}

/// Answers a request; a failure is { error }.
fn reply(w: &Win, m: &Value, answer: Answer) {
    if let Some(id) = m.get("id") {
        w.post(json!({ "type": "response", "id": id, "result": answer.unwrap_or_else(|e| json!({ "error": e })) }));
    }
}
/// For what has no answer: a failure is told in a toast.
fn told(w: &Win, r: Result<Option<String>, String>) {
    match r {
        Ok(None) => {}
        Ok(Some(t)) => w.post(json!({ "type": "notice", "text": t })),
        Err(e) => w.post(json!({ "type": "notice", "text": e })),
    }
}

pub fn handle(app: &Arc<App>, w: &Arc<Win>, m: Value) {
    let kind = text(&m, "type").to_string();
    // For every page, with or without a design.
    match kind.as_str() {
        "ready" => {
            w.ready.store(true, Ordering::SeqCst);
            match w.design() {
                Some(d) => app.send_load(w, &d),
                None => {
                    // Asking for Node and the chats' settings takes a moment.
                    let (app, w) = (app.clone(), w.clone());
                    std::thread::spawn(move || {
                        let state = app.state();
                        if w.design().is_none() {
                            w.post(json!({ "type": "start", "state": state }));
                        }
                    });
                }
            }
            return;
        }
        "flushed" => return w.flushed(m["id"].as_u64().unwrap_or(0)),
        "log" => {
            let name = w.design().map_or("start page".into(), |d| d.name());
            return write_log(&name, text(&m, "level"), text(&m, "message"));
        }
        "reload" => {
            w.ready.store(false, Ordering::SeqCst);
            if let Some(window) = app.window(w) {
                let _ = window.reload();
            }
            return;
        }
        "notify" => return w.post(json!({ "type": "notice", "text": text(&m, "text") })),
        "openExternal" => {
            // Web pages only: never a program or a file.
            if text(&m, "url").starts_with("https://") {
                let _ = opener::open_url(text(&m, "url"), None::<&str>);
            }
            return;
        }
        "forgetRecent" => {
            let mut store = lock(&app.store);
            store.forget(Path::new(text(&m, "path")));
            app.write_store(&store);
            drop(store);
            return reply(w, &m, Ok(true.into()));
        }
        "setSetting" => {
            let mut store = lock(&app.store);
            store.settings.insert(text(&m, "key").into(), m["value"].clone());
            app.write_store(&store);
            drop(store);
            return reply(w, &m, Ok(true.into()));
        }
        "styleClipboard" => {
            let mut style = lock(&app.style);
            let answer = if m["style"].is_null() { style.clone() } else { true.into() };
            if !m["style"].is_null() {
                *style = m["style"].clone();
            }
            drop(style);
            return reply(w, &m, Ok(answer));
        }
        "appState" | "openDesign" | "newDesign" | "newProject" | "openProject" | "project" | "saveProject" | "forgetProject" | "revealProject" | "pickFolder" | "openStart" | "goHome" | "update" | "ownUpdate" | "recentPicture" | "sounds" | "connect" | "fetchPage" | "clipboardImage" | "clipboardPictures" => {
            let (app, w) = (app.clone(), w.clone());
            std::thread::spawn(move || {
                let answer = match kind.as_str() {
                    "appState" => Ok(app.state()),
                    "openDesign" => open_design(&app, &w, &m),
                    "newDesign" => new_design(&app, &w, &m),
                    "newProject" => new_project(&app, &m),
                    "openProject" => open_project(&app, &w, &m),
                    "project" => projects::page(Path::new(text(&m, "path"))),
                    "saveProject" => listed(&app, &m).and_then(|dir| projects::save(&dir, &m)).map(|_| true.into()),
                    "forgetProject" => {
                        let mut store = lock(&app.store);
                        store.forget_project(Path::new(text(&m, "path")));
                        app.write_store(&store);
                        Ok(true.into())
                    }
                    "revealProject" => listed(&app, &m).and_then(|dir| opener::open_path(dir, None::<&str>).map_err(|e| e.to_string())).map(|_| true.into()),
                    "pickFolder" => Ok(match ask_folder(&app, &w, "Where should the project go?", &existing(Path::new(text(&m, "at")))) {
                        Some(p) => json!({ "path": p.to_string_lossy() }),
                        None => json!({ "cancelled": true }),
                    }),
                    "openStart" => app.show_start().map(|_| true.into()),
                    "goHome" => app.go_home(&w),
                    "update" => app.update(text(&m, "version")),
                    "ownUpdate" => own_update(&app),
                    "recentPicture" => Ok(history::latest_picture(Path::new(text(&m, "path")), &history::history_root()).into()),
                    "sounds" => Ok(sounds::own_sounds(&pen_home().join("sounds"), &m["have"])),
                    "connect" => connect_chat(&app, text(&m, "to")),
                    "fetchPage" => fetch_page::fetch_page(text(&m, "url")),
                    "clipboardImage" => files::decode_data_url(text(&m, "dataUrl")).and_then(|png| clipboard::write_picture(&png)).map(|_| true.into()),
                    _ => clipboard::pictures(),
                };
                reply(&w, &m, answer);
            });
            return;
        }
        _ => {}
    }

    let Some(d) = w.design() else {
        return reply(w, &m, Err("no design is open in this window".into()));
    };
    if app.bridge().is_some_and(|b| b.on_page_message(&d.path(), &m)) {
        return;
    }
    match kind.as_str() {
        "edit" => {
            if let Some(t) = m["text"].as_str() {
                if d.set_text(t.into()) {
                    app.title(w);
                }
            }
        }
        "history" if text(&m, "op") == "openCopy" => later(app, w, &d, m, |app, w, d, m| {
            let r = version_copy(app, w, d, m);
            reply(w, m, r);
        }),
        // Only looks at what is kept: another program holding the history up must not hold up the edits after this.
        "history" if matches!(text(&m, "op"), "list" | "text" | "picture" | "rename" | "remove") => later(app, w, &d, m, |_, w, d, m| {
            let r = d.history.handle(m);
            reply(w, m, r);
        }),
        "history" => reply(w, &m, history_op(app, w, &d, &m)),
        "save" => later(app, w, &d, m, |app, w, d, _| told(w, app.save(w, d, true).map(|_| None))),
        "saveAs" => later(app, w, &d, m, |app, w, d, _| told(w, save_as(app, w, d).map(|_| None))),
        "saveCopy" => later(app, w, &d, m, |app, w, d, m| told(w, save_copy(app, w, d, text(m, "ext")))),
        "download" => later(app, w, &d, m, |app, w, d, m| told(w, download(app, w, d, m))),
        "saveFiles" => later(app, w, &d, m, |app, w, d, m| told(w, save_files(app, w, d, m))),
        "exportFolder" => {
            if text(&m, "action") == "pick" {
                later(app, w, &d, m, |app, w, d, m| {
                    let r = pick_export_folder(app, w, d);
                    reply(w, m, r);
                });
            } else {
                reply(w, &m, export_folder(app, &d, &m));
            }
        }
        "writeFile" => {
            let done = files::decode_data_url(text(&m, "dataUrl")).and_then(|data| assets::write_beside(&d.path(), text(&m, "relPath"), &data));
            if let Err(e) = &done {
                write_log(&d.name(), "warn", &format!("{}: {e}", text(&m, "relPath")));
            }
            reply(w, &m, Ok(done.is_ok().into()));
        }
        "clipboardWrite" => {
            // Copied layers: note which design they came from, so another design can tell and fetch their files.
            let mut t = text(&m, "text").to_string();
            if let Ok(mut p) = serde_json::from_str::<Value>(&t) {
                if p["penNodes"].is_array() {
                    p["source"] = d.path().to_string_lossy().into();
                    t = p.to_string();
                }
            }
            reply(w, &m, clipboard::write_text(&t).map(|_| true.into()));
        }
        "clipboardRead" => {
            let t = clipboard::read_text();
            let mut answer = json!({ "sameFile": true });
            if let Ok(p) = serde_json::from_str::<Value>(&t) {
                if let (true, Some(source)) = (p["penNodes"].is_array(), p["source"].as_str()) {
                    answer["sameFile"] = files::same_path(Path::new(source), &d.path()).into();
                    answer["sourceDir"] = Path::new(source).parent().map(|p| p.to_string_lossy().into_owned()).into();
                }
            }
            answer["text"] = t.into();
            reply(w, &m, Ok(answer));
        }
        "copyAssets" => reply(w, &m, Ok(assets::copy_assets(Path::new(text(&m, "sourceDir")), &d.dir(), &texts(&m, "paths")))),
        "mediaChunk" => reply(w, &m, app.bridge().map(|b| b.media_chunk(text(&m, "token"), m["offset"].as_u64().unwrap_or(0), m["length"].as_u64().unwrap_or(0))).ok_or_else(|| "videos cannot be read now".into())),
        "listDesigns" => later(app, w, &d, m, |_, w, d, m| reply(w, m, Ok(assets::list_designs(&d.path()).into()))),
        "revealDesign" => {
            let _ = opener::reveal_item_in_dir(d.path());
        }
        _ => reply(w, &m, Err(format!("the app does not know \"{kind}\""))),
    }
}

fn later(app: &Arc<App>, w: &Arc<Win>, d: &Arc<Design>, m: Value, f: impl FnOnce(&Arc<App>, &Arc<Win>, &Arc<Design>, &Value) + Send + 'static) {
    let (app, w, d) = (app.clone(), w.clone(), d.clone());
    std::thread::spawn(move || f(&app, &w, &d, &m));
}

// ---------- the system's dialogs ----------

const DESIGNS: &[(&str, &[&str])] = &[("Superpencil design", &["spen"]), ("pen.dev design", &["pen"])];

fn picked(p: Option<FilePath>) -> Option<PathBuf> {
    p.and_then(|p| p.into_path().ok())
}

/// Asks where to keep a file. `at`: the folder and name offered.
fn ask_where(app: &App, w: &Win, title: &str, at: &Path, filters: &[(&str, &[&str])]) -> Option<PathBuf> {
    let mut q = app.handle.dialog().file().set_title(title).set_file_name(name_of(at));
    if let Some(dir) = at.parent().filter(|d| d.is_dir()) {
        q = q.set_directory(dir);
    }
    for (name, ext) in filters {
        q = q.add_filter(*name, ext);
    }
    if let Some(window) = app.window(w) {
        q = q.set_parent(&window);
    }
    picked(q.blocking_save_file())
}

/// The same for a design. Linux and macOS may leave the ending off.
fn ask_design(app: &App, w: &Win, title: &str, at: &Path) -> Option<PathBuf> {
    let ext = at.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or("spen".into());
    let mut filters = DESIGNS.to_vec();
    if ext == "pen" {
        filters.reverse();
    }
    ask_where(app, w, title, at, &filters).map(|p| if files::is_design(&p) { p } else { PathBuf::from(format!("{}.{ext}", p.to_string_lossy())) })
}

fn ask_folder(app: &App, w: &Win, title: &str, at: &Path) -> Option<PathBuf> {
    let mut q = app.handle.dialog().file().set_title(title).set_directory(at);
    if let Some(window) = app.window(w) {
        q = q.set_parent(&window);
    }
    picked(q.blocking_pick_folder())
}

/// Where the last design was, else Documents.
fn usual_folder(app: &App, w: &Win) -> PathBuf {
    use tauri::Manager;
    let recent = || lock(&app.store).recents.iter().filter_map(|r| Path::new(&r.path).parent().map(Path::to_path_buf)).find(|d| d.is_dir());
    w.design().map(|d| d.dir()).or_else(recent).or_else(|| app.handle.path().document_dir().ok()).unwrap_or_default()
}

// ---------- the start page ----------

fn open_design(app: &Arc<App>, w: &Arc<Win>, m: &Value) -> Answer {
    let path = match m["path"].as_str() {
        Some(p) => PathBuf::from(p),
        None => {
            let mut q = app.handle.dialog().file().set_title("Open a design").add_filter("Designs", &["spen", "pen"]).set_directory(usual_folder(app, w));
            if let Some(window) = app.window(w) {
                q = q.set_parent(&window);
            }
            match picked(q.blocking_pick_file()) {
                Some(p) => p,
                None => return Ok(json!({ "cancelled": true })),
            }
        }
    };
    app.open(&path, Some(w), true).map(|_| json!({ "ok": true }))
}

/// A name nobody has yet: "Untitled.spen", "Untitled 2.spen", …
fn free_name(dir: &Path, name: &str) -> PathBuf {
    let clean = projects::file_name(name, "Untitled");
    (1..1000).map(|i| dir.join(if i == 1 { format!("{clean}.spen") } else { format!("{clean} {i}.spen") })).find(|p| !p.exists()).unwrap_or_else(|| dir.join(format!("{clean}.spen")))
}

fn new_design(app: &Arc<App>, w: &Arc<Win>, m: &Value) -> Answer {
    let dir = Some(PathBuf::from(text(m, "dir"))).filter(|d| d.is_dir()).unwrap_or_else(|| usual_folder(app, w));
    let Some(path) = ask_design(app, w, "Where should the new design go?", &free_name(&dir, text(m, "name"))) else {
        return Ok(json!({ "cancelled": true }));
    };
    if app.showing(&path).is_some() {
        return Err(format!("{} is open: choose another name.", name_of(&path)));
    }
    files::save_whole(&path, m["text"].as_str().unwrap_or(files::EMPTY_DESIGN).as_bytes())?;
    app.open(&path, Some(w), true).map(|_| json!({ "ok": true }))
}

// ---------- projects ----------

/// The folder itself, or the nearest one above it that is there.
fn existing(at: &Path) -> PathBuf {
    at.ancestors().find(|d| d.is_dir()).map(Path::to_path_buf).unwrap_or_default()
}
/// Only a folder that the user opened as a project is written to or shown.
fn listed(app: &App, m: &Value) -> Result<PathBuf, String> {
    let dir = PathBuf::from(text(m, "path"));
    let known = lock(&app.store).projects.iter().any(|r| files::same_path(Path::new(&r.path), &dir));
    if known && dir.is_dir() { Ok(dir) } else { Err("The project's folder is not there any more.".into()) }
}
fn list_project(app: &App, dir: &Path) {
    let mut store = lock(&app.store);
    store.project_opened(dir, now_ms());
    app.write_store(&store);
}
fn new_project(app: &App, m: &Value) -> Answer {
    let at = Some(PathBuf::from(text(m, "at"))).filter(|p| p.is_absolute()).unwrap_or_else(|| app.projects_folder());
    let dir = projects::create(&at, m)?;
    list_project(app, &dir);
    projects::page(&dir)
}
fn open_project(app: &App, w: &Win, m: &Value) -> Answer {
    let dir = match m["path"].as_str() {
        Some(p) => PathBuf::from(p),
        None => match ask_folder(app, w, "Open a project: choose its folder", &existing(&app.projects_folder())) {
            Some(p) => p,
            None => return Ok(json!({ "cancelled": true })),
        },
    };
    let page = projects::page(&dir)?;
    list_project(app, &dir);
    Ok(page)
}

/// The version that lies ready for the owner's copy, or null.
#[cfg(feature = "live-page")]
fn own_update(app: &App) -> Answer {
    Ok(app.own_update().map_or(Value::Null, |(version, ..)| json!({ "version": version })))
}
#[cfg(not(feature = "live-page"))]
fn own_update(_: &App) -> Answer {
    Ok(Value::Null)
}

fn connect_chat(app: &App, to: &str) -> Answer {
    app.install_server()?;
    // Node may have been installed since the app started.
    let node = app.node(true);
    connect::connect(to, &connect::Places::of_this_computer(), node.as_deref()).map(|message| json!({ "ok": true, "message": message }))
}

// ---------- saving ----------

fn save_as(app: &Arc<App>, w: &Arc<Win>, d: &Arc<Design>) -> Result<(), String> {
    let from = d.path();
    let Some(to) = ask_design(app, w, "Save as", &from) else { return Ok(()) };
    if files::same_path(&to, &from) {
        return app.save(w, d, true).map(drop);
    }
    if app.showing(&to).is_some() {
        return Err(format!("{} is open in another window: choose another name.", name_of(&to)));
    }
    let now = lock(&d.texts).now.clone();
    files::save_whole(&to, now.as_bytes())?;
    app.moved(w, d, &to, now);
    Ok(())
}

fn save_copy(app: &Arc<App>, w: &Arc<Win>, d: &Arc<Design>, ext: &str) -> Result<Option<String>, String> {
    let from = d.path();
    let ext = match ext {
        ".pen" | ".spen" => ext,
        _ if from.extension().is_some_and(|e| e.eq_ignore_ascii_case("spen")) => ".pen",
        _ => ".spen",
    };
    let Some(to) = ask_design(app, w, &format!("Save a copy as {ext}"), &files::with_ext(&from, ext)) else { return Ok(None) };
    if app.showing(&to).is_some() {
        return Err(format!("{} is open: choose another name.", name_of(&to)));
    }
    let now = lock(&d.texts).now.clone();
    files::save_whole(&to, now.as_bytes())?;
    Ok(Some(format!("Saved a copy as {}", name_of(&to))))
}

fn download(app: &App, w: &Win, d: &Design, m: &Value) -> Result<Option<String>, String> {
    let name = m["name"].as_str().unwrap_or("export");
    let ext = Path::new(name).extension().map(|e| e.to_string_lossy().into_owned()).unwrap_or_default();
    let of_kind: &[&str] = &[&ext];
    let filters: &[(&str, &[&str])] = if ext.is_empty() { &[] } else { &[(&ext.to_uppercase(), of_kind)] };
    let Some(to) = ask_where(app, w, "Export", &d.dir().join(name), filters) else { return Ok(None) };
    files::save_whole(&to, &files::decode_data_url(text(m, "dataUrl"))?)?;
    Ok(Some(format!("Exported {}", name_of(&to))))
}

fn save_files(app: &App, w: &Win, d: &Design, m: &Value) -> Result<Option<String>, String> {
    let Some(folder) = ask_folder(app, w, "Export here", &d.dir()) else { return Ok(None) };
    let list = m["files"].as_array().cloned().unwrap_or_default();
    for f in &list {
        match assets::write_export(&folder, text(f, "name"), &files::decode_data_url(text(f, "dataUrl"))?, true) {
            Wrote::Ok(_) => {}
            Wrote::Exists => return Err(format!("{} is already there.", text(f, "name"))),
            Wrote::Error { error, .. } => return Err(error),
        }
    }
    Ok(Some(format!("Exported {} {}", list.len(), if list.len() == 1 { "file" } else { "files" })))
}

// ---------- Export everything ----------

fn about(folder: &Path) -> Value {
    let name = name_of(folder);
    json!({ "name": if name.is_empty() { folder.to_string_lossy().into_owned() } else { name }, "path": folder.to_string_lossy() })
}

fn pick_export_folder(app: &App, w: &Win, d: &Design) -> Answer {
    let known = lock(&app.store).export_folder(&d.path());
    let Some(folder) = ask_folder(app, w, "Where should the pictures go?", &known.unwrap_or(d.dir())) else { return Ok(Value::Null) };
    let mut store = lock(&app.store);
    store.set_export_folder(&d.path(), &folder);
    app.write_store(&store);
    Ok(about(&folder))
}

fn export_folder(app: &App, d: &Design, m: &Value) -> Answer {
    let folder = lock(&app.store).export_folder(&d.path());
    Ok(match text(m, "action") {
        "get" => folder.map_or(Value::Null, |f| about(&f)),
        "check" => json!({ "existing": folder.map(|f| assets::existing_in(&f, &texts(m, "files"))).unwrap_or_default() }),
        "write" => {
            let Some(folder) = folder else {
                return Ok(json!({ "error": "The folder is not there any more. Pick it again.", "stop": true }));
            };
            match assets::write_export(&folder, text(m, "file"), &files::decode_data_url(text(m, "dataUrl"))?, m["overwrite"] == true) {
                Wrote::Ok(path) => {
                    *lock(&d.last_export) = Some(path);
                    json!({ "ok": true })
                }
                Wrote::Exists => json!({ "exists": true }),
                Wrote::Error { error, stop } => json!({ "error": error, "stop": stop }),
            }
        }
        "reveal" => {
            let last = lock(&d.last_export).clone().filter(|f| f.exists());
            let _ = match (last, folder) {
                (Some(f), _) => opener::reveal_item_in_dir(f),
                (None, Some(f)) => opener::open_path(f, None::<&str>),
                _ => Ok(()),
            };
            true.into()
        }
        _ => Value::Null,
    })
}

// ---------- version history ----------

fn history_op(app: &App, w: &Win, d: &Design, m: &Value) -> Answer {
    match text(m, "op") {
        // Edits arrive in order and are always taken.
        "settled" => Ok(Value::Null),
        // For a design the editor could not open: the editor opens what arrives.
        "putBack" => {
            let old: Arc<str> = version_text(d, m)?.into();
            d.history.handle(&json!({ "op": "beforeRestore" }))?;
            if d.set_text(old.clone()) {
                w.post(json!({ "type": "update", "text": &*old, "dirty": d.dirty() }));
                app.title(w);
            }
            Ok(Value::Null)
        }
        _ => d.history.handle(m),
    }
}

fn version_text(d: &Design, m: &Value) -> Result<String, String> {
    let r = d.history.handle(&json!({ "op": "text", "version": m["version"] }))?;
    r.as_str().or(r["text"].as_str()).map(String::from).ok_or_else(|| "that version could not be read".into())
}

fn version_copy(app: &Arc<App>, w: &Arc<Win>, d: &Design, m: &Value) -> Answer {
    let old = version_text(d, m)?;
    let at = files::version_copy_name(&d.path(), m["t"].as_i64().or(m["t"].as_f64().map(|t| t as i64)).unwrap_or_else(now_ms));
    let Some(to) = ask_design(app, w, "Save the earlier version as", &at) else { return Ok(false.into()) };
    if files::same_path(&to, &d.path()) {
        return Err("choose another name: this one is the design you have open".into());
    }
    if app.showing(&to).is_some() {
        return Err(format!("{} is open: choose another name", name_of(&to)));
    }
    files::save_whole(&to, old.as_bytes())?;
    app.open(&to, None, true).map(|_| true.into())
}
