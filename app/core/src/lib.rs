//! What the Superpencil app does behind its window. No window code in here, so everything is tested with `cargo test`.
//! The messages these functions answer are described in docs/APP.md.
pub mod assets;
pub mod bridge;
pub mod connect;
pub mod fetch_page;
pub mod files;
pub mod history;
pub mod live_page;
pub mod projects;
pub mod sounds;
pub mod update;

/// `~/.pen-editor`, shared with the VS Code extension: the MCP server, the bridges and the version history.
pub fn pen_home() -> std::path::PathBuf {
    dirs::home_dir().unwrap_or_default().join(".pen-editor")
}

/// Certificates are checked as the system and its browsers check them. Virus scanners that look into web traffic (Avast) and
/// company networks sign it with a certificate of their own, which only the system knows.
pub(crate) fn system_trust() -> ureq::tls::TlsConfig {
    ureq::tls::TlsConfig::builder().root_certs(ureq::tls::RootCerts::PlatformVerifier).build()
}

/// Milliseconds since 1970, as JavaScript counts them.
pub fn now_ms() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}
