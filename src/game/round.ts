import { POWER_NAMES, type Campaign, type EncounterZone, type PowerUp, type Spawn, type Wave } from './campaign.ts';
import { containsZone, FIELD_HEIGHT, PADDING, playerRadiusAtLevel, projectArenaPoint, SIZE_GROWTH, sweepWall, TARGET_RADIUS, wallBounds,
  type Bounds, type Point } from './arena-geometry.ts';
import { WaveSequence } from './wave-sequence.ts';
import { GameplayRuntime } from './gameplay.ts';
import { hasReachedTime, PICKUP_READY_AGE } from './timing.ts';
import { FRUIT_PER_LEVEL, FRUIT_POINT_SCALE, MAX_PICKUP_SPEED_PENALTY, SCORE_POINT_SCALE, type PlaytestStart } from './playtest.ts';
import type { DebugDetail, PlaytestHistory } from './playtest-debug.ts';

export { FRUIT_PER_LEVEL, FRUIT_POINT_SCALE } from './playtest.ts';
export { FIELD_HEIGHT, PADDING, type Point } from './arena-geometry.ts';
export type Flavor = 'bao' | 'berry' | 'citrus';
export type TokenKind = Flavor | 'rotten' | 'deadly' | 'shield';

interface TokenMotion extends Point {
  id: number;
  age: number;
  ttl: number;
  vx: number;
  vy: number;
}

export type Token = TokenMotion & (
  | { kind: Flavor; sizeLevel: number }
  | { kind: 'rotten' }
  | { kind: 'deadly' }
  | { kind: 'shield' }
  | { kind: 'powerup'; power: PowerUp }
);

export interface Train extends Point {
  id: number;
  horizontal: boolean;
  direction: 1 | -1;
  warning: number;
  speed: number;
}

export type RoundEvent =
  | { kind: 'snack'; token: Token; points: number; multiplierTenths: number }
  | { kind: 'rotten'; token: Token; pointsLost: number; lifeLost: boolean }
  | { kind: 'deadly' | 'shield'; token: Token }
  | { kind: 'train-impact'; outcome: 'life-lost' | 'shield-broken' | 'knockback' }
  | { kind: 'level-up'; level: number; points: number }
  | { kind: 'powerup' | 'task-complete' | 'task-restart'; label: string }
  | { kind: 'campaign-clear' }
  | { kind: 'end' };

export interface PlaytestEntry {
  seconds: number;
  stage: string;
  wave: string;
  message: string;
}

export const WIDE_FIELD = 960;
export const NARROW_FIELD = 540;
export const FLAVORS: readonly Flavor[] = ['bao', 'berry', 'citrus'];
export const TRAIN_HALF_LENGTH = 45;
export const TRAIN_HALF_WIDTH = 19;
export const ROTTEN_PROGRESS_LOSS = 1.25 * FRUIT_POINT_SCALE;
export const LEVEL_BONUS = 50;
export const SHIELD_DURATION = 4;
const TRAIN_FREQUENCY_MULTIPLIER = 1.5;
const FRUIT_MIN_SPEED = 75;
const FRUIT_MAX_SPEED = 130;
const FRESH_SPEED_PENALTY = 1.4025;
const ROTTEN_SPEED_RELIEF = 5.775;
const TOKEN_RADIUS = 14;
const FRUIT_SCORE_GROWTH = 1.25;
const ROTTEN_SCORE_MULTIPLIER = 1.25;
const PROGRESS_PER_LEVEL = FRUIT_PER_LEVEL * FRUIT_POINT_SCALE;
const FRESH_SIZE_WEIGHTS = [55, 25, 13, 7] as const;
const MAX_SIZE_LEVEL_GAP = FRESH_SIZE_WEIGHTS.length - 1;

export function formatScore(hundredths: number): string {
  return (hundredths / SCORE_POINT_SCALE).toFixed(2);
}

function baseFruitScoreHundredths(sizeLevel: number): number {
  return SCORE_POINT_SCALE * FRUIT_SCORE_GROWTH ** (sizeLevel - 1);
}

const clamp = (number: number, min: number, max: number) => Math.min(Math.max(number, min), max);

export class Round {
  readonly player = { x: 0, y: 0, facing: 1, vx: 0, vy: 0 };
  readonly tokens: Token[] = [];
  readonly trains: Train[] = [];
  score = 0;
  peakScore = 0;
  lives = 3;
  shieldTime = 0;
  seconds = 0;
  level = 1;
  levelProgressHundredths = 0;
  globalStreak = 0;
  bestGlobalStreak = 0;
  localStreak = 0;
  lastFruit: Flavor | null = null;
  trainRecovery = 0;
  rottenFlash = 0;
  width: number;
  private pickupSpeedPenalty = 0;
  private nextToken = 0.45;
  private nextTrain = 3.2 / TRAIN_FREQUENCY_MULTIPLIER;
  private nextShield = 6.5;
  private nextId = 1;
  private readonly random: () => number;
  private readonly onPlaytestEntry?: (entry: PlaytestEntry) => void;
  private readonly history?: PlaytestHistory;
  private readonly fruitCounts: Record<Flavor, number> = { bao: 0, berry: 0, citrus: 0 };
  private readonly struckBy = new Set<number>();
  private readonly knockback = { x: 0, y: 0 };
  private stageIndex = 0;
  private waveIndex = 0;
  private waveStarted = 0;
  private wavePickups = 0;
  private bossHits = 0;
  private switchCloses = 0;
  private switchOpens: number | undefined;
  private switchArmed = true;
  private switchLogged = false;
  private pendingStart = '';
  private sequence?: WaveSequence;
  private gameplayState?: GameplayRuntime;
  private debugTick = 0;
  private attempt = 0;
  private attemptRetired = false;
  private lifeLossCount = 0;
  gameplayFault = '';
  private zoneLocations: EncounterZone[] = [];
  private dodgedTrains = 0;
  private effects: Partial<Record<'haste' | 'slow', { until: number; strength: number }>> = {};
  campaignCleared = false;
  walls: Bounds[] = [];
  readonly campaign?: Campaign;

