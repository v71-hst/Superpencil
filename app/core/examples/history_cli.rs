//! The version history from the command line, for tests/history-rust.mjs, which runs it against the TypeScript one.
//! Nothing here knows of ~/.pen-editor: the folder is always an argument.
//!   history_cli add  <root> <design> <reason> <file with the text> [t] [name] [file with a data: picture]
//!   history_cli many <root> <design> <prefix> <count>
//!   history_cli list <root> <design>
//!   history_cli read <root> <design> <id>
//!   history_cli dir  <root>                     (a JSON list of paths on stdin, a JSON list of folder names out)
#[allow(dead_code)]
#[path = "../src/history.rs"]
mod history;

use history::{DiskStore, Opts, Picture};
use std::io::Write;
use std::path::Path;

pub fn pen_home() -> std::path::PathBuf {
    std::env::temp_dir().join("superpencil-no-home")
}
pub use superpencil_core::now_ms;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match run(&args.iter().map(String::as_str).collect::<Vec<_>>()) {
        Ok(out) => {
            let _ = std::io::stdout().write_all(out.as_bytes());
        }
        Err(e) => {
            eprint!("{e}");
            std::process::exit(1);
        }
    }
}

fn run(args: &[&str]) -> Result<String, String> {
    let file = |f: &str| std::fs::read_to_string(f).map_err(|e| format!("{f}: {e}"));
    let store = |root: &str, design: &str| DiskStore::new(Path::new(design), Path::new(root));
    match *args {
        ["add", root, design, reason, text, ref more @ ..] => {
            let picture = more.get(2).map(|f| file(f)).transpose()?.map(|data_url| Picture { data_url, of: "Home".into() });
            let opts = Opts { t: more.first().and_then(|t| t.parse().ok()), name: more.get(1).copied().filter(|n| !n.is_empty()), picture: picture.as_ref() };
            store(root, design).add(&file(text)?, reason, opts).map(|v| v.id().to_string())
        }
        ["many", root, design, prefix, count] => {
            let s = store(root, design);
            for i in 0..count.parse().unwrap_or(0) {
                s.add(&format!("{prefix}{i}"), "auto", Opts::default())?;
            }
            Ok(String::new())
        }
        ["list", root, design] => history::list(Path::new(design), Path::new(root)).map(|l| serde_json::Value::from(l).to_string()),
        ["read", root, design, id] => store(root, design).read(id),
        ["dir", root] => {
            let paths: Vec<String> = serde_json::from_reader(std::io::stdin()).map_err(|e| e.to_string())?;
            let names: Vec<_> = paths.iter().map(|p| history::history_dir_of(Path::new(p), Path::new(root)).file_name().map(|n| n.to_string_lossy().into_owned())).collect();
            serde_json::to_string(&names).map_err(|e| e.to_string())
        }
        _ => Err("add, many, list, read or dir".into()),
    }
}
