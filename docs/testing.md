# Testing and troubleshooting

[Developer documentation](../README.md#developer-documentation) · [Gameplay reference](gameplay.md) · [Level editor guide](level-editor.md) · [Development and release](development-and-release.md)

Use the Node model suite for game rules, a browser for the application and renderer, a production preview for offline behavior, and native devices or emulators for the platform shells. Each layer checks a different part of the build.

## Automated checks

```sh
npm ci
npm test
npm run build
```

`npm test` executes `node --test tests/*.test.ts`. Node loads the TypeScript `Round` model with type stripping, and the tests use `node:test` and `node:assert/strict`. Use the browser checks below for the DOM, Phaser visuals, and storage. The production build runs a separate type-check that includes `src/` and `capacitor.config.ts`.

| Scenario in `tests/round.test.ts` | Regression covered |
| --- | --- |
| Fresh snacks and matching streaks | Fresh pickups increase Sweep, and matching flavors of different sizes extend the local streak. The third through sixth matches earn `1.2×` to `1.5×`. Changing flavor restarts the local streak. |
| Fruit history | The last fresh pickup and top two flavor counts track the whole run through hazards and streak resets. |
| Rotten fruit and zero progress | Four rotten pickups at level 1 erase five full-size pickups' base value. The score penalty grows with level. Starting at zero progress costs a life through a shield and can end the run. Progress draining to zero preserves the current life. |
| Level bonuses and growth | `15` fruit points advance the level, carry surplus forward, and award the level bonus. Player radius grows at level-up, and both streaks carry forward. Later pickups in the same tick use the new level for fruit progress and rotten penalties. |
| Fresh size tiers | Spawn weights adjust to available tiers. The assigned tier sets base score and collision radius. The size gap from the current level sets fruit progress. Level-up removes outgrown arcade fruit. |
| Unobstructed fruit trajectories | Each of the five food types crosses the visual padding line at a constant heading and exits once it passes the visible field. |
| Faster food from the edges | Starter pickups enter from all four sides. Speeds vary within the configured range. The scheduled spawn enters near an edge. |
| Train warning and fatal hits | Warning lanes cause no damage. A moving train pushes the player, and three unshielded hits end the round. |
| Shield absorption | One shield absorbs the life loss while the lunchbox still moves from knockback. Shielded hits, recovery knockback, and life-losing hits all clear both streaks. |
| Shield duration | The timer reaches zero after four seconds of active simulation following the latest pickup. A later train can deduct a life. |
| Train cadence | First and repeat train deadlines use the `1.5×` frequency factor, allowing the fixed-step scheduling tolerance. |
| Deadly fruit | It costs one life even during shield protection and train recovery, and it can end the run. |
| Diagonal input and resize | Diagonal movement is normalized. The player remains within the available arena after resize and the next tick. |

[Model fixtures and assertions](../tests/round.test.ts)

| Scenario in `tests/campaign.test.ts` | Regression covered |
| --- | --- |
| Saved starting setup | The starting level, progress, lives, score, and slowdown apply in the model. Replaying the same inputs from the same setup reproduces the run. |
| Stage flow | Authored events spawn on schedule, wave objectives advance, and score and lives carry into the next stage. The last wave emits campaign completion. |
| Boss hit registration | The switch waits for scripted trains to exit. Each new hit requires leaving and touching the switch again. |
| Map walls | A placed wall stops player movement along the approach axis. |
| Task-linked timeline | A beacon releases repeated train events, a dodge task waits for both passes, and the opening delay precedes the switch window. |
| Missed deadline | The wave's event timeline restarts and pickups from the failed attempt clear. |
| Power-ups | A speed boost changes player speed and expires, train slow reduces travel speed and expires, and extra life respects the three-life cap. |
| Authoring validation | Missing prerequisites, tasks gated by their own outputs, and timings that prevent enough spawns from counting toward a deadline are flagged. These checks include repeat intervals, task-relative delays, pickup readiness, and train warnings. |
| Playtest log | The log records task, pickup, train, and boss event order without changing the run. It distinguishes a task timeout from a missed boss switch window. |

[Campaign fixtures and assertions](../tests/campaign.test.ts)

| Scenario in `tests/level-files.test.ts` | Regression covered |
| --- | --- |
| File round trip | Campaign data, task links, saved setups, and the selected setup survive encoding and decoding. |
| Import compatibility | Older bare campaign arrays and unfinished encounters are readable. Malformed files, unsupported versions, and invalid setups are rejected. |
| Edit history | Undo and redo preserve selection context. No-op edits leave history intact, and a new edit after undo clears redo. |

[Level-file and history fixtures](../tests/level-files.test.ts)

Run just the relevant suite while iterating, then run `npm test` and `npm run build` before release.

```sh
node --test tests/campaign.test.ts tests/level-files.test.ts
```

### Writing a model regression test

Create `new Round(WIDE_FIELD, random)` when the outcome depends on randomness. Step it in `1 / 60` second increments with explicit input. Place a fixture token at the player's position with `age` above the collection threshold and zero velocity to exercise the pickup branches. Give fresh fruit a `sizeLevel` and give trains distinct IDs because a contact is tracked once per train pass. For time-based scenarios, use a predictable random function or put the player away from train lanes and unintended food trajectories.

Assert both the emitted event and resulting state. A shield regression should check lives, shield time, and displacement. For rotten fruit, assert progress and lives with partial progress and zero progress as separate starting states. Give tick deadlines and floating-point velocities appropriate tolerances.

For campaign scenarios, construct a stage with `newStage()`, set its waves and spawns, and create `new Round(CUSTOM_WIDTH, random, [stage])`. Assert trigger time, active objective, task progress, and resulting actors or completion events. Use ticks around a threshold to check both sides of the boundary. Model tests exercise simulation and validation. Browser checks cover the editor forms, placement, timeline slider, draft storage, and scene integration.

## Browser testing

Use the dev server for iteration and `npm run preview` for the packaged web build. The following are manual checks unless a separate browser harness performs them.

| Area | Check |
| --- | --- |
| Startup | The title loads, the playfield mounts, Start enables, fonts and icons appear, and the console has no application errors. Start a run and confirm `0.00` score, three lives, Level 1, zero progress, and `Sweep 0`. |
| Core gameplay | Collect fresh food, let a train warning turn into an impact, use a shield, and reach results through loss of all lives. Replay resets the run. |
| Level and scoring | Watch the level number fill from the bottom and drain on a rotten pickup. At level-up, check the full old number, the new outline, then the surplus fill. Confirm the accessible progress reports the current value and reduced motion updates the visible level immediately. |
| Sweep and flavor streak | Collect three fresh picks of one flavor and check that the sprite and `1.2×` appear beside Sweep. Switch flavor or hit a hazard and check that the multiplier hides. After a hazard, the last fruit remains visible and Sweep resets. |
| Favorite fruit | End a run after collecting all three flavors. Confirm Game Over ranks up to two by count with the correct sprites, including tie order. After retrying, check that the last-fruit display is empty. End a run with zero fresh pickups to check that Favorite fruit stays hidden. |
| Rotten and deadly fruit | Distinguish the bitten minus-marked fruit from fresh fruit and the skull while they move. Drain partial progress to zero, then lose a life on another rotten pickup. Verify deadly fruit deducts a life through a shield. |
| Timer and pause | Verify the shield badge starts at `4s` and the ring starts full. Both count down, freeze during pause, and vanish at expiry or after a damaging train hit. |
| Keyboard and focus | Exercise WASD, arrows, Enter, Escape, `M`, and `F`. Tab through title, pause, and results controls. Check focus moves to the expected action. |
| Touch and orientation | Drag within the arena, then release or cancel the contact. Rotate between portrait and landscape and check the playfield, level number, active shield badge, and safe-area layout. |
| Standard gamepad | Test the left stick, D-pad, primary button, and Start. Verify the expected priority if keyboard or touch is active. |
| App lifecycle | Change tabs or background the app. Keep the round paused after returning and resume explicitly. |
| Sound and persistence | Check mute and unmute after user interaction. Reload to confirm the high score and mute preference persist on the current origin. |
| Reduced motion | Start a new page with reduced motion enabled. Verify warning lanes and movement remain legible while shake and decorative effects are suppressed. |

### Level editor and campaign playtests

| Area | Check |
| --- | --- |
| Placement and navigation | Open **Level editor** from the toolbar. Place and move a start, wall, pickup, and train with the map and inspector. Verify keyboard placement with arrow keys and Enter, exact X and Y edits, and lane orientation after changing the train direction. |
| Stages and waves | Add and reorder stages and waves. Duplicate a wave with linked tasks and verify the copied wave retains its links. Change one copy and confirm the other keeps its original settings. |
| Timeline | Drag an event and check its numeric delay. Set a repeat count and interval, edit the warning and train speed, and link an event to a task. In play, verify the first and repeated spawns relative to the trigger. |
| Validation | Try a boss wave without a switch, a reach task without a beacon, a removed task still referenced by an event, and a collect task with too few snacks. Check the status message and whether the appropriate playtest button is disabled. |
| Boss sequence | Set a reach task followed by a dodge task. Place a beacon that triggers a repeated train event. Check task order, opening delay, switch window, hit count, attack rest, and the difference between repeating tasks and completing them once. Miss a task deadline and check the restart. |
| Power-ups | Give a pickup a custom name, color, spawn trigger, and field lifetime. Verify its appearance and test the four effects, timed expiry, and the life cap. Check that the shield can absorb a train hit and preserves knockback. |
| Playtest scope and records | Play just the selected wave, then the full campaign. Verify the results heading, the starting position, stage transitions, and **Back to editor**. Confirm that arcade records stay independent of playtest scores. |
| Playtest setups | Set a custom level, progress, lives, score, and slowdown. Confirm the player starts with those values and retry restores the same setup. Change the selected setup and reload to confirm it persists. Check **Fresh start** resets starting values. |
| Playtest log | Return from a wave or full campaign and expand its latest log. Match stage, wave, setup, timestamps, and entity IDs to the run. Check that a task timeout and an expired switch window have distinct entries. Retry and confirm the log reports only the new run. |
| History and level files | Undo and redo a map edit, a timing edit, and a setup change. Export the level file, change the draft, then import the file and undo the replacement. Import malformed JSON and verify the previous draft stays available. Reload and check that the current draft and setup return. |
| Drafts and responsive layout | Reload on the same origin to check autosave and load a draft saved before optional task fields existed. At phone width, check horizontal overflow, touch placement, timeline and inspector access, and round-trip navigation after a playtest. |

For a quick end-to-end check, import the guide's one-snack level on a fresh preview origin. With **Fresh start** selected, choose **Playtest wave** and stand still. Expect **Wave cleared**, score `1.00`, and log entries for wave start, bao spawn, collection, and wave clear. Return to the editor, choose **Playtest campaign**, and expect **Campaign cleared** for the same encounter. [Sample level file](level-editor.md#level-file-format)

### Windows browser automation

Use the project's `agent-browser` launcher from the active checkout. It selects a dedicated worktree session and headless Edge profile. Start Vite in another terminal and substitute the URL it prints. Use `npm run preview` for the production build and offline checks.

```powershell
$launcher = "$env:USERPROFILE\Documents\Codex\tools\agent-browser\run.cjs"
node $launcher skills get core
node $launcher open http://127.0.0.1:5173/
node $launcher wait '#start:enabled'
node $launcher snapshot -i
node $launcher press Enter
node $launcher wait '[data-state=running]'
node $launcher get text '#sweep'
node $launcher get attr '#level-progress' aria-valuetext
node $launcher press Escape
node $launcher wait '[data-state=paused]'
node $launcher snapshot -i
node $launcher close
```

The launcher is installed in the Windows development environment. Run the same checks manually on other machines. Use deterministic model fixtures for hard-to-reach scoring and collision cases. Use a browser to check how the application presents those states and events.

### Offline and upgrade checks

1. Run `npm run build` and serve it with `npm run preview` on loopback. Use a fresh browser profile or a distinct preview port for a fresh origin.
2. Open the game online. In the browser's Application panel, confirm the service worker installs and controls the page. Confirm its scoped Cache Storage entry contains `index.html` and the referenced bundles and fonts.
3. Establish an arcade high score and save a small editor draft. Enable offline mode and reload. Confirm the title, controls, arena, and saved score load. Start a new arcade run, then open the editor on the same origin and playtest the saved wave while still offline.
4. Return online. When verifying an upgrade, build a changed version, visit online, and confirm that the page can load the new version. Close old controlled tabs if a worker is waiting, then recheck offline reload after the new worker activates.

After opening the production preview with the Windows launcher, keep the same session open for the offline reload. Restore connectivity and close the browser when finished.

```powershell
$launcher = "$env:USERPROFILE\Documents\Codex\tools\agent-browser\run.cjs"
node $launcher wait --fn 'Boolean(navigator.serviceWorker.controller)'
node $launcher set offline on
node $launcher reload
node $launcher wait '#start:enabled'
node $launcher press Enter
node $launcher wait '[data-state=running]'
node $launcher set offline off
node $launcher close
```

[Service worker lifecycle in this project](development-and-release.md#installability-and-offline-caching)

## Release verification

| Area | What to verify for the candidate build |
| --- | --- |
| Model and production build | Run `npm test` and `npm run build`. Confirm the build includes `dist/sw.js` and the web manifest. |
| Desktop browsers | Run the arcade and editor smoke checks on the production preview. Exercise physical gamepads when validating controller support. |
| Mobile browsers | Use phone emulation for the arcade and editor layouts. Check touch, orientation, safe areas, and audio on physical iOS Safari and Android Chrome when preparing a mobile release. |
| Offline web | Verify initial caching and offline reload. Run the upgrade check when the service worker, cached assets, or hosting path changes. |
| Private web hosting | Match the successful deployment to the intended saved version and commit. Open the production URL with the intended access and smoke-test the published build. |
| Android and iOS | Sync assets, compile, and install on the relevant emulator, simulator, or device. Run the native smoke checks and record each step separately. Verify signing on the distribution build. |

Record verification against the source revision and target you tested. Published revisions and dated results belong in project history. [Project history](project-history.md#current-release-status)

### Native smoke checks

Use the platform build steps with the source revision you intend to test. After installation, cold-launch the app and check the splash transition, touch and safe areas in each supported orientation, and gamepads where relevant. Background the app during a run, return, and resume. Check sound after an interruption and confirm the arcade high score, mute setting, and editor draft survive an application restart. Cold-launch in airplane mode and start an arcade run and a saved wave to verify the packaged assets. Compare the installed gameplay with the production preview for the same revision. [Native build steps](development-and-release.md#native-synchronization)

## Troubleshooting

| Symptom | What to inspect |
| --- | --- |
| Start remains disabled | Wait for the Phaser scene to load. Inspect the console, the scene bundle request, and the `#load-error` alert. Confirm that all JavaScript files are served at the built relative paths. |
| The page shows plain HTML or modules fail to load | Compare `index.html` asset names with the actual `dist/assets` directory. Check response status and content type. A fallback page returned for a missing JavaScript or CSS asset can look like a successful HTTP request. Deploy the whole build together. |
| Offline reload fails | Use a production preview or HTTPS host, wait for cache installation and controller activation, and test the same origin and scope. Check whether a required asset failed to precache. |
| Offline play shows the previous version | Go online and let the browser discover the current worker. Check for an installed worker waiting on older tabs. Close those tabs and open the game online before checking offline again. |
| The browser reports a different high score | Check the origin, port, profile, and scoring version. Native WebViews have separate storage, and the current scoring rules use their own record key. Compare the final score with the peak record when rotten fruit was collected. [Storage details](architecture.md#local-persistence) |
| An editor draft appears missing | Open the same URL, port, and browser profile in which it was created. The hosted Site and each native app have separate storage. Check the editor for a save failure message. [Draft storage](level-editor.md#playtest-and-save) |
| A level file fails to import | Read the import status under the toolbar. Check the version, normalized points, and setup IDs, or try opening the guide's sample file first. A failed import preserves the current draft. [Level file format](level-editor.md#level-file-format) |
| A playtest button stays disabled | Check that the gameplay scene is ready and review the validation message. **Playtest campaign** requires a valid draft across every stage. **Playtest wave** validates only the selection. |
| A task-linked event never spawns | Confirm that the referenced task has completed, check the delay relative to that task, and verify the wave is still running. A removed task link must be changed before playtesting. [Event triggers](level-editor.md#schedule-events) |
| A boss switch stays closed | Check the active mini-task, pending train passes, and opening delay. After a hit, leave the switch's contact area before trying to hit it again. [Boss authoring](level-editor.md#build-a-boss-encounter) |
| The game pauses unexpectedly | Check document visibility and focus. A window blur or background transition pauses the active round by design. |
| The shield or progress appears frozen | Verify the round is running. The simulation clock freezes during pause and is bounded during rendering stalls. |
| No sound | Check the stored mute setting and start, resume, or unmute through a direct user gesture so Web Audio can unlock. Inspect the device volume and browser sound policy. |
| Gamepad input is absent | Check that the browser reports the pad as connected with `standard` mapping. Press a controller button after focusing the page, then test the D-pad or left stick. |
| Vite reloads while syncing native projects | `cap sync` writes native copies of `index.html`. Finish syncing before browser QA, or test the already-built `dist/` with the production preview. |
| Windows headless Edge cannot start | Run the checkout launcher from the project root and check the active worktree session, browser installation, and sandbox permissions. The browser's runtime folder is excluded from Vite's watch list. |
| Android debug build cannot find the SDK or JDK | Confirm SDK 36 is installed, the project can find the SDK, and the Gradle wrapper uses an appropriate Java 21 toolchain. |
| A native install still has older gameplay | Run `npm run native:sync`, rebuild the platform project, and reinstall the binary. A Sites deployment updates the web release and leaves installed native binaries on their packaged assets. |
