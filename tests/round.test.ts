import assert from 'node:assert/strict';
import test from 'node:test';
import { FIELD_HEIGHT, FLAVORS, FRUIT_PER_LEVEL, FRUIT_POINT_SCALE, LEVEL_BONUS, NARROW_FIELD, ROTTEN_PENALTY, ROTTEN_PROGRESS_LOSS, Round, SHIELD_DURATION, WIDE_FIELD, type Token, type TokenKind } from '../src/game/round.ts';

const tick = 1 / 60;
const idle = { x: 0, y: 0 };

function pickup(round: Round, kind: TokenKind, sizeLevel = round.level): Token {
  const motion = {
    id: 99, x: round.player.x, y: round.player.y, age: 1, ttl: 10, vx: 0, vy: 0,
  };
  if (kind === 'rotten' || kind === 'deadly' || kind === 'shield') return { ...motion, kind };
  return { ...motion, kind, sizeLevel };
}

function collect(round: Round, kind: TokenKind, sizeLevel = round.level) {
  round.tokens.splice(0, round.tokens.length, pickup(round, kind, sizeLevel));
  return round.step(tick, idle);
}

let nextTrainId = 1_000;

function addTrain(round: Round, warning = 0) {
  round.trains.unshift({ id: nextTrainId++, horizontal: true, direction: 1, x: round.player.x, y: round.player.y, warning, speed: 0 });
}

test('matching flavors of different sizes increase the local multiplier from the third pickup', () => {
  const round = new Round(WIDE_FIELD);
  round.level = 4;
  const startRadius = round.player.radius;
  const sizeLevels = [4, 3, 2, 1, 4, 1];
  const expected = [[100, 10], [91, 10], [100, 12], [98, 13], [140, 14], [113, 15]];
  const rewards = sizeLevels.map((sizeLevel) => {
    const [event] = collect(round, 'bao', sizeLevel);
    assert.equal(event.kind, 'snack');
    return [event.points, event.multiplierTenths];
  });
  assert.deepEqual(rewards, expected);
  assert.equal(round.score, 642);
  assert.equal(round.levelProgressHundredths, 524);
  assert.equal(round.globalStreak, 6);
  assert.equal(round.localStreak, 6);
  assert.ok(round.player.radius > startRadius);

  collect(round, 'berry');
  assert.equal(round.globalStreak, 7);
  assert.equal(round.localStreak, 1);
  assert.equal(round.localMultiplierTenths, 10);
  assert.equal(round.bestGlobalStreak, 7);
  assert.equal(round.bestLocalStreak, 6);
  const [rotten] = collect(round, 'rotten');
  assert.equal(round.globalStreak, 0);
  assert.equal(round.localStreak, 0);
  assert.equal(round.localFlavor, null);
  assert.equal(round.lives, 3);
  assert.equal(round.score, 742 - ROTTEN_PENALTY);
  assert.equal(round.peakScore, 742);
  assert.equal(round.levelProgressHundredths, 624 - ROTTEN_PROGRESS_LOSS);
  assert.deepEqual([round.bestGlobalStreak, round.bestLocalStreak], [7, 6]);
  assert.ok(rotten.kind === 'rotten' && rotten.pointsLost === ROTTEN_PENALTY && !rotten.lifeLost);

  round.score = 5;
  const [lowScore] = collect(round, 'rotten');
  assert.equal(round.score, 0);
  assert.ok(lowScore.kind === 'rotten' && lowScore.pointsLost === 5);
});

test('four rotten pickups erase five full-size fresh pickups in both progress and score', () => {
  const round = new Round(WIDE_FIELD);
  for (let i = 0; i < 5; i++) collect(round, FLAVORS[i % FLAVORS.length]);
  assert.equal(round.levelProgressHundredths, 500);
  assert.equal(round.score, 500);
  for (let i = 0; i < 4; i++) {
    const [event] = collect(round, 'rotten');
    assert.equal(event.kind, 'rotten');
    assert.equal(event.lifeLost, false);
    assert.equal(event.pointsLost, 125);
    assert.equal(round.levelProgressHundredths, 500 - (i + 1) * 125);
  }
  assert.equal(round.score, 0);
  assert.equal(round.lives, 3);
  assert.equal(round.peakScore, 500);
});

test('an already-empty level bar loses a life to rotten fruit', () => {
  const round = new Round(WIDE_FIELD);
  collect(round, 'shield');
  collect(round, 'citrus');
  const [drain] = collect(round, 'rotten');
  assert.equal(round.levelProgressHundredths, 0);
  assert.equal(round.lives, 3);
  assert.ok(drain.kind === 'rotten' && !drain.lifeLost);

  const [empty] = collect(round, 'rotten');
  assert.ok(empty.kind === 'rotten' && empty.lifeLost);
  assert.equal(round.lives, 2);
  assert.equal(round.shielded, true);
  collect(round, 'rotten');
  assert.deepEqual(collect(round, 'rotten').map(({ kind }) => kind), ['rotten', 'end']);
});

