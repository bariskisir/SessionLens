use super::*;

impl Desktop {
    pub(super) fn refresh_system_theme(&mut self) {
        if self.e.s.theme == "system" {
            self.e.dark = foundation::dark("system");
        }
    }
    pub(super) fn prepare_graphics(&mut self, cx: &mut App) {
        self.idle_since = None;
        // GPUI's Windows backend switches DirectX synchronously. Other backends
        // use a different windowing policy, including the macOS Dock icon.
        if cfg!(all(windows, not(test))) && cx.graphical_environment().is_none() {
            cx.request_windowing(WindowingRequest::Windowed(GraphicalEnvironment::detect()))
                .detach_and_log_err(cx);
        }
    }

    pub(super) fn release_if_idle(&mut self, cx: &mut App) {
        if !cfg!(all(windows, not(test))) || self.main.is_some() || self.tip.is_some() {
            self.idle_since = None;
            return;
        }
        if cx.graphical_environment().is_none() {
            return;
        }
        // Do not recreate the graphics device for quick mouse movements.
        if self.idle_since.get_or_insert_with(Instant::now).elapsed() >= Duration::from_secs(1)
            && cx.windows().is_empty()
        {
            cx.request_windowing(WindowingRequest::Headless)
                .detach_and_log_err(cx);
            self.idle_since = None;
        }
    }
}
