import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { CUSTOM_WIDTH, newStage } from '../src/game/campaign.ts';
import { projectArenaPoint } from '../src/game/arena-geometry.ts';
import { decodeLevelFile, encodeLevelFile, newLevelFile } from '../src/game/level-file.ts';
import { captureTemplate, compileCampaign, duplicateLinkedInstance, effectiveOverride, expandScene, removeSceneRow, sceneRows, setParents } from '../src/game/scene-document.ts';
import { FRESH_START } from '../src/game/playtest.ts';
import { Round } from '../src/game/round.ts';
import { SIMULATION_TICK } from '../src/game/timing.ts';

const neutral = { x: 0, y: 0 };
const object = (id, kind, point, extra = {}) => ({ id, name: id, kind: 'object',
  object: { id, kind, name: id, point, ...extra } });
const rule = (id, details) => ({ id, kind: 'rule', name: id, rule: { id, name: id, ...details } });
const plateSize = { width: 32, height: 32 };

test('removing a group promotes native and linked rows without changing their order or gameplay references', () => {
  const draft = newLevelFile();
  const [stage] = draft.campaign;
  const [wave] = stage.waves;
  wave.target = { x: .5, y: .5 };
  wave.spawns = [{ kind: 'shield', point: { x: .4, y: .6 }, at: 1 }, { kind: 'bao', point: { x: .6, y: .6 }, at: 1 }];
  wave.scene = {
    nodes: [
      { kind: 'folder', id: 'outer', name: 'Outer' },
      { kind: 'folder', id: 'inner', name: 'Inner', parent: 'outer' },
      { kind: 'instance', id: 'placed', name: 'Placed', parent: 'inner', template: 'actor', point: { x: .6, y: .7 } },
      rule('disable', { on: { event: 'start' }, actions: [{ do: 'enable', target: { path: ['placed', 'guard'] }, value: false }] }),
    ],
    parents: { target: 'inner', 'spawn-1': 'inner' },
    names: { target: 'Old switch', 'spawn-1': 'Supply' },
    order: ['outer', 'inner', 'target', 'spawn-2', 'spawn-1', 'placed', 'disable'],
  };
  draft.templates = [{ id: 'actor', name: 'Actor', nodes: [object('guard', 'actor', { x: 0, y: 0 })] }];
  const before = compileCampaign(draft.campaign, draft);
  const removed = removeSceneRow(stage, wave, 'inner');
  assert.equal(removed?.id, 'inner');
  const rows = sceneRows(stage, wave, true);
  assert.deepEqual(rows.filter(({ parent }) => parent === 'outer').map(({ id }) => id), ['target', 'spawn-1', 'placed']);
  assert.deepEqual(compileCampaign(draft.campaign, draft), before);
  assert.equal(removeSceneRow(stage, undefined, 'start'), undefined);
  removeSceneRow(stage, wave, 'target');
  wave.target = { x: .7, y: .7 };
  const reopen = decodeLevelFile(encodeLevelFile(draft));
  const target = sceneRows(reopen.campaign[0], reopen.campaign[0].waves[0], true).find(({ kind }) => kind === 'target');
  assert.equal(target?.name, 'Boss switch');
  assert.equal(target?.parent, undefined);
  const reopenedWave = reopen.campaign[0].waves[0];
  removeSceneRow(reopen.campaign[0], reopenedWave, 'placed');
  assert.match(compileCampaign(reopen.campaign, reopen).issue, /needs a actor or hazard target/);
  const unchangedRule = reopenedWave.scene?.nodes.find(({ id }) => id === 'disable');
  assert.equal(unchangedRule?.kind, 'rule');
  assert.deepEqual(unchangedRule.rule.actions[0].target, { path: ['placed', 'guard'] });
});

test('linked attachment overrides stay authored when compiled repeatedly or rebound', () => {
  const draft = decodeLevelFile(readFileSync(new URL('../examples/patrol-crossing.json', import.meta.url), 'utf8'));
  const [stage] = draft.campaign;
  const [wave] = stage.waves;
  const north = wave.scene.nodes.find(({ id }) => id === 'north');
  const hardware = draft.templates.find(({ id }) => id === 'guard-station');
  const guard = hardware.nodes.find(({ id }) => id === 'guard');
  north.overrides.push({ path: ['hardware', 'guard'], values: { attachment: structuredClone(guard.object.attachment) } });
  const before = encodeLevelFile(draft);
  for (let i = 0; i < 2; i++) {
    assert.equal(compileCampaign(draft.campaign, draft).issue, '');
    assert.equal(encodeLevelFile(draft), before);
  }
  north.bindings.alarm = 'south-plate';
  const result = compileCampaign(draft.campaign, draft);
  assert.equal(result.issue, '');
  assert.ok(Object.values(result.campaign[0].waves[0].gameplay.objects
    .find(({ id }) => id === '["north","hardware","guard"]').attachment.bindings).includes('south-plate'));
});

