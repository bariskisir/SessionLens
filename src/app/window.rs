use super::platform;
use crate::{
    foundation::{NAME, data, save},
    state::{Action, Engine},
    tray::tooltip::{Tooltip, columns},
    ui::Panel,
};
use gpui_kit::*;
use serde_json::{Value, json};
pub fn persist(w: &Window) {
    let bounds = w.window_bounds();
    let b = match bounds {
        WindowBounds::Maximized(b) | WindowBounds::Fullscreen(b) | WindowBounds::Windowed(b) => b,
    };
    let round = |p: Pixels| f32::from(p).round() as i32;
    let value = json!({
        "revision": 1,
        "maximized": w.is_maximized(),
        "fullScreen": w.is_fullscreen(),
        "bounds": {
            "x": round(b.origin.x),
            "y": round(b.origin.y),
            "width": round(b.size.width),
            "height": round(b.size.height)
        }
    });
    let _ = save(&data("window-state.json"), &value);
}
pub fn fit(mut b: Bounds<Pixels>, area: Bounds<Pixels>) -> Bounds<Pixels> {
    b.size.width = b.size.width.min(area.size.width);
    b.size.height = b.size.height.min(area.size.height);
    b.origin.x = b.origin.x.clamp(area.left(), area.right() - b.size.width);
    b.origin.y = b.origin.y.clamp(area.top(), area.bottom() - b.size.height);
    b
}
fn restored(cx: &App) -> Option<WindowBounds> {
    let v: Value = serde_json::from_slice(&std::fs::read(data("window-state.json")).ok()?).ok()?;
    if v["revision"] != 1 {
        return None;
    }
    let get = |k: &str| {
        v["bounds"][k]
            .as_i64()
            .map(|x| px(x.clamp(-100000, 100000) as f32))
    };
    let b = Bounds::new(
        point(get("x")?, get("y")?),
        size(get("width")?.max(px(650.)), get("height")?.max(px(400.))),
    );
    let area = cx
        .displays()
        .iter()
        .map(|d| d.visible_bounds())
        .filter(|a| a.intersects(&b))
        .max_by_key(|a| {
            let rect = a.intersect(&b);
            (f32::from(rect.size.width) * f32::from(rect.size.height)) as i64
        })?;
    let b = fit(b, area);
    Some(if v["fullScreen"] == true {
        WindowBounds::Fullscreen(b)
    } else if v["maximized"] == true {
        WindowBounds::Maximized(b)
    } else {
        WindowBounds::Windowed(b)
    })
}
pub fn panel(e: &Engine, cx: &mut App) -> anyhow::Result<(AnyWindowHandle, Entity<Panel>)> {
    let bounds = if e.demo { None } else { restored(cx) }.unwrap_or_else(|| {
        WindowBounds::Windowed(Bounds::centered(None, size(px(930.), px(710.)), cx))
    });
    let opts = WindowOptions {
        window_bounds: Some(bounds),
        window_min_size: Some(size(px(660.), px(420.))),
        titlebar: Some(TitlebarOptions {
            title: Some(NAME.into()),
            ..Default::default()
        }),
        app_id: Some("com.bariskisir.sessionlens".into()),
        icon: image::load_from_memory(include_bytes!("../../assets/icon.png"))
            .ok()
            .map(|v| std::sync::Arc::new(v.into_rgba8())),
        ..Default::default()
    };
    gpui_kit::open_window(opts, cx, |w, cx| {
        let tx = e.tx.clone();
        let demo = e.demo;
        w.on_window_should_close(cx, move |w, _| {
            if !demo {
                persist(w)
            }
            let _ = tx.send(Action::Close);
            true
        });
        platform::configure(w, e.s.always_on_top, false);
        cx.new(|cx| Panel::new(e, 0, cx))
    })
}
pub fn place(
    area: Bounds<Pixels>,
    anchor: Option<Bounds<Pixels>>,
    dims: (f32, f32),
    below: bool,
) -> Bounds<Pixels> {
    let area = area.inset(px(8.));
    let (width, height) = (px(dims.0), px(dims.1));
    let mut origin = point(
        area.right() - width,
        if below {
            area.top()
        } else {
            area.bottom() - height
        },
    );
    if let Some(a) = anchor {
        let top = a.top() - px(8.) - height;
        let bottom = a.bottom() + px(8.);
        origin.x = a.center().x - width / 2.;
        origin.y = if below && bottom + height <= area.bottom() || !below && top < area.top() {
            bottom
        } else {
            top
        };
    }
    fit(Bounds::new(origin, size(width, height)), area)
}
pub fn automatic_below(position: &str, os: &str, desktop: &str) -> bool {
    match position {
        "above" => false,
        "below" => true,
        _ => {
            os == "macos"
                || os == "linux"
                    && ["gnome", "unity", "pantheon", "budgie", "xfce", "mate"]
                        .iter()
                        .any(|d| desktop.to_lowercase().contains(d))
        }
    }
}
pub fn tooltip(
    e: &Engine,
    rect: Option<tray_icon::Rect>,
    scale: f32,
    cx: &mut App,
) -> Option<(Tooltip, Bounds<Pixels>)> {
    let anchor = rect.filter(|r| r.size.width > 0).map(|r| {
        #[cfg(windows)]
        let scale =
            platform::monitor_scale(r.position.x as i32, r.position.y as i32).unwrap_or(scale);
        Bounds::new(
            point(
                px(r.position.x as f32 / scale),
                px(r.position.y as f32 / scale),
            ),
            size(
                px(r.size.width as f32 / scale),
                px(r.size.height as f32 / scale),
            ),
        )
    });
    let display = cx
        .displays()
        .into_iter()
        .find(|d| anchor.is_some_and(|a| d.bounds().contains(&a.center())))
        .or_else(|| cx.primary_display())?;
    let area = display.visible_bounds();
    let visual = &e.s.visual;
    let desktop = [
        "XDG_CURRENT_DESKTOP",
        "XDG_SESSION_DESKTOP",
        "DESKTOP_SESSION",
    ]
    .map(|k| std::env::var(k).unwrap_or_default())
    .join(":");
    let below = automatic_below(&visual.position, std::env::consts::OS, &desktop);
    let tip = Tooltip {
        cards: e.cards.clone(),
        scale: visual.scale as f32 / 100.,
        dark: e.dark,
        columns: columns(e.cards.len(), f32::from(area.size.height)),
        now: chrono::Utc::now().timestamp(),
    };
    let b = place(area, anchor, tip.dimensions(), below);
    Some((tip, b))
}
pub fn popup(
    tip: Tooltip,
    b: Bounds<Pixels>,
    cx: &mut App,
) -> anyhow::Result<WindowHandle<Tooltip>> {
    cx.open_window(
        WindowOptions {
            kind: WindowKind::PopUp,
            window_bounds: Some(WindowBounds::Windowed(b)),
            focus: false,
            titlebar: None,
            is_movable: false,
            is_resizable: false,
            is_minimizable: false,
            window_background: WindowBackgroundAppearance::Transparent,
            ..Default::default()
        },
        |w, cx| {
            platform::configure(w, true, true);
            cx.new(|_| tip)
        },
    )
}
