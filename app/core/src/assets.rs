//! Files beside a design: pictures, shaders, scripts, libraries; and exported pictures. Counterpart of
//! extension/copyAssets.ts, extension/exportFolder.ts and the asset parts of extension.ts and bridge.ts.
use crate::files::{fold, in_use, is_design, normal, path_key, patiently, plain, replace_file, save_whole, write_new, NotSaved, ANY_CASE};
use regex::Regex;
use serde_json::{json, Map, Value};
use std::collections::{HashMap, VecDeque};
use std::fs;
use std::io::{self, ErrorKind, Read};
use std::path::{Component, Path, PathBuf};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

const MAX_DESIGNS: usize = 300;
/// A design in Documents or on the desktop has everything there below it: looking for others stops after this.
const LOOK_FOR: Duration = Duration::from_secs(3);
const RECENT: Duration = Duration::from_secs(10);

/// The folder whose files a design may show: the nearest folder above it with a project in it (.git, package.json,
/// default.project.json, *.code-workspace), at most 6 up and never the home folder, a drive or anything above; else its own.
pub fn asset_root(design: &Path) -> PathBuf {
    root_below(design, dirs::home_dir().as_deref())
}

fn root_below(design: &Path, home: Option<&Path>) -> PathBuf {
    let design = normal(design);
    let own = design.parent().unwrap_or(&design).to_path_buf();
    let homes: Vec<PathBuf> = home.into_iter().flat_map(|h| [normal(h), fs::canonicalize(h).map_or(normal(h), |r| plain(&r))]).collect();
    for dir in own.ancestors().take(7) {
        let too_far = dir.parent().is_none()
            || homes.iter().any(|h| inside(dir, h).is_some())
            || cfg!(unix) && dir.parent().is_some_and(|p| p == Path::new("/Volumes") || p == Path::new("/mnt"));
        if too_far {
            break;
        }
        if has_project(dir) {
            return dir.to_path_buf();
        }
        // Nothing in a folder with a dot is shown to designs outside it, so one inside it stays in there too.
        if dir.file_name().is_some_and(|n| n.to_string_lossy().starts_with('.')) {
            break;
        }
    }
    own
}

fn has_project(dir: &Path) -> bool {
    [".git", "package.json", "default.project.json"].iter().any(|n| dir.join(n).exists())
        || fs::read_dir(dir).is_ok_and(|mut all| all.any(|e| e.is_ok_and(|e| e.file_name().to_string_lossy().to_lowercase().ends_with(".code-workspace"))))
}

/// A file the page asks for (absolute path), if it is inside `root` (links followed) and of a type a design uses: its
/// path and MIME type.
pub fn servable(root: &Path, file: &Path) -> Option<(PathBuf, &'static str)> {
    if !file.is_absolute() || !root.is_absolute() {
        return None;
    }
    // By its text first: Windows signs in to whatever server a path names, so a path elsewhere is not even looked at.
    let (root, file) = (fold(&plain(root)), fold(&plain(file)));
    let shown = |rel: Vec<String>| (!rel.is_empty() && rel.iter().all(|p| may_show(p))).then(|| mime_of(rel.last()?)).flatten();
    shown(inside(&root, &file)?)?;
    // Then where it really is, with links followed and short Windows names (GIT~1) written out.
    let root = plain(&fs::canonicalize(root).ok()?);
    let file = plain(&fs::canonicalize(file).ok()?);
    let mime = shown(inside(&root, &file)?)?;
    fs::metadata(&file).ok()?.is_file().then_some((file, mime))
}

/// Not a hidden file or folder, not a package's files, and on Windows no other data stream or device.
fn may_show(name: &str) -> bool {
    !name.starts_with('.') && !name.eq_ignore_ascii_case("node_modules") && (!cfg!(windows) || windows_name(name))
}

/// A name that Windows takes as it is: no stream or drive (:), nothing it would cut off, no device.
fn windows_name(name: &str) -> bool {
    !name.contains([':', '*', '?', '"', '<', '>', '|', '\\', '/']) && !name.contains(|c: char| c.is_ascii_control()) && !name.ends_with(['.', ' ']) && !RESERVED.is_match(name)
}

