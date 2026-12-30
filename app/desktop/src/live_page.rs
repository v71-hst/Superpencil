//! Shows the page from `~/.pen-editor/app-page` (superpencil_core::live_page). Only in a build with `--features live-page`.
use crate::app::{write_log, App};
use serde_json::json;
use std::borrow::Cow;
use std::sync::{atomic::Ordering, Mutex};
use superpencil_core::{live_page, live_page::Page, pen_home};
use tauri::utils::assets::{AssetKey, AssetsIter, CspHash};
use tauri::{Assets, Wry};

pub fn page() -> Option<Page> {
    live_page::current(&pen_home().join("app-page"), live_page::program_time())
}

/// The folder's files first, then the program's own.
struct Live(Box<dyn Assets<Wry>>);

impl Assets<Wry> for Live {
    fn setup(&self, app: &tauri::App<Wry>) {
        self.0.setup(app)
    }
    fn get(&self, key: &AssetKey) -> Option<Cow<'_, [u8]>> {
        page().and_then(|p| p.read(key.as_ref())).map(Cow::Owned).or_else(|| self.0.get(key))
    }
    fn iter(&self) -> Box<AssetsIter<'_>> {
        self.0.iter()
    }
    fn csp_hashes(&self, html_path: &AssetKey) -> Box<dyn Iterator<Item = CspHash<'_>> + '_> {
        self.0.csp_hashes(html_path)
    }
}

/// Holds the place while the program's own are taken out.
struct Nothing;
impl Assets<Wry> for Nothing {
    fn get(&self, _: &AssetKey) -> Option<Cow<'_, [u8]>> {
        None
    }
    fn iter(&self) -> Box<AssetsIter<'_>> {
        Box::new(std::iter::empty())
    }
    fn csp_hashes(&self, _: &AssetKey) -> Box<dyn Iterator<Item = CspHash<'_>> + '_> {
        Box::new(std::iter::empty())
    }
}

pub fn install(context: &mut tauri::Context<Wry>) {
    let own = context.set_assets(Box::new(Nothing));
    context.set_assets(Box::new(Live(own)));
}

/// A window came to the front. If the page changed since the last time, windows on the start page show it at once; one with
/// a design is left alone, because loading it again would lose what can be undone.
pub fn look(app: &App) {
    static SHOWN: Mutex<Option<Option<i64>>> = Mutex::new(None);
    let now = page().map(|p| p.made);
    let before = crate::app::lock(&SHOWN).replace(now);
    if before.is_none() || before == Some(now) {
        return;
    }
    write_log("app", "info", &format!("another page: {now:?}"));
    for w in app.wins() {
        if w.design().is_some() {
            w.post(json!({ "type": "notice", "text": "Superpencil was updated. Close this design and open it again to see it." }));
        } else if let Some(window) = app.window(&w) {
            w.ready.store(false, Ordering::SeqCst);
            let _ = window.reload();
        }
    }
}
