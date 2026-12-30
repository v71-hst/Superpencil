//! The system clipboard. One connection to it for the whole app: on Linux what was copied is gone with the connection.
use crate::app::{lock, name_of};
use arboard::{Clipboard, ImageData};
use serde_json::{json, Value};
use std::io::Cursor;
use std::sync::Mutex;
use superpencil_core::files::to_data_url;

static BOARD: Mutex<Option<Clipboard>> = Mutex::new(None);

fn with<T>(f: impl Fn(&mut Clipboard) -> Result<T, arboard::Error>) -> Result<T, arboard::Error> {
    let mut board = lock(&BOARD);
    // Another program may be holding it for a moment.
    for i in 0.. {
        if board.is_none() {
            *board = Clipboard::new().ok();
        }
        match board.as_mut().map(&f) {
            Some(Err(arboard::Error::ClipboardOccupied)) | None if i < 8 => std::thread::sleep(std::time::Duration::from_millis(40)),
            Some(r) => return r,
            None => break,
        }
    }
    Err(arboard::Error::ClipboardOccupied)
}

pub fn read_text() -> String {
    with(|c| c.get_text()).unwrap_or_default()
}
pub fn write_text(text: &str) -> Result<(), String> {
    with(|c| c.set_text(text)).map_err(|e| format!("the clipboard did not take it: {e}"))
}

pub fn write_picture(png: &[u8]) -> Result<(), String> {
    let img = image::load_from_memory_with_format(png, image::ImageFormat::Png).map_err(|e| e.to_string())?.into_rgba8();
    let (width, height) = (img.width() as usize, img.height() as usize);
    let bytes = img.into_raw();
    with(|c| c.set_image(ImageData { width, height, bytes: (&bytes[..]).into() })).map_err(|e| format!("the system clipboard refused the picture ({e})"))
}

/// Copied picture files, or the copied picture: [{ name, dataUrl }].
pub fn pictures() -> Result<Value, String> {
    const MOST: usize = 30;
    const LARGEST: u64 = 40 * 1024 * 1024;
    let mime = |p: &std::path::Path| {
        Some(match p.extension()?.to_string_lossy().to_lowercase().as_str() {
            "png" => "image/png",
            "jpg" | "jpeg" => "image/jpeg",
            "webp" => "image/webp",
            "gif" => "image/gif",
            "bmp" => "image/bmp",
            "svg" => "image/svg+xml",
            _ => return None,
        })
    };
    let files = with(|c| c.get().file_list()).unwrap_or_default();
    let mut out = Vec::new();
    for f in files.iter().filter(|f| mime(f).is_some()).take(MOST) {
        if std::fs::metadata(f).is_ok_and(|m| m.len() > LARGEST) {
            return Err(format!("{} is larger than 40 MB", name_of(f)));
        }
        if let Ok(data) = std::fs::read(f) {
            out.push(json!({ "name": name_of(f), "dataUrl": to_data_url(mime(f).unwrap_or_default(), &data) }));
        }
    }
    if out.is_empty() {
        if let Ok(img) = with(|c| c.get_image()) {
            let mut png = Cursor::new(Vec::new());
            let made = image::RgbaImage::from_raw(img.width as u32, img.height as u32, img.bytes.into_owned()).map(|i| i.write_to(&mut png, image::ImageFormat::Png));
            if let Some(Ok(())) = made {
                out.push(json!({ "name": "", "dataUrl": to_data_url("image/png", png.get_ref()) }));
            }
        }
    }
    Ok(json!({ "files": out }))
}
