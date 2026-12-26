use crate::{
    foundation::Settings,
    state::{Action, Engine},
    ui::Panel,
};
use gpui_kit::{Modifiers, TestAppContext, VisualTestContext};

fn click(vc: &mut VisualTestContext, selector: &'static str) {
    vc.update(|w, cx| w.draw(cx).clear(cx));
    let pos = vc
        .debug_bounds(selector)
        .unwrap_or_else(|| panic!("No {selector}"))
        .center();
    vc.simulate_mouse_move(pos, None, Modifiers::default());
    vc.simulate_click(pos, Modifiers::default());
    vc.run_until_parked();
}
#[gpui_kit::test]
fn navigation_mouse_keyboard_and_saves(cx: &mut TestAppContext) {
    cx.update(gpui_kit::init);
    let (tx, rx) = std::sync::mpsc::channel();
    let e = Engine::new(
        tx,
        Settings {
            theme: "dark".into(),
            ..Default::default()
        },
        true,
        false,
    );
    let (panel, vc) = cx.add_window_view(|_, cx| Panel::new(&e, 0, cx));
    vc.run_until_parked();
    click(vc, "settings.timeFormat-0");
    let Action::Save(s) = rx.try_recv().unwrap() else {
        panic!("expected save")
    };
    assert_eq!(s.time_format, "12-hour");
    click(vc, "nav-tray");
    vc.update(|_, cx| assert_eq!(panel.read(cx).section, 2));
    vc.simulate_keystrokes("ctrl-5");
    vc.update(|_, cx| assert_eq!(panel.read(cx).section, 4));
    click(vc, "check");
    assert!(matches!(rx.try_recv(), Ok(Action::Check)));
    vc.simulate_keystrokes("f5");
    assert!(matches!(rx.try_recv(), Ok(Action::Refresh)))
}
#[test]
fn provider_drag_preserves_unaffected_items() {
    let mut p = vec![1, 2, 3, 4];
    crate::ui::providers::shift(&mut p, 3, 1);
    assert_eq!(p, [1, 4, 2, 3]);
    crate::ui::providers::shift(&mut p, 10, 0);
    assert_eq!(p, [1, 4, 2, 3]);
}
#[gpui_kit::test]
fn filters_enabled_accounts_and_edits_interval(cx: &mut TestAppContext) {
    cx.update(gpui_kit::init);
    let (tx, rx) = std::sync::mpsc::channel();
    let e = Engine::new(
        tx,
        Settings {
            theme: "dark".into(),
            ..Default::default()
        },
        true,
        false,
    );
    let (_, vc) = cx.add_window_view(|_, cx| Panel::new(&e, 1, cx));
    vc.run_until_parked();
    click(vc, "enable-0");
    let Action::Save(s) = rx.try_recv().unwrap() else {
        panic!("expected save")
    };
    assert!(s.providers[0].enabled);
    click(vc, "filterEnabled");
    assert!(vc.debug_bounds("enable-1").is_none());
    click(vc, "notifications.refreshInterval-value");
    vc.simulate_input("120");
    vc.simulate_keystrokes("enter");
    let Action::Save(s) = rx.try_recv().unwrap() else {
        panic!("expected saved interval")
    };
    assert_eq!(s.refresh.minute, 120)
}
