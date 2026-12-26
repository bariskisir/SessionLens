use crate::foundation::root;
use std::{
    fs,
    io::Write,
    sync::atomic::{AtomicUsize, Ordering},
};
pub const LEVELS: [&str; 5] = ["error", "warn", "info", "debug", "verbose"];
static LEVEL: AtomicUsize = AtomicUsize::new(2);
pub fn configure(level: &str) {
    LEVEL.store(
        LEVELS.iter().position(|v| *v == level).unwrap_or(2),
        Ordering::Relaxed,
    )
}
pub fn write(level: usize, event: &'static str) {
    append(
        &root().join("Logs"),
        LEVEL.load(Ordering::Relaxed),
        level,
        event,
    )
}
pub fn append(dir: &std::path::Path, threshold: usize, level: usize, event: &'static str) {
    if level > threshold || level >= LEVELS.len() {
        return;
    }
    let _ = fs::create_dir_all(dir);
    let now = chrono::Local::now();
    if let Ok(mut f) = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(dir.join(format!("{}.log", now.format("%F"))))
    {
        let _ = writeln!(f, "{} [{}] {event}", now.to_rfc3339(), LEVELS[level]);
    }
}
