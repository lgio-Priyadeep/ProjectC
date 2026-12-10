import { newStage, POWER_NAMES, TASK_NAMES, TRAIN_DIRECTIONS, type Campaign } from './campaign.ts';
import { FRUIT_PER_LEVEL, FRUIT_POINT_SCALE, MAX_PICKUP_SPEED_PENALTY, MAX_PLAYTEST_LEVEL, MAX_PLAYTEST_SCORE,
  type PlaytestSetup } from './playtest.ts';

const FORMAT = 'pantry-panic-levels';
const VERSION = 1;

export interface LevelFile {
  format: typeof FORMAT;
  version: typeof VERSION;
  campaign: Campaign;
  setups: PlaytestSetup[];
  selectedSetup: string | null;
}

export function newLevelFile(): LevelFile {
  return { format: FORMAT, version: VERSION, campaign: [newStage(1)], setups: [], selectedSetup: null };
}

export function encodeLevelFile(file: LevelFile): string {
  return `${JSON.stringify(file, null, 2)}\n`;
}

export function decodeLevelFile(text: string): LevelFile {
  let data: unknown;
  try { data = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { throw new Error('The level file is not valid JSON.'); }
  // Drafts from versions before file export stored a bare campaign array.
  if (Array.isArray(data)) data = { ...newLevelFile(), campaign: data };
  if (!record(data) || data.format !== FORMAT) throw new Error('Choose a Pantry Panic level file.');
  if (data.version !== VERSION) throw new Error(`This level file version is unsupported. Use version ${VERSION}.`);
  checkCampaign(data.campaign);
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
  return data as unknown as LevelFile;
}

function checkCampaign(value: unknown): void {
  if (!Array.isArray(value) || !value.length) throw new Error('The campaign needs at least one stage.');
  value.forEach((stage: unknown, index: number) => {
    const label = `Stage ${index + 1}`;
    if (!record(stage) || !name(stage.name) || !point(stage.start) || !Array.isArray(stage.walls)
      || !stage.walls.every(point) || !Array.isArray(stage.waves) || !stage.waves.length) {
      throw new Error(`${label} needs a name, valid layout, and at least one wave.`);
    }
    stage.waves.forEach((wave: unknown, waveIndex: number) => checkWave(wave, `${label}, wave ${waveIndex + 1}`));
  });
}

function checkWave(wave: unknown, label: string): void {
  if (!record(wave) || !name(wave.name) || !oneOf(wave.goal, ['survive', 'collect', 'boss'])
    || !integer(wave.amount, 1, 300) || !number(wave.window, 1, 60) || (wave.target !== null && !point(wave.target))
    || !optionalNumber(wave.bossDelay, 0, 60) || !optionalNumber(wave.bossRest, 0, 60)
    || (wave.tasksOnce !== undefined && typeof wave.tasksOnce !== 'boolean') || !Array.isArray(wave.spawns)) {
    throw new Error(`${label} has invalid wave settings.`);
  }
  const tasks = wave.tasks ?? [];
  if (!Array.isArray(tasks) || wave.tasks === null) throw new Error(`${label} has an invalid task list.`);
  const taskIds = new Set<string>();
  tasks.forEach((task: unknown, index: number) => {
    if (!record(task) || !name(task.id) || taskIds.has(task.id) || !name(task.name) || !oneOf(task.kind, Object.keys(TASK_NAMES))
      || !integer(task.amount, 1, 300) || !number(task.deadline, 0, 300) || (task.point !== null && !point(task.point))) {
      throw new Error(`${label}, task ${index + 1} has invalid or duplicate settings.`);
    }
    taskIds.add(task.id);
  });
  wave.spawns.forEach((spawn: unknown, index: number) => {
    if (!validSpawn(spawn)) throw new Error(`${label}, event ${index + 1} has invalid spawn settings.`);
  });
}

function validSpawn(spawn: unknown): boolean {
  if (!record(spawn) || !point(spawn.point) || !number(spawn.at, 0, 300)
    || (spawn.count !== undefined && !integer(spawn.count, 1, 30)) || !optionalNumber(spawn.every, 0.1, 300)
    || (spawn.afterTask !== undefined && !name(spawn.afterTask))) return false;
  if (spawn.kind === 'train') {
    return oneOf(spawn.direction, TRAIN_DIRECTIONS) && number(spawn.warning, 0, 10) && optionalNumber(spawn.speed, 50, 900);
  }
  if (!optionalNumber(spawn.lifetime, 0, 300)) return false;
  if (spawn.kind !== 'powerup') return oneOf(spawn.kind, ['bao', 'berry', 'citrus', 'shield', 'rotten', 'deadly']);
  const power = spawn.power;
  return record(power) && name(power.label) && oneOf(power.effect, Object.keys(POWER_NAMES))
    && number(power.duration, power.effect === 'heal' ? 0 : 0.5, 120)
    && number(power.strength, power.effect === 'guard' || power.effect === 'heal' ? 0 : 10, 90)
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
