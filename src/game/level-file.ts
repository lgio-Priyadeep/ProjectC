import { MAX_ZONE_RADIUS, MIN_ZONE_RADIUS, newStage, POWER_MIN_DURATION, POWER_MIN_STRENGTH, POWER_NAMES,
  TASK_NAMES, TRAIN_DIRECTIONS, type Campaign, type PowerKind, type Stage, type Wave } from './campaign.ts';
import type { EncounterPattern } from './encounter-pattern.ts';
import { MAX_WALL_SIZE, MIN_WALL_SIZE, placementBounds, projectArenaPoint, withinBounds, type Point } from './arena-geometry.ts';
import { validDecor } from './decor.ts';
import { checkLibrary, checkScene, packCampaign, sceneRows, unpackCampaign, type Library, type SceneNode } from './scene-document.ts';
import { FRUIT_PER_LEVEL, FRUIT_POINT_SCALE, MAX_PICKUP_SPEED_PENALTY, MAX_PLAYTEST_LEVEL, MAX_PLAYTEST_SCORE,
  type PlaytestSetup } from './playtest.ts';

const FORMAT = 'pantry-panic-levels';
const VERSION = 4;

export interface LevelFile extends Library {
  format: typeof FORMAT;
  version: typeof VERSION;
  campaign: Campaign;
  setups: PlaytestSetup[];
  selectedSetup: string | null;
  patterns: EncounterPattern[];
}

export function newLevelFile(): LevelFile {
  return { format: FORMAT, version: VERSION, campaign: [newStage(1)], setups: [], selectedSetup: null, patterns: [] };
}

export function encodeLevelFile(file: LevelFile): string {
  return `${JSON.stringify({ ...file, campaign: packCampaign(file.campaign) }, null, 2)}\n`;
}

