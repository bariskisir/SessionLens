use super::*;
pub(super) fn instance(tx: Sender<Action>) -> anyhow::Result<bool> {
    let Some(lock) = lock_instance(&data("running.lock"))? else {
        if !hidden() {
            std::fs::write(data("show"), b"open")?
        }
        return Ok(false);
    };
    thread::spawn(move || {
        let _lock = lock;
        loop {
            thread::sleep(Duration::from_millis(400));
            if std::fs::remove_file(data("show")).is_ok() && tx.send(Action::Open).is_err() {
                break;
            }
        }
    });
    Ok(true)
}
pub(crate) fn lock_instance(file: &std::path::Path) -> anyhow::Result<Option<std::fs::File>> {
    std::fs::create_dir_all(file.parent().unwrap_or(std::path::Path::new(".")))?;
    let lock = std::fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(file)?;
    match lock.try_lock() {
        Ok(()) => Ok(Some(lock)),
        Err(std::fs::TryLockError::WouldBlock) => Ok(None),
        Err(std::fs::TryLockError::Error(err)) => Err(err.into()),
    }
}
pub(super) fn hidden() -> bool {
    std::env::args().any(|a| hidden_flag(&a))
}
pub(crate) fn hidden_flag(a: &str) -> bool {
    matches!(a, "--hidden" | "-Embedding" | "/Embedding")
}
pub(super) fn load(demo: bool) -> (Settings, bool) {
    if demo {
        return (
            Settings {
                start_minimized: false,
                theme: "dark".into(),
                ..Default::default()
            },
            false,
        );
    }
    initialize(&data("settings.json"), |a| {
        if a.kind == "oauth" {
            a.id.as_deref().is_some_and(oauth::configured)
        } else {
            a.key().is_some()
        }
    })
}
pub(crate) fn initialize(
    path: &std::path::Path,
    configured: impl Fn(&foundation::Account) -> bool,
) -> (Settings, bool) {
    if path.exists() {
        return Settings::read(path)
            .map(|s| (s, false))
            .unwrap_or_else(|_| (Settings::default(), true));
    }
    let mut s = Settings::default();
    for a in &mut s.providers {
        a.enabled = configured(a)
    }
    let invalid = save(path, &s).is_err();
    (s, invalid)
}