  constructor(width: number, random = Math.random, campaign?: Campaign,
    onPlaytestEntry?: (entry: PlaytestEntry) => void, start?: PlaytestStart, history?: PlaytestHistory) {
    this.width = width;
    this.random = random;
    this.campaign = campaign;
    this.onPlaytestEntry = onPlaytestEntry;
    this.history = history;
    this.player.x = width / 2;
    this.player.y = FIELD_HEIGHT / 2;
    if (campaign) {
      if (start) {
        this.level = start.level;
        this.levelProgressHundredths = start.progress;
        this.lives = start.lives;
        this.score = this.peakScore = start.score;
        this.pickupSpeedPenalty = start.slowdown;
      }
      this.enterStage();
      return;
    }
    this.spawnToken('bao', 0);
    this.spawnToken('berry', 1);
    this.spawnToken('citrus', 2);
    this.spawnToken('bao', 3);
  }

  get ended(): boolean {
    return this.lives === 0 || this.campaignCleared || Boolean(this.gameplayFault);
  }

  get stagesCleared(): number {
    return this.stageIndex + Number(this.campaignCleared);
  }

  get decor() {
    return this.campaign?.[this.stageIndex].decor;
  }

  get gameplayObjects() {
    return this.gameplayState?.entities.values() ?? [];
  }

  get debugBoundary(): string {
    return `${this.debugWave}/${this.attempt}/${this.ended}/${Boolean(this.pendingStart)}`;
  }

  get debugWave(): string { return `${this.stageIndex}/${this.waveIndex}`; }

  inspect(offset: number, limit: number) {
    if (!this.history || !this.campaign || !this.sequence) return undefined;
    const { goal, amount } = this.wave;
    const ended = this.ended;
    const end = offset + limit;
    const trainStart = Math.max(0, offset - this.tokens.length);
    const trainEnd = Math.max(0, end - this.tokens.length);
    return {
      tick: this.debugTick, seconds: this.seconds, stage: this.campaign[this.stageIndex].name,
      wave: this.wave.name, stageNumber: this.stageIndex + 1, waveNumber: this.waveIndex + 1, attempt: this.attempt,
      phase: ended ? 'ended' : !this.pendingStart ? 'active' : this.attemptActive ? 'ready' : 'waiting',
      startsAt: this.waveStarted, objective: this.describeObjective(ended ? 'final' : 'inspection'), goal, amount,
      collected: this.wavePickups, hits: this.bossHits,
      boss: goal === 'boss' ? { open: this.switchOpen, armed: this.switchArmed, opens: this.switchOpens, closes: this.switchCloses } : undefined,
      fault: this.gameplayFault, cleared: this.campaignCleared,
      player: { x: this.player.x, y: this.player.y, vx: this.player.vx, vy: this.player.vy, radius: this.playerRadius, lives: this.lives },
      pickups: { total: this.tokens.length, rows: this.tokens.slice(offset, end).map(({ id, kind, x, y, age, ttl }) =>
        ({ id, kind, x, y, ready: age >= PICKUP_READY_AGE, remaining: Math.max(0, ttl - age) })) },
      trains: { total: this.trains.length, rows: this.trains.slice(trainStart, trainEnd).map(({ id, x, y, horizontal, warning, direction, speed }) =>
        ({ id, x, y, horizontal, warning: Math.max(0, warning), direction, speed, checkedHit: this.struckBy.has(id) })) },
      zones: { total: this.zoneLocations.length, rows: this.zoneLocations.slice(offset, offset + limit).map((zone) =>
        ({ id: zone.id, name: zone.name, shape: zone.shape ?? 'circle', inside: this.insideZone(zone),
          entered: this.sequence!.hasEnteredZone(zone.id), active: !ended && this.attemptActive
            && this.sequence!.task?.kind === 'hold' && this.sequence!.task.zoneId === zone.id })) },
      sequence: this.sequence.inspect(this.seconds, offset, limit), gameplay: this.gameplayState?.inspect(offset, limit, ended),
    };
  }

  debugTrainLanes() {
    return this.wave.spawns.flatMap((spawn) => {
      if (spawn.kind !== 'train') return [];
      const { direction, point, onZone, afterTask } = spawn;
      const horizontal = direction === 'right' || direction === 'left';
      const position = this.arenaPoint(point);
      return [{ horizontal, across: horizontal ? position.y : position.x, direction, onZone, afterTask }];
    });
  }

