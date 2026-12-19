import type { Round } from './game/round.ts';
import type { PlaytestHistory, RunEntry } from './game/playtest-debug.ts';
import type { PlaytestRun } from './game/playtest.ts';

const PAGE_SIZE = 24;
const REFRESH_MS = 100;
type View = 'menu' | 'running' | 'paused' | 'results';
type Category = 'log' | 'objects' | 'zones' | 'scheduled' | 'zone' | 'task' | 'actors';
const time = (seconds: number) => `${seconds.toFixed(2)}s`;
const active = (value: boolean, yes: string, no: string) => value ? yes : no;
const formatPoint = (x: number, y: number) => `(${x.toFixed(1)}, ${y.toFixed(1)})`;
const text = (node: HTMLElement, value: string) => {
  if (node.textContent !== value) node.textContent = value;
};

function logLine(entry: RunEntry, oldest: number): string {
  const detail = entry.detail;
  const reference = detail?.kind === 'door' && detail.request && detail.request.tick !== entry.tick
    ? ` · requested tick ${detail.request.tick}${detail.request.id !== undefined && detail.request.id < oldest ? ' (request no longer retained)' : ''}` : '';
  const target = detail?.kind === 'door' || detail?.kind === 'plate' ? ` [${detail.target}]` : '';
  return `Tick ${entry.tick} · ${time(entry.seconds)} · ${entry.stage} / ${entry.wave} · attempt ${entry.attempt} · ${entry.message}${target}${reference}`;
}

type Controls = {
  pause: () => void;
  step: () => void;
  restart: () => void;
  back: () => void;
  overlay: (collision: boolean, paths: boolean) => void;
};

export class PlaytestInspector {
  readonly root = document.querySelector<HTMLElement>('#playtest-tools')!;
  readonly pause = this.node<HTMLButtonElement>('pause');
  private readonly step = this.node<HTMLButtonElement>('step');
  private readonly restart = this.node<HTMLButtonElement>('restart');
  private readonly back = this.node<HTMLButtonElement>('back');
  private readonly inspect = this.node<HTMLButtonElement>('inspect');
  private readonly collision = this.node<HTMLInputElement>('collision');
  private readonly paths = this.node<HTMLInputElement>('paths');
  private readonly panel = this.node('panel');
  private readonly category = this.node<HTMLSelectElement>('category');
  private readonly previous = this.node<HTMLButtonElement>('prev');
  private readonly next = this.node<HTMLButtonElement>('next');
  private readonly latest = this.node<HTMLButtonElement>('latest');
  private readonly scroll = this.node('scroll');
  private readonly rows = this.node('rows');
  private history?: PlaytestHistory;
  private setupName = '';
  private round?: Round;
  private refreshed = -Infinity;
  private boundary = '';
  private offset = 0;
  private logEnd?: number;
  private visibleLogEnd?: number;
  private logExpired = false;
  private followedBottom = 0;
  private renderedRows = '';

  constructor(controls: Controls) {
    this.pause.onclick = controls.pause;
    this.step.onclick = controls.step;
    this.restart.onclick = controls.restart;
    this.back.onclick = controls.back;
    this.inspect.onclick = () => {
      this.panel.hidden = !this.panel.hidden;
      this.inspect.setAttribute('aria-expanded', String(!this.panel.hidden));
      this.render(true);
    };
    this.category.onchange = () => {
      this.offset = 0;
      this.logEnd = undefined;
      this.visibleLogEnd = undefined;
      this.logExpired = false;
      this.scroll.scrollTop = 0;
      this.render(true);
    };
    for (const input of [this.collision, this.paths]) {
      input.onchange = () => controls.overlay(this.collision.checked, this.paths.checked);
    }
    this.previous.onclick = () => this.page(-1);
    this.next.onclick = () => this.page(1);
    this.latest.onclick = () => {
      this.logEnd = undefined;
      this.logExpired = false;
      this.render(true);
      this.scroll.focus({ preventScroll: true });
    };
    this.scroll.addEventListener('scroll', () => {
      if (this.category.value !== 'log' || this.logEnd !== undefined || this.visibleLogEnd === undefined || this.atLogEnd()) return;
      // A reflow can move the scrollbar without the reader scrolling away from the latest event.
      if (this.logBottom() !== this.followedBottom) {
        this.followLog();
        return;
      }
      this.logEnd = this.visibleLogEnd;
      this.render(true);
    });
    const logResize = new ResizeObserver(() => {
      if (this.category.value === 'log' && this.logEnd === undefined && this.visibleLogEnd !== undefined) this.followLog();
    });
    logResize.observe(this.scroll);
    logResize.observe(this.rows);
  }

