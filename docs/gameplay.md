# Gameplay reference

[Developer documentation](../README.md#developer-documentation) · [Architecture](architecture.md) · [Testing](testing.md)

Pantry Panic is a single-player survival arcade game. Collect fresh snacks to score and level up while avoiding trains and harmful fruit. This reference describes the behavior implemented by [`Round`](../src/game/round.ts). All movement values use logical arena units. Durations use seconds of active simulation unless stated otherwise.

## Round state

| Field | Initial value | Behavior |
| --- | --- | --- |
| `player` | Center of the arena, facing right, base radius `20`, zero velocity | Normal movement and train knockback contribute separately to position. |
| `lives` | `3` | The round ends as soon as this reaches zero. |
| `score` and `peakScore` | `0` | Rotten fruit can lower the current score. The high score follows the peak. |
| `level` and `levelProgressHundredths` | Level `1`, `0/15` progress | Every 15 fruit points advances the level. Any surplus fills the next bar. |
| Global and local streaks | Both `0`, no local flavor | Global counts every clean fresh pickup. Local counts consecutive pickups of one flavor. The round tracks the best count for each. |
| `shieldTime` and `trainRecovery` | `0` | The shield and train recovery have independent countdowns. |
| `seconds` | `0` | Pausing freezes the simulation clock and all gameplay timers. |

## Food and shield pickups

| Pickup | Score | Progress | Other effects |
| --- | --- | --- | --- |
| Fresh bao, berry, or citrus | `75` to `100` base points, scaled by the local multiplier | `0.75` to `1.00` fruit points by size | Adds `0.85` to the base player radius, up to `43`. |
| Rotten fruit | Deducts up to `125`, with a floor of `0` | Deducts up to `1.25`, with a floor of `0` | Clears both streaks, reduces the base radius by `3.5` to a minimum of `20`, and triggers a `0.45 s` color flash. Costs one life if progress was already `0` at pickup. |
| Deadly fruit | No point change | No progress change | Costs one life and clears both streaks. The shield and train recovery do not absorb the life loss. |
| Shield | No point change | No progress change | Sets shield time to `4 s`. Collecting another refreshes the timer. |

A fresh pickup increases the global streak regardless of flavor. Switching flavor starts the local streak at one. Matching the flavor increases it across all fruit sizes. The arcade score multiplier is `1×` for the first two pickups, `1.2×` for the third, `1.3×` for the fourth, and rises by `0.1×` for each subsequent match. The game rounds the result to a whole arcade point. Progress uses the fruit's unmodified value. Life-losing train hits, deadly fruit, and rotten fruit clear both streaks. Picking up or breaking a shield, knockback during recovery, and leveling up preserve them.

Rotten fruit checks whether the progress bar is empty before it makes the deduction. A pickup at `1/15` drops the bar to `0/15`. A second rotten pickup at `0/15` also costs one life. Both kinds of fruit damage leave an active shield in place until it expires or absorbs a train hit.

## Level progression and difficulty

Each fresh pickup adds progress based on its assigned size. At `15` fruit points, the game applies the snack score and a flat `50`-point bonus, advances one level, and carries any excess progress to the next bar. A pickup worth `0.83` at `14.95/15` leaves `0.78/15` on the next level.

```text
sizeMultiplier  = 1.10 ^ (level - 1)
speedMultiplier = 1.15 ^ (level - 1)
baseScore       = round(100 × 1.10 ^ (fruitSizeLevel - level))
fruitPoints     = baseScore / 100
```

| Fresh fruit size | Fruit points | Base arcade points |
| --- | ---: | ---: |
| Current level | 1.00 | 100 |
| One level smaller | 0.91 | 91 |
| Two levels smaller | 0.83 | 83 |
| Three levels smaller | 0.75 | 75 |

The current level's size multiplier affects trains, harmful fruit, shields, and the player's body radius. Fresh fruit artwork and contact radius use the pickup's assigned size level. The player radius is capped at the largest radius that fits within the padded arena. The speed multiplier affects player movement, food, moving shields, trains, and train knockback. At level 3 these multipliers are `1.21` and `1.3225`, respectively.

## Spawn schedules and trajectories

| Object | First attempt | Later schedule |
| --- | ---: | --- |
| Starter food | `0 s` | The constructor attempts bao at the top, berry at the right, citrus at the bottom, and bao at the left. |
| Regular food | `0.45 s` | `max(0.46, 0.96 - 0.065 × (level - 1))` seconds between attempts. The game skips the attempt if there are already 20 tokens. |
| Shield | `6.5 s` | `17 s` after a successful shield spawn. A failed attempt retries after `0.4 s`. At most one uncollected shield is present. |
| Train | `3.2 / 1.5 ≈ 2.13 s` | `max(1.05, 3.9 - 0.39 × (level - 1)) / 1.5` seconds between spawn groups. Level 1 starts at `2.6 s` per group. Beginning at level 5, each group has a `34%` chance of spawning one additional train. |

Schedules are evaluated on simulation ticks. A level change affects the formula when the next attempt schedules its successor. Existing scheduled deadlines keep their current time. Spawn times and warning durations are separate from the movement-speed multiplier.

### Food

Each regular spawn chooses a random edge and a point along it. The initial direction points toward a random interior point chosen inside padding of `75` units horizontally and `84` units vertically. The target establishes the direction at creation. The food continues along that line past the target and through the visual playfield border. It disappears on pickup or once its center passes an arena edge by more than its scaled contact radius. There is no food lifetime timer.

Base speed is sampled from `75` up to `130` units per second, with independently sampled directions. At level 2 that corresponds to `86.25` up to `149.5` units per second. The level multiplier changes the magnitude of movement and keeps the same direction. There are no collision reactions between food, scenery, trains, or other pickups.

At spawn time an item needs at least `35` units of clearance from existing tokens. Food also needs clearance from the player equal to the sum of their contact radii. This can skip a starter or regular spawn. After creation, the item is collectible from age `0.24 s`. The base token contact radius is `14` units.

Fresh spawns choose from the current size and the previous three size levels with weights `55/25/13/7`, largest first. Levels 1–3 distribute the weights proportionally across the available sizes. Fruit retains its size when the level changes. A level-up removes fresh fruit outside the new four-size window.

The game samples food types using these probabilities. The remaining probability is divided equally across the three fresh flavors.

```text
rottenChance = min(0.24, 0.13 + 0.016 * (level - 1))
deadlyChance = min(0.19, 0.10 + 0.012 * (level - 1))
```

### Shield pickup and active protection

The uncollected shield spawns in the interior with an additional `49` units of player clearance beyond the player's effective radius. It drifts at `15 × speedMultiplier` units per second and bounces at the padded boundaries. The shield sprite has an on-field lifetime between `12 s` and `16 s`. Its separate four-second protection timer begins when the player collects it.

While active, the badge shows whole seconds rounded up and the lunchbox has a cyan outline. The timer runs in the simulation and freezes during pause. Expiry removes the badge and outline. A train hit that would otherwise deduct a life consumes the shield immediately. The impact still applies full knockback and starts the train recovery timer. Train contact during an existing recovery period preserves the shield.

### Trains

A train is horizontal with `67%` probability, otherwise vertical. Its lane crosses `23%` to `77%` of the perpendicular arena dimension. Both directions are equally likely. Train centers begin `56 × sizeMultiplier` units beyond the entry edge. A warning lane is visible for approximately `0.86 s` of simulation before travel begins. Actual contact can occur once the train advances into the arena and overlaps the player.

Base speed is sampled from `215` up to `260` units per second and multiplied by the current speed factor. The collision shape is a rectangle with base half-length `45` and half-width `19`, rotated for a vertical train. The game scales both dimensions and checks circle-to-rectangle distance. A train can hit the player once per pass. Its contact record is released when it leaves the far edge.

## Movement and damage resolution

The simulation normalizes input vectors above magnitude `1` so diagonal keyboard movement has the same maximum speed as movement along one axis. Smaller analog inputs keep their magnitude. Player velocity eases toward the target speed using `1 - exp(-22 × dt)`. Starting speed at full input is `278` units per second. Each unit of base radius gained above `20` lowers that speed by `1.65` before applying the level multiplier.

The player's center stays within the arena after accounting for its effective radius and padding. Padding is `45` units on the left and right and `54` on the top and bottom. Normal movement uses the padded area while food can travel beyond it.

Train impact sets a separate knockback velocity away from the train center. A centered hit uses the train's direction of travel. Initial impulse magnitude is `790 × speedMultiplier` units per second. Knockback decays by `exp(-6 × dt)`, reverses the component that hits a wall at `32%` strength, and reduces normal control to `36%` while its magnitude exceeds `130 × speedMultiplier`. A fatal train impact applies a final `0.08 s` movement step before the results screen freezes the scene.

The simulation resolves a train overlap in this order.

1. Mark the train as having hit this player and apply knockback.
2. If a prior train recovery timer is active, emit a knockback-only event.
3. Otherwise start `1.35 s` of train recovery. An active shield breaks and absorbs the life loss. With no active shield, take one life and clear both streaks.

Collision detection samples entity positions on each fixed tick. The game applies the circle and rectangle overlap rules to those sampled positions. The level multipliers compound without a configured level cap, so changes to speed, base radius, or hitbox dimensions can alter collision behavior at high levels.

### Ordering within a simulation tick

`Round.step` skips an ended run. It advances time, decrements active timers, moves the player, schedules spawns, and resolves tokens before trains. Both entity lists are updated from back to front so removal is safe. A shield collected during the token phase can protect against a train in that same tick. A shield that expires during the timer phase is unavailable for that tick's train collisions. A fatal token pickup ends the round before train resolution. The result event always follows the event that caused the last life loss.

## Score retention and replay

The peak is updated after every fresh pickup, including any level bonus. The results panel displays the final score, the final level, and the best global and local streaks. A new record callout uses the run's peak, which can be higher than the final score after rotten fruit. Restarting or returning to the title creates a fresh round. The high score and mute preference are the persistent values. See [storage details](architecture.md#local-persistence).