  get debugArenaWidth(): number { return this.width; }
  debugCueDormant(trigger: Pick<Spawn, 'onZone' | 'afterTask'>): boolean { return this.sequence?.isDormant(trigger) ?? false; }
  trainCanContact(train: Train): boolean { return train.warning <= 0 && !this.struckBy.has(train.id); }
  pickupCanContact(token: Token): boolean { return token.age >= PICKUP_READY_AGE; }
  pickupRadius(token: Token): number { return TOKEN_RADIUS * this.tokenScale(token); }
  trainHalfExtents(train: Train) {
    return { x: (train.horizontal ? TRAIN_HALF_LENGTH : TRAIN_HALF_WIDTH) * this.sizeMultiplier,
      y: (train.horizontal ? TRAIN_HALF_WIDTH : TRAIN_HALF_LENGTH) * this.sizeMultiplier };
  }

  private get wave(): Wave {
    return this.campaign![this.stageIndex].waves[this.waveIndex];
  }

  private get attemptActive(): boolean {
    return hasReachedTime(this.seconds, this.waveStarted);
  }

  get bossSwitch(): Point | null {
    return this.campaign && this.wave.goal === 'boss' && this.wave.target ? this.arenaPoint(this.wave.target) : null;
  }

  get switchOpen(): boolean {
    return this.switchOpens !== undefined && this.seconds >= this.switchOpens && this.switchCloses > this.seconds;
  }

  get taskBeacon(): Point | null {
    const task = this.sequence?.task;
    return task?.kind === 'reach' && task.point && this.attemptActive
      ? this.arenaPoint(task.point) : null;
  }

  get zones(): (EncounterZone & { active: boolean; entered: boolean })[] {
    const task = this.sequence?.task;
    return this.zoneLocations.map((zone) => ({
      ...zone,
      active: this.attemptActive && task?.kind === 'hold' && zone.id === task.zoneId,
      entered: this.sequence!.hasEnteredZone(zone.id),
    }));
  }

  private insideZone(zone: EncounterZone): boolean {
    return containsZone(zone, zone.point, this.player);
  }

  private insideHoldZone(): boolean {
    const task = this.sequence?.task;
    return task?.kind === 'hold' && this.zoneLocations.some((zone) => zone.id === task.zoneId && this.insideZone(zone));
  }

  get activePowers(): string {
    return (['haste', 'slow'] as const).flatMap((kind) => {
      const effect = this.effects[kind];
      return effect && effect.until > this.seconds ? [`${POWER_NAMES[kind]} ${Math.ceil(effect.until - this.seconds)}s`] : [];
    }).join(' · ');
  }

  get objective(): string {
    return this.describeObjective('hud');
  }

  private describeObjective(detail: Parameters<WaveSequence['description']>[1]): string {
    if (!this.campaign) return '';
    const { name, goal, amount } = this.wave;
    const label = `${this.campaign[this.stageIndex].name} · ${name}`;
    const task = this.attemptActive ? this.sequence?.description(this.seconds, detail) : '';
    if (goal === 'boss') {
      const next = !this.attemptActive ? `Next attack in ${Math.ceil(this.waveStarted - this.seconds)}s`
        : task || (this.switchOpen ? `${this.switchArmed ? 'Touch the switch!' : 'Step off the switch'} · ${Math.ceil(this.switchCloses - this.seconds)}s`
          : this.switchOpens !== undefined ? `Switch opens in ${Math.ceil(this.switchOpens - this.seconds)}s` : 'Dodge the attack');
      return `${label} · Hits ${this.bossHits}/${amount} · ${next}`;
    }
    if (!this.attemptActive) return `${label} · Restart in ${Math.ceil(this.waveStarted - this.seconds)}s`;
    if (task) return `${label} · ${task}`;
    if (goal === 'scripted') return `${label} · ${this.gameplayState?.objectiveName ?? 'Scripted objective'}`;
    if (goal === 'collect') return `${label} · Snacks ${this.wavePickups}/${amount}`;
    return `${label} · Survive ${Math.max(0, Math.ceil(amount - Math.max(0, this.seconds - this.waveStarted)))}s`;
  }

  private arenaPoint(point: Point): Point {
    return projectArenaPoint(point, this.width);
  }

  private enterStage(): void {
    const stage = this.campaign![this.stageIndex];
    this.walls = stage.walls.map((wall) => wallBounds(wall, this.width));
    Object.assign(this.player, this.arenaPoint(stage.start), { vx: 0, vy: 0, facing: 1 });
    Object.assign(this.knockback, { x: 0, y: 0 });
    this.enterWave();
  }

  private enterWave(): void {
    this.attempt = 0;
    this.wavePickups = 0;
    this.bossHits = 0;
    this.switchArmed = true;
    this.zoneLocations = (this.wave.zones ?? []).map((zone) => ({ ...zone, point: this.arenaPoint(zone.point) }));
    this.sequence = new WaveSequence(this.wave);
    this.restartPattern();
    this.pendingStart = 'Wave started';
  }