fn mime_of(name: &str) -> Option<&'static str> {
    Some(match name.rsplit_once('.')?.1.to_ascii_lowercase().as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "svg" => "image/svg+xml",
        "bmp" => "image/bmp",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        "mov" => "video/quicktime",
        "js" => "text/javascript",
        "glsl" | "frag" | "vert" => "text/plain",
        "json" | "spen" | "pen" => "application/json",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "ttf" => "font/ttf",
        "otf" => "font/otf",
        _ => return None,
    })
}

/// The names that lead from `root` to `file` (none when they are the same), or None when it is not in there. By the text only.
fn inside(root: &Path, file: &Path) -> Option<Vec<String>> {
    let mut at = file.components();
    for want in root.components() {
        let have = at.next()?;
        let same = have == want || ANY_CASE && have.as_os_str().to_string_lossy().to_lowercase() == want.as_os_str().to_string_lossy().to_lowercase();
        if !same {
            return None;
        }
    }
    at.map(|c| match c {
        Component::Normal(n) => n.to_str().map(String::from),
        _ => None,
    })
    .collect()
}

/// Where a name given relative to the design goes, or None when that is not in its folder.
fn beside(design: &Path, rel: &str) -> Option<PathBuf> {
    let design = normal(design);
    let mut at = design.parent()?.to_path_buf();
    if rel.starts_with('/') || rel.ends_with('/') {
        return None;
    }
    let mut any = false;
    for name in rel.split('/').filter(|n| !n.is_empty() && *n != ".") {
        if name == ".." || name.contains('\0') || cfg!(windows) && !windows_name(name) {
            return None;
        }
        at.push(name);
        any = true;
    }
    any.then_some(at)
}

/// Whether links on the way leave the design's project. A file that is not there yet counts by the folder it would be in.
fn stays(design: &Path, target: &Path) -> bool {
    let Ok(root) = fs::canonicalize(asset_root(design)) else { return false };
    // A link to nothing: writing would make the file it names.
    let there = target.ancestors().find(|p| fs::symlink_metadata(p).is_ok());
    there.and_then(|p| fs::canonicalize(p).ok()).is_some_and(|real| inside(&plain(&root), &plain(&real)).is_some())
}

/// 'writeFile': rel is inside the design's folder, no "..".
pub fn write_beside(design: &Path, rel: &str, data: &[u8]) -> Result<(), String> {
    let rel = rel.replace('\\', "/");
    let target = beside(design, &rel).filter(|t| !rel.contains("..") && stays(design, t));
    save_whole(&target.ok_or("this file name is not allowed")?, data)
}

/// 'copyAssets' (copyAssets.ts): { map, copied }.
pub fn copy_assets(source_dir: &Path, target_dir: &Path, paths: &[String]) -> Value {
    let (from, to) = (normal(source_dir), normal(target_dir));
    let mut map = Map::new();
    let mut copied = 0;
    for rel in paths {
        // One that does not work out keeps its old path.
        if let Ok(Some((url, wrote))) = copy_asset(&from, &to, rel) {
            copied += wrote as u32;
            if url != *rel {
                map.insert(rel.clone(), url.into());
            }
        }
    }
    json!({ "map": map, "copied": copied })
}

