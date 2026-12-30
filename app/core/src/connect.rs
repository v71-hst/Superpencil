//! Connecting AI chats: puts the MCP server where they can start it and writes it into their settings, carefully.
//! Counterpart of extension/claudeConfig.ts and of registerMcp / registerMcpCodex / installAiPenHook in extension.ts.
//!
//! These files hold sign-ins and years of history. So: only Superpencil's own entry is replaced, the rest stays letter
//! for letter, anything unexpected means the file is left exactly as it is, the previous file is kept beside it as
//! `<file>.superpencil.bak`, and the new one is moved into place whole.
use crate::files::patiently;
use regex::Regex;
use serde::de::IgnoredAny;
use serde_json::{json, Value};
use std::cmp::Ordering;
use std::ffi::OsString;
use std::fs;
use std::io::{self, ErrorKind, Read, Write};
use std::ops::Range;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU32, Ordering as Atomic};
use std::time::{Duration, Instant};

/// The server's name in every chat's settings.
const NAME: &str = "pen-editor";
const HOOK_FLAG: &str = "--ai-pen-hook";
const NO_NODE: &str = "AI chats need Node.js to talk to Superpencil. Install Node.js 18 or later from nodejs.org, then try again.";
/// When to look whether the entry is still there: an open chat saves its settings too, and can put back an older version.
const LOOK_AGAIN: [Duration; 3] = [Duration::from_millis(600), Duration::from_millis(1200), Duration::from_millis(1800)];

/// Where the settings of the chats are. Tests make one with temp folders.
#[derive(Clone, Debug)]
pub struct Places {
    pub pen_home: PathBuf,
    pub claude_code_config: PathBuf,
    pub claude_code_settings: PathBuf,
    /// None: the Claude app is not on this computer.
    pub claude_desktop_config: Option<PathBuf>,
    pub codex_home: PathBuf,
}
impl Places {
    pub fn of_this_computer() -> Self {
        let home = dirs::home_dir().unwrap_or_default();
        let folder = |name: &str| std::env::var_os(name).filter(|v| !v.is_empty()).map(PathBuf::from);
        // Claude Code: ~/.claude.json and ~/.claude/, or both inside CLAUDE_CONFIG_DIR.
        let own = folder("CLAUDE_CONFIG_DIR");
        Places {
            pen_home: crate::pen_home(),
            claude_code_config: own.as_ref().unwrap_or(&home).join(".claude.json"),
            claude_code_settings: own.unwrap_or_else(|| home.join(".claude")).join("settings.json"),
            claude_desktop_config: claude_desktop_folder(dirs::config_dir().as_deref(), dirs::data_local_dir().as_deref())
                .map(|d| d.join("claude_desktop_config.json")),
            codex_home: folder("CODEX_HOME").unwrap_or_else(|| home.join(".codex")),
        }
    }
}

/// The Claude app's own folder. macOS: ~/Library/Application Support/Claude. Windows: %APPDATA%\Claude, but the installer
/// Anthropic offers now (MSIX) keeps it under %LOCALAPPDATA%: first in Packages\Claude_…\LocalCache\Roaming\Claude (see
/// code.claude.com/docs/en/hipaa-setup), and newer versions in Claude-Data\claude_…. An older folder stays behind when the
/// app moves, so the newest place that is there wins.
pub fn claude_desktop_folder(config: Option<&Path>, local: Option<&Path>) -> Option<PathBuf> {
    let inside = |dir: PathBuf, start: &str| -> Option<PathBuf> {
        let mut found: Vec<PathBuf> = fs::read_dir(dir).ok()?.flatten().map(|e| e.path()).filter(|p| p.is_dir()).collect();
        found.retain(|p| p.file_name().is_some_and(|n| n.to_string_lossy().to_lowercase().starts_with(start)));
        found.sort();
        found.into_iter().next()
    };
    if cfg!(windows) {
        if let Some(local) = local {
            if let Some(d) = inside(local.join("Claude-Data"), "claude_") {
                return Some(d);
            }
            if let Some(d) = inside(local.join("Packages"), "claude_") {
                return Some(d.join("LocalCache").join("Roaming").join("Claude"));
            }
        }
    }
    config.map(|c| c.join("Claude")).filter(|d| d.is_dir())
}

// ---------- the server ----------

