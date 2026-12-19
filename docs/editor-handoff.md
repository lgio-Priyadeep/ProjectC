# Editor session handoff

[Roadmap](editor-roadmap.md) · [Editor guide](level-editor.md) · [Architecture](architecture.md) · [Testing](testing.md)

**Next task — Phase 01, typed inspector.** All 18 roadmap phases are pending. This handoff records planning and the existing editor baseline. The working game uses TypeScript, Phaser, HTML and CSS. Godot was a comparison tool. The implementation stays in this repository.

## Resume on Windows, macOS or Linux

1. Clone the full source with `git clone --branch main https://github.com/lgio-Priyadeep/ProjectC.git` and open `ProjectC`. The older `master` branch at `8c9c0dc` predates the editor. For an offline transfer, extract the complete source ZIP into a fresh directory. The ZIP omits Git history.
2. Open the folder containing `package.json`. Confirm `src/editor-scene.ts`, `src/game/scene-document.ts`, `examples/patrol-crossing.json`, `tests/reusable-gameplay.test.ts`, `docs/editor-roadmap.md` and `docs/editor-handoff.md` exist. Use a local Node.js installation satisfying `>=22.18.0` with npm. Install from the lockfile on the destination machine. Native dependencies in an existing `node_modules` directory may be platform-specific.
3. Run each command from the project root. The last command starts the local server. Open the URL Vite prints.

```sh
node --version
npm --version
npm ci
npm test
npm run build
npm run dev
```

The web editor needs a modern browser. For production and offline checks, stop the dev server and run `npm run preview` after building. Browser automation is optional. Use the project instructions on the destination host or the manual steps below. Native builds have separate tool requirements, including macOS with Xcode for iOS. See [development and release](development-and-release.md).

**Personal levels travel separately.** Browser storage belongs to the origin, port and profile. On the source machine use **Export levels** or **Copy level JSON** and save the JSON as UTF-8. On the destination use **Import levels** and verify the selection, scripts and templates. The source archive includes the examples. Browser drafts, undo history, scores and logs live outside it. Use a fresh browser profile for destructive test drafts.

## Baseline and quick checks

The Windows baseline used Node.js 26.13.1 and npm 10.4.0. All 102 Node tests passed, including the [Patrol Crossing route](../tests/reusable-gameplay.test.ts). Repeat the route in a browser and [edit one linked guard](level-editor.md#edit-one-linked-guard) on the destination machine. Earlier desktop browser checks verified wall placement, undo/redo, tile paint/erase, pattern capture and remapping, nested overrides, single-tick stepping, and draft persistence across browser restart. The browser automation canceled file download and denied clipboard readback. Verify a real file round trip on the destination. The two sample files provide a repeatable baseline.

| Fixture | Reproduction | Expected result |
|---|---|---|
| [Loading Bay](../examples/loading-bay.json) | Import, select Fresh start, playtest the wave, walk right into the cyan zone and stay within it. | Hold for 3 seconds, trigger a shield and clear at 6 seconds if successful. Missing the 8-second deadline restarts the attempt. The earlier successful run ended on tick 360. |
| [Patrol Crossing](../examples/patrol-crossing.json) | Import, expand Scene tree and Linked templates, select the north Market guard. Inspect its reference path and selected member override. | Path is `["north","hardware","guard"]`. The override starts at 80 and the template speed is 95. Change only that override to 105, undo and confirm 80. Pause the wave and advance one tick. The earlier run verified launch and stepping, with full campaign completion still open. |

## Phase 01 implementation brief

**First working slice:** select a linked guard, change its maximum speed through a number field, apply, undo, redo, reset to inherited speed, then export and re-import. Finish the remaining supported overrides and typed bindings before marking phase 01 done.

1. Trace selection and existing JSON apply handlers in [editor-scene.ts](../src/editor-scene.ts). Follow `effectiveOverride`, `expandScene`, `captureTemplate` and `checkScene` in [scene-document.ts](../src/game/scene-document.ts). Check input kinds and reference shapes in [gameplay-program.ts](../src/game/gameplay-program.ts). Distinguish template defaults, nested overrides and the selected placement.
2. Reuse the supported field types, ranges and validation. Show inherited and effective values. Apply a sparse change to the selected path only. Reset removes that field, preserving sibling overrides, other instances and attachment bindings. Resolve inheritance with the selected override removed. Treat zero and false as intentional values.
3. Add contextual pickers for object, zone, task, numeric and boolean inputs. Show valid choices in scope, keep missing IDs visible for repair, and preserve nested paths, owner-relative references and self bindings. Keep the JSON fallback synchronized. Reuse the current v4 format.
4. Wire controls through [index.html](../index.html), [editor.css](../src/editor.css) and the existing edit callback in [editor.ts](../src/editor.ts). Reuse the change transaction, validation, undo and autosave. A rejected edit should leave the last valid draft and tree selection recoverable. Keep playtests on the compiled snapshot.
5. Exercise nested precedence, field reset, invalid input, missing targets, undo and round-trip behavior. Relevant tests include [reusable gameplay](../tests/reusable-gameplay.test.ts), [level files](../tests/level-files.test.ts) and [map editing](../tests/map-editing.test.ts). Run the focused command below, then the full suite and build. Repeat both browser checks, including a narrow viewport.

```sh
node --test tests/reusable-gameplay.test.ts tests/level-files.test.ts tests/map-editing.test.ts
```

**Migration trap for later phases.** In [level-file.ts](../src/game/level-file.ts) unpacking currently depends on equality with the current version. Older versions also discard templates and scripts. A simple version constant increment would send existing v4 files down the legacy path. Add a v4 fixture and pin version-specific decoding before introducing a new format. In [editor.ts](../src/editor.ts), preserve the v4 local storage key and legacy fallbacks until migration succeeds.

## Starting prompt for the next session

> Read docs/editor-handoff.md and docs/editor-roadmap.md. Check the working tree and preserve local edits. Verify the baseline, then implement Phase 01 only, starting with the north guard speed field. Complete typed bindings, inherited values and reset. Use the existing v4 model, run focused and full tests, build, and test both examples in the browser. Record actual results and next steps here.

## End-of-session record

Update this section and the next task above after each phase. Record the phase and completed features, source revision or archive identifier, changed files, schema and migration decisions, commands with pass/fail counts, browser and device checks, open issues with reproduction steps, and the next smallest implementation task. Use repository-relative paths so the record travels with the checkout.
