# Development and release

[Developer documentation](../README.md#developer-documentation) · [Architecture](architecture.md) · [Testing and troubleshooting](testing.md)

The repository builds one web application. A static HTTPS host serves it directly. Capacitor copies the same assets into Android and iOS projects, where a system WebView runs the game. Web publication, asset synchronization, native compilation, and store distribution are separate release steps.

## Local setup

Use Node.js `22.18.0` or newer and npm. Work from the repository root, which contains `package.json`. `npm ci` installs the locked dependency tree. The project has no required environment variables or server setup for local play.

```sh
node --version
npm --version
npm ci
npm run dev
```

Open the URL printed by Vite. The dev server binds to `127.0.0.1` and normally starts on port `5173`. The production preview server also binds to loopback and normally uses port `4173`. Native development tools are only needed to compile or run the platform apps. [Vite build and deploy guide](https://vite.dev/guide/static-deploy.html) · [Capacitor development workflow](https://capacitorjs.com/docs/basics/workflow)

### Locked tooling and libraries

| Dependency | Locked version | Use |
| --- | --- | --- |
| TypeScript | `5.9.3` | Type-checks source in strict mode and uses ES2022 as the configured target. |
| Vite | `7.3.8` | Starts the dev server and builds static web assets. |
| Phaser | `3.90.0` | Renders the playfield and runs the browser scene loop. |
| Capacitor core, CLI, Android, and iOS | `8.6.3` | Runtime platform detection and native project synchronization. |
| `lucide`, aliased to `lucide-static` | `0.468.0` | Bundled SVG markup for DOM controls. |
| Fontsource Barlow Condensed, IBM Plex Mono, and Space Grotesk | `5.3.0` each | Bundled Latin font assets for headings, HUD, and text. |

[Package manifest](../package.json) · [Lockfile](../package-lock.json) · [TypeScript configuration](../tsconfig.json)

### npm commands

| Command | What it does | Output |
| --- | --- | --- |
| `npm ci` | Installs versions from the package lock. | `node_modules/` |
| `npm run dev` | Serves source with Vite for local development. | Loopback development URL |
| `npm test` | Runs the TypeScript model tests with Node's built-in runner. | Console results and exit status |
| `npm run build` | Runs `tsc --noEmit`, then `vite build`, then `node scripts/build-offline.mjs`. | `dist/`, including `sw.js` |
| `npm run preview` | Serves the last completed `dist/` build for local testing. | Loopback production-preview URL |
| `npm run native:sync` | Runs the production build and then `cap sync`. | Bundled assets and updated project metadata in both native projects |

For a repeatable preview on a separate origin, choose a fixed port.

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

For a general static host, point its publish directory to `dist/`. Expose `index.html` at the application root and serve JavaScript, CSS, JSON manifest, and fonts at their built paths. Use HTTPS for production service worker registration. `npm run preview` is the local check for these assets. [Vite static deployment](https://vite.dev/guide/static-deploy.html)

### Installability and offline caching

The web manifest requests standalone display, relative start URL and scope, theme and background colors, and icons in `192 × 192` and `512 × 512`. The larger icon also supports maskable rendering. Install and offline support depend on the browser and its service worker policy. [Manifest source](../public/manifest.webmanifest)

[`build-offline.mjs`](../scripts/build-offline.mjs) runs after Vite. It walks `dist/`, excludes `sw.js`, sorts normalized relative paths, and hashes both the file names and contents. It writes an asset list and a cache key that combines the registration scope with the first 12 hex digits of the SHA-256 digest. The same build can therefore register independently under different scopes.

| Lifecycle | Behavior |
| --- | --- |
| Registration | `main.ts` registers relative `sw.js` after window load on production web builds with service worker support. Vite dev mode and native Capacitor skip registration. |
| Install | The worker fetches and precaches all listed assets using reload requests. Initial offline use depends on this step completing successfully. |
| Activate | The worker deletes obsolete Pantry Panic caches for its own scope and claims clients. A new worker follows the browser's normal waiting lifecycle because the code does not call `skipWaiting()`. |
| Root or `index.html` navigation | The worker tries the network. If the fetch rejects, it serves cached `index.html`. An HTTP error response from the network does not trigger this fallback. |
| Known static asset | The worker uses the build's cache first, matches the exact URL with `ignoreVary: true`, and falls back to the network on a cache miss. |
| Other requests | The worker leaves them to the browser. |

When testing a deployment upgrade, visit online so the browser can discover the new worker and assets. A waiting worker may need the previous app tabs to close before it activates. [Offline and upgrade checks](testing.md#offline-and-upgrade-checks)

## Existing private web release

The current production build is published on ChatGPT Sites for the project owner. [Open Pantry Panic](https://pantry-panic-night-market.tealbatch5.chatgpt.site)

[`.openai/hosting.json`](../.openai/hosting.json) declares `project_id` and `static.directory` with value `dist`. Keep the existing project identity when releasing updates. The local source workspace and the hosted source checkout can be separate, so a local build or commit alone does not update the deployed Site.

1. Confirm the existing project's release and access state using the configured Site tooling. Preserve its audience and obtain scoped repository write access when needed.
2. Reconcile the publication checkout with the latest hosted source. Use a writable staging checkout on Windows when the working directory's Git metadata is read-only. Preserve the hosted history.
3. Stage the intended source files. Confirm tests and the production build succeed and that the staged source corresponds to the build output. Use the Site source workflow to package and push that exact revision. Supply short-lived credentials through the workflow input and keep them out of Git, artifacts, logs, and the documentation.
4. Save and deploy the pushed commit and its matching static archive using the current audience settings. A deployment that is pending or publishing needs a terminal status check before it can be treated as live.
5. Open the production URL and confirm the expected build. Retain the source commit and release reference for any future investigation or rollback.

Use the installed Sites `site-workflow.mjs` helper where that tooling is available. It receives the project ID as an argument and takes the credential, optional opening result, ordered build commands, and an absolute archive destination in a JSON object on standard input. For a build already completed from the same source, omit duplicate build commands. The helper prepares the archive and verifies the pushed commit. Do not substitute a different archive after the source revision is saved. [Published milestones](project-history.md#web-release-history)

## Native synchronization

The checked-in Capacitor configuration uses app ID `com.pantrypanic.arcade`, display name `Pantry Panic`, `dist` as the web directory, and `#100e16` as the WebView background. Run `npm run native:sync` after changing game logic or assets and before opening the projects for a fresh build. It updates these generated asset directories.

- Android uses `android/app/src/main/assets/public/`.
- iOS uses `ios/App/App/public/`.

Make source changes in `src/`, `index.html`, or `public/`. Native asset folders are copies and are overwritten by sync. Capacitor also manages the relevant platform dependency and generated plugin settings. In the native app, bundled files provide the game assets locally and the web service worker is bypassed. The native shells therefore still need a build and install to pick up newly synced assets. [Capacitor workflow](https://capacitorjs.com/docs/basics/workflow) · [Project configuration](../capacitor.config.ts)

### Android build

| Setting | Value | File |
| --- | --- | --- |
| Application ID and namespace | `com.pantrypanic.arcade` | [App Gradle configuration](../android/app/build.gradle) |
| Minimum SDK | API `24` | [Gradle variables](../android/variables.gradle) |
| Compile and target SDK | API `36` | [Gradle variables](../android/variables.gradle) |
| Android Gradle Plugin and Gradle wrapper | `8.13.0` and `8.14.3` | [Root Gradle configuration](../android/build.gradle), [wrapper properties](../android/gradle/wrapper/gradle-wrapper.properties) |
| Java source and target compatibility | `21` | [Generated Capacitor Gradle configuration](../android/app/capacitor.build.gradle) |
| Native version | `versionName` `1.0`, `versionCode` `1` | [App Gradle configuration](../android/app/build.gradle) |

Install Android Studio and SDK Platform 36 for the configured build. For Capacitor 8 the upstream baseline is Android Studio `2025.2.1` or later. Configure Gradle to use a JDK appropriate for the checked-in Java 21 settings. For the command line, check the JDK used by the wrapper. [Capacitor Android environment setup](https://capacitorjs.com/docs/getting-started/environment-setup#android-requirements)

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

On a Unix-like shell, run `./gradlew :app:assembleDebug` inside `android/`. The debug APK is expected in `android/app/build/outputs/apk/debug/app-debug.apk` after a successful build. The Android activity extends Capacitor's `BridgeActivity` and installs the AndroidX splash screen before `super.onCreate()`. Launcher resources and the launch theme live under `android/app/src/main/res/`. [Main activity](../android/app/src/main/java/com/pantrypanic/arcade/MainActivity.java) · [Launch theme](../android/app/src/main/res/values/styles.xml)

For store distribution, set the release signing configuration and version, build a signed Android App Bundle, and validate it on the intended devices. The app identifier and version settings in the native project are separate from `package.json`. [Capacitor Google Play guide](https://capacitorjs.com/docs/android/deploying-to-google-play)

### iOS build

| Setting | Value | File |
| --- | --- | --- |
| Bundle identifier | `com.pantrypanic.arcade` | [Xcode project settings](../ios/App/App.xcodeproj/project.pbxproj) |
| Deployment target | iOS `15.0` | [Xcode project settings](../ios/App/App.xcodeproj/project.pbxproj) |
| Native version | Marketing version `1.0`, build `1` | [Xcode project settings](../ios/App/App.xcodeproj/project.pbxproj) |
| Swift Package Manager | Capacitor package pinned to `8.6.3`, Swift tools `5.9` | [Generated package manifest](../ios/App/CapApp-SPM/Package.swift) |

Use a Mac with Xcode and its command-line tools. Capacitor 8's upstream minimum is Xcode `26.0`. This project uses Swift Package Manager. Open the `App` target, let Xcode resolve its package, choose a simulator or device, and use Xcode's Run action. [Capacitor iOS environment setup](https://capacitorjs.com/docs/getting-started/environment-setup#ios-requirements)

```sh
npm run native:sync
npx cap open ios
```

The iOS app uses the `Main` and `LaunchScreen` storyboards. The launch screen uses the app's dark background. The app icon is in `Assets.xcassets`. The Info.plist allows portrait and both landscape orientations on iPhone, and all four on iPad. For device builds and distribution, configure an appropriate Apple signing team, confirm the bundle identifier and version, then archive with Xcode. [Info.plist](../ios/App/App/Info.plist) · [Capacitor App Store guide](https://capacitorjs.com/docs/ios/deploying-to-app-store)

## Build outputs and credential handling

Treat `dist/`, `node_modules/`, browser session data, and native copied web assets as generated local material. Keep the lockfile, app source, testing fixtures, build scripts, native project configuration, and original icon assets with the source. Android local SDK paths and signing material and iOS signing credentials belong to the developer or release environment. The installed Site helper and its credentials likewise belong to the release environment.

Use the [test and verification matrix](testing.md#release-verification) to distinguish a synced Capacitor shell from a compiled, installed, device-tested native app.