/// Copies the bundled server to `pen_home/mcp.cjs` unless a newer one is there (the extension puts its own there too).
pub fn install_server(bundled: &Path, pen_home: &Path) -> Result<PathBuf, String> {
    let to = pen_home.join("mcp.cjs");
    let new = fs::read(bundled).map_err(|e| format!("The server for AI chats is missing from this copy of Superpencil ({e}). Install Superpencil again."))?;
    let ours = server_version(&new);
    if ours.is_none() {
        return Err("The server for AI chats in this copy of Superpencil is damaged. Install Superpencil again.".into());
    }
    if let Ok(old) = fs::read(&to) {
        if old == new || compare_versions(server_version(&old).as_deref(), ours.as_deref()) == Ordering::Greater {
            return Ok(to);
        }
    }
    let failed = |e: io::Error| format!("The server for AI chats could not be put in {} ({e}).", pen_home.display());
    fs::create_dir_all(pen_home).map_err(failed)?;
    let temp = temp_beside(&to);
    let done = write_new(&temp, &new, 0o644).and_then(|()| patiently(|| fs::rename(&temp, &to)));
    if let Err(e) = done {
        let _ = fs::remove_file(&temp);
        return Err(failed(e));
    }
    Ok(to)
}

/// `name: "pen-editor", version: "2.1.3"` in the built server, minified or not.
fn server_version(code: &[u8]) -> Option<String> {
    let find = Regex::new(r#"\bname:\s*["'`]pen-editor["'`],\s*version:\s*["'`]([^"'`]+)["'`]"#).ok()?;
    Some(find.captures(&String::from_utf8_lossy(code))?[1].to_string())
}

/// 2.10.0 is newer than 2.9.3, 3.0.0 is newer than 3.0.0-beta.1, and anything is newer than no version.
fn compare_versions(a: Option<&str>, b: Option<&str>) -> Ordering {
    let parts = |v: &str| {
        let v = v.split('+').next().unwrap_or_default();
        let (numbers, early) = v.split_once('-').map_or((v, None), |(n, e)| (n, Some(e.to_string())));
        let mut n: Vec<u64> = numbers.split('.').map(|p| p.trim().parse().unwrap_or(0)).collect();
        n.resize(n.len().max(3), 0);
        (n, early)
    };
    let (Some(a), Some(b)) = (a, b) else { return a.is_some().cmp(&b.is_some()) };
    let ((a, a_early), (b, b_early)) = (parts(a), parts(b));
    a.cmp(&b).then_with(|| match (a_early, b_early) {
        (None, None) => Ordering::Equal,
        (None, _) => Ordering::Greater,
        (_, None) => Ordering::Less,
        (Some(a), Some(b)) => a.cmp(&b),
    })
}

// ---------- Node.js ----------

/// The program that runs it: node's command, or None when there is no Node.js 18 or later.
pub fn find_node() -> Option<String> {
    if works("node".as_ref()) {
        return Some("node".into());
    }
    // An app started from the dock does not get the terminal's PATH, and one started before Node was installed has the old PATH.
    let home = dirs::home_dir().unwrap_or_default();
    usual_places(&home, &|name| std::env::var_os(name)).into_iter().find(|p| p.is_file() && works(p)).map(|p| p.to_string_lossy().into_owned())
}

/// Where installers and version managers put node, most likely first.
fn usual_places(home: &Path, env: &dyn Fn(&str) -> Option<OsString>) -> Vec<PathBuf> {
    let at = |name: &str, rest: &str| env(name).filter(|v| !v.is_empty()).map(|v| PathBuf::from(v).join(rest));
    if cfg!(windows) {
        let mut all: Vec<PathBuf> = [
            at("ProgramFiles", "nodejs/node.exe"),
            at("ProgramW6432", "nodejs/node.exe"),
            at("LOCALAPPDATA", "Programs/nodejs/node.exe"),
            at("NVM_SYMLINK", "node.exe"),
            at("VOLTA_HOME", "bin/node.exe"),
            at("LOCALAPPDATA", "Volta/bin/node.exe"),
            at("APPDATA", "fnm/aliases/default/node.exe"),
            at("LOCALAPPDATA", "mise/shims/node.exe"),
        ]
        .into_iter()
        .flatten()
        .collect();
        all.push(home.join("scoop/apps/nodejs/current/node.exe"));
        all.push(home.join("scoop/apps/nodejs-lts/current/node.exe"));
        return all;
    }
    let mut all: Vec<PathBuf> = ["/opt/homebrew/bin/node", "/usr/local/bin/node", "/usr/bin/node", "/opt/local/bin/node", "/snap/bin/node"].map(PathBuf::from).into();
    all.extend(at("VOLTA_HOME", "bin/node"));
    for rest in [
        ".volta/bin/node",
        ".local/share/mise/shims/node",
        ".asdf/shims/node",
        "Library/Application Support/fnm/aliases/default/bin/node",
        ".local/share/fnm/aliases/default/bin/node",
        ".local/bin/node",
        "n/bin/node",
    ] {
        all.push(home.join(rest));
    }
    // nvm has no "current" folder: the newest version it installed.
    let nvm = at("NVM_DIR", "versions/node").unwrap_or_else(|| home.join(".nvm/versions/node"));
    let mut versions: Vec<String> = fs::read_dir(&nvm).into_iter().flatten().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect();
    versions.sort_by(|a, b| compare_versions(Some(b.trim_start_matches('v')), Some(a.trim_start_matches('v'))));
    all.extend(versions.iter().map(|v| nvm.join(v).join("bin/node")));
    all
}

/// It starts, and it is version 18 or later.
fn works(node: &Path) -> bool {
    let mut command = Command::new(node);
    command.arg("--version").stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    let Ok(mut child) = command.spawn() else { return false };
    let started = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                let mut said = String::new();
                let read = child.stdout.take().is_some_and(|mut out| out.read_to_string(&mut said).is_ok());
                return read && status.success() && recent_enough(&said);
            }
            Ok(None) if started.elapsed() < Duration::from_secs(8) => std::thread::sleep(Duration::from_millis(10)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return false;
            }
        }
    }
}

