import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CUSTOM_WIDTH, newStage, newWave } from '../src/game/campaign.ts';
import { decodeLevelFile } from '../src/game/level-file.ts';
import { FRESH_START } from '../src/game/playtest.ts';
import { PlaytestHistory } from '../src/game/playtest-debug.ts';
import { Round, type PlaytestEntry } from '../src/game/round.ts';
import { compileCampaign } from '../src/game/scene-document.ts';
import { SIMULATION_TICK } from '../src/game/timing.ts';
import { WaveSequence } from '../src/game/wave-sequence.ts';

const neutral = { x: 0, y: 0 };

test('final inspection retains an unfired last-task cue without advancing the run', () => {
  const stage = newStage(1);
  const [wave] = stage.waves;
  wave.amount = 1;
  wave.zones = [{ id: 'dock', name: 'Dock', point: stage.start, radius: 50 }];
  wave.tasks = [{ id: 'hold', kind: 'hold', name: 'Hold dock', zoneId: 'dock', amount: 1, deadline: 2, point: null }];
  wave.spawns = [{ kind: 'shield', at: 0, point: stage.start, afterTask: 'hold' }];
  const history = new PlaytestHistory();
  const round = new Round(CUSTOM_WIDTH, () => 0, [stage], undefined, FRESH_START, history);
  const plain = new Round(CUSTOM_WIDTH, () => 0, [stage], undefined, FRESH_START);
  for (let i = 0; i < 60; i++) assert.deepEqual(round.step(SIMULATION_TICK, neutral), plain.step(SIMULATION_TICK, neutral));
  const final = round.inspect(0, 10)!;
  assert.equal(final.tick, 60);
  assert.equal(final.phase, 'ended');
  assert.equal(final.cleared, true);
  assert.equal(final.sequence.scheduled.rows[0].afterTask, 'hold');
  assert.equal(final.sequence.scheduled.rows[0].due, final.seconds);
  assert.equal(final.pickups.total, 0);
  assert.ok(history.live.latest(0, 50).some(({ message }) => message === 'Wave cleared'));
  assert.ok(!history.live.latest(0, 50).some(({ message }) => /Shield.*spawned/.test(message)));
  assert.deepEqual(round.step(SIMULATION_TICK, neutral), []);
  assert.deepEqual(round.inspect(0, 10), final);
});

test('a lethal tick ends the active hold and reports the armed timer as stopped', () => {
  const stage = newStage(1);
  const [wave] = stage.waves;
  wave.zones = [{ id: 'dock', name: 'Dock', point: stage.start, radius: 50 }];
  wave.tasks = [{ id: 'hold', kind: 'hold', name: 'Hold dock', zoneId: 'dock', amount: 1, deadline: 2, point: null }];
  wave.gameplay = { rules: [], objects: [
    { id: 'hot', name: 'Hot tray', kind: 'hazard', point: stage.start, size: { width: 32, height: 32 },
      attachment: { script: 'timer', bindings: {} } },
  ], scripts: [{ id: 'timer', name: 'Timer', version: 1, timers: ['clock'], handlers: [
    { on: { event: 'start' }, actions: [{ do: 'timer', name: 'clock', seconds: 1 }] },
  ] }] };
  const round = new Round(CUSTOM_WIDTH, () => 0, [stage], undefined, { ...FRESH_START, lives: 1 }, new PlaytestHistory());
  round.step(SIMULATION_TICK, neutral);
  const final = round.inspect(0, 10)!;
  assert.equal(final.phase, 'ended');
  assert.equal(final.zones.rows[0].entered, true);
  assert.equal(final.zones.rows[0].active, false);
  assert.equal(final.sequence.task?.id, 'hold');
  assert.match(final.objective, /Hold Dock for 0\.98s · 1\.98s left at run end$/);
  assert.deepEqual(final.gameplay?.items[0].timers, [{ name: 'clock', remaining: 1, status: 'stopped' }]);
});

