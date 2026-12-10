import type { Point, TokenKind } from './round.ts';
import { PICKUP_READY_AGE, SIMULATION_TICK } from './timing.ts';

export const TRAIN_DIRECTIONS = ['right', 'left', 'down', 'up'] as const;
export type TrainDirection = typeof TRAIN_DIRECTIONS[number];

export const POWER_NAMES = { haste: 'Speed boost', slow: 'Slow trains', guard: 'Train shield', heal: 'Extra life' } as const;
export const POWER_COLORS = { haste: '#ffbf58', slow: '#bf9aff', guard: '#83edff', heal: '#ff789e' } as const;
export type PowerKind = keyof typeof POWER_NAMES;

export interface PowerUp {
  label: string;
  effect: PowerKind;
  duration: number;
  strength: number;
  color?: string;
}

export const TASK_NAMES = { reach: 'Reach a beacon', collect: 'Collect snacks', survive: 'Survive', dodge: 'Dodge trains' } as const;
export type TaskGoal = keyof typeof TASK_NAMES;

export interface MiniTask {
  id: string;
  name: string;
  kind: TaskGoal;
  amount: number;
  deadline: number;
  point: Point | null;
}

export type Spawn = { at: number; point: Point; count?: number; every?: number; afterTask?: string } & (
  | { kind: TokenKind; lifetime?: number }
  | { kind: 'powerup'; lifetime?: number; power: PowerUp }
  | { kind: 'train'; direction: TrainDirection; warning: number; speed?: number }
);

export interface Wave {
  name: string;
  goal: 'survive' | 'collect' | 'boss';
  amount: number;
  window: number;
  target: Point | null;
  spawns: Spawn[];
  tasks?: MiniTask[];
  bossDelay?: number;
  bossRest?: number;
  tasksOnce?: boolean;
}

export interface Stage {
  name: string;
  start: Point;
  walls: Point[];
  waves: Wave[];
}

export type Campaign = Stage[];

export const CUSTOM_WIDTH = 760;
export const WALL_SIZE = 54;
export const TARGET_RADIUS = 19;

export function newWave(number: number): Wave {
  return { name: `Wave ${number}`, goal: 'survive', amount: 10, window: 5, target: null, spawns: [], tasks: [] };
}

export function newStage(number: number): Stage {
  return { name: `Stage ${number}`, start: { x: 0.5, y: 0.5 }, walls: [], waves: [newWave(1)] };
}

export function validateCampaign(campaign: Campaign): string {
  for (const stage of campaign) {
    for (const wave of stage.waves) {
      const label = `${stage.name} · ${wave.name}`;
      const tasks = wave.tasks ?? [];
      if (wave.spawns.some(({ afterTask }) => afterTask && !tasks.some(({ id }) => id === afterTask))) {
        return `${label} has an event linked to a removed task. Change its trigger on the timeline.`;
      }
      let snacksNeeded = 0;
      let dodgesNeeded = 0;
      for (const [i, task] of tasks.entries()) {
        if (task.kind === 'reach' && !task.point) return `${label} · ${task.name} needs a beacon on the map.`;
        if (task.kind === 'survive' && task.deadline && task.deadline < task.amount) {
          return `${label} · ${task.name} needs a deadline at least as long as its survival goal.`;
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
  return spawn.kind !== 'train' && (!spawn.lifetime || spawn.lifetime > PICKUP_READY_AGE);
}

function countTaskSpawns(available: Spawn[], tasks: MiniTask[], index: number, snacks: boolean): number {
  let possible = 0;
  const deadline = tasks[index].deadline;
  for (const spawn of available) {
    if (snacks ? !isSnack(spawn) || !canCollect(spawn) : spawn.kind !== 'train') continue;
    const origin = spawn.afterTask ? tasks.findIndex(({ id }) => id === spawn.afterTask) + 1 : 0;
    const preceding = tasks.slice(origin, index);
    // Bound the time since this trigger. Movement, pickup order, and train travel still require a playtest.
    const earliest = preceding.reduce((time, task) => time + (task.kind === 'survive' ? task.amount : 0), 0);
    const latest = preceding.reduce((time, task) => time +
      (task.kind === 'survive' ? task.amount : task.deadline || Infinity) + SIMULATION_TICK, 0);
    const cutoff = deadline ? latest + deadline + SIMULATION_TICK : Infinity;
    for (let repeat = 0; repeat < (spawn.count ?? 1); repeat++) {
      const at = spawn.at + repeat * (spawn.every ?? 1);
      const ready = spawn.kind === 'train' ? spawn.warning : PICKUP_READY_AGE;
      if (at + Math.max(0, ready - SIMULATION_TICK) > cutoff + 1e-9) break;
      if (spawn.kind === 'train' || !spawn.lifetime || at + spawn.lifetime + SIMULATION_TICK >= earliest) possible++;
    }
  }
  return possible;
}

function countSpawns(spawns: Spawn[], matches: (spawn: Spawn) => boolean): number {
  return spawns.filter(matches).reduce((total, spawn) => total + (spawn.count ?? 1), 0);
}