/// Copies one file unless the same one is there; its new relative path, and whether anything was written.
fn copy_asset(from: &Path, to: &Path, rel: &str) -> io::Result<Option<(String, bool)>> {
    let src = fold(&from.join(rel));
    // A path in a design must not make Windows sign in to a server of its choosing.
    let drive = |p: &Path| p.components().next().map(|c| c.as_os_str().to_string_lossy().to_lowercase());
    let on_server = src.to_string_lossy().starts_with(r"\\");
    if cfg!(windows) && on_server && drive(&src) != drive(from) || !src.is_file() {
        return Ok(None);
    }
    let Some(name) = src.file_name().and_then(|n| n.to_str()) else { return Ok(None) };
    let mut out = inside(from, &src).unwrap_or_else(|| vec!["images".into(), name.into()]);
    let place = |out: &[String]| out.iter().fold(to.to_path_buf(), |p, n| p.join(n));
    let mut dest = place(&out);
    if path_key(&src) == path_key(&dest) {
        return Ok(None);
    }
    if dest.exists() && !same_content(&src, &dest)? {
        let name = out.pop().unwrap_or_default();
        let (base, ext) = match name.rfind('.') {
            Some(dot) if dot > 0 => name.split_at(dot),
            _ => (&name[..], ""),
        };
        for i in 2.. {
            out.push(format!("{base}-{i}{ext}"));
            dest = place(&out);
            if !dest.exists() || same_content(&src, &dest)? {
                break;
            }
            out.pop();
        }
    }
    let new = !dest.exists();
    if new {
        fs::create_dir_all(dest.parent().unwrap_or(to))?;
        if let Err(e) = fs::copy(&src, &dest) {
            let _ = fs::remove_file(&dest);
            return Err(e);
        }
    }
    Ok(Some((format!("./{}", out.join("/")), new)))
}

fn same_content(a: &Path, b: &Path) -> io::Result<bool> {
    let (mut a, mut b) = (fs::File::open(a)?, fs::File::open(b)?);
    if a.metadata()?.len() != b.metadata()?.len() {
        return Ok(false);
    }
    let (mut x, mut y) = (vec![0; 1 << 16], vec![0; 1 << 16]);
    loop {
        let n = a.read(&mut x)?;
        if n == 0 {
            return Ok(true);
        }
        if b.read_exact(&mut y[..n]).is_err() || x[..n] != y[..n] {
            return Ok(false);
        }
    }
}

/// 'listDesigns': other designs under asset_root as paths relative to this one ("./a.spen", "../kit/b.pen"), at most 300,
/// skipping node_modules, .git and target.
pub fn list_designs(design: &Path) -> Vec<String> {
    let design = normal(design);
    let Some(own) = design.parent() else { return vec![] };
    let root = asset_root(&design);
    let me = path_key(&design);
    let until = Instant::now() + LOOK_FOR;
    let mut found = vec![];
    // Nearest first, so what is left out when there are many is far down.
    let mut todo = VecDeque::from([root]);
    'all: while let Some(dir) = todo.pop_front() {
        let Ok(entries) = fs::read_dir(&dir) else { continue };
        let mut entries: Vec<_> = entries.flatten().collect();
        entries.sort_by_key(|e| e.file_name());
        for e in entries {
            if found.len() >= MAX_DESIGNS || Instant::now() > until {
                break 'all;
            }
            let (name, path) = (e.file_name(), e.path());
            let name = name.to_string_lossy();
            let Ok(kind) = e.file_type() else { continue };
            // Hidden folders too (.git and the like): the page is not given files from there.
            if !may_show(&name) {
                continue;
            }
            // Links are not followed: they can lead round in a circle.
            if kind.is_dir() && !name.eq_ignore_ascii_case("target") {
                todo.push_back(path);
            } else if kind.is_file() && is_design(&path) && path_key(&path) != me {
                found.extend(relative(own, &path));
            }
        }
    }
    found.sort();
    found
}

/// From a folder to a file, both on the same drive: "./a.spen", "../kit/b.pen".
fn relative(from: &Path, file: &Path) -> Option<String> {
    let (up, down) = from.ancestors().enumerate().find_map(|(up, dir)| Some((up, inside(dir, file)?)))?;
    Some(if up == 0 { "./".into() } else { "../".repeat(up) } + &down.join("/"))
}

// ---------- exported pictures ----------

pub enum Wrote {
    Ok(PathBuf),
    Exists,
    /// `stop`: every other file would fail too.
    Error { error: String, stop: bool },
}

static RESERVED: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)^(con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])\s*(\.|$)").unwrap());
static TYPES: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)\.(png|jpg|svg|html|json)$").unwrap());
/// Files written here lately, and whether they were there before.
static MADE: LazyLock<Mutex<HashMap<String, (Instant, bool)>>> = LazyLock::new(Default::default);