test('duplicating a linked instance only retargets absolute references to its own members', () => {
  const draft = decodeLevelFile(readFileSync(new URL('../examples/patrol-crossing.json', import.meta.url), 'utf8'));
  const wave = draft.campaign[0].waves[0];
  const north = wave.scene.nodes.find(({ id }) => id === 'north');
  const station = draft.templates.find(({ id }) => id === 'guard-station');
  const guard = station.nodes.find(({ id }) => id === 'guard');
  const attachment = structuredClone(guard.object.attachment);
  attachment.bindings.first = '["north","hardware","first"]';
  north.overrides.push({ path: ['hardware', 'guard'], values: { attachment, speed: 23 } });
  const checkpoint = draft.templates.find(({ id }) => id === 'checkpoint');
  Object.assign(checkpoint.inputs, { waypoint: 'waypoint', task: 'task' });
  north.bindings.waypoint = { path: ['north', 'hardware', 'first'] };
  north.bindings.task = '["north","hardware","first"]';
  const before = encodeLevelFile(draft);

  const copy = duplicateLinkedInstance(north, 'copy', draft);
  assert.deepEqual(copy.bindings, { ...north.bindings, waypoint: { path: ['copy', 'hardware', 'first'] } });
  const override = copy.overrides.at(-1);
  assert.deepEqual(override.values.attachment.bindings, { ...attachment.bindings, first: '["copy","hardware","first"]' });
  assert.deepEqual(override.path, ['hardware', 'guard']);
  assert.equal(override.values.speed, 23);
  assert.equal(encodeLevelFile(draft), before);

  const expanded = expandScene([copy], draft);
  assert.deepEqual(expanded.issues, []);
  const copiedGuard = expanded.leaves.find(({ node }) => node.kind === 'object' && node.id === 'guard');
  assert.deepEqual(copiedGuard.node.object.attachment.bindings,
    { first: '["copy","hardware","first"]', second: '["copy","hardware","second"]', alarm: 'north-plate' });
});

test('capturing a nested instance keeps attachment overrides bound to the captured scene', () => {
  const draft = decodeLevelFile(readFileSync(new URL('../examples/patrol-crossing.json', import.meta.url), 'utf8'));
  const [stage] = draft.campaign;
  const [wave] = stage.waves;
  const north = wave.scene.nodes.find(({ id }) => id === 'north');
  const guard = draft.templates.find(({ id }) => id === 'guard-station').nodes.find(({ id }) => id === 'guard');
  const attachment = structuredClone(guard.object.attachment);
  attachment.bindings.first = '["north","hardware","first"]';
  attachment.bindings.alarm = 'north-plate';
  north.overrides.push({ path: ['hardware', 'guard'], values: { attachment } });
  const original = encodeLevelFile(draft);
  const template = captureTemplate('capture', 'Captured checkpoint', sceneRows(stage, wave), ['north', 'north-plate'], draft);
  const separate = captureTemplate('separate', 'Checkpoint with external alarm', sceneRows(stage, wave), ['north'], draft);
  assert.equal(encodeLevelFile(draft), original);
  assert.deepEqual(separate.inputs, { plate1: 'plate' });
  draft.templates.push(template, separate);
  wave.scene.nodes.push({ id: 'copy', name: 'Copy', kind: 'instance', template: 'capture', point: { x: .5, y: .5 } },
    { id: 'external', name: 'External alarm', kind: 'instance', template: 'separate', point: { x: .5, y: .6 }, bindings: { plate1: 'south-plate' } });
  const reopened = decodeLevelFile(encodeLevelFile(draft));
  const result = compileCampaign(reopened.campaign, reopened);
  assert.equal(result.issue, '');
  const objects = result.campaign[0].waves[0].gameplay.objects;
  const copied = objects.find(({ id }) => id === '["copy","north","hardware","guard"]');
  assert.deepEqual(copied.attachment.bindings, {
    first: '["copy","north","hardware","first"]', second: '["copy","north","hardware","second"]',
    alarm: '["copy","north-plate"]',
  });
  const unchanged = objects.find(({ id }) => id === '["north","hardware","guard"]');
  assert.equal(unchanged.attachment.bindings.first, '["north","hardware","first"]');
  assert.equal(unchanged.attachment.bindings.alarm, 'north-plate');
  const external = objects.find(({ id }) => id === '["external","north","hardware","guard"]');
  assert.equal(external.attachment.bindings.alarm, 'south-plate');
});

