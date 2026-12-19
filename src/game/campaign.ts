import type { TokenKind } from './round.ts';
import { createWallLayout, playerRadiusAtLevel, TARGET_RADIUS, type Point, type Wall, type ZoneShape } from './arena-geometry.ts';
import type { DecorLayer } from './decor.ts';
import type { Gameplay } from './gameplay.ts';
import type { SceneDocument } from './scene-document.ts';
import { hasReachedTime, PICKUP_READY_TICK_AGE, SIMULATION_TICK } from './timing.ts';

export { CUSTOM_WIDTH, WALL_SIZE, TARGET_RADIUS } from './arena-geometry.ts';

export const TRAIN_DIRECTIONS = ['right', 'left', 'down', 'up'] as const;
export type TrainDirection = typeof TRAIN_DIRECTIONS[number];

export const POWER_NAMES = { haste: 'Speed boost', slow: 'Slow trains', guard: 'Train shield', heal: 'Extra life' } as const;
export const POWER_COLORS = { haste: '#ffbf58', slow: '#bf9aff', guard: '#83edff', heal: '#ff789e' } as const;
export type PowerKind = keyof typeof POWER_NAMES;

export const POWER_MIN_DURATION: Readonly<Record<PowerKind, number>> = { haste: 0.5, slow: 0.5, guard: 0.5, heal: 0 };
export const POWER_MIN_STRENGTH: Readonly<Record<PowerKind, number>> = { haste: 10, slow: 10, guard: 0, heal: 0 };

export interface PowerUp {
  label: string;
  effect: PowerKind;
  duration: number;
  strength: number;
  color?: string;
}

export function withPowerEffect(power: PowerUp, effect: PowerKind): PowerUp {
  return {
    ...power,
    effect,
    label: power.label === POWER_NAMES[power.effect] ? POWER_NAMES[effect] : power.label,
    duration: power.duration < POWER_MIN_DURATION[effect] ? 5 : power.duration,
    strength: power.strength < POWER_MIN_STRENGTH[effect] ? 50 : power.strength,
  };
}

export const TASK_NAMES = { reach: 'Reach a beacon', collect: 'Collect snacks', survive: 'Survive', dodge: 'Dodge trains', hold: 'Hold a zone' } as const;
export type TaskGoal = keyof typeof TASK_NAMES;

export interface MiniTask {
  id: string;
  name: string;
  kind: TaskGoal;
  amount: number;
  deadline: number;
  point: Point | null;
  zoneId?: string;
}

export type EncounterZone = ZoneShape & {
  id: string;
  name: string;
  point: Point;
};

export type Spawn = { at: number; point: Point; count?: number; every?: number; afterTask?: string; onZone?: string } & (
  | { kind: TokenKind; lifetime?: number }
  | { kind: 'powerup'; lifetime?: number; power: PowerUp }
  | { kind: 'train'; direction: TrainDirection; warning: number; speed?: number }
);

export interface Wave {
  name: string;
  goal: 'survive' | 'collect' | 'boss' | 'scripted';
  amount: number;
  window: number;
  target: Point | null;
  spawns: Spawn[];
  tasks?: MiniTask[];
  zones?: EncounterZone[];
  bossDelay?: number;
  bossRest?: number;
  tasksOnce?: boolean;
  objective?: string;
  scene?: SceneDocument;
  gameplay?: Gameplay;
}

export interface Stage {
  name: string;
  start: Point;
  walls: Wall[];
  decor?: DecorLayer[];
  scene?: SceneDocument;
  waves: Wave[];
}

export type Campaign = Stage[];

export const MIN_ZONE_RADIUS = 24;
export const MAX_ZONE_RADIUS = 120;

export function newWave(number: number): Wave {
  return { name: `Wave ${number}`, goal: 'survive', amount: 10, window: 5, target: null, spawns: [], tasks: [] };
}

export function newStage(number: number): Stage {
  return { name: `Stage ${number}`, start: { x: 0.5, y: 0.5 }, walls: [], waves: [newWave(1)] };
}

