pub mod icon;
pub mod tooltip;
use crate::state::Action;
use crate::{foundation::Settings, providers::Card};
use std::sync::mpsc::Sender;
use tray_icon::{
    Icon, MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent,
    menu::{Menu, MenuEvent, MenuItem, PredefinedMenuItem},
};
pub fn entries(linux: bool) -> impl Iterator<Item = (&'static str, &'static str)> {
    linux.then_some(("usage", "Usage")).into_iter().chain([
        ("settings", "Settings"),
        ("refresh", "Refresh"),
        ("exit", "Exit"),
    ])
}
pub fn create(s: &Settings, cards: &[Card]) -> anyhow::Result<TrayIcon> {
    let menu = Menu::new();
    for (id, label) in entries(cfg!(target_os = "linux")) {
        if id == "exit" {
            menu.append(&PredefinedMenuItem::separator())?
        }
        menu.append(&MenuItem::with_id(id, label, true, None))?
    }
    let icon = Icon::from_rgba(icon::pixels(&s.visual.icon_layout, cards), 32, 32)?;
    Ok(TrayIconBuilder::new()
        .with_menu(Box::new(menu))
        .with_menu_on_left_click(false)
        .with_icon(icon)
        .build()?)
}
pub fn listen(tx: Sender<Action>) {
    let events = tx.clone();
    MenuEvent::set_event_handler(Some(std::sync::Arc::new(move |event: MenuEvent| {
        let _ = events.send(match event.id.0.as_str() {
            "settings" => Action::Open,
            "usage" => Action::Toggle,
            "refresh" => Action::Refresh,
            "exit" => Action::Exit,
            _ => return,
        });
    })));
    TrayIconEvent::set_event_handler(Some(move |event: TrayIconEvent| {
        let action = match event {
            TrayIconEvent::Enter { .. } => Action::Hover(true),
            TrayIconEvent::Leave { .. } => Action::Hover(false),
            TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } => {
                if cfg!(target_os = "linux") {
                    Action::Toggle
                } else {
                    Action::Open
                }
            }
            _ => return,
        };
        let _ = tx.send(action);
    }));
}
