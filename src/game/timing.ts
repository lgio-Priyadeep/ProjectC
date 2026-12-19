export const SIMULATION_TICK = 1 / 60;
export const PICKUP_READY_AGE = 0.24;
export const PICKUP_READY_TICK_AGE = Math.ceil(PICKUP_READY_AGE / SIMULATION_TICK) * SIMULATION_TICK;

export function hasReachedTime(time: number, scheduledTime: number): boolean {
  return time + 1e-9 >= scheduledTime;
}