  private restartPattern(delay = 0, preserveTasks = false): void {
    if (this.attempt) this.retireDebug('attempt restarted');
    this.attempt++;
    this.attemptRetired = false;
    this.waveStarted = this.seconds + delay;
    this.switchOpens = undefined;
    this.switchCloses = 0;
    this.switchLogged = false;
    this.pendingStart = this.wave.goal === 'boss' ? 'Boss attack restarted' : 'Wave restarted';
    this.sequence!.start(this.waveStarted, preserveTasks);
    this.gameplayState = this.wave.gameplay ? new GameplayRuntime(this.wave.gameplay, this.width, this.sequence!.completedTaskIDs,
      this.history && { tick: () => this.debugTick, record: (message, detail) => this.note(message, detail, false) }) : undefined;
    this.tokens.length = 0;
    this.trains.length = 0;
    this.struckBy.clear();
    if (this.history) this.note('Attempt ready', { kind: 'attempt', phase: 'ready' }, false);
  }

  retireDebug(reason: string, ended = false): void {
    if (!this.history || this.attemptRetired) return;
    this.attemptRetired = true;
    this.gameplayState?.retire(reason);
    this.note(reason, { kind: 'attempt', phase: ended ? 'ended' : 'retired', reason }, false);
  }

  private note(message: string, detail?: DebugDetail, legacy = true): number | undefined {
    const stage = this.campaign?.[this.stageIndex];
    if (stage && (this.history || this.onPlaytestEntry)) {
      const entry = { seconds: this.seconds, stage: stage.name, wave: this.wave.name, message };
      if (legacy) this.onPlaytestEntry?.(entry);
      return this.history?.record({ ...entry, tick: this.debugTick, stageIndex: this.stageIndex, waveIndex: this.waveIndex,
        attempt: this.attempt, detail }, legacy);
    }
  }

  private noteTaskStart(): void {
    const task = this.sequence?.task;
    if (task) this.note(`Task started: ${task.name}`);
  }

  private spawnAuthored(event: Spawn): void {
    const point = this.arenaPoint(event.point);
    if (event.kind === 'train') {
      const horizontal = event.direction === 'right' || event.direction === 'left';
      const direction = event.direction === 'left' || event.direction === 'up' ? -1 : 1;
      const slice = horizontal ? point.y / FIELD_HEIGHT : point.x / this.width;
      const train = this.spawnTrain(horizontal, direction, slice, event.warning, event.speed ?? 235);
      this.note(`${trainName(train)} ${event.warning ? 'warning started' : 'entered'}`);
      return;
    }
    const { kind } = event;
    const motion = { ...point, id: this.nextId++, age: 0, ttl: event.lifetime || Infinity, vx: 0, vy: 0 };
    if (kind === 'powerup') this.tokens.push({ ...motion, kind, power: event.power });
    else if (kind === 'bao' || kind === 'berry' || kind === 'citrus') this.tokens.push({ ...motion, kind, sizeLevel: this.level });
    else this.tokens.push({ ...motion, kind });
    this.note(`${pickupName(this.tokens[this.tokens.length - 1])} spawned`);
  }

  private advanceCampaign(events: RoundEvent[], holdStart: number, dt: number, legacyHurt: boolean, zoneEntries: string[]): void {
    const { goal, amount, window, bossDelay = 0, bossRest = 0, tasksOnce = false } = this.wave;
    const snacks = events.filter(({ kind }) => kind === 'snack').length;
    this.wavePickups += snacks;
    const beacon = this.taskBeacon;
    const reached = Boolean(beacon && Math.hypot(this.player.x - beacon.x, this.player.y - beacon.y) < this.playerRadius + TARGET_RADIUS);
    const task = this.sequence!.task;
    const taskState = this.sequence!.update(this.seconds, snacks, this.dodgedTrains, reached,
      this.insideHoldZone() ? holdStart : undefined);
    if (taskState === 'expired') {
      this.note(`Task timed out: ${task!.name}`);
      this.wavePickups = 0;
      this.restartPattern(bossRest);
      events.push({ kind: 'task-restart', label: 'Task timed out · Wave restarted' });
      return;
    }
    if (taskState === 'advanced') {
      this.note(`Task completed: ${task!.name}`);
      this.noteTaskStart();
      events.push({ kind: 'task-complete', label: 'Task complete' });
    }
    if (this.gameplayState) {
      const entered = new Set(this.zoneLocations.filter((zone) => this.sequence!.hasEnteredZone(zone.id)).map(({ id }) => id));
      const inside = new Set(this.zoneLocations.filter((zone) => this.insideZone(zone)).map(({ id }) => id));
      try {
        if (this.gameplayState.sample(dt, this.player, this.playerRadius, zoneEntries, entered, inside,
          taskState === 'advanced' ? task?.id : undefined, legacyHurt, (message, detail) => this.note(message, detail))) {
          this.clearStreaks();
          this.note('Gameplay hazard damaged the player');
          this.loseLife(events);
          if (this.ended) return;
        }
      } catch (error) {
        this.gameplayFault = (error as Error).message;
        this.note(`Gameplay error: ${this.gameplayFault}`);
        events.push({ kind: 'end' });
        return;
      }
    }
    if (this.sequence!.task) return;
    if (goal === 'scripted' && !this.gameplayState?.complete) return;
    if (goal === 'survive' && this.seconds - this.waveStarted < amount - 1e-9) return;
    if (goal === 'collect' && this.wavePickups < amount) return;
    if (goal === 'boss') {
      const target = this.bossSwitch!;
      const attacksPending = this.sequence!.attacksPending || this.trains.length > 0;
      if (attacksPending && this.switchOpens !== undefined && this.switchCloses > this.seconds) {
        this.switchOpens = undefined;
        this.switchCloses = 0;
        this.switchLogged = false;
        this.note('Boss switch interrupted by a zone attack');
      }
      if (this.switchOpens === undefined && !attacksPending) {
        this.switchOpens = this.seconds + bossDelay;
        this.switchCloses = this.switchOpens + window;
      }
      if (this.switchOpen && !this.switchLogged) {
        this.switchLogged = true;
        this.note('Boss switch opened');
      }
      const touching = Math.hypot(this.player.x - target.x, this.player.y - target.y) < this.playerRadius + TARGET_RADIUS;
      if (!touching) this.switchArmed = true;
      if (this.switchOpen && this.switchArmed && touching) {
        this.bossHits++;
        this.note(`Boss switch hit (${this.bossHits}/${amount})`);
        this.switchArmed = false;
        if (this.bossHits < amount) this.restartPattern(bossRest, tasksOnce);
      } else if (this.switchCloses && this.seconds >= this.switchCloses) {
        this.note('Boss switch window expired');
        this.restartPattern(bossRest, tasksOnce);
      }
      if (this.bossHits < amount) return;
    }
    this.note('Wave cleared');
    if (this.waveIndex + 1 < this.campaign![this.stageIndex].waves.length) {
      this.retireDebug('wave cleared');
      this.waveIndex++;
      this.enterWave();
    } else if (this.stageIndex + 1 < this.campaign!.length) {
      this.retireDebug('stage cleared');
      this.stageIndex++;
      this.waveIndex = 0;
      this.enterStage();
    } else {
      this.campaignCleared = true;
      events.push({ kind: 'campaign-clear' });
    }
  }

