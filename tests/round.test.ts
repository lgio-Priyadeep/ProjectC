import assert from 'node:assert/strict';
import test from 'node:test';
import { FIELD_HEIGHT, FLAVORS, FRUIT_PER_LEVEL, LEVEL_BONUS, LEVEL_STREAK_BONUS, NARROW_FIELD, ROTTEN_PENALTY, Round, SHIELD_DURATION, WIDE_FIELD, type TokenKind } from '../src/game/round.ts';

const tick = 1 / 60;
const idle = { x: 0, y: 0 };

function collect(round: Round, kind: TokenKind) {
  round.tokens.splice(0, round.tokens.length, {
    id: 99, kind, x: round.player.x, y: round.player.y, age: 1, ttl: 10, vx: 0, vy: 0,
  });
  return round.step(tick, idle);
}

let nextTrainId = 1_000;

function addTrain(round: Round, warning = 0) {
  round.trains.unshift({ id: nextTrainId++, horizontal: true, direction: 1, x: round.player.x, y: round.player.y, warning, speed: 0 });
}

test('snacks grow the lunchbox and every third matching snack awards a combo', () => {
  const round = new Round(WIDE_FIELD);
  const startRadius = round.player.radius;
  for (let i = 0; i < 2; i++) collect(round, 'bao');
  const [combo] = collect(round, 'bao');
  assert.equal(round.score, 60);
  assert.equal(round.chain, 3);
  assert.ok(round.player.radius > startRadius);
  assert.ok(combo.kind === 'snack' && combo.combo);

  collect(round, 'berry');
  assert.equal(round.chain, 1);
  assert.equal(round.bestChain, 3);
  const [rotten] = collect(round, 'rotten');
  assert.equal(round.chain, 0);
  assert.equal(round.lives, 3);
  assert.equal(round.score, 70 - ROTTEN_PENALTY);
  assert.equal(round.peakScore, 70);
  assert.equal(round.levelProgress, 2);
  assert.ok(rotten.kind === 'rotten' && rotten.pointsLost === ROTTEN_PENALTY && !rotten.lifeLost);

  round.score = 5;
  const [lowScore] = collect(round, 'rotten');
  assert.equal(round.score, 0);
  assert.ok(lowScore.kind === 'rotten' && lowScore.pointsLost === 5);
});

test('an already-empty level bar loses a life to rotten fruit', () => {
  const round = new Round(WIDE_FIELD);
  collect(round, 'shield');
  collect(round, 'citrus');
  const [drain] = collect(round, 'rotten');
  assert.equal(round.levelProgress, 0);
  assert.equal(round.lives, 3);
  assert.ok(drain.kind === 'rotten' && !drain.lifeLost);

  const [empty] = collect(round, 'rotten');
  assert.ok(empty.kind === 'rotten' && empty.lifeLost);
  assert.equal(round.lives, 2);
  assert.equal(round.shielded, true);
  collect(round, 'rotten');
  assert.deepEqual(collect(round, 'rotten').map(({ kind }) => kind), ['rotten', 'end']);
});

test('eight fresh snacks level up and award the fixed or streak bonus', () => {
  const round = new Round(WIDE_FIELD);
  for (let i = 0; i < FRUIT_PER_LEVEL - 1; i++) collect(round, FLAVORS[i % FLAVORS.length]);
  assert.equal(round.level, 1);
  assert.equal(round.levelProgress, FRUIT_PER_LEVEL - 1);
  const [, fixed] = collect(round, FLAVORS[(FRUIT_PER_LEVEL - 1) % FLAVORS.length]);
  assert.deepEqual(fixed, { kind: 'level-up', level: 2, points: LEVEL_BONUS });
  assert.equal(round.levelProgress, 0);
  assert.equal(round.score, 80 + LEVEL_BONUS);
  assert.equal(round.sizeMultiplier, 1.1);
  assert.equal(round.speedMultiplier, 1.15);
  assert.equal(round.playerRadius, round.player.radius * 1.1);

  let second: ReturnType<typeof collect> = [];
  for (let i = 0; i < FRUIT_PER_LEVEL; i++) second = collect(round, 'bao');
  assert.deepEqual(second.at(-1), { kind: 'level-up', level: 3, points: LEVEL_BONUS + FRUIT_PER_LEVEL * LEVEL_STREAK_BONUS });
  assert.equal(round.sizeMultiplier, 1.1 ** 2);
  assert.equal(round.speedMultiplier, 1.15 ** 2);
  assert.equal(round.peakScore, round.score);
});

test('fresh, rotten, and deadly fruit continue straight through the inner boundary and leave the screen', () => {
  for (const kind of [...FLAVORS, 'rotten', 'deadly'] as const) {
    const round = new Round(WIDE_FIELD);
    round.level = 2;
    const token = { id: 100, kind, x: 44, y: 80, age: 2, ttl: Infinity, vx: -750, vy: -120 };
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
  collect(round, 'shield');
  round.trainRecovery = 1;
  assert.equal(collect(round, 'deadly')[0].kind, 'deadly');
  assert.equal(round.lives, 2);
  assert.equal(round.shielded, true);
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