  private node<T extends HTMLElement = HTMLElement>(id: string): T {
    return document.querySelector<T>(`#debug-${id}`)!;
  }

  begin(run: PlaytestRun, history: PlaytestHistory, keepControls: boolean): void {
    this.history = history;
    this.setupName = run.setupName;
    this.round = undefined;
    this.boundary = '';
    this.offset = 0;
    this.logEnd = undefined;
    this.visibleLogEnd = undefined;
    this.logExpired = false;
    this.scroll.scrollTop = 0;
    if (!keepControls) {
      this.panel.hidden = true;
      this.inspect.setAttribute('aria-expanded', 'false');
      this.category.value = 'log';
      this.collision.checked = false;
      this.paths.checked = false;
    }
  }

  get collisionEnabled(): boolean { return this.collision.checked; }
  get pathsEnabled(): boolean { return this.paths.checked; }

  show(view: View, playtest: boolean): void {
    this.root.hidden = !playtest;
    this.pause.hidden = view === 'results';
    this.step.hidden = view !== 'paused';
    this.restart.hidden = view !== 'paused';
    this.back.hidden = view !== 'paused';
    text(this.pause, view === 'paused' ? 'Resume playtest' : 'Pause playtest');
    if (!playtest) {
      this.round = undefined;
      this.history = undefined;
    }
  }

  frame(round: Round, immediate = false): void {
    if (!this.history) return;
    this.round = round;
    this.render(immediate);
  }

  refresh(): void { this.render(true); }

  private page(direction: number): void {
    if (this.category.value === 'log' && this.history) {
      const newest = this.history.live.total;
      const end = Math.min(newest, (this.logEnd ?? newest) + direction * PAGE_SIZE);
      this.logEnd = end < newest ? Math.max(end, (this.history.live.first ?? 1) + PAGE_SIZE - 1) : undefined;
      this.logExpired = false;
    } else {
      this.offset = Math.max(0, this.offset + direction * PAGE_SIZE);
    }
    this.scroll.scrollTop = 0;
    this.render(true);
  }