fn recent_enough(version: &str) -> bool {
    version.trim().strip_prefix('v').and_then(|v| v.split('.').next()?.parse::<u32>().ok()).is_some_and(|major| major >= 18)
}

/// The Claude app is not started from a terminal, so on macOS and Linux it needs node's full path.
fn node_for_an_app(node: &str) -> String {
    if cfg!(windows) || node.contains('/') {
        return node.into();
    }
    let path = std::env::var_os("PATH").unwrap_or_default();
    let mut all: Vec<PathBuf> = std::env::split_paths(&path)
        // fnm makes one of these folders for each terminal and removes it again.
        .filter(|d| d.is_absolute() && !d.to_string_lossy().contains("fnm_multishells"))
        .map(|d| d.join("node"))
        .collect();
    all.extend(usual_places(&dirs::home_dir().unwrap_or_default(), &|name| std::env::var_os(name)));
    all.into_iter().find(|p| p.is_file() && works(p)).map_or_else(|| node.into(), |p| p.to_string_lossy().into_owned())
}

// ---------- state and connecting ----------

/// AppState.chats: { node, claudeCode, claudeDesktop, codex }.
pub fn state(places: &Places, node: Option<&str>) -> Value {
    let server = places.pen_home.join("mcp.cjs");
    let there = server.is_file();
    let word = |installed: bool, connected: bool| match (connected && there, installed) {
        (true, _) => "connected",
        (_, true) => "available",
        _ => "missing",
    };
    let in_json = |file: &Path| read_text(file).ok().flatten().and_then(|t| json_entry(&t)).is_some_and(|e| starts(&e, &server));
    let folder_of = |file: &Path| file.parent().is_some_and(Path::is_dir);
    let toml = places.codex_home.join("config.toml");
    json!({
        "node": node.is_some(),
        "claudeCode": word(places.claude_code_config.is_file() || folder_of(&places.claude_code_settings), in_json(&places.claude_code_config)),
        "claudeDesktop": word(places.claude_desktop_config.is_some(), places.claude_desktop_config.as_deref().is_some_and(in_json)),
        "codex": word(places.codex_home.is_dir(), read_text(&toml).ok().flatten().and_then(|t| toml_entry(&t)).is_some_and(|e| starts(&e, &server))),
    })
}

/// `to`: "claude-code" | "claude-desktop" | "codex". A sentence that says what to do next (start a new chat...).
/// Takes about five seconds for the two Claudes: it looks whether an open chat put its old settings back.
pub fn connect(to: &str, places: &Places, node: Option<&str>) -> Result<String, String> {
    connect_and_look(to, places, node, &LOOK_AGAIN)
}

/// `connect` with its own waiting times (tests do not want to wait).
pub fn connect_and_look(to: &str, places: &Places, node: Option<&str>, look_again: &[Duration]) -> Result<String, String> {
    if !matches!(to, "claude-code" | "claude-desktop" | "codex") {
        return Err(format!("Superpencil does not know the chat \"{to}\"."));
    }
    let node = node.ok_or(NO_NODE)?;
    let server = places.pen_home.join("mcp.cjs");
    if !server.is_file() {
        return Err(format!("The server for AI chats is not in {}. Close Superpencil, open it again and try once more.", places.pen_home.display()));
    }
    let script = server.to_string_lossy().into_owned();
    match to {
        "claude-code" => {
            register(&places.claude_code_config, &json!({ "type": "stdio", "command": node, "args": [script], "env": {} }), look_again)?;
            let hook = match install_hook(&places.claude_code_settings, node, &script) {
                Ok(()) => "Comments and AI Pen requests you send go along with your next message.".to_string(),
                Err(why) => format!("Comments and AI Pen requests will not go along by themselves: {why}"),
            };
            Ok(format!("Claude Code is connected. Start a new chat to use it. {hook}"))
        }
        "claude-desktop" => {
            let file = places.claude_desktop_config.as_deref().ok_or("The Claude app was not found on this computer. Install it, open it once, then try again.")?;
            register(file, &json!({ "command": node_for_an_app(node), "args": [script] }), look_again)?;
            Ok("The Claude app is connected. Quit it completely and open it again to use Superpencil there.".into())
        }
        _ => {
            let file = places.codex_home.join("config.toml");
            update(&file, |text| {
                let entry = toml_entry(text);
                if entry.is_some_and(|e| e["command"] == node && e["args"] == json!([script])) {
                    return Ok(None);
                }
                let q = |v: &str| Value::from(v).to_string();
                // JSON strings are valid TOML strings (same escapes), which keeps Windows paths safe.
                let block = format!("[mcp_servers.{NAME}]\ncommand = {}\nargs = [{}]\n", q(node), q(&script));
                toml_with(text, &block).map(Some)
            })
            .map_err(|why| not_changed(&file, &why))?;
            Ok("Codex is connected. Start a new Codex chat to use it.".into())
        }
    }
}

