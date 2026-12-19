# Level editor guide

[Developer documentation](../README.md#developer-documentation) · [Gameplay reference](gameplay.md#authored-campaigns) · [Architecture](architecture.md#campaign-authoring-and-runtime)

Open the repository build and choose **Level editor** in the top bar. A campaign is an ordered list of stages. Each stage has a player start, walls, and an ordered list of waves. A wave owns its goal, spawn events, zones, mini-tasks, and boss settings. A new draft starts with one stage, a centered player start, and a 10-second survival wave. Choose **Playtest wave** to run it as soon as the game finishes loading. For an encounter with trains, tasks, and a zone trigger, start with the Loading Bay walkthrough. [Zone walkthrough](#build-a-zone-encounter)

## Lay out a stage

1. Name the current stage or choose **Add stage**, then select **Player start** or **Wall**. Click the arena to place the object. The start and walls apply to every wave in the stage. Select a wall to edit its width and height. New walls start at 54 × 54 arena units, and each side can range from 24 to 240 units if the whole wall fits within the arena border.
2. Edit the existing wave or choose **Add wave** and set a goal. **Survive** clears after the required time. **Collect fresh snacks** clears after enough bao, berries, or citrus have been picked up during the wave. **Boss phase** clears after the required switch hits. **Scripted objective** uses a selected objective completed by rules or scripts. All four goals also require any mini-tasks you add.
3. Place pickups and train lanes in the selected wave. Use **Select** on the map or choose an entry in the **Object** dropdown under **Placed objects**. **Move on map** lets you click a new position. For precise placement, edit **Position X (%)** and **Position Y (%)** in the inspector. Percentages span the inset authoring area shown on the map.
4. Use **Earlier** and **Later** to reorder stages, waves, and tasks. **Duplicate wave** copies its objects, tasks, and trigger links so you can iterate on a pattern. **Duplicate event** copies one event and its settings.

For keyboard placement, choose a tool, focus the arena, use the arrow keys to position the cursor in 5% steps, and press Enter or Space. Press Escape or choose **Close** to exit the editor. On a phone, use the **Arena**, **Timeline**, **Mini-tasks**, and **Inspector** shortcuts to jump between sections. Map tools and the inspector also work with touch.

### Move and copy objects

Drag an object in **Select** to move it. Drag across empty space or choose **Box select** to select objects whose markers are inside the box. Shift-click a marker or press Shift+Space with the marker focused to toggle its selection. Drag any selected marker to move the group together, or choose **Move selection** and place the primary marker at a new position.

**Duplicate selection** makes an offset copy of selected walls, zones, and events. If you copy an event with its zone, the copied event listens to the new zone. Events that refer to an existing task or a zone outside the selection keep that link. Player start, boss switches, and task beacons can move with a group. Timeline checkboxes still control pattern placement and event retiming.

Use **+**, **−**, and **Fit** to change the view. Choose **Pan** and drag the arena or use the arrow keys with the arena focused. Ctrl+wheel or ⌘+wheel zooms under the pointer. **Snap** sets a 10-, 20-, or 40-unit grid for map placement and movement. Arrow keys follow the grid when snap is enabled, and the position inspector supports exact percentages.

### Paint decorative layers

Open **Decorative layers** and choose **Add layer**. Select a tile, choose **Paint**, and drag to paint a stroke. Choose **Erase** to clear cells. With the map focused, the arrow keys move by one tile and Enter or Space applies the brush. A stroke uses one undo step. Each stage can have up to four layers. **Move back**, **Move forward**, and **Visible** control the order and appearance in both the editor and playtests. Decoration has no collision.

### Check contact space

The editor flags a player start embedded in a wall. For beacons, boss switches, and zones used by hold tasks or event triggers, it checks the selected setup's starting player size, the arena edges, and nearby walls. A marker can overlap a wall and still pass if the player can touch an exposed part of its activation area.

The status names the affected stage and objective. Move the marker, adjust a wall, or enlarge a blocked zone to re-enable the affected playtest. These checks cover static contact space. Use a playtest to check routes around walls, pickup travel, and deadlines.

## Scene tree and linked templates

Open **Scene tree, templates, and scripts** under the arena. **Stage layout** contains the start and walls. **Selected wave** contains the wave's encounters and gameplay objects. Select objects on the map and choose **Group selection**. Selecting a linked member on the map groups its whole instance. Select a tree row and use **Parent group** and **Change parent** to nest it. Click a group row to select its visible members on the map. Drag a selected member to move the group. Reparenting preserves coordinates and event order.

Under **Linked templates**, use **Save selection as template**, then **Place linked instance**. Edit **Template source** to update every linked copy. Select an instance to edit its bindings or duplicate it. Select an expanded member to apply a property override. An empty member override restores the inherited value. Example override values include `{"speed":80}` on an actor and `{"active":false}` on a door. For nested instances, a placement override takes precedence over defaults in the source. A missing binding or removed member surfaces in playtest validation.

Capturing a nested instance keeps attachment overrides linked to captured members and turns references to objects outside the selection into template inputs. These override bindings use `"scope":"owner"` in JSON so they resolve where the override was authored. Other relative bindings still resolve inside the member’s template.

Removing a group moves its members to the parent group or the scene root. Their positions, order, and gameplay references stay the same.

## Gameplay rules and scripts

1. Place two **Pressure plates** and a **Door**. In **Two-plate gate**, choose the plates and the door. Select **Add gate rule**. Each plate latches when the player enters its area. The door opens on the simulation tick after both plates latch.
2. Select a rule row to edit **Rule JSON**. A rule with `on` listens for an event and can have a `when` condition. A rule with only `when` runs each time that condition changes from false to true. Use `and`, `or`, and `not` to combine conditions. Actions can open or close doors, enable or disable hazards and actors, and complete objectives. Closing waits for occupants to leave the doorway.
3. Open **Script library**, add a script or an example, and apply the JSON source. Select an object, choose **Attached script**, enter its bindings, and apply the attachment. **Reference ID** gives the target ID for a binding. A linked member can also be written as `{"path":["instance-id","member-id"]}`. Inside a template or script, `{"input":"alarm"}` reads its named input.
4. To clear on custom logic, add an **Objective**, choose **Scripted objective** as the wave goal, and select that objective under **Wave objective**. Its script can combine state, timed conditions, and contact events. The wave clears after its script marks the objective complete and any mini-tasks finish.

In a script's object reference or object binding, the string `"$self"` refers to the object that owns the script. Use `{"path":["$self"]}` to refer to a scene object whose ID is literally `$self`. Task and zone references use their own IDs.

If an attachment refers to a missing script, the selector shows the missing ID and keeps its bindings. Choose a replacement script to see its input types, or choose **None** and apply to detach it. Apply edits to a scene's JSON before switching to another stage or wave.

The script format provides private numeric and boolean variables, timers, typed inputs, and event handlers. A handler has an `on` event, optional `when`, and an `actions` array. Use `if` with `then` and optional `else`, `set` or `add` for state, `move` or `direction` for actors, and `timer` to start or reset a clock. Example event names include `start`, `tick`, `pressed`, `entered`, `task`, `contact`, and `timer`. An attachment receives `start` the first time its object is enabled in an attempt. Disabling pauses its timers, and re-enabling resumes its state. Timers and queued world commands run on active simulation ticks. [Script and rule types](../src/game/gameplay-program.ts)

Import **Patrol Crossing** to examine two nested checkpoints with different guard speed overrides, independent script inputs, and a shared timer objective. Walk up and down from the start to press both plates. Let a north guard make contact once and stay alive until the six-second timer expires. The log records the plate and door changes, guard damage, and completion. [Patrol Crossing example](../examples/patrol-crossing.json)

### Edit one linked guard

1. Open Patrol Crossing, expand **Scene tree, templates, and scripts** and **Linked templates**, then select the north **Market guard**. Confirm **Reference ID** reads `["north","hardware","guard"]`.
2. In **Selected member overrides**, change `{"speed":80}` to `{"speed":105}` and choose **Apply member overrides**. This sets a maximum speed. Script movement requests can still be slower.
3. Select the south guard and verify its override remains 56. Undo the edit and reselect the north guard to check 80. Applying `{}` to its member override clears that override and exposes the inherited speed of 95.
4. Use **Playtest wave** to check the result. A change to **Template source** affects all linked copies subject to their overrides. Apply pending field edits before changing selection.

## Schedule events

Select an event in the **Wave timeline** or **Placed objects**. Drag its timeline slider or type a delay in the inspector. Each row uses its own trigger as time zero. The scale selector controls the visible time range. Use a larger scale or the numeric field for an event beyond the current view. Dots mark repeat occurrences within that view.

| Control | Behavior |
| --- | --- |
| **Trigger** | Starts the clock at wave or attack start, when a chosen mini-task completes, or on first entry into a chosen zone during the attempt. |
| **Delay after trigger** | Time until the first spawn, from 0 to 300 seconds. The slider and numeric field step by 0.1 seconds. Imported or shifted delays can have finer precision. |
| **Spawn count** and **Time between spawns** | Spawn from 1 to 30 times at the same position or lane. The interval is 0.1 to 300 seconds. |
| **Time on map** | Set a lifetime from 0 to 300 seconds. A value of 0 keeps the pickup until collection or a transition or restart clears it. Allow more than 0.25 seconds so a timed pickup is still present on the first tick when it can be collected. |
| **Train travels**, **Warning**, and **Speed** | Choose the entry direction, a warning of 0 to 10 seconds, and a base speed of 50 to 900 logical units per second. Y sets a horizontal lane and X sets a vertical lane. |

Spawn timing and warnings use simulation time. Pausing freezes them. The current fruit level and a train-slow power-up can change how long a train takes to cross the arena. Leave room between attacks for the warning and travel time. [Authored campaign rules](gameplay.md#authored-campaigns)

## Reuse encounter patterns

1. Check the events you want from the **Wave timeline**. Expand **Encounter patterns**, enter a name, and choose **Save pattern**.
2. Open the destination wave and pick the saved pattern. For each source task or zone trigger, choose an existing task or zone in the destination wave. Add destination tasks or zones first if needed. The choices show their order and names. Task choices also include the objective. Events triggered by wave start retain that trigger.
3. Enter a **Placement offset** or leave it at zero, then choose **Place in this wave**. The editor checks the new copies so you can adjust them together. To shift any checked group, enter a signed offset and choose **Shift checked events**.

An offset adds the same number of seconds to each event’s delay from its own trigger. Every resulting first-spawn delay must stay between 0 and 300 seconds for placement or shift to succeed. Repeat intervals, positions, lifetimes, and event settings carry over to the copies. The pattern includes trigger names and IDs for mapping. Place the destination zones, task beacons, walls, and switches on the map as part of authoring the destination wave. Use the playtest validation to check the destination schedule after placing or shifting.

Saving, placing, shifting, and removing each take one undo step. Editing a wave or removing a saved pattern leaves other copies available. The pattern library travels with the exported level file.

## Chain mini-tasks

Choose **Add task**, name the task, and set its objective. Tasks activate in order. A pickup or completed train pass counts toward the task that is active when it occurs. Pickups also count independently toward the wave's overall collection goal.

| Objective | Completion |
| --- | --- |
| **Reach a beacon** | Use **Task beacon** to place the selected task's marker. Touch the marked area while that task is active. |
| **Collect snacks** | Pick up the specified number of fresh snacks during the task. |
| **Survive** | Stay alive for the specified time after the task starts. |
| **Dodge trains** | Let the specified number of trains leave the arena without contacting you. A shielded train contact still counts as contact. |
| **Hold a zone** | Keep the player's center inside the assigned zone for the required number of consecutive seconds while the task is active. Leaving resets hold progress. |

Each task can have a deadline measured from task start. Set it to **0** for an unlimited task. On timeout the wave's tasks and event schedule restart, existing trains and pickups clear, and the run keeps its current player position, score, and lives. The editor flags missing beacons, switches, broken task links, and too few eligible events to meet the required snack or train counts. Playtest paths and deadlines to check that the player can actually reach the objectives in time.

For a timing error, check the task named in the editor status. The editor checks whether enough scheduled pickups can be collectible, or enough train warnings can finish, during the relevant task. It includes repeat timing, pickup expiry, and the order of task-based triggers. For example, a two-second collection task cannot use a pickup scheduled five seconds after that task begins. Retiming the event or extending the deadline re-enables the playtest when the draft passes validation. Use a run to check player travel, train crossing times, and overlapping hazards.

## Build a zone encounter

1. Select **Zone** in the map tools and place its center. Select its marker to name it and choose a circle, rectangle, or ellipse. Circle radii range from 24 to 120 arena units. Rectangular and elliptical zone dimensions range from 48 to 240 units.
2. Choose **Enter zone** in an event's **Trigger** list. Putting the player's center inside the zone starts that event's delay and repeat schedule. The edge counts as inside. Starting inside counts on activation. The zone fires once per wave or attack attempt and rearms when the attempt restarts.
3. Add a **Hold a zone** mini-task, choose the zone, and set the hold duration and optional deadline. The deadline runs from task activation even while the player is outside. Leaving resets the hold countdown. Removing a linked zone flags the wave for repair before playtesting.

Save the Loading Bay example as a local `.json` file and open it with **Import levels**. Select **Fresh start** and choose **Playtest wave**. As soon as the run starts, walk right into the cyan circle and stop near its center. Entry sends trains along the lower and right-hand tracks. Staying in the circle for three consecutive seconds schedules a shield. Entering early gives it time to spawn before the wave clears. The wave clears when the hold is complete and six seconds have elapsed since the attempt started. If the eight-second task deadline expires, the attempt restarts and re-entry can trigger the trains again. After returning to the editor, expand the log to see the entry, train warnings, task completion, and shield spawn. [Loading Bay example](../examples/loading-bay.json)

## Build a boss encounter

Choose **Boss phase** and place the **Boss switch**. After all mini-tasks and all scheduled train passes finish, the **Delay before switch opens** begins. A zone that has yet to trigger can still schedule trains and interrupt the delay or open window. Touch the switch during its 1- to 60-second open window to deal one hit. For another hit, step off after the next attack begins and its mini-tasks are complete, then touch it during the next open window. The **Rest between attacks** applies after a hit that leaves the phase active, an expired switch window, or a mini-task timeout. Add another boss wave for a new target, event layout, or task sequence. [Boss runtime rules](gameplay.md#wave-goals-tasks-and-bosses)

Choose **Repeat each attack** to replay the mini-tasks on each attack or **Complete once** to keep that phase's completed tasks. With **Complete once**, their linked events replay relative to the start of subsequent attacks. Boss hit counts are tracked separately for each phase.

For a short encounter, place a beacon away from the start and make it the first task. Set a train event to trigger after that beacon, give it a spawn count of **3** and an interval of **0.8 seconds**, then add **Dodge trains** as the second task with a target of **3**. Put the switch in a reachable spot and give the player **2 seconds** to touch it once the last train exits.

## Design a power-up

Place a **Power-up** and use the inspector for its name, color, effect, timeline trigger, and field lifetime. The field lifetime starts at spawn. An effect's duration starts at pickup.

| Effect | Settings and behavior |
| --- | --- |
| **Speed boost** | Choose duration and a 10% to 90% increase in player movement speed. |
| **Slow trains** | Choose duration and a 10% to 90% reduction in train travel speed. Warning times and spawn spacing stay on schedule. |
| **Train shield** | Choose a minimum protection duration. Picking it up preserves any longer remaining shield time. It absorbs one train hit that would otherwise cost a life. |
| **Extra life** | Restores one life, up to the starting cap of three. It applies on pickup. |

Timed power-ups accept 0.5 to 120 seconds. Picking up another speed boost or train-slow power-up replaces the settings and refreshes the timer for that same effect. Both effects can run together.

## Playtest and save

Choose **Playtest wave** to start the selected wave at its stage's player start. Choose **Playtest campaign** to start at the first stage and carry progress through the ordered waves. Wave playtests validate just the selection. Campaign playtests validate every wave. Use **Back to editor** from pause or results to return to the same selection. Trial scores stay out of the arcade high score.

**Fresh start** begins at level 1 with three lives, zero score and fruit progress, and zero snack slowdown. To reproduce a late-game encounter, choose **Add setup**, then name it and adjust the copied values. Each run starts at its authored position with fresh task, power-up, and streak state. **Play again** reuses the same campaign snapshot and setup. Identical inputs on the same simulation ticks reproduce the authored run.

| Setup field | Accepted values |
| --- | --- |
| Starting level | 1 to 30 in whole levels |
| Fruit progress | 0 to 14.99 fruit points toward the next level |
| Starting lives | 1 to 3 |
| Starting score | 0 to 1,000,000.00 in hundredths |
| Snack slowdown | 0 to 37.95 logical units per second in hundredths, applied before the level speed multiplier |

During a playtest, open **Inspector** to see the active attempt, event log, objects and script timers, zones, and queued or waiting cues. Door entries show when a request was queued and when the door actually changed. Use **Collision bounds** and **Paths** to see the current contact geometry and authored train lanes.

Choose **Pause playtest** and then **Advance one tick** to advance the simulation by 1/60 second with neutral input. Existing momentum can still move the player. **Restart playtest** starts over from the launched level and setup. The inspector remains available at results.

Use **Show** to switch between the event log, gameplay objects and timers, trigger zones, scheduled cues, cues waiting for a task or zone, and player, pickup and train state. **Previous** and **Next** page through the selection. **Latest** returns to the newest log entries. The live log includes detailed door requests and attempt transitions. The summary after returning has its own event count. Inspect the live view before leaving if you need to distinguish a queued door change from a completed one.

Expand **Last wave playtest log** or **Last campaign playtest log** after returning. Entries show simulation time since run start, stage, wave, and what happened. Use the numbered pickups and trains to follow their spawns, collections, expiry, warnings, contacts, and exits. The log also shows zone entries, task starts, completions, timeouts, attack restarts, and boss switch openings, interruptions, hits, and missed windows. The summary shows the total event count, and the list retains the latest 500 entries. Starting or retrying a playtest replaces the log, and reloading clears it.

## Undo edits and move levels between browsers

- Use **Undo** and **Redo** to review the last 100 edits in the current page. Use Ctrl+Z to undo, and Ctrl+Shift+Z or Ctrl+Y to redo on Windows. On macOS use Command+Z or Command+Shift+Z. Text and number inputs keep their native undo behavior. A new edit after undo clears redo. Changing the starting setup selection is undoable and saves with the draft. Reloading keeps the current draft and starts a new edit history.
- Use **Export levels** to save a versioned JSON file containing all stages, waves, decorative layers, templates, scripts, encounter patterns and playtest setups, including the selected setup. On Android, choose the file name and location in the system Save As picker. If file export is unavailable, use **Copy level JSON** and save the text in a UTF-8 `.json` file. If automatic copying fails, copy the selected text manually. **Import levels** opens that file as the current draft. Undo restores the previous draft after a replacement. Unfinished encounters can be imported and edited. Use the normal playtest validation to identify anything that must be fixed before running them.
- The editor autosaves one level file in the current browser profile and origin. Older campaign-only drafts and files open with **Fresh start** selected. Ports, browser profiles, and native installs each have their own storage. If storage is unavailable, export the file to keep your work. [Storage keys](architecture.md#local-persistence)

## Level file format

Export writes `pantry-panic-levels.json` with format `pantry-panic-levels` and version `4`. Coordinates use the normalized `0–1` inset in the `760 × 600` arena. Wall and zone dimensions use arena units, speeds use arena units per second, and times use seconds. Saving an import writes the current version. [File decoder](../src/game/level-file.ts) · [Scene document](../src/game/scene-document.ts) · [Setup types](../src/game/playtest.ts)

| Field | Contract |
| --- | --- |
| `campaign[]` | Ordered stages with a `layout.nodes` list and at least one wave. |
| `layout.nodes[]` | The player start, walls, groups, and linked wall instances. A wall point can include `size: { width, height }`. The default is 54 × 54. |
| `stage.decor[]` | Optional back-to-front layers with `name`, `visible`, and 30 `rows` of 38 characters each. `.` is empty. `1`, `2`, and `3` identify the built-in tiles. |
| `wave.encounter.nodes[]` | Ordered records with an `id`, `kind`, `name`, optional `parent` folder ID, and a payload for the object. The node order establishes spawn order for events with matching start times. |
| Spawn and task links | Spawn nodes carry a `spawn` with `kind`, `at`, `point`, and optional repeat fields `count` and `every`. A trigger can reference `afterTask` or `onZone`. Ordered `wave.tasks` records refer to beacon and zone nodes. |
| `templates[]` and `scripts[]` | Named reusable scene definitions and gameplay scripts. Instances reference a template and can store relative member overrides and input bindings. |
| `setups[]` and `selectedSetup` | Each setup has `id`, `name`, and `start`. In `start`, `progress` and `score` use integer hundredths and `slowdown` uses arena units per second. `selectedSetup` is a setup ID or `null` for **Fresh start**. |
| `patterns[]` | Each pattern has `id`, `name`, `events`, and `triggers`. A task trigger descriptor uses `id`, `name`, and `kind`. An optional `zoneTriggers` list uses `id` and `name`. Every descriptor corresponds to an event reference. Omitted `patterns` opens an empty library. |

This complete file makes a one-snack wave you can import. Stay at the player start until the bao becomes collectible.

```json
{
  "format": "pantry-panic-levels",
  "version": 4,
  "campaign": [
    {
      "name": "Snack stand",
      "layout": { "nodes": [{ "id": "start", "kind": "start", "name": "Player start", "point": { "x": 0.5, "y": 0.5 } }] },
      "waves": [
        {
          "name": "First pickup",
          "goal": "collect",
          "amount": 1,
          "window": 5,
          "encounter": { "nodes": [{ "id": "spawn-1", "kind": "spawn", "name": "bao", "spawn": { "kind": "bao", "at": 0, "point": { "x": 0.5, "y": 0.5 } } }] }
        }
      ]
    }
  ],
  "setups": [],
  "selectedSetup": null,
  "patterns": []
}
```

Import accepts versions 1–4 and older bare campaign arrays. Invalid data and unsupported versions leave the current draft in place. Valid imports replace the draft, select its first stage and wave, and can be undone. Import checks field types and ranges. The playtest buttons also require valid objectives, markers, bindings, and event triggers.

Use a v4-capable editor for the saved file, even if the starting example used an older format. Verify a transfer by reopening the file in a separate browser profile and checking the selected setup, template bindings and playtest. The file carries authored content. The arcade record, mute setting, undo stack and run logs stay with the original browser or session.
