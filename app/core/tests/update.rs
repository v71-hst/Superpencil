//! Finding, downloading and checking a newer version of the app, with GitHub played by a server on this computer.
use serde_json::{json, Value};
use std::fs;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use superpencil_core::update::{download, in_folder, installer, is_newer, is_whole, numbers, releases, Found, FILES};

/// sha256 of "abc" (the example of FIPS 180-2) and of nothing.
const ABC: &str = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
const NONE: &str = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

fn asset(name: &str, at: &str) -> Value {
    json!({ "name": name, "size": 3, "digest": format!("sha256:{ABC}"), "browser_download_url": format!("{at}{name}") })
}
fn release(tag: &str, assets: Value) -> Value {
    json!({ "tag_name": tag, "draft": false, "prerelease": false, "assets": assets })
}

#[test]
fn versions_are_numbers() {
    assert_eq!(numbers("v3.10.0"), Some([3, 10, 0]));
    assert_eq!(numbers("app-v3.1"), Some([3, 1, 0]));
    for no in ["3.1.0-beta", "v3", "", "3..1", "3.1.0.1", "latest", "99999999999999999999.1.1"] {
        assert_eq!(numbers(no), None, "{no}");
    }
    assert!(is_newer("3.10.0", "3.9.9") && !is_newer("3.1.0", "3.1.0") && !is_newer("3.0.9", "3.1.0") && !is_newer("x", "3.1.0"));
}

#[test]
fn the_installer_of_that_version_and_nothing_else() {
    let list = json!([
        release("v3.2.0", json!([asset("superpen.vsix", FILES), asset("Superpencil_3.2.0_mine_setup.exe", FILES), asset("Superpencil_3.2.0_x64-setup.exe", FILES)])),
        release("v3.1.0", json!([asset("superpen.vsix", FILES)])),
    ]);
    let f = installer(&list, "3.2.0", FILES).unwrap();
    assert_eq!((f.name.as_str(), f.version.as_str(), f.sha256.as_str(), f.size), ("Superpencil_3.2.0_x64-setup.exe", "3.2.0", ABC, 3));
    assert!(installer(&list, "3.1.0", FILES).is_err());
    assert!(installer(&list, "3.3.0", FILES).is_err());
    assert!(installer(&json!({ "message": "rate limit" }), "3.2.0", FILES).is_err());

    let one = |change: fn(&mut Value)| {
        let mut r = release("v3.2.0", json!([asset("Superpencil_3.2.0_x64-setup.exe", FILES)]));
        change(&mut r);
        installer(&json!([r]), "3.2.0", FILES)
    };
    assert!(one(|_| {}).is_ok());
    assert!(one(|r| r["draft"] = true.into()).is_err());
    assert!(one(|r| r["prerelease"] = true.into()).is_err());
    assert!(one(|r| r["assets"][0]["digest"] = Value::Null).is_err(), "nothing to check it with");
    assert!(one(|r| r["assets"][0]["digest"] = "sha256:abc".into()).is_err());
    assert!(one(|r| r["assets"][0]["browser_download_url"] = "https://elsewhere.example/Superpencil_3.2.0_x64-setup.exe".into()).is_err());
    assert!(one(|r| r["assets"][0]["name"] = "..\\Superpencil_3.2.0_x64-setup.exe".into()).is_err());
    assert!(one(|r| r["assets"][0]["size"] = 9_000_000_000u64.into()).is_err());
}

/// Answers with `body` at every address, after sending the visitor on once, and counts the visits.
fn server(body: &'static str) -> (String, Arc<AtomicUsize>) {
    let s = tiny_http::Server::http("127.0.0.1:0").unwrap();
    let at = format!("http://{}/", s.server_addr().to_ip().unwrap());
    let (count, seen, there) = (Arc::new(AtomicUsize::new(0)), at.clone(), Arc::new(AtomicUsize::new(0)));
    let counter = count.clone();
    std::thread::spawn(move || {
        for r in s.incoming_requests() {
            if r.url().ends_with(".exe") && there.fetch_add(1, Ordering::SeqCst) % 2 == 0 {
                let to = tiny_http::Header::from_bytes("Location", format!("{seen}file.exe")).unwrap();
                let _ = r.respond(tiny_http::Response::empty(302).with_header(to));
                continue;
            }
            counter.fetch_add(1, Ordering::SeqCst);
            let _ = r.respond(tiny_http::Response::from_string(body));
        }
    });
    (at, count)
}