fn not_changed(file: &Path, why: &str) -> String {
    format!("Superpencil could not be added to {}: {why}.", file.display())
}

/// Whether this entry starts Superpencil's server, with whatever program.
fn starts(entry: &Value, server: &Path) -> bool {
    let same = |a: &str| crate::files::path_key(Path::new(a)) == crate::files::path_key(server);
    entry["args"].as_array().is_some_and(|a| a.iter().any(|v| v.as_str().is_some_and(same)))
}

/// Writes the entry and makes sure it stays: looks again a few times, and writes it again if it went.
fn register(file: &Path, entry: &Value, look_again: &[Duration]) -> Result<(), String> {
    let there = |text: &str| json_entry(text).is_some_and(|e| e["command"] == entry["command"] && e["args"] == entry["args"]);
    let is_registered = || read_text(file).ok().flatten().is_some_and(|t| there(&t));
    let write = || update(file, |text| if there(text) { Ok(None) } else { json_with(text, entry).map(Some) }).map_err(|why| not_changed(file, &why));
    write()?;
    for wait in look_again {
        std::thread::sleep(*wait);
        write()?;
    }
    // Not straight after a write of our own, which would always look fine.
    std::thread::sleep(look_again.last().copied().unwrap_or_default());
    if is_registered() {
        return Ok(());
    }
    Err(not_changed(file, "another program keeps overwriting it. Close your Claude chats and try again"))
}

/// A UserPromptSubmit hook that runs the server in hook mode: whenever the user sends Claude a message, waiting AI Pen
/// requests and comments are added to it. The entry is never there twice.
fn install_hook(file: &Path, node: &str, script: &str) -> Result<(), String> {
    let script = script.replace('\\', "/");
    let program = if cfg!(windows) {
        // Read by Git Bash or by PowerShell, where a quoted program would only be a text. The installer's folder has a
        // space, but it is on the PATH of every chat that is started from now on.
        if node.contains(' ') { "node".into() } else { node.replace('\\', "/") }
    } else if node.contains(' ') {
        format!("\"{node}\"")
    } else {
        node.to_string()
    };
    let command = format!("{program} \"{script}\" {HOOK_FLAG}");
    update(file, |text| {
        let mut settings: Value = if text.trim().is_empty() { json!({}) } else { serde_json::from_str(text).map_err(|_| NOT_JSON)? };
        let odd = "its hooks are not written the way Claude Code writes them, so it was left alone";
        let hooks = settings.as_object_mut().ok_or(NOT_SETTINGS)?.entry("hooks").or_insert_with(|| json!({}));
        let list = hooks.as_object_mut().ok_or(odd)?.entry("UserPromptSubmit").or_insert_with(|| json!([])).as_array_mut().ok_or(odd)?;
        let (mut found, mut changed) = (false, false);
        for h in list.iter_mut().filter_map(|m| m.get_mut("hooks")?.as_array_mut()).flatten() {
            let Some(c) = h.get_mut("command").filter(|c| c.as_str().is_some_and(|c| c.contains(HOOK_FLAG))) else { continue };
            found = true;
            if *c != command.as_str() {
                *c = command.as_str().into();
                changed = true;
            }
        }
        if !found {
            list.push(json!({ "hooks": [{ "type": "command", "command": command, "timeout": 15 }] }));
        }
        if found && !changed {
            return Ok(None);
        }
        Ok(Some(serde_json::to_string_pretty(&settings).map_err(|e| e.to_string())? + "\n"))
    })
    .map_err(|why| format!("{} could not be changed, {why}.", file.display()))
}

// ---------- changing a settings file ----------

/// The text without a byte order mark; None when the file is not there. The error is the end of a sentence.
fn read_text(file: &Path) -> Result<Option<String>, String> {
    let bytes = match patiently(|| fs::read(file)) {
        Ok(b) => b,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(format!("it could not be read ({e})")),
    };
    let text = String::from_utf8(bytes).map_err(|_| "it is not readable text, so it was left alone")?;
    Ok(Some(text.strip_prefix('\u{feff}').map(str::to_string).unwrap_or(text)))
}

