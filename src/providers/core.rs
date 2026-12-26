use chrono::{DateTime, NaiveDate};
use serde_json::Value;
pub fn num(v: &Value) -> Option<f64> {
    v.as_f64()
        .or_else(|| v.as_str()?.trim().parse().ok())
        .filter(|v| v.is_finite())
}
pub fn number(v: &Value, keys: &str) -> Option<f64> {
    keys.split_whitespace().find_map(|k| num(&v[k]))
}
pub fn text<'a>(v: &'a Value, keys: &str) -> &'a str {
    keys.split_whitespace()
        .find_map(|k| v[k].as_str().map(str::trim).filter(|s| !s.is_empty()))
        .unwrap_or_default()
}
pub fn title(s: &str) -> String {
    let mut c = s.chars();
    match c.next() {
        Some(a) => format!("{}{}", a.to_uppercase(), c.as_str()),
        None => String::new(),
    }
}
pub fn date(v: &Value) -> Option<i64> {
    if let Some(n) = num(v) {
        return Some(if n > 1e11 {
            (n / 1000.) as i64
        } else {
            n as i64
        });
    }
    let s = v.as_str()?;
    DateTime::parse_from_rfc3339(s)
        .ok()
        .map(|t| t.timestamp())
        .or_else(|| {
            Some(
                NaiveDate::parse_from_str(s, "%Y-%m-%d")
                    .ok()?
                    .and_hms_opt(0, 0, 0)?
                    .and_utc()
                    .timestamp(),
            )
        })
}
pub fn items(v: &Value) -> &[Value] {
    v.as_array().map_or(&[], Vec::as_slice)
}
pub fn either<'a>(v: &'a Value, k: &str) -> &'a Value {
    v.get(k).filter(|x| !x.is_null()).unwrap_or(v)
}
pub fn percent(x: f64) -> f64 {
    if (0.0..=1.).contains(&x) { x * 100. } else { x }
}
pub fn ratio(n: f64, d: f64) -> Option<f64> {
    (d > 0.).then_some(100. * n / d)
}
pub fn money(n: f64, unit: &str) -> String {
    let sym = match unit.to_lowercase().as_str() {
        "" | "usd" => "$",
        "eur" => "€",
        "gbp" => "£",
        "jpy" | "cny" => "¥",
        "krw" => "₩",
        "inr" => "₹",
        "rub" => "₽",
        "try" => "₺",
        "brl" => "R$",
        "cad" => "C$",
        "aud" => "A$",
        "chf" => "CHF",
        "sek" | "nok" | "dkk" => "kr",
        "pln" => "zł",
        "mxn" => "MX$",
        "zar" => "R",
        "aed" => "AED",
        "sar" => "SAR",
        _ => return format!("{n:.2} {unit}"),
    };
    format!("{sym}{n:.2}")
}
