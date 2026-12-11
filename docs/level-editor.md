# Level editor guide

[Developer documentation](../README.md#developer-documentation) · [Gameplay reference](gameplay.md#authored-campaigns) · [Architecture](architecture.md#campaign-authoring-and-runtime)

Open the repository build and choose **Level editor** in the top bar. A campaign is an ordered list of stages. Each stage has a player start, walls, and an ordered list of waves. A wave owns its goal, spawn events, zones, mini-tasks, and boss settings. A new draft starts with one stage, a centered player start, and a 10-second survival wave. Choose **Playtest wave** to run it as soon as the game finishes loading. For an encounter with trains, tasks, and a zone trigger, start with the Loading Bay walkthrough. [Zone walkthrough](#build-a-zone-encounter)

## Lay out a stage

1. Name the current stage or choose **Add stage**, then select **Player start** or **Wall**. Click the arena to place the object. The start and walls apply to every wave in the stage. Each wall is a solid square for the player.
2. Edit the existing wave or choose **Add wave** and set a goal. **Survive** clears after the required time. **Collect fresh snacks** clears after enough bao, berries, or citrus have been picked up during the wave. **Boss phase** clears after the required switch hits. All three goals also require any mini-tasks you add.
3. Place pickups and train lanes in the selected wave. Use **Select** on the map or choose an entry in the **Object** dropdown under **Placed objects**. **Move on map** lets you click a new position. For precise placement, edit **Position X (%)** and **Position Y (%)** in the inspector. Percentages span the inset authoring area shown on the map.
4. Use **Earlier** and **Later** to reorder stages, waves, and tasks. **Duplicate wave** copies its objects, tasks, and trigger links so you can iterate on a pattern. **Duplicate event** copies one event and its settings.

For keyboard placement, choose a tool, focus the arena, use the arrow keys to position the cursor in 5% steps, and press Enter or Space. Press Escape or choose **Close** to exit the editor. On a phone, use the **Arena**, **Timeline**, **Mini-tasks**, and **Inspector** shortcuts to jump between sections. Map tools and the inspector also work with touch.

### Check contact space

The editor flags a player start embedded in a wall. For beacons, boss switches, and zones used by hold tasks or event triggers, it checks the selected setup's starting player size, the arena edges, and nearby walls. A marker can overlap a wall and still pass if the player can touch an exposed part of its activation area.

The status names the affected stage and objective. Move the marker, adjust a wall, or enlarge a blocked zone to re-enable the affected playtest. These checks cover static contact space. Use a playtest to check routes around walls, pickup travel, and deadlines.

## Schedule events

Select an event in the **Wave timeline** or **Placed objects**. Drag its timeline slider or type a delay in the inspector. Each row uses its own trigger as time zero. The scale selector controls the visible time range. Use a larger scale or the numeric field for an event beyond the current view. Dots mark repeat occurrences within that view.

| Control | Behavior |
| --- | --- |
| **Trigger** | Starts the clock at wave or attack start, when a chosen mini-task completes, or on first entry into a chosen zone during the attempt. |
| **Delay after trigger** | Time until the first spawn, from 0 to 300 seconds. The slider and numeric field step by 0.1 seconds. Imported or shifted delays can have finer precision. |
| **Spawn count** and **Time between spawns** | Spawn from 1 to 30 times at the same position or lane. The interval is 0.1 to 300 seconds. |
| **Time on map** | Set a lifetime from 0 to 300 seconds. A value of 0 keeps the pickup until collection or a transition or restart clears it. Allow more than 0.24 seconds for a timed pickup to become collectible. |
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
| **Hold a zone** | Keep the player's center inside the assigned circle for the required number of consecutive seconds while the task is active. Leaving resets hold progress. |

Each task can have a deadline measured from task start. Set it to **0** for an unlimited task. On timeout the wave's tasks and event schedule restart, existing trains and pickups clear, and the run keeps its current player position, score, and lives. The editor flags missing beacons, switches, broken task links, and too few eligible events to meet the required snack or train counts. Playtest paths and deadlines to check that the player can actually reach the objectives in time.

For a timing error, check the task named in the editor status. The editor checks whether enough scheduled pickups can be collectible, or enough train warnings can finish, during the relevant task. It includes repeat timing, pickup expiry, and the order of task-based triggers. For example, a two-second collection task cannot use a pickup scheduled five seconds after that task begins. Retiming the event or extending the deadline re-enables the playtest when the draft passes validation. Use a run to check player travel, train crossing times, and overlapping hazards.

## Build a zone encounter

1. Select **Zone** in the map tools and place its center. Select the circle's marker or choose the zone under **Placed objects** to name it and set its radius from 24 to 120 arena units.
2. Choose **Enter zone** in an event's **Trigger** list. Putting the player's center inside the circle starts that event's delay and repeat schedule. Starting inside counts on activation. The zone fires once per wave or attack attempt and rearms when the attempt restarts.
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

Expand **Last wave playtest log** or **Last campaign playtest log** after returning. Entries show simulation time since run start, stage, wave, and what happened. Use the numbered pickups and trains to follow their spawns, collections, expiry, warnings, contacts, and exits. The log also shows zone entries, task starts, completions, timeouts, attack restarts, and boss switch openings, interruptions, hits, and missed windows. The summary shows the total event count, and the list retains the latest 500 entries. Starting or retrying a playtest replaces the log, and reloading clears it.

## Undo edits and move levels between browsers

- Use **Undo** and **Redo** to review the last 100 edits in the current page. Use Ctrl+Z to undo, and Ctrl+Shift+Z or Ctrl+Y to redo on Windows. On macOS use Command+Z or Command+Shift+Z. Text and number inputs keep their native undo behavior. A new edit after undo clears redo. Switching the selected starting setup saves the selection without making an undo entry. Reloading keeps the current draft and starts a new edit history.
- Use **Export levels** to download a versioned JSON file containing all stages, waves, encounter patterns, and playtest setups, including the selected setup. If browser downloads are unavailable, use **Copy level JSON** and save the text in a `.json` file. **Import levels** opens that file as the current draft. Undo restores the previous draft after a replacement. Unfinished encounters can be imported and edited. Use the normal playtest validation to identify anything that must be fixed before running them.
- The editor autosaves one level file in the current browser profile and origin. Older campaign-only drafts and files open with **Fresh start** selected. Ports, browser profiles, and native installs each have their own storage. If storage is unavailable, export the file to keep your work. [Storage keys](architecture.md#local-persistence)

## Level file format

Export writes `pantry-panic-levels.json` with format `pantry-panic-levels` and version `2`. Coordinates use the normalized `0–1` inset in the `760 × 600` arena. Zone radii and distances use arena units, speeds use arena units per second, and times use seconds. Saving an import writes the current version. [File decoder](../src/game/level-file.ts) · [Campaign types](../src/game/campaign.ts) · [Setup types](../src/game/playtest.ts)

| Field | Contract |
| --- | --- |
| `campaign[]` | Ordered stages with `name`, `start`, `walls`, and at least one `waves[]` entry per stage. A wave has `name`, `goal`, `amount`, `window`, `target`, and `spawns`. Use `target: null` when there is no boss switch. |
| `wave.tasks[]` and `wave.zones[]` | Optional ordered tasks and named circles. IDs are unique within each list in the wave. A hold task's `zoneId` points to a circle in the same wave. |
| `wave.spawns[]` | `kind`, `at`, and `point` plus kind-specific settings and optional `count` and `every`. Omit both `afterTask` and `onZone` for a wave or attack start trigger, or set one to a task or zone ID in the same wave. |
| `setups[]` and `selectedSetup` | Each setup has `id`, `name`, and `start`. In `start`, `progress` and `score` use integer hundredths and `slowdown` uses arena units per second. `selectedSetup` is a setup ID or `null` for **Fresh start**. |
| `patterns[]` | Each pattern has `id`, `name`, `events`, and `triggers`. A task trigger descriptor uses `id`, `name`, and `kind`. An optional `zoneTriggers` list uses `id` and `name`. Every descriptor corresponds to an event reference. Omitted `patterns` opens an empty library. |

This complete file makes a one-snack wave you can import. Stay at the player start until the bao becomes collectible.

```json
{
  "format": "pantry-panic-levels",
  "version": 2,
  "campaign": [
    {
      "name": "Snack stand",
      "start": { "x": 0.5, "y": 0.5 },
      "walls": [],
      "waves": [
        {
          "name": "First pickup",
          "goal": "collect",
          "amount": 1,
          "window": 5,
          "target": null,
          "spawns": [{ "kind": "bao", "at": 0, "point": { "x": 0.5, "y": 0.5 } }]
        }
      ]
    }
  ],
  "setups": [],
  "selectedSetup": null,
  "patterns": []
}
```

Import accepts version 2, version 1, and older bare campaign arrays. Invalid data and unsupported versions leave the current draft in place. Valid imports replace the draft, select its first stage and wave, and can be undone. Import checks field types and ranges. The playtest buttons also require valid objectives, markers, and event triggers.