/// Changes the file with `edit` (None: nothing to change). The previous one is kept as `<file>.superpencil.bak`, and the
/// new one is written beside it and moved into place, so nobody ever reads half a file.
fn update(file: &Path, edit: impl Fn(&str) -> Result<Option<String>, String>) -> Result<(), String> {
    let failed = |e: io::Error| format!("it could not be written ({e})");
    // Through a link (dotfiles kept elsewhere), so the link itself is not replaced by a plain file.
    let real = match fs::symlink_metadata(file) {
        Ok(m) if m.is_symlink() => fs::canonicalize(file).map_err(|_| "it is a link to a file that is not there, so it was left alone")?,
        _ => file.to_path_buf(),
    };
    for _ in 0..5 {
        let old = read_text(&real)?;
        let Some(new) = edit(old.as_deref().unwrap_or_default())? else { return Ok(()) };
        if fs::metadata(&real).is_ok_and(|m| m.permissions().readonly()) {
            return Err("it is read-only, so it was left alone".into());
        }
        if let Some(dir) = real.parent() {
            fs::create_dir_all(dir).map_err(failed)?;
        }
        // It can hold sign-in details: readable by this user only, or as it was.
        let mode = mode_of(&real).unwrap_or(0o600);
        let temp = temp_beside(&real);
        let done = write_new(&temp, new.as_bytes(), mode).and_then(|()| {
            // A chat saved it in the meantime: start again from what it wrote.
            if read_text(&real).ok() != Some(old.clone()) {
                return Ok(false);
            }
            if old.is_some() {
                let bak = with_end(&real, ".superpencil.bak");
                let copy = temp_beside(&bak);
                write_new(&copy, &fs::read(&real)?, mode).and_then(|()| patiently(|| fs::rename(&copy, &bak))).inspect_err(|_| {
                    let _ = fs::remove_file(&copy);
                })?;
            }
            patiently(|| fs::rename(&temp, &real)).map(|()| true)
        });
        if !matches!(done, Ok(true)) {
            let _ = fs::remove_file(&temp);
        }
        if done.map_err(failed)? {
            return Ok(());
        }
    }
    Err("another program keeps writing it. Close your AI chats and try again".into())
}

fn with_end(file: &Path, end: &str) -> PathBuf {
    let mut name = file.as_os_str().to_os_string();
    name.push(end);
    name.into()
}

fn temp_beside(file: &Path) -> PathBuf {
    static COUNT: AtomicU32 = AtomicU32::new(0);
    with_end(file, &format!(".superpencil-{}-{}.tmp", std::process::id(), COUNT.fetch_add(1, Atomic::Relaxed)))
}

#[cfg(unix)]
fn mode_of(file: &Path) -> Option<u32> {
    use std::os::unix::fs::PermissionsExt;
    fs::metadata(file).ok().map(|m| m.permissions().mode() & 0o777)
}
#[cfg(not(unix))]
fn mode_of(_: &Path) -> Option<u32> {
    None
}

/// A whole new file with this mode from its first byte on (`mode` counts on macOS and Linux only).
fn write_new(file: &Path, data: &[u8], mode: u32) -> io::Result<()> {
    // A leftover of a program that crashed and had the same number.
    let _ = fs::remove_file(file);
    let mut how = fs::OpenOptions::new();
    how.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
        let mut f = how.mode(mode).open(file)?;
        f.set_permissions(fs::Permissions::from_mode(mode))?;
        f.write_all(data)?;
        f.sync_all()
    }
    #[cfg(not(unix))]
    {
        let _ = mode;
        let mut f = how.open(file)?;
        f.write_all(data)?;
        f.sync_all()
    }
}

// ---------- JSON, changed as text ----------
// Reading ~/.claude.json and writing it out again would change more than the entry (numbers, half characters in old
// prompts), so the entry is put into the text.

const NOT_JSON: &str = "it is not valid JSON, so it was left alone";
const NOT_SETTINGS: &str = "it does not hold a settings object, so it was left alone";
const NOT_SERVERS: &str = "its \"mcpServers\" is not a list of servers, so it was left alone";

struct Member {
    key: String,
    value: Range<usize>,
}

