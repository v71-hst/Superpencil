//! Connecting AI chats, in temp folders only. The cases of tests/claudeconfig.mjs, and the ones the app adds.
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;
use superpencil_core::connect::{claude_desktop_folder, connect_and_look, find_node, install_server, state, Places};
use tempfile::TempDir;

const QUICK: &[Duration] = &[Duration::from_millis(5)];

struct Computer {
    dir: TempDir,
    places: Places,
}
impl Computer {
    /// Everything installed, nothing connected.
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path().join("Some One");
        let places = Places {
            pen_home: home.join(".pen-editor"),
            claude_code_config: home.join(".claude.json"),
            claude_code_settings: home.join(".claude").join("settings.json"),
            claude_desktop_config: Some(home.join("Claude").join("claude_desktop_config.json")),
            codex_home: home.join(".codex"),
        };
        for d in [".pen-editor", ".claude", "Claude", ".codex"] {
            fs::create_dir_all(home.join(d)).unwrap();
        }
        fs::write(places.pen_home.join("mcp.cjs"), "server").unwrap();
        Computer { dir, places }
    }
    fn script(&self) -> String {
        self.places.pen_home.join("mcp.cjs").to_string_lossy().into_owned()
    }
    fn connect(&self, to: &str) -> Result<String, String> {
        connect_and_look(to, &self.places, Some("node"), QUICK)
    }
    fn toml(&self) -> PathBuf {
        self.places.codex_home.join("config.toml")
    }
    fn desktop(&self) -> &Path {
        self.places.claude_desktop_config.as_deref().unwrap()
    }
    fn no_temp_files(&self) {
        let mut todo = vec![self.dir.path().to_path_buf()];
        while let Some(d) = todo.pop() {
            for e in fs::read_dir(d).unwrap().flatten() {
                assert!(!e.file_name().to_string_lossy().ends_with(".tmp"), "left behind: {:?}", e.path());
                if e.path().is_dir() {
                    todo.push(e.path());
                }
            }
        }
    }
}

fn read(file: &Path) -> Value {
    serde_json::from_str(&fs::read_to_string(file).unwrap()).unwrap()
}
fn bak(file: &Path) -> PathBuf {
    PathBuf::from(format!("{}.superpencil.bak", file.display()))
}

#[test]
fn claude_code_without_settings_gets_them() {
    let c = Computer::new();
    let said = c.connect("claude-code").unwrap();
    assert!(said.contains("new chat"), "{said}");
    assert_eq!(read(&c.places.claude_code_config), json!({ "mcpServers": { "pen-editor": { "type": "stdio", "command": "node", "args": [c.script()], "env": {} } } }));
    let settings = read(&c.places.claude_code_settings);
    let hook = &settings["hooks"]["UserPromptSubmit"][0]["hooks"][0];
    assert_eq!(hook["type"], "command");
    assert_eq!(hook["timeout"], 15);
    assert_eq!(hook["command"], format!("node \"{}\" --ai-pen-hook", c.script().replace('\\', "/")));
    c.no_temp_files();
}

#[test]
fn everything_else_in_the_file_stays_letter_for_letter() {
    let c = Computer::new();
    let f = &c.places.claude_code_config;
    // A half character in an old prompt, a number JavaScript wrote, odd spacing and a pen-editor that is not a server.
    let before = "{\n  \"numStartups\": 7,\n  \"cost\": 0.30000000000000004, \"oauthAccount\": {\"note\":\"kept: é 日本 {\\\"\"},\n  \"mcpServers\": {\n    \"blender\": { \"command\": \"py\", \"args\": [\"s.py\"] },\n    \"pen-editor\": {\"command\":\"old\",\"args\":[\"old.cjs\"]}\n  },\n  \"projects\": { \"c:/x\": { \"history\": [\"cut \\ud83d\"], \"pen-editor\": 1 } }\n}\n";
    fs::write(f, before).unwrap();
    c.connect("claude-code").unwrap();
    let after = fs::read_to_string(f).unwrap();
    let (head, tail) = before.split_once("{\"command\":\"old\",\"args\":[\"old.cjs\"]}").unwrap();
    assert!(after.starts_with(head) && after.ends_with(tail), "{after}");
    let entry: Value = serde_json::from_str(&after[head.len()..after.len() - tail.len()]).unwrap();
    assert_eq!(entry["args"], json!([c.script()]));
    assert_eq!(fs::read_to_string(bak(f)).unwrap(), before);
    c.no_temp_files();
}