export function decodeLevelFile(text: string): LevelFile {
  let data: unknown;
  try { data = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { throw new Error('The level file is not valid JSON.'); }
  // Drafts from versions before file export stored a bare campaign array.
  if (Array.isArray(data)) data = { ...newLevelFile(), version: 1, campaign: data };
  if (!record(data) || data.format !== FORMAT) throw new Error('Choose a Pantry Panic level file.');
  if (data.version !== 1 && data.version !== 2 && data.version !== 3 && data.version !== VERSION) {
    throw new Error(`This level file version is unsupported. Use version ${VERSION}.`);
  }
  if (data.version === VERSION) data.campaign = unpackCampaign(data.campaign);
  checkCampaign(data.campaign, data.version < 3, data.version < VERSION);
  if (data.version < VERSION) { delete data.templates; delete data.scripts; }
  checkLibrary(data, validSpawn);
  if (!Array.isArray(data.setups)) throw new Error('The level file needs a list of playtest setups.');
  const setupIds = new Set<string>();
  data.setups.forEach((setup: unknown, index: number) => {
    if (!record(setup) || !name(setup.name) || !name(setup.id) || setupIds.has(setup.id) || !validStart(setup.start)) {
      throw new Error(`Playtest setup ${index + 1} has invalid or duplicate settings.`);
    }
    setupIds.add(setup.id);
  });
  if (data.selectedSetup !== null && (typeof data.selectedSetup !== 'string' || !setupIds.has(data.selectedSetup))) {
    throw new Error('The selected setup is missing from the level file.');
  }
  if (data.patterns === undefined) data.patterns = [];
  checkPatterns(data.patterns);
  data.version = VERSION;
  return data as unknown as LevelFile;
}

function checkPatterns(value: unknown): void {
  if (!Array.isArray(value)) throw new Error('The level file needs a list of encounter patterns.');
  const patternIds = new Set<string>();
  value.forEach((pattern: unknown, index: number) => {
    const label = `Pattern ${index + 1}`;
    if (!record(pattern) || !name(pattern.id) || patternIds.has(pattern.id) || !name(pattern.name)
      || !Array.isArray(pattern.triggers) || !Array.isArray(pattern.events) || !pattern.events.length) {
      throw new Error(`${label} needs a unique ID, a name, a trigger list, and at least one event.`);
    }
    patternIds.add(pattern.id);
    const unusedTriggers = new Set<string>();
    pattern.triggers.forEach((trigger: unknown) => {
      if (!record(trigger) || !name(trigger.id) || unusedTriggers.has(trigger.id) || !name(trigger.name)
        || !oneOf(trigger.kind, Object.keys(TASK_NAMES))) {
        throw new Error(`${label} has an invalid or duplicate task trigger.`);
      }
      unusedTriggers.add(trigger.id);
    });
    const triggerIds = new Set(unusedTriggers);
    const unusedZones = new Set<string>();
    const zoneTriggers = pattern.zoneTriggers === undefined ? [] : pattern.zoneTriggers;
    if (!Array.isArray(zoneTriggers)) throw new Error(`${label} has an invalid zone trigger list.`);
    zoneTriggers.forEach((trigger: unknown) => {
      if (!record(trigger) || !name(trigger.id) || unusedZones.has(trigger.id) || !name(trigger.name)) {
        throw new Error(`${label} has an invalid or duplicate zone trigger.`);
      }
      unusedZones.add(trigger.id);
    });
    const zoneIds = new Set(unusedZones);
    pattern.events.forEach((event: unknown, eventIndex: number) => {
      if (!record(event) || !validSpawn(event)) throw new Error(`${label}, event ${eventIndex + 1} has invalid settings.`);
      if (typeof event.afterTask === 'string') {
        if (!triggerIds.has(event.afterTask)) throw new Error(`${label}, event ${eventIndex + 1} has a missing task trigger.`);
        unusedTriggers.delete(event.afterTask);
      }
      if (typeof event.onZone === 'string') {
        if (!zoneIds.has(event.onZone)) throw new Error(`${label}, event ${eventIndex + 1} has a missing zone trigger.`);
        unusedZones.delete(event.onZone);
      }
    });
    if (unusedTriggers.size) throw new Error(`${label} has an unused task trigger.`);
    if (unusedZones.size) throw new Error(`${label} has an unused zone trigger.`);
  });
}

function checkCampaign(value: unknown, legacy: boolean, flat: boolean): void {
  if (!Array.isArray(value) || !value.length) throw new Error('The campaign needs at least one stage.');
  value.forEach((stage: unknown, index: number) => {
    const label = `Stage ${index + 1}`;
    if (!record(stage) || !name(stage.name) || !point(stage.start) || !Array.isArray(stage.walls)
      || !stage.walls.every(point) || !Array.isArray(stage.waves) || !stage.waves.length) {
      throw new Error(`${label} needs a name, valid layout, and at least one wave.`);
    }
    for (const wall of stage.walls as (Point & Record<string, unknown>)[]) {
      if (legacy) delete wall.size;
      if (wall.size === undefined) continue;
      if (!record(wall.size) || !integer(wall.size.width, MIN_WALL_SIZE, MAX_WALL_SIZE)
        || !integer(wall.size.height, MIN_WALL_SIZE, MAX_WALL_SIZE)) throw new Error(`${label} has an invalid wall size.`);
      const sizedWall = { x: wall.x, y: wall.y, size: { width: wall.size.width as number, height: wall.size.height as number } };
      if (!withinBounds(projectArenaPoint(wall), placementBounds(sizedWall))) throw new Error(`${label} has a wall outside the arena border.`);
    }
    if (legacy) delete stage.decor;
    if (stage.decor !== undefined && !validDecor(stage.decor)) throw new Error(`${label} has invalid decorative layers.`);
    if (flat) delete stage.scene;
    checkScene(stage.scene, false, validSpawn);
    const owner = stage as unknown as Stage;
    checkRowIDs(sceneRows(owner), label);
    stage.waves.forEach((wave: unknown, waveIndex: number) => {
      const waveLabel = `${label}, wave ${waveIndex + 1}`;
      checkWave(wave, waveLabel, legacy, flat);
      checkRowIDs(sceneRows(owner, wave as Wave, true), waveLabel);
    });
  });
}

function checkRowIDs(rows: readonly SceneNode[], label: string): void {
  const ids = new Set<string>();
  for (const { id } of rows) {
    if (typeof id !== 'string' || !id || ids.has(id)) throw new Error(`${label} has an invalid or duplicate authored scene node.`);
    ids.add(id);
  }
}

function checkWave(wave: unknown, label: string, legacy: boolean, flat: boolean): void {
  if (!record(wave) || !name(wave.name) || !oneOf(wave.goal, flat ? ['survive', 'collect', 'boss'] : ['survive', 'collect', 'boss', 'scripted'])
    || !integer(wave.amount, 1, 300) || !number(wave.window, 1, 60) || (wave.target !== null && !point(wave.target))
    || !optionalNumber(wave.bossDelay, 0, 60) || !optionalNumber(wave.bossRest, 0, 60)
    || (wave.tasksOnce !== undefined && typeof wave.tasksOnce !== 'boolean') || !Array.isArray(wave.spawns)) {
    throw new Error(`${label} has invalid wave settings.`);
  }
  if (flat) { delete wave.scene; delete wave.objective; }
  delete wave.gameplay;
  if (wave.objective !== undefined && !name(wave.objective)) throw new Error(`${label} has an invalid objective reference.`);
  checkScene(wave.scene, false, validSpawn);
  const tasks = wave.tasks ?? [];
  if (!Array.isArray(tasks) || wave.tasks === null) throw new Error(`${label} has an invalid task list.`);
  const taskIds = new Set<string>();
  tasks.forEach((task: unknown, index: number) => {
    if (!record(task) || !name(task.id) || taskIds.has(task.id) || !name(task.name) || !oneOf(task.kind, Object.keys(TASK_NAMES))
      || !integer(task.amount, 1, 300) || !number(task.deadline, 0, 300) || (task.point !== null && !point(task.point))
      || (task.zoneId !== undefined && (task.kind !== 'hold' || !name(task.zoneId)))) {
      throw new Error(`${label}, task ${index + 1} has invalid or duplicate settings.`);
    }
    taskIds.add(task.id);
  });
  if (wave.zones !== undefined) {
    if (!Array.isArray(wave.zones)) throw new Error(`${label} has an invalid zone list.`);
    const zoneIds = new Set<string>();
    wave.zones.forEach((zone: unknown, index: number) => {
      if (!record(zone) || !name(zone.id) || zoneIds.has(zone.id) || !name(zone.name) || !point(zone.point) || !validZone(zone, legacy)) {
        throw new Error(`${label}, zone ${index + 1} has invalid or duplicate settings.`);
      }
      zoneIds.add(zone.id);
    });
  }
  wave.spawns.forEach((spawn: unknown, index: number) => {
    if (!validSpawn(spawn)) throw new Error(`${label}, event ${index + 1} has invalid spawn settings.`);
  });
}

function validZone(zone: Record<string, unknown>, legacy: boolean): boolean {
  if (legacy) {
    delete zone.shape;
    delete zone.width;
    delete zone.height;
  }
  if (zone.shape === undefined || zone.shape === 'circle') {
    return zone.width === undefined && zone.height === undefined && number(zone.radius, MIN_ZONE_RADIUS, MAX_ZONE_RADIUS);
  }
  return (zone.shape === 'rectangle' || zone.shape === 'ellipse') && zone.radius === undefined
    && number(zone.width, 2 * MIN_ZONE_RADIUS, 2 * MAX_ZONE_RADIUS)
    && number(zone.height, 2 * MIN_ZONE_RADIUS, 2 * MAX_ZONE_RADIUS);
}

function validSpawn(spawn: unknown): boolean {
  if (!record(spawn) || !point(spawn.point) || !number(spawn.at, 0, 300)
    || (spawn.count !== undefined && !integer(spawn.count, 1, 30)) || !optionalNumber(spawn.every, 0.1, 300)
    || (spawn.afterTask !== undefined && !name(spawn.afterTask))
    || (spawn.onZone !== undefined && (!name(spawn.onZone) || spawn.afterTask !== undefined))) return false;
  if (spawn.kind === 'train') {
    return oneOf(spawn.direction, TRAIN_DIRECTIONS) && number(spawn.warning, 0, 10) && optionalNumber(spawn.speed, 50, 900);
  }
  if (!optionalNumber(spawn.lifetime, 0, 300)) return false;
  if (spawn.kind !== 'powerup') return oneOf(spawn.kind, ['bao', 'berry', 'citrus', 'shield', 'rotten', 'deadly']);
  const power = spawn.power;
  return record(power) && name(power.label) && oneOf(power.effect, Object.keys(POWER_NAMES))
    && number(power.duration, POWER_MIN_DURATION[power.effect as PowerKind], 120)
    && number(power.strength, POWER_MIN_STRENGTH[power.effect as PowerKind], 90)
    && (power.color === undefined || (typeof power.color === 'string' && /^#[0-9a-f]{6}$/i.test(power.color)));
}

function validStart(value: unknown): boolean {
  return record(value) && integer(value.level, 1, MAX_PLAYTEST_LEVEL) && integer(value.lives, 1, 3)
    && integer(value.progress, 0, FRUIT_PER_LEVEL * FRUIT_POINT_SCALE - 1)
    && integer(value.score, 0, MAX_PLAYTEST_SCORE) && number(value.slowdown, 0, MAX_PICKUP_SPEED_PENALTY);
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function point(value: unknown): boolean {
  return record(value) && number(value.x, 0, 1) && number(value.y, 0, 1);
}

function name(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function number(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && value >= min && value <= max;
}

function integer(value: unknown, min: number, max: number): boolean {
  return number(value, min, max) && Number.isInteger(value);
}

function optionalNumber(value: unknown, min: number, max: number): boolean {
  return value === undefined || number(value, min, max);
}

function oneOf(value: unknown, choices: readonly string[]): boolean {
  return typeof value === 'string' && choices.includes(value);
}