/// The members of the object that starts at `open`, and where its `}` is. The text is valid JSON.
fn members(text: &str, open: usize) -> (Vec<Member>, usize) {
    let b = text.as_bytes();
    let space = |mut i: usize| {
        while b[i].is_ascii_whitespace() || b[i] == b',' || b[i] == b':' {
            i += 1;
        }
        i
    };
    let string = |mut i: usize| {
        i += 1;
        while b[i] != b'"' {
            i += if b[i] == b'\\' { 2 } else { 1 };
        }
        i + 1
    };
    let (mut all, mut i) = (Vec::new(), space(open + 1));
    while b[i] != b'}' {
        let end = string(i);
        let key = serde_json::from_str(&text[i..end]).unwrap_or_default();
        let from = space(end);
        i = from;
        let mut depth = 0;
        loop {
            match b[i] {
                b'"' => i = string(i),
                b'{' | b'[' => (depth, i) = (depth + 1, i + 1),
                b'}' | b']' if depth > 0 => (depth, i) = (depth - 1, i + 1),
                b',' | b'}' if depth == 0 => break,
                _ => i += 1,
            }
        }
        let value = from..from + text[from..i].trim_end().len();
        all.push(Member { key, value });
        i = space(i);
    }
    (all, i)
}

/// Where the settings object starts. The error is the end of a sentence.
fn settings_object(text: &str) -> Result<usize, String> {
    serde_json::from_str::<IgnoredAny>(text).map_err(|_| NOT_JSON)?;
    text.find(|c: char| !c.is_ascii_whitespace()).filter(|i| text[*i..].starts_with('{')).ok_or_else(|| NOT_SETTINGS.into())
}

/// The last one counts when a key is there twice, as in JavaScript.
fn member(text: &str, open: usize, key: &str) -> Option<Range<usize>> {
    members(text, open).0.into_iter().rev().find(|m| m.key == key).map(|m| m.value)
}

/// Superpencil's entry under "mcpServers".
fn json_entry(text: &str) -> Option<Value> {
    let servers = member(text, settings_object(text).ok()?, "mcpServers").filter(|v| text[v.start..].starts_with('{'))?;
    serde_json::from_str(&text[member(text, servers.start, NAME)?]).ok()
}

/// The same text with Superpencil's entry added under "mcpServers", or replaced.
fn json_with(text: &str, entry: &Value) -> Result<String, String> {
    if text.trim().is_empty() {
        return Ok(format!("{:#}\n", json!({ "mcpServers": { NAME: entry } })));
    }
    let top = settings_object(text)?;
    let Some(servers) = member(text, top, "mcpServers") else { return Ok(insert(text, top, 1, "mcpServers", &json!({ NAME: entry }))) };
    if !text[servers.start..].starts_with('{') {
        return Err(NOT_SERVERS.into());
    }
    Ok(match member(text, servers.start, NAME) {
        Some(old) => format!("{}{}{}", &text[..old.start], written(text, 2, entry), &text[old.end..]),
        None => insert(text, servers.start, 2, NAME, entry),
    })
}

/// Adds a member at the end of the object at `open`, which is `depth` levels deep.
fn insert(text: &str, open: usize, depth: usize, key: &str, value: &Value) -> String {
    let (all, close) = members(text, open);
    let (unit, line) = style(text);
    let start = if line.is_empty() { String::new() } else { format!("{line}{}", unit.repeat(depth)) };
    let new = format!("{start}{}:{}{}", Value::from(key), if line.is_empty() { "" } else { " " }, written(text, depth, value));
    match all.last() {
        Some(last) => format!("{},{new}{}", &text[..last.value.end], &text[last.value.end..]),
        None => {
            let end = if line.is_empty() { String::new() } else { format!("{line}{}", unit.repeat(depth - 1)) };
            format!("{}{new}{end}{}", &text[..open + 1], &text[close..])
        }
    }
}

/// How the file is written: its indent and its line ending, both empty when everything is on one line.
fn style(text: &str) -> (&str, &str) {
    let line = if text.contains("\r\n") {
        "\r\n"
    } else if text.trim().contains('\n') {
        "\n"
    } else {
        return ("", "");
    };
    let first = text.split_once('{').and_then(|(_, rest)| rest.split_once('\n')).map_or("", |(_, rest)| rest);
    let unit = &first[..first.len() - first.trim_start_matches([' ', '\t']).len()];
    (if unit.is_empty() || unit.len() > 8 { "  " } else { unit }, line)
}

/// A value the way the rest of the file is written.
fn written(text: &str, depth: usize, value: &Value) -> String {
    let (unit, line) = style(text);
    if line.is_empty() {
        return value.to_string();
    }
    let pretty = format!("{value:#}");
    let mut lines = pretty.lines();
    let mut out = lines.next().unwrap_or_default().to_string();
    for l in lines {
        let inner = l.trim_start_matches(' ');
        out += line;
        out += &unit.repeat(depth + (l.len() - inner.len()) / 2);
        out += inner;
    }
    out
}

// ---------- TOML, changed as text ----------

struct Statement {
    /// The whole lines it is on.
    lines: Range<usize>,
    kind: Kind,
}
enum Kind {
    /// An empty line or a comment.
    Nothing,
    /// `[a.b]`, or `[[a.b]]` when `many`.
    Table { key: Vec<String>, many: bool },
    /// `c.d = value`
    Pair { key: Vec<String>, value: Range<usize> },
}

