import type { MiniTask, Spawn, Wave } from './campaign.ts';

interface Cue {
  spawn: Spawn;
  time: number;
  order: number;
}

export class WaveSequence {
  private readonly waiting = new Map<string, Spawn[]>();
  private queue: Cue[] = [];
  private nextOrder = 0;
  private taskIndex = 0;
  private progress = 0;
  private taskStart = 0;
  private readonly wave: Wave;

  constructor(wave: Wave) {
    this.wave = wave;
  }

  get task(): MiniTask | undefined {
    return this.wave.tasks?.[this.taskIndex];
  }

  get attacksPending(): boolean {
    return this.queue.some(({ spawn }) => spawn.kind === 'train')
      || [...this.waiting.values()].some((events) => events.some(({ kind }) => kind === 'train'));
  }

  start(time: number, preserveTasks = false): void {
    if (!preserveTasks) this.taskIndex = 0;
    this.progress = 0;
    this.taskStart = time;
    this.queue = [];
    this.nextOrder = 0;
    this.waiting.clear();
    const done = new Set(this.wave.tasks?.slice(0, this.taskIndex).map(({ id }) => id));
    for (const spawn of this.wave.spawns) {
      if (!spawn.afterTask || done.has(spawn.afterTask)) {
        this.schedule(spawn, time);
      } else {
        const list = this.waiting.get(spawn.afterTask) ?? [];
        list.push(spawn);
        this.waiting.set(spawn.afterTask, list);
      }
    }
    this.sortQueue();
  }

  private schedule(spawn: Spawn, start: number): void {
    for (let i = 0; i < (spawn.count ?? 1); i++) {
      this.queue.push({ spawn, time: start + spawn.at + i * (spawn.every ?? 1), order: this.nextOrder++ });
    }
  }

  private sortQueue(): void {
    this.queue.sort((a, b) => b.time - a.time || b.order - a.order);
  }

  spawnReady(time: number, spawn: (event: Spawn) => void): void {
    while (this.queue.length && this.queue.at(-1)!.time <= time + 1e-9) {
      spawn(this.queue.pop()!.spawn);
    }
  }

  description(time: number): string {
    const task = this.task;
    if (!task) return '';
    const elapsed = Math.max(0, time - this.taskStart);
    const deadline = task.deadline ? ` · ${Math.max(0, Math.ceil(task.deadline - elapsed))}s left` : '';
    if (task.kind === 'reach') return `${task.name} · Reach the beacon${deadline}`;
    if (task.kind === 'survive') return `${task.name} · Survive ${Math.max(0, Math.ceil(task.amount - elapsed))}s${deadline}`;
    return `${task.name} · ${this.progress}/${task.amount} ${task.kind === 'collect' ? 'snacks' : 'dodges'}${deadline}`;
  }

  update(time: number, snacks: number, dodges: number, reached: boolean): 'expired' | 'advanced' | undefined {
    const task = this.task;
    if (!task || time < this.taskStart) return;
    const elapsed = time - this.taskStart;
    if (task.kind === 'collect') this.progress += snacks;
    if (task.kind === 'dodge') this.progress += dodges;
    const complete = task.kind === 'reach' ? reached : task.kind === 'survive' ? elapsed >= task.amount - 1e-9 : this.progress >= task.amount;
    if (!complete) return task.deadline && elapsed >= task.deadline - 1e-9 ? 'expired' : undefined;

    for (const spawn of this.waiting.get(task.id) ?? []) this.schedule(spawn, time);
    this.waiting.delete(task.id);
    this.sortQueue();
    this.taskIndex++;
    this.progress = 0;
    this.taskStart = time;
    return 'advanced';
  }
}
