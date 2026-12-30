//! Designs, the files beside them, exported pictures and fetched pages, all in temp folders and on 127.0.0.1.
use serde_json::{json, Value};
use std::fs;
use std::io::{Read, Write};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use superpencil_core::assets::*;
use superpencil_core::fetch_page::fetch_page;
use superpencil_core::files::*;

fn put(p: &Path, text: impl AsRef<[u8]>) -> PathBuf {
    fs::create_dir_all(p.parent().unwrap()).unwrap();
    fs::write(p, text).unwrap();
    p.to_path_buf()
}
fn names(dir: &Path) -> Vec<String> {
    let mut all: Vec<_> = fs::read_dir(dir).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
    all.sort();
    all
}
/// A folder link that needs no rights on Windows (a junction).
fn link_dir(to: &Path, at: &Path) {
    #[cfg(windows)]
    {
        let whole = |p: &Path| p.components().collect::<PathBuf>();
        let made = std::process::Command::new("cmd").args(["/c", "mklink", "/J"]).arg(whole(at)).arg(whole(to)).output().unwrap();
        assert!(made.status.success(), "{}", String::from_utf8_lossy(&made.stderr));
    }
    #[cfg(unix)]
    std::os::unix::fs::symlink(to, at).unwrap();
}
/// False where file links cannot be made (Windows without developer mode).
fn link_file(to: &Path, at: &Path) -> bool {
    #[cfg(windows)]
    return std::os::windows::fs::symlink_file(to, at).is_ok();
    #[cfg(unix)]
    return std::os::unix::fs::symlink(to, at).is_ok();
}

// ---------- designs ----------

#[test]
fn designs_are_read_as_text_or_refused_in_a_sentence() {
    let t = tempfile::tempdir().unwrap();
    let f = t.path().join("Shop.spen");
    assert_eq!(read_design(&f).unwrap_err(), "Shop.spen is not there any more.");
    put(&f, b"\xef\xbb\xbf{\"a\":\"\xc3\xa9\"}");
    assert_eq!(read_design(&f).unwrap(), "{\"a\":\"é\"}");
    put(&f, [&[0xff, 0xfe][..], &"{é}".encode_utf16().flat_map(u16::to_le_bytes).collect::<Vec<_>>()].concat());
    assert_eq!(read_design(&f).unwrap(), "{é}");
    put(&f, b"{\"a\":\"\xe9\"}");
    assert!(read_design(&f).unwrap_err().contains("not text"));
    assert_eq!(read_design(t.path()).unwrap_err(), format!("{} is a folder, not a design.", t.path().file_name().unwrap().to_str().unwrap()));
    assert!(serde_json::from_str::<Value>(EMPTY_DESIGN).unwrap()["children"].is_array());
}

#[test]
fn saving_replaces_the_whole_file_and_leaves_nothing_else() {
    let t = tempfile::tempdir().unwrap();
    let f = t.path().join("new folder/Shop é.spen");
    save_whole(&f, b"one, and it is long").unwrap();
    save_whole(&f, b"two").unwrap();
    assert_eq!(fs::read(&f).unwrap(), b"two");
    assert_eq!(names(f.parent().unwrap()), ["Shop é.spen"]);
    // As long as a name can be.
    let long = t.path().join("x".repeat(250) + ".spen");
    save_whole(&long, b"x").unwrap();
    assert_eq!(fs::read(&long).unwrap(), b"x");
}

#[test]
fn a_failed_save_leaves_the_file_as_it_was() {
    let t = tempfile::tempdir().unwrap();
    let dir = t.path().join("d.spen");
    fs::create_dir(&dir).unwrap();
    assert!(save_whole(&dir, b"x").unwrap_err().contains("a folder with this name"));
    let f = put(&t.path().join("a.spen"), "old");
    let mut p = fs::metadata(&f).unwrap().permissions();
    p.set_readonly(true);
    fs::set_permissions(&f, p.clone()).unwrap();
    assert!(save_whole(&f, b"new").unwrap_err().contains("read-only"));
    assert_eq!(fs::read(&f).unwrap(), b"old");
    #[allow(clippy::permissions_set_readonly_false)]
    p.set_readonly(false);
    fs::set_permissions(&f, p).unwrap();
    assert_eq!(names(t.path()), ["a.spen", "d.spen"]);
}