#[test]
fn the_entry_is_added_in_the_files_own_style() {
    for before in [
        "{}",
        "{ }\n",
        "",
        "  \n",
        r#"{"a":1}"#,
        r#"{"a":1,"mcpServers":{}}"#,
        r#"{"mcpServers":{"x":{"command":"y"}},"a":[1,2]}"#,
        "{\n\t\"a\": 1\n}\n",
        "{\r\n  \"a\": 1,\r\n  \"mcpServers\": {}\r\n}\r\n",
        "\u{feff}{\"a\":1}",
        "{\n    \"mcpServers\": {\n        \"x\": { \"command\": \"y\" }\n    }\n}",
        "{\"a\":\"\\\\\",\"b\":\"}\\\"{\"}",
    ] {
        let c = Computer::new();
        fs::write(c.desktop(), before).unwrap();
        c.connect("claude-desktop").unwrap();
        let text = fs::read_to_string(c.desktop()).unwrap();
        let mut after = read(c.desktop());
        let entry = after["mcpServers"].as_object_mut().unwrap().remove("pen-editor").unwrap();
        // Without "type": the Claude app's file does not have it.
        assert_eq!(entry.as_object().unwrap().keys().collect::<Vec<_>>(), ["command", "args"]);
        assert_eq!(entry["args"], json!([c.script()]));
        let old = before.trim_start_matches('\u{feff}').trim();
        let mut old: Value = if old.is_empty() { json!({}) } else { serde_json::from_str(old).unwrap() };
        old.as_object_mut().unwrap().entry("mcpServers").or_insert(json!({}));
        assert_eq!(after, old, "{before:?} became {text:?}");
        if before.contains("\r\n") {
            assert_eq!(text.matches('\n').count(), text.matches("\r\n").count());
        }
        if before.contains('\t') {
            assert!(text.contains("\n\t\"mcpServers\": {\n\t\t\"pen-editor\": {\n\t\t\t\"command\""), "{text}");
        }
    }
}

#[test]
fn a_damaged_or_unexpected_file_is_left_exactly_as_it_was() {
    for text in ["{\"a\": 1,", "[1,2]", "{\"mcpServers\": []}", "{\"mcpServers\": null}", "\"text\"", "{\"a\":1} x", "{\"a\":1 // note\n}"] {
        let c = Computer::new();
        for (to, f) in [("claude-code", &c.places.claude_code_config), ("claude-desktop", &c.desktop().to_path_buf())] {
            fs::write(f, text).unwrap();
            let said = c.connect(to).unwrap_err();
            assert!(said.contains("left alone"), "{said}");
            assert_eq!(fs::read_to_string(f).unwrap(), text);
            assert!(!bak(f).exists());
        }
        assert!(!c.places.claude_code_settings.exists());
        c.no_temp_files();
    }
    let c = Computer::new();
    fs::write(c.desktop(), b"{\"a\":\"\xff\"}").unwrap();
    assert!(c.connect("claude-desktop").unwrap_err().contains("left alone"));
    assert_eq!(fs::read(c.desktop()).unwrap(), b"{\"a\":\"\xff\"}");
}

#[test]
fn connecting_twice_changes_nothing() {
    let c = Computer::new();
    let files = [c.places.claude_code_config.clone(), c.places.claude_code_settings.clone(), c.desktop().to_path_buf(), c.toml()];
    let all = || ["claude-code", "claude-desktop", "codex"].iter().for_each(|to| drop(c.connect(to).unwrap()));
    all();
    let first: Vec<_> = files.iter().map(|f| fs::read(f).unwrap()).collect();
    all();
    assert_eq!(first, files.iter().map(|f| fs::read(f).unwrap()).collect::<Vec<_>>());
    assert!(files.iter().all(|f| !bak(f).exists()));
}