test('the HUD describes a delayed retry separately from the new survival timer', () => {
  const stage = newStage(1);
  const [wave] = stage.waves;
  wave.amount = 5;
  wave.bossRest = 2;
  wave.tasks = [{ id: 'reach', name: 'Reach the beacon', kind: 'reach', point: { x: 0, y: 0 }, amount: 1, deadline: 1 }];
  const round = new Round(CUSTOM_WIDTH, () => 0, [stage], undefined, FRESH_START, new PlaytestHistory());
  for (let tick = 0; tick < 60; tick++) round.step(SIMULATION_TICK, neutral);
  const waiting = round.inspect(0, 10)!;
  assert.equal(waiting.phase, 'waiting');
  assert.equal(waiting.attempt, 2);
  assert.match(waiting.objective, /Restart in 2s$/);
  assert.equal(waiting.sequence.task?.elapsed, 0);
  assert.equal(waiting.sequence.task?.deadline, 1);
});

function example(name: string) {
  const file = decodeLevelFile(readFileSync(new URL(`../examples/${name}.json`, import.meta.url), 'utf8'));
  const { campaign, issue } = compileCampaign(file.campaign, file);
  assert.equal(issue, '');
  return { campaign, start: FRESH_START, scope: 'wave', setupName: 'Fresh start' } as const;
}

test('the Inspector uses one precise task deadline and leaves the HUD rounded', () => {
  const run = example('loading-bay');
  const round = new Round(CUSTOM_WIDTH, () => 0, run.campaign, undefined, run.start, new PlaytestHistory());
  for (let tick = 0; tick < 30; tick++) round.step(SIMULATION_TICK, neutral);
  assert.match(round.objective, /Secure the cargo · Hold Loading bay for 3s · 8s left$/);
  assert.match(round.inspect(0, 10)?.objective ?? '', /Secure the cargo · Hold Loading bay for 3\.00s · 7\.50s left$/);
});

test('Patrol Crossing preserves the original trace and exposes command-to-world ticks and linked IDs', () => {
  const run = example('patrol-crossing');
  const records: PlaytestEntry[] = [];
  const history = new PlaytestHistory();
  const plain = new Round(CUSTOM_WIDTH, () => 0, run.campaign, (entry) => records.push(entry));
  const observed = new Round(CUSTOM_WIDTH, () => 0, run.campaign, undefined, run.start, history);
  for (let tick = 0; tick < 400 && !plain.ended; tick++) {
    const input = tick < 18 ? { x: 0, y: -1 } : tick < 50 ? { x: 0, y: 1 } : neutral;
    assert.deepEqual(observed.step(SIMULATION_TICK, input), plain.step(SIMULATION_TICK, input));
    assert.deepEqual(observed.player, plain.player);
    assert.deepEqual([...observed.gameplayObjects], [...plain.gameplayObjects]);
  }
  assert.equal(observed.campaignCleared, true);
  const summary = history.summary(run);
  assert.deepEqual(summary.entries.map(({ stage, wave, seconds, message }) => ({ stage, wave, seconds, message })), records);
  const doors = history.live.latest(0, 500).filter((entry) => entry.detail?.kind === 'door');
  const queued = doors.filter((entry) => entry.detail.phase === 'queued');
  assert.equal(queued.length, 2);
  assert.equal(new Set(queued.map((entry) => entry.detail.target)).size, 2);
  for (const entry of queued) {
    const change = doors.find((candidate) => candidate.detail.target === entry.detail.target
      && candidate.detail.phase === 'changed' && candidate.detail.open);
    assert.equal(entry.tick, 46);
    assert.equal(change?.tick, 47);
    assert.equal(change?.detail.request.tick, entry.tick);
    assert.equal(change?.detail.request.id, entry.id);
  }
});

test('retirement cancels the deferred close and the unconsumed contrary command', () => {
  const stage = newStage(1);
  const wave = stage.waves[0];
  wave.goal = 'scripted';
  wave.gameplay = {
    objective: 'done',
    objects: [
      { id: 'gate', kind: 'door', name: 'Gate', active: false, point: stage.start, size: { width: 60, height: 30 } },
      { id: 'done', kind: 'objective', name: 'Done', attachment: { script: 'end', bindings: {} } },
    ],
    rules: [{ id: 'close', name: 'Close', on: { event: 'start' }, actions: [{ do: 'open', target: 'gate', value: false }] }],
    scripts: [{ id: 'end', name: 'End', version: 1, timers: ['wait'], handlers: [
      { on: { event: 'start' }, actions: [{ do: 'timer', name: 'wait', seconds: SIMULATION_TICK }] },
      { on: { event: 'timer', name: 'wait' }, actions: [
        { do: 'open', target: 'gate', value: true }, { do: 'complete', target: '$self' },
      ] },
    ] }],
  };
  const history = new PlaytestHistory();
  const round = new Round(CUSTOM_WIDTH, () => 0, [stage], undefined, FRESH_START, history);
  round.step(SIMULATION_TICK, neutral);
  assert.equal(round.inspect(0, 2)?.gameplay?.items[0].queued, false);
  assert.deepEqual(round.step(SIMULATION_TICK, neutral), [{ kind: 'campaign-clear' }]);
  const cancelled = history.live.latest(0, 50).filter((entry) => entry.detail?.kind === 'door' && entry.detail.phase === 'cancelled');
  assert.deepEqual(cancelled.map((entry) => entry.detail.request.tick), [2, 1]);
  assert.ok(cancelled.every((entry) => entry.attempt === 1 && entry.tick === 2));
  assert.equal(round.inspect(0, 2)?.gameplay?.items[0].open, true);
  assert.deepEqual(round.step(SIMULATION_TICK, neutral), []);
});

