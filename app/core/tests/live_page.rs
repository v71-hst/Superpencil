use serde_json::{json, Value};
use std::fs;
use std::path::Path;
use superpencil_core::live_page::{current, HOST};

fn build(root: &Path, dir: &str, files: &[(&str, &str)]) {
    for (name, text) in files {
        let p = root.join(dir).join(name);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, text).unwrap();
    }
}
fn say(root: &Path, v: Value) {
    fs::write(root.join("page.json"), v.to_string()).unwrap();
}

#[test]
fn the_page_in_the_folder_with_files_of_older_builds() {
    let t = tempfile::tempdir().unwrap();
    let root = t.path();
    build(root, "a", &[("app.html", "old"), ("theme.js", "old theme"), ("assets/x-1.js", "x1")]);
    build(root, "b", &[("app.html", "new"), ("assets/x-2.js", "x2")]);
    say(root, json!({ "dir": "b", "host": HOST, "made": 200, "keep": ["b", "a"] }));
    let p = current(root, 100).unwrap();
    let read = |f: &str| p.read(f).map(|b| String::from_utf8(b).unwrap());
    assert_eq!(p.made, 200);
    assert_eq!(read("app.html").as_deref(), Some("new"));
    assert_eq!(read("/app.html").as_deref(), Some("new"));
    assert_eq!(read("assets/x-2.js").as_deref(), Some("x2"));
    assert_eq!(read("assets/x-1.js").as_deref(), Some("x1"), "a window that is open still finds its files");
    assert_eq!(read("theme.js"), None, "without a hash in its name an older build's is wrong");
    assert_eq!(read("assets/none.js"), None);
}

#[test]
fn only_when_it_is_newer_and_can_run() {
    let t = tempfile::tempdir().unwrap();
    let root = t.path();
    assert_eq!(current(root, 0), None, "no folder");
    build(root, "a", &[("app.html", "page")]);
    let page = |dir: &str, host: u64, made: i64| json!({ "dir": dir, "host": host, "made": made });
    say(root, page("a", HOST, 200));
    assert!(current(root, 199).is_some());
    assert_eq!(current(root, 200), None, "a newer program has its own");
    say(root, page("a", HOST + 1, 200));
    assert_eq!(current(root, 0), None, "it needs a newer program");
    say(root, page("gone", HOST, 200));
    assert_eq!(current(root, 0), None, "no page in it");
    fs::write(root.join("page.json"), "{ half").unwrap();
    assert_eq!(current(root, 0), None);
}

#[test]
fn nothing_outside_the_folder() {
    let t = tempfile::tempdir().unwrap();
    let root = t.path().join("app-page");
    fs::write(t.path().join("secret.txt"), "secret").unwrap();
    build(t.path(), "elsewhere", &[("app.html", "other")]);
    build(&root, "a", &[("app.html", "page")]);
    let absolute = t.path().join("elsewhere").to_string_lossy().into_owned();
    for dir in ["../elsewhere", "", "..", absolute.as_str()] {
        say(&root, json!({ "dir": dir, "host": HOST, "made": 200 }));
        assert_eq!(current(&root, 0), None, "{dir}");
    }
    say(&root, json!({ "dir": "a", "host": HOST, "made": 200, "keep": ["..", absolute] }));
    let p = current(&root, 0).unwrap();
    let secret = t.path().join("secret.txt").to_string_lossy().into_owned();
    for f in ["../../secret.txt", "assets/../../../secret.txt", "..\\..\\secret.txt", "assets/app.html", "app.html:x", "", secret.as_str()] {
        assert_eq!(p.read(f), None, "{f}");
    }
}
