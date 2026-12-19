import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { CUSTOM_WIDTH, newStage, newWave, validateCampaign } from '../src/game/campaign.ts';
import { decodeLevelFile } from '../src/game/level-file.ts';
import { Round, type PlaytestEntry, type Point } from '../src/game/round.ts';
import { FRESH_START } from '../src/game/playtest.ts';
import { STARTER_CAMPAIGN } from '../src/game/starter-campaign.ts';
import { SIMULATION_TICK } from '../src/game/timing.ts';

const idle = { x: 0, y: 0 };

test('the bundled campaign has a playable route through all three stages', () => {
  const { campaign } = decodeLevelFile(JSON.stringify(STARTER_CAMPAIGN));
  assert.equal(validateCampaign(campaign), '');
  const round = new Round(CUSTOM_WIDTH, Math.random, campaign);
  function move(seconds: number, input: Point, until = () => false): void {
    for (let tick = 0; tick < Math.round(seconds / SIMULATION_TICK) && !round.ended && !until(); tick++) {
      round.step(SIMULATION_TICK, input);
    }
  }

  move(2, { x: 1, y: 0 }, () => round.stagesCleared === 1);
  assert.match(round.objective, /^Rail Crossing/);
  assert.equal(round.score, 300);
  move(0.30, { x: -1, y: -1 });
  move(14, idle, () => round.stagesCleared === 2);
  assert.match(round.objective, /^Signal House.*Reach the beacon/);
  assert.equal(round.lives, 3);

  move(0.44, { x: 0, y: -1 });
  move(1.02, { x: 1, y: 0 });
  move(5, idle, () => round.objective.includes('Hits 1/2'));
  assert.match(round.objective, /Hits 1\/2/);
  move(0.27, { x: 0, y: -1 });
  move(7, idle, () => round.switchOpen);
  move(0.28, { x: 0, y: 1 });
  assert.equal(round.campaignCleared, true);
  assert.equal(round.stagesCleared, campaign.length);
});

test('losing on a campaign stage counts only cleared stages and a new run begins fresh', () => {
  const round = new Round(CUSTOM_WIDTH, Math.random, STARTER_CAMPAIGN);
  for (let tick = 0; tick < 120 && round.stagesCleared < 1; tick++) round.step(SIMULATION_TICK, { x: 1, y: 0 });
  for (let tick = 0; tick < 14 / SIMULATION_TICK && !round.ended; tick++) round.step(SIMULATION_TICK, idle);
  assert.equal(round.lives, 0);
  assert.equal(round.campaignCleared, false);
  assert.equal(round.stagesCleared, 1);
  const retry = new Round(CUSTOM_WIDTH, Math.random, STARTER_CAMPAIGN);
  assert.match(retry.objective, /^Market Gate.*Snacks 0\/3/);
  assert.deepEqual([retry.stagesCleared, retry.lives, retry.score, retry.seconds], [0, 3, 0, 0]);
});

test('a saved playtest start applies player state and recreates the same run with the same inputs', () => {
  const stage = newStage(1);
  const wave = stage.waves[0];
  Object.assign(wave, { goal: 'collect', amount: 1 });
  wave.spawns = [{ kind: 'bao', at: 0, point: stage.start }];
  const start = { ...FRESH_START, level: 5, lives: 2, progress: 1450, score: 1234, slowdown: 25 };
  const noRandom = () => { throw new Error('Authored playtests must use their scripted events'); };
  const first = new Round(CUSTOM_WIDTH, noRandom, [stage], undefined, start);
  const retry = new Round(CUSTOM_WIDTH, noRandom, [stage], undefined, start);
  assert.deepEqual([first.level, first.lives, first.levelProgressHundredths, first.score, first.peakScore], [5, 2, 1450, 1234, 1234]);
  const noSlowdown = new Round(CUSTOM_WIDTH, noRandom, [stage], undefined, { ...start, slowdown: 0 });
  for (const input of [{ x: 1, y: 0 }, { x: -1, y: 0 }, idle]) {
    noSlowdown.step(1 / 60, input);
    assert.deepEqual(first.step(1 / 60, input), retry.step(1 / 60, input));
    assert.deepEqual(first.player, retry.player);
    if (input.x === 1) assert.ok(first.player.x < noSlowdown.player.x);
  }
  assert.deepEqual(first.step(0.25, idle), retry.step(0.25, idle));
  assert.equal(first.campaignCleared, true);
  assert.equal(first.level, 6);
  assert.equal(start.progress, 1450);
});

