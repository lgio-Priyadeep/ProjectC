import type { MiniTask, Spawn, Wave } from './campaign.ts';
import { hasReachedTime } from './timing.ts';

interface AuthoredCue {
  spawn: Spawn;
  ordinal: number;
}

interface Cue extends AuthoredCue {
  time: number;
  readyAt: number;
  repeat: number;
}

export class WaveSequence {
  private readonly waiting = new Map<string, AuthoredCue[]>();
  private readonly zoneEvents = new Map<string, AuthoredCue[]>();
  private readonly enteredZones = new Set<string>();
  private queue: Cue[] = [];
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

  get completedTaskIDs(): string[] {
    return this.wave.tasks?.slice(0, this.taskIndex).map(({ id }) => id) ?? [];
  }

  get attacksPending(): boolean {
    return this.queue.some(({ spawn }) => spawn.kind === 'train')
      || [...this.waiting.values()].some((events) => events.some(({ spawn }) => spawn.kind === 'train'));
  }

  start(time: number, preserveTasks = false): void {
    if (!preserveTasks) this.taskIndex = 0;
    this.progress = 0;
    this.taskStart = time;
    this.holdStarted = undefined;
    this.queue = [];
    this.waiting.clear();
    this.zoneEvents.clear();
    this.enteredZones.clear();
    const done = new Set(this.wave.tasks?.slice(0, this.taskIndex).map(({ id }) => id));
    for (const [ordinal, spawn] of this.wave.spawns.entries()) {
      const cue = { spawn, ordinal };
      const waiting = spawn.onZone ? this.zoneEvents : this.waiting;
      const trigger = spawn.onZone ?? spawn.afterTask;
      if (trigger === undefined || (!spawn.onZone && done.has(trigger))) {
        this.schedule(cue, time);
      } else {
        const list = waiting.get(trigger) ?? [];
        list.push(cue);
        waiting.set(trigger, list);
      }
    }
    this.sortQueue();
  }

  hasEnteredZone(id: string): boolean {
    return this.enteredZones.has(id);
  }

  isDormant({ onZone, afterTask }: Pick<Spawn, 'onZone' | 'afterTask'>): boolean {
    return onZone !== undefined ? this.zoneEvents.has(onZone)
      : afterTask !== undefined && this.waiting.has(afterTask);
  }

  inspect(time: number, offset: number, limit: number) {
    const scheduled = [];
    for (let i = this.queue.length - 1 - offset; i >= 0 && scheduled.length < limit; i--) {
      const { spawn, ordinal, repeat, time: due } = this.queue[i];
      scheduled.push({ kind: spawn.kind, ordinal, repeat, due, onZone: spawn.onZone, afterTask: spawn.afterTask });
    }
    const waiting = (groups: ReadonlyMap<string, AuthoredCue[]>) => {
      const rows = [];
      let total = 0;
      for (const [trigger, cues] of groups) {
        const first = Math.max(0, offset - total);
        for (let i = first; i < cues.length && rows.length < limit; i++) {
          const { spawn, ordinal } = cues[i];
          rows.push({ trigger, ordinal, kind: spawn.kind, delay: spawn.at, count: spawn.count ?? 1, every: spawn.every ?? 1 });
        }
        total += cues.length;
      }
      return { total, rows };
    };
    const task = this.task;
    const elapsed = Math.max(0, time - this.taskStart);
    return {
      task: task && { id: task.id, kind: task.kind, name: task.name, amount: task.amount, elapsed,
        progress: task.kind === 'hold' ? Math.max(0, time - (this.holdStarted ?? time))
          : task.kind === 'survive' ? elapsed : this.progress,
        deadline: task.deadline ? Math.max(0, task.deadline - elapsed) : undefined },
      completed: this.completedTaskIDs,
      scheduled: { rows: scheduled, total: this.queue.length },
      byTask: waiting(this.waiting),
      byZone: waiting(this.zoneEvents),
    };
  }

  enterZone(id: string, time: number): void {
    this.enteredZones.add(id);
    const events = this.zoneEvents.get(id);
    if (!events) return;
    this.zoneEvents.delete(id);
    for (const spawn of events) this.schedule(spawn, time);
    this.sortQueue();
  }

  private schedule(cue: AuthoredCue, start: number): void {
    const { spawn } = cue;
    for (let i = 0; i < (spawn.count ?? 1); i++) {
      const time = start + spawn.at + i * (spawn.every ?? 1);
      // Use the same precision as the scheduler's due-time tolerance to keep decimal ties equal.
      const nanoseconds = Math.round(time * 1e9);
      const readyAt = Number.isSafeInteger(nanoseconds) ? nanoseconds / 1e9 : time;
      this.queue.push({ ...cue, repeat: i, time, readyAt });
    }
  }

  private sortQueue(): void {
    this.queue.sort((a, b) => b.readyAt - a.readyAt || b.ordinal - a.ordinal || b.repeat - a.repeat);
  }

  spawnReady(time: number, spawn: (event: Spawn) => void): void {
    while (this.queue.length && hasReachedTime(time, this.queue.at(-1)!.readyAt)) {
      spawn(this.queue.pop()!.spawn);
    }
  }

  description(time: number, detail: 'hud' | 'inspection' | 'final' = 'hud'): string {
    const task = this.task;
    if (!task) return '';
    const elapsed = Math.max(0, time - this.taskStart);
    const seconds = (value: number) => detail === 'hud'
      ? `${Math.max(0, Math.ceil(value))}s` : `${Math.max(0, value).toFixed(2)}s`;
    const deadline = task.deadline
      ? ` · ${seconds(task.deadline - elapsed)} left${detail === 'final' ? ' at run end' : ''}` : '';
    if (task.kind === 'reach') return `${task.name} · Reach the beacon${deadline}`;
    if (task.kind === 'survive') return `${task.name} · Survive ${seconds(task.amount - elapsed)}${deadline}`;
    if (task.kind === 'hold') {
      const zone = this.wave.zones?.find(({ id }) => id === task.zoneId);
      const remaining = task.amount - (time - (this.holdStarted ?? time)) - 1e-9;
      return `${task.name} · Hold ${zone?.name ?? 'the zone'} for ${seconds(remaining)}${deadline}`;
    }
    return `${task.name} · ${this.progress}/${task.amount} ${task.kind === 'collect' ? 'snacks' : 'dodges'}${deadline}`;
  }

  update(time: number, snacks: number, dodges: number, reached: boolean, insideSince?: number): 'expired' | 'advanced' | undefined {
    const task = this.task;
    if (!task || !hasReachedTime(time, this.taskStart)) return;
    const elapsed = Math.max(0, time - this.taskStart);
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
