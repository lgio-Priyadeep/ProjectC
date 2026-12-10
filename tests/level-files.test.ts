import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { newStage } from '../src/game/campaign.ts';
import { decodeLevelFile, encodeLevelFile, newLevelFile } from '../src/game/level-file.ts';
import { FRESH_START } from '../src/game/playtest.ts';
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
  assert.throws(() => decodeLevelFile(JSON.stringify({ ...file, version: 2 })), /version/i);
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
