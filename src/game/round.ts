export type Point = { x: number; y: number };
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
  | { kind: 'end' };

export const FIELD_HEIGHT = 600;
export const WIDE_FIELD = 960;
export const NARROW_FIELD = 540;
export const FLAVORS: readonly Flavor[] = ['bao', 'berry', 'citrus'];
export const PADDING = { x: 45, y: 54 };
export const TRAIN_HALF_LENGTH = 45;
export const TRAIN_HALF_WIDTH = 19;
export const FRUIT_POINT_SCALE = 100;
export const FRUIT_PER_LEVEL = 15;
export const ROTTEN_PROGRESS_LOSS = 1.25 * FRUIT_POINT_SCALE;
export const ROTTEN_PENALTY = ROTTEN_PROGRESS_LOSS;
export const LEVEL_BONUS = 50;
export const SHIELD_DURATION = 4;
const TRAIN_FREQUENCY_MULTIPLIER = 1.5;
const FRUIT_MIN_SPEED = 75;
const FRUIT_MAX_SPEED = 130;
const START_RADIUS = 20;
const MAX_RADIUS = 43;
const TOKEN_RADIUS = 14;
const SIZE_GROWTH = 1.1;
const PROGRESS_PER_LEVEL = FRUIT_PER_LEVEL * FRUIT_POINT_SCALE;
const FRESH_SIZE_WEIGHTS = [55, 25, 13, 7] as const;
const MAX_SIZE_LEVEL_GAP = FRESH_SIZE_WEIGHTS.length - 1;

const clamp = (number: number, min: number, max: number) => Math.min(Math.max(number, min), max);

export class Round {
  readonly player = { x: 0, y: 0, radius: START_RADIUS, facing: 1, vx: 0, vy: 0 };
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
  bestLocalStreak = 0;
  localFlavor: Flavor | null = null;
  trainRecovery = 0;
  rottenFlash = 0;
  width: number;
  private nextToken = 0.45;
  private nextTrain = 3.2 / TRAIN_FREQUENCY_MULTIPLIER;
  private nextShield = 6.5;
  private nextId = 1;
  private readonly random: () => number;
  private readonly struckBy = new Set<number>();
  private readonly knockback = { x: 0, y: 0 };

  constructor(width: number, random = Math.random) {
    this.width = width;
    this.random = random;
    this.player.x = width / 2;
    this.player.y = FIELD_HEIGHT / 2;
    this.spawnToken('bao', 0);
    this.spawnToken('berry', 1);
    this.spawnToken('citrus', 2);
    this.spawnToken('bao', 3);
  }

