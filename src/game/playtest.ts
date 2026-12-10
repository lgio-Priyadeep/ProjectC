import type { Campaign } from './campaign.ts';

export const FRUIT_POINT_SCALE = 100;
export const FRUIT_PER_LEVEL = 15;
export const SCORE_POINT_SCALE = 100;
export const MAX_PICKUP_SPEED_PENALTY = 37.95;
export const MAX_PLAYTEST_LEVEL = 30;
export const MAX_PLAYTEST_SCORE = 100_000_000; // Score in hundredths.

export interface PlaytestStart {
  level: number;
  progress: number; // Fruit points in hundredths.
  lives: number;
  score: number; // Score in hundredths.
  slowdown: number; // Snack movement penalty in arena units per second.
}

export const FRESH_START: Readonly<PlaytestStart> = {
  level: 1, progress: 0, lives: 3, score: 0, slowdown: 0,
};

export interface PlaytestSetup {
  id: string;
  name: string;
  start: PlaytestStart;
}

export interface PlaytestRun {
  campaign: Campaign;
  scope: 'campaign' | 'wave';
  setupName: string;
  start: PlaytestStart;
}
