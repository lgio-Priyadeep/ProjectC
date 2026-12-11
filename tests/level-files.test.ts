import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { CUSTOM_WIDTH, newStage, validateCampaign, type MiniTask, type Spawn } from '../src/game/campaign.ts';
import { decodeLevelFile, encodeLevelFile, newLevelFile } from '../src/game/level-file.ts';
import { capturePattern, instantiatePattern, shiftedDelays } from '../src/game/encounter-pattern.ts';
import { FRESH_START } from '../src/game/playtest.ts';
import { Round } from '../src/game/round.ts';
import { SIMULATION_TICK } from '../src/game/timing.ts';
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

test('malformed level data, unsupported versions and invalid setups cannot enter the editor', () => {
  const file = newLevelFile();
  assert.throws(() => decodeLevelFile('{'), /JSON/);
  assert.throws(() => decodeLevelFile(JSON.stringify({ ...file, version: 3 })), /version/i);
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