test('authored waves spawn on their timeline and carry the score into the next stage', () => {
  const opening = newStage(1);
  opening.waves.push({
    ...newWave(2), goal: 'collect', amount: 1,
    spawns: [{ kind: 'bao', point: opening.start, at: 0.5 }],
  });
  const final = { ...newStage(2), start: { x: 0.25, y: 0.25 } };
  assert.equal(validateCampaign([opening, final]), '');

  const round = new Round(CUSTOM_WIDTH, Math.random, [opening, final]);
  assert.equal(round.tokens.length, 0);
  round.step(10, idle);
  assert.match(round.objective, /Wave 2.*Snacks 0\/1/);
  round.step(0.25, idle);
  assert.equal(round.tokens.length, 0);
  round.step(0.25, idle);
  assert.equal(round.score, 100);
  assert.ok(round.player.x < CUSTOM_WIDTH / 2);
  assert.match(round.objective, /Stage 2.*Wave 1/);
  assert.equal(round.step(10, idle).at(-1)?.kind, 'campaign-clear');
  assert.equal(round.lives, 3);
});

test('boss switch opens after the scripted train exits and requires a new touch for each hit', () => {
  const stage = newStage(1);
  stage.waves[0] = {
    ...newWave(1), goal: 'boss', amount: 2, window: 3, target: stage.start,
    spawns: [{ kind: 'train', point: { x: 0.5, y: 0 }, at: 0.5, warning: 1, direction: 'left' }],
  };
  const round = new Round(CUSTOM_WIDTH, Math.random, [stage]);
  const ticks = (count: number) => {
    for (let i = 0; i < count; i++) round.step(1 / 60, idle);
  };
  ticks(30);
  assert.equal(round.trains[0]?.direction, -1);
  assert.equal(round.switchOpen, false);
  ticks(340);
  assert.match(round.objective, /Hits 1\/2/);
  ticks(360);
  assert.equal(round.switchOpen, true);
  assert.match(round.objective, /Step off the switch/);
  assert.equal(round.ended, false);
  const target = round.bossSwitch!;
  round.player.x = target.x + 80;
  round.step(1 / 60, idle);
  round.player.x = target.x;
  assert.equal(round.step(1 / 60, idle).at(-1)?.kind, 'campaign-clear');
});

test('placed walls stop the player along the movement axis', () => {
  const stage = newStage(1);
  stage.start.x = 0.25;
  stage.walls = [{ x: 0.5, y: 0.5 }];
  const round = new Round(CUSTOM_WIDTH, Math.random, [stage]);
  for (let tick = 0; tick < 100; tick++) round.step(1 / 60, { x: 1, y: 0 });
  assert.equal(round.player.x, CUSTOM_WIDTH / 2 - 27 - round.playerRadius);
});

test('campaign validation flags goals that need more placed objects', () => {
  const stage = newStage(1);
  stage.waves[0].goal = 'boss';
  assert.match(validateCampaign([stage]), /needs a boss switch/);
  stage.waves[0].goal = 'collect';
  assert.match(validateCampaign([stage]), /needs at least 10 fresh snacks/);
});

test('ordered boss tasks unlock repeated timed cues and a delayed vulnerability window', () => {
  const stage = newStage(1);
  const wave = stage.waves[0];
  Object.assign(wave, { goal: 'boss', target: { x: 0.75, y: 0.5 }, amount: 1, bossDelay: 0.5 });
  wave.tasks = [
    { id: 'signal', name: 'Activate signal', kind: 'reach', point: stage.start, amount: 1, deadline: 0 },
    { id: 'pursuit', name: 'Escape pursuit', kind: 'dodge', point: null, amount: 2, deadline: 0 },
  ];
  wave.spawns = [{
    kind: 'train', point: { x: 0.5, y: 0 }, afterTask: 'signal', at: 0.2, count: 2, every: 0.4,
    speed: 900, warning: 0.1, direction: 'right',
  }];
  const round = new Round(CUSTOM_WIDTH, Math.random, [stage]);
  assert.equal(validateCampaign([stage]), '');
  assert.equal(round.step(0.1, idle).at(-1)?.kind, 'task-complete');
  round.step(0.1, idle);
  assert.equal(round.trains.length, 0);
  round.step(0.1, idle);
  assert.equal(round.trains.length, 1);
  assert.equal(round.trains[0].speed, 900);
  for (let tick = 0; tick < 4; tick++) round.step(0.1, idle);
  assert.equal(round.trains.length, 2);
  while (!round.objective.includes('Switch opens in')) {
    assert.ok(round.seconds < 3, round.objective);
    round.step(0.1, idle);
  }
  assert.equal(round.switchOpen, false);
  round.player.x = round.bossSwitch!.x;
  for (let tick = 0; tick < 6; tick++) round.step(0.1, idle);
  assert.equal(round.campaignCleared, true);
});

