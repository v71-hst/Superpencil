//! Superpencil as an app: windows, dialogs, clipboard and files around the editor's page. What it answers the page and AI
//! chats is described in docs/APP.md; everything that needs no window lives in app/core.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod app;
mod bridge_host;
mod clipboard;
#[cfg(feature = "live-page")]
mod live_page;
mod messages;
mod scheme;
mod watch;

use app::App;
use serde_json::Value;
use std::path::PathBuf;
use std::sync::Arc;
use tauri::{ipc::Channel, menu::Menu, AppHandle, Manager, RunEvent, State, WebviewWindow, WindowEvent};

/// The page is there and listens on `channel`.
#[tauri::command(async)]
fn host_connect(window: WebviewWindow, app: State<'_, Arc<App>>, channel: Channel<Value>) {
    if let Some(w) = app.win(window.label()) {
        w.connect(channel);
    }
}

/// A message from the page. Only put in line here: each window works through its own, in order.
#[tauri::command(async)]
fn host_message(window: WebviewWindow, app: State<'_, Arc<App>>, m: Value) {
    if let Some(w) = app.win(window.label()) {
        w.enqueue(m);
    }
}

/// The designs among a command line's arguments.
fn designs_in(args: &[String], cwd: &str) -> Vec<PathBuf> {
    args.iter()
        .filter(|a| !a.starts_with('-'))
        .map(|a| std::path::Path::new(cwd).join(a))
        .filter(|p| superpencil_core::files::is_design(p) && p.is_file())
        .collect()
}

/// The menu a Mac wants. Its own Quit would end the app without asking about unsaved designs, and its Undo would take
/// Cmd+Z away from the editor.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn mac_menu(h: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    use tauri::menu::{MenuItem, PredefinedMenuItem as Item, Submenu};
    let quit = MenuItem::with_id(h, "quit", "Quit Superpencil", true, Some("Cmd+Q"))?;
    let app = Submenu::with_items(h, "Superpencil", true, &[&Item::about(h, None, None)?, &Item::separator(h)?, &Item::hide(h, None)?, &Item::hide_others(h, None)?, &Item::separator(h)?, &quit])?;
    let edit = Submenu::with_items(h, "Edit", true, &[&Item::cut(h, None)?, &Item::copy(h, None)?, &Item::paste(h, None)?, &Item::select_all(h, None)?])?;
    let window = Submenu::with_items(h, "Window", true, &[&Item::minimize(h, None)?, &Item::fullscreen(h, None)?, &Item::close_window(h, None)?])?;
    Menu::with_items(h, &[&app, &edit, &window])
}

fn main() {
    #[cfg_attr(not(feature = "live-page"), allow(unused_mut))]
    let mut context = tauri::generate_context!();
    #[cfg(feature = "live-page")]
    live_page::install(&mut context);
    let builder = tauri::Builder::default();
    #[cfg(target_os = "macos")]
    let builder = builder.menu(mac_menu).on_menu_event(|h, e| {
        if e.id() == "quit" {
            h.state::<Arc<App>>().quit();
        }
    });
    let built = builder
        .plugin(tauri_plugin_single_instance::init(|handle, args, cwd| {
            // Started again: the designs it was started with open here.
            let app = handle.state::<Arc<App>>().inner().clone();
            let files = designs_in(args.get(1..).unwrap_or(&[]), &cwd);
            std::thread::spawn(move || app.open_all(files));
        }))
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![host_connect, host_message])
        .register_asynchronous_uri_scheme_protocol("design", |ctx, request, responder| {
            let app = ctx.app_handle().state::<Arc<App>>().inner().clone();
            let label = ctx.webview_label().to_string();
            tauri::async_runtime::spawn_blocking(move || responder.respond(scheme::answer(&app, &label, &request)));
        })
        .setup(|t| {
            let app = App::new(t.handle().clone());
            t.manage(app.clone());
            app.start_bridge();
            let args: Vec<String> = std::env::args().skip(1).collect();
            let cwd = std::env::current_dir().unwrap_or_default();
            let mut files = app.take_reopen();
            files.extend(designs_in(&args, &cwd.to_string_lossy()));
            // A window made while Windows is still inside `setup` can hang: from a thread of its own it cannot.
            std::thread::spawn(move || app.open_all(files));
            Ok(())
        })
        .on_window_event(|window, event| {
            let Some(app) = window.try_state::<Arc<App>>().map(|s| s.inner().clone()) else { return };
            match event {
                WindowEvent::CloseRequested { api, .. } => {
                    if app.closing(window.label()) {
                        api.prevent_close();
                    }
                }
                WindowEvent::Focused(true) => app.focused(),
                WindowEvent::Destroyed => app.gone(window.label()),
                _ => {}
            }
        })
        .build(context);
    let tauri = match built {
        Ok(t) => t,
        Err(e) => {
            app::write_log("app", "error", &format!("could not start: {e}"));
            eprintln!("Superpencil could not start: {e}");
            std::process::exit(1);
        }
    };
    tauri.run(|handle, event| match event {
        // The first window opens from a thread: until then there is none, which is no reason to end.
        RunEvent::ExitRequested { api, code, .. } => {
            if code.is_none() && !handle.state::<Arc<App>>().may_exit() {
                api.prevent_exit();
            }
        }
        RunEvent::Exit => handle.state::<Arc<App>>().stop(),
        #[cfg(target_os = "macos")]
        RunEvent::Opened { urls } => {
            let app = handle.state::<Arc<App>>().inner().clone();
            let files = urls.iter().filter_map(|u| u.to_file_path().ok()).collect();
            std::thread::spawn(move || app.open_all(files));
        }
        _ => {}
    });
}
