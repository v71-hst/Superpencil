//! A running bridge with a pretend program and pretend editors behind it, for tests/bridge-rust.mjs.
//! Usage: bridge_fake <bridges folder> <open design> [closed designs...]. Prints "ready"; a line "revoke" on stdin takes
//! the first design's lock away; it stops when stdin ends.
use serde_json::{json, Value};
use std::io::BufRead;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock, Weak};
use std::time::Duration;
use superpencil_core::bridge::{Bridge, BridgeHost, OpenDesign};

struct Fake {
    open: Arc<Mutex<Vec<OpenDesign>>>,
    known: Vec<PathBuf>,
    bridge: Arc<OnceLock<Weak<Bridge>>>,
}

impl Fake {
    fn set_dirty(&self, path: &Path, dirty: bool) {
        if let Some(d) = self.open.lock().unwrap().iter_mut().find(|d| d.path == path) {
            d.dirty = dirty;
        }
    }
}

impl BridgeHost for Fake {
    fn open_designs(&self) -> Vec<OpenDesign> {
        self.open.lock().unwrap().clone()
    }
    fn closed_designs(&self) -> Vec<PathBuf> {
        self.known.clone()
    }
    fn open_in_background(&self, path: &Path) -> Result<(), String> {
        let (open, bridge, path) = (self.open.clone(), self.bridge.clone(), path.to_path_buf());
        std::thread::spawn(move || {
            open.lock().unwrap().push(OpenDesign { path: path.clone(), dirty: false, loaded: false });
            std::thread::sleep(Duration::from_millis(300));
            open.lock().unwrap().iter_mut().filter(|d| d.path == path).for_each(|d| d.loaded = true);
            if let Some(b) = bridge.get().and_then(Weak::upgrade) {
                b.loaded(&path);
            }
        });
        Ok(())
    }
    fn post(&self, path: &Path, m: Value) {
        if m["type"] != "mcp" {
            return;
        }
        if m["write"] == true {
            self.set_dirty(path, true);
        }
        let (bridge, path) = (self.bridge.clone(), path.to_path_buf());
        std::thread::spawn(move || {
            let mut out = json!({ "type": "mcpResult", "id": m["id"] });
            match page(&path, m["method"].as_str().unwrap_or(""), &m) {
                Ok(v) => out["result"] = v,
                Err(e) => out["error"] = e.into(),
            }
            if let Some(b) = bridge.get().and_then(Weak::upgrade) {
                b.on_page_message(&path, &out);
            }
        });
    }
    fn save(&self, path: &Path) -> Result<bool, String> {
        std::fs::write(path, "{\"saved\":true}").map_err(|e| e.to_string())?;
        self.set_dirty(path, false);
        Ok(true)
    }
    fn versions(&self, _: &Path) -> Result<Value, String> {
        Ok(json!([{ "id": "aa-1", "t": 1.0e12, "reason": "saved", "name": "First" }, { "id": "bb-2", "t": 1.1e12, "reason": "ai" }]))
    }
    fn ai_due(&self, _: &Path) -> bool {
        true
    }
    fn ai_done(&self, _: &Path) {}
}

fn page(path: &Path, method: &str, m: &Value) -> Result<Value, String> {
    let p = &m["params"];
    let png = "data:image/png;base64,UE5H";
    Ok(match method {
        "summary" => json!({ "file": path.file_name().map(|n| n.to_string_lossy()), "frames": 2 }),
        "nodes" => json!([{ "id": p["ids"][0], "type": "frame" }]),
        "applyOps" => json!({ "results": p["operations"], "notes": [format!("keep {}", m["keep"])] }),
        "exportNode" => json!({ "name": "Coin.png", "dataUrl": png }),
        "exportPlan" => json!({ "files": [{ "id": "n1", "path": "Coin@2x.png", "size": { "w": 8, "h": 8 } }, { "id": "n2", "path": "Gem@2x.png", "size": { "w": 8, "h": 8 } }] }),
        "restoreVersion" => json!({ "restored": p["version"] }),
        "readVideo" => json!({ "text": format!("{} {} bytes", p["name"].as_str().unwrap_or(""), p["size"]), "images": [png] }),
        "aiPenRequests" => json!({ "requests": [{ "request_id": "r1", "status": "waiting", "prompt": "a coin", "box": { "width": 10, "height": 10 } }] }),
        "sentComments" => json!([{ "id": "c1", "node_ids": ["n1"], "text": "bigger" }]),
        other => return Err(format!("the pretend editor does not know {other}")),
    })
}

fn main() -> Result<(), String> {
    let mut args = std::env::args_os().skip(1).map(PathBuf::from);
    let (Some(dir), Some(first)) = (args.next(), args.next()) else { return Err("usage: bridge_fake <bridges folder> <open design> [closed designs...]".into()) };
    let link = Arc::new(OnceLock::new());
    let open = Arc::new(Mutex::new(vec![OpenDesign { path: first.clone(), dirty: false, loaded: true }]));
    let bridge = Bridge::start(Arc::new(Fake { open, known: args.collect(), bridge: link.clone() }), &dir, "Superpencil")?;
    let _ = link.set(Arc::downgrade(&bridge));
    println!("ready");
    for line in std::io::stdin().lock().lines().map_while(Result::ok) {
        if line.trim() == "revoke" {
            bridge.on_page_message(&first, &json!({ "type": "revokeLock" }));
            println!("revoked");
        }
    }
    bridge.stop();
    Ok(())
}
