use serde::Serialize;
use serde_json::{json, Value};
use std::{
    collections::BTreeMap,
    fs,
    io::Read,
    path::Path,
    process::Command,
    time::Duration,
};
use tauri::{webview::NewWindowResponse, Manager, WebviewUrl, WebviewWindowBuilder};

const SITE: &str = "https://www.likepolling.com";
const SUPABASE_REST: &str = "https://iyhaoagslsrwtkcrxylp.supabase.co/rest/v1";
const SUPABASE_PUBLIC_KEY: &str = "sb_publishable_ZnV9HrtfDqeKlBftnDxH2Q_YK6XWJTp";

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

#[derive(Clone, Debug, Serialize)]
pub struct HistoryPoint {
    pub date: String,
    pub value: f64,
}

#[derive(Clone, Debug, Serialize)]
pub struct ForecastPoint {
    pub date: String,
    pub value: f64,
    pub low: f64,
    pub high: f64,
}

#[derive(Clone, Debug, Serialize)]
pub struct BacktestSummary {
    pub months_tested: usize,
    pub mean_abs_error: f64,
    pub inside_band_pct: f64,
}

fn month_index(date: &str) -> Option<i32> {
    if date.len() < 7 {
        return None;
    }
    let year: i32 = date.get(0..4)?.parse().ok()?;
    let month: i32 = date.get(5..7)?.parse().ok()?;
    if !(1..=12).contains(&month) {
        return None;
    }
    Some(year * 12 + (month - 1))
}

fn month_date(idx: i32) -> String {
    let year = idx.div_euclid(12);
    let month = idx.rem_euclid(12) + 1;
    format!("{year:04}-{month:02}-01")
}

fn seasonal_values(by_month: &BTreeMap<i32, f64>, month: i32) -> Vec<f64> {
    [12, 24, 36]
        .iter()
        .filter_map(|offset| by_month.get(&(month - offset)).copied())
        .filter(|v| v.is_finite())
        .collect()
}

fn average(values: &[f64]) -> f64 {
    values.iter().sum::<f64>() / values.len() as f64
}

pub fn compute_projection(history: &[HistoryPoint]) -> (Vec<ForecastPoint>, Option<BacktestSummary>) {
    let mut by_month: BTreeMap<i32, f64> = BTreeMap::new();
    for p in history {
        if let Some(idx) = month_index(&p.date) {
            if p.value.is_finite() && (0.0..=100.0).contains(&p.value) {
                by_month.insert(idx, p.value);
            }
        }
    }
    let Some((&end, _)) = by_month.iter().next_back() else {
        return (vec![], None);
    };
    if !(0..24).all(|i| by_month.contains_key(&(end - i))) {
        return (vec![], None);
    }

    let mut errors = Vec::new();
    let mut single_season_errors = Vec::new();
    for month in (end - 59)..=end {
        if let Some(&actual) = by_month.get(&month) {
            let vals = seasonal_values(&by_month, month);
            if vals.len() > 1 {
                errors.push((actual - average(&vals)).abs());
            } else if vals.len() == 1 {
                single_season_errors.push((actual - vals[0]).abs());
            }
        }
    }
    let mut calibration = if errors.len() >= 12 {
        errors
    } else {
        errors.into_iter().chain(single_season_errors).collect()
    };
    calibration.sort_by(|a, b| a.total_cmp(b));
    if calibration.is_empty() {
        return (vec![], None);
    }
    let idx = (((calibration.len() + 1) as f64 * 0.8).ceil() as usize)
        .min(calibration.len())
        .saturating_sub(1);
    let radius = calibration[idx];

    let forecast: Vec<ForecastPoint> = (1..=12)
        .filter_map(|i| {
            let month = end + i;
            let vals = seasonal_values(&by_month, month);
            if vals.is_empty() {
                return None;
            }
            let val = average(&vals);
            Some(ForecastPoint {
                date: month_date(month),
                value: (val * 10_000.0).round() / 10_000.0,
                low: ((val - radius).max(0.0) * 10_000.0).round() / 10_000.0,
                high: ((val + radius).min(100.0) * 10_000.0).round() / 10_000.0,
            })
        })
        .collect();

    // 12-month honest backtest: project each of the last 12 observed months from prior 3 years only
    let mut tested = 0usize;
    let mut abs_sum = 0.0;
    let mut inside = 0usize;
    for month in (end - 11)..=end {
        if let Some(&actual) = by_month.get(&month) {
            let vals = seasonal_values(&by_month, month);
            if !vals.is_empty() {
                let pred = average(&vals);
                let err = (actual - pred).abs();
                abs_sum += err;
                tested += 1;
                if actual >= (pred - radius).max(0.0) && actual <= (pred + radius).min(100.0) {
                    inside += 1;
                }
            }
        }
    }
    let backtest = (tested > 0).then(|| BacktestSummary {
        months_tested: tested,
        mean_abs_error: ((abs_sum / tested as f64) * 10_000.0).round() / 10_000.0,
        inside_band_pct: ((inside as f64 / tested as f64) * 1000.0).round() / 10.0,
    });

    (forecast, backtest)
}