test('fifteen full-size snacks level up with a flat bonus and preserve both streaks', () => {
  const round = new Round(WIDE_FIELD);
  for (let i = 0; i < FRUIT_PER_LEVEL - 1; i++) collect(round, FLAVORS[i % FLAVORS.length]);
  assert.equal(round.level, 1);
  assert.equal(round.levelProgressHundredths, (FRUIT_PER_LEVEL - 1) * FRUIT_POINT_SCALE);
  const [, fixed] = collect(round, FLAVORS[(FRUIT_PER_LEVEL - 1) % FLAVORS.length]);
  assert.deepEqual(fixed, { kind: 'level-up', level: 2, points: LEVEL_BONUS });
  assert.equal(round.levelProgressHundredths, 0);
  assert.equal(round.score, 1_550);
  assert.deepEqual([round.globalStreak, round.localStreak], [15, 1]);
  assert.equal(round.sizeMultiplier, 1.1);
  assert.equal(round.speedMultiplier, 1.15);
  assert.equal(round.playerRadius, round.player.radius * 1.1);

  let second: ReturnType<typeof collect> = [];
  for (let i = 0; i < FRUIT_PER_LEVEL; i++) second = collect(round, 'bao');
  assert.deepEqual(second.at(-1), { kind: 'level-up', level: 3, points: LEVEL_BONUS });
  assert.deepEqual([round.globalStreak, round.localStreak], [30, 15]);
  assert.equal(round.sizeMultiplier, 1.1 ** 2);
  assert.equal(round.speedMultiplier, 1.15 ** 2);
  assert.equal(round.peakScore, round.score);
});

test('fruit size tiers award 100, 91, 83, and 75 hundredths and base arcade points', () => {
  const round = new Round(WIDE_FIELD);
  round.level = 8;
  for (const [gap, value] of [100, 91, 83, 75].entries()) {
    const before = round.levelProgressHundredths;
    const [event] = collect(round, FLAVORS[gap % FLAVORS.length], round.level - gap);
    assert.equal(event.kind, 'snack');
    assert.equal(event.points, value);
    assert.equal(round.levelProgressHundredths - before, value);
  }
});

test('level-up carries surplus forward and removes outgrown fruit before it can be eaten', () => {
  const round = new Round(WIDE_FIELD);
  round.level = 4;
  round.levelProgressHundredths = 1_495;
  const outgrownAtPlayer = pickup(round, 'bao', 1);
  const outgrownOffPlayer = { ...pickup(round, 'berry', 1), x: 20 };
  const keeper = { ...pickup(round, 'citrus', 2), x: 20 };
  round.tokens.splice(0, round.tokens.length, outgrownAtPlayer, pickup(round, 'berry', 2), outgrownOffPlayer, keeper);

  const events = round.step(tick, idle);
  assert.deepEqual(events.map(({ kind }) => kind), ['snack', 'level-up']);
  assert.equal(round.level, 5);
  assert.equal(round.levelProgressHundredths, 78);
  assert.equal(round.score, 83 + LEVEL_BONUS);
  assert.deepEqual(round.tokens, [keeper]);
  assert.equal(round.tokenScale(keeper), 1.1);

  const [snack] = collect(round, 'citrus', 2);
  assert.equal(snack.kind, 'snack');
  assert.equal(snack.points, 75);
  assert.equal(round.levelProgressHundredths, 153);
});

test('fresh spawn weights are normalized over the current and available earlier tiers', () => {
  const cases = [
    { level: 1, rolls: [0, 0.999], tiers: [1, 1] },
    { level: 2, rolls: [0, 0.687, 0.688, 0.999], tiers: [2, 2, 1, 1] },
    { level: 3, rolls: [0.591, 0.592, 0.86, 0.861], tiers: [3, 2, 2, 1] },
    { level: 8, rolls: [0.549, 0.55, 0.799, 0.80, 0.929, 0.93, 0.999], tiers: [8, 7, 7, 6, 6, 5, 5] },
  ];
  for (const { level, rolls, tiers } of cases) {
    const actual = rolls.map((roll) => {
      const randomValues: number[] = [];
      const round = new Round(WIDE_FIELD, () => randomValues.shift() ?? 0.5);
      assert.ok(round.tokens.every((token) => 'sizeLevel' in token && token.sizeLevel === 1));
      round.level = level;
      round.tokens.length = 0;
      randomValues.push(0.9, 0.1, roll);
      round.step(0.45, idle);
      const [fruit] = round.tokens;
      assert.ok(fruit && 'sizeLevel' in fruit);
      return fruit.sizeLevel;
    });
    assert.deepEqual(actual, tiers, `Level ${level}`);
  }
});

