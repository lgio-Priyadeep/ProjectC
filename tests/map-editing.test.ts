import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { groupDelta } from '../src/editor-viewport.ts';
import { mapDelta, movementItems, placementPoint, type MapObject } from '../src/editor-map.ts';
import { makeObject } from '../src/editor-scene.ts';
import { containsZone, placementBounds, projectArenaPoint, unprojectArenaPoint } from '../src/game/arena-geometry.ts';
import { CUSTOM_WIDTH, newStage, validateCampaign } from '../src/game/campaign.ts';
import { newDecorLayer, traceTiles } from '../src/game/decor.ts';
import { decodeLevelFile, encodeLevelFile, newLevelFile } from '../src/game/level-file.ts';
import { Round } from '../src/game/round.ts';
import { compileCampaign } from '../src/game/scene-document.ts';
import { SIMULATION_TICK } from '../src/game/timing.ts';

test('group snapping respects resized wall bounds and never reverses at an off-grid edge', () => {
  const wall = { ...unprojectArenaPoint({ x: 638, y: 300 }), size: { width: 136, height: 40 } };
  const marker = { x: 680, y: 230 };
  const entries = [{ point: projectArenaPoint(wall), bounds: placementBounds(wall) }, { point: marker, bounds: placementBounds() }];
  assert.deepEqual(groupDelta(marker, { x: 45, y: 0 }, entries, 20), { x: 8, y: 0 });
  assert.deepEqual(groupDelta(marker, { x: 0, y: -45 }, entries, 20), { x: 0, y: -50 });
});

test('placing doors at the arena edges fits their footprint with and without grid snapping', () => {
  const file = newLevelFile();
  const left = { x: 72, y: 300 };
  const right = { x: 688, y: 300 };
  assert.deepEqual(placementPoint('door', left, 0), { x: 81, y: 300 });
  assert.deepEqual(placementPoint('door', right, 0), { x: 679, y: 300 });
  assert.deepEqual(placementPoint('door', left, 40), { x: 120, y: 320 });
  assert.deepEqual(placementPoint('door', right, 40), { x: 640, y: 320 });
  file.campaign[0].waves[0].scene = { nodes: [left, right].map((point) =>
    makeObject('door', unprojectArenaPoint(placementPoint('door', point, 40)))) };
  assert.equal(compileCampaign(file.campaign, file).issue, '');
});

test('drag constraints follow the whole linked instance and keep stage and wave roots separate', () => {
  const root = { id: 'same', kind: 'instance', name: 'Root', template: 'room', point: unprojectArenaPoint({ x: 400, y: 300 }) };
  const entry = (id, x, kind, scope, size?): MapObject => {
    const point = unprojectArenaPoint({ x, y: 300 });
    const object = { id, name: id, kind, point, size };
    return { id, point, kind, scope, object, linked: { path: ['same', id], node: { ...object, kind: 'object', object }, instance: root } };
  };
  const marker = entry('marker', 360, 'waypoint', 'wave');
  const door = entry('door', 640, 'door', 'wave', { width: 120, height: 40 });
  const differentScope = entry('other', 700, 'door', 'stage', { width: 120, height: 40 });
  const items = movementItems([marker], [differentScope, marker, door]);
  assert.deepEqual(items, [marker, door]);
  assert.equal(mapDelta(items, marker, { x: 100, y: 0 }, 0).x,
    placementBounds({ ...door.point, size: door.object!.size }).right - 640);

  root.point = unprojectArenaPoint({ x: placementBounds().right - 10, y: 300 });
  assert.equal(mapDelta([marker], marker, { x: 100, y: 0 }, 0).x, 10);
});

test('rectangular walls sweep along both axes and allow retreat from a physical edge', () => {
  const stage = newStage(1);
  stage.walls = [{ x: 0.5, y: 0.5, size: { width: 120, height: 32 } }];
  stage.start = unprojectArenaPoint({ x: 320, y: 300 });
  assert.equal(validateCampaign([stage]), '');
  const edge = new Round(CUSTOM_WIDTH, Math.random, [stage]);
  edge.step(SIMULATION_TICK, { x: 1, y: 0 });
  assert.equal(edge.player.x, 320);
  edge.step(0.2, { x: -1, y: 0 });
  assert.ok(edge.player.x < 310);

  stage.start = unprojectArenaPoint({ x: 380, y: 210 });
  const vertical = new Round(CUSTOM_WIDTH, Math.random, [stage]);
  vertical.step(0.5, { x: 0, y: 1 });
  assert.equal(vertical.player.y, 274);
});