fn sanitize_youtube_value(val: Value) -> Value {
    match val {
        Value::Object(mut map) => {
            // Strip all prohibited YouTube-derived metrics
            for key in [
                "views_per_hour",
                "views_per_day",
                "like_rate",
                "earnings_usd",
                "avg_views_per_video",
                "formulas",
            ] {
                map.remove(key);
            }
            if let Some(Value::Object(metrics)) = map.get_mut("metrics") {
                for key in ["earnings_usd", "avg_views_per_video"] {
                    metrics.remove(key);
                }
            }
            let cleaned = map
                .into_iter()
                .map(|(k, v)| (k, sanitize_youtube_value(v)))
                .collect();
            Value::Object(cleaned)
        }
        Value::Array(arr) => Value::Array(arr.into_iter().map(sanitize_youtube_value).collect()),
        other => other,
    }
}

fn http_agent() -> ureq::Agent {
    ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(15)))
        .build()
        .into()
}

fn fetch_json(url: &str, supabase: bool) -> Result<Value, String> {
    let agent = http_agent();
    let mut req = agent.get(url);
    if supabase {
        req = req.header("apikey", SUPABASE_PUBLIC_KEY);
    }
    let mut response = req
        .call()
        .map_err(|_| "Live Like Polling data is temporarily unreachable.".to_owned())?;
    serde_json::from_reader(response.body_mut().as_reader().take(2_097_152))
        .map_err(|_| "The live data wasn’t readable.".to_owned())
}

fn normalize_country_code(input: &str) -> String {
    let trimmed = input.trim();
    match trimmed.to_ascii_lowercase().as_str() {
        "brazil" | "brasil" | "br" => "BR".to_owned(),
        "portugal" | "pt" => "PT".to_owned(),
        "united states" | "usa" | "us" | "america" => "US".to_owned(),
        "united kingdom" | "uk" | "gb" | "britain" => "GB".to_owned(),
        "spain" | "es" => "ES".to_owned(),
        "france" | "fr" => "FR".to_owned(),
        "germany" | "de" => "DE".to_owned(),
        "japan" | "jp" => "JP".to_owned(),
        "south korea" | "korea" | "kr" => "KR".to_owned(),
        "mexico" | "mx" => "MX".to_owned(),
        "india" | "in" => "IN".to_owned(),
        _ => trimmed.to_owned(),
    }
}