test('fresh collision radius follows the assigned size', () => {
  const round = new Round(WIDE_FIELD);
  round.level = 4;
  const x = round.player.x + round.playerRadius + 16;
  const small = { ...pickup(round, 'bao', 1), x };
  const large = { ...pickup(round, 'berry', 4), x };
  round.tokens.splice(0, round.tokens.length, small, large);
  const [snack] = round.step(tick, idle);
  assert.equal(snack.kind, 'snack');
  assert.equal(snack.token, large);
  assert.deepEqual(round.tokens, [small]);
});

test('fresh, rotten, and deadly fruit continue straight through the inner boundary and leave the screen', () => {
  for (const kind of [...FLAVORS, 'rotten', 'deadly'] as const) {
    const round = new Round(WIDE_FIELD);
    round.level = 2;
    const token = { ...pickup(round, kind), id: 100, x: 44, y: 80, age: 2, ttl: Infinity, vx: -750, vy: -120 };
    round.tokens.splice(0, round.tokens.length, token);
    const dx = token.vx * tick * 1.15;
    const dy = token.vy * tick * 1.15;
    for (let i = 1; i <= 4; i++) {
      round.step(tick, idle);
      assert.ok(round.tokens.includes(token));
      assert.ok(Math.abs(token.x - (44 + dx * i)) < 1e-9);
      assert.ok(Math.abs(token.y - (80 + dy * i)) < 1e-9);
      assert.equal(token.vx, -750);
      assert.equal(token.vy, -120);
    }
    round.step(tick, idle);
    assert.ok(!round.tokens.includes(token));
  }
});

test('food starts at the screen edges and moves inward at varying, faster speeds', () => {
  let seed = 37;
  const random = () => (seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0) / 2 ** 32;
  const round = new Round(WIDE_FIELD, random);
  assert.equal(round.tokens.length, 4);
  const [top, right, bottom, left] = round.tokens;
  assert.ok(top.y === 0 && top.vy > 0);
  assert.ok(right.x === WIDE_FIELD && right.vx < 0);
  assert.ok(bottom.y === FIELD_HEIGHT && bottom.vy < 0);
  assert.ok(left.x === 0 && left.vx > 0);
  const speeds = round.tokens.map(({ vx, vy }) => Math.hypot(vx, vy));
  assert.ok(speeds.every((speed) => speed >= 75 && speed <= 130));
  assert.ok(new Set(speeds).size > 1);

  const startingIds = new Set(round.tokens.map(({ id }) => id));
  for (let i = 0; i < 30; i++) round.step(tick, idle);
  const spawned = round.tokens.find(({ id }) => !startingIds.has(id));
  assert.ok(spawned);
  const distanceFromEdge = Math.min(spawned.x, spawned.y, WIDE_FIELD - spawned.x, FIELD_HEIGHT - spawned.y);
  assert.ok(distanceFromEdge < 130 * 5 * tick);
});

test('train warnings are harmless, contacts knock the player away, and three unshielded hits end the run', () => {
  const round = new Round(WIDE_FIELD);
  addTrain(round, 0.8);
  assert.deepEqual(round.step(tick, idle), []);
  assert.equal(round.lives, 3);
  round.trains.length = 0;
  for (let lives = 2; lives >= 0; lives--) {
    addTrain(round);
    const events = round.step(tick, idle);
    assert.equal(round.lives, lives);
    assert.deepEqual(events, lives ? [{ kind: 'train-impact', outcome: 'life-lost' }] : [{ kind: 'train-impact', outcome: 'life-lost' }, { kind: 'end' }]);
    const hitX = round.player.x;
    assert.deepEqual(round.step(tick, idle), []);
    assert.equal(round.lives, lives);
    if (lives === 2) assert.ok(round.player.x > hitX + 10);
    round.trains.length = 0;
    round.trainRecovery = 0;
  }
  assert.equal(round.ended, true);
  assert.deepEqual(round.step(tick, { x: 1, y: 0 }), []);
});

test('one shield blocks train damage while leaving the full knockback', () => {
  const round = new Round(WIDE_FIELD);
  assert.equal(collect(round, 'shield')[0].kind, 'shield');
  collect(round, 'shield');
  assert.equal(round.shielded, true);

  addTrain(round);
  assert.deepEqual(round.step(tick, idle), [{ kind: 'train-impact', outcome: 'shield-broken' }]);
  assert.equal(round.lives, 3);
  assert.equal(round.shielded, false);
  const hitX = round.player.x;
  for (let i = 0; i < 12; i++) round.step(tick, { x: -1, y: 0 });
  assert.ok(round.player.x > hitX + 65);

  round.trainRecovery = 0;
  addTrain(round);
  round.step(tick, idle);
  assert.equal(round.lives, 2);
  assert.equal(round.shielded, false);
});

