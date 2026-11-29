# Gameplay reference

[Developer documentation](../README.md#developer-documentation) · [Architecture](architecture.md) · [Testing](testing.md)

Pantry Panic is a single-player survival arcade game. Collect fresh snacks to score and level up while avoiding trains and harmful fruit. This reference describes the behavior implemented by [`Round`](../src/game/round.ts). All movement values use logical arena units. Durations use seconds of active simulation unless stated otherwise.

## Round state

| Field | Initial value | Behavior |
| --- | --- | --- |
| `player` | Center of the arena, facing right, base radius `20`, zero velocity | Normal movement and train knockback contribute separately to position. |
| `lives` | `3` | The round ends as soon as this reaches zero. |
| `score` and `peakScore` | `0` | Rotten fruit can lower the current score. The high score follows the peak. |
| `level` and `levelProgress` | Level `1`, `0/8` progress | Every eighth fresh snack advances the level and resets the bar. |
| `flavor`, `chain`, and `bestChain` | No flavor, `0`, `0` | The current streak counts successive fresh snacks of the same flavor. |
| `shieldTime` and `trainRecovery` | `0` | The shield and train recovery have independent countdowns. |
| `seconds` | `0` | Pausing freezes the simulation clock and all gameplay timers. |

## Food and shield pickups

| Pickup | Score | Progress | Other effects |
| --- | --- | --- | --- |
| Fresh bao, berry, or citrus | `+10` normally or `+40` on each third snack in the current matching streak | `+1` | Adds `0.85` to the base player radius, up to `43`. |
| Rotten fruit | Deducts up to `20`, with a floor of `0` | Deducts up to `2`, with a floor of `0` | Clears the streak, reduces the base radius by `3.5` to a minimum of `20`, and triggers a `0.45 s` color flash. Costs one life if progress was already `0` at pickup. |
| Deadly fruit | No point change | No progress change | Costs one life and clears the streak. The shield and train recovery do not absorb the life loss. |
| Shield | No point change | No progress change | Sets shield time to `4 s`. Collecting another refreshes the timer. |

A new fresh flavor starts a streak of one. The same flavor increments the streak. Counts `3`, `6`, `9`, and so on award `40` points for that pickup. The best streak tracks the largest count reached. A damaging train, deadly fruit, or rotten fruit clears the current streak. Collecting or breaking a shield preserves it.

Rotten fruit checks whether the progress bar is empty before it deducts progress. For example, a pickup at `1/8` drops the bar to `0/8` and costs points only. A second rotten pickup at `0/8` also costs one life. Both kinds of fruit damage leave an active shield in place until it expires or absorbs a train hit.

## Level progression and difficulty

Each fresh pickup increments the bar. On the eighth pickup, the game applies the snack points, advances one level, resets progress to zero, and applies the level bonus. The streak used for the bonus includes the snack that filled the bar. A level-up preserves the streak for the next pickup.

```text
sizeMultiplier  = 1.10 ^ (level - 1)
speedMultiplier = 1.15 ^ (level - 1)
levelBonus      = 50 + (chain >= 2 ? 10 * chain : 0)
```

| Example from a fresh run | Snack points | Level bonus | Score at level 2 |
| --- | ---: | ---: | ---: |
| Eight alternating flavors | 80 | 50 | 130 |
| Eight snacks of the same flavor | 140 | 130 | 270 |

The sizing multiplier affects train and token artwork and contact geometry, and the player's effective body radius. The radius used for movement and collision is the lesser of `baseRadius × sizeMultiplier` and the largest radius that fits within the padded arena. The speed multiplier affects player movement, food, moving shields, trains, and train knockback. At level 3 these multipliers are `1.21` and `1.3225` respectively. The HUD and arena layout use viewport sizing independently of level.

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

At spawn time an item needs at least `35` units of clearance from existing tokens. Food also needs clearance from the player equal to the sum of their contact radii. This can skip a starter or regular spawn. After creation, the item is collectible from age `0.24 s`. The base token contact radius is `14` units and scales with the level.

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
3. Otherwise start `1.35 s` of train recovery. An active shield breaks and absorbs the life loss. With no active shield, take one life and clear the streak.

Collision detection samples entity positions on each fixed tick. The game applies the circle and rectangle overlap rules to those sampled positions. The level multipliers compound without a configured level cap, so changes to speed, base radius, or hitbox dimensions can alter collision behavior at high levels.

### Ordering within a simulation tick

`Round.step` skips an ended run. It advances time, decrements active timers, moves the player, schedules spawns, and resolves tokens before trains. Both entity lists are updated from back to front so removal is safe. A shield collected during the token phase can protect against a train in that same tick. A shield that expires during the timer phase is unavailable for that tick's train collisions. A fatal token pickup ends the round before train resolution. The result event always follows the event that caused the last life loss.

## Score retention and replay

The peak is updated after every fresh pickup, including any level bonus. The results panel displays the current final score, the final level, and the best streak. A new record callout uses the run's peak, which can be higher than the final score after rotten fruit. Restarting or returning to the title creates a fresh round. The high score and mute preference are the persistent values. See [storage details](architecture.md#local-persistence).
