import type { Point, TokenKind } from './round.ts';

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
      }
      if (wave.goal === 'boss' && !wave.target) return `${label} needs a boss switch on the map.`;
      if (wave.goal === 'collect') {
        const count = countSpawns(wave.spawns, isSnack);
        if (count < wave.amount) return `${label} needs at least ${wave.amount} fresh snacks.`;
      }
    }
  }
  return '';
}

function isSnack({ kind }: Spawn): boolean {
  return kind === 'bao' || kind === 'berry' || kind === 'citrus';
}

function countSpawns(spawns: Spawn[], matches: (spawn: Spawn) => boolean): number {
  return spawns.filter(matches).reduce((total, spawn) => total + (spawn.count ?? 1), 0);
}
