use super::{Desktop, Engine, Settings, mpsc, preview};
use gpui_kit::TestAppContext;

#[gpui_kit::test]
fn live_popup_refreshes_without_replacing_window(cx: &mut TestAppContext) {
    cx.update(|cx| {
        let (tx, _) = mpsc::channel();
        let mut desktop = Desktop::new(Engine::new(
            tx,
            Settings {
                theme: "light".into(),
                ..Default::default()
            },
            true,
            false,
        ));
        desktop.e.cards = preview::cards(false);
        desktop.show_tip(true, cx);
        let (handle, bounds) = desktop.tip.unwrap();
        desktop.e.cards[0].metrics[0].used = 99.;
        desktop.e.dark = true;
        desktop.show_tip(true, cx);
        let (same, updated_bounds) = desktop.tip.unwrap();
        assert_eq!(handle.window_id(), same.window_id());
        assert_eq!(bounds, updated_bounds);
        let view = same.read(cx).unwrap();
        assert!(view.dark);
        assert_eq!(view.cards[0].metrics[0].used, 99.);
        desktop.e.cards.clear();
        desktop.show_tip(true, cx);
        assert!(desktop.tip.is_none());
    });
}