  get shielded(): boolean {
    return this.shieldTime > 0;
  }

  get sizeMultiplier(): number {
    return SIZE_GROWTH ** (this.level - 1);
  }

  get localMultiplierTenths(): number {
    return this.localStreak < 3 ? 10 : this.localStreak + 9;
  }

  get favoriteFruits(): { flavor: Flavor; count: number }[] {
    return FLAVORS.map((flavor) => ({ flavor, count: this.fruitCounts[flavor] }))
      .filter(({ count }) => count > 0)
      .sort((a, b) => b.count - a.count)
      .slice(0, 2);
  }

  tokenScale(token: Token): number {
    return 'sizeLevel' in token ? SIZE_GROWTH ** (token.sizeLevel - 1) : this.sizeMultiplier;
  }

  get speedMultiplier(): number {
    return 1.15 ** (this.level - 1);
  }

  get playerRadius(): number {
    return playerRadiusAtLevel(this.level, this.width);
  }

  resize(width: number): void {
    if (this.width === width) return;
    const ratio = width / this.width;
    this.player.x *= ratio;
    const offset = (width - this.width) / 2;
    for (const token of this.tokens) {
      if (token.kind === 'shield') token.x = clamp(token.x * ratio, PADDING.x + TOKEN_RADIUS, width - PADDING.x - TOKEN_RADIUS);
      else token.x += offset;
    }
    for (const train of this.trains) train.x *= ratio;
    this.width = width;
  }

  step(dt: number, input: Point): RoundEvent[] {
    if (this.ended) return [];
    if (this.history) this.debugTick++;
    const events: RoundEvent[] = [];
    const losses = this.lifeLossCount;
    const startedInHoldZone = this.insideHoldZone();
    this.seconds += dt;
    if (this.shielded) {
      const remaining = this.shieldTime - dt;
      this.shieldTime = remaining > 1e-9 ? remaining : 0;
    }
    this.trainRecovery = Math.max(0, this.trainRecovery - dt);
    this.rottenFlash = Math.max(0, this.rottenFlash - dt);
    const activeAttempt = this.attemptActive;
    const zoneEntries: string[] = [];
    const zonesAtStart = activeAttempt && this.pendingStart ? this.zoneLocations.filter((zone) => this.insideZone(zone)) : undefined;
    if (activeAttempt) this.gameplayState?.beforeMove(dt, this.player, this.playerRadius, this.walls, (message, detail) => this.note(message, detail));
    this.movePlayer(dt, input);

    if (this.sequence) {
      if (this.pendingStart && activeAttempt) {
        this.note(this.pendingStart);
        this.pendingStart = '';
        this.noteTaskStart();
      }
      if (activeAttempt) {
        for (const zone of this.zoneLocations) {
          if (!this.sequence.hasEnteredZone(zone.id) && (this.insideZone(zone) || zonesAtStart?.includes(zone))) {
            this.sequence.enterZone(zone.id, this.seconds);
            if (this.gameplayState) zoneEntries.push(zone.id);
            this.note(`Zone entered: ${zone.name}`);
          }
        }
      }
      this.sequence.spawnReady(this.seconds, (spawn) => this.spawnAuthored(spawn));
    } else {
      this.spawnArcadeObjects();
    }

    const startLevel = this.level;
    this.updateTokens(dt, events);
    if (this.level !== startLevel) {
      for (let index = this.tokens.length - 1; index >= 0; index--) {
        const token = this.tokens[index];
        if (this.isOutgrownFruit(token)) {
          if (this.history || this.onPlaytestEntry) this.note(`${pickupName(token)} outgrown`);
          this.tokens.splice(index, 1);
        }
      }
    }
    this.dodgedTrains = 0;
    if (!this.ended) this.updateTrains(dt, events);
    if (this.campaign && activeAttempt && !this.ended) {
      this.advanceCampaign(events, this.seconds - (startedInHoldZone ? dt : 0), dt, losses !== this.lifeLossCount, zoneEntries);
    }
    if (this.lives === 0) this.note('Run ended: no lives left');
    if (this.ended) this.retireDebug(this.campaignCleared ? 'run cleared' : this.gameplayFault ? 'gameplay fault' : 'run ended', true);
    return events;
  }