export function validateCampaign(campaign: Campaign, startLevel = 1): string {
  const playerRadius = playerRadiusAtLevel(startLevel);
  const touchRadius = playerRadius + TARGET_RADIUS;
  for (const stage of campaign) {
    const layout = createWallLayout(stage.walls, playerRadius);
    if (layout.startInsideWall(stage.start)) return `${stage.name} · Player start is inside a wall. Move the start or the wall.`;
    for (const wave of stage.waves) {
      const label = `${stage.name} · ${wave.name}`;
      const tasks = wave.tasks ?? [];
      const zones = new Map(wave.zones?.map((zone) => [zone.id, zone]));
      if (wave.spawns.some(({ afterTask, onZone }) => afterTask && onZone)) {
        return `${label} has an event with two triggers. Choose one trigger on the timeline.`;
      }
      if (wave.spawns.some(({ afterTask }) => afterTask && !tasks.some(({ id }) => id === afterTask))) {
        return `${label} has an event linked to a removed task. Change its trigger on the timeline.`;
      }
      if (wave.spawns.some(({ onZone }) => onZone && !zones.has(onZone))) {
        return `${label} has an event linked to a removed zone. Change its trigger on the timeline.`;
      }
      const checkedZones = new Set<string>();
      let snacksNeeded = 0;
      let dodgesNeeded = 0;
      for (const [i, task] of tasks.entries()) {
        if (task.kind === 'reach' && !task.point) return `${label} · ${task.name} needs a beacon on the map.`;
        if (task.kind === 'reach' && task.point && !layout.hasContactSpace(task.point, { radius: touchRadius }, true)) {
          return `${label} · ${task.name}: No room to reach the beacon. Move it clear of walls and arena edges.`;
        }
        if (task.kind === 'hold') {
          const zone = task.zoneId ? zones.get(task.zoneId) : undefined;
          if (!zone) return `${label} · ${task.name} needs a zone on the map.`;
          if (!checkedZones.has(zone.id) && !layout.hasContactSpace(zone.point, zone)) {
            return `${label} · ${task.name}: No room to enter zone “${zone.name}”. Move or enlarge the zone.`;
          }
          checkedZones.add(zone.id);
        }
        if (task.kind === 'survive' && task.deadline && task.deadline < task.amount) {
          return `${label} · ${task.name} needs a deadline at least as long as its survival goal.`;
        }
        if (task.kind === 'hold' && task.deadline && task.deadline < task.amount) {
          return `${label} · ${task.name} needs a deadline at least as long as its hold time.`;
        }
        const previous = new Set(tasks.slice(0, i).map(({ id }) => id));
        const available = wave.spawns.filter(({ afterTask }) => !afterTask || previous.has(afterTask));
        if (task.kind === 'collect') {
          snacksNeeded += task.amount;
          if (countSpawns(available, isSnack) < snacksNeeded) {
            return `${label} · Schedule at least ${snacksNeeded} fresh snacks by the end of ${task.name}.`;
          }
        }
        if (task.kind === 'dodge') {
          dodgesNeeded += task.amount;
          if (countSpawns(available, ({ kind }) => kind === 'train') < dodgesNeeded) {
            return `${label} · Schedule at least ${dodgesNeeded} train passes by the end of ${task.name}.`;
          }
        }
        if (task.kind === 'collect' || task.kind === 'dodge') {
          const snacks = task.kind === 'collect';
          const needed = snacks ? task.amount : dodgesNeeded;
          const possible = countTaskSpawns(available, tasks, i, snacks);
          if (possible < needed) {
            const window = task.deadline ? `with its ${task.deadline}s deadline` : 'while it is active';
            const unit = snacks ? 'fresh snacks' : 'train passes';
            return `${label} · ${task.name}: Timing allows at most ${possible} of ${needed} required ${unit} ${window}.`;
          }
        }
      }
      if (wave.goal === 'boss' && !wave.target) return `${label} needs a boss switch on the map.`;
      if (wave.goal === 'boss' && wave.target && !layout.hasContactSpace(wave.target, { radius: touchRadius }, true)) {
        return `${label} · No room to reach the boss switch. Move it clear of walls and arena edges.`;
      }
      for (const { onZone } of wave.spawns) {
        if (!onZone || checkedZones.has(onZone)) continue;
        const zone = zones.get(onZone)!;
        if (!layout.hasContactSpace(zone.point, zone)) {
          return `${label} · No room to enter trigger zone “${zone.name}”. Move or enlarge the zone.`;
        }
        checkedZones.add(onZone);
      }
      if (wave.goal === 'collect') {
        const count = countSpawns(wave.spawns, (spawn) => isSnack(spawn) && canCollect(spawn));
        if (count < wave.amount) return `${label} needs at least ${wave.amount} fresh snacks.`;
      }
    }
  }
  return '';
}

function isSnack({ kind }: Spawn): boolean {
  return kind === 'bao' || kind === 'berry' || kind === 'citrus';
}

function canCollect(spawn: Spawn): boolean {
  return spawn.kind !== 'train' && (!spawn.lifetime || !hasReachedTime(PICKUP_READY_TICK_AGE, spawn.lifetime));
}

function countTaskSpawns(available: Spawn[], tasks: MiniTask[], index: number, snacks: boolean): number {
  let possible = 0;
  const deadline = tasks[index].deadline;
  for (const spawn of available) {
    if (snacks ? !isSnack(spawn) || !canCollect(spawn) : spawn.kind !== 'train') continue;
    const origin = spawn.afterTask ? tasks.findIndex(({ id }) => id === spawn.afterTask) + 1 : 0;
    const preceding = tasks.slice(origin, index);
    // Bound the time since this trigger. Movement, pickup order, and train travel still require a playtest.
    const earliest = spawn.onZone ? 0 : preceding.reduce((time, task) =>
      time + (task.kind === 'survive' || task.kind === 'hold' ? task.amount : 0), 0);
    const latest = preceding.reduce((time, task) => time +
      (task.kind === 'survive' ? task.amount : task.deadline || Infinity) + SIMULATION_TICK, 0);
    const cutoff = deadline ? latest + deadline + SIMULATION_TICK : Infinity;
    for (let repeat = 0; repeat < (spawn.count ?? 1); repeat++) {
      const at = spawn.at + repeat * (spawn.every ?? 1);
      const ready = spawn.kind === 'train' ? spawn.warning : PICKUP_READY_TICK_AGE;
      if (at + Math.max(0, ready - SIMULATION_TICK) > cutoff + 1e-9) break;
      if (spawn.kind === 'train' || !spawn.lifetime || at + spawn.lifetime + SIMULATION_TICK >= earliest) possible++;
    }
  }
  return possible;
}

function countSpawns(spawns: Spawn[], matches: (spawn: Spawn) => boolean): number {
  return spawns.filter(matches).reduce((total, spawn) => total + (spawn.count ?? 1), 0);
}
