use crate::{foundation::Layout, providers::Card};
pub fn color(used: f64, dark: bool) -> u32 {
    let index = if used < 50. {
        0
    } else if used < 80. {
        1
    } else if used < 95. {
        2
    } else {
        3
    };
    if dark {
        [0x4caf50, 0xffc107, 0xff9800, 0xf44336][index]
    } else {
        [0x22a06b, 0xe5a000, 0xf57c00, 0xe53935][index]
    }
}
pub fn bars<'a>(layout: &'a Layout, cards: &'a [Card]) -> Vec<(&'a str, f64, Option<f64>)> {
    let mut bars = vec![];
    if layout.mode == "manual" {
        let mut total = 0.;
        for (name, w) in &layout.bars {
            total += w;
            if let Some(card) = cards
                .iter()
                .find(|c| c.name == *name && !c.metrics.is_empty())
            {
                for m in &card.metrics {
                    bars.push((name.as_str(), w / card.metrics.len() as f64, Some(m.used)))
                }
            } else {
                bars.push((name.as_str(), *w, None))
            }
        }
        if !bars.is_empty() && total < 100. {
            bars.push(("", 100. - total, None))
        }
    } else {
        for c in cards {
            for m in &c.metrics {
                bars.push((c.name.as_str(), 1., Some(m.used)))
            }
        }
    }
    if bars.is_empty() {
        bars.push(("", 1., None))
    }
    bars
}
pub fn pixels(layout: &Layout, cards: &[Card]) -> Vec<u8> {
    let bars = bars(layout, cards);
    let mut pixels = vec![0u8; 4096];
    let mut put = |x: usize, y: usize, c: u32| {
        let i = (y * 32 + x) * 4;
        pixels[i..i + 4].copy_from_slice(&[(c >> 16) as u8, (c >> 8) as u8, c as u8, 255])
    };
    for y in 2..30 {
        for x in 2..30 {
            put(x, y, 0x3c3c46)
        }
    }
    let gap = |i: usize| {
        if bars.get(i + 1).is_some_and(|b| b.0 == bars[i].0) {
            1usize
        } else {
            2
        }
    };
    let available = 20usize
        .saturating_sub((0..bars.len() - 1).map(gap).sum())
        .max(1);
    let total: f64 = bars.iter().map(|b| b.1).sum();
    let mut top = 6;
    for (i, (_, weight, used)) in bars.iter().enumerate() {
        let h = (available as f64 * weight / total).round().max(1.) as usize;
        let end = if i + 1 == bars.len() {
            26
        } else {
            (top + h).min(26)
        };
        for y in top..end {
            for x in 4..28 {
                let fill = used.filter(|n| x < 4 + (24. * n / 100.).round() as usize);
                put(x, y, fill.map_or(0x50505a, |v| color(v, true)))
            }
        }
        top = end + gap(i);
        if top >= 26 {
            break;
        }
    }
    pixels
}
