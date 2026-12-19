# CapApp-SPM

This Capacitor-generated Swift package resolves the iOS app's native dependencies. `Package.swift` records the Swift tools version, minimum iOS version, and exact versions of the Capacitor dependencies managed by the CLI. [Package.swift](Package.swift)

The checked-in manifest uses Swift tools 5.9, iOS 15 and Capacitor Swift PM 8.6.3. The `CapApp-SPM` target links the Capacitor and Cordova products. The CLI owns the manifest. Check it after each sync and keep the root [npm lockfile](../../../package-lock.json) with the checkout.

The WebView loads the packaged assets directly. Test draft persistence after a cold launch, background pause and file sharing with the iOS picker or clipboard fallback. The Android `LevelExport` plugin is specific to Android. [Native smoke checks](../../../docs/testing.md#native-smoke-checks)

On a Mac, run `npm ci` and `npm run native:sync` from the repository root. Sync builds the game, copies `dist/` into `ios/App/App/public/`, and updates the generated Capacitor settings. Open the project with `npx cap open ios`, let Xcode resolve the package, then build and run the `App` target to test the packaged game. Make dependency updates through the root npm manifests and sync again. [iOS build guide](../../../docs/development-and-release.md#ios-build)
