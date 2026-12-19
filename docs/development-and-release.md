# Development and release

[Developer documentation](../README.md#developer-documentation) · [Architecture](architecture.md) · [Level editor guide](level-editor.md) · [Testing and troubleshooting](testing.md)

The repository builds one web application. A static HTTPS host serves it directly. Capacitor copies the same assets into Android and iOS projects, where a system WebView runs the game. Web publication, asset synchronization, native compilation, and store distribution are separate release steps.

## Local setup

Use Node.js `22.18.0` or newer and npm. Run these commands from the repository root. `npm ci` installs the versions recorded in the lockfile. Local play needs only the Vite dev server.

```sh
node --version
npm --version
npm ci
npm run dev
```

Open the URL printed by Vite. The dev and preview servers bind to `127.0.0.1` and default to ports `5173` and `4173`, respectively. Choose **Play arcade** for randomized survival, **Play campaign** for the bundled three-stage campaign, or **Level editor** to author and playtest a draft. Keep the same protocol, hostname, port, and browser profile to reopen a local draft. To move a draft between dev, preview, and another device, export and import its level file. Loopback URLs and HTTPS provide the secure browser context used by `crypto.randomUUID()` when the editor creates IDs. [Editor drafts and level files](level-editor.md#undo-edits-and-move-levels-between-browsers) · [Vite 7 deployment guide](https://v7.vite.dev/guide/static-deploy)

For a machine transfer, follow the [session handoff](editor-handoff.md). Extract the complete source into a fresh directory, including the lockfile, examples and native projects. Run `npm ci` on the destination with registry access or a populated npm cache. Leave dependency folders and build outputs behind. Transfer browser drafts through [level export](level-editor.md#undo-edits-and-move-levels-between-browsers).

### Tooling and libraries

| Dependency | Use |
| --- | --- |
| TypeScript | Type-checks the source in strict mode with ES2022 as the configured target. |
| Vite | Starts the dev server and builds static web assets. |
| Phaser | Renders the playfield and runs the browser scene loop. |
| Capacitor core, CLI, Android, and iOS | Detects the runtime platform and synchronizes the native projects. |
| `lucide`, aliased to `lucide-static` | Bundles SVG markup for DOM controls. |
| Fontsource Barlow Condensed, IBM Plex Mono, and Space Grotesk | Bundles Latin fonts for headings, HUD, and text. |

Check the package manifest for the Node minimum, scripts, and dependency ranges. Check the lockfile for exact resolved versions. [Package manifest](../package.json) · [Lockfile](../package-lock.json) · [TypeScript configuration](../tsconfig.json)

### npm commands

| Command | What it does | Output |
| --- | --- | --- |
| `npm ci` | Installs versions from the package lock. | `node_modules/` |
| `npm run dev` | Serves source with Vite for local development. | Loopback development URL |
| `npm test` | Runs all `tests/*.test.ts` files, including gameplay, file compatibility, map edits, inspector, input and offline worker checks. [Coverage](testing.md#automated-checks) | Console results and exit status |
| `npm run build` | Runs `tsc --noEmit`, then `vite build`, then `node scripts/build-offline.mjs`. | `dist/`, including `sw.js` |
| `npm run preview` | Serves the last completed `dist/` build for local testing. | Loopback production-preview URL |
| `npm run native:sync` | Runs the production build and then `cap sync`. | Bundled assets and updated project metadata in both native projects |

Choose a fixed port for a repeatable preview, or an unused port for a clean first-load check. An earlier preview on the same origin can still have a service worker and saved data. Stop the dev or preview server with Ctrl+C when finished.

```sh
npm run build
npm run preview -- --strictPort --port 4174
```

## Production web build

Vite's `base: './'` keeps the script, stylesheet, font, manifest, and icon URLs relative. `dist/index.html` is the entry point, `dist/assets/` contains the hashed bundles and font files, and Vite copies the public manifest and icons into `dist/`. The larger Phaser scene is loaded from a dynamic import. The deployment publishes the complete output directory so the entry point and its referenced assets belong to the same build.

```text
dist/
  index.html
  assets/
  icons/
    icon-192.png
    icon-512.png
  manifest.webmanifest
  sw.js
```

For a general static host, point its publish directory to `dist/`. Expose `index.html` at the application root and serve JavaScript, CSS, the web manifest, and fonts at their built paths. Use HTTPS in production so the browser can register the service worker. Use `npm run preview` for local verification of arcade, campaign editing, and playtests. The release bundle includes the editor code. Drafts live in the user's origin and profile. [Vite 7 static deployment](https://v7.vite.dev/guide/static-deploy) · [Draft storage](architecture.md#local-persistence)

### Installability and offline caching

The web manifest requests standalone display, relative start URL and scope, theme and background colors, and icons in `192 × 192` and `512 × 512`. The larger icon also supports maskable rendering. Install and offline support depend on the browser and its service worker policy. [Manifest source](../public/manifest.webmanifest)

[`build-offline.mjs`](../scripts/build-offline.mjs) runs after Vite. It walks `dist/`, excludes `sw.js`, sorts normalized relative paths, and hashes both the file names and contents. It writes an asset list and a cache key that combines the registration scope with the first 12 hex digits of the SHA-256 digest. The same build can therefore register independently under different scopes.

| Lifecycle | Behavior |
| --- | --- |
| Registration | `main.ts` registers relative `sw.js` after window load on production web builds with service worker support. Vite dev mode and native Capacitor skip registration. |
| Install | The worker fetches and precaches all listed assets using reload requests. Initial offline use depends on this step completing successfully. |
| Activate | The worker deletes obsolete Pantry Panic caches for its own scope and claims clients. A new worker follows the browser's normal waiting lifecycle because the code does not call `skipWaiting()`. |
| Root or `index.html` navigation | The worker tries the network and serves the installed `index.html` if the fetch fails or the server returns a 5xx response. HTTP 4xx responses still reach the browser. |
| Known static asset | The worker uses the build's cache first, matches the exact URL with `ignoreVary: true`, and falls back to the network on a cache miss. |
| Asset from a waiting update | For URLs in `assets/`, the active worker can also use an exact match from another Pantry Panic cache in the same scope. This lets a newly loaded page start if connectivity drops before the waiting worker activates. |
| Other requests | The worker leaves them to the browser. |

When testing a deployment upgrade, visit online so the browser can discover the new worker and assets. A waiting worker may need the previous app tabs to close before it activates. [Offline and upgrade checks](testing.md#offline-and-upgrade-checks)

## Existing private web release

Pantry Panic has an owner-only Site. Use Sites to match the live deployment to its saved version and source commit before recording a release. Hosted players receive game updates when a deployment containing those updates succeeds. [Project history](project-history.md#current-release-status)

Use the existing `project_id` and the `dist` static output directory from the hosting manifest. A release uses a pushed source revision and the archive built from that revision. [Hosting manifest](../.openai/hosting.json)

1. Confirm the Site's access and release state. Use scoped repository access for the existing Site and reconcile the release checkout with hosted history. Use a writable staging checkout if Git metadata is read-only.
2. Run the model tests and build from the intended source. Use the Sites source workflow to push that revision and package its `dist/` output. Supply scoped credentials through the workflow's private input.
3. Use the Sites owner-only save and deploy operation with the verified commit and its matching archive. If that operation is unavailable, save the version and then use the private deployment operation for the saved version.
4. Check the status until it reaches a terminal result. After success, smoke-test the expected features at the production URL and record the Site version, source commit, access, date, and checks in project history.

Where installed, run the Sites source helper as `node <plugin-root>/scripts/site-workflow.mjs --project-id <project_id>` with the absolute helper path. Supply the newline-terminated JSON input through stdin after the helper prompts for it. Pass `credential` and the complete prior `source` result if available. For packaging, include any remaining `commands` as ordered argument arrays and an absolute `archivePath`. Use the commit and archive it returns together. [Published milestones](project-history.md#web-release-history)

## Native synchronization

The checked-in Capacitor configuration uses app ID `com.pantrypanic.arcade`, display name `Pantry Panic`, `dist` as the web directory, and `#100e16` as the WebView background. Run `npm run native:sync` after changing game logic or assets and before opening the projects for a fresh build. It updates these generated asset directories.

- Android uses `android/app/src/main/assets/public/`.
- iOS uses `ios/App/App/public/`.

Make game changes in `src/`, `index.html`, or `public/`. Sync overwrites the native asset copies and updates relevant Capacitor dependency and plugin settings. The native WebViews load packaged files directly. After sync, rebuild and install each affected native app to test the new assets. [Project configuration](../capacitor.config.ts)

### Android build

| Setting | Value | File |
| --- | --- | --- |
| Application ID and namespace | `com.pantrypanic.arcade` | [App Gradle configuration](../android/app/build.gradle) |
| Minimum SDK | API `24` | [Gradle variables](../android/variables.gradle) |
| Compile and target SDK | API `36` | [Gradle variables](../android/variables.gradle) |
| Android Gradle Plugin and Gradle wrapper | `8.13.0` and `8.14.3` | [Root Gradle configuration](../android/build.gradle), [wrapper properties](../android/gradle/wrapper/gradle-wrapper.properties) |
| Java source and target compatibility | `21` | [Generated Capacitor Gradle configuration](../android/app/capacitor.build.gradle) |
| Native version | `versionName` `1.0`, `versionCode` `1` | [App Gradle configuration](../android/app/build.gradle) |

Install Android Studio and SDK Platform 36 for the configured build. Capacitor 8 requires Android Studio `2025.2.1` or newer. Configure the Gradle JDK for the checked-in Java 21 settings and verify the wrapper's JVM with `gradlew --version`. [Capacitor 8 Android requirements](https://capacitorjs.com/docs/updating/8-0#upgrade-android-studio)

```sh
npm run native:sync
npx cap open android
```

Use Android Studio's `app` run configuration with a connected device or emulator. On Windows the command-line debug build runs from the `android` directory.

```powershell
Push-Location android
.\gradlew.bat --version
.\gradlew.bat :app:assembleDebug
Pop-Location
```

On a Unix-like shell, run `./gradlew :app:assembleDebug` inside `android/`. If extraction dropped the executable bit, use `sh gradlew :app:assembleDebug`. The debug APK is expected in `android/app/build/outputs/apk/debug/app-debug.apk` after a successful build. The Android activity extends Capacitor's `BridgeActivity` and installs the AndroidX splash screen before `super.onCreate()`. Launcher resources and the launch theme live under `android/app/src/main/res/`. [Main activity](../android/app/src/main/java/com/pantrypanic/arcade/MainActivity.java) · [Launch theme](../android/app/src/main/res/values/styles.xml)

[MainActivity](../android/app/src/main/java/com/pantrypanic/arcade/MainActivity.java) registers [LevelExportPlugin](../android/app/src/main/java/com/pantrypanic/arcade/LevelExportPlugin.java) before bridge startup and signals `pantry-panic:activity-pause` on pause. The plugin stages a UTF-8 snapshot in app cache, removes the JSON payload from the pending call and opens Android's `ACTION_CREATE_DOCUMENT` picker. Check cancellation, failed writes and successful saves separately. The plugin cleans up the staged file after the picker result.

On the web and iOS, [the editor](../src/editor.ts) requests a download through a Blob URL. WebView handling can vary. **Copy level JSON** uses the Clipboard API with a manual selection fallback. Verify the saved content by importing it again. [Native smoke checks](testing.md#native-smoke-checks)

For store distribution, set the release signing configuration and version, build a signed Android App Bundle, and validate it on the intended devices. The app identifier and version settings in the native project are separate from `package.json`. [Capacitor Google Play guide](https://capacitorjs.com/docs/android/deploying-to-google-play)

### iOS build

| Setting | Value | File |
| --- | --- | --- |
| Bundle identifier | `com.pantrypanic.arcade` | [Xcode project settings](../ios/App/App.xcodeproj/project.pbxproj) |
| Deployment target | iOS `15.0` | [Xcode project settings](../ios/App/App.xcodeproj/project.pbxproj) |
| Native version | Marketing version `1.0`, build `1` | [Xcode project settings](../ios/App/App.xcodeproj/project.pbxproj) |
| Swift Package Manager | Swift tools `5.9` and an exact Capacitor pin | [Generated package manifest](../ios/App/CapApp-SPM/Package.swift) |

Use a Mac with Xcode and its command-line tools. Capacitor 8 requires Xcode `26.0` or newer. Open the `App` target, let Swift Package Manager resolve its dependencies, choose a simulator or device, and use Xcode's Run action. [Capacitor 8 iOS requirements](https://capacitorjs.com/docs/updating/8-0#upgrade-xcode)

```sh
npm run native:sync
npx cap open ios
```

The iOS app uses the `Main` and `LaunchScreen` storyboards. The launch screen uses the app's dark background. The app icon is in `Assets.xcassets`. The Info.plist allows portrait and both landscape orientations on iPhone, and all four on iPad. For device builds and distribution, configure an appropriate Apple signing team, confirm the bundle identifier and version, then archive with Xcode. [Info.plist](../ios/App/App/Info.plist) · [Capacitor App Store guide](https://capacitorjs.com/docs/ios/deploying-to-app-store)

## Build outputs and credential handling

Treat `dist/`, `node_modules/`, browser session data, and native copied web assets as generated local material. Keep the lockfile, app source, testing fixtures, build scripts, native project configuration, and original icon assets with the source. Android local SDK paths and signing material and iOS signing credentials belong to the developer or release environment. The installed Site helper and its credentials likewise belong to the release environment.

Use the [test and verification matrix](testing.md#release-verification) to distinguish a synced Capacitor shell from a compiled, installed, device-tested native app.

## Keeping the docs current

- When an editor phase ships, update the [roadmap](editor-roadmap.md), [handoff](editor-handoff.md), user walkthrough and regression checks together. Record which environments actually ran and any unresolved issues. Keep hosted release claims separate from local capabilities.

- For scoring, pickup, or level changes, update the gameplay reference. Update the README and the in-game guide when the player-facing rules change. [Gameplay reference](gameplay.md) · [In-game guide](../index.html)
- For campaign schema, editor controls, or task, zone, pattern, and boss timing changes, update the editor guide, campaign rules, and affected checks. Verify file format changes against both JSON examples, the decoder, and the playtest validator. Check compatibility with older exports and drafts. [Level file format](level-editor.md#level-file-format) · [Loading Bay example](../examples/loading-bay.json) · [Campaign rules](gameplay.md#authored-campaigns) · [Editor browser checks](testing.md#level-editor-and-campaign-playtests)
- For HUD, controls, rendering, or storage changes, update the architecture and the affected browser checks. [Architecture](architecture.md) · [Browser testing](testing.md#browser-testing)
- For toolchain, build, offline, or native packaging changes, update this guide and the relevant verification steps. Refer to the manifest, lockfile, and platform files for their current settings. [Release verification](testing.md#release-verification)
- For a publication, record the verified Site version, commit, date, and access in project history. Record native sync, compilation, and installation results when each check runs. [Project history](project-history.md)