test('retiming a linked cue uses the same override as compilation when an older draft has duplicate paths', () => {
  const draft = newLevelFile();
  draft.templates = [{ id: 'snacks', name: 'Snacks', nodes: [
    { kind: 'spawn', id: 'cue', name: 'Cue', spawn: { kind: 'bao', at: 0, point: { x: 0, y: 0 } } },
  ] }];
  const instance = { kind: 'instance', id: 'link', name: 'Link', template: 'snacks', point: { x: .5, y: .5 },
    overrides: [{ path: ['cue'], values: { at: 1 } }, { path: ['cue'], values: { at: 2, lifetime: 4 } }] };
  draft.campaign[0].waves[0].scene = { nodes: [instance] };
  assert.equal(compileCampaign(draft.campaign, draft).campaign[0].waves[0].spawns[0].at, 2);

  const override = effectiveOverride(instance.overrides, ['cue']);
  assert.ok(override);
  override.values.at = 2.5;
  assert.deepEqual(instance.overrides[0].values, { at: 1 });
  const reopened = decodeLevelFile(encodeLevelFile(draft));
  const compiled = compileCampaign(reopened.campaign, reopened);
  assert.equal(compiled.issue, '');
  const [cue] = compiled.campaign[0].waves[0].spawns;
  assert.equal(cue.at, 2.5);
  assert.equal(cue.lifetime, 4);
});

test('linked rules with full UUIDs keep distinct runtime IDs and latch independently', () => {
  const draft = newLevelFile();
  const [stage] = draft.campaign;
  const [wave] = stage.waves;
  const [ruleID, left, right] = Array.from({ length: 3 }, () => crypto.randomUUID());
  const place = (id, y) => ({ id, name: id, kind: 'instance', template: 'gate', point: { x: .5, y } });
  draft.templates = [{ id: 'gate', name: 'Gate', nodes: [
    object('plate', 'plate', { x: -.25, y: 0 }, { size: plateSize }),
    object('door', 'door', { x: .25, y: 0 }, { size: plateSize }),
    rule(ruleID, { when: { op: 'pressed', target: { path: ['plate'] } },
      actions: [{ do: 'open', target: { path: ['door'] }, value: true }] }),
  ] }];
  wave.scene = { nodes: [place(left, .25), place(right, .75)] };
  const reopened = decodeLevelFile(encodeLevelFile(draft));
  const result = compileCampaign(reopened.campaign, reopened);
  assert.equal(result.issue, '');
  assert.deepEqual(result.campaign[0].waves[0].gameplay.rules.map(({ id }) => id),
    [JSON.stringify([left, ruleID]), JSON.stringify([right, ruleID])]);
  const round = new Round(CUSTOM_WIDTH, () => .5, result.campaign);
  Object.assign(round.player, projectArenaPoint({ x: .25, y: .25 }));
  runSteps(round, 2);
  assert.equal(view(round, JSON.stringify([left, 'door'])).open, true);
  assert.equal(view(round, JSON.stringify([right, 'door'])).open, false);
  Object.assign(round.player, projectArenaPoint({ x: .25, y: .75 }));
  runSteps(round, 2);
  assert.equal(view(round, JSON.stringify([right, 'door'])).open, true);
});

test('a gameplay object named by the ID player can receive a door command', () => {
  const draft = newLevelFile();
  draft.campaign[0].waves[0].scene = { nodes: [
    object('player', 'door', { x: .75, y: .75 }, { size: plateSize }),
    rule('open', { on: { event: 'start' }, actions: [{ do: 'open', target: 'player', value: true }] }),
  ] };
  const result = compileCampaign(draft.campaign, draft);
  assert.equal(result.issue, '');
  const round = new Round(CUSTOM_WIDTH, () => .5, result.campaign);
  runSteps(round, 2);
  assert.equal(view(round, 'player').open, true);
});