  private render(force: boolean): void {
    if (!this.history || !this.round || this.panel.hidden || this.root.hidden) return;
    const now = performance.now();
    const boundary = this.round.debugBoundary;
    if (!force && this.boundary === boundary && now - this.refreshed < REFRESH_MS) return;
    this.boundary = boundary;
    this.refreshed = now;
    const category = this.category.value as Category;
    let view = this.round.inspect(this.offset, PAGE_SIZE);
    if (!view) return;
    text(this.node('clock'), `Tick ${view.tick} · ${time(view.seconds)} · ${view.phase === 'waiting' ? `starts at ${time(view.startsAt)}` : view.phase}`);
    const ended = view.phase === 'ended';
    const bossStatus = view.boss ? ` · Switch ${active(view.boss.open, 'open', 'closed')}${view.boss.open && !ended ? ` until ${time(view.boss.closes)}` : ''}` : '';
    const scriptStatus = view.gameplay ? ` · Scripts ${active(view.gameplay.sampled, 'sampled', 'awaiting first sample')}` : '';
    text(this.node('objective'), `Stage ${view.stageNumber}, wave ${view.waveNumber}, attempt ${view.attempt} · ${this.setupName} · ${view.objective}${bossStatus}${scriptStatus}${view.sequence.completed.length ? ` · ${view.sequence.completed.length} tasks complete` : ''}${view.fault ? ` · ${view.fault}` : ''}`);
    if (category === 'log') {
      this.renderLog();
      return;
    }
    this.latest.hidden = true;
    const totalFor = (state: NonNullable<ReturnType<Round['inspect']>>) => ({
      objects: state.gameplay?.total ?? 0, zones: state.zones.total, scheduled: state.sequence.scheduled.total,
      zone: state.sequence.byZone.total, task: state.sequence.byTask.total, actors: state.pickups.total + state.trains.total,
    })[category];
    const total = totalFor(view);
    if (this.offset >= total && this.offset) {
      this.offset = Math.max(0, Math.floor((total - 1) / PAGE_SIZE) * PAGE_SIZE);
      view = this.round.inspect(this.offset, PAGE_SIZE)!;
    }
    this.setPageButtons(this.offset === 0, this.offset + PAGE_SIZE >= total);
    const suffix = category === 'actors' ? ' pickups and trains' : '';
    text(this.node('range'), total ? `${this.offset + 1}–${Math.min(total, this.offset + PAGE_SIZE)} of ${total}${suffix}` : '');
    this.renderRows(this.stateRows(view, category));
  }

  private renderLog(): void {
    const history = this.history!.live;
    const oldest = history.first ?? 1;
    if (this.logEnd !== undefined && Math.max(1, this.logEnd - PAGE_SIZE + 1) < oldest) {
      this.logExpired = true;
      this.logEnd = Math.min(history.total, oldest + PAGE_SIZE - 1);
    }
    const offset = this.logEnd === undefined ? 0 : history.total - this.logEnd;
    const rows = history.latest(offset, PAGE_SIZE);
    this.visibleLogEnd = rows.at(-1)?.id;
    this.latest.hidden = this.logEnd === undefined;
    this.setPageButtons(!rows.length || rows[0].id <= oldest, offset === 0);
    const omitted = history.total - history.size;
    text(this.node('range'), `${history.total} ${history.total === 1 ? 'event' : 'events'}${omitted ? ` · ${omitted} older omitted` : ''}${this.logExpired ? ' · Earliest visible events expired' : ''}`);
    this.renderRows(rows.map((entry) => logLine(entry, oldest)), rows.map(({ id }) => id));
  }

  private setPageButtons(previousDisabled: boolean, nextDisabled: boolean): void {
    const focused = document.activeElement;
    if ((previousDisabled && focused === this.previous) || (nextDisabled && focused === this.next)) {
      this.scroll.focus({ preventScroll: true });
    }
    this.previous.disabled = previousDisabled;
    this.next.disabled = nextDisabled;
  }

  private atLogEnd(): boolean {
    return this.scroll.scrollTop >= this.logBottom() - 3;
  }

  private logBottom(): number {
    return Math.max(0, this.scroll.scrollHeight - this.scroll.clientHeight);
  }

  private followLog(): void {
    this.followedBottom = this.logBottom();
    this.scroll.scrollTop = this.followedBottom;
  }