fn fetch_projections(subject: &str) -> Result<Value, String> {
    let normalized = normalize_country_code(subject);
    let upper = normalized.to_ascii_uppercase();
    if COUNTRIES.contains(&upper.as_str()) {
        let cov_url = format!(
            "{SUPABASE_REST}/news_coverage_monthly?select=month,share&country_code=eq.{upper}&order=month.asc"
        );
        let gdp_url = format!(
            "{SUPABASE_REST}/country_indicators?select=year,value&country_code=eq.{upper}&indicator=eq.NY.GDP.MKTP.KD.ZG&order=year.asc"
        );
        if let Ok(rows) = fetch_json(&cov_url, true) {
            let history: Vec<HistoryPoint> = rows
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|r| {
                    Some(HistoryPoint {
                        date: r.get("month")?.as_str()?.to_owned(),
                        value: r.get("share")?.as_f64()?,
                    })
                })
                .collect();
            if !history.is_empty() {
                let (forecast, backtest) = compute_projection(&history);
                let gdp_rows = fetch_json(&gdp_url, true).unwrap_or(Value::Array(vec![]));
                let latest_gdp = gdp_rows
                    .as_array()
                    .and_then(|a| a.last())
                    .and_then(|r| {
                        Some(json!({
                            "year": r.get("year")?.as_i64()?,
                            "gdp_growth_pct": r.get("value")?.as_f64()?,
                            "source": "World Bank WDI (CC BY 4.0)"
                        }))
                    });
                let latest = history.last().cloned();
                return Ok(json!({
                    "kind": "projection",
                    "subject": upper,
                    "source": "The GDELT Project (GDELT 2.0) via Like Polling",
                    "history_months": history.len(),
                    "latest": latest,
                    "recent_history": history.iter().rev().take(6).rev().cloned().collect::<Vec<_>>(),
                    "forecast": forecast,
                    "backtest": backtest,
                    "macro": latest_gdp,
                    "method": "3-year same-month seasonal average with empirical 80% backtest band (not a parametric confidence interval)."
                }));
            }
        }
    }

    // Live /api/services-data (Dior, BR, PT + World Bank GDP)
    let data = fetch_json(&format!("{SITE}/api/services-data"), false)?;
    let key = if normalized.is_empty() { "BR" } else { normalized.as_str() };
    let entry = data
        .get("coverage")
        .and_then(|c| c.get(key).or_else(|| c.get(&upper)).or_else(|| c.get("BR")).or_else(|| c.get("Dior")))
        .ok_or_else(|| "No projection series available right now.".to_owned())?;
    let resolved_key = if data.get("coverage").and_then(|c| c.get(key)).is_some() {
        key
    } else if data.get("coverage").and_then(|c| c.get(&upper)).is_some() {
        upper.as_str()
    } else {
        "BR"
    };
    let history: Vec<HistoryPoint> = entry
        .get("history")
        .and_then(|h| h.as_array())
        .into_iter()
        .flatten()
        .filter_map(|r| {
            Some(HistoryPoint {
                date: r.get("date")?.as_str()?.to_owned(),
                value: r.get("value")?.as_f64()?,
            })
        })
        .collect();
    let (forecast, backtest) = compute_projection(&history);
    let latest = history.last().cloned();
    Ok(json!({
        "kind": "projection",
        "subject": resolved_key,
        "source": "The GDELT Project (GDELT 2.0) & World Bank WDI via Like Polling",
        "history_months": history.len(),
        "latest": latest,
        "recent_history": history.iter().rev().take(6).rev().cloned().collect::<Vec<_>>(),
        "forecast": forecast,
        "backtest": backtest,
        "macro": data.get("macro"),
        "method": "3-year same-month seasonal average with empirical 80% backtest band (not a parametric confidence interval)."
    }))
}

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
pub async fn decision_rankings(mode: String, first: String, second: String) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || load_decision_rankings(&mode, &first, &second))
        .await.map_err(|_| "Couldn’t load rankings right now.".to_owned())?
}

