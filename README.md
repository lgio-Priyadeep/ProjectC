# Pantry Panic

Pantry Panic is a single-player arcade game inspired by the collect-and-dodge loop of *Bully*’s ConSumo. Steer a runaway lunchbox through a night market, collect fresh snacks, and dodge trains and bad fruit.

**Play arcade** opens arcade survival. A run starts at Level 1 with three lives and a score of `0.00`. Fresh pickups build your Sweep and fill the level number. Earn 15 fruit points to level up and gain a `0.50` score bonus. Larger fruit scores more, and matching a flavor three or more times adds a score multiplier. Trains knock you back, a shield can absorb one damaging train hit, and rotten or deadly fruit breaks your streaks.

**Play campaign** starts a three-stage run. Collect snacks at Market Gate, survive Rail Crossing, and take on the Switchmaster at Signal House. Your score, fruit level, and remaining lives carry between stages. Retrying starts a fresh run at Market Gate. The title screen shows the arcade high score.

**Level editor** opens the campaign designer. Lay out stages, group objects in the scene tree, and place linked templates. Author puzzle rules, doors, hazards, and scripts for actors and objectives. Playtest a wave or the full campaign and review the event log. The editor autosaves one draft per browser origin and profile. Export a version 4 JSON file to share the campaign and its libraries. [Level editor guide](docs/level-editor.md)

**Continuing development?** Start with the [session handoff](docs/editor-handoff.md). This checkout writes v4 levels and reads versions 1–4 plus legacy campaign arrays. The [roadmap](docs/editor-roadmap.md) describes proposed features. The [release history](docs/project-history.md#current-release-status) identifies the last verified hosted build and its older file format.

## Developer documentation

- [Editor session handoff](docs/editor-handoff.md) gives the cross-platform setup, current baseline, and next implementation task. [2D editor roadmap](docs/editor-roadmap.md) lists the phases and acceptance checks.
- [Level editor guide](docs/level-editor.md) covers map placement, timing, tasks, zones, patterns, bosses, power-ups, playtesting, and portable level files.
- [Architecture](docs/architecture.md) covers the source tree, application states, campaign scheduler, fixed-step loop, rendering, controls, and persistence.
- [Gameplay reference](docs/gameplay.md) specifies shared rules, arcade spawning, and authored campaign behavior.
- [Development and release](docs/development-and-release.md) walks through local setup, the offline web build, private hosting, and Android and iOS builds.
- [Testing and troubleshooting](docs/testing.md) lists automated coverage, browser and device checks, and common failure modes.
- [Project history](docs/project-history.md) records published milestones and the latest verified release status.

## Play locally

Use Node.js 22.18 or newer.

```sh
npm ci
npm run dev
```

Open the URL printed by Vite. On the title screen, use Tab or move the gamepad stick or D-pad left or right to choose a mode. Enter and the gamepad’s primary button start, resume, or retry. Move with WASD, arrow keys, a touch or pen drag in the arena, or the left stick or D-pad on a standard gamepad. Escape and the gamepad’s Start button toggle pause. Press `M` for sound and `F` for fullscreen where supported. The browser stores the arcade high score and sound setting locally.

### Try the editor

Open **Level editor → Import levels** and choose a file from `examples/`. Import replaces the current draft. Export your own work first or use a fresh browser profile. **Play campaign** on the title screen always launches the bundled game. Choose **Playtest campaign** inside the editor to run your draft.

| Example | What to try |
| --- | --- |
| [Loading Bay](examples/loading-bay.json) · v2 | Choose **Playtest wave**, walk right into the cyan zone and stay for three seconds. Watch train warnings, the task and the shield in **Inspector**. [Walkthrough](docs/level-editor.md#build-a-zone-encounter) |
| [Patrol Crossing](examples/patrol-crossing.json) · v4 | Select a guard to inspect nested overrides, then try the scripted objective. Pause and advance one tick to inspect door changes and timers. [Walkthrough](docs/level-editor.md#gameplay-rules-and-scripts) |

Return with **Back to editor**. Undo the import to recover the previous draft during this session. To carry levels between machines, transfer the exported JSON separately from the source.

## Verify and deploy the web build

```sh
npm test
npm run build
npm run preview
```

Publish the contents of `dist/` to a static HTTPS host. Supported browsers can install the production build and play offline after the service worker finishes caching and controls the page. See the [release guide](docs/development-and-release.md#production-web-build) for the build and the [browser checks](docs/testing.md#browser-testing) for verification.

## Android and iOS

The repository includes both Capacitor projects. Rebuild and sync before opening either project.

```sh
npm run native:sync
```

Open the synced project with `npx cap open android` for Android Studio or `npx cap open ios` for Xcode.

Use Android Studio with the Android SDK for Android builds and a Mac with Xcode for iOS builds. The iOS project uses Swift Package Manager. See the [native build instructions](docs/development-and-release.md#native-synchronization) for toolchain requirements, signing, and distribution. Web development needs Node.js, npm and a browser.