test('self bindings and an explicitly escaped object ID survive nested forwarding', () => {
  const draft = newLevelFile();
  const [stage] = draft.campaign;
  stage.start = { x: .1, y: .1 };
  const [wave] = stage.waves;
  const opener = (target) => ({ script: 'opening', bindings: { gate: target } });
  const placed = (id, x, gate) => ({ id, name: id, kind: 'instance', template: 'outer', point: { x, y: .4 }, bindings: { gate } });
  draft.scripts = [{ id: 'opening', name: 'Open bound gate', version: 1, inputs: { gate: 'door' },
    handlers: [{ on: { event: 'start' }, actions: [{ do: 'open', target: { input: 'gate' }, value: true }] }] }];
  draft.templates = [
    { id: 'inner', name: 'Inner', inputs: { gate: 'door' }, nodes: [
      object('owner', 'door', { x: 0, y: 0 }, { size: plateSize, attachment: opener({ input: 'gate' }) }),
    ] },
    { id: 'outer', name: 'Outer', inputs: { gate: 'door' }, nodes: [
      { id: 'child', name: 'Child', kind: 'instance', template: 'inner', bindings: { gate: { input: 'gate' } }, point: { x: 0, y: 0 } },
    ] },
  ];
  wave.scene = { nodes: [
    object('$self', 'door', { x: .75, y: .75 }, { size: plateSize }),
    placed('self', .4, '$self'),
    placed('external', .6, { path: ['$self'] }),
  ] };
  const reopened = decodeLevelFile(encodeLevelFile(draft));
  const result = compileCampaign(reopened.campaign, reopened);
  assert.equal(result.issue, '');
  const round = new Round(CUSTOM_WIDTH, () => .5, result.campaign);
  runSteps(round, 2);
  assert.equal(view(round, '["self","child","owner"]').open, true);
  assert.equal(view(round, '["external","child","owner"]').open, false);
  assert.equal(view(round, '$self').open, true);
});

test('a zone and a task named $self stay in their own namespaces in script signals and conditions', () => {
  const draft = newLevelFile();
  const [stage] = draft.campaign;
  stage.start = { x: .25, y: .25 };
  const [wave] = stage.waves;
  wave.zones = [{ id: '$self', name: 'Entry', point: stage.start, radius: 50 }];
  wave.tasks = [{ id: '$self', name: 'Wait', kind: 'survive', amount: 1, deadline: 0, point: null }];
  draft.scripts = [{ id: 'listen', name: 'Listen', version: 1, inputs: { zone: 'zone', task: 'task' }, handlers: [
    { on: { event: 'entered', target: { input: 'zone' } }, when: { op: 'inside', target: { input: 'zone' } },
      actions: [{ do: 'open', target: '$self', value: true }] },
    { on: { event: 'task', target: { input: 'task' } }, when: { op: 'task', target: { input: 'task' } },
      actions: [{ do: 'open', target: '$self', value: false }] },
  ] }];
  wave.scene = { nodes: [object('door', 'door', { x: .75, y: .75 }, {
    size: plateSize, attachment: { script: 'listen', bindings: { zone: '$self', task: '$self' } },
  })] };
  const reopened = decodeLevelFile(encodeLevelFile(draft));
  const result = compileCampaign(reopened.campaign, reopened);
  assert.equal(result.issue, '');
  const round = new Round(CUSTOM_WIDTH, () => .5, result.campaign);
  runSteps(round, 2);
  assert.equal(view(round, 'door').open, true);
  runSteps(round, 62);
  assert.equal(view(round, 'door').open, false);
});

test('maximum-depth references survive escaping, input forwarding and runtime lookup', () => {
  const draft = newLevelFile();
  const [stage] = draft.campaign;
  const [wave] = stage.waves;
  const segment = (tail) => '\u0001'.repeat(63) + tail;
  const root = segment('r'), child = segment('c'), gate = segment('g'), plate = segment('p'), zone = segment('z');
  const doorPath = [root, ...Array(15).fill(child), gate];
  const doorID = JSON.stringify(doorPath);
  assert.ok(doorID.length > 4096);
  const relay = { input: 'gate' };
  draft.templates = Array.from({ length: 16 }, (_, index) => ({
    id: 'template-' + index, name: 'Template ' + index, inputs: { gate: 'door' },
    nodes: index < 15 ? [{
      kind: 'instance', id: child, name: 'Child', point: { x: 0, y: 0 }, template: 'template-' + (index + 1), bindings: { gate: relay },
    }] : [
      object(gate, 'door', { x: .2, y: 0 }, { size: plateSize }),
      object(plate, 'plate', { x: 0, y: 0 }, { size: plateSize }),
      { kind: 'zone', id: zone, name: 'Zone', zone: { id: zone, name: 'Zone', point: { x: 0, y: 0 }, radius: 40 } },
      { kind: 'spawn', id: 'cue', name: 'Cue', spawn: { kind: 'bao', point: { x: .1, y: .1 }, at: 0 }, zone: { path: [zone] } },
      rule('open', { when: { op: 'pressed', target: { path: [plate] } }, actions: [{ do: 'open', target: relay, value: true }] }),
    ],
  }));
  wave.scene = { nodes: [{ kind: 'instance', id: root, name: 'Root', template: 'template-0', point: stage.start,
    bindings: { gate: { path: doorPath } } }] };
  const reopened = decodeLevelFile(encodeLevelFile(draft));
  const result = compileCampaign(reopened.campaign, reopened);
  assert.equal(result.issue, '');
  const round = new Round(CUSTOM_WIDTH, () => .5, result.campaign);
  runSteps(round, 2);
  assert.equal(view(round, doorID).open, true);
  assert.ok(round.tokens.some(({ kind }) => kind === 'bao'));
});

