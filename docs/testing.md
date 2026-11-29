# Testing and troubleshooting

[Developer documentation](../README.md#developer-documentation) · [Gameplay reference](gameplay.md) · [Development and release](development-and-release.md)

Use the Node model suite for game rules, a browser for the application and renderer, a production preview for offline behavior, and native devices or emulators for the platform shells. Each layer checks a different part of the build.

## Automated checks

```sh
npm ci
npm test
npm run build
```

`npm test` executes `node --test tests/*.test.ts`. The suite imports the pure TypeScript `Round` model and uses the built-in `node:test` and `node:assert/strict` modules. The browser, Phaser, storage, and native toolchains are outside this suite. Node strips TypeScript types when loading test files. The production type-check uses the separate `tsconfig.json`, which includes `src/` and `capacitor.config.ts`.

| Scenario in `tests/round.test.ts` | Regression covered |
| --- | --- |
| Fresh snacks and matching streaks | Fresh pickups grow the player and increase both streaks when the flavor matches. The third through sixth matches earn `1.2×` to `1.5×`. Changing flavor restarts the local streak, and rotten fruit clears both live counts. |
| Rotten fruit and the empty bar | Four rotten pickups erase five full-size pickups' base value. A nonempty bar can drain to zero without costing a life. Further rotten pickups take a life, bypass an active shield, and can end the round. |
| Level bonuses and scale | `15` fruit points advance the level, carry surplus progress forward, and award `50` arcade points. Current-level size and speed multipliers compound. |
| Fresh size tiers | Spawn weights respect available sizes. Each tier sets base points and collision radius. A level-up removes fresh fruit more than three levels smaller. |
| Unobstructed fruit trajectories | Each of the five food types crosses the visual padding line at a constant heading and exits once it passes the visible field. |
| Faster food from the edges | Starter pickups enter from all four sides. Speeds vary within the configured range. The scheduled spawn enters near an edge. |
| Train warning and fatal hits | Warning lanes cause no damage. A moving train pushes the player, and three unshielded hits end the round. |
| Shield absorption | One shield absorbs the life loss while the lunchbox still moves from knockback. Shield and recovery knockback preserve both streaks. A life-losing hit clears them. |
| Shield duration | The timer reaches zero after four seconds of active simulation following the latest pickup. A later train can deduct a life. |
| Train cadence | First and repeat train deadlines use the `1.5×` frequency factor, allowing the fixed-step scheduling tolerance. |
| Deadly fruit | It costs one life even during shield protection and train recovery, and it can end the run. |
| Diagonal input and resize | Diagonal movement is normalized. The player remains within the available arena after resize and the next tick. |

[Model fixtures and assertions](../tests/round.test.ts)

### Writing a model regression test

Create `new Round(WIDE_FIELD, random)` when the outcome depends on randomness. Step it in `1 / 60` second increments with explicit input. Place a fixture token at the player's position with `age` above the collection threshold and zero velocity to exercise the pickup branches. Give fresh fruit a `sizeLevel` and give trains distinct IDs because a contact is tracked once per train pass. For time-based scenarios, use a predictable random function or put the player away from train lanes and unintended food trajectories.

Assert both the emitted event and resulting state. A shield regression should check lives, shield time, and displacement. A progress regression should check the bar before and after the pickup because draining to zero and starting empty are different cases. Numeric checks on tick durations, velocities, and spawn times need a tolerance for floating-point arithmetic and tick quantization.

## Browser testing

Use the dev server for iteration and `npm run preview` for the packaged web build. The following are manual checks unless a separate browser harness performs them.

| Area | Check |
| --- | --- |
| Startup | The title loads, the playfield mounts, Start enables, fonts and icons appear, and the console has no application errors. |
| Core gameplay | Collect fresh food, let a train warning turn into an impact, use a shield, and reach results through loss of all lives. Replay resets the run. |
| Level and scoring | Watch fractional progress update, level up at `15`, and check the two streak counts and score multiplier. Confirm both best streaks appear in results and the final score can be lower than the peak record. |
| Rotten and deadly fruit | Distinguish the bitten minus-marked fruit from fresh fruit and the skull while they move. Drain a partial bar to zero, then take a life on an additional rotten fruit. Verify deadly fruit deducts a life through a shield. |
| Timer and pause | Verify the shield badge starts at `4s`, counts down, freezes during pause, and vanishes at expiry or after a damaging train hit. The train should throw the player even with a shield. |
| Keyboard and focus | Exercise WASD, arrows, Enter, Escape, `M`, and `F`. Tab through title, pause, and results controls. Check focus moves to the expected action. |
| Touch and orientation | Drag within the arena, then release or cancel the contact. Rotate between portrait and landscape and check the playfield, progress bar, active shield badge, and safe-area layout. |
| Standard gamepad | Test the left stick, D-pad, primary button, and Start. Verify the expected priority if keyboard or touch is active. |
| App lifecycle | Change tabs or background the app. Keep the round paused after returning and resume explicitly. |
| Sound and persistence | Check mute and unmute after user interaction. Reload to confirm the high score and mute preference persist on the current origin. |
| Reduced motion | Start a new page with reduced motion enabled. Verify warning lanes and movement remain legible while shake and decorative effects are suppressed. |

### Windows browser automation

Use the project-prescribed `agent-browser` launcher from the active checkout. It selects a dedicated worktree session and headless Edge browser profile. Start the Vite server in another terminal and substitute the URL it prints if the port differs.

```powershell
$launcher = "$env:USERPROFILE\Documents\Codex\tools\agent-browser\run.cjs"
node $launcher skills get core
node $launcher open http://127.0.0.1:5173/
node $launcher snapshot -i
node $launcher close
```

The launcher is part of the local development environment. A machine without it can run the same checks in a browser manually. Previous automated smoke checks used the dedicated Edge session to inspect DOM state and emulate a phone viewport. For difficult-to-reach branches, a local test can observe a deterministic model fixture while letting `MarketScene` and `main.ts` consume its real events. Keep those fixtures in test code or the dedicated browser session.

### Offline and upgrade checks

1. Run `npm run build` and serve it with `npm run preview` on loopback. Use a fresh browser profile or a distinct preview port for a fresh origin.
2. Open the game online. In the browser's Application panel, confirm the service worker installs and controls the page. Confirm its scoped Cache Storage entry contains `index.html` and the referenced bundles and fonts.
3. Start a run and establish a high score. Enable offline mode and reload. Confirm the title, controls, arena, and saved score load. Start a new run while still offline.
4. Return online. When verifying an upgrade, build a changed version, visit online, and confirm that the page can load the new version. Close old controlled tabs if a worker is waiting, then recheck offline reload after the new worker activates.

The Windows launcher can toggle offline mode and reload in the same session.

```powershell
$launcher = "$env:USERPROFILE\Documents\Codex\tools\agent-browser\run.cjs"
node $launcher set offline on
node $launcher reload
node $launcher set offline off
```

[Service worker lifecycle in this project](development-and-release.md#installability-and-offline-caching)

## Release verification

| Area | Recorded status through web release 4 | Checks still needed for wider distribution |
| --- | --- | --- |
| Model tests | All 11 cases pass. | Add regression coverage when changing model behavior. |
| Production web build | Type-check, Vite build, and service worker generation passed. | Test any newly introduced build target or hosting path. |
| Private web hosting | Four versions have been published, with release 4 live for the owner. | Verify a change on the production URL after any deployment. |
| Desktop browser | Local Edge checks exercised start, scoring, impacts, pause, replay, persistence, and the new mechanics across development. Standard-gamepad input was exercised with emulated input. | Test physical controllers and broaden browser coverage when required. |
| Mobile browser | Phone-sized Edge emulation exercised touch and layout. Recent runs checked the level bar and active shield timer. | Run physical mobile Safari and Android Chrome checks for touch, orientation, safe areas, and audio. |
| Offline web | A production preview was verified to reload offline and retain the high score. | Retest when service worker, cache, or deployment behavior changes. |
| Android and iOS | Both platform projects exist and the web asset sync passed. | Compile, install, and verify each platform with its native toolchain. Signing and store distribution are separate from sync. |

### Native smoke checks

After building and installing each platform app, check cold launch and splash transition, input and safe areas in each supported orientation, gamepad behavior if relevant, backgrounding and resume, sound after navigation or interruption, and local storage across an application restart. Test play in airplane mode with the packaged assets. Verify that the installed app shows the same game rules and recent changes as the production web build.

## Troubleshooting

| Symptom | What to inspect |
| --- | --- |
| Start remains disabled | Wait for the Phaser scene to load. Inspect the console, the scene bundle request, and the `#load-error` alert. Confirm that all JavaScript files are served at the built relative paths. |
| The page shows plain HTML or modules fail to load | Compare `index.html` asset names with the actual `dist/assets` directory. Check response status and content type. A fallback page returned for a missing JavaScript or CSS asset can look like a successful HTTP request. Deploy the whole build together. |
| Offline reload fails | Use a production preview or HTTPS host, wait for cache installation and controller activation, and test the same origin and scope. Check whether a required asset failed to precache. |
| Offline play shows the previous version | Go online and let the browser discover the current worker. Check for an installed worker waiting on older tabs. Close those tabs and open the game online before checking offline again. |
| The browser reports a different high score | Check the origin, port, and profile. Native WebViews and browser origins use separate storage. Compare the final score with the peak record when rotten fruit was collected. |
| The game pauses unexpectedly | Check document visibility and focus. A window blur or background transition pauses the active round by design. |
| The shield or progress appears frozen | Verify the round is running. The simulation clock freezes during pause and is bounded during rendering stalls. |
| No sound | Check the stored mute setting and start, resume, or unmute through a direct user gesture so Web Audio can unlock. Inspect the device volume and browser sound policy. |
| Gamepad input is absent | Check that the browser reports the pad as connected with `standard` mapping. Press a controller button after focusing the page, then test the D-pad or left stick. |
| Vite reloads while syncing native projects | `cap sync` writes native copies of `index.html`. Finish syncing before browser QA, or test the already-built `dist/` with the production preview. |
| Windows headless Edge cannot start | Run the checkout launcher from the project root and check the active worktree session, browser installation, and sandbox permissions. The browser's runtime folder is excluded from Vite's watch list. |
| Android debug build cannot find the SDK or JDK | Confirm SDK 36 is installed, the project can find the SDK, and the Gradle wrapper uses an appropriate Java 21 toolchain. |
| A native install still has older gameplay | Run `npm run native:sync`, rebuild the platform project, and reinstall the binary. A Sites deployment updates the web release and leaves installed native binaries on their packaged assets. |