#[cfg(windows)]
#[test]
fn a_file_another_program_has_open() {
    use std::os::windows::fs::OpenOptionsExt;
    let t = tempfile::tempdir().unwrap();
    let f = put(&t.path().join("a.spen"), "the old text");
    // Open for reading and writing, but not for being moved: written in place.
    let open = fs::OpenOptions::new().read(true).share_mode(3).open(&f).unwrap();
    save_whole(&f, b"new").unwrap();
    assert_eq!(fs::read(&f).unwrap(), b"new");
    drop(open);
    // Shared with nobody: refused, nothing lost.
    let open = fs::OpenOptions::new().read(true).share_mode(0).open(&f).unwrap();
    assert_eq!(save_whole(&f, b"newer").unwrap_err(), "a.spen was not saved: another program is using it.");
    assert!(read_design(&f).unwrap_err().contains("another program is using it"));
    drop(open);
    assert_eq!(fs::read(&f).unwrap(), b"new");
    assert_eq!(names(t.path()), ["a.spen"]);
}

#[test]
fn saving_through_a_link_keeps_the_link() {
    let t = tempfile::tempdir().unwrap();
    let real = put(&t.path().join("real/a.spen"), "old");
    let link = t.path().join("a.spen");
    if !link_file(&real, &link) {
        return eprintln!("skipped: file links cannot be made here");
    }
    save_whole(&link, b"new").unwrap();
    assert_eq!(fs::read(&real).unwrap(), b"new");
    assert!(fs::symlink_metadata(&link).unwrap().is_symlink());
    assert!(same_path(&real, &link));
}

#[test]
fn many_saves_at_once_never_mix() {
    let t = tempfile::tempdir().unwrap();
    let f = t.path().join("a.spen");
    std::thread::scope(|s| {
        for i in 0..6u8 {
            let f = &f;
            s.spawn(move || (0..5).for_each(|_| save_whole(f, &vec![b'a' + i; 50_000]).unwrap()));
        }
    });
    let all = fs::read(&f).unwrap();
    assert!(all.len() == 50_000 && all.iter().all(|c| *c == all[0]));
    assert_eq!(names(t.path()), ["a.spen"]);
}

#[test]
fn names_and_places() {
    assert!(is_design(Path::new("a/B.SPEN")) && is_design(Path::new("b.pen")) && !is_design(Path::new("b.open.txt")) && !is_design(Path::new("bpen")));
    assert_eq!(with_ext(Path::new("d/Shop.v2.spen"), "pen"), Path::new("d/Shop.v2.pen"));
    assert_eq!(with_ext(Path::new("d/Shop.v2"), ".spen"), Path::new("d/Shop.v2.spen"));
    let noon = chrono::NaiveDate::from_ymd_opt(2026, 12, 3).unwrap().and_hms_opt(17, 5, 59).unwrap().and_local_timezone(chrono::Local).unwrap();
    assert_eq!(version_copy_name(Path::new("d/Shop.spen"), noon.timestamp_millis()), Path::new("d/Shop 2026-12-03 17.05.spen"));

    let t = tempfile::tempdir().unwrap();
    let a = put(&t.path().join("sub/A.spen"), "");
    assert!(same_path(&a, &t.path().join("sub/../sub/./A.spen")));
    assert!(same_path(&a, &fs::canonicalize(&a).unwrap()));
    assert!(!same_path(&a, &t.path().join("sub/B.spen")));
    assert_eq!(same_path(&t.path().join("sub/New.spen"), &t.path().join("SUB/new.SPEN")), cfg!(any(windows, target_os = "macos")));
    link_dir(&t.path().join("sub"), &t.path().join("link"));
    assert!(same_path(&a, &t.path().join("link/A.spen")) && same_path(&t.path().join("sub/no.spen"), &t.path().join("link/no.spen")));
}