test('leaving or restarting an active playtest retires both door requests before the next launch', () => {
  const stage = newStage(1);
  const wave = stage.waves[0];
  wave.gameplay = {
    objects: [{ id: 'gate', kind: 'door', name: 'Gate', active: false, point: stage.start,
      size: { width: 60, height: 30 }, attachment: { script: 'gate-requests', bindings: {} } }],
    rules: [],
    scripts: [{ id: 'gate-requests', name: 'Gate requests', version: 1, timers: ['wait'], handlers: [
      { on: { event: 'start' }, actions: [
        { do: 'open', target: '$self', value: false }, { do: 'timer', name: 'wait', seconds: SIMULATION_TICK },
      ] },
      { on: { event: 'timer', name: 'wait' }, actions: [{ do: 'open', target: '$self', value: true }] },
    ] }],
  };
  const run = { campaign: [stage], start: FRESH_START, setupName: 'Fresh start', scope: 'wave' } as const;

  for (const reason of ['playtest restarted', 'returned to editor']) {
    const history = new PlaytestHistory();
    const round = new Round(CUSTOM_WIDTH, () => 0, run.campaign, undefined, run.start, history);
    round.step(SIMULATION_TICK, neutral);
    round.step(SIMULATION_TICK, neutral);
    const gate = round.inspect(0, 1)?.gameplay?.items[0];
    assert.equal(gate?.queued, true);
    assert.equal(gate?.checked, true);
    assert.equal(gate?.open, true);
    assert.equal(gate?.desiredOpen, false);
    const entries = history.live.latest(0, 50);
    const requests = entries.filter(({ detail }) => detail?.kind === 'door' && detail.phase === 'queued');
    assert.deepEqual(requests.map(({ tick }) => tick), [1, 2]);
    const before = history.summary(run);
    round.retireDebug(reason);
    const retired = history.live.latest(0, 50);
    const cancelled = retired.filter(({ detail }) => detail?.kind === 'door' && detail.phase === 'cancelled');
    assert.deepEqual(cancelled.map(({ detail }) => detail?.kind === 'door' && detail.request?.id),
      [requests[1].id, requests[0].id]);
    assert.ok(cancelled.every(({ tick, attempt }) => tick === 2 && attempt === 1));
    assert.equal(retired.at(-1)?.detail?.kind, 'attempt');
    assert.equal(retired.at(-1)?.message, reason);
    round.retireDebug(reason);
    assert.deepEqual(history.live.latest(0, 50), retired);
    assert.deepEqual(history.summary(run), before);

    const nextHistory = new PlaytestHistory();
    const next = new Round(CUSTOM_WIDTH, () => 0, run.campaign, undefined, run.start, nextHistory);
    assert.equal(next.inspect(0, 1)?.tick, 0);
    assert.equal(next.inspect(0, 1)?.gameplay?.items[0].queued, undefined);
    assert.deepEqual(nextHistory.live.latest(0, 50).map(({ id, tick, message }) => ({ id, tick, message })),
      [{ id: 1, tick: 0, message: 'Attempt ready' }]);
  }
});

