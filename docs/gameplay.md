# Gameplay reference

[Developer documentation](../README.md#developer-documentation) · [Architecture](architecture.md) · [Level editor guide](level-editor.md) · [Testing](testing.md)

**Play arcade** opens arcade survival with randomized spawns and a local high score. **Play campaign** starts the bundled three-stage campaign. **Level editor** lets you playtest your own stages, waves, and boss phases. All runs share movement, pickups, damage, scoring, and fruit-level progression. A fruit level raises difficulty during a run. A campaign stage is a map with its own authored waves. All movement values use logical arena units. Durations use seconds of active simulation. [Round model](../src/game/round.ts)

## Round state

| Field | Initial value | Behavior |
| --- | --- | --- |
| `player` | Center in arcade or the authored stage start, facing right, zero velocity | The default level-one radius is `10`. Normal movement and train knockback contribute separately to position. |
| `lives` | `3` | The round ends as soon as this reaches zero. |
| `score` and `peakScore` | `0` internally, `0.00` on screen | Both use integer hundredths of a score point. Rotten fruit can lower the current score. The arcade high score follows the arcade run's peak. |
| `level` and `levelProgressHundredths` | Level `1`, `0/15` progress | Progress uses integer hundredths of a fruit point. At `1500` hundredths the level advances and carries forward any surplus. |
| Sweep (`globalStreak`) and `localStreak` | Both `0` | Sweep counts fresh pickups since the last streak reset. The local streak counts consecutive fresh pickups of one flavor. The round also tracks the best Sweep. |
| `shieldTime` and `trainRecovery` | `0` | The shield and train recovery have independent countdowns. |
| `seconds` | `0` | Pausing freezes the simulation clock and all gameplay timers. |

Editor playtests can override the initial level, progress, score, lives, and snack slowdown. The starting level determines the initial player radius and movement multipliers. [Starting setups](level-editor.md#playtest-and-save)

## Food and shield pickups

| Pickup | Score | Progress | Other effects |
| --- | --- | --- | --- |
| Fresh bao, berry, or citrus | The fruit's size-tier base score times the local multiplier | Based on relative size. Arcade fruit awards `0.75` to `1.00` points. | Builds the global and local streaks. |
| Rotten fruit | Deducts `1.25×` the current largest fruit's base score, with a floor of `0` | Deducts up to `1.25`, with a floor of `0` | Clears both streaks and triggers a `0.45 s` color flash. Costs one life if progress was already `0` at pickup. |
| Deadly fruit | No point change | No progress change | Costs one life and clears both streaks. The shield and train recovery do not absorb the life loss. |
| Shield | No point change | No progress change | Sets shield time to `4 s`, replacing any remaining shield duration. The authored **Train shield** power-up can grant a different duration. |

A fresh pickup increases Sweep regardless of flavor. Switching flavor starts the local streak at one. Matching the flavor increases it across all fruit sizes. The score multiplier is `1×` for the first two pickups, `1.2×` for the third, `1.3×` for the fourth, and rises by `0.1×` for each subsequent match. It applies to the picked fruit's full-precision base score. Each score award and rotten penalty rounds once to the nearest hundredth. Any train impact or harmful fruit pickup clears both streaks. Picking up a shield and leveling up preserve them.

Rotten fruit checks whether progress is zero before it makes the deduction. A pickup at `1/15` drops progress to `0/15`. A second rotten pickup at `0/15` also costs one life. Both kinds of fruit damage leave an active shield in place until it expires or absorbs a train hit.

## Level progression and difficulty

Tier-one fresh fruit has a base score of `1.00`. That score grows by 25% per assigned size tier. Level progress comes from the fruit's size relative to the current level, with the largest size worth one fruit point. At `15` fruit points, the game applies the snack score and a flat `0.50`-point bonus, advances one level, and carries any excess progress forward. A pickup worth `0.83` fruit points at `14.95` progress leaves `0.78` on the next level. The HUD fills the old number, shows the new outline, then shows any surplus. Reduced motion displays the new level and progress immediately. [HUD timing and accessibility](architecture.md#renderer-and-responsive-layout)

```text
sizeMultiplier  = 1.10 ^ (level - 1)
speedMultiplier = 1.15 ^ (level - 1)
fruitPoints     = round(100 × 1.10 ^ (fruitSizeLevel - level)) / 100
baseScore       = 1.25 ^ (fruitSizeLevel - 1)
pickupScore     = round(100 × baseScore × localMultiplier) / 100
rottenPenalty   = round(100 × 1.25 ^ (level - 1) × 1.25) / 100
```

| Fresh fruit size | Fruit points | Base score at level 4, displayed |
| --- | ---: | ---: |
| Current level | 1.00 | 1.95 |
| One level smaller | 0.91 | 1.56 |
| Two levels smaller | 0.83 | 1.25 |
| Three levels smaller | 0.75 | 1.00 |

With a `1.5×` streak at level 4, tier-4 fruit earns `2.93` score and tier-2 fruit earns `1.88`. Tier-2 fruit has a base score of `1.25` wherever it appears. At level 4 a rotten pickup can deduct `2.44` from the score. When a pickup advances the level, subsequent pickups in the same tick use the new level for progress and rotten penalties.

The current level's size multiplier affects trains, harmful fruit, shields, and the player's body radius. Fresh fruit artwork and contact radius use the pickup's assigned size level. The player sprite and hitbox start at radius `10` and grow by 10% on each level-up. The radius is capped at half of the smaller padded arena half-dimension. The speed multiplier affects player movement, food, moving shields, trains, and train knockback. At level 3 the size and speed multipliers are `1.21` and `1.3225`, respectively.

## Spawn schedules and trajectories

Arcade uses the following randomized schedules. The bundled campaign and editor playtests use authored event lists.

| Object | First attempt | Later schedule |
| --- | ---: | --- |
| Starter food | `0 s` | The constructor attempts bao at the top, berry at the right, citrus at the bottom, and bao at the left. |
| Regular food | `0.45 s` | `max(0.46, 0.96 - 0.065 × (level - 1))` seconds between attempts. The game skips the attempt if there are already 20 tokens, counting any uncollected shield. |
| Shield | `6.5 s` | `17 s` after a successful shield spawn. A failed attempt retries after `0.4 s`. At most one uncollected shield is present. |
| Train | `3.2 / 1.5 ≈ 2.13 s` | `max(1.05, 3.9 - 0.39 × (level - 1)) / 1.5` seconds between spawn groups. Level 1 starts at `2.6 s` per group. Beginning at level 5, each group has a `34%` chance of spawning one additional train. |

Schedules are evaluated on simulation ticks. A level change affects the formula when the next attempt schedules its successor. Existing scheduled deadlines keep their current time. Spawn times and warning durations are separate from the movement-speed multiplier.

### Food

Each regular spawn chooses a random edge and a point along it. The initial direction points toward a random interior point chosen inside padding of `75` units horizontally and `84` units vertically. The target establishes the direction at creation. The food continues along that line past the target and through the visual playfield border. It disappears on pickup or once its center passes an arena edge by more than its scaled contact radius. There is no food lifetime timer.

Base speed is sampled from `75` up to `130` units per second, with independently sampled directions. At level 2 that corresponds to `86.25` up to `149.5` units per second. The level multiplier changes the magnitude of movement and keeps the same direction. There are no collision reactions between food, scenery, trains, or other pickups.

At spawn time an item needs at least `35` units of clearance from existing tokens. Food also needs clearance from the player equal to the sum of their contact radii. This can skip a starter or regular spawn. After creation, the item is collectible from age `0.24 s`. The base token contact radius is `14` units.

Arcade fresh spawns choose from the current size and the previous three size levels with weights `55/25/13/7`, largest first. Levels 1–3 distribute the weights proportionally across the available sizes. Fruit retains its size when the level changes. A level-up removes arcade fresh fruit outside the new four-size window.

The game samples food types using these probabilities. The remaining probability is divided equally across the three fresh flavors.

```text
rottenChance = min(0.24, 0.13 + 0.016 * (level - 1))
deadlyChance = min(0.19, 0.10 + 0.012 * (level - 1))
```

### Shield pickup and active protection

The uncollected shield spawns in the interior with an additional `49` units of player clearance beyond the player's effective radius. It drifts at `15 × speedMultiplier` units per second and bounces at the padded boundaries with a fixed `14`-unit inset. It remains on the field for `12 s` to just under `16 s` unless collected first. Its separate four-second protection timer begins on pickup.

While active, the badge shows whole seconds rounded up. The cyan ring around the lunchbox represents the last four seconds and stays full while a longer authored shield has more time remaining. The timer runs in the simulation and freezes during pause. Expiry removes the badge and ring. A train hit that would otherwise deduct a life consumes the shield immediately. The impact still applies full knockback, clears both streaks, and starts the train recovery timer. Train contact during an existing recovery period preserves the shield and clears both streaks.

### Trains

A train is horizontal with `67%` probability, otherwise vertical. Its lane crosses `23%` to `77%` of the perpendicular arena dimension. Both directions are equally likely. Train centers begin `56 × sizeMultiplier` units beyond the entry edge. A warning lane is visible for approximately `0.86 s` of simulation before travel begins. Actual contact can occur once the train advances into the arena and overlaps the player.

Base speed is sampled from `215` up to `260` units per second and multiplied by the current speed factor. The collision shape is a rectangle with base half-length `45` and half-width `19`, rotated for a vertical train. The game scales both dimensions and checks circle-to-rectangle distance. A train can hit the player once per pass. Its contact record is released when it leaves the far edge.

## Movement and damage resolution

The simulation normalizes input vectors above magnitude `1` so diagonal keyboard movement has the same maximum speed as movement along one axis. Smaller analog inputs keep their magnitude. Player velocity eases toward the target speed using `1 - exp(-22 × dt)`. Starting speed at full input is `278` units per second. Each fresh pickup adds `1.4025` units per second to a speed penalty capped at `37.95`. Rotten fruit lowers the penalty by up to `5.775`. The game applies this penalty before the level speed multiplier.

The player's center stays within the arena after accounting for its effective radius and padding. Padding is `45` units on the left and right and `54` on the top and bottom. Normal movement uses the padded area while food can travel beyond it.

Train impact sets a separate knockback velocity away from the train center. A centered hit uses the train's direction of travel. Initial impulse magnitude is `790 × speedMultiplier` units per second. Knockback decays by `exp(-6 × dt)`, reverses the component that hits a wall at `32%` strength, and reduces normal control to `36%` while its magnitude exceeds `130 × speedMultiplier`. A fatal train impact applies a final `0.08 s` movement step before the results screen freezes the scene.

The simulation resolves a train overlap in this order.

1. Mark the train as having hit this player, clear both streaks, and apply knockback.
2. If a prior train recovery timer is active, emit a knockback-only event.
3. Otherwise start `1.35 s` of train recovery. An active shield breaks and absorbs the life loss. With no active shield, take one life.

Collision detection samples entity positions on each fixed tick. The game applies the circle and rectangle overlap rules to those sampled positions. The level multipliers compound without a configured level cap, so changes to speed, base radius, or hitbox dimensions can alter collision behavior at high levels.

### Ordering within a simulation tick

`Round.step` skips an ended run. It advances time, decrements active timers, moves the player, releases due spawns, and resolves tokens before trains. Both entity lists are updated from back to front so removal is safe. A shield collected during the token phase can protect against a train in that same tick. A shield that expires during the timer phase is unavailable for that tick's train collisions. A fatal pickup ends the round before train resolution. A fatal hit or pickup emits a result event after the event that caused the last life loss. Authored tasks, boss hits, and wave transitions are evaluated after collisions if the player is still alive.

## Authored campaigns

The bundled campaign starts at Market Gate with three lives, Level 1, and zero score. The active objective appears at the bottom of the playfield and the footer shows the current stage number. A full editor playtest starts at the first stage of the draft. A wave playtest starts at the selected stage's player start and ends after that wave. Both editor playtest scopes apply the selected starting setup. [Starting setups](level-editor.md#playtest-and-save)

| Stage and wave | Objective |
| --- | --- |
| Market Gate · Snack Run | Collect three fresh snacks. A rotten pickup sits below the route. |
| Rail Crossing · Rush Hour | Survive 14 seconds of horizontal and vertical train passes. A shield spawns at the start and stays on the field for up to eight seconds. |
| Signal House · Switchmaster | Reach the Signal check beacon within eight seconds, let the trains pass, then hit the switch twice. The switch opens for five seconds after a half-second delay. Later attacks replay the train schedule after a 1.25-second rest and retain the completed beacon task. |

[Bundled campaign data](../src/game/starter-campaign.ts)

Waves run in order. The next stage starts at its placed player start and resets facing, player velocity, and knockback. Changing waves on the same stage preserves movement state. Both transitions clear existing trains and pickups. Score, lives, fruit level and progress, streaks, snack slowdown, train recovery, and remaining protection and power effects carry through the run. Clearing the final wave completes the campaign.

### Map and events

The logical arena is `760 × 600`. Authored walls constrain player movement and knockback. Trains and pickups retain their own paths and collision rules. Campaigns spawn from scheduled events. Arcade starter food and randomized spawns apply to arcade only.

- A spawn uses its placed point, or its placed lane and entry direction for a train. Authored pickups are stationary. A pickup becomes collectible from age `0.24 s`. It disappears at its configured field lifetime, on collection, on transition to the next wave, or on an attack restart. A lifetime of zero omits time-based expiry.
- Authored fresh fruit takes the current fruit size tier when it spawns and retains that tier. It stays on the map as the player grows, subject to its lifetime and wave or attack transitions. The shared fruit-progress formula can award less than `0.75` points when the fruit is more than three tiers below the player.
- Repeats use the event's delay plus the repeat interval for each occurrence after the first. Time zero is wave or attack start, task completion, or zone entry. The simulation releases each spawn on the first eligible spawn update. Since task completion follows collision processing, a zero-delay task-triggered event spawns on a subsequent tick.
- A zone trigger begins when the player's center first reaches the circle, rectangle, or ellipse, including its edge, during an active attempt. The game samples the player's position each simulation tick. Starting inside counts even if the first movement tick exits the zone. A zero-delay zone event can spawn on its trigger tick. Further entries during the same attempt keep the original schedule. A restart rearms zone triggers.
- An authored train uses its configured base speed and warning. An event with no saved speed uses `235` units per second. The current fruit-level movement multiplier applies to travel. The warning and event timings use the simulation clock directly.

### Scripted encounters and damage

Plates latch once per attempt. The player can activate one by starting on it or moving into it. A rule with only a condition runs on a transition to true. An event rule runs for matching signals that pass its condition. A script's private state and timers belong to its attachment. Disabled attachments suspend their timers. [Authoring rules](level-editor.md#gameplay-rules-and-scripts)

On an active tick the game applies queued world commands and moves actors before moving the player. After normal pickup and train collisions, it evaluates tasks. A timeout restarts the attempt before script sampling. Otherwise rules run before attached handlers. A later command for the same target and property wins. Movement, enable and door changes apply on the next active tick. A closing door waits for the player and enabled actors to clear its bounds.

An enabled hazard can hurt the player on overlap. An actor's damage action requires contact. These damage sources share a 0.75-second cooldown and can take at most one life together per tick. A life already lost to a pickup or train that tick suppresses the extra loss. A train shield protects against trains. Gameplay damage clears streaks, and a lethal hit takes precedence over completing an objective.

A failing handler discards uncommitted script updates and commands for that sample. The run ends with **Gameplay error** and a diagnostic in the log. A previously observed plate press can still appear in the inspector. [Runtime](../src/game/gameplay.ts) · [Regression scenarios](../tests/reusable-gameplay.test.ts)

### Wave goals, tasks, and bosses

| Rule | Completion |
| --- | --- |
| Survive wave | Stay alive for the configured duration from wave start and finish all mini-tasks. |
| Collect wave | Pick up the configured count of fresh snacks during the wave and finish all mini-tasks. Each fresh pickup counts once for the wave regardless of fruit progress value. |
| Reach, collect, survive, or dodge task | Touch the active beacon, collect the required fresh snacks, survive for the required time from task activation, or let the required number of trains exit without contact. Each mini-task starts when the previous one completes. |
| Hold a zone task | Keep the player's center inside the assigned zone for the required continuous time while the task is active. Leaving resets hold progress while the deadline continues. |
| Boss phase | Finish the mini-tasks and defeat the phase by touching the open switch for the configured number of hits. |
| Scripted objective | Complete the selected objective via a rule or script and finish the wave’s mini-tasks. A controller can coordinate the logic. The selected objective records completion. |

The task deadline counts from activation. If it expires before completion, the wave restarts from its first task, rebuilds its event schedule, clears current trains and pickups, and resets the wave snack count. A configured boss rest delays the restarted schedule. The run keeps score, lives, position, and any boss hits already earned. Movement and timed effects continue during the rest. Task completion on the deadline tick takes precedence over timeout. A hold counts only while its own task is active, even when the player entered the zone earlier.

The boss switch can begin opening once all mini-tasks finish and all scheduled or active trains have cleared. Any opening delay runs before the vulnerability window. Touching the open switch deals one hit. If the switch closes without a hit, or if the hit leaves the phase active, the attack clears current trains and pickups and restarts after its configured rest. For another hit, step off the switch while the new attack is active and its mini-tasks are complete, then touch it during the open window. **Complete once** preserves completed tasks on hit and missed-window restarts and queues their linked events from the new attack start. **Repeat each attack** resets the tasks for each attack. Each new boss phase starts its own hit count.

An unentered zone's trains do not delay the boss switch. If a zone schedules a train during the opening delay or the open window, the switch waits for the resulting attack and then runs its full opening delay again.

### Power-ups

| Effect | Runtime behavior |
| --- | --- |
| Speed boost | Multiplies normal player movement by `1 + strength / 100` for the configured duration. |
| Slow trains | Multiplies train travel speed by `1 - strength / 100` for the configured duration. Lane warnings and spawn clocks keep their authored timing. |
| Train shield | Sets the shield timer to at least the configured duration. The usual absorption and knockback rules apply. |
| Extra life | Adds one life up to a cap of three. |

Speed boost and slow trains can be active together. Recollecting either effect replaces its magnitude and resets its timer. The campaign objective display shows whole-second countdowns for these effects. The separate shield badge shows shield time. [Authoring controls](level-editor.md#design-a-power-up)

## Score retention and replay

During play, the arena HUD shows Sweep and, after the first fresh pickup, the last fruit's sprite. The sprite stays visible when a hazard resets the streak. The score multiplier appears beside it whenever it exceeds `1×`.

Results show final score, final level, and Best Sweep. Favorite fruit shows sprites and counts for up to two fresh flavors ranked by total pickups during the run. Ties follow Bao, Berry, Citrus order. The section appears after at least one fresh pickup. Losing all lives shows **Game over**. Finishing a full campaign shows **Campaign cleared**. Finishing a single-wave playtest shows **Wave cleared**. The bundled campaign's results show the number of stages cleared.

Each fresh pickup updates the run's peak after applying any level bonus. The arcade high score tracks that peak during arcade play, and Game Over shows a new record when the peak exceeds the arcade high score at the start of the run. A rotten pickup can lower the final score below the record. **Play again** starts the same mode fresh. **Retry campaign** starts a new run at Market Gate. **Return to title** opens the mode selection, and **Back to editor** restores the editor selection after a playtest. [Storage details](architecture.md#local-persistence)
