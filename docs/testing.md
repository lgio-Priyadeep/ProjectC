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
| Bundled campaign | A scripted route clears all three stages. A defeat counts only cleared stages, and a new run starts fresh. |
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
| Import compatibility | Versions 1–3 and bare campaign arrays normalize to version 4. Unfinished encounters stay editable. Malformed files and libraries, unsupported versions, and invalid setups are rejected. |
| Edit history | Undo and redo preserve selection context. No-op edits leave history intact, and a new edit after undo clears redo. |
| Encounter patterns | Placement copies events, remaps task triggers, and retains repeat timing. Missing or stale mappings and out-of-range shifts preserve the original events. |

[Level-file and history fixtures](../tests/level-files.test.ts)

| Suite | Regression covered |
| --- | --- |
| [Contact geometry](../tests/reachability.test.ts) | Detects a buried player start, blocked targets, and overlapping walls that cover a zone. Checks exposed contact areas, target tangency, and the starting player's size near arena edges. |
| [Zone encounters](../tests/zones.test.ts) | Runs the Loading Bay sample, checks first entry and rearming, verifies that leaving resets hold progress and completion wins on the deadline tick, and covers a zone-triggered train interrupting the boss switch. Tests zone-file structure and independent task and zone remaps. |
| [Map editing](../tests/map-editing.test.ts) | Grid and bounds, linked moves, wall sizes, ellipse geometry, tile strokes and file compatibility. |
| [Reusable gameplay](../tests/reusable-gameplay.test.ts) | Nested bindings, owner references, instance isolation, execution limits, timed objectives, door ordering and script faults. Patrol Crossing uses 18 ticks up, 32 down and 420 neutral. Expect both plates, two gate openings, guard damage and a clear. |
| [Playtest inspector](../tests/playtest-inspector.test.ts) | Door requests, paging, scheduled cues, retry state, rollback and the final inspection snapshot. |
| [Input](../tests/input.test.ts) | Standard gamepad mapping, input ownership and recovery after denied access. |
| [Offline worker](../tests/offline-worker.test.ts) | Simulated active and waiting workers serving versioned assets. Repeat upgrade checks in a real production preview. |

Run just the relevant suite while iterating, then run `npm test` and `npm run build` before release.

```sh
node --test tests/campaign.test.ts tests/level-files.test.ts tests/reachability.test.ts tests/zones.test.ts
```

### Writing a model regression test

Create `new Round(WIDE_FIELD, random)` when the outcome depends on randomness. Step it in `1 / 60` second increments with explicit input. Place a fixture token at the player's position with `age` above the collection threshold and zero velocity to exercise the pickup branches. Give fresh fruit a `sizeLevel` and give trains distinct IDs because a contact is tracked once per train pass. For time-based scenarios, use a predictable random function or put the player away from train lanes and unintended food trajectories.

Assert both the emitted event and resulting state. A shield regression should check lives, shield time, and displacement. For rotten fruit, assert progress and lives with partial progress and zero progress as separate starting states. Give tick deadlines and floating-point velocities appropriate tolerances.

For campaign scenarios, construct a stage with `newStage()`, set its waves and spawns, and create `new Round(CUSTOM_WIDTH, random, [stage])`. Assert trigger time, active objective, task progress, and resulting actors or completion events. Use ticks around a threshold to check both sides of the boundary. Model tests exercise simulation and validation. Browser checks cover the editor forms, placement, timeline slider, draft storage, and scene integration.

For linked scenes, pass the JSON text to `decodeLevelFile`, then call `compileCampaign(file.campaign, file)`. Assert that `result.issue` is empty before passing `result.campaign` to Round. This expands templates and resolves bindings. For a quick check while editing the inspector, run

```sh
node --test tests/reusable-gameplay.test.ts tests/level-files.test.ts tests/map-editing.test.ts
```

## Browser testing

Use the dev server for iteration and `npm run preview` for the packaged web build. The following are manual checks unless a separate browser harness performs them.

