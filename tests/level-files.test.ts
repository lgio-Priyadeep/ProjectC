import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { CUSTOM_WIDTH, newStage, POWER_NAMES, validateCampaign, withPowerEffect, type MiniTask, type Spawn } from '../src/game/campaign.ts';
import { decodeLevelFile, encodeLevelFile, newLevelFile } from '../src/game/level-file.ts';
import { capturePattern, instantiatePattern, shiftedDelays } from '../src/game/encounter-pattern.ts';
import { FRESH_START } from '../src/game/playtest.ts';
import { Round } from '../src/game/round.ts';
import { sceneRows } from '../src/game/scene-document.ts';
import { SIMULATION_TICK } from '../src/game/timing.ts';
import { WaveSequence } from '../src/game/wave-sequence.ts';
import { DraftHistory } from '../src/editor-history.ts';

test('a level file round-trips a campaign, task-linked events and the selected starting setup', () => {
  const file = newLevelFile();
  const stage = file.campaign[0];
  const wave = stage.waves[0];
  wave.tasks = [{ id: 'wait', name: 'Wait', kind: 'survive', amount: 3, deadline: 0, point: null }];
  wave.spawns = [{ kind: 'train', direction: 'left', point: stage.start, warning: 0.5, afterTask: 'wait', at: 1, count: 3, every: 2 }];
  file.campaign.push(newStage(2));
  file.setups.push({ id: 'late', name: 'Late campaign', start: { ...FRESH_START, level: 8, lives: 2 } });
  file.selectedSetup = 'late';
  assert.deepEqual(decodeLevelFile(encodeLevelFile(file)), file);
});

test('legacy drafts and unfinished encounters are readable', () => {
  const stage = newStage(1);
  stage.waves[0].goal = 'boss';
  stage.waves[0].spawns = [{ kind: 'bao', point: stage.start, at: 0, afterTask: 'removed' }];
  const raw = JSON.stringify([stage]);
  assert.deepEqual(decodeLevelFile(raw), { ...newLevelFile(), campaign: [stage] });
});

test('switching every imported power effect stays round-trippable and keeps valid custom values', () => {
  const file = newLevelFile();
  const [wave] = file.campaign[0].waves;
  const effects = Object.keys(POWER_NAMES);
  for (const from of effects) {
    const custom = { effect: from, label: 'Custom pickup', color: '#112233',
      duration: from === 'heal' ? 0 : 17.3, strength: from === 'guard' || from === 'heal' ? 0 : 62 };
    for (const to of effects) {
      const power = withPowerEffect(custom, to);
      wave.spawns = [{ at: 0, kind: 'powerup', point: { x: .3, y: .3 }, power }];
      assert.deepEqual(decodeLevelFile(encodeLevelFile(file)).campaign[0].waves[0].spawns[0].power, power);
      assert.equal(power.label, custom.label);
      assert.equal(power.color, custom.color);
      assert.equal(power.duration, custom.duration || (to === 'heal' ? 0 : 5));
      assert.equal(power.strength, custom.strength || (to === 'haste' || to === 'slow' ? 50 : 0));
    }
  }
  assert.equal(withPowerEffect({ effect: 'heal', label: 'Extra life', duration: 0, strength: 0 }, 'slow').label, 'Slow trains');
});

