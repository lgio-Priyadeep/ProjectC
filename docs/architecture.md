# Architecture

[Developer documentation](../README.md#developer-documentation) · [Gameplay reference](gameplay.md) · [Development and release](development-and-release.md)

Pantry Panic is a client-side TypeScript application. A single Phaser scene renders a simulation that can also run under Node.js. The surrounding controls, indicators, and overlays are ordinary HTML. Vite produces the assets used by the browser, the installable web app, and both Capacitor shells.

## Source tree

| Path | Responsibility |
| --- | --- |
| [`index.html`](../index.html) | App shell, metadata, toolbar, HUD, screen overlays, rules, controls guide, and the module entry point. |
| [`src/main.ts`](../src/main.ts) | Browser entry point, screen transitions, input and audio wiring, HUD updates, local storage, and service worker registration. |
| [`src/style.css`](../src/style.css) | Cabinet and responsive layout, state-dependent overlays, HUD, touch joystick, safe-area spacing, and fullscreen UI. |
| [`src/game/round.ts`](../src/game/round.ts) | Runtime-independent game state, fixed-step calculations, spawning, physics, collisions, score, level progression, and events. |
| [`src/game/scene.ts`](../src/game/scene.ts) | Phaser initialization, fixed-step scheduling, resize handling, scene lifecycle, drawing, and effects. |
| [`src/game/art.ts`](../src/game/art.ts) | Shared procedural drawing routines for scenery, lunchbox, food, shield, trains, and lane warnings. |
| [`src/game/input.ts`](../src/game/input.ts) | Keyboard, touch and pen pointer capture, standard gamepad support, and input normalization before simulation. |
| [`src/game/sound.ts`](../src/game/sound.ts) | Synthesized cues, gain control, and Web Audio lifecycle. |
| [`public/manifest.webmanifest`](../public/manifest.webmanifest) and [`public/icons/`](../public/icons/) | Install metadata, theme, and application icons. |
| [`scripts/build-offline.mjs`](../scripts/build-offline.mjs) | Generates the production service worker and versioned asset list. |
| [`tests/round.test.ts`](../tests/round.test.ts) | Headless `Round` regression tests with Node's built-in test runner. |
| [`android/`](../android/) and [`ios/`](../ios/) | Native Capacitor projects, launch screens, app icons, and platform build settings. |
| [`.openai/hosting.json`](../.openai/hosting.json) | Identity of the existing hosted Site and its static output directory. |

## Runtime boundaries

```mermaid
flowchart LR
    Browser["HTML, CSS, and browser APIs"] --> Main["main.ts"]
    Main --> Input["GameInput"]
    Main --> Sound["GameSound"]
    Main --> Storage["localStorage"]
    Main --> Scene["MarketScene"]
    Input -->|movement vector| Scene
    Scene -->|fixed step| Round["Round"]
    Round -->|state and events| Scene
    Scene --> Art["Phaser Graphics and audio-free game instance"]
    Scene -->|onFrame and onEvent| Main
    Tests["Node test runner"] --> Round
```

`Round` imports no engine, DOM, hardware input, or audio. It receives its logical width and a random-number function through the constructor. A seedable random function and a fixed sequence of input vectors let tests reproduce gameplay without a browser. The scene uses `Math.random` separately for cosmetic particles, so changing the number of rendered particles does not consume values from an injected simulation generator.

`MarketScene` owns the current `Round`, produces graphics, and controls simulation scheduling. Its `SceneOptions` contract supplies the mounting element, rule thumbnails, `input`, `onEvent`, `onFrame`, and `onReady`. `main.ts` implements the callbacks and owns the HTML view. `RoundEvent` is the interface for one-shot audio and visual effects. Recurring HUD values are read from the state.

| Model | Coordinate or ownership contract |
| --- | --- |
| `Point` | Two numbers. An input point is a direction and magnitude. A world point is a logical position with the origin at the top-left of the arena. |
| `Token` | Adds an ID, `kind`, `age`, `ttl`, and base velocity components to a position. Food uses infinite `ttl`, while the moving shield has a finite lifetime. |
| `Train` | Adds an ID, `horizontal`, signed `direction`, remaining `warning`, and base `speed` to a position. Its center can be outside the arena before entry and after exit. |
| `Round` | Owns player state, mutable token and train arrays, spawn deadlines, timers, counters, and per-train contact tracking. Token and train IDs come from one sequence for each run. |

## Startup and application states

1. `index.html` loads `/src/main.ts` in development. Vite rewrites the production entry to a relative bundled path.
2. `main.ts` imports CSS, local fonts, and Lucide icons. It reads stored preferences, binds controls, and shows the title screen.
3. The dynamic import of `scene.ts` initializes Phaser. The scene builds the market texture and thumbnails, creates a preview round, and registers a `ResizeObserver`.
4. `onReady` enables Start, draws the initial HUD, and starts gamepad polling. A failed scene import exposes the load-error alert.

| Application state | Entry and behavior | Exit |
| --- | --- | --- |
| `menu` | Title and guide are visible. The idle preview draws illustrative items without simulating a run. | Start, Enter, or gamepad confirm starts a fresh round. |
| `running` | The scene steps the model. The HUD displays score, level, fractional progress, lives, shield time, both streaks, the local score multiplier, and elapsed time. | Pause input freezes the run. An `end` event opens results. |
| `paused` | A pause overlay covers the frozen arena. Input state and the step accumulator are cleared. | Resume keeps the same round. Return to title creates a new preview round. |
| `results` | The last arena frame remains behind final score, level, and both best streaks. A record callout appears when the run beat the stored score. | Play Again starts a fresh round. Return to title opens the menu. |

The same pause path handles Escape, the toolbar and fullscreen pause buttons, the gamepad pause button, a hidden document, window blur, and `pagehide`. Returning to a foreground tab requires explicit resume. Main assigns focus to the primary overlay action during transitions and to the playfield when the run starts or resumes. `arena.dataset.state` controls CSS state and touch behavior.

## Simulation time and event delivery

Phaser targets 60 frames per second. On each render update the scene converts the reported milliseconds to seconds and limits the interval to `0.08 s`. A running scene adds that interval to an accumulator, reads input once, and advances the model in `1/60 s` ticks until the accumulator falls below a tick or the application pauses or ends. Very long stalls consequently advance less game time than wall time.

For each tick, `Round.step()` returns the events in the order they occurred. The scene applies visual feedback, then passes the event to `main.ts`. After the simulation loop, the scene updates cosmetic effects and renders. `onFrame` synchronizes the DOM once per render update. `startRound()` and `showTitle()` replace the model and clear particles and popup text. `setRunning()` changes scheduling and resets the accumulator while leaving the current model intact.

| Event | Payload | Consumers |
| --- | --- | --- |
| `snack` | The token, awarded points, and score multiplier in tenths | Score popup, particles, and the boosted pickup cue above `1×`. |
| `rotten` | The token, `pointsLost`, and `lifeLost` | Score or life-loss popup and the matching sound cue. |
| `deadly` | The token | Life-loss popup and sound. |
| `shield` | The token | Pickup feedback and sound. The active countdown and aura read from `Round`. |
| `train-impact` | `life-lost`, `shield-broken`, or `knockback` in `outcome` | Camera shake and particles when motion is enabled, outcome-specific popup and audio. |
| `level-up` | The new level and bonus points | Level popup, burst, and cue. |
| `end` | No additional payload | Stops simulation, reads the final model, updates record and results, and plays the end cue. |

[`gameplay.md`](gameplay.md#ordering-within-a-simulation-tick) specifies the collision ordering that leads to these events.

## Renderer and responsive layout

Phaser uses `AUTO` renderer selection with the `FIT` scale mode, centered output, and rounded display scaling. The logical height is always `600`. The scene computes the logical width as `round(clamp(clientWidth / clientHeight × 600, 540, 960))`. The CSS cabinet supports wide desktop viewports, stacked help on narrower screens, a portrait playfield, short landscape screens, and safe-area insets. Fullscreen targets the cabinet, keeping the HUD and separate fullscreen controls visible.

When the logical width changes, `Round.resize()` scales player and train horizontal positions by the width ratio. Food is translated by half the width difference so the drift direction stays intact. Shields are ratio-mapped and clamped to their padded region. The next movement tick clamps the player inside the resized arena. The scene regenerates the market texture, refreshes Phaser sizing, and redraws. It keeps the round, score, shield time, and elapsed time.

The arena background is a texture generated from `drawMarket()`. Dynamic objects use a reusable `Graphics` layer. Score popups use Phaser text with a short lifetime. Thumbnails in the guide use the same draw routines and copy generated textures into HTML canvases. The title preview uses its own illustration positions and bobbing animation. Active food uses the position from the simulation directly, so the displayed path is straight. `prefers-reduced-motion` is read at scene construction and suppresses decorative bobbing, walking animation, particles, shake, and popup rise. Game movement and warning lanes still communicate gameplay.

The HUD uses a native `<progress>` element with a textual fruit-point value, labeled icon buttons, a textual life count for assistive technology, a shield countdown label, and a live game-status region. The shield badge is drawn by the DOM and the outline is drawn by the scene. Colored and shaped food silhouettes, lane markers, and score popups provide cues during play. At widths up to `335 px` the shield icon is hidden to make room for the active countdown.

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
| `pantry-panic.best.v2` | Current scoring record as a positive safe integer string. Invalid values fall back to zero. `main.ts` writes when a run's peak beats the stored record. |
| `pantry-panic.best.v1` | Record from the original scoring rules, retained in storage. |
| `pantry-panic.muted.v1` | `true` or `false` as a string. The sound control writes it on toggle. |

Storage is local to the browser origin and profile or to the native WebView. A storage exception leaves the current tab or session playable using the in-memory values. A run itself lives in memory. The architecture has no server API, account system, cloud leaderboard, or score synchronization across browser origins or native platforms.

## Where to make changes

| Change | Primary file | Related considerations |
| --- | --- | --- |
| Scoring, timing, or collision | `src/game/round.ts` | Update the deterministic tests and gameplay reference. |
| A new pickup or event | `src/game/round.ts` | Update `TokenKind` or `RoundEvent`, renderer artwork, sound or feedback handlers, and the player-facing guide as needed. |
| Art or market geometry | `src/game/art.ts` | Keep graphics, collision constants, and the guide thumbnails consistent. |
| HUD, labels, or settings | `index.html`, `src/main.ts`, `src/style.css` | Keep queried IDs, focus behavior, and mobile bounds aligned. Storage key compatibility matters for preference changes. |
| Controls | `src/game/input.ts`, `src/main.ts` | Verify keyboard, touch and standard gamepad behavior in the browser. |
| Static assets or offline behavior | `public/`, `scripts/build-offline.mjs`, `src/main.ts` | Build and test a fresh production preview, then verify offline reload and upgrade. |
| Native packaging | `capacitor.config.ts`, `android/`, `ios/` | Keep generated outputs in sync through `npm run native:sync` and validate with the platform toolchain. |