test('diagnostics cannot evict the returned editor log and a delayed close retains its origin', () => {
  const stage = newStage(1);
  const wave = stage.waves[0];
  wave.amount = 60;
  wave.gameplay = {
    objects: [{ id: 'gate', kind: 'door', name: 'Gate', active: false, point: stage.start, size: { width: 60, height: 30 } }],
    scripts: [], rules: [{ id: 'close', name: 'Close', on: { event: 'tick' }, actions: [{ do: 'open', target: 'gate', value: false }] }],
  };
  const campaign = [stage];
  const history = new PlaytestHistory();
  const round = new Round(CUSTOM_WIDTH, () => 0, campaign, undefined, FRESH_START, history);
  round.step(SIMULATION_TICK, neutral);
  const origin = history.live.latest(0, 10).find((entry) => entry.detail?.kind === 'door' && entry.detail.phase === 'queued');
  assert.ok(origin);
  for (let tick = 1; tick < 520; tick++) round.step(SIMULATION_TICK, neutral);
  assert.equal(history.live.size, 500);
  assert.ok(history.live.first! > 3);
  assert.ok(history.live.latest(0, 5).every((entry) => entry.tick > 510));
  round.player.x += 150;
  round.step(SIMULATION_TICK, neutral);
  const change = history.live.latest(0, 10).find((entry) => entry.detail?.kind === 'door' && entry.detail.phase === 'changed');
  assert.equal(change?.detail.request.tick, 1);
  assert.equal(change?.detail.request.id, origin.id);
  assert.ok(origin.id < history.live.first!);
  assert.deepEqual(history.summary({ campaign, start: FRESH_START, scope: 'wave', setupName: 'Fresh' }).entries
    .map(({ message }) => message), ['Wave started', 'Gate closed']);
});

test('actor inspection pages pickups and trains together without duplicating or skipping rows', () => {
  const stage = newStage(1);
  const point = { x: 0.2, y: 0.1 };
  const wave = stage.waves[0];
  for (let index = 0; index < 30; index++) wave.spawns.push({ kind: 'bao', at: 0, point });
  for (let index = 0; index < 10; index++) wave.spawns.push({ kind: 'train', at: 0, point, direction: 'right', warning: 10 });
  const round = new Round(CUSTOM_WIDTH, () => 0, [stage], undefined, FRESH_START, new PlaytestHistory());
  round.step(SIMULATION_TICK, neutral);

  const all = round.inspect(0, 40)!;
  const first = round.inspect(0, 24)!;
  const last = round.inspect(24, 24)!;
  assert.equal(all.pickups.total, 30);
  assert.equal(all.trains.total, 10);
  assert.equal(first.pickups.rows.length, 24);
  assert.equal(first.trains.rows.length, 0);
  assert.equal(last.pickups.rows.length, 6);
  assert.deepEqual([...first.pickups.rows, ...last.pickups.rows], all.pickups.rows);
  assert.deepEqual(last.trains.rows, all.trains.rows);
  const trainsOnly = round.inspect(32, 3)!;
  assert.deepEqual(trainsOnly.pickups.rows, []);
  assert.deepEqual(trainsOnly.trains.rows, all.trains.rows.slice(2, 5));
});

test('scheduler paging distinguishes triggers with the same ID and preserves tie order', () => {
  const wave = newWave(1);
  const point = { x: 0.5, y: 0.5 };
  wave.tasks = [{ kind: 'survive', id: 'both', name: 'Wait', amount: 1 }];
  wave.spawns = [
    { kind: 'bao', point, at: 1, count: 2, every: 1 },
    { kind: 'shield', point, at: 2 },
    { kind: 'citrus', point, at: 0, onZone: 'both' },
    { kind: 'berry', point, at: 0, afterTask: 'both' },
  ];
  const sequence = new WaveSequence(wave);
  sequence.start(0);
  let view = sequence.inspect(0, 0, 10);
  assert.equal(view.byZone.rows[0].trigger, view.byTask.rows[0].trigger);
  assert.equal(view.byZone.rows[0].ordinal, 2);
  assert.equal(view.byTask.rows[0].ordinal, 3);
  view.scheduled.rows[0].due = 50;
  assert.equal(sequence.inspect(0, 0, 1).scheduled.rows[0].due, 1);
  sequence.enterZone('both', 2);
  assert.equal(sequence.inspect(2, 0, 10).byZone.total, 0);
  assert.equal(sequence.inspect(2, 0, 10).byTask.total, 1);
  const dispatched: string[] = [];
  sequence.spawnReady(2, (spawn) => dispatched.push(spawn.kind));
  assert.deepEqual(dispatched, ['bao', 'bao', 'shield', 'citrus']);
  sequence.update(2, 0, 0, false);
  sequence.start(3, true);
  view = sequence.inspect(2, 0, 10);
  assert.deepEqual(view.completed, ['both']);
  assert.equal(view.byTask.total, 0);
  assert.equal(view.byZone.total, 1);
  assert.equal(view.scheduled.rows[0].kind, 'berry');
});