fn load_decision_rankings(mode: &str, first: &str, second: &str) -> Result<Value, String> {
    let first = normalize_country_code(first).to_ascii_uppercase();
    if !COUNTRIES.contains(&first.as_str()) {
        return Err("Choose a country.".into());
    }
    match mode {
        "compare" | "economy" => gdp_rankings(mode, &first, second),
        "stock-indexes" => Err("Like Polling does not publish a live stock index chart yet.".into()),
        "ai-builders" => {
            let latest = fetch_json(&format!("{SUPABASE_REST}/github_ai_repos_weekly?select=day&order=day.desc&limit=1"), true)?;
            let day = latest.get(0).and_then(|row| row["day"].as_str())
                .filter(|day| day.len() == 10 && day.bytes().all(|c| c.is_ascii_digit() || c == b'-'))
                .ok_or("No AI Builders ranking is available yet.")?;
            chart_rankings(&format!("github_ai_repos_weekly?select=rank,full_name,description,stars&day=eq.{day}&order=rank.asc&limit=3"), "full_name", "description", &first, false, None)
        }
        "worldwide" => {
            let data = fetch_json(&format!("{SITE}/api/v1/worldwide"), false)?;
            Ok(project_chart(&data["items"], "title", "channel_title", &first, false, None))
        }
        "gaming" => {
            let data = fetch_json(&format!("{SITE}/api/v1/gaming"), false)?;
            Ok(project_chart(&data["countries"][&first], "title", "channel_title", &first, true, None))
        }
        "creator-news" | "news-shorts" => {
            let lang = match first.as_str() {
                "BR" => "pt",
                "PT" if mode == "news-shorts" => "pt-PT",
                "PT" => "pt",
                "ES" | "MX" => "es",
                "FR" => "fr",
                "DE" => "de",
                "JP" => "ja",
                "KR" => "ko",
                "RU" => "ru",
                "UA" => "uk",
                "CN" => "zh",
                _ => "en",
            };
            let endpoint = |lang: &str| if mode == "creator-news" {
                format!("news_wire?select=title,source&lang=eq.{lang}&category=eq.creators&order=published_at.desc&limit=3")
            } else {
                format!("news_shorts?select=rank,title,channel_title&lang=eq.{lang}&order=rank.asc&limit=3")
            };
            let credit = if mode == "creator-news" { "source" } else { "channel_title" };
            let result = chart_rankings(&endpoint(lang), "title", credit, &first, false, None)?;
            if lang != "en" && result["items"].as_array().is_some_and(Vec::is_empty) {
                chart_rankings(&endpoint("en"), "title", credit, &first, false, Some("Showing the English chart."))
            } else {
                Ok(result)
            }
        }
        _ => {
            let (table, name, detail, filter) = match mode {
                "trending" => ("youtube_trending", "title", "channel_title", ""),
                "music" => ("youtube_music_chart", "title", "channel_title", ""),
                "news" => ("news_world", "title", "source", ""),
                "fashion" => ("fashion_videos", "title", "channel_title", ""),
                "food" => ("food_videos", "title", "channel_title", ""),
                "politicians" => ("politics_trending", "name", "headlines", ""),
                "surfing" => ("surfing_videos", "title", "channel_title", ""),
                "marketing" => ("marketing_videos", "title", "channel_title", ""),
                "education" => ("education_videos", "title", "channel_title", ""),
                "education-subjects" => ("education_subjects", "subject", "example_news_source", ""),
                _ => return Err("Choose a ranking to start.".into()),
            };
            let country = if mode == "fashion" && first == "PT" { "GB" } else { &first };
            let endpoint = format!("{table}?select=rank,{name},{detail}&country_code=eq.{country}{filter}&order=rank.asc&limit=3");
            chart_rankings(&endpoint, name, detail, country, true, (country != first).then_some("The Fashion chart uses the United Kingdom here; pick a country to change it."))
        }
    }
}

fn chart_rankings(endpoint: &str, name: &str, detail: &str, country: &str, local: bool, note: Option<&str>) -> Result<Value, String> {
    let data = fetch_json(&format!("{SUPABASE_REST}/{endpoint}"), true)?;
    Ok(project_chart(&data, name, detail, country, local, note))
}