test('rectangular and elliptical zones activate at the edge and share contact-space validation', () => {
  for (const shape of ['rectangle', 'ellipse'] as const) {
    const stage = newStage(1);
    const active = stage.waves[0];
    const center = { x: 380, y: 300 };
    const zone = { id: 'room', name: 'Room', shape, width: 80, height: 48, point: stage.start };
    stage.start = unprojectArenaPoint({ x: 340, y: 300 });
    active.zones = [zone];
    active.spawns = [{ kind: 'bao', at: 0, point: stage.start, onZone: zone.id }];
    assert.equal(validateCampaign([stage]), '');
    const run = new Round(CUSTOM_WIDTH, Math.random, [stage]);
    run.step(SIMULATION_TICK, { x: -1, y: 0 });
    assert.equal(run.zones[0].entered, true);
    assert.equal(run.tokens.length, 1);
    assert.equal(containsZone(zone, center, { x: 420, y: 324 }), shape === 'rectangle');
    stage.walls = [{ ...zone.point, size: { width: 150, height: 104 } }];
    stage.start = { x: 0.1, y: 0.1 };
    assert.match(validateCampaign([stage]), /No room to enter trigger zone/);
  }
});

test('v3 retains map data, v2 ignores reserved fields, and invalid maps fail atomically', () => {
  const file = newLevelFile();
  const stage = file.campaign[0];
  stage.walls = [{ x: 0.25, y: 0.25, size: { width: 70, height: 38 } }];
  stage.decor = [newDecorLayer('Floor')];
  stage.decor[0].rows[0] = `1${stage.decor[0].rows[0].slice(1)}`;
  stage.waves[0].zones = [{ id: 'z', name: 'Hold', point: stage.start, shape: 'rectangle', width: 80, height: 48 }];
  assert.deepEqual(decodeLevelFile(encodeLevelFile(file)), file);
  const legacy = JSON.parse(JSON.stringify(file));
  legacy.version = 2;
  legacy.campaign[0].waves[0].zones[0].radius = 30;
  const migrated = decodeLevelFile(JSON.stringify(legacy));
  assert.equal(migrated.version, 4);
  assert.equal(migrated.campaign[0].decor, undefined);
  assert.equal(migrated.campaign[0].walls[0].size, undefined);
  assert.deepEqual(migrated.campaign[0].waves[0].zones?.[0], { id: 'z', name: 'Hold', point: stage.start, radius: 30 });

  const invalid = structuredClone(file);
  invalid.campaign[0].walls[0].x = 0;
  assert.throws(() => decodeLevelFile(encodeLevelFile(invalid)), /wall outside/i);
  stage.decor[0].rows[0] = `x${stage.decor[0].rows[0].slice(1)}`;
  assert.throws(() => decodeLevelFile(encodeLevelFile(file)), /decorative layers/i);
});

test('a fast tile stroke covers crossed cells and clips at the arena edge', () => {
  const cells = new Set<string>();
  traceTiles({ x: 10, y: 10 }, { x: 130, y: 130 }, ({ x, y }) => cells.add(`${x},${y}`));
  assert.deepEqual([...cells], ['0,0', '1,1', '2,2', '3,3', '4,4', '5,5', '6,6']);
  cells.clear();
  traceTiles({ x: 710, y: 590 }, { x: 780, y: 590 }, ({ x, y }) => cells.add(`${x},${y}`));
  assert.deepEqual([...cells], ['35,29', '36,29', '37,29']);
  cells.clear();
  traceTiles({ x: 410, y: -30 }, { x: 410, y: 65 }, ({ x, y }) => cells.add(`${x},${y}`));
  assert.deepEqual([...cells], ['20,0', '20,1', '20,2', '20,3']);
  cells.clear();
  traceTiles({ x: 780, y: 590 }, { x: -30, y: 590 }, ({ x, y }) => cells.add(`${x},${y}`));
  assert.equal(cells.size, 38);
  cells.clear();
  traceTiles({ x: 780, y: 600 }, { x: -30, y: 600 }, ({ x, y }) => cells.add(`${x},${y}`));
  assert.equal(cells.size, 0);
});