/// exportFolder.ts safeParts / placeIn / existingIn / writeExport, with the same refusals.
/// Here: the parts of a relative path ("Icons/Shop@2x.png"), or None when any of it is not a plain, safe name.
pub fn safe_parts(rel: &str) -> Option<Vec<String>> {
    let long = |s: &str, max: usize| s.encode_utf16().count() > max;
    let parts: Vec<String> = rel.split('/').map(String::from).collect();
    let ok = !long(rel, 400) && parts.len() <= 8 && parts.iter().all(|p| !p.is_empty() && !long(p, 200) && windows_name(p));
    ok.then_some(parts)
}

/// Where `rel` goes inside `folder`, or None: a bad name, or a link on the way that could lead somewhere else.
fn place_in(folder: &Path, rel: &str) -> Option<PathBuf> {
    let parts = safe_parts(rel)?;
    if !folder.is_absolute() {
        return None;
    }
    let mut at = normal(folder);
    for p in parts {
        at.push(p);
        match fs::symlink_metadata(&at) {
            Ok(m) if m.is_symlink() => return None,
            _ => {}
        }
    }
    Some(at)
}

/// Which of these files are already in the folder.
pub fn existing_in(folder: &Path, rels: &[String]) -> Vec<String> {
    rels.iter().take(20_000).filter(|r| place_in(folder, r).is_some_and(|at| at.exists())).cloned().collect()
}

pub fn write_export(folder: &Path, rel: &str, data: &[u8], overwrite: bool) -> Wrote {
    let refuse = |error: &str| Wrote::Error { error: error.into(), stop: false };
    if !folder.is_dir() {
        return Wrote::Error { error: "The folder is not there any more. Pick it again.".into(), stop: true };
    }
    let Some(at) = place_in(folder, rel).filter(|_| TYPES.is_match(rel)) else { return refuse("This file name is not allowed.") };
    let old = fs::metadata(&at).ok();
    if old.as_ref().is_some_and(|m| m.is_dir()) {
        return refuse("A folder with this name is in the way.");
    }
    if old.is_some() && !overwrite {
        return Wrote::Exists;
    }
    {
        let mut made = MADE.lock().unwrap_or_else(|e| e.into_inner());
        made.retain(|_, (t, _)| t.elapsed() < RECENT);
        made.insert(path_key(&at), (Instant::now(), old.is_some()));
    }
    if let Err(e) = fs::create_dir_all(at.parent().unwrap_or(folder)) {
        return not_written(e);
    }
    let done = if old.is_some() {
        replace_file(&at, data).map_err(|NotSaved { io, kept }| {
            // A picture can be made again: no copy of it is left lying about.
            let _ = kept.map(fs::remove_file);
            io
        })
    } else {
        // Should the file have appeared since the check, it is not replaced without being asked.
        write_new(&at, data)
    };
    match done {
        Ok(()) => Wrote::Ok(at),
        Err(e) if e.kind() == ErrorKind::AlreadyExists => Wrote::Exists,
        Err(e) => not_written(e),
    }
}

fn not_written(e: io::Error) -> Wrote {
    let (error, stop) = match e.kind() {
        ErrorKind::StorageFull | ErrorKind::QuotaExceeded => ("The disk is full.".into(), true),
        k if k == ErrorKind::PermissionDenied || in_use(&e) => ("The file could not be written: it is open in another program, or the folder is protected.".into(), false),
        _ => (format!("The file could not be written ({e})."), false),
    };
    Wrote::Error { error, stop }
}

/// New: no design can be showing it yet. Replaced: one may, but the rest of the export may still be coming.
#[derive(PartialEq, Debug)]
pub enum Recently { New, Replaced }

/// Written by write_export in the last 10 seconds (the file watcher asks).
pub fn recent_export(file: &Path) -> Option<Recently> {
    let made = MADE.lock().unwrap_or_else(|e| e.into_inner());
    let (t, replaced) = made.get(&path_key(file))?;
    (t.elapsed() < RECENT).then_some(if *replaced { Recently::Replaced } else { Recently::New })
}