  get ended(): boolean {
    return this.lives === 0;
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

  tokenScale(token: Token): number {
    return 'sizeLevel' in token ? SIZE_GROWTH ** (token.sizeLevel - 1) : this.sizeMultiplier;
  }

  get speedMultiplier(): number {
    return 1.15 ** (this.level - 1);
  }

  get playerRadius(): number {
    const room = Math.min(this.width / 2 - PADDING.x, FIELD_HEIGHT / 2 - PADDING.y);
    return Math.min(this.player.radius * this.sizeMultiplier, room);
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
    const events: RoundEvent[] = [];
    this.seconds += dt;
    if (this.shielded) {
      const remaining = this.shieldTime - dt;
      this.shieldTime = remaining > 1e-9 ? remaining : 0;
    }
    this.trainRecovery = Math.max(0, this.trainRecovery - dt);
    this.rottenFlash = Math.max(0, this.rottenFlash - dt);
    this.movePlayer(dt, input);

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

    const startLevel = this.level;
    this.updateTokens(dt, events);
    if (this.level !== startLevel) {
      for (let index = this.tokens.length - 1; index >= 0; index--) {
        if (this.isOutgrownFruit(this.tokens[index])) this.tokens.splice(index, 1);
      }
    }
    if (!this.ended) this.updateTrains(dt, events);
    return events;
  }

  private movePlayer(dt: number, input: Point): void {
    const player = this.player;
    const length = Math.max(1, Math.hypot(input.x, input.y));
    const multiplier = this.speedMultiplier;
    const radius = this.playerRadius;
    const control = Math.hypot(this.knockback.x, this.knockback.y) > 130 * multiplier ? 0.36 : 1;
    const speed = (278 - (player.radius - START_RADIUS) * 1.65) * control * multiplier;
    const easing = 1 - Math.exp(-22 * dt);
    player.vx += (input.x / length * speed - player.vx) * easing;
    player.vy += (input.y / length * speed - player.vy) * easing;
    if (Math.abs(input.x) > 0.1) player.facing = Math.sign(input.x);
    const nextX = player.x + (player.vx + this.knockback.x) * dt;
    const nextY = player.y + (player.vy + this.knockback.y) * dt;
    player.x = clamp(nextX, PADDING.x + radius, this.width - PADDING.x - radius);
    player.y = clamp(nextY, PADDING.y + radius, FIELD_HEIGHT - PADDING.y - radius);
    const drag = Math.exp(-6 * dt);
    this.knockback.x *= (player.x === nextX ? 1 : -0.32) * drag;
    this.knockback.y *= (player.y === nextY ? 1 : -0.32) * drag;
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
    return 'sizeLevel' in token && this.level - token.sizeLevel > MAX_SIZE_LEVEL_GAP;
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
      if (token.age >= token.ttl || this.isOutgrownFruit(token)) {
        this.tokens.splice(index, 1);
        continue;
      }
      const tokenRadius = TOKEN_RADIUS * this.tokenScale(token);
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
      if (token.age < 0.24 || Math.hypot(token.x - this.player.x, token.y - this.player.y) >= this.playerRadius + tokenRadius) continue;
      this.tokens.splice(index, 1);

      if (token.kind === 'shield') {
        this.shieldTime = SHIELD_DURATION;
        events.push({ kind: 'shield', token });
        continue;
      }

      if (token.kind === 'deadly') {
        events.push({ kind: 'deadly', token });
        this.loseLife(events);
        if (this.ended) return;
        continue;
      }

      if (token.kind === 'rotten') {
        const pointsLost = Math.min(this.score, ROTTEN_PENALTY);
        const lifeLost = this.levelProgressHundredths === 0;
        this.score -= pointsLost;
        this.levelProgressHundredths = Math.max(0, this.levelProgressHundredths - ROTTEN_PROGRESS_LOSS);
        this.player.radius = Math.max(START_RADIUS, this.player.radius - 3.5);
        this.rottenFlash = 0.45;
        events.push({ kind: 'rotten', token, pointsLost, lifeLost });
        if (lifeLost) this.loseLife(events);
        else this.clearStreaks();
        if (this.ended) return;
        continue;
      }

      this.globalStreak++;
      this.bestGlobalStreak = Math.max(this.bestGlobalStreak, this.globalStreak);
      this.localStreak = this.localFlavor === token.kind ? this.localStreak + 1 : 1;
      this.localFlavor = token.kind;
      this.bestLocalStreak = Math.max(this.bestLocalStreak, this.localStreak);
      const basePoints = Math.round(FRUIT_POINT_SCALE * SIZE_GROWTH ** (token.sizeLevel - this.level));
      const multiplierTenths = this.localMultiplierTenths;
      const points = Math.round(basePoints * multiplierTenths / 10);
      this.score += points;
      this.player.radius = Math.min(MAX_RADIUS, this.player.radius + 0.85);
      events.push({ kind: 'snack', token, points, multiplierTenths });
      this.levelProgressHundredths += basePoints;
      if (this.levelProgressHundredths >= PROGRESS_PER_LEVEL) {
        this.level++;
        this.levelProgressHundredths -= PROGRESS_PER_LEVEL;
        this.score += LEVEL_BONUS;
        events.push({ kind: 'level-up', level: this.level, points: LEVEL_BONUS });
      }
      this.peakScore = Math.max(this.peakScore, this.score);
    }
  }

  private spawnTrain(): void {
    const horizontal = this.random() < 0.67;
    const direction = this.random() < 0.5 ? 1 : -1;
    const slice = 0.23 + this.random() * 0.54;
    const entry = 56 * this.sizeMultiplier;
    this.trains.push({
      id: this.nextId++, horizontal, direction, warning: 0.86,
      x: horizontal ? (direction === 1 ? -entry : this.width + entry) : this.width * slice,
      y: horizontal ? FIELD_HEIGHT * slice : (direction === 1 ? -entry : FIELD_HEIGHT + entry),
      speed: 215 + this.random() * 45,
    });
  }

  private updateTrains(dt: number, events: RoundEvent[]): void {
    const scale = this.sizeMultiplier;
    const distanceTime = dt * this.speedMultiplier;
    for (let index = this.trains.length - 1; index >= 0; index--) {
      const train = this.trains[index];
      if (train.warning > 0) {
        train.warning -= dt;
        continue;
      }
      const movement = train.speed * train.direction * distanceTime;
      if (train.horizontal) train.x += movement;
      else train.y += movement;

      const position = train.horizontal ? train.x : train.y;
      const end = train.horizontal ? this.width : FIELD_HEIGHT;
      if ((train.direction === 1 && position > end + 56 * scale) || (train.direction === -1 && position < -56 * scale)) {
        this.trains.splice(index, 1);
        this.struckBy.delete(train.id);
        continue;
      }
      if (this.struckBy.has(train.id)) continue;

      const halfWidth = (train.horizontal ? TRAIN_HALF_LENGTH : TRAIN_HALF_WIDTH) * scale;
      const halfHeight = (train.horizontal ? TRAIN_HALF_WIDTH : TRAIN_HALF_LENGTH) * scale;
      const dx = Math.max(0, Math.abs(this.player.x - train.x) - halfWidth);
      const dy = Math.max(0, Math.abs(this.player.y - train.y) - halfHeight);
      if (Math.hypot(dx, dy) >= this.playerRadius) continue;

      this.struckBy.add(train.id);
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
    this.lives--;
    this.clearStreaks();
    if (this.ended) events.push({ kind: 'end' });
  }

  private clearStreaks(): void {
    this.globalStreak = 0;
    this.localStreak = 0;
    this.localFlavor = null;
  }
}
