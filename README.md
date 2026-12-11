# Pantry Panic

Pantry Panic is a single-player arcade game inspired by the collect-and-dodge loop of *Bully*’s ConSumo. Steer a runaway lunchbox through a night market, collect fresh snacks, and dodge trains and bad fruit.

**Play arcade** opens arcade survival. A run starts at Level 1 with three lives and a score of `0.00`. Fresh pickups build your Sweep and fill the level number. Earn 15 fruit points to level up and gain a `0.50` score bonus. Larger fruit scores more, and matching a flavor three or more times adds a score multiplier. Trains knock you back, a shield can absorb one damaging train hit, and rotten or deadly fruit breaks your streaks.

**Play campaign** starts a three-stage run. Collect snacks at Market Gate, survive Rail Crossing, and take on the Switchmaster at Signal House. Your score, fruit level, and remaining lives carry between stages. Retrying starts a fresh run at Market Gate. The title screen shows the arcade high score.

**Level editor** opens the campaign designer. Lay out stages, schedule wave events, and use tasks or zone entry to trigger pickups and trains. Save event groups as encounter patterns, then place them in other waves with new trigger mappings. Playtest a wave or the full campaign with a saved starting setup, then return to the editor to review the event log. The editor autosaves one draft per browser origin and profile. Use undo and redo while editing, and export a version 2 JSON file to share the campaign, patterns, and setups. [Level editor guide](docs/level-editor.md)

The feature guides describe the game in this checkout. For the version available on the private hosted Site, see the release history. [Project history](docs/project-history.md#current-release-status) · [Hosted release](https://pantry-panic-night-market.tealbatch5.chatgpt.site)

## Developer documentation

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

To try an authored encounter, download the Loading Bay example, open **Level editor**, choose **Import levels**, and select the file. Start **Playtest wave**, walk right into the cyan zone, and hold it to release a shield. Use **Undo** after importing to restore your previous draft. [Loading Bay example](examples/loading-bay.json) · [Zone walkthrough](docs/level-editor.md#build-a-zone-encounter)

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
npx cap open android
npx cap open ios
```

Use Android Studio with the Android SDK for Android builds and a Mac with Xcode for iOS builds. The iOS project uses Swift Package Manager. See the [native build instructions](docs/development-and-release.md#native-synchronization) for toolchain requirements, signing, and distribution.
