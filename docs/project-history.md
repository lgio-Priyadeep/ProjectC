# Project history

[Developer documentation](../README.md#developer-documentation) · [Gameplay reference](gameplay.md) · [Level editor guide](level-editor.md) · [Development and release](development-and-release.md)

Pantry Panic began as a web-first arcade game inspired by the collect-and-dodge loop of *Bully*'s ConSumo. The night market, runaway lunchbox, artwork, and sound cues were created for this project.

## Web release history

| Hosted version | Hosted source commit | Features shipped |
| --- | --- | --- |
| 1 | `2c86669` | Original night-market arena, fresh snacks and spoiled food, delivery carts, growth, matching streaks, local high score and mute setting, keyboard, touch, and gamepad controls, pause and replay, installable offline web build. Android and iOS Capacitor projects were generated and synced. |
| 2 | `bb58e8b` | Replaced carts with trains, added strong knockback, added shields that absorb one train hit, and introduced deadly fruit and a score penalty for rotten fruit. Shields preserved knockback and deadly fruit could take a life through them. |
| 3 | `dd2a2b8` | Replaced timed waves with an eight-snack level bar and score bonuses for level-ups. Added level-based size and speed multipliers, rotten fruit progress loss and the empty-bar life penalty, and straight food trajectories. |
| 4 | `f87a46b` | Added four-second shield protection and the HUD countdown. Moved food entry to the four screen edges, increased base food speed to `75`–`130` units per second, and increased train spawn frequency by `1.5×`. |
| 5 | `0887878` | Added 15-fruit-point progression, size-tier scoring, Sweep and flavor multipliers, and Favorite fruit results. Shipped the level editor with authored campaigns, tasks, bosses, custom power-ups, starting setups, playtest logs, undo and redo, and level-file import and export. |

The commit abbreviations identify the hosted source revisions. Site releases, the npm package, and native builds have independent version numbers. [Build and platform settings](development-and-release.md)

## Current release status

On 10 December 2026, Sites confirmed a successful owner-only production deployment for version 5 (`0887878`). The release checkout passed all 38 tests and produced the same web build as the local production preview. The live Site loaded the arcade title screen and enabled the editor's wave playtest control. [Hosted release](https://pantry-panic-night-market.tealbatch5.chatgpt.site)

## Repository milestones and verification

The repository's arcade mode uses 15-fruit-point progression, size-tier scoring in hundredths, Sweep and flavor multipliers, a growing player, a filled level number, a shield countdown ring, and Favorite fruit results. [Gameplay reference](gameplay.md)

The repository also includes the browser level editor and campaign playtests. Authors can place walls and pickups, control event timing and repeats, trigger events from ordered mini-tasks, configure boss switch phases, and add named and colored power-ups. The editor supports wave and full-campaign playtests with selectable starting setups, event logs, undo and redo, autosave, and versioned level files for sharing. [Level editor guide](level-editor.md)

| Date | Target | Verified |
| --- | --- | --- |
| 30 November 2026 | Local web production preview | Model tests and production build passed. Edge verified the starting HUD, pause and resume, and starting a new arcade run after an offline reload. |
| 8 December 2026 | Repository web build with the advanced editor | The 29 model tests and production build passed. A local Edge dev-server playtest verified timeline editing, task-triggered train repeats, a custom shield pickup, boss completion, draft reload, wave duplication, and editor layout at a 390 px viewport. |
| 10 December 2026 | Local production preview from the working tree based on `8c9c0dc` | All 38 tests and the production build passed. Edge verified arcade start, pause, and resume, sample level import, setup undo and redo, wave completion and its log, and draft restoration and campaign completion after an offline reload. |

The Android and iOS shells package the same web output after asset sync. Native verification for the editor requires sync, compilation, and install testing on each platform. [Native synchronization](development-and-release.md#native-synchronization) · [Verification matrix](testing.md#release-verification)