test('shields and recovery preserve both streaks and life-losing train hits reset them', () => {
  const round = new Round(WIDE_FIELD);
  collect(round, 'bao');
  collect(round, 'berry');
  collect(round, 'berry');
  collect(round, 'shield');
  assert.deepEqual([round.globalStreak, round.localStreak], [3, 2]);

  addTrain(round);
  assert.deepEqual(round.step(tick, idle), [{ kind: 'train-impact', outcome: 'shield-broken' }]);
  assert.deepEqual([round.globalStreak, round.localStreak], [3, 2]);
  addTrain(round);
  assert.deepEqual(round.step(tick, idle), [{ kind: 'train-impact', outcome: 'knockback' }]);
  assert.deepEqual([round.globalStreak, round.localStreak], [3, 2]);

  round.trainRecovery = 0;
  addTrain(round);
  assert.deepEqual(round.step(tick, idle), [{ kind: 'train-impact', outcome: 'life-lost' }]);
  assert.deepEqual([round.globalStreak, round.localStreak, round.localFlavor], [0, 0, null]);
  assert.deepEqual([round.bestGlobalStreak, round.bestLocalStreak], [3, 2]);
});

test('shields expire after four seconds and another pickup refreshes the timer', () => {
  const round = new Round(WIDE_FIELD, () => 0.1);
  collect(round, 'shield');
  assert.equal(round.shieldTime, SHIELD_DURATION);
  for (let i = 0; i < 120; i++) round.step(tick, idle);
  assert.ok(Math.abs(round.shieldTime - 2) < 1e-9);

  collect(round, 'shield');
  const durationInTicks = SHIELD_DURATION / tick;
  for (let i = 1; i < durationInTicks; i++) round.step(tick, idle);
  assert.equal(round.shielded, true);
  round.step(tick, idle);
  assert.equal(round.shieldTime, 0);
  assert.equal(round.shielded, false);

  addTrain(round);
  round.step(tick, idle);
  assert.equal(round.lives, 2);
});

test('trains arrive 1.5 times as often', () => {
  const round = new Round(WIDE_FIELD, () => 0.1);
  const arrivals: number[] = [];
  const seen = new Set<number>();
  while (arrivals.length < 3 && round.seconds < 9) {
    round.step(tick, idle);
    for (const train of round.trains) {
      if (seen.has(train.id)) continue;
      seen.add(train.id);
      arrivals.push(round.seconds);
    }
  }
  assert.equal(arrivals.length, 3);
  assert.ok(Math.abs(arrivals[0] - 3.2 / 1.5) <= tick + 1e-9);
  assert.ok(Math.abs(arrivals[1] - arrivals[0] - 3.9 / 1.5) <= tick + 1e-9);
  assert.ok(Math.abs(arrivals[2] - arrivals[1] - 3.9 / 1.5) <= tick + 1e-9);
});

test('deadly fruit costs a life through a shield and train recovery', () => {
  const round = new Round(WIDE_FIELD);
  collect(round, 'citrus');
  collect(round, 'citrus');
  collect(round, 'shield');
  round.trainRecovery = 1;
  assert.equal(collect(round, 'deadly')[0].kind, 'deadly');
  assert.equal(round.lives, 2);
  assert.equal(round.shielded, true);
  assert.deepEqual([round.globalStreak, round.localStreak, round.localFlavor], [0, 0, null]);
  assert.deepEqual([round.bestGlobalStreak, round.bestLocalStreak], [2, 2]);
  collect(round, 'deadly');
  assert.deepEqual(collect(round, 'deadly').map(({ kind }) => kind), ['deadly', 'end']);
  assert.equal(round.lives, 0);
});

test('diagonal movement is normalized and the resized arena keeps the player inside', () => {
  const straight = new Round(WIDE_FIELD);
  const diagonal = new Round(WIDE_FIELD);
  straight.step(tick, { x: 1, y: 0 });
  diagonal.step(tick, { x: 1, y: 1 });
  assert.ok(Math.abs(straight.player.vx - Math.hypot(diagonal.player.vx, diagonal.player.vy)) < 1e-9);

  diagonal.player.x = WIDE_FIELD - 65;
  diagonal.player.radius = 43;
  diagonal.resize(NARROW_FIELD);
  diagonal.step(tick, { x: 1, y: 1 });
  assert.ok(diagonal.player.x + diagonal.player.radius <= NARROW_FIELD);
  assert.ok(diagonal.player.y + diagonal.player.radius <= FIELD_HEIGHT);
});