fn project_chart(data: &Value, name: &str, detail: &str, country: &str, local: bool, note: Option<&str>) -> Value {
    let clean = |value: &Value| value.as_str().map(|s| s.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(180).collect::<String>()).filter(|s| !s.is_empty());
    let items = data.as_array().into_iter().flatten().filter_map(|row| {
        let name = clean(&row[name])?;
        let detail = clean(&row[detail]);
        Some(json!({ "name": name, "credit": detail, "mentions": row["headlines"].as_u64(),
            "stars": row["stars"].as_u64(), "countries": row["country_count"].as_u64() }))
    }).take(3).collect::<Vec<_>>();
    json!({ "country": local.then_some(country), "items": items, "note": note })
}

fn gdp_rankings(mode: &str, first: &str, second: &str) -> Result<Value, String> {
        let compare = mode == "compare";
        let second = normalize_country_code(second).to_ascii_uppercase();
        if compare && (first == second || !COUNTRIES.contains(&second.as_str())) {
            return Err("Choose two different countries.".into());
        }
        let countries = if compare { format!("country_code=in.({first},{second})") } else {
            format!("country_code=in.({})", COUNTRIES.join(","))
        };
        let endpoint = format!("country_indicators?select=country_code,year,value&{countries}&indicator=eq.NY.GDP.MKTP.KD.ZG&order=year.desc&limit=140");
        let data = fetch_json(&format!("{SUPABASE_REST}/{endpoint}"), true)?;
        let mut periods = BTreeMap::<i64, BTreeMap<String, f64>>::new();
        for row in data.as_array().into_iter().flatten() {
            let Some(code) = row.get("country_code").and_then(Value::as_str).filter(|code| COUNTRIES.contains(code)) else { continue };
            let Some(time) = row["year"].as_i64() else { continue };
            let Some(value) = row["value"].as_f64()
                .filter(|value| value.is_finite()) else { continue };
            periods.entry(time).or_default().insert(code.into(), value);
        }
        let minimum = if compare { 2 } else { 3 };
        let Some((period, latest)) = periods.iter().rev().find(|(_, rows)| rows.len() >= minimum) else { return Err("Not enough comparable results yet.".into()) };
        let mut rows: Vec<_> = latest.iter().collect();
        rows.sort_by(|a, b| b.1.total_cmp(a.1).then_with(|| a.0.cmp(b.0)));
        Ok(json!({
            "year": period,
            "items": rows.into_iter().take(3).map(|(code, value)| {
                json!({ "country": code, "value": value, "score": value })
            }).collect::<Vec<_>>()
        }))
}

