import type { Campaign } from './campaign.ts';

export const STARTER_CAMPAIGN: Campaign = [
  {
    name: 'Market Gate',
    start: { x: 0.21, y: 0.58 },
    walls: [{ x: 0.37, y: 0.42 }, { x: 0.5, y: 0.42 }, { x: 0.65, y: 0.74 }],
    waves: [{
      name: 'Snack Run',
      goal: 'collect',
      amount: 3,
      window: 5,
      target: null,
      spawns: [
        { kind: 'bao', at: 0, point: { x: 0.34, y: 0.58 } },
        { kind: 'berry', at: 0.1, point: { x: 0.53, y: 0.58 } },
        { kind: 'citrus', at: 0.2, point: { x: 0.73, y: 0.58 } },
        { kind: 'rotten', at: 0, point: { x: 0.53, y: 0.76 } },
      ],
    }],
  },
  {
    name: 'Rail Crossing',
    start: { x: 0.5, y: 0.5 },
    walls: [{ x: 0.23, y: 0.27 }, { x: 0.77, y: 0.27 }, { x: 0.23, y: 0.73 }, { x: 0.77, y: 0.73 }],
    waves: [{
      name: 'Rush Hour',
      goal: 'survive',
      amount: 14,
      window: 5,
      target: null,
      spawns: [
        { kind: 'train', at: 0, point: { x: 0.5, y: 0.5 }, direction: 'right', warning: 1.2, speed: 280, count: 3, every: 4 },
        { kind: 'train', at: 4, point: { x: 0.5, y: 0.5 }, direction: 'down', warning: 1, speed: 250, count: 2, every: 4 },
        { kind: 'shield', at: 0, point: { x: 0.65, y: 0.36 }, lifetime: 8 },
        { kind: 'berry', at: 2, point: { x: 0.35, y: 0.32 } },
        { kind: 'bao', at: 5, point: { x: 0.82, y: 0.51 } },
        { kind: 'citrus', at: 8, point: { x: 0.64, y: 0.72 } },
      ],
    }],
  },
  {
    name: 'Signal House',
    start: { x: 0.26, y: 0.68 },
    walls: [{ x: 0.36, y: 0.54 }, { x: 0.61, y: 0.57 }, { x: 0.83, y: 0.64 }],
    waves: [{
      name: 'Switchmaster',
      goal: 'boss',
      amount: 2,
      window: 5,
      target: { x: 0.72, y: 0.4 },
      bossDelay: 0.5,
      bossRest: 1.25,
      tasksOnce: true,
      tasks: [{ id: 'signal', name: 'Signal check', kind: 'reach', amount: 1, deadline: 8, point: { x: 0.26, y: 0.4 } }],
      spawns: [
        { kind: 'train', afterTask: 'signal', at: 0, point: { x: 0.5, y: 0.68 }, direction: 'left', warning: 0.9, speed: 325 },
        { kind: 'train', afterTask: 'signal', at: 0.75, point: { x: 0.49, y: 0.5 }, direction: 'up', warning: 1.1, speed: 300 },
        { kind: 'berry', afterTask: 'signal', at: 1, point: { x: 0.72, y: 0.26 }, lifetime: 6 },
        { kind: 'deadly', afterTask: 'signal', at: 1.5, point: { x: 0.84, y: 0.4 }, lifetime: 6 },
      ],
    }],
  },
];