test('expired mini-tasks restart their timeline and clear pickups from the failed attempt', () => {
  const stage = newStage(1);
  const wave = stage.waves[0];
  wave.tasks = [{ id: 'beacon', name: 'Reach the light', kind: 'reach', point: { x: 1, y: 1 }, amount: 1, deadline: 1 }];
  wave.spawns = [{ kind: 'berry', point: { x: 0, y: 0 }, at: 0.3 }];
  const round = new Round(CUSTOM_WIDTH, Math.random, [stage]);
  round.step(0.3, idle);
  assert.equal(round.tokens.length, 1);
  assert.equal(round.step(0.7, idle).at(-1)?.kind, 'task-restart');
  assert.equal(round.tokens.length, 0);
  round.step(0.3, idle);
  assert.equal(round.tokens.length, 1);
});

test('authored power-ups apply their configured duration and magnitude', () => {
  const stage = newStage(1);
  stage.waves[0].spawns = [{
    kind: 'powerup', point: stage.start, at: 0,
    power: { label: 'Overdrive', effect: 'haste', duration: 2, strength: 80 },
  }];
  const powered = new Round(CUSTOM_WIDTH, Math.random, [stage]);
  const normal = new Round(CUSTOM_WIDTH, Math.random, [newStage(1)]);
  assert.deepEqual(powered.step(0.25, idle), [{ kind: 'powerup', label: 'Overdrive' }]);
  normal.step(0.25, idle);
  powered.step(0.1, { x: 1, y: 0 });
  normal.step(0.1, { x: 1, y: 0 });
  assert.ok(powered.player.x > normal.player.x);
  assert.match(powered.activePowers, /Speed boost/);
  powered.step(2, idle);
  assert.equal(powered.activePowers, '');
});

test('a task cannot depend on snacks triggered by its own completion', () => {
  const stage = newStage(1);
  const wave = stage.waves[0];
  wave.tasks = [{ id: 'snacks', name: 'Find supplies', kind: 'collect', point: null, amount: 1, deadline: 0 }];
  wave.spawns = [{ kind: 'bao', point: stage.start, at: 0, afterTask: 'snacks' }];
  assert.match(validateCampaign([stage]), /Schedule at least 1 fresh snacks by the end of Find supplies/);
  wave.spawns[0].afterTask = 'missing';
  assert.match(validateCampaign([stage]), /linked to a removed task/);
});

test('timing validation accounts for repeats, deadlines and task-relative triggers', () => {
  const stage = newStage(1);
  const wave = stage.waves[0];
  wave.tasks = [
    { id: 'wait', name: 'Wait for service', kind: 'survive', amount: 4, deadline: 0, point: null },
    { id: 'eat', name: 'Lunch break', kind: 'collect', amount: 2, deadline: 2, point: null },
  ];
  wave.spawns = [{ kind: 'bao', point: stage.start, afterTask: 'wait', at: 1, count: 2, every: 4 }];
  assert.match(validateCampaign([stage]), /Lunch break.*timing.*2s deadline/i);
  wave.spawns[0].every = 0.5;
  assert.equal(validateCampaign([stage]), '');
  wave.spawns = [{ kind: 'bao', point: stage.start, at: 0, count: 2, every: 1, lifetime: 1 }];
  assert.match(validateCampaign([stage]), /Lunch break.*timing/i);
  wave.spawns[0].lifetime = 0;
  assert.equal(validateCampaign([stage]), '');
});

test('timing validation catches a late first pickup and a warning that outlasts a dodge deadline', () => {
  const stage = newStage(1);
  const wave = stage.waves[0];
  wave.tasks = [{ id: 'eat', name: 'Lunch break', kind: 'collect', amount: 1, deadline: 2, point: null }];
  wave.spawns = [{ kind: 'bao', point: stage.start, at: 5 }];
  assert.match(validateCampaign([stage]), /Lunch break.*timing.*2s deadline/i);
  wave.spawns[0].at = 1;
  assert.equal(validateCampaign([stage]), '');
  wave.tasks[0].kind = 'dodge';
  wave.spawns = [{ kind: 'train', point: stage.start, at: 0, direction: 'left', warning: 3 }];
  assert.match(validateCampaign([stage]), /Lunch break.*timing.*2s deadline/i);
  wave.tasks[0].deadline = 0;
  assert.equal(validateCampaign([stage]), '');
});

test('timed snacks must outlast the first collectible simulation tick', () => {
  const stage = newStage(1);
  const wave = stage.waves[0];
  wave.goal = 'collect';
  wave.amount = 1;

  for (const lifetime of [0.245, 0.25, 0.26]) {
    const collectible = lifetime > 0.25;
    wave.spawns = [{ kind: 'bao', point: stage.start, at: 0, lifetime }];
    const round = new Round(CUSTOM_WIDTH, Math.random, [stage]);
    for (let tick = 0; tick < 60 && !round.ended; tick++) round.step(SIMULATION_TICK, idle);
    assert.equal(round.campaignCleared, collectible, `runtime for ${lifetime}s`);
    assert.equal(validateCampaign([stage]) === '', collectible, `validation for ${lifetime}s`);
  }
});