test('pattern capture refuses invalid projected positions and strips source node identity', () => {
  const tasks = [{ kind: 'survive', id: 'same', name: 'Original task', amount: 1, deadline: 0, point: null }];
  const zones = [{ id: 'same', name: 'Original zone', point: { x: .5, y: .5 }, radius: 50 }];
  const first = { kind: 'bao', point: { x: .2, y: .4, nodeId: 'spawn-1' }, at: .5, afterTask: 'same' };
  const second = { kind: 'shield', point: { x: .7, y: .6, nodeId: 'other' }, at: .5, onZone: 'same', count: 2, every: .4 };
  assert.throws(() => capturePattern('pattern', 'Invalid projection', [{ ...first, point: { x: 1.2, y: .4 } }], tasks, zones), /outside the arena/i);
  const pattern = capturePattern('pattern', 'Portable cues', [first, second], tasks, zones);
  assert.deepEqual(pattern.events.map(({ point }) => point), [{ x: .2, y: .4 }, { x: .7, y: .6 }]);
  assert.equal(first.point.nodeId, 'spawn-1');
  // A library saved by an older editor may already carry a source node ID.
  pattern.events[0].point.nodeId = 'spawn-1';
  const file = newLevelFile();
  const [wave] = file.campaign[0].waves;
  wave.tasks = [{ ...tasks[0], id: 'destination' }];
  wave.zones = [{ ...zones[0], id: 'destination' }];
  wave.spawns = [{ kind: 'berry', point: { x: .1, y: .8, nodeId: 'spawn-1' }, at: 0 }];
  const map = new Map([['same', 'destination']]);
  const placed = instantiatePattern(pattern, wave, map, .4, map);
  assert.deepEqual(placed.map(({ at, afterTask, onZone }) => [at, afterTask, onZone]),
    [[.9, 'destination', undefined], [.9, undefined, 'destination']]);
  wave.spawns.push(...placed);
  const reopened = decodeLevelFile(encodeLevelFile(file));
  assert.deepEqual(reopened.campaign[0].waves[0].spawns, wave.spawns);
  const times: { message: string; seconds: number }[] = [];
  const round = new Round(CUSTOM_WIDTH, () => .5, reopened.campaign, (entry) => times.push(entry));
  for (let tick = 0; tick < 120; tick++) round.step(SIMULATION_TICK, { x: 0, y: 0 });
  const tickOf = (match) => times.filter(({ message }) => match.test(message)).map(({ seconds }) => Math.round(seconds / SIMULATION_TICK));
  assert.deepEqual(tickOf(/Shield.*spawned/), [55, 79]);
  assert.deepEqual(tickOf(/Bao.*spawned/), [114]);
});

