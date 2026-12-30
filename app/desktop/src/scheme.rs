//! The address pictures, shaders and scripts beside a design are read from. A window only gets files its own design may
//! use (assets::asset_root and assets::servable).
use crate::app::App;
use percent_encoding::{percent_decode_str, utf8_percent_encode, AsciiSet, NON_ALPHANUMERIC};
use std::path::{Path, PathBuf};
use superpencil_core::assets;
use tauri::http::{header, Request, Response, StatusCode};

const PLAIN: &AsciiSet = &NON_ALPHANUMERIC.remove(b'/').remove(b':').remove(b'-').remove(b'_').remove(b'.').remove(b'~');
/// Windows and Android give a scheme of one's own an http address.
const HTTP: bool = cfg!(any(windows, target_os = "android"));
const NETWORK: &str = "/~network/";

/// The address of a folder, with "/" at the end. "../" in a design's path to a file works as in the file system.
pub fn base_uri(dir: &Path) -> String {
    let p = dir.to_string_lossy().replace('\\', "/");
    let p = match p.strip_prefix("//") {
        Some(share) => format!("{NETWORK}{share}"),
        None if p.starts_with('/') => p,
        None => format!("/{p}"),
    };
    format!("{}{}/", if HTTP { "http://design.localhost" } else { "design://localhost" }, utf8_percent_encode(p.trim_end_matches('/'), PLAIN))
}

fn file_of(url_path: &str) -> Option<PathBuf> {
    let p = percent_decode_str(url_path).decode_utf8().ok()?.into_owned();
    if p.contains('\0') {
        return None;
    }
    if !cfg!(windows) {
        return Some(p.into());
    }
    Some(match p.strip_prefix(NETWORK) {
        Some(share) => format!("\\\\{}", share.replace('/', "\\")).into(),
        None => p.trim_start_matches('/').replace('/', "\\").into(),
    })
}

pub fn answer(app: &App, label: &str, request: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    // The editor's page only, not a web page shown in a frame inside it.
    let page = if HTTP { "http://tauri.localhost" } else { "tauri://localhost" };
    let reply = |status: StatusCode, mime: &str, body: Vec<u8>| {
        Response::builder()
            .status(status)
            .header(header::CONTENT_TYPE, mime)
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, page)
            .header(header::CACHE_CONTROL, "no-cache")
            .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
            // An SVG opened as a page of its own runs nothing.
            .header(header::CONTENT_SECURITY_POLICY, "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox")
            .body(body)
            .unwrap_or_default()
    };
    let none = || reply(StatusCode::NOT_FOUND, "text/plain", Vec::new());
    let Some(design) = app.win(label).and_then(|w| w.design()) else { return none() };
    let Some((file, mime)) = file_of(request.uri().path()).and_then(|f| assets::servable(&design.root(), &f)) else { return none() };
    match std::fs::read(file) {
        Ok(data) => reply(StatusCode::OK, mime, data),
        Err(_) => none(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn addresses_lead_back_to_the_folder() {
        let dirs: &[&str] = if cfg!(windows) { &["C:\\Users\\An na\\100% #1\\é", "\\\\server\\share\\ui"] } else { &["/home/an na/100% #1/é"] };
        for d in dirs {
            let uri = base_uri(Path::new(d));
            assert!(uri.ends_with('/') && !uri.contains([' ', '#']), "{uri}");
            let path = uri.split_once("localhost").unwrap().1;
            assert_eq!(file_of(&format!("{path}a%20b.png")).unwrap(), Path::new(d).join("a b.png"));
        }
        assert!(file_of("/C:/a%00.png").is_none());
    }
}