#[test]
fn an_entry_an_open_chat_overwrote_is_put_back() {
    let c = Computer::new();
    let f = c.places.claude_code_config.clone();
    fs::write(&f, r#"{"numStartups":7}"#).unwrap();
    let chat = std::thread::spawn({
        let f = f.clone();
        move || {
            std::thread::sleep(Duration::from_millis(150));
            fs::write(f, r#"{"numStartups":8}"#).unwrap();
        }
    });
    let ms = Duration::from_millis;
    connect_and_look("claude-code", &c.places, Some("node"), &[ms(400), ms(100)]).unwrap();
    chat.join().unwrap();
    assert_eq!(read(&f)["numStartups"], 8);
    assert_eq!(read(&f)["mcpServers"]["pen-editor"]["args"], json!([c.script()]));
}

#[test]
fn when_it_never_stays_it_says_so() {
    let c = Computer::new();
    let f = c.places.claude_code_config.clone();
    let stop = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    let chat = std::thread::spawn({
        let (f, stop) = (f.clone(), stop.clone());
        move || {
            while !stop.load(std::sync::atomic::Ordering::Relaxed) {
                let _ = fs::write(&f, r#"{"numStartups":8}"#);
                std::thread::sleep(Duration::from_millis(10));
            }
        }
    });
    let said = connect_and_look("claude-code", &c.places, Some("node"), &[Duration::from_millis(100); 2]).unwrap_err();
    stop.store(true, std::sync::atomic::Ordering::Relaxed);
    chat.join().unwrap();
    assert!(said.contains("Close your"), "{said}");
}

#[test]
fn the_hook_is_added_once_and_other_hooks_stay() {
    let c = Computer::new();
    let f = &c.places.claude_code_settings;
    let mine = json!({ "matcher": "", "hooks": [{ "type": "command", "command": "echo hi" }] });
    let old = json!({ "hooks": [{ "type": "command", "command": "node \"D:/old/mcp.cjs\" --ai-pen-hook", "timeout": 15 }] });
    fs::write(f, json!({ "model": "opus", "hooks": { "Stop": [], "UserPromptSubmit": [mine, old] }, "env": { "A": "1" } }).to_string()).unwrap();
    c.connect("claude-code").unwrap();
    let after = read(f);
    assert_eq!(after["model"], "opus");
    assert_eq!(after["env"]["A"], "1");
    let list = after["hooks"]["UserPromptSubmit"].as_array().unwrap();
    assert_eq!(list.len(), 2);
    assert_eq!(list[0], mine);
    assert_eq!(list[1]["hooks"][0]["command"], format!("node \"{}\" --ai-pen-hook", c.script().replace('\\', "/")));
    assert!(bak(f).exists());
}

#[test]
fn settings_with_odd_hooks_are_left_alone_and_claude_code_is_connected_anyway() {
    for text in ["{ // mine\n}", "[]", r#"{"hooks":[]}"#, r#"{"hooks":{"UserPromptSubmit":{}}}"#] {
        let c = Computer::new();
        fs::write(&c.places.claude_code_settings, text).unwrap();
        let said = c.connect("claude-code").unwrap();
        assert!(said.contains("is connected") && said.contains("left alone"), "{said}");
        assert_eq!(fs::read_to_string(&c.places.claude_code_settings).unwrap(), text);
    }
}

#[test]
fn codex_keeps_everything_but_the_old_table() {
    let c = Computer::new();
    let before = r#"# my settings
model = "gpt" # note
notify = [
  ["a"],
  "[mcp_servers.pen-editor]", # not a table
]
about = """
[mcp_servers.pen-editor]
"""

[mcp_servers.pen-editor]
command = 'old'
args = ['C:\old\mcp.cjs']
# about the env

[mcp_servers."pen-editor".env]
A = "1"

# about blender
[mcp_servers.blender]
command = "py"

[ mcp_servers . pen-editor . tools . x ]
approval_mode = "approve"
"#;
    fs::write(c.toml(), before).unwrap();
    assert!(c.connect("codex").unwrap().contains("new Codex chat"));
    let script = Value::from(c.script()).to_string();
    let expected = format!(
        "{}\n\n# about blender\n[mcp_servers.blender]\ncommand = \"py\"\n\n[mcp_servers.pen-editor]\ncommand = \"node\"\nargs = [{script}]\n",
        before.split("\n\n[mcp").next().unwrap()
    );
    assert_eq!(fs::read_to_string(c.toml()).unwrap(), expected);
    assert_eq!(fs::read_to_string(bak(&c.toml())).unwrap(), before);
    assert_eq!(state(&c.places, Some("node"))["codex"], "connected");
}

#[test]
fn codex_settings_written_another_way() {
    // Windows line endings, and the server as a value in [mcp_servers].
    let c = Computer::new();
    fs::write(c.toml(), "[mcp_servers]\r\npen-editor = { command = \"old\", args = [\"x\"] }\r\nother.command = \"y\"\r\n").unwrap();
    c.connect("codex").unwrap();
    let text = fs::read_to_string(c.toml()).unwrap();
    assert!(text.starts_with("[mcp_servers]\r\nother.command = \"y\"\r\n\r\n[mcp_servers.pen-editor]\r\ncommand = \"node\"\r\n"), "{text:?}");

    for text in ["a = [1,\n", "a = \"open\n", "[mcp_servers.x\n", "just words\n", "mcp_servers = { x = { command = \"y\" } }\n", "[[mcp_servers]]\nname = \"x\"\n", "a = 1 ]\n"] {
        let c = Computer::new();
        fs::write(c.toml(), text).unwrap();
        let said = c.connect("codex").unwrap_err();
        assert!(said.contains("left alone"), "{said}");
        assert_eq!(fs::read_to_string(c.toml()).unwrap(), text);
        c.no_temp_files();
    }

    // No file yet.
    let c = Computer::new();
    c.connect("codex").unwrap();
    assert!(fs::read_to_string(c.toml()).unwrap().starts_with("[mcp_servers.pen-editor]\n"));
}

#[test]
fn state_tells_what_is_there() {
    let c = Computer::new();
    assert_eq!(state(&c.places, None), json!({ "node": false, "claudeCode": "available", "claudeDesktop": "available", "codex": "available" }));
    for to in ["claude-code", "claude-desktop", "codex"] {
        c.connect(to).unwrap();
    }
    let all = json!({ "node": true, "claudeCode": "connected", "claudeDesktop": "connected", "codex": "connected" });
    assert_eq!(state(&c.places, Some("node")), all);

    // The entry of the VS Code extension without Node, and one written by hand, start the same server.
    fs::write(&c.places.claude_code_config, json!({ "mcpServers": { "pen-editor": { "command": "Code.exe", "args": [c.script()] } } }).to_string()).unwrap();
    fs::write(c.toml(), format!("[mcp_servers.pen-editor]\ncommand = 'node'\nargs = ['{}']\n", c.script())).unwrap();
    assert_eq!(state(&c.places, Some("node")), all);
    fs::write(c.toml(), format!("[mcp_servers.pen-editor]\ncommand = 'node'\nargs = ['{}']\nenabled = false\n", c.script())).unwrap();
    assert_eq!(state(&c.places, Some("node"))["codex"], "available");

    // Connected to a server that is gone is not connected.
    fs::remove_file(c.places.pen_home.join("mcp.cjs")).unwrap();
    assert_eq!(state(&c.places, Some("node"))["claudeCode"], "available");

    let none = tempfile::tempdir().unwrap();
    let at = |p: &str| none.path().join(p);
    let empty = Places { pen_home: at("p"), claude_code_config: at(".claude.json"), claude_code_settings: at(".claude/settings.json"), claude_desktop_config: None, codex_home: at(".codex") };
    assert_eq!(state(&empty, None), json!({ "node": false, "claudeCode": "missing", "claudeDesktop": "missing", "codex": "missing" }));
}

#[test]
fn says_what_is_missing() {
    let c = Computer::new();
    let said = connect_and_look("codex", &c.places, None, QUICK).unwrap_err();
    assert!(said.contains("Install Node.js 18"), "{said}");
    assert!(!c.toml().exists());
    assert!(c.connect("something").is_err());
    let no_app = Places { claude_desktop_config: None, ..c.places.clone() };
    assert!(connect_and_look("claude-desktop", &no_app, Some("node"), QUICK).unwrap_err().contains("not found"));
    fs::remove_file(c.places.pen_home.join("mcp.cjs")).unwrap();
    assert!(c.connect("claude-code").is_err());
    assert!(!c.places.claude_code_config.exists());
}

#[test]
fn a_read_only_file_is_left_alone() {
    let c = Computer::new();
    fs::write(c.desktop(), "{}").unwrap();
    let mut p = fs::metadata(c.desktop()).unwrap().permissions();
    let writable = p.clone();
    p.set_readonly(true);
    fs::set_permissions(c.desktop(), p).unwrap();
    assert!(c.connect("claude-desktop").unwrap_err().contains("read-only"));
    assert_eq!(fs::read_to_string(c.desktop()).unwrap(), "{}");
    fs::set_permissions(c.desktop(), writable).unwrap();
}

#[cfg(unix)]
#[test]
fn links_and_modes_stay() {
    use std::os::unix::fs::{symlink, PermissionsExt};
    let c = Computer::new();
    let mode = |f: &Path| fs::metadata(f).unwrap().permissions().mode() & 0o777;
    c.connect("claude-code").unwrap();
    assert_eq!(mode(&c.places.claude_code_config), 0o600);
    let real = c.dir.path().join("dotfiles.json");
    fs::write(&real, "{}").unwrap();
    fs::set_permissions(&real, fs::Permissions::from_mode(0o640)).unwrap();
    symlink(&real, c.desktop()).unwrap();
    c.connect("claude-desktop").unwrap();
    assert!(fs::symlink_metadata(c.desktop()).unwrap().is_symlink());
    assert_eq!((mode(&real), mode(&bak(&real))), (0o640, 0o640));
    assert!(read(&real)["mcpServers"]["pen-editor"].is_object());
}

#[test]
fn the_server_is_installed_and_never_goes_back() {
    let dir = tempfile::tempdir().unwrap();
    let (bundled, home) = (dir.path().join("mcp.cjs"), dir.path().join("home").join(".pen-editor"));
    let code = |v: &str| format!("var server = new McpServer(\n  {{ name: \"pen-editor\", version: \"{v}\" }},");
    let small = |v: &str| format!("new M({{name:\"pen-editor\",version:\"{v}\"}},");
    fs::write(&bundled, code("2.2.0")).unwrap();
    let to = install_server(&bundled, &home).unwrap();
    assert_eq!(to, home.join("mcp.cjs"));
    assert_eq!(fs::read_to_string(&to).unwrap(), code("2.2.0"));

    for (there, stays) in [(small("2.10.0"), true), (small("2.2.0"), false), (code("2.1.9"), false), ("old and without a version".into(), false), (String::new(), false)] {
        fs::write(&to, &there).unwrap();
        install_server(&bundled, &home).unwrap();
        assert_eq!(fs::read_to_string(&to).unwrap(), if stays { there } else { code("2.2.0") });
    }
    fs::write(&bundled, "half a fi").unwrap();
    assert!(install_server(&bundled, &home).is_err());
    assert!(install_server(&dir.path().join("none.cjs"), &home).is_err());
    assert_eq!(fs::read_to_string(&to).unwrap(), code("2.2.0"));
    assert_eq!(fs::read_dir(&home).unwrap().count(), 1);
}

#[test]
fn the_real_server_has_a_version() {
    let built = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../dist/mcp.cjs");
    if built.is_file() {
        let home = tempfile::tempdir().unwrap();
        install_server(&built, home.path()).unwrap();
    }
}

#[test]
fn the_claude_apps_folder() {
    let dir = tempfile::tempdir().unwrap();
    let (roaming, local) = (dir.path().join("Roaming"), dir.path().join("Local"));
    let look = || claude_desktop_folder(Some(&roaming), Some(&local));
    assert_eq!(look(), None);
    fs::create_dir_all(roaming.join("Claude")).unwrap();
    assert_eq!(look(), Some(roaming.join("Claude")));
    if cfg!(windows) {
        fs::create_dir_all(local.join("Packages").join("Claude_abc")).unwrap();
        assert_eq!(look(), Some(local.join("Packages").join("Claude_abc").join("LocalCache").join("Roaming").join("Claude")));
        fs::create_dir_all(local.join("Claude-Data").join("claude_abc")).unwrap();
        assert_eq!(look(), Some(local.join("Claude-Data").join("claude_abc")));
    }
}

#[test]
fn finds_a_node_that_runs() {
    // None is fine on a computer without Node.
    if let Some(node) = find_node() {
        assert!(std::process::Command::new(node).arg("--version").output().unwrap().status.success());
    }
}