test('playtest log records the order of task, pickup, train and boss events without changing the run', () => {
  const stage = newStage(1);
  const wave = stage.waves[0];
  Object.assign(wave, { goal: 'boss', amount: 1, target: stage.start, bossDelay: 0.25 });
  wave.tasks = [{ id: 'signal', name: 'Signal', kind: 'reach', amount: 1, deadline: 0, point: stage.start }];
  wave.spawns = [
    { kind: 'bao', point: stage.start, at: 0, lifetime: 0.1 },
    { kind: 'train', point: { x: 0, y: 0 }, afterTask: 'signal', at: 0, direction: 'right', warning: 0.2, speed: 900 },
  ];
  const entries: PlaytestEntry[] = [];
  const logged = new Round(CUSTOM_WIDTH, () => 0.5, [stage], (entry) => entries.push(entry));
  const normal = new Round(CUSTOM_WIDTH, () => 0.5, [stage]);
  for (let tick = 0; tick < 180 && !logged.ended; tick++) {
    assert.deepEqual(logged.step(1 / 60, idle), normal.step(1 / 60, idle));
  }
  assert.equal(logged.campaignCleared, true);
  assert.deepEqual(entries.map(({ message }) => message), [
    'Wave started', 'Task started: Signal', 'Bao #1 spawned', 'Task completed: Signal',
    'Train #2 → warning started', 'Bao #1 expired', 'Train #2 → warning ended',
    'Train #2 → exited without contact', 'Boss switch opened', 'Boss switch hit (1/1)', 'Wave cleared',
  ]);
  assert.ok(entries.every(({ stage, wave }, index) => stage === 'Stage 1' && wave === 'Wave 1'
    && (index === 0 || entries[index - 1].seconds <= entries[index].seconds)));
});

test('playtest log distinguishes a task timeout from a missed boss switch window', () => {
  const stage = newStage(1);
  const wave = stage.waves[0];
  Object.assign(wave, { goal: 'boss', amount: 1, target: { x: 1, y: 1 }, window: 1, bossRest: 0.5 });
  wave.tasks = [{ id: 'signal', name: 'Signal', kind: 'reach', amount: 1, deadline: 1, point: { x: 0, y: 0 } }];
  const entries: PlaytestEntry[] = [];
  const round = new Round(CUSTOM_WIDTH, () => 0.5, [stage], (entry) => entries.push(entry));
  for (let tick = 0; tick < 91; tick++) round.step(1 / 60, idle);
  assert.deepEqual(entries.map(({ message }) => message), [
    'Wave started', 'Task started: Signal', 'Task timed out: Signal', 'Boss attack restarted', 'Task started: Signal',
  ]);
  const beacon = round.taskBeacon;
  assert.ok(beacon);
  Object.assign(round.player, beacon);
  for (let tick = 0; tick < 95; tick++) round.step(1 / 60, idle);
  assert.deepEqual(entries.slice(5).map(({ message }) => message), [
    'Task completed: Signal', 'Boss switch opened', 'Boss switch window expired', 'Boss attack restarted', 'Task started: Signal',
    'Task completed: Signal', 'Boss switch opened',
  ]);
});

test('slow power reduces train speed for its duration and extra life respects the life cap', () => {
  const stage = newStage(1);
  const wave = stage.waves[0];
  wave.spawns = [
    { kind: 'train', point: { x: 0, y: 0 }, at: 0, warning: 0, direction: 'right', speed: 200 },
    { kind: 'powerup', point: stage.start, at: 0, power: { label: 'Slow', effect: 'slow', duration: 1, strength: 50 } },
    { kind: 'powerup', point: stage.start, at: 0, power: { label: 'Life', effect: 'heal', duration: 0, strength: 0 } },
    { kind: 'powerup', point: stage.start, at: 0, power: { label: 'Life', effect: 'heal', duration: 0, strength: 0 } },
  ];
  const round = new Round(CUSTOM_WIDTH, Math.random, [stage]);
  round.lives = 2;
  round.step(0.25, idle);
  assert.equal(round.lives, 3);
  const position = round.trains[0].x;
  round.step(0.5, idle);
  assert.equal(round.trains[0].x - position, 50);
  const slowed = round.trains[0].x;
  round.step(0.5, idle);
  assert.equal(round.trains[0].x - slowed, 100);
});