test('v4 native rows keep their grouping, labels and outer identities across import and export', () => {
  const source = JSON.parse(encodeLevelFile(newLevelFile()));
  const stage = source.campaign[0];
  const wave = stage.waves[0];
  const position = { x: .4, y: .5 };
  stage.layout.nodes[0] = { ...stage.layout.nodes[0], id: 'custom-start', name: 'Side entrance', parent: 'stage-group' };
  stage.layout.nodes.push({ kind: 'folder', id: 'stage-group', name: 'Stage group' },
    { kind: 'wall', id: 'wall-1', name: 'Partition', parent: 'stage-group', wall: { ...position, nodeId: 'stale-wall' } });
  wave.goal = 'boss';
  wave.tasks = [{ id: 'visit', name: 'Visit', kind: 'reach', amount: 1, deadline: 0, point: null }];
  wave.encounter.nodes = [
    { kind: 'folder', id: 'wave-group', name: 'Wave group' },
    { kind: 'target', id: 'custom-target', name: 'Switch', point: position, parent: 'wave-group' },
    { kind: 'beacon', id: 'custom-beacon', name: 'Beacon', point: position, task: 'visit', parent: 'wave-group' },
    { kind: 'zone', id: 'custom-zone', name: 'Zone marker', parent: 'wave-group', zone: { id: 'dock', name: 'Dock', point: position, radius: 40 } },
    { kind: 'spawn', id: 'spawn-1', name: 'First crate', parent: 'wave-group', spawn: { kind: 'bao', at: 1, point: { ...position, nodeId: 'stale-cue' } } },
  ];
  const decoded = decodeLevelFile(JSON.stringify(source));
  const packed = JSON.parse(encodeLevelFile(decoded));
  assert.deepEqual(packed.campaign[0].layout.nodes.map(({ id, name, parent }) => [id, name, parent]), [
    ['start', 'Side entrance', 'stage-group'], ['stage-group', 'Stage group', undefined], ['wall-1', 'Partition', 'stage-group'],
  ]);
  assert.deepEqual(packed.campaign[0].waves[0].encounter.nodes.map(({ id, name, parent }) => [id, name, parent]), [
    ['wave-group', 'Wave group', undefined], ['target', 'Switch', 'wave-group'], ['beacon:visit', 'Beacon', 'wave-group'],
    ['zone:dock', 'Zone marker', 'wave-group'], ['spawn-1', 'First crate', 'wave-group'],
  ]);
  assert.equal(encodeLevelFile(decodeLevelFile(JSON.stringify(packed))), encodeLevelFile(decoded));

  wave.goal = 'survive';
  const dormant = JSON.parse(encodeLevelFile(decodeLevelFile(JSON.stringify(source))));
  assert.deepEqual(dormant.campaign[0].waves[0].encounter.nodes.find(({ id }) => id === 'target'),
    { kind: 'target', id: 'target', name: 'Switch', parent: 'wave-group', point: position });

  wave.tasks[0].kind = 'survive';
  const savedWithDormantBeacon = encodeLevelFile(decodeLevelFile(JSON.stringify(source)));
  const packedWave = JSON.parse(savedWithDormantBeacon).campaign[0].waves[0];
  assert.deepEqual(packedWave.encounter.nodes.map(({ id }) => id),
    ['wave-group', 'target', 'beacon:visit', 'zone:dock', 'spawn-1']);
  const reopened = decodeLevelFile(savedWithDormantBeacon);
  const reopenedStage = reopened.campaign[0];
  const reopenedWave = reopenedStage.waves[0];
  assert.ok(!sceneRows(reopenedStage, reopenedWave).some(({ kind }) => kind === 'beacon'));
  reopenedWave.tasks[0].kind = 'reach';
  assert.deepEqual(sceneRows(reopenedStage, reopenedWave).find(({ kind }) => kind === 'beacon'),
    { kind: 'beacon', id: 'beacon:visit', name: 'Beacon', parent: 'wave-group', point: position, task: 'visit' });

  wave.encounter.nodes.push({ kind: 'folder', id: 'zone:dock', name: 'Conflicting group' });
  assert.throws(() => decodeLevelFile(JSON.stringify(source)), /duplicate authored scene node/i);
});

test('internal v4 drafts reject IDs that would collide when saved as scene rows', () => {
  const file = newLevelFile();
  const stage = file.campaign[0];
  const [wave] = stage.waves;
  stage.scene = { nodes: [{ kind: 'folder', id: 'start', name: 'Colliding group' }] };
  assert.throws(() => decodeLevelFile(JSON.stringify(file)), /Stage 1.*duplicate authored scene node/i);
  delete stage.scene;
  wave.spawns = [{ kind: 'bao', point: stage.start, at: 0 }];
  wave.scene = { nodes: [{ kind: 'folder', id: 'spawn-1', name: 'Colliding group' }] };
  assert.throws(() => decodeLevelFile(JSON.stringify(file)), /Stage 1, wave 1.*duplicate authored scene node/i);
});

test('malformed level data, unsupported versions and invalid setups cannot enter the editor', () => {
  const file = newLevelFile();
  assert.throws(() => decodeLevelFile('{'), /JSON/);
  assert.throws(() => decodeLevelFile(JSON.stringify({ ...file, version: 5 })), /version/i);
  assert.throws(() => decodeLevelFile(JSON.stringify({ ...file, campaign: [] })), /campaign/i);
  file.campaign[0].waves[0].spawns = [{ kind: 'train', point: { x: 2, y: 0 }, at: 0, direction: 'right', warning: 0 }];
  assert.throws(() => decodeLevelFile(JSON.stringify(file)), /stage 1.*wave 1.*event 1/i);
  file.campaign[0].waves[0].spawns = [];
  file.setups = [{ id: 'invalid', name: 'Invalid', start: { ...FRESH_START, lives: 0 } }];
  assert.throws(() => decodeLevelFile(JSON.stringify(file)), /setup 1/i);
  file.setups = [];
  file.selectedSetup = 'missing';
  assert.throws(() => decodeLevelFile(JSON.stringify(file)), /selected setup/i);
});