#[test]
fn downloaded_checked_and_only_once() {
    let (at, count) = server("abc");
    let dir = tempfile::tempdir().unwrap();
    let to = dir.path().join("updates");
    let f = Found { version: "3.2.0".into(), name: "Superpencil_3.2.0_x64-setup.exe".into(), url: format!("{at}a.exe"), size: 3, sha256: ABC.into() };
    fs::create_dir_all(&to).unwrap();
    fs::write(to.join("Superpencil_3.1.0_x64-setup.exe"), "old").unwrap();
    let mut heard = vec![];
    let file = download(&f, &to, |n| heard.push(n)).unwrap();
    assert_eq!((fs::read_to_string(&file).unwrap().as_str(), heard.last(), count.load(Ordering::SeqCst)), ("abc", Some(&3), 1));
    assert_eq!(fs::read_dir(&to).unwrap().count(), 1, "the one before it is gone");
    download(&f, &to, |_| {}).unwrap();
    assert_eq!(count.load(Ordering::SeqCst), 1, "it was there");
    fs::write(&file, "abd").unwrap();
    download(&f, &to, |_| {}).unwrap();
    assert_eq!((fs::read_to_string(&file).unwrap().as_str(), count.load(Ordering::SeqCst)), ("abc", 2), "changed meanwhile: again");
}

#[test]
fn another_file_is_thrown_away() {
    let dir = tempfile::tempdir().unwrap();
    for (body, size) in [("abd", 3), ("ab", 3), ("abcabcabc", 3)] {
        let (at, _) = server(body);
        let f = Found { version: "3.2.0".into(), name: "a.exe".into(), url: format!("{at}a.exe"), size, sha256: ABC.into() };
        assert!(download(&f, dir.path(), |_| {}).is_err(), "{body}");
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 0, "{body}");
    }
    let f = Found { version: "3.2.0".into(), name: "a.exe".into(), url: "http://127.0.0.1:1/a.exe".into(), size: 3, sha256: ABC.into() };
    assert!(download(&f, dir.path(), |_| {}).is_err());
}

#[test]
fn the_list() {
    let (at, _) = server(r#"[{"tag_name":"v3.2.0"}]"#);
    assert_eq!(releases(&at).unwrap()[0]["tag_name"], "v3.2.0");
    let (at, _) = server("<html>");
    assert!(releases(&at).is_err());
}

#[test]
fn whole_or_not() {
    let dir = tempfile::tempdir().unwrap();
    let f = dir.path().join("a");
    assert!(!is_whole(&f, NONE));
    fs::write(&f, "").unwrap();
    assert!(is_whole(&f, NONE) && !is_whole(&f, ABC));
}

#[test]
fn the_owners_folder() {
    let dir = tempfile::tempdir().unwrap();
    let say = |v: Value| fs::write(dir.path().join("setup.json"), v.to_string()).unwrap();
    assert!(in_folder(dir.path(), "3.1.0").is_none());
    say(json!({ "version": "3.2.0", "file": "s.exe", "sha256": ABC }));
    assert!(in_folder(dir.path(), "3.1.0").is_none(), "the file is not there");
    fs::write(dir.path().join("s.exe"), "abc").unwrap();
    assert_eq!(in_folder(dir.path(), "3.1.0").unwrap().0, "3.2.0");
    assert!(in_folder(dir.path(), "3.2.0").is_none(), "nothing newer");
    say(json!({ "version": "3.2.0", "file": "..\\s.exe", "sha256": ABC }));
    assert!(in_folder(dir.path(), "3.1.0").is_none());
}

/// The real thing, with the internet: `cargo test -p superpencil-core --test update -- --ignored`. Nothing is started.
#[test]
#[ignore]
fn a_real_release() {
    use superpencil_core::update::LIST;
    let f = installer(&releases(LIST).unwrap(), "3.0.1", FILES).unwrap();
    let dir = tempfile::tempdir().unwrap();
    let mut steps = 0;
    let file = download(&f, &dir.path().join("updates"), |_| steps += 1).unwrap();
    assert_eq!(fs::metadata(&file).unwrap().len(), f.size);
    assert!(fs::read(&file).unwrap().starts_with(b"MZ") && steps > 50, "{steps}");
}
