fn main() {
    // Named here, the app's commands need a permission (capabilities/main.json) like Tauri's own do: a command added to
    // `generate_handler!` cannot be called from a page until it is listed in both places.
    let commands = tauri_build::AppManifest::new().commands(&["host_connect", "host_message"]);
    if let Err(e) = tauri_build::try_build(tauri_build::Attributes::new().app_manifest(commands)) {
        eprintln!("{e:#}\n\nThe app needs its page and the MCP server built first: npm run build:app, npm run build:mcp");
        std::process::exit(1);
    }
}
