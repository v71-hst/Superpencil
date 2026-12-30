//! What AI chats can have the app do (superpencil_core::bridge does the talking).
use crate::app::App;
use serde_json::{json, Value};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{atomic::Ordering, Arc};
use superpencil_core::bridge::{BridgeHost, OpenDesign};
use superpencil_core::assets;

pub struct Host(pub Arc<App>);

impl BridgeHost for Host {
    fn open_designs(&self) -> Vec<OpenDesign> {
        self.0.wins().iter().filter_map(|w| w.design()).map(|d| OpenDesign { path: d.path(), dirty: d.dirty(), loaded: d.loaded.load(Ordering::SeqCst) }).collect()
    }

    fn closed_designs(&self) -> Vec<PathBuf> {
        // Compared as text: asking the disk about every pair takes seconds with hundreds of designs.
        let key = |p: &Path| p.to_string_lossy().replace('\\', "/").to_lowercase();
        let open: Vec<PathBuf> = self.open_designs().into_iter().map(|d| d.path).collect();
        let mut seen: HashSet<String> = open.iter().map(|p| key(p)).collect();
        let recents: Vec<PathBuf> = crate::app::lock(&self.0.store).recents.iter().map(|r| PathBuf::from(&r.path)).collect();
        let mut out: Vec<PathBuf> = recents.into_iter().filter(|p| seen.insert(key(p)) && p.is_file()).collect();
        let mut folders = HashSet::new();
        for d in &open {
            // Designs of one project find the same ones.
            if !folders.insert(key(&assets::asset_root(d))) {
                continue;
            }
            let dir = d.parent().unwrap_or(Path::new(""));
            // `absolute` takes the "./" and, on Windows, the "../" out that they are written with.
            out.extend(assets::list_designs(d).iter().filter_map(|rel| std::path::absolute(dir.join(rel)).ok()).filter(|p| seen.insert(key(p))));
        }
        out.truncate(500);
        out
    }

    fn open_in_background(&self, path: &Path) -> Result<(), String> {
        self.0.open(path, None, false)
    }

    fn post(&self, path: &Path, message: Value) {
        if let Some((w, _)) = self.0.showing(path) {
            w.post(message);
        }
    }

    fn save(&self, path: &Path) -> Result<bool, String> {
        let (w, d) = self.0.showing(path).ok_or("the design is not open any more")?;
        self.0.flush(&w);
        self.0.save(&w, &d, false)
    }

    fn versions(&self, path: &Path) -> Result<Value, String> {
        let (_, d) = self.0.showing(path).ok_or("the design is not open any more")?;
        d.history.handle(&json!({ "op": "list" }))
    }
    fn ai_due(&self, path: &Path) -> bool {
        self.0.showing(path).is_some_and(|(_, d)| d.history.ai_due())
    }
    fn ai_done(&self, path: &Path) {
        if let Some((_, d)) = self.0.showing(path) {
            d.history.ai_done();
        }
    }
}