const NOT_TOML: &str = "it is damaged (not valid TOML), so it was left alone";

/// The text's statements in order; None when it is not TOML. Values are not checked beyond their quotes and brackets.
fn statements(text: &str) -> Option<Vec<Statement>> {
    let b = text.as_bytes();
    let space = |mut i: usize| {
        while matches!(b.get(i), Some(b' ' | b'\t' | b'\r')) {
            i += 1;
        }
        i
    };
    let line_end = |i: usize| text[i..].find('\n').map_or(text.len(), |n| i + n + 1);
    let (mut all, mut i) = (Vec::new(), 0);
    while i < b.len() {
        let start = i;
        i = space(i);
        let kind = match b.get(i) {
            None | Some(b'\n' | b'#') => Kind::Nothing,
            Some(b'[') => {
                let many = b.get(i + 1) == Some(&b'[');
                let (key, end) = toml_key(text, i + 1 + many as usize)?;
                i = end + 1 + many as usize;
                text.get(end..i).filter(|c| *c == if many { "]]" } else { "]" })?;
                Kind::Table { key, many }
            }
            Some(_) => {
                let (key, end) = toml_key(text, i)?;
                if b.get(end) != Some(&b'=') {
                    return None;
                }
                let from = space(end + 1);
                i = value_end(b, from)?;
                if i == from {
                    return None;
                }
                Kind::Pair { key, value: from..i }
            }
        };
        i = space(i);
        if !matches!(b.get(i), None | Some(b'\n' | b'#')) {
            return None;
        }
        i = line_end(i);
        all.push(Statement { lines: start..i, kind });
    }
    Some(all)
}

/// `a."b c".d` from `i`, and the first place after it that is not a space.
fn toml_key(text: &str, mut i: usize) -> Option<(Vec<String>, usize)> {
    let b = text.as_bytes();
    let space = |mut i: usize| {
        while matches!(b.get(i), Some(b' ' | b'\t')) {
            i += 1;
        }
        i
    };
    let mut key = Vec::new();
    loop {
        i = space(i);
        let from = i;
        if matches!(b.get(i), Some(b'"' | b'\'')) {
            i = string_end(b, i)?;
            key.push(toml_string(&text[from..i])?);
        } else {
            while b.get(i).is_some_and(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-')) {
                i += 1;
            }
            if i == from {
                return None;
            }
            key.push(text[from..i].to_string());
        }
        i = space(i);
        if b.get(i) != Some(&b'.') {
            return Some((key, i));
        }
        i += 1;
    }
}

/// Behind the string that starts at `i`, one-line or `"""` / `'''`.
fn string_end(b: &[u8], mut i: usize) -> Option<usize> {
    let quote = b[i];
    let long = b[i..].starts_with(&[quote; 3]);
    i += if long { 3 } else { 1 };
    loop {
        match *b.get(i)? {
            b'\\' if quote == b'"' => i += 2,
            c if c == quote && !long => return Some(i + 1),
            c if c == quote && b[i..].starts_with(&[quote; 3]) => {
                // Up to two quotes may stand right before the closing three.
                while b.get(i + 3) == Some(&quote) {
                    i += 1;
                }
                return Some(i + 3);
            }
            b'\n' if !long => return None,
            _ => i += 1,
        }
    }
}

fn toml_string(quoted: &str) -> Option<String> {
    match quoted.strip_prefix('\'') {
        Some(s) => s.strip_suffix('\'').map(str::to_string),
        None => serde_json::from_str(quoted).ok(),
    }
}

/// Behind the value that starts at `i`: the end of its line, or further when a bracket or a long string is open.
fn value_end(b: &[u8], mut i: usize) -> Option<usize> {
    let mut depth = 0usize;
    loop {
        match b.get(i) {
            None if depth == 0 => return Some(i),
            None => return None,
            Some(b'\n' | b'#') if depth == 0 => return Some(i),
            Some(b'#') => {
                while b.get(i).is_some_and(|c| *c != b'\n') {
                    i += 1;
                }
            }
            Some(b'"' | b'\'') => i = string_end(b, i)?,
            Some(b'[' | b'{') => (depth, i) = (depth + 1, i + 1),
            Some(b']' | b'}') => (depth, i) = (depth.checked_sub(1)?, i + 1),
            Some(_) => i += 1,
        }
    }
}

fn is_ours(key: &[String]) -> bool {
    key.len() > 1 && key[0] == "mcp_servers" && key[1] == NAME
}