  private spawnArcadeObjects(): void {
    if (this.seconds >= this.nextToken) {
      this.nextToken = this.seconds + Math.max(0.46, 0.96 - (this.level - 1) * 0.065);
      if (this.tokens.length < 20) this.spawnToken();
    }
    if (this.seconds >= this.nextShield && !this.tokens.some(({ kind }) => kind === 'shield')) {
      this.nextShield = this.seconds + (this.spawnToken('shield') ? 17 : 0.4);
    }
    if (this.seconds >= this.nextTrain) {
      this.nextTrain = this.seconds + Math.max(1.05, 3.9 - (this.level - 1) * 0.39) / TRAIN_FREQUENCY_MULTIPLIER;
      this.spawnTrain();
      if (this.level >= 5 && this.random() < 0.34) this.spawnTrain();
    }
  }

  private movePlayer(dt: number, input: Point): void {
    const player = this.player;
    const length = Math.max(1, Math.hypot(input.x, input.y));
    const multiplier = this.speedMultiplier;
    const radius = this.playerRadius;
    const control = Math.hypot(this.knockback.x, this.knockback.y) > 130 * multiplier ? 0.36 : 1;
    const haste = this.effects.haste;
    const boost = haste && haste.until > this.seconds ? 1 + haste.strength / 100 : 1;
    const speed = (278 - this.pickupSpeedPenalty) * control * multiplier * boost;
    const easing = 1 - Math.exp(-22 * dt);
    player.vx += (input.x / length * speed - player.vx) * easing;
    player.vy += (input.y / length * speed - player.vy) * easing;
    if (Math.abs(input.x) > 0.1) player.facing = Math.sign(input.x);
    const nextX = player.x + (player.vx + this.knockback.x) * dt;
    const nextY = player.y + (player.vy + this.knockback.y) * dt;
    player.x = this.stopAtWall('x', 'y', clamp(nextX, PADDING.x + radius, this.width - PADDING.x - radius), radius);
    player.y = this.stopAtWall('y', 'x', clamp(nextY, PADDING.y + radius, FIELD_HEIGHT - PADDING.y - radius), radius);
    const drag = Math.exp(-6 * dt);
    this.knockback.x *= (player.x === nextX ? 1 : -0.32) * drag;
    this.knockback.y *= (player.y === nextY ? 1 : -0.32) * drag;
  }

  private stopAtWall(axis: keyof Point, across: keyof Point, next: number, radius: number): number {
    const from = this.player[axis];
    for (const wall of this.walls) {
      next = sweepWall(wall, axis, from, this.player[across], next, radius);
    }
    for (const door of this.gameplayState?.walls ?? []) next = sweepWall(door, axis, from, this.player[across], next, radius);
    return next;
  }

  private chooseToken(): TokenKind {
    const roll = this.random();
    const rottenChance = Math.min(0.24, 0.13 + (this.level - 1) * 0.016);
    const deadlyChance = Math.min(0.19, 0.10 + (this.level - 1) * 0.012);
    if (roll < rottenChance) return 'rotten';
    if (roll < rottenChance + deadlyChance) return 'deadly';
    return FLAVORS[Math.floor(this.random() * FLAVORS.length)];
  }

  private chooseFreshSizeLevel(): number {
    const weights = FRESH_SIZE_WEIGHTS.slice(0, this.level);
    if (weights.length === 1) return this.level;
    let roll = this.random() * weights.reduce((total, weight) => total + weight, 0);
    for (const [gap, weight] of weights.entries()) {
      if (roll < weight) return this.level - gap;
      roll -= weight;
    }
    return this.level - weights.length + 1;
  }

  private isOutgrownFruit(token: Token): boolean {
    return !this.campaign && 'sizeLevel' in token && this.level - token.sizeLevel > MAX_SIZE_LEVEL_GAP;
  }

