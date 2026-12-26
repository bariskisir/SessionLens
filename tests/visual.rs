use image::imageops::FilterType;
use std::{collections::HashSet, fs};

#[test]
fn every_section_has_a_distinct_render() {
    let shots: HashSet<_> = (0..6)
        .map(|i| fs::read(format!("target/visual-tests/section-{i}.png")).unwrap())
        .collect();
    assert_eq!(shots.len(), 6)
}
#[test]
fn rendered_tooltips_match_electron_reference() {
    for theme in ["light", "dark"] {
        for scale in [100, 110] {
            for suffix in ["", "-multi"] {
                let name = format!("{theme}-{scale}{suffix}.png");
                let original = image::open(format!("tests/reference/{name}"))
                    .unwrap()
                    .to_rgba8();
                let shot = image::open(format!("target/visual-tests/{name}"))
                    .unwrap()
                    .to_rgba8();
                // GPUI includes the transparent Win32 non-client margins in
                // the captured texture. Only the painted panel has CSS bounds.
                let (mut left, mut top, mut right, mut bottom) =
                    (shot.width(), shot.height(), 0, 0);
                for (x, y, pixel) in shot.enumerate_pixels() {
                    if pixel[3] > 127 {
                        left = left.min(x);
                        top = top.min(y);
                        right = right.max(x);
                        bottom = bottom.max(y);
                    }
                }
                assert!(left < right && top < bottom);
                let shot =
                    image::imageops::crop_imm(&shot, left, top, right - left + 1, bottom - top + 1)
                        .to_image();
                let (w, h) = original.dimensions();
                let dpi = shot.width() as f32 / w as f32;
                assert!(
                    (shot.height() as f32 - h as f32 * dpi).abs() <= 2.,
                    "{name}: wrong proportions"
                );
                let actual = image::imageops::resize(&shot, w, h, FilterType::Triangle);
                // Compare rendered colors after scaling to CSS pixels. GPUI and
                // Chromium use different antialiasing for text on Windows.
                let error = actual
                    .iter()
                    .zip(original.iter())
                    .map(|(a, b)| a.abs_diff(*b) as u64)
                    .sum::<u64>() as f64
                    / original.len() as f64;
                assert!(error < 12., "{name}: mean channel difference {error:.2}");
                let amber = crate::tray::icon::color(54., theme == "dark").to_be_bytes();
                let count = |img: &image::RgbaImage| {
                    img.pixels()
                        .filter(|p| {
                            p.0[..3]
                                .iter()
                                .zip(&amber[1..])
                                .all(|(x, y)| x.abs_diff(*y) < 8)
                        })
                        .count()
                };
                let expected = count(&original);
                let observed = count(&actual);
                assert!(
                    observed > expected / 3 && observed < expected * 2,
                    "{name}: wrong weekly bar {observed}/{expected}"
                );
            }
        }
    }
}