test('template capture preserves task and zone namespaces and infers an external actor binding', () => {
  const draft = newLevelFile();
  const [stage] = draft.campaign;
  const [wave] = stage.waves;
  const longZone = 'z'.repeat(64);
  wave.zones = [{ id: longZone, name: 'Long zone', point: { x: .5, y: .5 }, radius: 35 }];
  wave.tasks = [{ id: 'same', name: 'Wait', kind: 'survive', amount: 1, deadline: 0, point: null }];
  wave.scene = { nodes: [
    object('same', 'actor', { x: .5, y: .6 }),
    object('other', 'actor', { x: .5, y: .7 }),
    rule('on-task', { on: { event: 'task', target: 'same' }, actions: [{ do: 'enable', target: 'other', value: false }] }),
    rule('on-zone', { on: { event: 'entered', target: longZone }, actions: [] }),
  ] };
  const template = captureTemplate('capture', 'Capture', sceneRows(stage, wave), ['same', 'on-task', 'on-zone', 'zone:' + longZone], draft);
  assert.deepEqual(template.inputs, { task1: 'task', actor2: 'actor' });
  const zone = template.nodes.find(({ kind }) => kind === 'zone');
  assert.ok(zone.id.length <= 64);
  assert.deepEqual(template.nodes.find(({ id }) => id === 'on-zone').rule.on.target, { path: [zone.id] });
  draft.templates = [template];
  wave.scene.nodes.push({ id: 'placed', name: 'Placed', kind: 'instance', template: 'capture', point: { x: .35, y: .5 },
    bindings: { task1: 'same', actor2: 'other' } });
  const reopened = decodeLevelFile(encodeLevelFile(draft));
  assert.equal(compileCampaign(reopened.campaign, reopened).issue, '');
});

function view(round: Round, id: string) {
  return [...round.gameplayObjects].find((object) => object.id === id)!;
}

function runSteps(round: Round, count: number) {
  for (let i = 0; i < count && !round.ended; i++) round.step(SIMULATION_TICK, neutral);
}

test('v4 uses authored scene documents, preserves legacy event order, and rejects hierarchy cycles', () => {
  const draft = newLevelFile();
  const [stage] = draft.campaign;
  const [wave] = stage.waves;
  wave.spawns.push({ kind: 'bao', point: { x: .31, y: .4 }, at: 0 }, { kind: 'berry', point: { x: .62, y: .4 }, at: 0 });
  wave.scene = { nodes: [{ id: 'g1', kind: 'folder', name: 'First' }, { id: 'g2', kind: 'folder', name: 'Second' }] };
  setParents(wave.scene, ['spawn-1'], 'g2', sceneRows(stage, wave));
  setParents(wave.scene, ['g2'], 'g1', sceneRows(stage, wave));
  assert.throws(() => setParents(wave.scene!, ['g1'], 'g2', sceneRows(stage, wave)), /cannot contain itself/);
  const packed = JSON.parse(encodeLevelFile(draft));
  assert.equal(packed.campaign[0].start, undefined);
  assert.equal(packed.campaign[0].waves[0].spawns, undefined);
  assert.equal(packed.campaign[0].waves[0].encounter.nodes[0].parent, 'g2');
  const reopened = decodeLevelFile(JSON.stringify(packed));
  const compiled = compileCampaign(reopened.campaign, reopened);
  assert.equal(compiled.issue, '');
  assert.deepEqual(compiled.campaign[0].waves[0].spawns, wave.spawns);
  const messages: string[] = [];
  const round = new Round(CUSTOM_WIDTH, () => .5, compiled.campaign, ({ message }) => messages.push(message));
  runSteps(round, 1);
  assert.deepEqual(messages.filter((line) => /spawned/.test(line)).map((line) => line.split(' ')[0]), ['Bao', 'Berry']);
  packed.campaign[0].waves[0].encounter.nodes.find(({ id }) => id === 'g1').parent = 'g2';
  assert.throws(() => decodeLevelFile(JSON.stringify(packed)), /cyclic/);
});

