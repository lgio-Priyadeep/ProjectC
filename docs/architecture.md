# Architecture

[Developer documentation](../README.md#developer-documentation) · [Gameplay reference](gameplay.md) · [Level editor guide](level-editor.md) · [Development and release](development-and-release.md)

Pantry Panic is a client-side TypeScript application. A single Phaser scene renders a simulation that can also run under Node.js. The surrounding controls, indicators, and overlays are ordinary HTML. Vite produces the assets used by the browser, the installable web app, and both Capacitor shells.

## Source tree

| Path | Responsibility |
| --- | --- |
| [`index.html`](../index.html) | App shell, toolbar, HUD, screen overlays, rules, controls, level editor dialog, and the module entry point. |
| [`src/main.ts`](../src/main.ts) | Browser entry point, screen transitions, input and audio wiring, HUD updates, local storage, and service worker registration. |
| [`src/style.css`](../src/style.css) | Cabinet and responsive layout, state-dependent overlays, HUD, touch joystick, safe-area spacing, and fullscreen UI. |
| [`src/editor.ts`](../src/editor.ts), [`src/editor-timeline.ts`](../src/editor-timeline.ts), [`src/editor.css`](../src/editor.css) | Campaign editing, map placement, inspector, timeline, pattern tools, draft autosave, and playtest handoff. |
| [Map](../src/editor-map.ts), [viewport](../src/editor-viewport.ts), [decor](../src/game/decor.ts) | Pointer and keyboard gestures, coordinate conversion, group bounds, snapping and tile strokes. |
| [Scene editor](../src/editor-scene.ts), [scene document](../src/game/scene-document.ts) | Tree selection, capture, reparenting, instance overrides, reference resolution, file packing and campaign compilation. |
| [Program types](../src/game/gameplay-program.ts), [gameplay runtime](../src/game/gameplay.ts) | Script and rule validation, execution budgets, actor state, door requests, event dispatch and damage. |
| [Inspector](../src/playtest-inspector.ts), [history](../src/game/playtest-debug.ts), [overlays](../src/game/playtest-overlay.ts) | Paged runtime inspection, event retention and collision or path drawing. |
| [`src/game/round.ts`](../src/game/round.ts) | Runtime-independent game state, fixed-step calculations, spawning, physics, collisions, score, level progression, and events. |
| [`src/game/campaign.ts`](../src/game/campaign.ts) | Shared campaign types, defaults, power-up metadata, and pre-playtest validation. |
| [`src/game/arena-geometry.ts`](../src/game/arena-geometry.ts) | Shared arena projection, player radius, wall clearance, and static contact-area checks. |
| [`src/game/encounter-pattern.ts`](../src/game/encounter-pattern.ts) | Event snapshots, task and zone trigger mapping, and group delay validation for editor patterns. |
| [`src/game/starter-campaign.ts`](../src/game/starter-campaign.ts) | Authored stages bundled with the player-facing campaign. |
| [`src/game/level-file.ts`](../src/game/level-file.ts), [`src/game/playtest.ts`](../src/game/playtest.ts), [`src/editor-history.ts`](../src/editor-history.ts) | Level-file encoding and compatibility, starting-state types and ranges, and session undo and redo. |
| [`src/game/wave-sequence.ts`](../src/game/wave-sequence.ts) | Simulation-time queue, task and zone triggers, repeated events, and active mini-task progress. |
| [`src/game/timing.ts`](../src/game/timing.ts) | Tick interval and pickup readiness age shared by runtime and validation. |
| [`src/game/scene.ts`](../src/game/scene.ts) | Phaser initialization, fixed-step scheduling, resize handling, scene lifecycle, drawing, and effects. |
| [`src/game/art.ts`](../src/game/art.ts) | Shared procedural drawing routines for scenery, lunchbox, food, shield, trains, and lane warnings. |
| [`src/game/input.ts`](../src/game/input.ts) | Keyboard, touch and pen pointer capture, standard gamepad support, and input normalization before simulation. |
| [`src/game/sound.ts`](../src/game/sound.ts) | Synthesized cues, gain control, and Web Audio lifecycle. |
| [`public/manifest.webmanifest`](../public/manifest.webmanifest) and [`public/icons/`](../public/icons/) | Install metadata, theme, and application icons. |
| [`scripts/build-offline.mjs`](../scripts/build-offline.mjs) | Generates the production service worker and versioned asset list. |
| [Tests](../tests/) | Node tests for the simulation, authoring formats, map gestures and geometry, gameplay logic, debug history, input and offline worker. [Coverage](testing.md#automated-checks) |
| [Loading Bay](../examples/loading-bay.json), [Patrol Crossing](../examples/patrol-crossing.json) | Legacy v2 zone migration and v4 nested template, actor and objective fixtures. |
| [`android/`](../android/) and [`ios/`](../ios/) | Native Capacitor projects, launch screens, app icons, and platform build settings. |
| [`.openai/hosting.json`](../.openai/hosting.json) | Identity of the existing hosted Site and its static output directory. |

## Runtime boundaries

```mermaid
flowchart LR
    Browser["HTML, CSS, and browser APIs"] --> Main["main.ts"]
    Main --> Input["GameInput"]
    Main --> Sound["GameSound"]
    Main --> Storage["localStorage"]
    Main --> Editor["Level editor"]
    Editor --> Storage
    Editor -->|cloned playtest draft| Main
    Main --> Scene["MarketScene"]
    Input -->|movement vector| Scene
    Scene -->|fixed step| Round["Round"]
    Round -->|authored waves| Sequence["WaveSequence"]
    Round -->|state and events| Scene
    Scene --> Art["Phaser Graphics and audio-free game instance"]
    Scene -->|onFrame and onEvent| Main
    Round -->|active attempt| Gameplay["GameplayRuntime"]
    Round -->|playtest only| History["PlaytestHistory"]
    History --> Inspector["Live inspector"]
    History -->|summary on return| Editor
    Tests["Node test runner"] --> Round
```

`Round` runs independently of Phaser, the DOM, hardware input, and audio. Its constructor accepts logical width, a random-number function, and optional campaign data, playtest log callback, starting setup and debug history. A seeded random function and a fixed sequence of input vectors let tests reproduce arcade gameplay without a browser. Authored spawns use the event schedule and explicit train parameters. Scenario tests can replay an authored run with the same starting setup and per-tick inputs. The scene uses `Math.random` separately for cosmetic particles.

`MarketScene` owns the current `Round`, produces graphics, and controls simulation scheduling. Its `SceneOptions` contract supplies the mounting element, rule thumbnails, `input`, `onEvent`, `onFrame`, and `onReady`. `main.ts` implements the callbacks and owns the HTML view. `RoundEvent` is the interface for one-shot audio and visual effects. Recurring HUD values are read from the state.

| Model | Coordinate or ownership contract |
| --- | --- |
| `Point` | Two numbers. An input point is a direction and magnitude. A world point is a logical position with the origin at the top-left of the arena. |
| `Token` | Adds an ID, `kind`, `age` and `ttl` in seconds, and base velocity in logical units per second. Fresh fruit carries its assigned `sizeLevel` and authored power-ups carry their effect settings. Arcade food has infinite lifetime, arcade shields have finite lifetime, and authored pickups use the event's lifetime. |
| `Train` | Adds an ID, `horizontal`, signed `direction`, remaining `warning`, and base `speed` to a position. Its center can be outside the arena before entry and after exit. |
| `Round` | Owns player state, token and train arrays, arcade spawn deadlines, timers, counters, authored stage and wave progression, and per-train contact tracking. Token and train IDs come from one sequence for each run. |

## Startup and application states

1. `index.html` loads `/src/main.ts` in development. Vite rewrites the production entry to a relative bundled path.
2. `main.ts` imports CSS, local fonts, and Lucide icons. It reads preferences, mounts the editor and its draft, binds controls, and shows the title screen.
3. The dynamic import of `scene.ts` initializes Phaser. The scene builds the market texture and thumbnails, creates a preview round, and registers a `ResizeObserver`.
4. `onReady` enables both title-screen modes and valid editor playtests, draws the initial HUD, and starts gamepad polling. A failed scene import exposes the load-error alert.

| Application state | Entry and behavior | Exit |
| --- | --- | --- |
| `menu` | The title shows the arcade and campaign choices above the idle arena preview. | Enter or gamepad confirm starts the focused mode, defaulting to arcade. |
| `running` | The scene steps the model. The HUD displays score, level and fruit progress, lives, shield time, Sweep, last fruit, and elapsed time. It shows a flavor multiplier above `1×`. Authored runs add the stage, wave, objective, and active speed effects. | Pause input freezes the run. `end` or `campaign-clear` opens results. |
| `paused` | Arcade and the bundled campaign show the pause overlay. Playtests keep the arena visible with inspector controls. Input state and the step accumulator are cleared. | Resume keeps the same round. **Return to title** opens mode selection. **Back to editor** returns from a playtest. |
| `results` | The last arena frame remains behind final score, level, Best Sweep, and up to two favorite fruits. Arcade runs can display a record callout. The bundled campaign displays the number of stages cleared. | **Play again** and **Retry campaign** start the current mode fresh. **Return to title** opens mode selection. **Back to editor** returns from a playtest. |

The same pause path handles Escape, the toolbar and fullscreen pause buttons, the gamepad pause button, a hidden document, window blur, `pagehide` and Android’s `pantry-panic:activity-pause` event. Returning to a foreground tab requires explicit resume. Main assigns focus to the primary overlay action during transitions and to the playfield when the run starts or resumes. `arena.dataset.state` controls CSS state and touch behavior.

The editor is a modal HTML dialog outside those four scene states. Opening it pauses an active round. While it is open, the game ignores global keyboard shortcuts and gamepad confirmation. A playtest closes the dialog and starts a round from a cloned campaign and starting setup. A single-wave playtest clones the selected stage with one wave. Retrying uses the same snapshot. Returning to the editor restores the current selection.

## Campaign authoring and runtime

The v4 file stores ordered stage and encounter scene documents. Folder parents organize the tree. Each leaf retains its arena position and record order when reparented. The editor hydrates built-in placements for its map and inspector. Linked templates expand with structured paths and typed lexical bindings. Playtest launch compiles a separate `Stage[]` snapshot for `Round`, including resolved walls, zones, spawns, and authored gameplay for each wave.

### From file to playable snapshot

1. **Decode.** `decodeLevelFile` accepts JSON text. For v4, `unpackCampaign` converts ordered scene rows to editable stage and wave data. The editor assigns missing placement IDs. Older formats take their own compatibility path. File version and storage key are independent.
2. **Edit.** `change` in [editor.ts](../src/editor.ts) captures the draft and selection, invalidates map data, applies the edit and normalizes it. Checked edits also run structural validation. A thrown error restores the previous data and selection. A changed serialized draft records a revision and triggers autosave. Unapplied JSON in a text area is outside this transaction.
3. **Resolve.** A member path identifies a nested instance without relying on display names. For duplicate overrides on one path, `effectiveOverride` searches from the end. Template capture turns external references into inputs. Owner-scoped bindings resolve where the override was authored. Preserve distinct task, zone and object namespaces.
4. **Compile.** `compileCampaign` expands the chosen scope using the draft library and starting level. A wave run includes its stage layout and one wave. The application clones the compiled result and setup for retries. The bundled campaign comes from [starter-campaign.ts](../src/game/starter-campaign.ts).
5. **Persist.** `encodeLevelFile` packs editable rows into v4 JSON. Use this boundary for file exchange so linked definitions, bindings and relative overrides survive. The compiled simulation snapshot omits authoring structure.

### Runtime scheduling

The map camera translates client coordinates into a fixed `760 × 600` world. The editor and `Round` project normalized object positions into the inset from `(72, 81)` to `(688, 519)`. A wall defaults to `54 × 54`, with optional authored dimensions. Shared wall bounds constrain player movement and knockback along each axis. Train lanes use the coordinate perpendicular to travel. Decorative layers use a separate 38 × 30 grid in the same world. The editor and Phaser use the same tile renderer, and Phaser refreshes the decorative texture when the stage's layers change.

`Round` chooses between arcade spawners and an authored `WaveSequence`. At the start of an authored wave or attack, the sequence expands repeat events into a queue of simulation timestamps. Task-linked events wait for the corresponding task to complete and then enter the queue relative to the completion time. If completed tasks carry over to a new boss attack, their events instead queue from the new attack start. The sequence releases due events before collision updates and evaluates mini-task progress afterward. Cues with matching timestamps spawn in enqueue order. Collisions traverse the active entity lists from back to front. `Round` owns stage transitions, boss hit counts, the switch window, and power-up effects. [Campaign rules](gameplay.md#authored-campaigns)

`Round` projects circular, rectangular and elliptical zones into the arena and checks the player's center after movement. The attempt's first tick also checks its pre-movement position. First entry releases that zone's events into the timed queue, and each attempt resets zone entry state. Hold tasks track continuous occupancy from task activation or later entry. Queued zone trains can interrupt the boss opening delay or open window. The opening delay starts over when those trains clear. [Zone authoring](level-editor.md#build-a-zone-encounter)

Encounter patterns are deep copies of selected spawn events plus the task and zone descriptors those events reference. Placement creates fresh event copies and remaps task and zone IDs independently. A placement offset or group shift changes only delays from each event's own trigger. Pattern tools write through the editor's normal draft and history path. The runtime consumes the placed spawn events from the wave. [Pattern implementation](../src/game/encounter-pattern.ts) · [Pattern workflow](level-editor.md#reuse-encounter-patterns)

`decodeLevelFile()` validates structure when importing or loading a draft. Versions 1–3 and bare campaign arrays load into the v4 editor. The scene compiler expands linked nodes, validates typed gameplay references and script budgets, and runs the existing static and timing checks. Local contact checks use the selected setup's player radius. Use playtests to check complete routes and dynamic door, hazard, and actor interactions. [Level file format](level-editor.md#level-file-format) · [Contact space checks](level-editor.md#check-contact-space) · [Timing validation](level-editor.md#chain-mini-tasks)

At the start of an authored tick, `GameplayRuntime` applies the preceding tick's world commands, settles door clearance, and updates actor motion. `Round` runs the legacy scheduler and task step, then dispatches sampled signals to rules and attachments. The runtime collects commands and script state updates transactionally. It resolves custom damage before `Round` can clear an objective. Resetting an attempt recreates gameplay state. [Gameplay runtime](../src/game/gameplay.ts)

### Playtest inspection

The optional `Round` callback receives summary entries with elapsed time, stage, wave and message. The browser supplies a `PlaytestHistory` for each playtest. Its live and summary buffers each retain the latest 500 entries and count all entries in that stream. The live stream additionally carries attempt lifecycle and door request diagnostics. Their totals can differ. Returning to the editor passes the summary through `main.ts`. [History implementation](../src/game/playtest-debug.ts)

`Round.inspect` exposes paged state without advancing the simulation. Focusing the inspector clears movement input. While paused, `stepPlaytest` runs one neutral tick, updates effects, draws and refreshes the HUD. A final tick can end the run. Results remain inspectable. Restart creates a fresh history from the launch snapshot. [Inspector regression tests](../tests/playtest-inspector.test.ts)

## Simulation time and event delivery

Phaser targets 60 frames per second. On each render update the scene converts the reported milliseconds to seconds and limits the interval to `0.08 s`. A running scene adds that interval to an accumulator, reads input once, and advances the model in `1/60 s` ticks until the accumulator falls below a tick or the application pauses or ends. Very long stalls consequently advance less game time than wall time.

For each tick, `Round.step()` returns an ordered event list. The scene applies visual feedback before forwarding each event to `main.ts` for audio and screen transitions. After the tick loop, the scene updates effects, draws, and calls `onFrame` to synchronize the DOM with the model. The results handler performs a final HUD update. `startRound()` and `showTitle()` replace the model and clear particles and popup text. `setRunning()` controls scheduling and clears the accumulator while retaining the model.

| Event | Payload | Consumers |
| --- | --- | --- |
| `snack` | The token, awarded score in hundredths, and multiplier in tenths (`12` means `1.2×`) | Pickup particles and a boosted cue above `1×`. The HUD reads the last fruit and multiplier from `Round` on frame updates. |
| `rotten` | The token, score lost in hundredths, and a `lifeLost` flag | Score or life-loss popup and the matching sound cue. |
| `deadly` | The token | Life-loss popup and sound. |
| `shield` | The token | Pickup feedback and sound. The badge and circular countdown read from `Round`. |
| `train-impact` | `life-lost`, `shield-broken`, or `knockback` in `outcome` | Camera shake and particles when motion is enabled, outcome-specific popup and audio. |
| `level-up` | The new level and bonus score in hundredths | Starts the HUD transition and triggers the level announcement, burst, and cue. |
| `powerup`, `task-complete`, `task-restart` | A display label | Shows a popup and plays the matching cue. Ongoing effect timers and task progress come from the model. |
| `end` | No additional payload | Stops simulation, reads the final model, updates record and results, and plays the end cue. |
| `campaign-clear` | No additional payload | Stops simulation and shows successful wave or campaign results. |

A level-up follows the snack event that earned it. A final life loss or a gameplay script fault emits `end`. Results read `gameplayFault` to distinguish a script error from defeat. Multi-pickup ticks and shields collected just before train contact follow the same ordering. [Simulation tick rules](gameplay.md#ordering-within-a-simulation-tick)

## Renderer and responsive layout

Phaser uses `AUTO` renderer selection with `FIT` scaling, centered output, and rounded display scaling. The logical height is always `600`. Arcade width is `round(clamp(clientWidth / clientHeight × 600, 540, 960))`. Authored runs use a fixed logical width of `760` and fit the designed arena into the available display area. The CSS cabinet supports wide desktop viewports, stacked help on narrower screens, a portrait playfield, short landscape screens, and safe-area insets. Fullscreen targets the cabinet, keeping the HUD and fullscreen controls visible.

When the arcade logical width changes, `Round.resize()` scales player and train horizontal positions by the width ratio. Food is translated by half the width difference so the drift direction stays intact. Shields are ratio-mapped and clamped to their padded region. The next movement tick clamps the player inside the resized arena. The scene regenerates the market texture and refreshes Phaser sizing while keeping the round state.

The arena background is a texture generated from `drawMarket()`. Dynamic objects share a `Graphics` layer. Temporary hazard, shield, and level announcements use Phaser text. The guide thumbnails reuse the scene's drawing routines and copy generated textures into HTML canvases. On startup, `main.ts` caches one generated image per fresh flavor for the last-fruit HUD and Favorite fruit results. The title preview uses illustrative positions and bobbing. During play, food draws at the position reported by the simulation.

The HUD clips a filled copy of the level digits over an outline using the CSS variable `--level-fill`. On level-up it holds the old digits at full for `0.16 s` of simulation time, shows the new outline until `0.26 s`, then displays live progress. A visually hidden native `<progress>` always exposes the current level and fruit points to assistive technology. The DOM also supplies labeled controls, a textual life count, a shield countdown badge, and a live game-status region. The scene draws the shield ring. At widths up to `335 px` the badge keeps the countdown and hides its icon.

`main.ts` checks `prefers-reduced-motion` during HUD updates and skips the level-fill transition when enabled. The scene reads the preference at construction and suppresses preview bobbing, walking animation, particles, shake, and popup rise. Game movement and warning lanes remain visible.

## Input and audio

| Control | Implementation |
| --- | --- |
| Keyboard movement | WASD or arrows. `GameInput` tracks held physical key codes while the round is active and clears them on screen transitions. |
| Touch and pen | Drag from any point in the arena. One captured pointer creates a floating joystick with a `36 px` radius and a `4 px` dead zone. Pointer release, cancellation, and loss of capture clear it. |
| Gamepad movement | The first connected pad with `standard` mapping supplies D-pad or left-stick movement. The stick uses a `0.18` radial dead zone and rescales the rest of its range. |
| Start and resume | The visible buttons, Enter, or the gamepad's primary button at index `0`. |
| Pause | Escape, toolbar controls, or the gamepad's Start button at index `9`. |
| Sound and fullscreen | `M` toggles sound. `F` toggles cabinet fullscreen when available. Matching toolbar buttons support pointer and keyboard activation. |

Movement priority is an active keyboard vector, then a captured pointer, then gamepad D-pad, then gamepad stick. Opposite digital inputs cancel on their axis. `GameInput` polls gamepad buttons by animation frame and invokes actions once per press. `Round` applies the final movement normalization, so the same physics applies to every input source. Phaser's built-in keyboard, mouse, touch, and audio handlers are disabled for this game.

`GameSound` synthesizes short oscillator bursts through Web Audio. Cues use sine, triangle, and sawtooth waveforms with gain envelopes. The audio context unlocks on eligible start, resume, or unmute actions. The master gain fades down when muted. The game continues when `AudioContext` is unavailable. Fontsource fonts, Lucide UI icons, generated art, and local app icons are bundled with the build. Gameplay does not require an audio download or a third-party font request.

## Local persistence

| Key | Value and update behavior |
| --- | --- |
| `pantry-panic.best.v3` | Arcade high score under the size-tier rules, stored as a positive safe integer string in hundredths of a score point. Invalid or absent values fall back to zero. `main.ts` writes when an arcade run's peak beats the record. |
| `pantry-panic.muted.v1` | `true` or `false` as a string. The sound control writes it on toggle. |
| `pantry-panic.level-file.v4` | The current campaign, libraries, and playtest setups in the same versioned format as exported levels. Edits, undo, redo, and setup selection write the draft. Edit history lives in memory. |
| `pantry-panic.level-file.v3`, `pantry-panic.level-file.v1`, `pantry-panic.campaign.v1` | Legacy fallback keys in read order after v4. The next successful save writes the v4 key. |

Earlier scoring versions used `pantry-panic.best.v1` and `pantry-panic.best.v2`. Each scoring version has its own record, so the `v3` record begins at zero on a profile without that key. Storage is local to the browser origin and profile or to the native WebView. Unavailable storage leaves the current session playable using in-memory values. Draft loading tries the v4 key, then `pantry-panic.level-file.v3`, `pantry-panic.level-file.v1`, and `pantry-panic.campaign.v1`. If none are readable the editor opens a fresh draft. Active runs, editor layout selection, edit history, and playtest logs live in memory.

## Where to make changes

| Change | Primary file | Related considerations |
| --- | --- | --- |
| Scoring, timing, or collision | `src/game/round.ts` | Use the model tests to verify state changes and ordered events. Update the gameplay reference and affected in-game rules. |
| A new pickup or event | `src/game/round.ts` | Extend `TokenKind` or `RoundEvent` and update the scene, art, audio feedback, and the in-game guide wherever they use it. |
| An authored task, trigger, spawn setting, or power-up | `src/game/campaign.ts`, `src/game/wave-sequence.ts`, `src/game/round.ts` | Add draft defaults, validate authoring constraints, and cover runtime changes in `tests/campaign.test.ts`. Update editor controls, the level editor guide, and gameplay rules. |
| Zone boundaries or wall clearance | `src/game/arena-geometry.ts`, `src/game/campaign.ts`, `src/game/round.ts` | Keep the editor map, contact validation, runtime, and tests aligned at walls, arena edges, and different starting levels. |
| Encounter patterns or trigger mappings | `src/game/encounter-pattern.ts`, `src/editor.ts`, `src/game/level-file.ts` | Check independent task and zone remapping, offset bounds, undo, and export compatibility. |
| Bundled campaign layouts or objectives | `src/game/starter-campaign.ts` | Update the stage walkthrough and verify the authored route in `tests/campaign.test.ts`. |
| A starting setup, level-file field, or draft migration | `src/game/playtest.ts`, `src/game/level-file.ts`, `src/editor.ts` | Keep editor bounds, saved units, defaults, and runtime initialization aligned. Check legacy imports, invalid files, and file round trips in `tests/level-files.test.ts`. |
| Editor controls and layout | `index.html`, `src/editor.ts`, `src/editor-timeline.ts`, `src/editor.css` | Keep selection, form labels, keyboard placement, touch usability, and draft compatibility intact. |
| Art or market geometry | `src/game/art.ts` | Keep graphics, collision constants, and the guide thumbnails consistent. |
| HUD, labels, or settings | `index.html`, `src/main.ts`, `src/style.css` | Keep queried IDs, focus behavior, and mobile bounds aligned. Check saved values and key compatibility before changing a storage format. |
| Controls | `src/game/input.ts`, `src/main.ts` | Verify keyboard, touch and standard gamepad behavior in the browser. |
| Static assets or offline behavior | `public/`, `scripts/build-offline.mjs`, `src/main.ts` | Build and test a fresh production preview, then verify offline reload and upgrade. |
| Native packaging | `capacitor.config.ts`, `android/`, `ios/` | Keep generated outputs in sync through `npm run native:sync` and validate with the platform toolchain. |
