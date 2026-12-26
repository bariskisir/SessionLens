use super::*;
use crate::{
    app::{preview, window::*},
    tray::{icon::*, tooltip::*},
};
use gpui_kit::{Bounds, Pixels, point, px, size};
#[test]
fn matches_electron_tooltip_dimensions() {
    for theme in ["dark", "light"] {
        for scale in [100, 110] {
            for multi in [true, false] {
                let suffix = if multi { "-multi" } else { "" };
                let (width, height) =
                    image::image_dimensions(format!("tests/reference/{theme}-{scale}{suffix}.png"))
                        .unwrap();
                let t = Tooltip {
                    cards: preview::cards(multi),
                    columns: if multi { 2 } else { 1 },
                    scale: scale as f32 / 100.,
                    dark: theme == "dark",
                    now: 0,
                };
                assert_eq!(
                    t.dimensions(),
                    (width as f32, height as f32),
                    "{theme} {scale} {suffix}"
                )
            }
        }
    }
}
#[test]
fn automatic_columns_respect_screen_height() {
    assert_eq!(columns(0, 800.), 1);
    assert_eq!(columns(6, 300.), 1);
    assert_eq!(columns(7, 300.), 2);
    assert_eq!(columns(16, 1080.), 2)
}
#[test]
fn usage_palette_boundaries() {
    assert_eq!(
        [49.99, 50., 80., 95.].map(|v| color(v, true)),
        [0x4caf50, 0xffc107, 0xff9800, 0xf44336]
    );
    assert_eq!(
        [0., 79., 94., 100.].map(|v| color(v, false)),
        [0x22a06b, 0xe5a000, 0xf57c00, 0xe53935]
    )
}
#[test]
fn icon_splits_manual_weights_and_preserves_space() {
    let mut layout = Settings::default().visual.icon_layout;
    let c = preview::cards(false);
    assert_eq!(bars(&layout, &c).len(), 3);
    layout.mode = "manual".into();
    layout.bars.insert("Codex".into(), 60.);
    layout.bars.insert("Missing".into(), 20.);
    assert_eq!(
        bars(&layout, &c),
        vec![
            ("Codex", 30., Some(21.)),
            ("Codex", 30., Some(54.)),
            ("Missing", 20., None),
            ("", 20., None)
        ]
    )
}
#[test]
fn renders_rgba_with_transparent_padding() {
    let p = pixels(&Settings::default().visual.icon_layout, &cards(100.));
    assert_eq!(p.len(), 4096);
    assert_eq!(&p[..4], &[0; 4]);
    let i = (6 * 32 + 4) * 4;
    assert_eq!(&p[i..i + 4], &[244, 67, 54, 255])
}
fn rect(x: f32, y: f32, w: f32, h: f32) -> Bounds<Pixels> {
    Bounds::new(point(px(x), px(y)), size(px(w), px(h)))
}
#[test]
fn placement_avoids_screen_edges_and_flips() {
    let screen = rect(-1000., 0., 1000., 800.);
    assert_eq!(
        place(screen, Some(rect(-15., 0., 15., 15.)), (200., 200.), false),
        rect(-208., 23., 200., 200.)
    );
    assert_eq!(
        place(
            screen,
            Some(rect(-1000., 780., 15., 15.)),
            (200., 200.),
            true
        ),
        rect(-992., 572., 200., 200.)
    );
    assert_eq!(
        place(screen, None, (200., 200.), false),
        rect(-208., 592., 200., 200.)
    )
}
#[test]
fn restored_window_is_clamped_to_visible_area() {
    let area = rect(20., 40., 700., 440.);
    assert_eq!(fit(rect(-5000., 80., 1200., 600.), area), area)
}
#[test]
fn tooltip_position_overrides_desktop_conventions() {
    assert!(automatic_below("auto", "macos", ""));
    assert!(!automatic_below("auto", "windows", ""));
    assert!(automatic_below("auto", "linux", "ubuntu:GNOME"));
    assert!(!automatic_below("above", "linux", "gnome"));
    assert!(automatic_below("below", "windows", ""))
}