#[test]
fn data_addresses() {
    let all: Vec<u8> = (0..=255).collect();
    assert_eq!(decode_data_url(&to_data_url("image/png", &all)).unwrap(), all);
    assert_eq!(to_data_url("a/b", b"hi"), "data:a/b;base64,aGk=");
    assert_eq!(decode_data_url("data:;base64,aG\nk").unwrap(), b"hi");
    assert_eq!(decode_data_url("data:;base64,-_-_").unwrap(), decode_data_url("data:;base64,+/+/").unwrap());
    assert_eq!(decode_data_url("data:text/plain;charset=utf-8,a%20%C3%A9,b").unwrap(), "a é,b".as_bytes());
    assert!(decode_data_url("data:;base64,a*b").is_err() && decode_data_url("nothing").is_err() && decode_data_url("http://a/,b").is_err());
}

#[test]
fn the_store_keeps_what_it_does_not_know() {
    let t = tempfile::tempdir().unwrap();
    let f = t.path().join("conf/app.json");
    assert!(AppStore::load(&f).recents.is_empty());
    put(&f, r#"{"recents":[{"path":"C:/a.spen","t":5}],"settings":{"onboarded":true},"later":{"x":1}}"#);
    let mut s = AppStore::load(&f);
    assert_eq!((s.recents[0].t, &s.settings["onboarded"], &s.other["later"]), (5, &json!(true), &json!({ "x": 1 })));
    let out = t.path().join("out");
    fs::create_dir(&out).unwrap();
    s.set_export_folder(&t.path().join("a.spen"), &out);
    s.save(&f).unwrap();
    let s = AppStore::load(&f);
    assert_eq!((s.recents.len(), s.other.len()), (1, 1));
    assert_eq!(s.export_folder(&t.path().join("x/../a.spen")), Some(out.clone()));
    fs::remove_dir(&out).unwrap();
    assert_eq!(s.export_folder(&t.path().join("a.spen")), None);
    assert_eq!(names(f.parent().unwrap()), ["app.json"]);
}

#[test]
fn a_damaged_store_is_set_aside() {
    let t = tempfile::tempdir().unwrap();
    let f = put(&t.path().join("app.json"), "{ \"recents\": [");
    assert!(AppStore::load(&f).settings.is_empty());
    assert_eq!(fs::read_to_string(t.path().join("app.json.damaged")).unwrap(), "{ \"recents\": [");
    // One bad entry does not cost the others.
    put(&f, r#"{"recents":[7,{"path":"a","t":1}],"settings":{"a":1},"exportFolders":null}"#);
    let s = AppStore::load(&f);
    assert_eq!((s.recents.len(), &s.settings["a"]), (1, &json!(1)));
}

#[test]
fn recent_designs() {
    let t = tempfile::tempdir().unwrap();
    let mut s = AppStore::default();
    for i in 0..40 {
        s.opened(&t.path().join(format!("{i}.spen")), i);
    }
    let there = put(&t.path().join("20.spen"), "");
    s.opened(&fs::canonicalize(&there).unwrap(), 99);
    s.opened(&there, 100);
    assert_eq!(s.recents.len(), 30);
    let j = s.recents_json();
    assert_eq!(j[0], json!({ "path": there, "name": "20.spen", "dir": t.path(), "t": 100, "exists": true }));
    assert_eq!((&j[1]["name"], &j[1]["exists"]), (&json!("39.spen"), &json!(false)));
    assert!(!j.to_string().contains(r"\\\\?"));
    s.forget(&there);
    assert!(s.recents.iter().all(|r| !r.path.contains("20.spen")));
}

#[test]
fn export_folders_of_the_last_100_designs() {
    let t = tempfile::tempdir().unwrap();
    let d = |i: i32| t.path().join(format!("d{i}.spen"));
    let mut s = AppStore::default();
    (0..150).for_each(|i| s.set_export_folder(&d(i), t.path()));
    s.set_export_folder(&d(60), t.path());
    assert_eq!(s.export_folders.len(), 100);
    assert!(s.export_folders.keys().next_back().unwrap().ends_with("d60.spen"));
    assert!(s.export_folder(&d(10)).is_none() && s.export_folder(&d(149)).is_some());
}

// ---------- files beside a design ----------

#[test]
fn only_a_designs_own_files_are_shown() {
    let t = tempfile::tempdir().unwrap();
    let root = t.path().join("proj");
    let pic = put(&root.join("ui/images/é a.PNG"), "x");
    let (got, mime) = servable(&root, &pic).unwrap();
    assert_eq!((fs::read(&got).unwrap(), mime), (b"x".to_vec(), "image/png"));
    assert!(!got.to_string_lossy().starts_with(r"\\?\"));
    for (n, m) in [("a.js", "text/javascript"), ("a.svg", "image/svg+xml"), ("a.frag", "text/plain"), ("kit.spen", "application/json"), ("f.woff2", "font/woff2"), ("v.mov", "video/quicktime")] {
        assert_eq!(servable(&root, &put(&root.join(n), "x")).unwrap().1, m);
    }
    assert!(servable(&root, &root.join("ui/../a.js")).is_some());
    assert!(servable(&fs::canonicalize(&root).unwrap(), &fs::canonicalize(&pic).unwrap()).is_some());

    put(&t.path().join("secret.json"), "x");
    put(&t.path().join("proj2/a.png"), "x");
    let no = ["../secret.json", "ui/../../secret.json", "../proj2/a.png", "missing.png", "ui", ""];
    for n in no {
        assert!(servable(&root, &root.join(n)).is_none(), "{n}");
    }
    for n in [".env", ".hidden.png", ".git/a.json", ".vscode/settings.json", "ui/node_modules/x/a.js", "a.exe", "a.txt", "png", "a.png.lnk", "a.html"] {
        assert!(servable(&root, &put(&root.join(n), "x")).is_none(), "{n}");
    }
    fs::create_dir(root.join("dir.png")).unwrap();
    assert!(servable(&root, &root.join("dir.png")).is_none());
    assert!(servable(&root, Path::new("a.js")).is_none());
}

#[test]
fn links_do_not_lead_out() {
    let t = tempfile::tempdir().unwrap();
    let root = t.path().join("proj");
    put(&root.join("in/a.png"), "x");
    put(&root.join(".git/b.png"), "x");
    put(&t.path().join("out/secret.json"), "x");
    link_dir(&t.path().join("out"), &root.join("link"));
    link_dir(&root.join("in"), &root.join("same"));
    link_dir(&root.join(".git"), &root.join("git"));
    assert!(servable(&root, &root.join("link/secret.json")).is_none());
    assert!(servable(&root, &root.join("same/a.png")).is_some());
    assert!(servable(&root, &root.join("git/b.png")).is_none());
    // The project itself opened through a link.
    link_dir(&root, &t.path().join("work"));
    assert!(servable(&t.path().join("work"), &t.path().join("work/in/a.png")).is_some());
    put(&root.join("key.pem"), "x");
    if link_file(&root.join("key.pem"), &root.join("nice.png")) {
        assert!(servable(&root, &root.join("nice.png")).is_none());
    }
}

#[cfg(windows)]
#[test]
fn windows_ways_out_are_closed() {
    let t = tempfile::tempdir().unwrap();
    let root = t.path().join("proj");
    let pic = put(&root.join("a.png"), "x");
    put(&root.join("note.txt"), "x");
    fs::write(root.join("note.txt:s.png"), "hidden").unwrap();
    let r = root.to_str().unwrap();
    for p in [
        format!(r"{r}\note.txt:s.png"),
        format!(r"{r}\a.png::$DATA"),
        format!(r"{r}\NUL.png"),
        format!(r"{r}\com1.json"),
        format!(r"{r}\a.png."),
        format!(r"{r}\a.png "),
        format!(r"\\.\{r}\a.png"),
        format!(r"\\?\GLOBALROOT\{r}\a.png"),
        format!(r"\\127.0.0.1\{}\a.png", r.replacen(':', "$", 1)),
        format!(r"\\?\UNC\127.0.0.1\{}\a.png", r.replacen(':', "$", 1)),
        format!(r"\\?\{r}\..\proj\note.txt"),
        r[2..].to_string() + r"\a.png",
        "C:a.png".into(),
        r"C:\Windows\Web\Screen\img100.jpg".into(),
    ] {
        assert!(servable(&root, Path::new(&p)).is_none(), "{p}");
    }
    assert!(servable(&root, Path::new(&pic.to_str().unwrap().to_uppercase().replace('\\', "/"))).is_some());
}

#[test]
fn writing_beside_a_design() {
    let t = tempfile::tempdir().unwrap();
    let d = put(&t.path().join("p/a.spen"), "design");
    write_beside(&d, "./images/x.png", b"1").unwrap();
    write_beside(&d, r"images\x.png", b"2").unwrap();
    assert_eq!(fs::read(t.path().join("p/images/x.png")).unwrap(), b"2");
    fs::create_dir(t.path().join("out")).unwrap();
    link_dir(&t.path().join("out"), &t.path().join("p/link"));
    for bad in ["../x.png", "images/../../x.png", "", ".", "/x.png", "images/", "link/x.png", r"..\x.png"] {
        assert!(write_beside(&d, bad, b"x").is_err(), "{bad}");
    }
    #[cfg(windows)]
    for bad in ["C:/x.png", "C:x.png", "a.spen:x.png", "NUL", "//srv/share/x.png", "x.png."] {
        assert!(write_beside(&d, bad, b"x").is_err(), "{bad}");
    }
    assert_eq!((names(t.path()), names(&t.path().join("p"))), (vec!["out".into(), "p".into()], vec!["a.spen".into(), "images".into(), "link".into()]));
    assert!(names(&t.path().join("out")).is_empty());
}

#[test]
fn pasted_layers_bring_their_files() {
    let t = tempfile::tempdir().unwrap();
    let (a, b) = (t.path().join("a"), t.path().join("b"));
    put(&a.join("images/new.png"), "new");
    put(&a.join("images/same.png"), "same");
    put(&b.join("images/same.png"), "same");
    put(&a.join("images/other.png"), "mine");
    put(&b.join("images/other.png"), "yours");
    put(&b.join("images/other-2.png"), "third");
    put(&t.path().join("shared/up.png"), "up");
    let ask = ["./images/new.png", "images/same.png", "./images/other.png", "../shared/up.png", "./gone.png", "https://x.example/a.png"].map(String::from);
    let r = copy_assets(&a, &b, &ask);
    assert_eq!(r, json!({ "map": { "images/same.png": "./images/same.png", "./images/other.png": "./images/other-3.png", "../shared/up.png": "./images/up.png" }, "copied": 3 }));
    assert_eq!(fs::read(b.join("images/other-3.png")).unwrap(), b"mine");
    assert_eq!(fs::read(b.join("images/other.png")).unwrap(), b"yours");
    // Again: everything is there already.
    assert_eq!(copy_assets(&a, &b, &ask)["copied"], 0);
    assert_eq!(copy_assets(&a, &a, &ask[..2]), json!({ "map": {}, "copied": 0 }));
}

#[test]
fn other_designs_nearby() {
    let t = tempfile::tempdir().unwrap();
    put(&t.path().join("package.json"), "{}");
    let me = put(&t.path().join("ui/me.spen"), "");
    for f in ["ui/a.spen", "ui/sub/c.PEN", "kit/b.pen", "node_modules/x/n.pen", ".git/g.pen", "target/t.pen", "ui/readme.md"] {
        put(&t.path().join(f), "");
    }
    link_dir(t.path(), &t.path().join("ui/round"));
    assert_eq!(list_designs(&me), ["../kit/b.pen", "./a.spen", "./sub/c.PEN"]);
    (0..320).for_each(|i| drop(put(&t.path().join(format!("many/{i}.pen")), "")));
    assert_eq!(list_designs(&me).len(), 300);
}

// ---------- exported pictures ----------

#[test]
fn exports_stay_in_their_folder() {
    let t = tempfile::tempdir().unwrap();
    let (folder, outside) = (t.path().join("picked"), t.path().join("outside"));
    fs::create_dir(&folder).unwrap();
    fs::create_dir(&outside).unwrap();
    let long = ["a/".repeat(9) + "a.png", "x".repeat(500), "x".repeat(201) + ".png"];
    let evil = [
        "../outside/a.png", "..", ".", "", "/a.png", "//server/a.png", "C:/a.png", "C:a.png", "a\\..\\..\\b.png", "x/../../a.png", "x/./a.png", "a//b.png", "a.png/", "NUL.png", "x/con/a.png",
        "COM1.svg", "lpt¹.png", "nul .png", "a.png.", "a.png ", "a.png:stream", "a\0.png", "a*.png",
    ];
    for bad in evil.into_iter().chain(long.iter().map(|s| &s[..])) {
        assert!(safe_parts(bad).is_none(), "{bad:?}");
        assert!(matches!(write_export(&folder, bad, b"x", true), Wrote::Error { stop: false, .. }), "{bad:?}");
    }
    for bad in ["a.exe", "a.js", "a", "a.png.lnk"] {
        assert!(matches!(write_export(&folder, bad, b"x", true), Wrote::Error { error, .. } if error == "This file name is not allowed."));
    }
    link_dir(&outside, &folder.join("link"));
    assert!(matches!(write_export(&folder, "link/a.png", b"x", true), Wrote::Error { .. }));
    assert_eq!((names(&folder), names(&outside).len(), names(t.path()).len()), (vec!["link".to_string()], 0, 2));
    assert!(matches!(write_export(&t.path().join("gone"), "a.png", b"x", true), Wrote::Error { stop: true, .. }));
    assert_eq!(safe_parts("Icons/💎 Gem@2x.png").unwrap(), ["Icons", "💎 Gem@2x.png"]);
}

#[test]
fn exports_replace_only_when_asked() {
    let t = tempfile::tempdir().unwrap();
    let rel = "Icons/Coin@2x.png";
    let at = t.path().join("Icons").join("Coin@2x.png");
    assert!(matches!(write_export(t.path(), rel, b"one", false), Wrote::Ok(p) if p == at));
    assert_eq!(recent_export(&at), Some(Recently::New));
    assert_eq!(recent_export(&fs::canonicalize(&at).unwrap()), Some(Recently::New));
    assert_eq!(recent_export(&t.path().join("other.png")), None);
    assert!(matches!(write_export(t.path(), rel, b"two", false), Wrote::Exists));
    assert_eq!(fs::read(&at).unwrap(), b"one");
    assert!(matches!(write_export(t.path(), rel, b"two", true), Wrote::Ok(_)));
    assert_eq!((fs::read(&at).unwrap(), recent_export(&at)), (b"two".to_vec(), Some(Recently::Replaced)));
    assert_eq!(existing_in(t.path(), &[rel, "Icons/Gem.png", "../x"].map(String::from)), [rel]);
    fs::create_dir(t.path().join("dir.png")).unwrap();
    assert!(matches!(write_export(t.path(), "dir.png", b"x", true), Wrote::Error { error, stop: false } if error == "A folder with this name is in the way."));
    assert_eq!(names(at.parent().unwrap()), ["Coin@2x.png"]);
}

// ---------- text files for AI chats ----------

#[test]
fn text_assets() {
    let t = tempfile::tempdir().unwrap();
    let d = put(&t.path().join("p/a.spen"), "");
    let r = write_text_asset(&d, r".\scripts\x.js", "let é").unwrap();
    let at = t.path().join("p").join("scripts").join("x.js");
    assert_eq!(r, json!({ "path": at, "url": "./scripts/x.js" }));
    assert_eq!(read_text_asset(&d, "scripts/x.js").unwrap(), json!({ "path": at, "content": "let é" }));
    assert_eq!(read_text_asset(&d, "no.md").unwrap_err(), "no.md does not exist");
    assert!(read_text_asset(&d, "a.spen").unwrap_err().starts_with("only text assets can be read/written"));
    put(&t.path().join("out/s.txt"), "secret");
    link_dir(&t.path().join("out"), &t.path().join("p/link"));
    for bad in ["../out/s.txt", "", "/etc/a.txt", "scripts/../../b.js", "link/s.txt", "link/new/n.txt"] {
        let want = "asset path must be relative to the .pen file and stay inside its folder";
        assert_eq!(read_text_asset(&d, bad).unwrap_err(), want, "{bad}");
        assert_eq!(write_text_asset(&d, bad, "x").unwrap_err(), want, "{bad}");
    }
    #[cfg(windows)]
    assert!(write_text_asset(&d, "a.spen:x.txt", "x").is_err() && write_text_asset(&d, "C:/x.txt", "x").is_err());
    assert_eq!(names(&t.path().join("out")), ["s.txt"]);
}

// ---------- web pages ----------

/// A web server for one test: what it answers for each path, and the requests it got.
fn site(pages: &'static [(&'static str, &'static str)]) -> (String, std::sync::mpsc::Receiver<String>) {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let at = format!("http://{}", l.local_addr().unwrap());
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        for mut c in l.incoming().flatten() {
            let tx = tx.clone();
            std::thread::spawn(move || {
                let mut ask = vec![];
                let mut b = [0; 1024];
                while !ask.windows(4).any(|w| w == b"\r\n\r\n") {
                    match c.read(&mut b) {
                        Ok(n) if n > 0 => ask.extend(&b[..n]),
                        _ => return,
                    }
                }
                let ask = String::from_utf8(ask).unwrap();
                let path = ask.split(' ').nth(1).unwrap().to_string();
                let _ = tx.send(ask);
                let answer = match pages.iter().find(|(p, _)| *p == path).map(|(_, body)| *body) {
                    Some(to) if to.starts_with("-> ") => format!("HTTP/1.1 302 Found\r\nlocation: {}\r\ncontent-length: 0\r\nconnection: close\r\n\r\n", &to[3..]),
                    Some(body) => format!("HTTP/1.1 200 OK\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}", body.len()),
                    None => "HTTP/1.1 404 Not Found\r\ncontent-length: 0\r\nconnection: close\r\n\r\n".into(),
                };
                let _ = c.write_all(answer.as_bytes());
            });
        }
    });
    (at, rx)
}

#[test]
fn a_page_comes_with_its_stylesheets() {
    const PAGE: &str = r#"<title>é</title><link rel="stylesheet" href="css/a.css?x=1&amp;y=2"><LINK href='/b.css' rel='preload stylesheet'>
        <link rel=stylesheet href=css/print.css media=print><link rel="icon" href="i.png"><link rel="stylesheet" href="gone.css"><link rel="stylesheet" href="file:///C:/x.css">"#;
    let (at, asked) = site(&[("/shop/", PAGE), ("/shop/css/a.css?x=1&y=2", "a{b:url(../i.png)}"), ("/b.css", "-> /c.css"), ("/c.css", "c{}")]);
    let r = fetch_page(&format!(" {at}/shop/#top ")).unwrap();
    assert_eq!(r, json!({ "html": PAGE, "baseUrl": format!("{at}/shop/#top"), "styles": { "css/a.css?x=1&amp;y=2": format!("a{{b:url({at}/shop/i.png)}}"), "/b.css": "c{}" } }));
    let first = asked.recv().unwrap().to_lowercase();
    assert!(first.contains("user-agent: mozilla/5.0 (compatible; design-import)") && first.contains("accept: text/html,text/css,*/*;q=0.8"));
    assert_eq!(asked.try_iter().count(), 4);
}

#[test]
fn a_pages_base_is_respected() {
    let (at, _asked) = site(&[("/", r#"<base href="/deep/er/"><link rel=stylesheet href=a.css>"#), ("/deep/er/a.css", "ok")]);
    let r = fetch_page(&at).unwrap();
    assert_eq!((&r["baseUrl"], &r["styles"]["a.css"]), (&json!(format!("{at}/deep/er/")), &json!("ok")));
}

#[test]
fn pages_that_cannot_be_had() {
    let (at, _asked) = site(&[("/round", "-> /round"), ("/file", "-> file:///C:/Windows/win.ini")]);
    assert_eq!(fetch_page(&format!("{at}/none")).unwrap_err(), "the site answered 404");
    assert_eq!(fetch_page(&format!("{at}/round")).unwrap_err(), "the site sends its visitors round in a circle");
    assert!(fetch_page(&format!("{at}/file")).is_err());
    for bad in ["file:///C:/Windows/win.ini", "ftp://a.example/x"] {
        assert_eq!(fetch_page(bad).unwrap_err(), "only http and https addresses can be imported");
    }
    for bad in ["", "http://", "not an address", "javascript:alert(1)"] {
        assert_eq!(fetch_page(bad).unwrap_err(), "that is not a web address", "{bad}");
    }
    let free = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap();
    assert!(fetch_page(&format!("http://{free}")).unwrap_err().starts_with("the site could not be reached"));
}
