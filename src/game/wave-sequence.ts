import type { MiniTask, Spawn, Wave } from './campaign.ts';

interface Cue {
  spawn: Spawn;
  time: number;
  order: number;
}

export class WaveSequence {
  private readonly waiting = new Map<string, Spawn[]>();
  private readonly zoneEvents = new Map<string, Spawn[]>();
  private readonly enteredZones = new Set<string>();
  private queue: Cue[] = [];
  private nextOrder = 0;
  private taskIndex = 0;
  private progress = 0;
  private taskStart = 0;
  private holdStarted: number | undefined;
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
    this.holdStarted = undefined;
    this.queue = [];
    this.nextOrder = 0;
    this.waiting.clear();
    this.zoneEvents.clear();
    this.enteredZones.clear();
    const done = new Set(this.wave.tasks?.slice(0, this.taskIndex).map(({ id }) => id));
    for (const spawn of this.wave.spawns) {
      const waiting = spawn.onZone ? this.zoneEvents : this.waiting;
      const trigger = spawn.onZone ?? spawn.afterTask;
      if (trigger === undefined || (!spawn.onZone && done.has(trigger))) {
        this.schedule(spawn, time);
      } else {
        const list = waiting.get(trigger) ?? [];
        list.push(spawn);
        waiting.set(trigger, list);
      }
    }
    this.sortQueue();
  }

  hasEnteredZone(id: string): boolean {
    return this.enteredZones.has(id);
  }

  enterZone(id: string, time: number): void {
    this.enteredZones.add(id);
    const events = this.zoneEvents.get(id);
    if (!events) return;
    this.zoneEvents.delete(id);
    for (const spawn of events) this.schedule(spawn, time);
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
    if (task.kind === 'hold') {
      const zone = this.wave.zones?.find(({ id }) => id === task.zoneId);
      const remaining = Math.max(0, Math.ceil(task.amount - (time - (this.holdStarted ?? time)) - 1e-9));
      return `${task.name} · Hold ${zone?.name ?? 'the zone'} for ${remaining}s${deadline}`;
    }
    return `${task.name} · ${this.progress}/${task.amount} ${task.kind === 'collect' ? 'snacks' : 'dodges'}${deadline}`;
  }

  update(time: number, snacks: number, dodges: number, reached: boolean, insideSince?: number): 'expired' | 'advanced' | undefined {
    const task = this.task;
    if (!task || time < this.taskStart) return;
    const elapsed = time - this.taskStart;
    if (task.kind === 'collect') this.progress += snacks;
    if (task.kind === 'dodge') this.progress += dodges;
    if (task.kind === 'hold') {
      this.holdStarted = insideSince === undefined ? undefined : this.holdStarted ?? Math.max(insideSince, this.taskStart);
    }
    const complete = task.kind === 'reach' ? reached
      : task.kind === 'survive' ? elapsed >= task.amount - 1e-9
      : task.kind === 'hold' ? this.holdStarted !== undefined && time - this.holdStarted >= task.amount - 1e-9
      : this.progress >= task.amount;
    if (!complete) return task.deadline && elapsed >= task.deadline - 1e-9 ? 'expired' : undefined;

    for (const spawn of this.waiting.get(task.id) ?? []) this.schedule(spawn, time);
    this.waiting.delete(task.id);
    this.sortQueue();
    this.taskIndex++;
    this.progress = 0;
    this.taskStart = time;
    this.holdStarted = undefined;
    return 'advanced';
  }
}