test('nested template parameters resolve in the owning scene and an outer override stays isolated', () => {
  const draft = newLevelFile();
  const [stage] = draft.campaign;
  const [wave] = stage.waves;
  const actor = object('guard', 'actor', { x: .01, y: .08 }, { speed: 60 });
  const door = object('door', 'door', { x: .1, y: 0 }, { size: { width: 48, height: 24 } });
  const open = rule('open', { when: { op: 'pressed', target: { input: 'alarm' } }, actions: [
    { do: 'open', target: { path: ['door'] }, value: true },
  ] });
  draft.templates = [{ id: 'core', name: 'Core', inputs: { alarm: 'plate' }, nodes: [actor, door, open] },
    { id: 'outer', name: 'Outer', inputs: { alarm: 'plate' }, nodes: [
      { id: 'child', kind: 'instance', name: 'Child', template: 'core', point: { x: 0, y: 0 }, bindings: { alarm: { input: 'alarm' } },
        overrides: [{ path: ['guard'], values: { speed: 80 } }] },
    ] }];
  wave.scene = { nodes: [
    object('a', 'plate', { x: .1, y: .2 }, { size: plateSize }),
    object('b', 'plate', { x: .1, y: .8 }, { size: plateSize }),
    { id: 'left', kind: 'instance', name: 'Left', template: 'outer', point: { x: .35, y: .2 }, bindings: { alarm: 'a' },
      overrides: [{ path: ['child', 'guard'], values: { speed: 0 } }] },
    { id: 'right', kind: 'instance', name: 'Right', template: 'outer', point: { x: .55, y: .7 }, bindings: { alarm: 'b' } },
  ] };
  const reopened = decodeLevelFile(encodeLevelFile(draft));
  const output = compileCampaign(reopened.campaign, reopened);
  assert.equal(output.issue, '');
  const game = output.campaign[0].waves[0].gameplay!;
  assert.deepEqual(game.objects.filter(({ kind }) => kind === 'actor').map(({ speed }) => speed), [0, 80]);
  const round = new Round(CUSTOM_WIDTH, () => .5, output.campaign);
  round.player.x = projectArenaPoint({ x: .1, y: .2 }).x;
  round.player.y = projectArenaPoint({ x: .1, y: .2 }).y;
  runSteps(round, 2);
  assert.equal(view(round, '["left","child","door"]').open, true);
  assert.equal(view(round, '["right","child","door"]').open, false);
  const captured = captureTemplate('copy', 'Copy', sceneRows(stage, wave), ['left'], draft);
  assert.deepEqual(captured.inputs, { plate1: 'plate' });
  assert.deepEqual(captured.nodes[0].bindings, { alarm: { input: 'plate1' } });
  const missing = structuredClone(draft);
  missing.templates[0].nodes = missing.templates[0].nodes.filter(({ id }) => id !== 'guard');
  assert.match(compileCampaign(missing.campaign, missing).issue, /override target/);
});

test('two plates open a door on the next tick and a requested close waits until the doorway clears', () => {
  const draft = newLevelFile();
  const [stage] = draft.campaign;
  const [wave] = stage.waves;
  stage.start = { x: .2, y: .2 };
  wave.scene = { nodes: [
    object('first', 'plate', stage.start, { size: plateSize }),
    object('second', 'plate', { x: .8, y: .2 }, { size: plateSize }),
    object('gate', 'door', { x: .5, y: .5 }, { size: { width: 100, height: 28 } }),
    object('close', 'plate', { x: .5, y: .5 }, { size: plateSize }),
    rule('both', { when: { op: 'and', args: [
      { op: 'pressed', target: 'first' }, { op: 'pressed', target: 'second' },
    ] }, actions: [{ do: 'open', target: 'gate', value: true }] }),
    rule('close rule', { on: { event: 'pressed', target: 'close' }, actions: [{ do: 'open', target: 'gate', value: false }] }),
  ] };
  const { campaign, issue } = compileCampaign(draft.campaign, draft);
  assert.equal(issue, '');
  const round = new Round(CUSTOM_WIDTH, () => 0, campaign);
  runSteps(round, 1);
  assert.equal(view(round, 'gate').open, false);
  Object.assign(round.player, projectArenaPoint({ x: .8, y: .2 }));
  runSteps(round, 1);
  assert.equal(view(round, 'gate').open, false);
  runSteps(round, 1);
  assert.equal(view(round, 'gate').open, true);
  Object.assign(round.player, projectArenaPoint({ x: .5, y: .5 }));
  runSteps(round, 2);
  assert.equal(view(round, 'gate').open, true);
  Object.assign(round.player, projectArenaPoint({ x: .7, y: .6 }));
  runSteps(round, 1);
  assert.equal(view(round, 'gate').open, false);
});

