# Project history

[Developer documentation](../README.md#developer-documentation) · [Gameplay reference](gameplay.md) · [Development and release](development-and-release.md)

Pantry Panic began as a web-first arcade game inspired by the collect-and-dodge loop of *Bully*'s ConSumo. The night-market setting, runaway lunchbox, artwork, controls, and sound cues were implemented for this project. The game grew through four private web releases. This snapshot records the latest verified state on 29 November 2026.

## Web release history

| Hosted version | Hosted source commit | Features shipped |
| --- | --- | --- |
| 1 | `2c86669` | Original night-market arena, fresh snacks and spoiled food, delivery carts, growth, matching streaks, local high score and mute setting, keyboard, touch, and gamepad controls, pause and replay, installable offline web build. Android and iOS Capacitor projects were generated and synced. |
| 2 | `bb58e8b` | Replaced carts with trains, added strong knockback, added shields that absorb one train hit, and introduced deadly fruit and a score penalty for rotten fruit. Shields preserved knockback and deadly fruit could take a life through them. |
| 3 | `dd2a2b8` | Replaced timed waves with an eight-snack level bar and score bonuses for level-ups. Added level-based size and speed multipliers, rotten fruit progress loss and the empty-bar life penalty, and straight food trajectories. |
| 4 | `f87a46b` | Added four-second shield protection and the HUD countdown. Moved food entry to the four screen edges, increased base food speed to `75`–`130` units per second, and increased train spawn frequency by `1.5×`. |

The commit abbreviations identify the hosted source revisions. Site version numbers, the npm package version, and native version fields are independent. At this snapshot, the package is `0.1.0`, Android uses `versionName` `1.0` and `versionCode` `1`, and iOS uses marketing version `1.0` and build `1`.

## Current release status

The private web Site is active at version 4 with owner-only access. The application supports desktop and mobile browsers and uses a service worker for offline play after the initial cache installation. [Play Pantry Panic](https://pantry-panic-night-market.tealbatch5.chatgpt.site)

The repository contains Android and iOS projects configured to embed the same build. Asset synchronization is verified. Native compilation, installation testing, signing, and store distribution remain pending. Desktop play uses the web build.

The project currently ships one arena, a single-player run loop, and local high scores and mute settings. The [architecture reference](architecture.md) explains the runtime boundaries. The [release verification matrix](testing.md#release-verification) records browser checks and native validation still needed.
