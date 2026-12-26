# Windows memory measurements

Run `cargo run --release --locked -- --measure-memory` from the repository root on a Windows 11 desktop. It opens and closes the GPUI windows automatically and exits. The CSV is written to `target/memory.csv`. The scenario uses three synthetic cards, bypasses telemetry and provider traffic, and skips settings and credential reads. It measures steady states after a short delay. It does not include allocator peaks or GPU memory.

The Windows app starts with the GPUI message loop and native tray icon. It attaches DirectX on the first request for a visible window and initializes the component library on the first request for settings. After the final window closes, a one-second grace period accommodates quick pointer movements before GPUI releases the graphics device. The settings logo uses GPUI shapes matching the source SVG to avoid allocating a color texture atlas for a single image.

## Local Windows x64 run

The following readings are in MiB. Private working set counts resident pages specific to the process. Total working set also counts shared pages such as mapped system libraries. Private commit includes allocations that may be paged out.

| Stage | Private working set | Total working set | Private commit |
| --- | ---: | ---: | ---: |
| Tray before first hover | 2.59 | 18.71 | 7.14 |
| Tooltip visible | 33.60 | 66.18 | 61.24 |
| Returned to tray | 16.44 | 46.21 | 26.00 |
| Settings visible | 41.49 | 78.64 | 69.47 |
| Settings closed | 26.53 | 60.38 | 35.70 |
| Settings reopened | 45.64 | 82.90 | 73.04 |
| Back in tray | 30.71 | 64.57 | 39.74 |

The earlier development build without lazy graphics used 17.52 MiB private working set at startup and 57.65 MiB after the second close. Enabling lazy graphics in the same development profile measured 2.83 and 35.70 MiB, respectively, before the logo change. The table above is a separate optimized release build.

Repeated measurements can vary with desktop activity, scaling, fonts and graphics drivers. Provider responses, OAuth refresh and TLS operations add memory in real use. No Electron measurement was taken under these conditions.
