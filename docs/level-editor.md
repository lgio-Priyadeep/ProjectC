# Level editor guide

[Developer documentation](../README.md#developer-documentation) · [Gameplay reference](gameplay.md#authored-campaigns) · [Architecture](architecture.md#campaign-authoring-and-runtime)

Open the repository build and choose **Level editor** in the top bar. A campaign is an ordered list of stages. Each stage has a player start, walls, and an ordered list of waves. A wave owns its goal, placed events, mini-tasks, and boss settings.

## Lay out a stage

1. Choose **Add stage**, name it, and select **Player start** or **Wall**. Click the arena to place the object. The start and walls apply to every wave in the stage. Each wall is a solid square for the player.
2. Choose **Add wave** and set a goal. **Survive** clears after the required time. **Collect fresh snacks** clears after enough bao, berries, or citrus have been picked up during the wave. **Boss phase** clears after the required switch hits. All three goals also require any mini-tasks you add.
3. Place pickups and train lanes in the selected wave. Use **Select** on the map or choose the object in **Placed objects**. **Move on map** lets you click a new position. For precise placement, edit **Position X (%)** and **Position Y (%)** in the inspector. Percentages span the inset authoring area shown on the map.
4. Use **Earlier** and **Later** to reorder stages, waves, and tasks. **Duplicate wave** copies its objects, tasks, and trigger links so you can iterate on a pattern. **Duplicate event** copies one event and its settings.

For keyboard placement, focus the arena, use the arrow keys to position the cursor, and press Enter or Space. Press Escape or choose **Close** to exit the editor. Map tools and the inspector also work with touch.

## Schedule events

Select an event in the **Timeline** or **Placed objects**. Drag its timeline slider or type an exact delay in the inspector. Each row uses its own trigger as time zero. The scale selector controls the visible time range. Use a larger scale or the numeric field for an event beyond the current view. Dots mark repeat occurrences within that view.

| Control | Behavior |
| --- | --- |
| **Trigger** | Starts the clock at wave or attack start, or when a chosen mini-task completes. A task-triggered event keeps its delay relative to that trigger. |
| **Delay after trigger** | Time until the first spawn, from 0 to 300 seconds in 0.1-second increments. |
| **Spawn count** and **Time between spawns** | Spawn from 1 to 30 times at the same position or lane. The interval is 0.1 to 300 seconds. |
| **Time on map** | Pickups expire after this many seconds on the field. A value of 0 leaves the pickup until it is collected or the event timeline is cleared at a transition or restart. |
| **Train travels**, **Warning**, and **Speed** | Choose the entry direction, a warning of 0 to 10 seconds, and a base speed of 50 to 900 logical units per second. Y sets a horizontal lane and X sets a vertical lane. |

Spawn timing and warnings use simulation time. Pausing freezes them. The current fruit level and a train-slow power-up can change how long a train takes to cross the arena. Leave room between attacks for the warning and travel time. [Authored campaign rules](gameplay.md#authored-campaigns)

## Chain mini-tasks

Choose **Add task**, name the task, and set its objective. Tasks activate in order. A pickup or completed train pass counts toward the task that is active when it occurs. Pickups also count independently toward the wave's overall collection goal.

| Objective | Completion |
| --- | --- |
| **Reach a beacon** | Use **Task beacon** to place the selected task's marker. Touch the marked area while that task is active. |
| **Collect snacks** | Pick up the specified number of fresh snacks during the task. |
| **Survive** | Stay alive for the specified time after the task starts. |
| **Dodge trains** | Let the specified number of trains leave the arena without contacting you. A shielded train contact still counts as contact. |

Each task can have a deadline measured from task start. Set it to **0** for an unlimited task. On timeout the wave's tasks and event schedule restart, existing trains and pickups clear, and the run keeps its current player position, score, and lives. The editor flags missing beacons, switches, broken task links, and too few eligible events to meet the required snack or train counts. Playtest paths and deadlines to check that the player can actually reach the objectives in time.

## Build a boss encounter

Choose **Boss phase** and place the **Boss switch**. After all mini-tasks and all scheduled train passes finish, the **Delay before switch opens** begins. Touch the switch during its open window to deal one hit. Each additional hit requires a fresh touch. The **Rest between attacks** applies after a hit that leaves the phase active or an expired switch window. Add another boss wave for a new target, layout of events, or task sequence.

Choose **Repeat each attack** to replay the mini-tasks on each attack or **Complete once** to keep that phase's completed tasks. With **Complete once**, their linked events replay relative to the start of subsequent attacks. Boss hit counts are tracked separately for each phase.

For a short encounter, place a beacon away from the start and make it the first task. Set a train event to trigger after that beacon, give it a spawn count of **3** and an interval of **0.8 seconds**, then add **Dodge trains** as the second task with a target of **3**. Put the switch in a reachable spot and give the player **2 seconds** to touch it once the last train exits.

## Design a power-up

Place a **Power-up** and use the inspector for its name, color, effect, timeline trigger, and field lifetime. The field lifetime starts at spawn. An effect's duration starts at pickup.

| Effect | Settings and behavior |
| --- | --- |
| **Speed boost** | Choose duration and a 10% to 90% increase in player movement speed. |
| **Slow trains** | Choose duration and a 10% to 90% reduction in train travel speed. Warning times and spawn spacing stay on schedule. |
| **Train shield** | Choose a protection duration. It absorbs one train hit that would otherwise cost a life. |
| **Extra life** | Restores one life, up to the starting cap of three. It applies on pickup. |

Timed power-ups accept 0.5 to 120 seconds. Picking up another speed boost or train-slow power-up replaces the settings and refreshes the timer for that same effect. Both effects can run together.

## Playtest and save

Choose **Playtest wave** to start the selected wave at its stage's player start with a fresh score and three lives. Choose **Playtest campaign** to start at the first stage and carry progress through the ordered waves. Use **Back to editor** from pause or results to return to the same selection. Trial scores stay out of the arcade high score.

The editor autosaves one campaign draft in the current browser profile and origin. Reloading on that same origin recovers the draft. A different port, browser profile, hosted site, or native install has its own storage. If browser storage is unavailable, edits live in memory until the page closes. [Storage keys](architecture.md#local-persistence)
