import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CUSTOM_WIDTH, newStage, validateCampaign, type EncounterZone, type MiniTask } from '../src/game/campaign.ts';
import { capturePattern, instantiatePattern } from '../src/game/encounter-pattern.ts';
import { decodeLevelFile, encodeLevelFile, newLevelFile } from '../src/game/level-file.ts';
import { Round, type PlaytestEntry } from '../src/game/round.ts';
import { SIMULATION_TICK } from '../src/game/timing.ts';

const idle = { x: 0, y: 0 };
const loadingBay: EncounterZone = { id: 'bay', name: 'Loading bay', point: { x: 0.5, y: 0.5 }, radius: 60 };
const hold: MiniTask = { id: 'hold', name: 'Load cargo', kind: 'hold', zoneId: 'bay', amount: 3, deadline: 0, point: null };

function advance(round: Round, ticks: number, input = idle): void {
  for (let tick = 0; tick < ticks; tick++) round.step(SIMULATION_TICK, input);
}

test('the loading-bay example starts trains on entry and awards the shield after the hold', () => {
  const file = decodeLevelFile(readFileSync(new URL('../examples/loading-bay.json', import.meta.url), 'utf8'));
  assert.equal(validateCampaign(file.campaign), '');
  const log: PlaytestEntry[] = [];
  const round = new Round(CUSTOM_WIDTH, Math.random, file.campaign, (entry) => log.push(entry));
  advance(round, 75);
  assert.equal(round.trains.length, 0);
  assert.equal(round.zones[0].entered, false);
  advance(round, 37, { x: 1, y: 0 });
  advance(round, 360);
  const first = (message: RegExp) => log.find(({ message: text }) => message.test(text))!.seconds;
  const entry = first(/Zone entered: Loading bay/);
  assert.equal(first(/Train #1.*warning started/), entry);
  assert.ok(Math.abs(first(/Train #3.*warning started/) - entry - 0.65) < SIMULATION_TICK);
  const held = first(/Task completed: Secure the cargo/);
  assert.ok(Math.abs(held - entry - 3) < SIMULATION_TICK);
  assert.ok(first(/Shield.*spawned/) >= held);
  assert.equal(round.campaignCleared, true);
  assert.equal(round.lives, 3);
});

test('leaving resets hold progress, reentry emits once, and an attempt restart rearms the zone', () => {
  const stage = newStage(1);
  const wave = stage.waves[0];
  wave.zones = [loadingBay];
  wave.tasks = [{ ...hold, deadline: 4 }];
  wave.spawns = [{ kind: 'bao', at: 0, point: { x: 0.1, y: 0.1 }, onZone: 'bay' }];
  const log: PlaytestEntry[] = [];
  const round = new Round(CUSTOM_WIDTH, Math.random, [stage], (entry) => log.push(entry));
  advance(round, 150);
  round.player.x = 200;
  advance(round, 1);
  assert.match(round.objective, /for 3s/);
  round.player.x = 380;
  advance(round, 60);
  assert.equal(log.filter(({ message }) => message.startsWith('Zone entered:')).length, 1);
  assert.ok(!log.some(({ message }) => message.startsWith('Task completed:')));
  advance(round, 40);
  assert.ok(log.some(({ message }) => message.startsWith('Task timed out:')));
  assert.equal(log.filter(({ message }) => message.startsWith('Zone entered:')).length, 2);
  advance(round, 180);
  assert.ok(log.some(({ message }) => message.startsWith('Task completed:')));
});

test('a player already inside can finish a hold at its exact deadline', () => {
  const stage = newStage(1);
  const wave = stage.waves[0];
  wave.zones = [loadingBay];
  wave.tasks = [{ ...hold, deadline: 3 }];
  wave.amount = 3;
  const round = new Round(CUSTOM_WIDTH, Math.random, [stage]);
  advance(round, 181);
  assert.equal(round.campaignCleared, true);
});

test('starting inside fires even when the first movement exits the zone', () => {
  const stage = newStage(1);
  const wave = stage.waves[0];
  wave.zones = [loadingBay];
  wave.spawns = [{ kind: 'bao', at: 0, point: { x: 0.1, y: 0.1 }, onZone: 'bay' }];
  const round = new Round(CUSTOM_WIDTH, Math.random, [stage]);
  round.player.x = 439.95;
  advance(round, 1, { x: 1, y: 0 });
  assert.ok(round.player.x > 440);
  assert.equal(round.zones[0].entered, true);
  assert.equal(round.tokens.length, 1);
});

test('a dormant boss zone permits the switch to open until a train is triggered', () => {
  const stage = newStage(1);
  stage.start = { x: 0.2, y: 0.5 };
  const wave = stage.waves[0];
  Object.assign(wave, { goal: 'boss', amount: 1, target: { x: 0.8, y: 0.5 }, bossDelay: 0.25, zones: [loadingBay] });
  wave.spawns = [{ kind: 'train', onZone: 'bay', at: 0.5, point: { x: 0.5, y: 0.1 }, warning: 0.25, direction: 'right', speed: 900 }];
  const round = new Round(CUSTOM_WIDTH, Math.random, [stage]);
  advance(round, 30);
  assert.equal(round.switchOpen, true);
  round.player.x = 380;
  advance(round, 1);
  assert.equal(round.switchOpen, false);
  advance(round, 60);
  assert.equal(round.switchOpen, false);
  advance(round, 75);
  assert.equal(round.switchOpen, true);
});

test('zone files validate structure and pattern zones remap separately from same-ID tasks', () => {
  const file = newLevelFile();
  const wave = file.campaign[0].waves[0];
  wave.zones = [loadingBay];
  wave.tasks = [{ ...hold, id: 'bay' }];
  wave.spawns = [
    { kind: 'bao', at: 0, point: loadingBay.point, onZone: 'bay' },
    { kind: 'shield', at: 0, point: loadingBay.point, afterTask: 'bay' },
  ];
  const pattern = capturePattern('doors', 'Loading pattern', wave.spawns, wave.tasks, wave.zones);
  file.patterns = [pattern];
  assert.deepEqual(decodeLevelFile(encodeLevelFile(file)), file);

  const target = { ...newStage(2).waves[0], zones: [{ ...loadingBay, id: 'dock' }], tasks: [{ ...hold, id: 'other', zoneId: 'dock' }] };
  const taskMapping = new Map([['bay', 'other']]);
  assert.throws(() => instantiatePattern(pattern, target, taskMapping, 1), /destination zone/);
  const placed = instantiatePattern(pattern, target, taskMapping, 1, new Map([['bay', 'dock']]));
  assert.deepEqual(placed, [
    { ...wave.spawns[0], at: 1, onZone: 'dock' },
    { ...wave.spawns[1], at: 1, afterTask: 'other' },
  ]);

  const both = structuredClone(file);
  both.campaign[0].waves[0].spawns[0].afterTask = 'bay';
  assert.throws(() => decodeLevelFile(encodeLevelFile(both)), /event 1/i);
  const invalidRadius = structuredClone(file);
  invalidRadius.campaign[0].waves[0].zones![0].radius = 0;
  assert.throws(() => decodeLevelFile(encodeLevelFile(invalidRadius)), /zone 1/i);
  wave.zones = [];
  assert.match(validateCampaign(decodeLevelFile(encodeLevelFile(file)).campaign), /removed zone/);
  wave.spawns = [];
  assert.match(validateCampaign(file.campaign), /needs a zone/);
  wave.zones = [loadingBay];
  wave.tasks[0].deadline = 2;
  assert.match(validateCampaign(file.campaign), /hold time/);
});
