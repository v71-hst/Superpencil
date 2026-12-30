//! 'fetchPage': a web page and its stylesheets for the HTML import. Counterpart of extension/fetchPage.ts, same limits,
//! same answer: { html, baseUrl, styles }. Nothing is run and nothing is stored.
use regex::{Captures, Regex};
use serde_json::{json, Map, Value};
use std::io::Read;
use std::sync::LazyLock;
use std::time::Duration;
use url::Url;

const MAX_HTML: usize = 4 * 1024 * 1024;
const MAX_CSS: usize = 1024 * 1024;
const MAX_SHEETS: usize = 30;

macro_rules! re {
    ($name:ident, $re:literal) => {
        static $name: LazyLock<Regex> = LazyLock::new(|| Regex::new($re).unwrap());
    };
}
re!(SCHEME, r"(?i)^[a-z]+://");
re!(BASE, r#"(?i)<base\b[^>]*href\s*=\s*["']?([^"'\s>]+)"#);
re!(LINK, r"(?i)<link\b[^>]*>");
re!(SHEET, r#"(?i)rel\s*=\s*["']?[^"'>]*stylesheet"#);
re!(PRINT, r#"(?i)media\s*=\s*["']?print"#);
re!(HREF, r#"(?i)href\s*=\s*["']?([^"'\s>]+)"#);
re!(CSS_URL, r#"(?i)url\(\s*(["']?)([^)"']+)(["']?)\s*\)"#);
re!(ABSOLUTE, r"(?i)^\s*(data:|https?:|//|#)");

pub fn fetch_page(input: &str) -> Result<Value, String> {
    let input = input.trim();
    let address = if SCHEME.is_match(input) { input.to_string() } else { format!("https://{input}") };
    let url = Url::parse(&address).map_err(|_| "that is not a web address")?;
    if !is_web(&url) {
        return Err("only http and https addresses can be imported".into());
    }
    let html = text(&url, MAX_HTML, Duration::from_secs(15))?;
    // The page's own <base>, if it has one, decides what relative addresses mean.
    let base = BASE.captures(&html).and_then(|c| url.join(&c[1]).ok()).unwrap_or_else(|| url.clone());
    let mut hrefs: Vec<&str> = LINK
        .find_iter(&html)
        .map(|m| m.as_str())
        .filter(|tag| SHEET.is_match(tag) && !PRINT.is_match(tag))
        .filter_map(|tag| Some(HREF.captures(tag)?.get(1)?.as_str()))
        .take(MAX_SHEETS)
        .collect();
    let mut seen = std::collections::HashSet::new();
    hrefs.retain(|h| seen.insert(*h));
    // A stylesheet that does not load is left out; the page is imported without it.
    let styles: Map<String, Value> = std::thread::scope(|s| {
        let running: Vec<_> = hrefs.iter().map(|href| (href, std::thread::Builder::new().spawn_scoped(s, || stylesheet(&base, href)))).collect();
        running.into_iter().filter_map(|(href, t)| Some((href.to_string(), t.ok()?.join().ok()??.into()))).collect()
    });
    Ok(json!({ "html": html, "baseUrl": base.as_str(), "styles": styles }))
}

fn is_web(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https")
}

fn stylesheet(base: &Url, href: &str) -> Option<String> {
    let at = base.join(&href.replace("&amp;", "&")).ok().filter(is_web)?;
    let css = text(&at, MAX_CSS, Duration::from_secs(10)).ok()?;
    Some(absolute_urls(&css, &at))
}

/// url(...) inside a stylesheet is relative to the stylesheet, which the import inlines into the page.
fn absolute_urls(css: &str, at: &Url) -> String {
    let one = |c: &Captures| {
        let (all, quote, to) = (&c[0], &c[1], &c[2]);
        match at.join(to) {
            Ok(abs) if quote == &c[3] && !ABSOLUTE.is_match(to) => format!("url({quote}{abs}{quote})"),
            _ => all.to_string(),
        }
    };
    CSS_URL.replace_all(css, one).into_owned()
}

/// The text at an address, `limit` counted as JavaScript counts characters; `time` is for all of it.
fn text(url: &Url, limit: usize, time: Duration) -> Result<String, String> {
    let agent = ureq::Agent::config_builder()
        .tls_config(crate::system_trust())
        .timeout_global(Some(time))
        .http_status_as_error(false)
        .max_redirects(20)
        .user_agent("Mozilla/5.0 (compatible; design-import)")
        .accept("text/html,text/css,*/*;q=0.8")
        .build()
        .new_agent();
    let mut r = agent.get(url.as_str()).call().map_err(why)?;
    if !r.status().is_success() {
        return Err(format!("the site answered {}", r.status().as_u16()));
    }
    // A character that counts once is at most three bytes long.
    let mut body = vec![];
    r.body_mut().as_reader().take(limit as u64 * 3 + 4).read_to_end(&mut body).map_err(|e| why(e.into()))?;
    let body = String::from_utf8_lossy(body.strip_prefix(b"\xef\xbb\xbf").unwrap_or(&body)).into_owned();
    if body.encode_utf16().count() > limit {
        return Err("the page is too large to import".into());
    }
    Ok(body)
}

fn why(e: ureq::Error) -> String {
    match e {
        ureq::Error::Timeout(_) => "the site took too long to answer".into(),
        ureq::Error::HostNotFound => "there is no site at this address, or this computer is offline".into(),
        ureq::Error::TooManyRedirects => "the site sends its visitors round in a circle".into(),
        ureq::Error::BadUri(_) | ureq::Error::Http(_) => "that is not a web address".into(),
        e => format!("the site could not be reached ({e})"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use std::net::TcpListener;
    use std::time::Instant;

    #[test]
    fn addresses_in_stylesheets_become_full_ones() {
        let at = Url::parse("https://a.example/css/site.css").unwrap();
        let css = r##"a{b:url(x.png)} c{d:url( "../i/y z.png" )} e{f:url('data:image/png;base64,AA')} g{h:URL(//cdn/x)} i{j:url(#g)} k{l:url("m')}"##;
        let want = r##"a{b:url(https://a.example/css/x.png)} c{d:url("https://a.example/i/y%20z.png")} e{f:url('data:image/png;base64,AA')} g{h:URL(//cdn/x)} i{j:url(#g)} k{l:url("m')}"##;
        assert_eq!(absolute_urls(css, &at), want);
    }

    /// Answers every request with these bytes, one piece every `wait`.
    fn server(pieces: Vec<Vec<u8>>, wait: Duration) -> Url {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = Url::parse(&format!("http://{}/", l.local_addr().unwrap())).unwrap();
        std::thread::spawn(move || {
            for mut c in l.incoming().flatten() {
                let _ = c.read(&mut [0; 4096]);
                for p in &pieces {
                    if c.write_all(p).is_err() {
                        break;
                    }
                    std::thread::sleep(wait);
                }
            }
        });
        url
    }

    #[test]
    fn a_page_over_the_limit_is_refused_however_long_it_goes_on() {
        let head = b"HTTP/1.1 200 OK\r\nconnection: close\r\n\r\n".to_vec();
        let mut pieces = vec![head.clone()];
        pieces.resize(200, vec![b'x'; 100_000]);
        let url = server(pieces, Duration::ZERO);
        assert_eq!(text(&url, 1000, Duration::from_secs(10)).unwrap_err(), "the page is too large to import");
        // Counted in characters, not bytes.
        let url = server(vec![[head, "é".repeat(1000).into_bytes()].concat()], Duration::ZERO);
        assert_eq!(text(&url, 1000, Duration::from_secs(10)).unwrap().chars().count(), 1000);
        assert!(text(&url, 999, Duration::from_secs(10)).is_err());
    }

    #[test]
    fn the_time_limit_covers_a_page_that_trickles_in() {
        let mut pieces = vec![b"HTTP/1.1 200 OK\r\ncontent-length: 1000\r\n\r\n".to_vec()];
        pieces.resize(100, b"x".to_vec());
        let url = server(pieces, Duration::from_millis(50));
        let t = Instant::now();
        assert_eq!(text(&url, 5000, Duration::from_millis(400)).unwrap_err(), "the site took too long to answer");
        assert!(t.elapsed() < Duration::from_secs(3));
    }
}