  private spawnToken(kind = this.chooseToken(), edge?: number): boolean {
    const shield = kind === 'shield';
    const sizing = kind === 'shield' || kind === 'rotten' || kind === 'deadly'
      ? { kind }
      : { kind, sizeLevel: this.chooseFreshSizeLevel() };
    const origin = shield ? this.randomArenaPoint() : this.fruitEntry(edge ?? Math.floor(this.random() * 4));
    const spawnScale = SIZE_GROWTH ** ((sizing.sizeLevel ?? this.level) - 1);
    const clearance = this.playerRadius + (shield ? 49 : TOKEN_RADIUS * spawnScale);
    if (Math.hypot(origin.x - this.player.x, origin.y - this.player.y) < clearance) return false;
    if (this.tokens.some((token) => Math.hypot(origin.x - token.x, origin.y - token.y) < 35)) return false;

    const target = shield ? null : this.randomArenaPoint();
    const direction = target ? Math.atan2(target.y - origin.y, target.x - origin.x) : this.random() * Math.PI * 2;
    const speed = shield ? 15 : FRUIT_MIN_SPEED + this.random() * (FRUIT_MAX_SPEED - FRUIT_MIN_SPEED);
    this.tokens.push({
      ...origin, ...sizing, id: this.nextId++, age: 0,
      ttl: shield ? 12 + this.random() * 4 : Infinity,
      vx: Math.cos(direction) * speed, vy: Math.sin(direction) * speed,
    });
    return true;
  }

  private randomArenaPoint(): Point {
    const x = PADDING.x + 30;
    const y = PADDING.y + 30;
    return { x: x + this.random() * (this.width - 2 * x), y: y + this.random() * (FIELD_HEIGHT - 2 * y) };
  }

  private fruitEntry(edge: number): Point {
    const along = this.random();
    if (edge === 0) return { x: along * this.width, y: 0 };
    if (edge === 1) return { x: this.width, y: along * FIELD_HEIGHT };
    if (edge === 2) return { x: along * this.width, y: FIELD_HEIGHT };
    return { x: 0, y: along * FIELD_HEIGHT };
  }

  private updateTokens(dt: number, events: RoundEvent[]): void {
    const distanceTime = dt * this.speedMultiplier;
    for (let index = this.tokens.length - 1; index >= 0; index--) {
      const token = this.tokens[index];
      token.age += dt;
      const expired = hasReachedTime(token.age, token.ttl);
      if (expired || this.isOutgrownFruit(token)) {
        if (this.history || this.onPlaytestEntry) this.note(`${pickupName(token)} ${expired ? 'expired' : 'outgrown'}`);
        this.tokens.splice(index, 1);
        continue;
      }
      const tokenRadius = this.pickupRadius(token);
      const nextX = token.x + token.vx * distanceTime;
      const nextY = token.y + token.vy * distanceTime;
      if (token.kind === 'shield') {
        token.x = clamp(nextX, PADDING.x + TOKEN_RADIUS, this.width - PADDING.x - TOKEN_RADIUS);
        token.y = clamp(nextY, PADDING.y + TOKEN_RADIUS, FIELD_HEIGHT - PADDING.y - TOKEN_RADIUS);
        if (token.x !== nextX) token.vx *= -1;
        if (token.y !== nextY) token.vy *= -1;
      } else if (nextX < -tokenRadius || nextX > this.width + tokenRadius || nextY < -tokenRadius || nextY > FIELD_HEIGHT + tokenRadius) {
        this.tokens.splice(index, 1);
        continue;
      } else {
        token.x = nextX;
        token.y = nextY;
      }
      if (!this.pickupCanContact(token) || Math.hypot(token.x - this.player.x, token.y - this.player.y) >= this.playerRadius + tokenRadius) continue;
      this.tokens.splice(index, 1);
      if (this.history || this.onPlaytestEntry) this.note(`${pickupName(token)} collected`);

      if (token.kind === 'powerup') {
        const { label, effect, duration, strength } = token.power;
        if (effect === 'heal') this.lives = Math.min(3, this.lives + 1);
        else if (effect === 'guard') this.shieldTime = Math.max(this.shieldTime, duration);
        else this.effects[effect] = { until: this.seconds + duration, strength };
        events.push({ kind: 'powerup', label });
        continue;
      }
      if (token.kind === 'shield') {
        this.shieldTime = SHIELD_DURATION;
        events.push({ kind: 'shield', token });
        continue;
      }

      if (token.kind === 'deadly') {
        this.clearStreaks();
        events.push({ kind: 'deadly', token });
        this.loseLife(events);
        if (this.ended) return;
        continue;
      }

      if (token.kind === 'rotten') {
        const penalty = Math.round(baseFruitScoreHundredths(this.level) * ROTTEN_SCORE_MULTIPLIER);
        const pointsLost = Math.min(this.score, penalty);
        const lifeLost = this.levelProgressHundredths === 0;
        this.score -= pointsLost;
        this.levelProgressHundredths = Math.max(0, this.levelProgressHundredths - ROTTEN_PROGRESS_LOSS);
        this.pickupSpeedPenalty = Math.max(0, this.pickupSpeedPenalty - ROTTEN_SPEED_RELIEF);
        this.rottenFlash = 0.45;
        this.clearStreaks();
        events.push({ kind: 'rotten', token, pointsLost, lifeLost });
        if (lifeLost) this.loseLife(events);
        if (this.ended) return;
        continue;
      }

      this.globalStreak++;
      this.bestGlobalStreak = Math.max(this.bestGlobalStreak, this.globalStreak);
      this.localStreak = this.lastFruit === token.kind ? this.localStreak + 1 : 1;
      this.lastFruit = token.kind;
      this.fruitCounts[token.kind]++;
      const progress = Math.round(FRUIT_POINT_SCALE * SIZE_GROWTH ** (token.sizeLevel - this.level));
      const multiplierTenths = this.localMultiplierTenths;
      const points = Math.round(baseFruitScoreHundredths(token.sizeLevel) * multiplierTenths / 10);
      this.score += points;
      this.pickupSpeedPenalty = Math.min(MAX_PICKUP_SPEED_PENALTY, this.pickupSpeedPenalty + FRESH_SPEED_PENALTY);
      events.push({ kind: 'snack', token, points, multiplierTenths });
      this.levelProgressHundredths += progress;
      if (this.levelProgressHundredths >= PROGRESS_PER_LEVEL) {
        this.level++;
        this.levelProgressHundredths -= PROGRESS_PER_LEVEL;
        this.score += LEVEL_BONUS;
        events.push({ kind: 'level-up', level: this.level, points: LEVEL_BONUS });
      }
      this.peakScore = Math.max(this.peakScore, this.score);
    }
  }

