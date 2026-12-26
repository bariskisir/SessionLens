use crate::providers::{Card, Metric};
pub fn cards(multi: bool) -> Vec<Card> {
    let metric = |label, n, detail: &str| Metric {
        detail: detail.into(),
        ..Metric::new(label, n, None)
    };
    let mut cards = vec![
        Card {
            id: "codex".into(),
            name: "Codex".into(),
            plan: "Plus".into(),
            metrics: vec![metric("5h", 21., "2h 15m"), metric("Weekly", 54., "3d")],
            ..Card::default()
        },
        Card {
            id: "claude".into(),
            name: "Claude".into(),
            plan: "Pro".into(),
            metrics: vec![metric("Session", 81., "1h")],
            ..Card::default()
        },
        Card {
            id: "openrouter".into(),
            name: "OpenRouter".into(),
            balance: "$12.34".into(),
            ..Card::default()
        },
    ];
    if multi {
        cards.extend((0..12).map(|i| Card {
            name: format!("Service {i}"),
            balance: "$1.00".into(),
            ..Card::default()
        }))
    }
    cards
}
#[cfg(feature = "visual-tests")]
pub(super) fn capture(mut desktop: super::Desktop, cx: &mut gpui_kit::App) {
    use super::*;
    let dir = std::path::PathBuf::from("target/visual-tests");
    let _ = std::fs::create_dir_all(&dir);
    cx.spawn(async move |cx| {
        cx.background_executor()
            .timer(Duration::from_millis(900))
            .await;
        for section in 0..6 {
            cx.update(|cx| {
                if let Some((_, p)) = &desktop.main {
                    p.update(cx, |p, cx| {
                        p.section = section;
                        cx.notify()
                    })
                }
            });
            cx.background_executor()
                .timer(Duration::from_millis(350))
                .await;
            cx.update(|cx| {
                if let Some((w, _)) = &desktop.main {
                    w.update(cx, |_, w, cx| {
                        w.draw(cx).clear(cx);
                        w.render_to_image()?
                            .save(dir.join(format!("section-{section}.png")))?;
                        anyhow::Ok(())
                    })
                    .expect("Missing settings window")
                    .expect("Cannot capture settings");
                }
            });
        }
        for theme in ["dark", "light"] {
            for scale in [100, 110] {
                for multi in [false, true] {
                    cx.update(|cx| {
                        desktop.show_tip(false, cx);
                        let t = Tooltip {
                            cards: cards(multi),
                            columns: if multi { 2 } else { 1 },
                            scale: scale as f32 / 100.,
                            dark: theme == "dark",
                            now: 0,
                        };
                        let (width, height) = t.dimensions();
                        let b = Bounds::centered(None, size(px(width), px(height)), cx);
                        desktop.tip = window::popup(t, b, cx).ok().map(|h| (h, b));
                    });
                    cx.background_executor()
                        .timer(Duration::from_millis(350))
                        .await;
                    cx.update(|cx| {
                        if let Some((h, _)) = desktop.tip {
                            let _ = h.update(cx, |_, w, _| match w.render_to_image() {
                                Ok(image) => {
                                    let _ = image.save(dir.join(format!(
                                        "{theme}-{scale}{}.png",
                                        if multi { "-multi" } else { "" }
                                    )));
                                }
                                Err(e) => eprintln!("{e}"),
                            });
                        }
                    });
                }
            }
        }
        cx.update(|cx| cx.quit());
    })
    .detach();
}
