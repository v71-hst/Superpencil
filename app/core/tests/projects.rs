use serde_json::{json, Value};
use std::fs;
use std::path::Path;
use superpencil_core::{files::AppStore, projects};

fn touch(p: &Path, t: u64) {
    fs::create_dir_all(p.parent().unwrap()).unwrap();
    let f = fs::File::create(p).unwrap();
    f.set_modified(std::time::UNIX_EPOCH + std::time::Duration::from_secs(t)).unwrap();
}
fn names(v: &Value) -> Vec<&str> {
    v["designs"].as_array().unwrap().iter().map(|d| d["name"].as_str().unwrap()).collect()
}

#[test]
fn a_new_project_is_a_folder_that_says_what_it_is() {
    let t = tempfile::tempdir().unwrap();
    let at = t.path().join("not there yet");
    let v = json!({ "name": " Shop: remake? ", "game": "Deep Water", "description": "Menus for the pier.\nBig buttons." });
    let a = projects::create(&at, &v).unwrap();
    assert_eq!(a.file_name().unwrap(), "Shop  remake");
    let b = projects::create(&at, &v).unwrap();
    assert_eq!(b.file_name().unwrap(), "Shop  remake 2", "never into a folder that is there");
    let p = projects::page(&a).unwrap();
    assert_eq!((p["name"].as_str(), p["game"].as_str(), p["count"].as_u64()), (Some("Shop: remake?"), Some("Deep Water"), Some(0)));
    assert_eq!(p["description"], "Menus for the pier.\nBig buttons.");
    assert!(projects::create(&at, &json!({ "name": "  " })).is_err());
}

#[test]
fn any_folder_can_be_one_and_nothing_is_written_until_something_is_said() {
    let t = tempfile::tempdir().unwrap();
    let dir = t.path().join("Quests");
    touch(&dir.join("old.pen"), 100);
    touch(&dir.join("menus/new.spen"), 200);
    touch(&dir.join("node_modules/x.spen"), 300);
    touch(&dir.join(".git/y.spen"), 300);
    touch(&dir.join("notes.txt"), 300);
    let p = projects::page(&dir).unwrap();
    assert_eq!(p["name"], "Quests");
    assert_eq!(names(&p), ["new.spen", "old.pen"]);
    assert_eq!(p["newest"]["name"], "new.spen");
    assert!(!dir.join(projects::FILE).exists());
    fs::write(dir.join(projects::FILE), r#"{ "name": "A", "theirs": 1 }"#).unwrap();
    projects::save(&dir, &json!({ "name": "B", "game": "G", "description": "", "type": "saveProject" })).unwrap();
    let kept: Value = serde_json::from_str(&fs::read_to_string(dir.join(projects::FILE)).unwrap()).unwrap();
    assert_eq!(kept, json!({ "name": "B", "theirs": 1, "game": "G", "description": "" }), "what others keep there stays");
    fs::write(dir.join(projects::FILE), "{ half").unwrap();
    assert!(projects::save(&dir, &json!({ "name": "C" })).is_err(), "a damaged one is not written over");
    assert_eq!(fs::read_to_string(dir.join(projects::FILE)).unwrap(), "{ half");
    assert!(projects::page(&t.path().join("gone")).is_err());
}

#[test]
fn which_project_a_design_is_in_and_the_list() {
    let t = tempfile::tempdir().unwrap();
    let dir = projects::create(t.path(), &json!({ "name": "One" })).unwrap();
    let design = dir.join("a/b/x.spen");
    touch(&design, 50);
    assert_eq!(projects::of(&design), Some(dir.clone()));
    assert_eq!(projects::of(&t.path().join("x.spen")), None);
    let mut s = AppStore::default();
    s.project_opened(&t.path().join("gone"), 1);
    s.project_opened(&dir, 2);
    s.project_opened(&dir, 3);
    assert_eq!(s.project_of(&design), Some(dir.clone()));
    let l = projects::list(&s);
    let of = |k: &str| l.as_array().unwrap().iter().map(|p| p[k].clone()).collect::<Vec<_>>();
    assert_eq!(of("name"), ["One", "gone"]);
    assert_eq!(of("exists"), [true, false]);
    assert_eq!(of("count"), [1, 0]);
    let file = t.path().join("app.json");
    s.save(&file).unwrap();
    let mut again = AppStore::load(&file);
    assert_eq!(again.projects, s.projects);
    again.forget_project(&dir);
    assert_eq!(again.projects.len(), 1);
    assert!(dir.is_dir(), "only the list forgets it");
}

#[test]
fn names_for_files() {
    for (name, file) in [("a/b", "a b"), ("...", "X"), ("con", "con_"), ("COM1.spen", "COM1.spen_"), ("Shop. ", "Shop"), ("../up", "up"), ("Fish & Chips", "Fish & Chips")] {
        assert_eq!(projects::file_name(name, "X"), file, "{name}");
    }
}
