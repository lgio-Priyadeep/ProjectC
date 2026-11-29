# Pantry Panic

Pantry Panic is a single-player arcade game inspired by the collect-and-dodge loop of *Bully*’s ConSumo. A runaway lunchbox collects snacks, outgrows gaps in train traffic, and tries to survive the night market.

Collect eight fresh snacks to level up. Each level makes the moving objects 10% larger and 15% faster. Leveling up awards 50 points, plus 10 points per snack in a matching streak of two or more. Fresh snacks, deadly fruit, and rotten fruit enter from the screen edges at varying speeds and travel straight until collected or offscreen.

Trains knock you back and can take a life. A shield lasts four seconds and absorbs one damaging train hit while you still get knocked back. Skull-marked fruit takes a life through a shield. Rotten fruit removes up to 20 points and two units of level progress. Eating it with an empty bar costs a life. The high score records your highest score reached during a run.

[Play the private web release](https://pantry-panic-night-market.tealbatch5.chatgpt.site)

## Developer documentation

- [Architecture](docs/architecture.md) covers the source tree, application states, fixed-step loop, rendering, controls, audio, and persistence.
- [Gameplay reference](docs/gameplay.md) specifies scoring, movement, levels, spawning, collisions, and hazard timing.
- [Development and release](docs/development-and-release.md) walks through local setup, the offline web build, private hosting, and Android and iOS builds.
- [Testing and troubleshooting](docs/testing.md) lists automated coverage, browser and device checks, and common failure modes.
- [Project history](docs/project-history.md) records the four published milestones and the current release status.

## Play locally

Use Node.js 22.18 or newer.

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. Move with WASD or arrow keys, a drag anywhere in the arena, or the left stick or D-pad on a standard gamepad. Press Enter or the gamepad’s primary button to start or retry. Press Escape or the gamepad’s Start button to pause. The browser stores the high score and sound setting locally.

## Verify and deploy the web build

```sh
npm test
npm run build
npm run preview
```

Publish the contents of `dist/` to a static HTTPS host. In supported browsers, the production build can be installed and played offline after the service worker finishes caching the first visit. Desktop browsers use the same build as mobile browsers.

## Android and iOS

The repository includes both Capacitor projects. Rebuild and sync before opening either project.

```sh
npm run native:sync
npx cap open android
npx cap open ios
```

Use Android Studio with an Android SDK for Android builds. Use a Mac with Xcode for iOS builds. The iOS project resolves dependencies with Swift Package Manager. Configure platform signing and an application ID you control before distribution.
