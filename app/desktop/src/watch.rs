//! Watches a design's folder: the design changed by another program, and the pictures, shaders and scripts beside it.
use crate::app::{lock, App, Design, Win};
use notify::{EventKind, RecommendedWatcher, RecursiveMode, Watcher as _};
use serde_json::json;
use std::path::{Path, PathBuf};
use std::sync::{mpsc, Arc, Weak};
use std::time::{Duration, Instant};
use superpencil_core::{assets, assets::Recently, files};

/// Watching ends when it is dropped.
pub struct Watcher(#[allow(dead_code)] RecommendedWatcher);

fn is_asset(p: &Path) -> bool {
    let ext = p.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    matches!(ext.as_str(), "js" | "glsl" | "frag" | "png" | "jpg" | "jpeg" | "webp" | "gif" | "svg") && !p.components().any(|c| matches!(c.as_os_str().to_str(), Some("node_modules" | ".git" | "target")))
}

pub fn start(app: &Arc<App>, win: &Arc<Win>, design: &Arc<Design>) -> Option<Watcher> {
    let dir = design.dir();
    let (send, changes) = mpsc::channel::<PathBuf>();
    let mut watcher = notify::recommended_watcher(move |e: notify::Result<notify::Event>| {
        if let Ok(e) = e {
            if !matches!(e.kind, EventKind::Access(_)) {
                e.paths.into_iter().for_each(|p| drop(send.send(p)));
            }
        }
    })
    .ok()?;
    // Everything under the home folder or a whole drive is too much to listen to.
    let broad = dir.parent().is_none() || superpencil_core::pen_home().parent().is_some_and(|home| files::same_path(home, &dir));
    watcher.watch(&dir, if broad { RecursiveMode::NonRecursive } else { RecursiveMode::Recursive }).ok()?;
    let (app, win, design) = (Arc::downgrade(app), Arc::downgrade(win), Arc::downgrade(design));
    std::thread::spawn(move || listen(changes, app, win, design));
    Some(Watcher(watcher))
}

fn listen(changes: mpsc::Receiver<PathBuf>, app: Weak<App>, win: Weak<Win>, design: Weak<Design>) {
    // When to look at the design again, and when to tell the page to load its pictures again.
    let (mut file_at, mut assets_at): (Option<Instant>, Option<Instant>) = (None, None);
    loop {
        let next = [file_at, assets_at].into_iter().flatten().min();
        let got = match next {
            Some(t) => changes.recv_timeout(t.saturating_duration_since(Instant::now())),
            None => changes.recv().map_err(|_| mpsc::RecvTimeoutError::Disconnected),
        };
        let (Some(app), Some(win), Some(design)) = (app.upgrade(), win.upgrade(), design.upgrade()) else { return };
        match got {
            Ok(p) => {
                if files::same_path(&p, &design.path()) {
                    file_at = Some(Instant::now() + Duration::from_millis(150));
                } else if is_asset(&p) {
                    // A picture that was just exported is new: no layer shows it. While an export replaces one file after
                    // the other, wait for the last one.
                    match assets::recent_export(&p) {
                        Some(Recently::New) => {}
                        Some(Recently::Replaced) => assets_at = Some(Instant::now() + Duration::from_secs(4)),
                        None => assets_at = Some(Instant::now() + Duration::from_millis(120)),
                    }
                }
            }
            Err(mpsc::RecvTimeoutError::Disconnected) => return,
            Err(mpsc::RecvTimeoutError::Timeout) => {}
        }
        let now = Instant::now();
        if file_at.is_some_and(|t| t <= now) {
            file_at = None;
            look(&app, &win, &design);
        }
        if assets_at.is_some_and(|t| t <= now) {
            assets_at = None;
            win.post(json!({ "type": "assetsChanged" }));
        }
    }
}

/// The design's file changed on disk: by a save of our own, or by another program.
fn look(app: &App, win: &Win, design: &Design) {
    let Ok(disk) = files::read_design(&design.path()) else { return };
    let dirty = design.dirty();
    {
        let mut t = lock(&design.texts);
        if *disk == *t.saved {
            return;
        }
        if *disk == *t.now {
            t.saved = t.now.clone();
        } else if dirty {
            if !t.told {
                t.told = true;
                win.post(json!({ "type": "notice", "text": "Another program changed this file. When you save, you choose which one to keep." }));
            }
            return;
        }
    }
    app.take_from_disk(win, design, disk.into());
}
