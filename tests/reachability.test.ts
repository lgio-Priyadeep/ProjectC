import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { CUSTOM_WIDTH, FIELD_HEIGHT, projectArenaPoint, type Point } from '../src/game/arena-geometry.ts';
import { newStage, newWave, validateCampaign } from '../src/game/campaign.ts';
import { decodeLevelFile, newLevelFile } from '../src/game/level-file.ts';
import { Round } from '../src/game/round.ts';
import { SIMULATION_TICK } from '../src/game/timing.ts';

const inset = projectArenaPoint({ x: 0, y: 0 });
const point = (x: number, y: number): Point => ({
  x: (x - inset.x) / (CUSTOM_WIDTH - 2 * inset.x),
  y: (y - inset.y) / (FIELD_HEIGHT - 2 * inset.y),
});
const center = point(380, 300);

test('campaign validation catches an embedded start across all selected waves and allows a wall edge', () => {
  const stage = newStage(1);
  stage.waves.push(newWave(2));
  stage.walls = [center];
  assert.match(validateCampaign([stage]), /Stage 1.*Player start is inside a wall/);
  assert.match(validateCampaign([{ ...stage, waves: [stage.waves[1]] }]), /Player start is inside a wall/);
  stage.start = point(353, 300);
  assert.equal(validateCampaign([stage]), '');
});

test('beacon validation matches runtime contact at an overlapping wall and rejects exact tangency', () => {
  for (const [x, expected] of [[380, false], [372, false], [371.99, true], [369, true]] as const) {
    const stage = newStage(1);
    stage.start = point(280, 300);
    stage.walls = [center];
    stage.waves[0].amount = 1;
    stage.waves[0].tasks = [{ id: 'beacon', name: 'Gate signal', kind: 'reach', point: point(x, 300), amount: 1, deadline: 0 }];
    const issue = validateCampaign([stage]);
    if (expected) assert.equal(issue, '');
    else assert.match(issue, /Stage 1.*Wave 1.*Gate signal.*No room to reach the beacon/);
    const round = new Round(CUSTOM_WIDTH, Math.random, [stage]);
    for (let tick = 0; tick < 180 && !round.ended; tick++) round.step(SIMULATION_TICK, { x: 1, y: 0 });
    assert.equal(round.campaignCleared, expected, `beacon at x=${x}`);
  }
});

test('blocked boss switches are reported in their own wave, and remain editable on import', () => {
  const file = newLevelFile();
  const stage = file.campaign[0];
  stage.start = point(280, 300);
  stage.walls = [center];
  stage.waves.push({ ...newWave(2), name: 'Gate boss', goal: 'boss', amount: 1, target: center });
  const loaded = decodeLevelFile(JSON.stringify(file)).campaign[0];
  assert.equal(validateCampaign([{ ...loaded, waves: [loaded.waves[0]] }]), '');
  assert.match(validateCampaign([loaded]), /Gate boss.*No room to reach the boss switch/);
  loaded.waves[1].target = point(369, 300);
  assert.equal(validateCampaign([loaded]), '');
});

test('several walls can cover a hold or trigger zone, while an open section still counts', () => {
  const stage = newStage(1);
  stage.start = point(240, 300);
  stage.walls = [point(345, 265), point(415, 265), point(345, 335), point(415, 335)];
  const wave = stage.waves[0];
  wave.zones = [{ id: 'bay', name: 'Cargo bay', point: center, radius: 50 }];
  wave.tasks = [{ id: 'hold', name: 'Load cargo', kind: 'hold', amount: 3, deadline: 0, point: null, zoneId: 'bay' }];
  assert.match(validateCampaign([stage]), /Load cargo.*No room to enter zone.*Cargo bay/);
  wave.tasks = [];
  assert.equal(validateCampaign([stage]), '', 'unused decorative zone');
  wave.spawns = [{ kind: 'bao', point: stage.start, at: 0, onZone: 'bay' }];
  assert.match(validateCampaign([stage]), /No room to enter trigger zone.*Cargo bay/);
  stage.walls.pop();
  assert.equal(validateCampaign([stage]), '');
});

test('zone contact includes an exact edge and observes the selected starting player size', () => {
  const stage = newStage(1);
  const wave = stage.waves[0];
  stage.start = point(240, 300);
  stage.walls = [center];
  wave.zones = [{ id: 'zone', name: 'Edge', point: center, radius: 37 }];
  wave.tasks = [{ id: 'hold', name: 'Hold edge', kind: 'hold', amount: 1, deadline: 0, point: null, zoneId: 'zone' }];
  assert.equal(validateCampaign([stage]), '');
  assert.match(validateCampaign([stage], 2), /Hold edge.*No room/);
  stage.walls = [];
  wave.zones[0].point = { x: 0, y: 0.5 };
  assert.equal(validateCampaign([stage]), '');
  assert.match(validateCampaign([stage], 30), /Hold edge.*No room/);
});
