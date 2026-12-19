# Pantry Panic 2D editor roadmap

[Session handoff](editor-handoff.md) · [Current editor](level-editor.md) · [Architecture](architecture.md) · [Testing](testing.md)

**Goal** — A designer can build a new market with distinct art, moving guards, animated gates, sound cues and a boss encounter, then share it offline without editing TypeScript. The existing stage, wave, template, trigger and playtest systems are the starting point. All phases below are proposed work.

Implement in numbered order by default. The dependency column shows the earliest safe starting point for independent work. Each row contains three or four features. The exit check is a playable demonstration or a recoverable failure case.

## What already works in the v4 checkout

| Current workflow | Next improvement |
|---|---|
| [Linked templates](level-editor.md#edit-one-linked-guard) support nested member overrides and bindings through JSON. Scripts can control doors, actors and objectives. | Phases 01–04 add typed controls, visual rules, reusable presets and tree operations. Preserve existing JSON files. |
| [Map editing](level-editor.md#lay-out-a-stage) supports walls, placement, decorative layers and zones. The browser saves one draft with a shared library of templates, scripts and patterns. | Phases 05–10 extend project storage, asset handling and world design. |
| The game renders built-in art, plays synthesized sounds and handles keyboard, touch and gamepad input. | Phases 11–15 expose presentation controls to authors. |
| [Playtests](level-editor.md#playtest-and-save) support saved starting setups, stepping, collision overlays and inspection. Level files already travel between editors. | Phases 16–18 extend debugging and player distribution. |

Use the [architecture guide](architecture.md) for module boundaries and the [browser checks](testing.md#level-editor-and-campaign-playtests) to establish the baseline before changing it.

## A. Make the existing editor easier to use

| Phase | Depends on | Features | Exit check |
|---|---|---|---|
| 01 · Typed inspector | Current v4 | **1** Editable fields for linked member overrides. **2** Typed target pickers for script and instance bindings. **3** Inherited values with per-field reset and inline errors. | In Patrol Crossing, set the north guard from 80 to 105, verify the south guard stays independent, undo, redo and reset. Rebind an input, export and reopen. Preserve nested and external references. |
| 02 · Visual gameplay rules | 01 | **1** Event and target chooser. **2** Nested condition builder with comparisons and AND/OR/NOT. **3** Ordered action editor with branches. **4** Map and tree links showing what triggers each action. | Build the two-plate gate without JSON. Verify both plates are required and door closure waits for occupants. Change a target and undo once. |
| 03 · Reusable behaviors | 02 | **1** Editors for parameters, state and timers. **2** Reusable patrol, chase, damage and objective presets. **3** Reference-aware rename and find usages. **4** Advanced JSON view with syntax highlighting, suggestions and validation at the offending field. | Recreate Patrol Crossing's timer and contact objective. Rename a parameter across two instances. Switch between forms and JSON without losing valid expressions or unknown-to-form constructs. |
| 04 · Scene organization | 01 | **1** Searchable tree with focus selection. **2** Editor-only hide and lock. **3** Bulk property edits and alignment. **4** Visual template source editing with variant overrides. | Lock the walls, align three guards, change their shared source and preserve a speed override. Hidden editor rows still run. Undo restores positions and selection. |

Start in [editor-scene.ts](../src/editor-scene.ts), [scene-document.ts](../src/game/scene-document.ts), [gameplay-program.ts](../src/game/gameplay-program.ts) and [editor.ts](../src/editor.ts). Use the existing rules, expressions, input kinds, execution limits and override resolution. Keep one source of truth for forms and JSON. Extend linked templates for variants before introducing another inheritance model.

## B. Support portable projects, artwork and map design

| Phase | Depends on | Features | Exit check |
|---|---|---|---|
| 05 · Project library | 01 | **1** Named projects with create, duplicate and switch. **2** Per-project autosave and recoverable revisions in IndexedDB. **3** Recent project or stage tabs with isolated selections and undo. **4** Portable import/export with conflict and failure recovery. | Migrate an existing local draft once. Switch between two projects and undo independently. Reload and confirm both saved drafts survive. Simulate quota failure and concurrent edits. Recover the previous revision and export a valid file. |
| 06 · Asset library | 05 | **1** Import local PNG/WebP and supported audio with previews and size limits. **2** Stable asset IDs with replace, usage search and missing-file repair. **3** Self-contained campaign package with manifest and media. **4** Offline loading and safe fallback artwork. | Move a package into a clean browser profile offline. Replace a sprite used twice. Reject corrupt, oversized or incomplete imports without replacing the active draft. Plain JSON still works for built-in resources. |
| 07 · Sprites and transforms | 04, 06 | **1** Sprite, atlas region and frame selection. **2** Pivot, resize, rotation and flip handles. **3** Parent-relative transforms for groups and instances. **4** Tint, opacity and draw order. | Rotate and resize a checkpoint, reparent it without a jump and compare editor and runtime positions. Show collision bounds separately. Keep unsupported collider transforms constrained until phase 09. |
| 08 · Tile tools | 06, 07 | **1** Custom tilesets and reusable tile stamps. **2** Line, rectangle and contiguous fill brushes. **3** Terrain edge matching and seeded scatter. **4** Layer opacity, locking and independent foreground/background order. | Paint a loading dock, fill one enclosed patch and stamp a second dock. One undo reverses each stroke. Export and reload preserve the actual tile choices. |
| 09 · Collision authoring | 07, 08 | **1** Solid and hazardous tile properties. **2** Editable convex hitboxes with bounded vertices. **3** Collision categories and masks for actors, player and sensors. **4** Shared geometry preview and blocked-route diagnostics. | A painted shelf blocks the player, a sensor detects only its intended actor and a sealed objective produces a warning. Existing stages retain their original wall and zone behavior. |
| 10 · Routes and guards | 03, 09 | **1** Editable waypoint paths with loops, curves and waits. **2** Grid pathfinding around walls and closed doors. **3** Sight rays and patrol/chase/return transitions. **4** Local avoidance and live route overlays. | Two guards detour around a shelf, react to a door opening, lose sight of the player and resume patrol. Repeated runs with identical inputs produce identical routes. |

Use [level-file.ts](../src/game/level-file.ts) for format boundaries, [editor-map.ts](../src/editor-map.ts) and [editor-viewport.ts](../src/editor-viewport.ts) for placement, [decor.ts](../src/game/decor.ts) for tiles and [arena-geometry.ts](../src/game/arena-geometry.ts) for contact math. Preserve normalized coordinates and the 760 × 600 play area. Resolve geometry once for the editor, validation, navigation and [round.ts](../src/game/round.ts). Rebuild affected navigation cells when doors change state. Bound path searches per tick.

## C. Give encounters distinct animation, sound and feedback

| Phase | Depends on | Features | Exit check |
|---|---|---|---|
| 11 · Animation clips | 07 | **1** Sprite-frame clips. **2** Position, angle, scale, color and opacity keyframes. **3** Easing, looping and multi-key retiming. **4** Scrub, preview and restore authored pose. | Animate a gate over 0.5 s. A linear 50-unit slide reaches 25 units at 0.25 s. Scrubbing produces no gameplay events and leaves the saved pose intact. |
| 12 · Animation behavior | 03, 10, 11 | **1** Event-to-clip bindings. **2** Idle, patrol, alert and hit states with blends. **3** Tick-driven moving hazards and synchronized colliders. **4** Short boss introductions with skip and restart. | A plate animates the door once. A moving hazard's overlay matches contact at every step. Pause, retry and skip produce the same gameplay state. |
| 13 · Sound design | 06, 11 | **1** Cue selection on events and keyframes. **2** Stage music with loop and transition controls. **3** Music, effect and warning gains with ducking. **4** Per-cue volume, pitch and stereo pan. | Hear one gate cue per opening. Keep train warnings audible over music. Muting, pausing, retries and browser audio unlock work without duplicate streams. |
| 14 · Visual effects | 07, 11 | **1** Particle bursts and motion trails. **2** Palette, flash and glow presets. **3** Local lights and simple occluder shadows. **4** Layered backgrounds with optional parallax, camera shake and bounded zoom. | A night-market wave remains readable with overlapping effects. Reduced motion and low-effects settings preserve warnings, touch targeting and timing. Keep the full danger area visible. |
| 15 · Player-facing UI | 03, 06, 12 | **1** Anchored HUD widgets and progress bars bound to objectives. **2** Theme, icon and font selection from approved resources. **3** Localized prompts and short dialogue with fallback text. **4** Named input actions with keyboard, gamepad and touch layout previews. | Build a translated boss prompt and progress bar. Test long strings, safe areas and controls in portrait and landscape. Campaigns cannot override system pause or the player's control preferences. |

Extend [editor-timeline.ts](../src/editor-timeline.ts) with a distinct clip view. The wave timeline remains relative to each trigger. Sample gameplay movement on simulation ticks and interpolate presentation in [scene.ts](../src/game/scene.ts). Use [art.ts](../src/game/art.ts), [sound.ts](../src/game/sound.ts), [input.ts](../src/game/input.ts) and the existing HTML HUD. Give gameplay cues priority over decorative effects.

## D. Debug and distribute larger campaigns

| Phase | Depends on | Features | Exit check |
|---|---|---|---|
| 16 · Live debugging | 03, 12 | **1** Pick a running object and edit allowed properties temporarily. **2** Break on events, conditions or actions. **3** Watch state and trace handler, target and queued effect. **4** Apply selected changes back to the correct draft or instance with undo. | Break on a blocked door close, inspect the occupant and queued command, change a guard speed and commit only that override. Restart discards temporary edits. |
| 17 · Replay and profiling | 10, 14, 16 | **1** Record seed, setup and tick-indexed inputs with level revision. **2** Replay, speed controls and divergence markers. **3** Frame time, simulation cost, object counts and available memory metrics. **4** Automated scenario checks for deadlines, stalls and route regressions. | Replay Loading Bay to the same event ticks. Flag a changed campaign before replay. Stress-test a crowded wave on desktop and mobile, reporting unavailable counters explicitly. |
| 18 · Campaign delivery | 05, 06, 13, 15, 16, 17 | **1** Campaign dependency and missing-asset audit. **2** Compact playable campaign pack with unused assets removed. **3** Player-facing import and launch from a separate library. **4** Offline and upgrade verification across supported browsers and native shells. | Share a campaign with a fresh installation, play it offline, update it and reopen the older revision. Keep arcade scores, authoring drafts and player progress isolated. |

Extend [playtest-inspector.ts](../src/playtest-inspector.ts), [playtest-debug.ts](../src/game/playtest-debug.ts), [playtest-overlay.ts](../src/game/playtest-overlay.ts) and [main.ts](../src/main.ts). Keep builds and signing in the existing [release workflow](development-and-release.md). Store imported campaign assets separately from versioned application caches.

## Rules for every phase

- Keep the existing 60 Hz simulation deterministic. Preserve arcade behavior, existing goal semantics, trigger ordering and playtest score isolation. Keep Phaser, audio and browser storage outside model tests.
- Use existing edit transactions and selection restoration. Make one user action one undo step. Keep binary media out of history snapshots. Preserve drafts on failed saves and imports.
- Continue reading bare campaigns and files v1–4. Introduce a new format only when persisted semantics require it. Freeze the v4 packed decoder first, migrate through explicit versions, validate references and round-trip both examples. Keep external assets referenced by portable IDs. Treat imported scripts as bounded data.
- Verify keyboard, pointer and touch interactions, plus narrow screens. Add regression coverage for changed contracts. Run `npm test` and `npm run build`, perform the row's exit check, update the editor guide and record results in the [handoff](editor-handoff.md).

## Scope decisions

Prioritize fixed-arena encounters. Use scripted motion and simple collision shapes for machines, short clips for storytelling, presets for effects and handler traces for debugging. Defer rigid-body joints, skeletal rigging, unrestricted executable scripts or shaders, arbitrary plugins, a general menu builder, large scrolling worlds and a full build IDE. Branching quests and a full dialogue system would change the current linear campaign design. Revisit these if a concrete encounter requires them.
