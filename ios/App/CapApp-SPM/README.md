# CapApp-SPM

This Capacitor-generated Swift package resolves the iOS app's native dependencies. `Package.swift` records the Swift tools version, minimum iOS version, and exact versions of the Capacitor dependencies managed by the CLI. [Package.swift](Package.swift)

On a Mac, run `npm ci` and `npm run native:sync` from the repository root. Sync builds the game, copies `dist/` into `ios/App/App/public/`, and updates the generated Capacitor settings. Open the project with `npx cap open ios`, let Xcode resolve the package, then build and run the `App` target to test the packaged game. Make dependency updates through the root npm manifests and sync again. [iOS build guide](../../../docs/development-and-release.md#ios-build)