  private stateRows(view: NonNullable<ReturnType<Round['inspect']>>, category: Exclude<Category, 'log'>): string[] {
    const ended = view.phase === 'ended';
    switch (category) {
      case 'objects':
        return (view.gameplay?.items ?? []).map((item) => {
          const clearance = item.checked ? ended ? 'closure never applied' : 'awaiting clearance'
            : ended ? 'first clearance never ran' : 'first clearance pending';
          const info = item.kind === 'door'
            ? `${active(item.open, 'open', 'closed')} · wants ${active(item.desiredOpen, 'open', 'closed')}${item.queued === undefined ? '' : ` · queued ${active(item.queued, 'open', 'close')}`}${item.open && !item.desiredOpen ? ` · ${clearance}` : ''}`
            : item.kind === 'plate' ? active(item.pressed, 'pressed', 'unpressed')
              : item.kind === 'actor' ? `${active(item.touching, 'contact on last sample', 'no sampled contact')} · velocity ${formatPoint(item.vx, item.vy)}`
                : item.kind === 'objective' ? active(item.complete, 'complete', 'incomplete') : '';
          const timers = item.timers.map(({ name, status, remaining }) => `${name} ${status}${remaining === undefined ? '' : ` ${time(remaining)}`}`);
          return [`${item.name} [${item.id}]`, item.kind, item.selectedObjective ? 'wave objective' : '', item.enabled ? '' : 'disabled',
            item.x === undefined || item.y === undefined ? '' : formatPoint(item.x, item.y), info, ...timers].filter(Boolean).join(' · ');
        });
      case 'zones':
        return view.zones.rows.map((zone) => `${zone.name} [${zone.id}] · ${zone.shape} · ${active(zone.inside, 'inside now', 'outside now')} · ${active(zone.entered, 'entered this attempt', 'awaiting entry')}${zone.active ? ' · hold target' : ''}`);
      case 'scheduled':
        return view.sequence.scheduled.rows.map((cue) => `#${cue.ordinal + 1} ${cue.kind} · repeat ${cue.repeat + 1} · ${view.phase === 'ended' ? 'unfired, earliest due' : 'earliest due'} ${time(cue.due)}${cue.onZone ? ` · zone ${cue.onZone}` : cue.afterTask ? ` · task ${cue.afterTask}` : ''}`);
      case 'zone':
      case 'task':
        return (category === 'zone' ? view.sequence.byZone : view.sequence.byTask).rows.map((cue) =>
          `#${cue.ordinal + 1} ${cue.kind} · ${category} ${cue.trigger} · +${time(cue.delay)}${cue.count > 1 ? ` · ${cue.count} repeats every ${time(cue.every)}` : ''}${ended ? ' · not triggered' : ''}`);
      case 'actors':
        return [
          `Player · ${formatPoint(view.player.x, view.player.y)} · velocity ${formatPoint(view.player.vx, view.player.vy)} · radius ${view.player.radius.toFixed(1)} · lives ${view.player.lives}`,
          ...view.pickups.rows.map((item) => `${item.kind} #${item.id} · ${formatPoint(item.x, item.y)} · ${active(item.ready, 'ready', 'arming')}`),
          ...view.trains.rows.map((item) => `Train #${item.id} · ${formatPoint(item.x, item.y)} · ${item.horizontal ? item.direction > 0 ? 'right' : 'left' : item.direction > 0 ? 'down' : 'up'} · ${item.warning > 0 ? `warning ${time(item.warning)}` : active(item.checkedHit, 'contact registered', 'ready')}`),
        ];
    }
  }

  private renderRows(lines: string[], ids: number[] = []): void {
    const signature = JSON.stringify([lines, ids]);
    const following = ids.length > 0 && this.logEnd === undefined;
    if (signature === this.renderedRows) {
      if (following) this.followLog();
      return;
    }
    this.renderedRows = signature;
    const top = this.scroll.scrollTop;
    const anchor = Array.from(this.rows.children).find((row) => row.getBoundingClientRect().bottom > this.scroll.getBoundingClientRect().top) as HTMLElement | undefined;
    const relative = anchor ? anchor.getBoundingClientRect().top - this.scroll.getBoundingClientRect().top : 0;
    const nodes = (lines.length ? lines : ['No entries']).map((line, i) => {
      const item = document.createElement('li');
      item.textContent = line;
      if (ids[i] !== undefined) item.dataset.entry = String(ids[i]);
      return item;
    });
    this.rows.replaceChildren(...nodes);
    const same = anchor?.dataset.entry && nodes.find((item) => item.dataset.entry === anchor.dataset.entry);
    if (following) this.followLog();
    else if (same) this.scroll.scrollTop += same.getBoundingClientRect().top - this.scroll.getBoundingClientRect().top - relative;
    else this.scroll.scrollTop = top;
  }
}