| Area | Check |
| --- | --- |
| Startup | The title loads, the playfield mounts, both play buttons enable, fonts and icons appear, and the console has no application errors. Start a run and confirm `0.00` score, three lives, Level 1, zero progress, and `Sweep 0`. |
| Core gameplay | Collect fresh food, let a train warning turn into an impact, use a shield, and reach results through loss of all lives. Replay resets the run. |
| Level and scoring | Watch the level number fill from the bottom and drain on a rotten pickup. At level-up, check the full old number, the new outline, then the surplus fill. Confirm the accessible progress reports the current value and reduced motion updates the visible level immediately. |
| Sweep and flavor streak | Collect three fresh picks of one flavor and check that the sprite and `1.2×` appear beside Sweep. Switch flavor or hit a hazard and check that the multiplier hides. After a hazard, the last fruit remains visible and Sweep resets. |
| Favorite fruit | End a run after collecting all three flavors. Confirm Game Over ranks up to two by count with the correct sprites, including tie order. After retrying, check that the last-fruit display is empty. End a run with zero fresh pickups to check that Favorite fruit stays hidden. |
| Rotten and deadly fruit | Distinguish the bitten minus-marked fruit from fresh fruit and the skull while they move. Drain partial progress to zero, then lose a life on another rotten pickup. Verify deadly fruit deducts a life through a shield. |
| Timer and pause | Verify the shield badge starts at `4s` and the ring starts full. Both count down, freeze during pause, and vanish at expiry or after a damaging train hit. |
| Keyboard and focus | Exercise WASD, arrows, Enter, Escape, `M`, and `F`. Tab through title, pause, and results controls. Check focus moves to the expected action. |
| Touch and orientation | Drag within the arena, then release or cancel the contact. Rotate between portrait and landscape and check the playfield, level number, active shield badge, and safe-area layout. |
| Standard gamepad | Use the left stick or D-pad to choose each title mode and the primary button to start it. In play, test movement and Start to pause. Verify the expected movement priority if keyboard or touch is active. |
| App lifecycle | Change tabs or background the app. Keep the round paused after returning and resume explicitly. |
| Sound and persistence | Check mute and unmute after user interaction. Reload to confirm the high score and mute preference persist on the current origin. |
| Reduced motion | Start a new page with reduced motion enabled. Verify warning lanes and movement remain legible while shake and decorative effects are suppressed. |

### Bundled campaign

1. Choose **Play campaign**. Collect the three snacks at Market Gate and confirm the objective and stage number change at Rail Crossing while score carries over.
2. Stay on the horizontal track to lose all three lives. Check **Game over** and **1 of 3 stages cleared**, then choose **Retry campaign** and check the fresh starting state at Market Gate.
3. At the crossing, move diagonally up and left off both warning lanes. At Signal House, reach the beacon and wait by the switch for the trains to clear. Hit the switch, step off it, and touch it again during the next open window. Check **Campaign cleared** and **3 of 3 stages cleared**.
4. Retry from the clear screen and return to the title from pause. Check **Return to title** on the results screen and verify that the arcade record and editor draft are preserved through campaign runs.

### Level editor and campaign playtests

