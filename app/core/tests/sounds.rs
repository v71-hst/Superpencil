//! The folder of sounds that replace the app's own, in a temp folder.
use serde_json::{json, Value};
use std::fs;
use superpencil_core::sounds::own_sounds;

#[test]
fn a_file_replaces_a_sound_until_it_is_taken_away() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path().join("sounds");
    assert_eq!(own_sounds(&dir, &Value::Null), json!({}), "no folder is no sounds");

    fs::create_dir(&dir).unwrap();
    fs::write(dir.join("Pour.MP3"), b"one").unwrap();
    let first = own_sounds(&dir, &json!({}));
    assert_eq!(first["pour"]["data"], "b25l");
    let have = json!({ "pour": first["pour"]["stamp"] });
    let again = own_sounds(&dir, &have);
    assert_eq!(again, json!({ "pour": { "stamp": first["pour"]["stamp"] } }), "what the page has is not sent again");

    fs::write(dir.join("Pour.MP3"), b"other").unwrap();
    let changed = own_sounds(&dir, &have);
    assert_eq!(changed["pour"]["data"], "b3RoZXI=");
    assert_ne!(changed["pour"]["stamp"], first["pour"]["stamp"]);

    fs::remove_file(dir.join("Pour.MP3")).unwrap();
    assert_eq!(own_sounds(&dir, &have), json!({}));
}

#[test]
fn only_sounds_are_read() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    for f in ["notes.txt", "pour.mp3.part", "a b.mp3", "é.wav", "empty.wav", "secret.json"] {
        fs::write(dir.join(f), if f.starts_with("empty") { "" } else { "x" }).unwrap();
    }
    fs::create_dir(dir.join("folder.mp3")).unwrap();
    fs::File::create(dir.join("huge.wav")).unwrap().set_len(13 * 1024 * 1024).unwrap();
    assert_eq!(own_sounds(dir, &Value::Null), json!({}));

    // Two of one name: the better one.
    fs::write(dir.join("tap.mp3"), "m").unwrap();
    fs::write(dir.join("tap.wav"), "w").unwrap();
    let all = own_sounds(dir, &Value::Null);
    assert_eq!(all.as_object().unwrap().len(), 1);
    assert_eq!(all["tap"]["data"], "dw==");
}