test('undo and redo preserve revision context, ignore no-op edits and branch on a new edit', () => {
  const history = new DraftHistory<number>();
  const a = { value: 'draft A', selection: 0 };
  const b = { value: 'draft B', selection: 2 };
  const c = { value: 'draft C', selection: 1 };
  assert.equal(history.record(a, b.value), true);
  assert.deepEqual(history.undo(b), a);
  assert.equal(history.record(a, a.value), false);
  assert.deepEqual(history.redo(a), b);
  assert.deepEqual(history.undo(b), a);
  history.record(a, c.value);
  assert.equal(history.redo(c), undefined);
  assert.deepEqual(history.undo(c), a);
});

const patternPoint = { x: 0.5, y: 0.5 };
const patternTask: MiniTask = { id: 'source', name: 'Signal', kind: 'reach', amount: 1, deadline: 0, point: patternPoint };
const patternEvents: Spawn[] = [
  { kind: 'powerup', at: 0, point: { x: 0.1, y: 0.1 }, lifetime: 4, power: { label: 'Shield', effect: 'guard', duration: 2, strength: 0 } },
  { kind: 'bao', at: 0.25, point: patternPoint, afterTask: 'source', count: 2, every: 0.5 },
];

test('pattern placement preserves a snapshot and fires repeated events from the mapped task', () => {
  const source = structuredClone(patternEvents);
  const pattern = capturePattern('pattern', 'Signal snack', source, [patternTask]);
  source[1].point.x = 0.2;
  assert.equal(pattern.events[1].point.x, 0.5);

  const stage = newStage(1);
  const [wave] = stage.waves;
  wave.amount = 3;
  wave.tasks = [
    { id: 'wait', name: 'Wait', kind: 'survive', deadline: 0, amount: 1, point: null },
    { ...patternTask, id: 'destination' },
  ];
  wave.spawns = instantiatePattern(pattern, wave, new Map([['source', 'destination']]), 0.25);
  assert.deepEqual(wave.spawns, [
    { ...patternEvents[0], at: 0.25 },
    { ...patternEvents[1], at: 0.5, afterTask: 'destination' },
  ]);
  assert.equal(validateCampaign([stage]), '');
  const snacks: number[] = [];
  const round = new Round(CUSTOM_WIDTH, Math.random, [stage], ({ message, seconds }) => {
    if (/Bao.*spawned/.test(message)) snacks.push(seconds);
  });
  for (let tick = 0; tick < 240 && !round.ended; tick++) round.step(SIMULATION_TICK, { x: 0, y: 0 });
  assert.equal(round.campaignCleared, true);
  assert.equal(snacks.length, 2);
  assert.ok(Math.abs(snacks[0] - 1.5) <= 2 * SIMULATION_TICK);
  assert.ok(Math.abs(snacks[1] - snacks[0] - 0.5) <= SIMULATION_TICK);
  const power = wave.spawns[0];
  assert.equal(power.kind, 'powerup');
  if (power.kind === 'powerup') power.power.label = 'Edited';
  assert.deepEqual(pattern.events, patternEvents);
});