/// { command, args } of Superpencil's table; None when there is none or it is switched off.
fn toml_entry(text: &str) -> Option<Value> {
    let (mut table, mut entry) = (Vec::new(), json!({}));
    for s in statements(text)? {
        match s.kind {
            Kind::Table { key, .. } => table = key,
            Kind::Pair { key, value } => {
                let full = [table.as_slice(), &key].concat();
                let value = &text[value];
                match full.get(2).map(String::as_str) {
                    _ if !is_ours(&full) || full.len() != 3 => {}
                    Some("command") => entry["command"] = toml_strings(value).into_iter().next().into(),
                    Some("args") => entry["args"] = toml_strings(value).into(),
                    Some("enabled") if value.trim() == "false" => return None,
                    _ => {}
                }
            }
            Kind::Nothing => {}
        }
    }
    entry.get("args").is_some().then_some(entry)
}

/// The strings in a value.
fn toml_strings(value: &str) -> Vec<String> {
    let (b, mut i, mut all) = (value.as_bytes(), 0, Vec::new());
    while i < b.len() {
        if matches!(b[i], b'"' | b'\'') {
            let Some(end) = string_end(b, i) else { break };
            all.extend(toml_string(&value[i..end]));
            i = end;
        } else {
            i += 1;
        }
    }
    all
}

/// The same text without Superpencil's table and its sub-tables ([name], [name.env], ...), and with `block` at the end.
fn toml_with(text: &str, block: &str) -> Result<String, String> {
    let (mut table, mut out, mut held) = (Vec::new(), String::new(), String::new());
    let mut dropping = false;
    for s in statements(text).ok_or(NOT_TOML)? {
        let lines = &text[s.lines];
        let full = match s.kind {
            Kind::Nothing => {
                // Between our table and the next one: it probably belongs to the next one.
                (if dropping { &mut held } else { &mut out }).push_str(lines);
                continue;
            }
            Kind::Table { key, many } => {
                table = key;
                if many && table == ["mcp_servers"] {
                    return Err("its \"mcp_servers\" is a list, so it was left alone".into());
                }
                table.clone()
            }
            Kind::Pair { key, .. } => [table.as_slice(), &key].concat(),
        };
        if full == ["mcp_servers"] && !lines.trim_start().starts_with('[') {
            return Err("its \"mcp_servers\" is written on one line, so it was left alone. Write it as [mcp_servers.name] tables, then try again".into());
        }
        dropping = is_ours(&full);
        if !dropping {
            // One empty line where the table was, not two.
            let gap = out.is_empty() || out.ends_with("\n\n") || out.ends_with("\n\r\n");
            out.push_str(if gap { held.trim_start_matches(['\r', '\n']) } else { &held });
            out.push_str(lines);
        }
        held.clear();
    }
    out.push_str(&held);
    let line = if text.contains("\r\n") { "\r\n" } else { "\n" };
    let before = out.trim_end();
    Ok(format!("{before}{}{}", if before.is_empty() { "" } else { line }.repeat(2), block.replace('\n', line)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn versions_are_compared_by_number() {
        let c = |a, b| compare_versions(Some(a), Some(b));
        assert_eq!(c("2.10.0", "2.9.3"), Ordering::Greater);
        assert_eq!(c("2.1", "2.1.0"), Ordering::Equal);
        assert_eq!(c("3.0.0-beta.1", "3.0.0"), Ordering::Less);
        assert_eq!(compare_versions(None, Some("0.1.0")), Ordering::Less);
    }

    #[test]
    fn finds_the_version_in_minified_code_too() {
        assert_eq!(server_version(br#"new McpServer({ name: "pen-editor", version: "2.1.3" },"#).as_deref(), Some("2.1.3"));
        assert_eq!(server_version(br#"new X({name:"pen-editor",version:"2.2.0"},{"#).as_deref(), Some("2.2.0"));
        assert_eq!(server_version(b"name: \"other\", version: \"9.0.0\""), None);
    }

    #[test]
    fn node_has_to_be_18_or_later() {
        assert!(recent_enough("v18.0.0\n") && recent_enough("v24.24.0"));
        assert!(!recent_enough("v16.20.2") && !recent_enough("") && !recent_enough("Welcome"));
    }

    #[test]
    fn looks_for_node_where_installers_put_it() {
        let home = tempfile::tempdir().unwrap();
        if cfg!(windows) {
            let all = usual_places(home.path(), &|n| (n == "ProgramFiles").then(|| "C:\\Program Files".into()));
            assert_eq!(all[0], Path::new("C:\\Program Files\\nodejs\\node.exe"));
        } else {
            for v in ["v9.0.0", "v20.1.0", "v18.2.0"] {
                fs::create_dir_all(home.path().join(".nvm/versions/node").join(v)).unwrap();
            }
            let all = usual_places(home.path(), &|_| None);
            let nvm: Vec<_> = all.iter().filter(|p| p.to_string_lossy().contains(".nvm")).collect();
            assert!(nvm.len() == 3 && nvm[0].ends_with("v20.1.0/bin/node") && nvm[2].ends_with("v9.0.0/bin/node"));
        }
    }
}
