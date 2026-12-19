import type { PlaytestEntry } from './round.ts';
import type { PlaytestRun } from './playtest.ts';

export type DoorRequest = Readonly<{ tick: number; open: boolean; id?: number }>;
export type DebugDetail =
  | { kind: 'plate'; target: string }
  | { kind: 'door'; target: string; phase: 'queued' | 'no-op' | 'satisfied' | 'superseded' | 'changed' | 'cancelled'; request?: DoorRequest; open?: boolean }
  | { kind: 'attempt'; phase: 'ready' | 'retired' | 'ended'; reason?: string };

export type RunEntry = Readonly<PlaytestEntry & {
  id: number;
  tick: number;
  stageIndex: number;
  waveIndex: number;
  attempt: number;
  detail?: DebugDetail;
}>;

type DebugEntry = Omit<RunEntry, 'id'>;
const HISTORY_LIMIT = 500;

class History {
  private readonly entries: RunEntry[] = [];
  total = 0;

  append(entry: RunEntry): void {
    this.entries[this.total % HISTORY_LIMIT] = entry;
    this.total++;
  }

  get size(): number { return this.entries.length; }
  get first(): number | undefined { return this.entries[(this.total - this.size) % HISTORY_LIMIT]?.id; }

  latest(offset: number, limit: number): RunEntry[] {
    const end = Math.max(0, this.size - offset);
    const start = Math.max(0, end - limit);
    const rows: RunEntry[] = [];
    for (let i = start; i < end; i++) {
      rows.push(this.entries[(this.total - this.size + i) % HISTORY_LIMIT]);
    }
    return rows;
  }
}

export class PlaytestHistory {
  private nextID = 0;
  private readonly editor = new History();
  readonly live = new History();

  record(entry: DebugEntry, legacy: boolean): number {
    const id = ++this.nextID;
    const detail = entry.detail;
    const copy = detail?.kind === 'door'
      ? { ...detail, request: detail.request && Object.freeze({
        ...detail.request, id: detail.phase === 'queued' ? id : detail.request.id,
      }) } : detail && { ...detail };
    const row = Object.freeze({ ...entry, detail: copy && Object.freeze(copy), id });
    this.live.append(row);
    if (legacy) this.editor.append(row);
    return id;
  }

  summary({ scope, setupName }: PlaytestRun) {
    return { scope, setupName, entries: this.editor.latest(0, HISTORY_LIMIT), total: this.editor.total };
  }
}

export type PlaytestSummary = ReturnType<PlaytestHistory['summary']>;