// ---------- text files, for AI chats ----------

/// bridge 'readAsset' / 'writeAsset': text files inside the design's folder. Answers as extension/bridge.ts does.
pub fn read_text_asset(design: &Path, rel: &str) -> Result<Value, String> {
    let (rel, target) = text_asset(design, rel)?;
    let bytes = patiently(|| fs::read(&target)).map_err(|e| match e.kind() {
        ErrorKind::NotFound => format!("{rel} does not exist"),
        _ => format!("{rel} could not be read ({e})"),
    })?;
    Ok(json!({ "path": target.to_string_lossy(), "content": String::from_utf8_lossy(&bytes) }))
}

pub fn write_text_asset(design: &Path, rel: &str, content: &str) -> Result<Value, String> {
    let (rel, target) = text_asset(design, rel)?;
    save_whole(&target, content.as_bytes())?;
    Ok(json!({ "path": target.to_string_lossy(), "url": format!("./{rel}") }))
}

fn text_asset(design: &Path, rel: &str) -> Result<(String, PathBuf), String> {
    const OUTSIDE: &str = "asset path must be relative to the .pen file and stay inside its folder";
    const TEXT: [&str; 8] = ["js", "glsl", "frag", "svg", "json", "txt", "css", "md"];
    let rel = rel.replace('\\', "/");
    let rel = rel.strip_prefix("./").unwrap_or(&rel);
    let target = beside(design, rel).ok_or(OUTSIDE)?;
    if !rel.rsplit_once('.').is_some_and(|(_, ext)| TEXT.contains(&&*ext.to_ascii_lowercase())) {
        return Err("only text assets can be read/written: .js .glsl .frag .svg .json .txt .css .md".into());
    }
    if !stays(design, &target) {
        return Err(OUTSIDE.into());
    }
    Ok((rel.to_string(), target))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn touch(p: &Path) {
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, "x").unwrap();
    }

    #[test]
    fn root_is_the_nearest_project_but_never_home_or_above() {
        let t = tempfile::tempdir().unwrap();
        let home = t.path().join("me");
        touch(&home.join("package.json"));
        touch(&home.join("game/default.project.json"));
        touch(&home.join("game/ui/deep/a.spen"));
        touch(&home.join("plain/ui/b.spen"));
        touch(&home.join("c.spen"));
        touch(&home.join("ws/my.code-workspace"));
        let root = |rel: &str| root_below(&home.join(rel), Some(&home));
        assert_eq!(root("game/ui/deep/a.spen"), normal(&home.join("game")));
        assert_eq!(root("plain/ui/b.spen"), normal(&home.join("plain/ui")));
        assert_eq!(root("c.spen"), normal(&home));
        assert_eq!(root("ws/x/d.spen"), normal(&home.join("ws")));
        // Six up is reached, seven is not.
        assert_eq!(root("game/1/2/3/4/5/6/a.spen"), normal(&home.join("game")));
        assert_eq!(root("game/1/2/3/4/5/6/7/a.spen"), normal(&home.join("game/1/2/3/4/5/6/7")));
        // A design in a hidden folder has that folder at most.
        assert_eq!(root("game/.design/x/a.spen"), normal(&home.join("game/.design/x")));
    }

    #[test]
    fn root_of_a_design_on_a_bare_drive_is_its_own_folder() {
        let p = Path::new(if cfg!(windows) { r"C:\a.spen" } else { "/a.spen" });
        assert_eq!(root_below(p, None), p.parent().unwrap());
    }

    #[test]
    fn relative_paths() {
        let base = std::env::temp_dir();
        assert_eq!(relative(&base.join("a"), &base.join("a/b.spen")).unwrap(), "./b.spen");
        assert_eq!(relative(&base.join("a/c"), &base.join("kit/b.pen")).unwrap(), "../../kit/b.pen");
        if cfg!(windows) {
            assert_eq!(relative(Path::new(r"C:\a"), Path::new(r"D:\b.pen")), None);
        }
    }
}
