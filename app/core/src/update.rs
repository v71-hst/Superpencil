//! A newer version of the app itself: found, downloaded and checked here, started by app/desktop/src/app.rs once the user's
//! designs are looked after. Only ever when the user pressed "Update now". The page says which version it showed; where that
//! comes from and what is in it is asked of GitHub again here, so nothing the page says can start another program.
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::time::Duration;

/// Where versions are published, and what every file's address starts with.
pub const LIST: &str = "https://api.github.com/repos/v71-hst/Superpencil/releases?per_page=15";
pub const FILES: &str = "https://github.com/v71-hst/Superpencil/releases/download/";
/// The app is about 12 MB: anything near this is not it.
const MOST: u64 = 300 * 1024 * 1024;

#[derive(Clone, Debug, PartialEq)]
pub struct Found {
    pub version: String,
    pub name: String,
    pub url: String,
    pub size: u64,
    /// In lower-case hex, as GitHub computed it when the file was published.
    pub sha256: String,
}

/// "v3.1.0" and "app-v3.1" as numbers; nothing else, trial versions included, counts as one.
pub fn numbers(v: &str) -> Option<[u64; 3]> {
    let v = v.trim();
    let v = v.strip_prefix("app-").unwrap_or(v);
    let v = v.strip_prefix('v').unwrap_or(v);
    let parts: Vec<&str> = v.split('.').collect();
    if !(2..=3).contains(&parts.len()) || parts.iter().any(|p| p.is_empty() || !p.bytes().all(|b| b.is_ascii_digit())) {
        return None;
    }
    let n = |i: usize| parts.get(i).map_or(Some(0), |p| p.parse().ok());
    Some([n(0)?, n(1)?, n(2)?])
}
pub fn is_newer(a: &str, b: &str) -> bool {
    matches!((numbers(a), numbers(b)), (Some(a), Some(b)) if a > b)
}

fn is_sha256(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit())
}

/// The Windows installer of that version among the published releases.
pub fn installer(releases: &Value, version: &str, files: &str) -> Result<Found, String> {
    let wanted = numbers(version).ok_or("That is not a version.")?;
    let release = |r: &&Value| r["draft"] != true && r["prerelease"] != true && r["tag_name"].as_str().and_then(numbers) == Some(wanted);
    let assets = releases.as_array().into_iter().flatten().filter(release).filter_map(|r| r["assets"].as_array()).flatten();
    let a = assets.into_iter().find(|a| a["name"].as_str().is_some_and(|n| n.ends_with("_x64-setup.exe"))).ok_or("This version has no installer for this computer.")?;
    let (name, url) = (a["name"].as_str().unwrap_or_default(), a["browser_download_url"].as_str().unwrap_or_default());
    let sha256 = a["digest"].as_str().and_then(|d| d.strip_prefix("sha256:")).unwrap_or_default().to_lowercase();
    let size = a["size"].as_u64().unwrap_or(0);
    if name.contains(['/', '\\', ':']) || !url.starts_with(files) || !is_sha256(&sha256) || size == 0 || size > MOST {
        return Err("GitHub’s answer about this version cannot be checked, so it was not downloaded.".into());
    }
    Ok(Found { version: wanted.map(|n| n.to_string()).join("."), name: name.into(), url: url.into(), size, sha256 })
}

fn agent(time: Duration) -> ureq::Agent {
    ureq::Agent::config_builder().tls_config(crate::system_trust()).timeout_global(Some(time)).timeout_connect(Some(Duration::from_secs(20))).user_agent("Superpencil").build().new_agent()
}
fn why(e: ureq::Error) -> String {
    match e {
        ureq::Error::Timeout(_) => "GitHub took too long to answer.".into(),
        ureq::Error::HostNotFound => "GitHub cannot be reached. Is this computer offline?".into(),
        ureq::Error::StatusCode(403 | 429) => "GitHub has had too many questions from this network. Try again in an hour.".into(),
        ureq::Error::StatusCode(n) => format!("GitHub answered {n}."),
        e => format!("GitHub could not be reached ({e})."),
    }
}

pub fn releases(list: &str) -> Result<Value, String> {
    let mut r = agent(Duration::from_secs(30)).get(list).header("Accept", "application/vnd.github+json").call().map_err(why)?;
    let mut body = vec![];
    r.body_mut().as_reader().take(8 * 1024 * 1024).read_to_end(&mut body).map_err(|e| why(e.into()))?;
    serde_json::from_slice(&body).map_err(|_| "GitHub’s answer could not be read.".into())
}

/// Whether the file is what was published.
pub fn is_whole(file: &Path, sha256: &str) -> bool {
    let Ok(mut f) = File::open(file) else { return false };
    let mut sum = Sha256::new();
    let mut part = vec![0; 1 << 16];
    loop {
        match f.read(&mut part) {
            Ok(0) => return hex(sum) == sha256,
            Ok(n) => sum.update(&part[..n]),
            Err(_) => return false,
        }
    }
}
fn hex(sum: Sha256) -> String {
    sum.finalize().iter().map(|b| format!("{b:02x}")).collect()
}

/// The installer in `dir`, downloaded unless it is there already. It has its name only once it was checked. `progress`
/// hears how much of it is there.
pub fn download(found: &Found, dir: &Path, mut progress: impl FnMut(u64)) -> Result<PathBuf, String> {
    let to = dir.join(&found.name);
    if is_whole(&to, &found.sha256) {
        progress(found.size);
        return Ok(to);
    }
    let disk = |e: std::io::Error| format!("The update could not be stored ({e}).");
    // What an earlier update left. The folder is this function's own.
    let _ = fs::remove_dir_all(dir);
    fs::create_dir_all(dir).map_err(disk)?;
    let part = dir.join("update.part");
    let mut r = agent(Duration::from_secs(30 * 60)).get(&found.url).call().map_err(why)?;
    let mut from = r.body_mut().as_reader().take(found.size + 1);
    let mut file = File::create(&part).map_err(disk)?;
    let (mut done, mut told, mut chunk) = (0, 0, vec![0; 1 << 16]);
    loop {
        let n = from.read(&mut chunk).map_err(|_| "The download was interrupted.")?;
        if n == 0 {
            break;
        }
        file.write_all(&chunk[..n]).map_err(disk)?;
        done += n as u64;
        if done - told >= found.size / 100 {
            told = done;
            progress(done.min(found.size));
        }
    }
    file.sync_all().map_err(disk)?;
    drop(file);
    if !is_whole(&part, &found.sha256) {
        let _ = fs::remove_file(&part);
        return Err("The download did not arrive whole, so it was thrown away.".into());
    }
    crate::files::patiently(|| fs::rename(&part, &to)).map_err(disk)?;
    progress(found.size);
    Ok(to)
}

/// The owner's copy (live_page.rs) gets its installers from a folder instead, where `npm run app:mine` puts them:
/// `setup.json { version, file, sha256 }`. None when there is nothing newer than `version`.
pub fn in_folder(dir: &Path, version: &str) -> Option<(String, PathBuf, String)> {
    let v: Value = serde_json::from_slice(&fs::read(dir.join("setup.json")).ok()?).ok()?;
    let (new, file, sha) = (v["version"].as_str()?, v["file"].as_str()?, v["sha256"].as_str()?);
    let at = dir.join(file);
    (is_newer(new, version) && !file.contains(['/', '\\', ':']) && is_sha256(sha) && at.is_file()).then(|| (new.into(), at, sha.into()))
}