test('attached movement and timer scripts clear a scripted objective and fatal damage wins', () => {
  const file = newLevelFile();
  const [stage] = file.campaign;
  stage.start = { x: .5, y: .5 };
  const [wave] = stage.waves;
  wave.goal = 'scripted';
  wave.objective = 'win';
  wave.scene = { nodes: [
    object('guard', 'actor', { x: .45, y: .5 }, { speed: 100, attachment: { script: 'chase', bindings: {} } }),
    object('win', 'objective', undefined, { attachment: { script: 'objective', bindings: { guard: 'guard' } } }),
  ] };
  file.scripts = [
    { id: 'chase', name: 'Chase', version: 1, handlers: [
      { on: { event: 'tick' }, actions: [{ do: 'move', target: 'player', speed: 100 }] },
      { on: { event: 'contact' }, actions: [{ do: 'damage' }] },
    ] },
    { id: 'objective', name: 'Objective', version: 1, inputs: { guard: 'actor' }, state: { seen: false }, timers: ['time'], handlers: [
      { on: { event: 'start' }, actions: [{ do: 'timer', name: 'time', seconds: 0 }] },
      { on: { event: 'contact', target: { input: 'guard' } }, actions: [{ do: 'set', name: 'seen', value: true }] },
      { on: { event: 'tick' }, when: { op: 'and', args: [{ op: 'state', name: 'seen' }, { op: 'timer', name: 'time' }] },
        actions: [{ do: 'complete', target: '$self' }] },
    ] },
  ];
  const restored = decodeLevelFile(encodeLevelFile(file));
  const { campaign, issue } = compileCampaign(restored.campaign, restored);
  assert.equal(issue, '');
  const clear = new Round(CUSTOM_WIDTH, () => 0, campaign);
  runSteps(clear, 75);
  assert.equal(clear.campaignCleared, true);
  assert.equal(clear.lives, 2);
  const loss = new Round(CUSTOM_WIDTH, () => 0, campaign, undefined, { ...FRESH_START, lives: 1 });
  runSteps(loss, 75);
  assert.equal(loss.campaignCleared, false);
  assert.equal(loss.lives, 0);
});

test('legacy Loading Bay runs identically after v4 migration and compile', () => {
  const file = decodeLevelFile(readFileSync(new URL('../examples/loading-bay.json', import.meta.url), 'utf8'));
  const reopened = decodeLevelFile(encodeLevelFile(file));
  const result = compileCampaign(reopened.campaign, reopened);
  assert.equal(result.issue, '');
  function trace(campaign) {
    const notes: unknown[] = [];
    const round = new Round(CUSTOM_WIDTH, () => .5, campaign, (entry) => notes.push(entry));
    for (let i = 0; i < 620 && !round.ended; i++) round.step(SIMULATION_TICK, i >= 75 && i < 112 ? { x: 1, y: 0 } : neutral);
    return { notes, cleared: round.campaignCleared, lives: round.lives };
  }
  assert.deepEqual(trace(result.campaign), trace(file.campaign));
});

test('the shipped Patrol Crossing example clears with the documented route', () => {
  const file = decodeLevelFile(readFileSync(new URL('../examples/patrol-crossing.json', import.meta.url), 'utf8'));
  const result = compileCampaign(file.campaign, file);
  assert.equal(result.issue, '');
  const messages: string[] = [];
  const round = new Round(CUSTOM_WIDTH, () => 0, result.campaign, ({ message }) => messages.push(message));
  for (let i = 0; i < 18; i++) round.step(SIMULATION_TICK, { x: 0, y: -1 });
  for (let i = 0; i < 32; i++) round.step(SIMULATION_TICK, { x: 0, y: 1 });
  runSteps(round, 420);
  assert.equal(round.campaignCleared, true);
  assert.ok(messages.includes('North plate pressed'));
  assert.ok(messages.includes('South plate pressed'));
  assert.equal(messages.filter((message) => message === 'Market gate opened').length, 2);
  assert.ok(messages.includes('Gameplay hazard damaged the player'));
});

