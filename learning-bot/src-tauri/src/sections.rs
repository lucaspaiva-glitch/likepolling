use std::{fs, io::Read, path::Path, process::Command, time::Duration};
use tauri::{webview::NewWindowResponse, Manager, WebviewUrl, WebviewWindowBuilder};

const SITE: &str = "https://www.likepolling.com";
const ANCHORS: &[&str] = &[
    "news-front",
    "yt-trending",
    "yt-music",
    "fashion",
    "surfing",
    "food",
    "gaming",
    "news-wire",
    "edu",
    "ai-builders",
];
const COUNTRIES: &[&str] = &[
    "BR", "PT", "US", "ES", "FR", "DE", "GB", "JP", "KR", "RU", "UA", "MX", "IN", "CN",
];

#[tauri::command]
pub async fn open_section(app: tauri::AppHandle, anchor: String) -> Result<(), String> {
    if !ANCHORS.contains(&anchor.as_str()) {
        return Err("That section isn’t available.".into());
    }
    let url = format!("{SITE}/#{anchor}")
        .parse()
        .map_err(|_| "Invalid section")?;
    if let Some(window) = app.get_webview_window("section-view") {
        window.navigate(url).map_err(|e| e.to_string())?;
        window.set_focus().map_err(|e| e.to_string())?;
    } else {
        WebviewWindowBuilder::new(&app, "section-view", WebviewUrl::External(url))
            .title("Like Polling")
            .inner_size(1080.0, 750.0)
            .on_new_window(|url, _| {
                let _ = open_link(url.to_string());
                NewWindowResponse::Deny
            })
            .build()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub async fn live_section(section: String, query: String) -> Result<serde_json::Value, String> {
    let route = match section.as_str() {
        "gaming" | "worldwide" if query.is_empty() => section,
        "trending" | "music" if COUNTRIES.contains(&query.as_str()) => {
            format!("{section}?country={query}")
        }
        "channel"
            if (1..=30).contains(&query.len())
                && query
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_' | b'.')) =>
        {
            format!("channel?handle=@{query}")
        }
        _ => return Err("That lookup isn’t available.".into()),
    };
    tauri::async_runtime::spawn_blocking(move || {
        let agent: ureq::Agent = ureq::Agent::config_builder()
            .timeout_global(Some(Duration::from_secs(12)))
            .build()
            .into();
        let mut response = agent
            .get(format!("{SITE}/api/v1/{route}"))
            .call()
            .map_err(|_| "No saved results are available right now.")?;
        serde_json::from_reader(response.body_mut().as_reader().take(1_048_576))
            .map_err(|_| "The live data wasn’t readable.".into())
    })
    .await
    .map_err(|_| "Couldn’t open the live data.")?
}

fn open_default(target: &Path) -> Result<(), String> {
    #[cfg(windows)]
    let mut command = {
        let mut command = Command::new("rundll32.exe");
        command.arg("url.dll,FileProtocolHandler");
        command
    };
    #[cfg(not(windows))]
    let mut command = Command::new("xdg-open");
    command
        .arg(target)
        .spawn()
        .map_err(|_| "Couldn’t open the link.".to_owned())?;
    Ok(())
}

#[tauri::command]
pub fn open_link(url: String) -> Result<(), String> {
    let parsed = tauri::Url::parse(&url).map_err(|_| "Invalid link")?;
    if parsed.scheme() != "https"
        || !parsed.has_host()
        || !parsed.username().is_empty()
        || parsed.password().is_some()
    {
        return Err("Only public HTTPS links can be opened.".into());
    }
    open_default(Path::new(parsed.as_str()))
}

#[tauri::command]
pub fn open_sample(app: tauri::AppHandle) -> Result<(), String> {
    let path = app
        .path()
        .app_cache_dir()
        .map_err(|_| "Couldn’t open the report folder.")?;
    fs::create_dir_all(&path).map_err(|_| "Couldn’t create the report folder.")?;
    let file = path.join("like-polling-sample.pdf");
    fs::write(&file, include_bytes!("../../sample-country-report.pdf"))
        .map_err(|_| "Couldn’t save the report.")?;
    open_default(&file)
}