  private spawnTrain(
    horizontal = this.random() < 0.67,
    direction: Train['direction'] = this.random() < 0.5 ? 1 : -1,
    slice = 0.23 + this.random() * 0.54,
    warning = 0.86,
    speed = 215 + this.random() * 45,
  ): Train {
    const entry = 56 * this.sizeMultiplier;
    const train = {
      id: this.nextId++, horizontal, direction, warning,
      x: horizontal ? (direction === 1 ? -entry : this.width + entry) : this.width * slice,
      y: horizontal ? FIELD_HEIGHT * slice : (direction === 1 ? -entry : FIELD_HEIGHT + entry),
      speed,
    };
    this.trains.push(train);
    return train;
  }

  private updateTrains(dt: number, events: RoundEvent[]): void {
    const scale = this.sizeMultiplier;
    const slow = this.effects.slow;
    const speed = slow && slow.until > this.seconds ? 1 - slow.strength / 100 : 1;
    const distanceTime = dt * this.speedMultiplier * speed;
    for (let index = this.trains.length - 1; index >= 0; index--) {
      const train = this.trains[index];
      if (train.warning > 0) {
        train.warning -= dt;
        if (train.warning <= 0 && (this.history || this.onPlaytestEntry)) this.note(`${trainName(train)} warning ended`);
        continue;
      }
      const movement = train.speed * train.direction * distanceTime;
      if (train.horizontal) train.x += movement;
      else train.y += movement;

      const position = train.horizontal ? train.x : train.y;
      const end = train.horizontal ? this.width : FIELD_HEIGHT;
      if ((train.direction === 1 && position > end + 56 * scale) || (train.direction === -1 && position < -56 * scale)) {
        this.trains.splice(index, 1);
        const hit = this.struckBy.has(train.id);
        if (this.campaign && !hit) this.dodgedTrains++;
        if (this.history || this.onPlaytestEntry) this.note(`${trainName(train)} exited ${hit ? 'after contact' : 'without contact'}`);
        this.struckBy.delete(train.id);
        continue;
      }
      if (this.struckBy.has(train.id)) continue;

      const { x: halfWidth, y: halfHeight } = this.trainHalfExtents(train);
      const dx = Math.max(0, Math.abs(this.player.x - train.x) - halfWidth);
      const dy = Math.max(0, Math.abs(this.player.y - train.y) - halfHeight);
      if (Math.hypot(dx, dy) >= this.playerRadius) continue;

      this.struckBy.add(train.id);
      if (this.history || this.onPlaytestEntry) this.note(`${trainName(train)} contacted the player`);
      this.clearStreaks();
      this.pushFrom(train);
      if (this.trainRecovery > 0) {
        events.push({ kind: 'train-impact', outcome: 'knockback' });
        continue;
      }
      this.trainRecovery = 1.35;
      if (this.shielded) {
        this.shieldTime = 0;
        events.push({ kind: 'train-impact', outcome: 'shield-broken' });
        continue;
      }
      events.push({ kind: 'train-impact', outcome: 'life-lost' });
      this.loseLife(events);
      if (this.ended) {
        this.movePlayer(0.08, { x: 0, y: 0 });
        return;
      }
    }
  }

  private pushFrom(train: Train): void {
    const x = this.player.x - train.x;
    const y = this.player.y - train.y;
    const distance = Math.hypot(x, y);
    const force = 790 * this.speedMultiplier;
    this.knockback.x = force * (distance > 0.01 ? x / distance : train.horizontal ? train.direction : 0);
    this.knockback.y = force * (distance > 0.01 ? y / distance : train.horizontal ? 0 : train.direction);
  }

  private loseLife(events: RoundEvent[]): void {
    this.lifeLossCount++;
    this.lives--;
    if (this.ended) events.push({ kind: 'end' });
  }

  private clearStreaks(): void {
    this.globalStreak = 0;
    this.localStreak = 0;
  }
}

function trainName({ id, direction, horizontal }: Train): string {
  const arrow = horizontal ? (direction === 1 ? '→' : '←') : (direction === 1 ? '↓' : '↑');
  return `Train #${id} ${arrow}`;
}

function pickupName(token: Token): string {
  const label = token.kind === 'powerup' ? token.power.label || POWER_NAMES[token.power.effect]
    : token.kind === 'deadly' || token.kind === 'rotten' ? `${token.kind} fruit` : token.kind;
  return `${label.charAt(0).toUpperCase()}${label.slice(1)} #${token.id}`;
}