test('zone cues and scripts receive the same entry on the first active restart tick', () => {
  const stage = newStage(1);
  const [wave] = stage.waves;
  wave.bossRest = 0.1;
  wave.tasks = [{ id: 'reach', name: 'Reach far', kind: 'reach', deadline: 0.05, point: { x: 0.1, y: 0.1 }, amount: 1 }];
  wave.zones = [{ id: 'early', name: 'Early zone', point: stage.start, radius: 50 }];
  wave.spawns = [{ kind: 'shield', point: { x: 0.2, y: 0.2 }, at: 0, onZone: 'early' }];
  wave.gameplay = {
    objects: [{ kind: 'controller', id: 'control', name: 'Controller', attachment: { script: 'timers', bindings: {} } }],
    scripts: [{ id: 'timers', name: 'Timers', version: 1, timers: ['zone'], handlers: [
      { on: { event: 'entered', target: 'early' }, actions: [{ do: 'timer', name: 'zone', seconds: 1 }] },
    ] }],
    rules: [],
  };
  const history = new PlaytestHistory();
  const round = new Round(CUSTOM_WIDTH, () => 0, [stage], undefined, FRESH_START, history);
  const unobserved = new Round(CUSTOM_WIDTH, () => 0, [stage], undefined, FRESH_START);
  const step = () => assert.deepEqual(round.step(SIMULATION_TICK, neutral), unobserved.step(SIMULATION_TICK, neutral));
  for (let tick = 0; tick < 8; tick++) step();
  const waiting = round.inspect(0, 10)!;
  assert.equal(waiting.phase, 'waiting');
  assert.equal(waiting.zones.rows[0].entered, false);
  assert.equal(waiting.gameplay?.items[0].timers[0].status, 'unarmed');
  step();
  const entering = round.inspect(0, 10)!;
  assert.equal(entering.tick, 9);
  assert.equal(entering.attempt, 2);
  assert.equal(entering.zones.rows[0].entered, true);
  assert.equal(entering.pickups.total, 1);
  assert.equal(entering.phase, 'active');
  assert.equal(entering.gameplay?.sampled, true);
  assert.deepEqual(entering.gameplay?.items[0].timers[0], { name: 'zone', status: 'running', remaining: 1 });
  step();
  const sampled = round.inspect(0, 10)!;
  assert.deepEqual(sampled.gameplay?.items[0].timers[0], { name: 'zone', status: 'running', remaining: 1 - SIMULATION_TICK });
  assert.equal(history.live.latest(0, 50).filter(({ attempt, message }) => attempt === 2 && message === 'Zone entered: Early zone').length, 1);
});

test('a failed sample keeps the plate observation and publishes no uncommitted door request', () => {
  const stage = newStage(1);
  stage.waves[0].gameplay = {
    objects: [
      { kind: 'plate', id: 'plate', name: 'Plate', point: stage.start, size: { width: 48, height: 36 } },
      { kind: 'door', id: 'gate', name: 'Gate', point: { x: 0.75, y: 0.75 }, size: { width: 48, height: 36 } },
    ],
    scripts: [],
    rules: [
      { id: 'open', name: 'Open', on: { event: 'pressed', target: 'plate' }, actions: [{ do: 'open', target: 'gate', value: true }] },
      { id: 'fail', name: 'Fail', when: { op: 'eq', left: { op: 'divide', left: 1, right: 0 }, right: 0 }, actions: [] },
    ],
  };
  const history = new PlaytestHistory();
  const round = new Round(CUSTOM_WIDTH, () => 0, [stage], undefined, FRESH_START, history);
  assert.deepEqual(round.step(SIMULATION_TICK, neutral), [{ kind: 'end' }]);
  const rows = history.live.latest(0, 10);
  assert.equal(rows.find((entry) => entry.detail?.kind === 'plate')?.tick, 1);
  assert.ok(!rows.some((entry) => entry.detail?.kind === 'door' && entry.detail.phase === 'queued'));
  assert.match(round.inspect(0, 10)?.fault ?? '', /Fail: Arithmetic/);
  assert.equal(round.inspect(0, 10)?.gameplay?.items[0].pressed, true);
});
