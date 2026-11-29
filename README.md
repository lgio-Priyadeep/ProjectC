# Pantry Panic

Pantry Panic is a single-player arcade game inspired by the collect-and-dodge loop of *Bully*’s ConSumo. A runaway lunchbox collects snacks, outgrows gaps in train traffic, and tries to survive the night market.

Earn 15 fruit points to level up and gain 50 arcade points. The largest fresh snack on each level is worth one fruit point and 100 arcade points. Smaller snacks are worth a fraction of both. Fresh pickups build a global streak, and three or more snacks of the same flavor in a row multiply each pickup's arcade points. Each level increases the largest available size by 10% and movement speed by 15%.

Trains knock you back and can take a life. A shield lasts four seconds and absorbs one damaging train hit while you still get knocked back. Skull-marked fruit takes a life through a shield. Bitten rotten fruit removes up to 1.25 fruit points and 125 arcade points. Eating it with an empty bar costs a life. The high score records the highest score reached during a run.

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