test('a fault discards commands from the tick and only the affected wave fails compilation', () => {
  const file = newLevelFile();
  const stage = file.campaign[0];
  const first = stage.waves[0];
  const active = newStage(2).waves[0];
  stage.waves.push(active);
  active.scene = { nodes: [
    object('door', 'door', { x: .75, y: .75 }, { size: { width: 48, height: 24 } }),
    object('controller', 'controller', undefined, { attachment: { script: 'script', bindings: {} } }),
    rule('edge', { when: { op: 'or', args: [false, { op: 'not', value: false }] },
      actions: [{ do: 'open', target: 'door', value: true }] }),
  ] };
  const script = { id: 'script', name: 'Faulty arithmetic', version: 1, state: { count: 0 }, handlers: [
    { on: { event: 'tick' }, actions: [{ do: 'set', name: 'count', value: { op: 'divide', left: 1, right: 0 } }] },
  ] } as const;
  file.scripts = [script];
  const result = compileCampaign([{ ...stage, waves: [active] }], file);
  assert.equal(result.issue, '');
  const round = new Round(CUSTOM_WIDTH, () => 0, result.campaign);
  runSteps(round, 3);
  assert.match(round.gameplayFault, /Faulty arithmetic.*handler 1/);
  assert.equal(view(round, 'door').open, false);
  assert.equal(round.campaignCleared, false);
  active.scene.nodes[1].object.attachment.script = 'missing';
  assert.match(compileCampaign(file.campaign, file).issue, /Missing script/);
  assert.equal(compileCampaign([{ ...stage, waves: [first] }], file).issue, '');
});

test('world actions can activate a disabled actor and initialize its script', () => {
  const file = newLevelFile();
  const [wave] = file.campaign[0].waves;
  wave.goal = 'scripted';
  wave.objective = 'finish';
  wave.scene = { nodes: [
    object('actor', 'actor', { x: .2, y: .2 }, { active: false, attachment: { script: 'wake', bindings: { finish: 'finish' } } }),
    object('finish', 'objective', undefined),
    rule('activate', { on: { event: 'start' }, actions: [{ do: 'enable', target: 'actor', value: true }] }),
  ] };
  file.scripts = [{ id: 'wake', name: 'Wake', version: 1, inputs: { finish: 'objective' }, timers: ['next'], handlers: [
    { on: { event: 'start' }, actions: [{ do: 'timer', name: 'next', seconds: 0 }] },
    { on: { event: 'timer', name: 'next' }, actions: [{ do: 'complete', target: { input: 'finish' } }] },
  ] }];
  const { campaign, issue } = compileCampaign(file.campaign, file);
  assert.equal(issue, '');
  const round = new Round(CUSTOM_WIDTH, () => 0, campaign);
  runSteps(round, 1);
  assert.equal(view(round, 'actor').enabled, false);
  runSteps(round, 1);
  assert.equal(view(round, 'actor').enabled, true);
  assert.equal(round.campaignCleared, false);
  runSteps(round, 1);
  assert.equal(round.campaignCleared, true);
});

test('an initially open door can use its attached script to close', () => {
  const file = newLevelFile();
  const [wave] = file.campaign[0].waves;
  wave.scene = { nodes: [object('door', 'door', { x: .8, y: .8 }, { active: false, size: { width: 40, height: 30 },
    attachment: { script: 'self-close', bindings: {} } })] };
  file.scripts = [{ id: 'self-close', name: 'Self-closing gate', version: 1, handlers: [
    { on: { event: 'start' }, actions: [{ do: 'open', target: '$self', value: false }] },
  ] }];
  const { campaign, issue } = compileCampaign(file.campaign, file);
  assert.equal(issue, '');
  const round = new Round(CUSTOM_WIDTH, () => 0, campaign);
  runSteps(round, 1);
  assert.equal(view(round, 'door').open, true);
  runSteps(round, 1);
  assert.equal(view(round, 'door').open, false);
});

test('recursive and exponentially branching templates are bounded', () => {
  const file = newLevelFile();
  file.templates = [{ id: 'leaf', name: 'Leaf', nodes: [object('plate', 'plate', { x: 0, y: 0 }, { size: plateSize })] }];
  for (let i = 0; i < 6; i++) {
    const previous = file.templates.at(-1)!.id;
    file.templates.push({ id: `branch${i}`, name: `Branch ${i}`, nodes: Array.from({ length: 8 }, (_, index) => ({
      id: `child${index}`, kind: 'instance', name: 'Child', point: { x: 0, y: 0 }, template: previous,
    })) });
  }
  const root = { id: 'root', name: 'Root', point: { x: .5, y: .5 }, kind: 'instance', template: file.templates.at(-1)!.id } as const;
  assert.match(expandScene([root], file).issues[0], /expanded records/);
  file.templates[0].nodes.push(root);
  assert.throws(() => decodeLevelFile(encodeLevelFile(file)), /recursive/i);
});