#[tauri::command]
pub async fn live_section(section: String, query: String) -> Result<Value, String> {
    let sec = section.trim().to_ascii_lowercase();
    let q = query.trim().to_owned();
    tauri::async_runtime::spawn_blocking(move || match sec.as_str() {
        "projections" => fetch_projections(&q),
        "share-bars" => {
            let code = if q.is_empty() { "BR".to_owned() } else { normalize_country_code(&q).to_ascii_uppercase() };
            if !COUNTRIES.contains(&code.as_str()) {
                return Err("Choose a supported country (e.g. Brazil, Portugal, United States, BR, US, PT).".into());
            }
            fetch_json(&format!("{SITE}/api/share-bars?country={code}"), false)
        }
        "news" | "education" => {
            let code = if q.is_empty() { "BR".to_owned() } else { normalize_country_code(&q).to_ascii_uppercase() };
            if !COUNTRIES.contains(&code.as_str()) {
                return Err("Choose a supported country (e.g. Brazil, Portugal, United States, BR, US, PT).".into());
            }
            fetch_json(&format!("{SITE}/api/v1/{sec}?country={code}"), false)
        }
        "gaming" | "worldwide" => {
            let data = fetch_json(&format!("{SITE}/api/v1/{sec}"), false)?;
            Ok(sanitize_youtube_value(data))
        }
        "trending" | "music" => {
            let code = if q.is_empty() { "BR".to_owned() } else { normalize_country_code(&q).to_ascii_uppercase() };
            if !COUNTRIES.contains(&code.as_str()) {
                return Err("Choose a supported country (e.g. Brazil, Portugal, United States, BR, US, PT).".into());
            }
            let data = fetch_json(&format!("{SITE}/api/v1/{sec}?country={code}"), false)?;
            Ok(sanitize_youtube_value(data))
        }
        "channel" => {
            let handle = q.trim_start_matches('@');
            if !(1..=30).contains(&handle.len())
                || !handle
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_' | b'.'))
            {
                return Err("Enter a YouTube handle like @MrBeast.".into());
            }
            let data = fetch_json(&format!("{SITE}/api/v1/channel?handle=@{handle}"), false)?;
            Ok(sanitize_youtube_value(data))
        }
        _ => Err("That Like Polling query isn’t available.".into()),
    })
    .await
    .map_err(|_| "Couldn’t load the live Like Polling data.".to_owned())?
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
pub fn open_output(path: String) -> Result<(), String> {
    let target = Path::new(&path);
    if !target.is_absolute() || !target.is_file()
        || !matches!(target.extension().and_then(|ext| ext.to_str()), Some("pptx" | "docx" | "txt"))
    {
        return Err("That saved file isn’t available.".into());
    }
    open_default(target)
}

#[tauri::command]
pub fn open_folder(path: String) -> Result<(), String> {
    let target = Path::new(&path);
    if !target.exists() {
        return Err("That folder doesn’t exist yet.".into());
    }
    #[cfg(windows)]
    {
        Command::new("explorer.exe")
            .arg(target)
            .spawn()
            .map_err(|_| "Couldn’t open Windows Explorer.".to_owned())?;
    }
    #[cfg(not(windows))]
    {
        open_default(target)?;
    }
    Ok(())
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn seasonal_projection_computes_12_months_and_backtest() {
        let mut history = Vec::new();
        for year in 2022..=2025 {
            for month in 1..=12 {
                let value = 0.02 + (month as f64) * 0.001 + ((year - 2022) as f64) * 0.0005;
                history.push(HistoryPoint {
                    date: format!("{year:04}-{month:02}-01"),
                    value,
                });
            }
        }
        let (forecast, backtest) = compute_projection(&history);
        assert_eq!(forecast.len(), 12);
        assert_eq!(forecast[0].date, "2026-01-01");
        assert!(forecast[0].low <= forecast[0].value && forecast[0].value <= forecast[0].high);
        let bt = backtest.unwrap();
        assert_eq!(bt.months_tested, 12);
        assert!(bt.mean_abs_error >= 0.0);
    }

    #[test]
    fn strips_prohibited_youtube_derived_metrics() {
        let raw = json!({
            "items": [{
                "video_id": "abc12345678",
                "title": "Sample",
                "views": 1000,
                "views_per_hour": 50,
                "views_per_day": 1200,
                "like_rate": 0.05
            }],
            "metrics": {
                "views_30d": 5000,
                "earnings_usd": {"low": 10, "high": 20},
                "avg_views_per_video": 500
            },
            "formulas": {"earnings_usd": "..."}
        });
        let clean = sanitize_youtube_value(raw);
        let item = &clean["items"][0];
        assert_eq!(item["views"], 1000);
        assert!(item.get("views_per_hour").is_none());
        assert!(item.get("views_per_day").is_none());
        assert!(item.get("like_rate").is_none());
        assert!(clean["metrics"].get("earnings_usd").is_none());
        assert!(clean["metrics"].get("avg_views_per_video").is_none());
        assert!(clean.get("formulas").is_none());
    }
}
