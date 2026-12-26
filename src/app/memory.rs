use super::*;
use std::io::Write;
use windows_sys::Win32::Foundation::HANDLE;

// PROCESS_MEMORY_COUNTERS_EX2, available on Windows 11. Keep the process
// diagnostics independent of the optional GPUI testing backend.
#[repr(C)]
#[derive(Default)]
struct Counters {
    bytes: u32,
    faults: u32,
    peak_resident: usize,
    resident: usize,
    quota: [usize; 4],
    pagefile: usize,
    peak_pagefile: usize,
    private_commit: usize,
    private_resident: usize,
    shared_commit: u64,
}
#[link(name = "kernel32")]
unsafe extern "system" {
    fn K32GetProcessMemoryInfo(process: HANDLE, info: *mut Counters, size: u32) -> i32;
    fn GetCurrentProcess() -> HANDLE;
}

fn sample(out: &mut std::fs::File, label: &str) {
    let bytes = size_of::<Counters>() as u32;
    let mut info = Counters {
        bytes,
        ..Default::default()
    };
    // Query this process only. The first fields of EX2 match the base counters.
    let ok = unsafe { K32GetProcessMemoryInfo(GetCurrentProcess(), &mut info, bytes) };
    assert_ne!(ok, 0);
    let mib = |n: usize| n as f64 / 1048576.;
    writeln!(
        out,
        "{label},{:.2},{:.2},{:.2}",
        mib(info.private_resident),
        mib(info.resident),
        mib(info.private_commit)
    )
    .unwrap();
}

pub(super) fn measure(mut desktop: Desktop, cx: &mut App) {
    std::fs::create_dir_all("target").unwrap();
    let mut out = std::fs::File::create("target/memory.csv").unwrap();
    writeln!(
        out,
        "stage,private_working_set_mib,working_set_mib,private_commit_mib"
    )
    .unwrap();
    cx.spawn(async move |cx| {
        for stage in [
            "tray",
            "tooltip",
            "after_hover",
            "settings",
            "closed",
            "reopened",
            "idle",
        ] {
            cx.update(|cx| match stage {
                "tooltip" => {
                    desktop.show_tip(true, cx);
                    assert!(desktop.tip.is_some())
                }
                "after_hover" => desktop.show_tip(false, cx),
                "settings" | "reopened" => {
                    desktop.open(cx);
                    assert!(desktop.main.is_some())
                }
                "closed" | "idle" => {
                    let (handle, _) = desktop.main.take().unwrap();
                    handle.update(cx, |_, w, _| w.remove_window()).unwrap();
                }
                _ => {}
            });
            for _ in 0..15 {
                cx.background_executor()
                    .timer(Duration::from_millis(100))
                    .await;
                cx.update(|cx| desktop.release_if_idle(cx));
            }
            sample(&mut out, stage);
        }
        cx.update(|cx| cx.quit());
    })
    .detach();
}