| Area | Check |
| --- | --- |
| Placement and navigation | Open **Level editor** from the toolbar. Place and move a start, wall, pickup, and train with the map and inspector. Verify keyboard placement with arrow keys and Enter, exact X and Y edits, and lane orientation after changing the train direction. |
| Stages and waves | Add and reorder stages and waves. Duplicate a wave with linked tasks and verify the copied wave retains its links. Change one copy and confirm the other keeps its original settings. |
| Timeline | Drag an event and check its numeric delay. Set a repeat count and interval, edit the warning and train speed, and link an event to a task. In play, verify the first and repeated spawns relative to the trigger. |
| Encounter patterns | Save a mix of wave-start, task-linked, and zone-linked events, including a repeat. Place the pattern in a wave with different task and zone IDs. Use duplicate display names to check that the intended IDs appear in the export. Check missing mappings, an out-of-range shift, and the displayed fractional delay. Focus a timeline checkbox and undo and redo the shift from the keyboard. Playtest the timing, then reload offline and check that the library and placed events persist. |
| Validation | Try a boss wave without a switch, a reach task without a beacon, a removed task still referenced by an event, and a collect task with too few snacks. Check the status message and whether the appropriate playtest button is disabled. |
| Static contact space | Place a beacon fully inside a wall and check that the editor names its task and blocks playtesting. Move it just far enough for the activation circle to extend past the wall clearance, then play the wave. Test a buried start, a buried boss switch, overlapping walls that cover a zone, and a large starting setup that puts a zone beyond the arena’s playable edge. |
| Map gestures | Zoom and pan, drag a marker, box-select several objects, and move the group with snap on. Undo before repeating with touch. Verify that canceling a gesture keeps the old positions and that a copied zone-linked event targets the copied zone. |
| Map visuals and v4 files | Resize a wall and switch a zone between circle, rectangle, and ellipse. Paint and erase on two decorative layers, reorder them, and play a two-stage campaign. Verify layer order, visibility, and reset on the second stage and the title. Export and re-import the draft, then import the v2 Loading Bay example. |
| Zone encounters | Import [Loading Bay](../examples/loading-bay.json). Check that trains wait for first entry, the hold resets on exit, and re-entry keeps one schedule per attempt. Verify deadline restart, zone deletion validation, pattern remapping to another zone, and export/import with version 4. |
| Scene, rules, and scripts | Import [Patrol Crossing](../examples/patrol-crossing.json). Check nested tree selection and instance overrides, press both plates, and clear the scripted goal. Retry to confirm clean state. Edit a script with invalid JSON and check the error while the last applied script stays available. |
| Boss sequence | Set a reach task followed by a dodge task. Place a beacon that triggers a repeated train event. Check task order, opening delay, switch window, hit count, attack rest, and the difference between repeating tasks and completing them once. Miss a task deadline and check the restart. |
| Power-ups | Give a pickup a custom name, color, spawn trigger, and field lifetime. Verify its appearance and test the four effects, timed expiry, and the life cap. Check that the shield can absorb a train hit and preserves knockback. |
| Playtest scope and records | Play just the selected wave, then the full campaign. Verify the results heading, the starting position, stage transitions, and **Back to editor**. Confirm that arcade records stay independent of playtest scores. |
| Keyboard single-step | Focus **Advance one tick**, press Enter, and hold it. Check that the simulation advances once. Repeat on the final tick of a wave. Keep Enter held as focus moves to **Play again**, then release it and press again to retry. |
| Playtest log following | Use a wave with enough events to overflow the log. With the log at the latest event, pause, enter fullscreen, and resize to a short landscape viewport. Resume and verify the wave-clear event appears. Scroll back, resize again, and verify the same event window stays visible until you choose **Latest**. |
| Playtest setups | Create a named setup with distinct values. Choose **Fresh start**, undo to restore the named setup, redo and reload to check persistence. Launch with the named setup. Pause and restart, then check the starting values again. |
| Linked members | Follow [Edit one linked guard](level-editor.md#edit-one-linked-guard). Check that the south guard stays independent. Try malformed override JSON, repair it and verify undo and export/import. |
| Live inspector | Pause Patrol Crossing, step once and page through objects, timers and cues. Compare queued and completed door events. Inspect the final state before returning. The editor summary omits detailed requests, so counts can differ. |
| Playtest log | Return from a wave or full campaign and expand its latest log. Match stage, wave, setup, timestamps, and entity IDs to the run. Check distinct entries for zone entry, a task timeout, an interrupted switch, and an expired switch window. Retry and confirm the log reports only the new run. |
| History and level files | Undo and redo a map edit, a timing edit, and a setup change. Export the level file, change the draft, then import the file and undo the replacement. Import malformed JSON and verify the previous draft stays available. Reload and check that the current draft and setup return. |
| Drafts and responsive layout | Reload on the same origin to check autosave and load a draft saved before optional task fields existed. At phone width, check horizontal overflow, touch placement, timeline and inspector access, and round-trip navigation after a playtest. |

For a quick end-to-end check, import the guide's one-snack level on a fresh preview origin. With **Fresh start** selected, choose **Playtest wave** and stand still. Expect **Wave cleared**, score `1.00`, and log entries for wave start, bao spawn, collection, and wave clear. Return to the editor, choose **Playtest campaign**, and expect **Campaign cleared** for the same encounter. [Sample level file](level-editor.md#level-file-format)

### Windows browser automation

On a Windows host with the external `agent-browser` launcher installed, use it from the active checkout. It selects a dedicated worktree session and headless Edge profile. Start Vite in another terminal and substitute the URL it prints. Use `npm run preview` for the production build and offline checks.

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
3. Establish an arcade high score and save a small editor draft. Enable offline mode and reload. Confirm the title, controls, arena, and saved score load. Start the bundled campaign and an arcade run, then open the editor on the same origin and playtest the saved wave while still offline.
4. Return online. When verifying an upgrade, build a changed version, visit online, and confirm that the page can load the new version. Close old controlled tabs if a worker is waiting, then recheck offline reload after the new worker activates.
5. With a controlled page and an installed cache, return HTTP 503 for the app navigation on a disposable preview origin. Reload and check that the game still starts from cache and the saved draft is available.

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

Use the platform build steps with the source revision you intend to test. After installation, cold-launch the app and check the splash transition, touch and safe areas in each supported orientation, and gamepads where relevant. During an active run, briefly switch to Home and immediately return. Repeat after staying in the background for a few seconds. In both cases, check that the game stays paused until you choose Resume. Check sound after an interruption and confirm the arcade high score, mute setting, and editor draft survive an application restart. Cold-launch in airplane mode and start arcade, the bundled campaign, and a saved editor wave to verify the packaged assets. Compare the installed gameplay with the production preview for the same revision. [Native build steps](development-and-release.md#native-synchronization)

On Android, cancel **Export levels** in the system picker, then repeat and save. Import the saved file and check the guard override and setup. On iOS, check download handling in the WebView and try **Copy level JSON**. If clipboard access fails, copy the selected text manually. Verify that the exported JSON opens in a fresh browser profile.

## Troubleshooting

| Symptom | What to inspect |
| --- | --- |
| Play buttons remain disabled | Wait for the Phaser scene to load. Inspect the console, the scene bundle request, and the `#load-error` alert. Confirm that all JavaScript files are served at the built relative paths. |
| The page shows plain HTML or modules fail to load | Compare `index.html` asset names with the actual `dist/assets` directory. Check response status and content type. A fallback page returned for a missing JavaScript or CSS asset can look like a successful HTTP request. Deploy the whole build together. |
| Offline reload fails | Use a production preview or HTTPS host, wait for cache installation and controller activation, and test the same origin and scope. Check whether a required asset failed to precache. |
| Offline play shows the previous version | Go online and let the browser discover the current worker. Check for an installed worker waiting on older tabs. Close those tabs and open the game online before checking offline again. |
| The browser reports a different high score | Check the origin, port, profile, and scoring version. Native WebViews have separate storage, and the current scoring rules use their own record key. Compare the final score with the peak record when rotten fruit was collected. [Storage details](architecture.md#local-persistence) |
| An editor draft appears missing | Open the same URL, port, and browser profile in which it was created. The hosted Site and each native app have separate storage. Check the editor for a save failure message. [Draft storage](level-editor.md#undo-edits-and-move-levels-between-browsers) |
| A level file fails to import | Read the import status under the toolbar. Check the version, normalized points, setup IDs, and task and zone descriptors in the pattern library. Try importing the one-snack sample if you need a minimal reference. A failed import preserves the current draft. [Level file format](level-editor.md#level-file-format) |
| A playtest button stays disabled | Check that the gameplay scene is ready and review the validation message. **Playtest campaign** requires a valid draft across every stage. **Playtest wave** validates only the selection. |
| A task-linked event never spawns | Confirm that the referenced task has completed, check the delay relative to that task, and verify the wave is still running. A removed task link must be changed before playtesting. [Event triggers](level-editor.md#schedule-events) |
| A zone-linked event never spawns | Verify that the player center enters the correct zone during the active attempt. Check for the zone entry in the log, the event delay, and whether the wave clears or restarts before the spawn is due. [Zone authoring](level-editor.md#build-a-zone-encounter) |
| A pattern fails to place | Choose a destination for every task and zone trigger. Check that the offset leaves every first-spawn delay in `0–300 s`. [Pattern placement](level-editor.md#reuse-encounter-patterns) |
| A boss switch stays closed | Check the active task, pending train passes, and opening delay. A newly triggered zone attack can reset that delay. After a hit, leave the switch's contact area during the next active attack before trying to hit it again. [Boss authoring](level-editor.md#build-a-boss-encounter) |
| The game pauses unexpectedly | Check document visibility and focus. A window blur or background transition pauses the active round by design. |
| The shield or progress appears frozen | Verify the round is running. The simulation clock freezes during pause and is bounded during rendering stalls. |
| No sound | Check the stored mute setting and start, resume, or unmute through a direct user gesture so Web Audio can unlock. Inspect the device volume and browser sound policy. |
| Gamepad input is absent | Check that the browser reports the pad as connected with `standard` mapping. Press a controller button after focusing the page, then test the D-pad or left stick. |
| Vite reloads while syncing native projects | `cap sync` writes native copies of `index.html`. Finish syncing before browser QA, or test the already-built `dist/` with the production preview. |
| Windows headless Edge cannot start | Run the checkout launcher from the project root and check the active worktree session, browser installation, and sandbox permissions. The browser's runtime folder is excluded from Vite's watch list. |
| Android debug build cannot find the SDK or JDK | Confirm SDK 36 is installed, the project can find the SDK, and the Gradle wrapper uses an appropriate Java 21 toolchain. |
| A native install still has older gameplay | Run `npm run native:sync`, rebuild the platform project, and reinstall the binary. A Sites deployment updates the web release and leaves installed native binaries on their packaged assets. |