test('patterns reject missing or stale mappings and invalid offsets without changing any events', () => {
  const pattern = capturePattern('pattern', 'Signal snack', patternEvents, [patternTask]);
  assert.throws(() => capturePattern('broken', 'Broken', patternEvents, []), /missing task/i);
  const wave = newStage(1).waves[0];
  wave.tasks = [patternTask];
  assert.throws(() => instantiatePattern(pattern, wave, new Map(), 0), /destination task/i);
  assert.throws(() => instantiatePattern(pattern, wave, new Map([['source', 'removed']]), 0), /destination task/i);
  for (const offset of [-0.01, 299.8, NaN, Infinity]) {
    assert.throws(() => shiftedDelays(pattern.events, offset), /delay|offset/i);
  }
  assert.deepEqual(shiftedDelays(pattern.events, 299.75), [299.75, 300]);
  assert.deepEqual(shiftedDelays(pattern.events.slice(1), -0.25), [0]);
  assert.deepEqual(shiftedDelays([{ ...pattern.events[0], at: 0.15 }], 0.3), [0.45]);
  assert.deepEqual(shiftedDelays([{ ...pattern.events[0], at: 1e-7 }], 2e-7), [3e-7]);
  assert.deepEqual(pattern.events, patternEvents);
  assert.deepEqual(wave.spawns, []);
});

test('mapped zone and task cues keep pattern order when a repeat shares their start time', () => {
  const sourceZone = { id: patternTask.id, name: patternTask.name, point: patternPoint, radius: 40 };
  const pattern = capturePattern('coincident', 'Coincident cues', [
    { kind: 'bao', point: patternPoint, at: 0.1, onZone: sourceZone.id, count: 2, every: 0.2 },
    { kind: 'berry', point: patternPoint, at: 0.3, afterTask: patternTask.id },
    { kind: 'citrus', point: patternPoint, at: 0.3 },
  ], [patternTask], [sourceZone]);
  const wave = newStage(1).waves[0];
  wave.tasks = [{ ...patternTask, id: 'dock' }, { ...patternTask, id: 'other-task' }];
  wave.zones = [{ ...sourceZone, id: 'other-zone' }, { ...sourceZone, id: 'dock' }];
  wave.spawns = instantiatePattern(pattern, wave, new Map([[patternTask.id, 'dock']]), 0,
    new Map([[sourceZone.id, 'dock']]));
  const sequence = new WaveSequence(wave);
  sequence.start(0);
  sequence.update(0, 0, 0, true);
  sequence.enterZone('dock', 0);

  const emitted: string[] = [];
  sequence.spawnReady(0.1, (spawn) => emitted.push(spawn.kind));
  assert.deepEqual(emitted, ['bao']);
  sequence.spawnReady(0.3, (spawn) => emitted.push(spawn.kind));
  assert.deepEqual(emitted, ['bao', 'bao', 'berry', 'citrus']);
});

test('version 1 level files migrate and the decoder rejects malformed pattern libraries', () => {
  const file = newLevelFile();
  const { patterns: _patterns, ...previous } = file;
  assert.deepEqual(decodeLevelFile(JSON.stringify({ ...previous, version: 1 })), file);
  const pattern = capturePattern('pattern', 'Signal snack', patternEvents, [patternTask]);
  file.patterns = [pattern];
  assert.deepEqual(decodeLevelFile(encodeLevelFile(file)), file);
  assert.deepEqual(decodeLevelFile(JSON.stringify({ ...file, version: 1 })), file);
  for (const [patterns, expected] of [
    [null, /list of encounter patterns/i],
    [[pattern, pattern], /unique ID/i],
    [[{ ...pattern, events: [] }], /event/i],
    [[{ ...pattern, events: [{ ...pattern.events[0], at: -1 }] }], /event 1/i],
    [[{ ...pattern, triggers: [] }], /missing task trigger/i],
    [[{ ...pattern, events: [pattern.events[0]] }], /unused task trigger/i],
    [[{ ...pattern, triggers: [...pattern.triggers, ...pattern.triggers] }], /duplicate task trigger/i],
  ] as const) {
    assert.throws(() => decodeLevelFile(JSON.stringify({ ...file, patterns })), expected);
  }
});
