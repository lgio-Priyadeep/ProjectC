import Phaser from 'phaser';
import { drawMarket, drawPlayer, drawShieldTimer, drawToken, drawTrain, palette, tokenColor } from './art.ts';
import { CUSTOM_WIDTH, POWER_COLORS, TARGET_RADIUS, WALL_SIZE, type Campaign } from './campaign.ts';
import { FIELD_HEIGHT, formatScore, NARROW_FIELD, Round, SHIELD_DURATION, WIDE_FIELD, type PlaytestEntry, type Point, type RoundEvent, type TokenKind } from './round.ts';
import { SIMULATION_TICK } from './timing.ts';
import type { PlaytestStart } from './playtest.ts';

interface AuthoredRound {
  campaign: Campaign;
  start?: PlaytestStart;
  onPlaytestEntry?: (entry: PlaytestEntry) => void;
}

interface SceneOptions {
  parent: HTMLElement;
  thumbnails: readonly HTMLCanvasElement[];
  input: () => Point;
  onEvent: (event: RoundEvent) => void;
  onFrame: (round: Round) => void;
  onReady: (scene: MarketScene) => void;
}

interface Particle extends Point {
  vx: number;
  vy: number;
  life: number;
  color: number;
}

interface Popup {
  text: Phaser.GameObjects.Text;
  life: number;
}

export class MarketScene extends Phaser.Scene {
  round!: Round;
  running = false;
  private width = WIDE_FIELD;
  private accumulator = 0;
  private world!: Phaser.GameObjects.Graphics;
  private scenery!: Phaser.GameObjects.Image;
  private particles: Particle[] = [];
  private popups: Popup[] = [];
  private idle = 0;
  private preview = true;
  private reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(private options: SceneOptions) {
    super('market');
  }

  create(): void {
    this.scenery = this.add.image(0, 0, '__DEFAULT').setOrigin(0);
    this.world = this.add.graphics();
    this.round = new Round(this.width);
    this.renderMarket();
    this.paintThumbnails();
    this.draw();

    const observer = new ResizeObserver(() => this.resizeField());
    observer.observe(this.options.parent);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => observer.disconnect());
    this.resizeField();
    this.options.onReady(this);
  }

  startRound(authored?: AuthoredRound): void {
    this.reset(false, authored);
    this.running = true;
  }

  showTitle(): void {
    this.reset(true);
    this.running = false;
    this.draw();
  }

  setRunning(running: boolean): void {
    this.running = running;
    this.accumulator = 0;
  }

  update(_time: number, ms: number): void {
    const dt = Math.min(ms / 1_000, 0.08);
    if (!this.running) {
      if (this.preview && !this.reduceMotion) {
        this.idle += dt;
        this.draw();
      }
      return;
    }

    this.accumulator += dt;
    const input = this.options.input();
    while (this.accumulator >= SIMULATION_TICK && this.running) {
      this.accumulator -= SIMULATION_TICK;
      for (const event of this.round.step(SIMULATION_TICK, input)) {
        this.visualFeedback(event);
        this.options.onEvent(event);
      }
    }

    this.updateEffects(dt);
    this.draw();
    this.options.onFrame(this.round);
  }

  private reset(preview: boolean, authored?: AuthoredRound): void {
    const campaign = authored?.campaign;
    this.round = new Round(this.measureWidth(campaign), Math.random, campaign, authored?.onPlaytestEntry, authored?.start);
    this.preview = preview;
    this.accumulator = 0;
    this.particles = [];
    for (const popup of this.popups) popup.text.destroy();
    this.popups = [];
    this.resizeField();
    this.options.onFrame(this.round);
  }

  private measureWidth(campaign?: Campaign): number {
    if (campaign) return CUSTOM_WIDTH;
    const { clientWidth, clientHeight } = this.options.parent;
    if (!clientWidth || !clientHeight) return this.width;
    return Math.round(Phaser.Math.Clamp(clientWidth / clientHeight * FIELD_HEIGHT, NARROW_FIELD, WIDE_FIELD));
  }

  private resizeField(): void {
    const { clientWidth, clientHeight } = this.options.parent;
    if (clientWidth === 0 || clientHeight === 0) return;
    const width = this.measureWidth(this.round.campaign);
    if (width !== this.width) {
      this.width = width;
      this.round.resize(width);
      this.scale.setGameSize(width, FIELD_HEIGHT);
      this.renderMarket();
    }
    this.scale.refresh();
    this.draw();
  }

  private renderMarket(): void {
    const texture = 'night-market-floor';
    const previous = this.scenery.texture.key === texture ? texture : null;
    if (previous) {
      this.scenery.setTexture('__DEFAULT');
      this.textures.remove(previous);
    }
    const art = this.add.graphics();
    drawMarket(art, this.width);
    art.generateTexture(texture, this.width, FIELD_HEIGHT);
    this.scenery.setTexture(texture);
    art.destroy();
  }

  private paintThumbnails(): void {
    for (const canvas of this.options.thumbnails) {
      const art = this.add.graphics();
      const key = `badge-${canvas.id || canvas.dataset.art}`;
      const x = canvas.width / 2;
      const y = canvas.height / 2 + 2;
      if (canvas.id === 'mascot') drawPlayer(art, x, y, 47, 1, 0.8, false);
      else if (canvas.dataset.art === 'train') drawTrain(art, { x, y, id: 0, horizontal: true, direction: 1, warning: 0, speed: 0 }, canvas.width, 0.62);
      else drawToken(art, canvas.dataset.art as TokenKind, x, y - 2, 1.9);
      art.generateTexture(key, canvas.width, canvas.height);
      const source = this.textures.get(key).getSourceImage();
      canvas.getContext('2d')?.drawImage(source as HTMLCanvasElement, 0, 0);
      this.textures.remove(key);
      art.destroy();
    }
  }

  private draw(): void {
    const g = this.world;
    g.clear();
    const time = this.preview ? this.idle : this.round.seconds;
    if (this.preview) {
      drawToken(g, 'bao', this.width * 0.19, 186 + Math.sin(time * 2) * 4, 1.2);
      drawToken(g, 'deadly', this.width * 0.80, 164 + Math.sin(time * 2 + 1) * 4, 1.2);
      drawToken(g, 'shield', this.width * 0.77, 409 + Math.sin(time * 2 + 2) * 4, 1.2);
      drawToken(g, 'rotten', this.width * 0.24, 448 + Math.sin(time * 2 + 3) * 4, 1.1);
      if (this.width > 650) drawTrain(g, { x: this.width * 0.15, y: 376, id: 0, horizontal: true, direction: 1, warning: 0, speed: 0 }, this.width);
      return;
    }

    const scale = this.round.sizeMultiplier;
    for (const zone of this.round.zones) {
      const color = zone.active ? palette.cyan : palette.lime;
      const alpha = zone.active ? 0.95 : zone.entered ? 0.3 : 0.65;
      g.fillStyle(color, zone.active ? 0.18 : 0.07).fillCircle(zone.point.x, zone.point.y, zone.radius);
      g.lineStyle(zone.active ? 3 : 2, color, alpha).strokeCircle(zone.point.x, zone.point.y, zone.radius);
    }
    for (const wall of this.round.walls) {
      const x = wall.x - WALL_SIZE / 2;
      const y = wall.y - WALL_SIZE / 2;
      g.fillStyle(0x30243a).fillRoundedRect(x, y, WALL_SIZE, WALL_SIZE, 4);
      g.lineStyle(2, 0xa07eae).strokeRoundedRect(x, y, WALL_SIZE, WALL_SIZE, 4);
      g.lineStyle(2, 0x745680).lineBetween(x + 9, y + 9, x + WALL_SIZE - 9, y + WALL_SIZE - 9);
      g.lineBetween(x + WALL_SIZE - 9, y + 9, x + 9, y + WALL_SIZE - 9);
    }
    const bossSwitch = this.round.bossSwitch;
    if (bossSwitch) {
      const color = this.round.switchOpen ? palette.lime : palette.pink;
      g.fillStyle(0x21182d).fillCircle(bossSwitch.x, bossSwitch.y, TARGET_RADIUS);
      g.lineStyle(3, color).strokeCircle(bossSwitch.x, bossSwitch.y, TARGET_RADIUS);
      g.fillStyle(color).fillCircle(bossSwitch.x, bossSwitch.y, 6);
    }
    const beacon = this.round.taskBeacon;
    if (beacon) {
      g.fillStyle(0x21182d, 0.75).fillCircle(beacon.x, beacon.y, TARGET_RADIUS);
      g.lineStyle(3, palette.cyan).strokeCircle(beacon.x, beacon.y, TARGET_RADIUS);
      g.lineStyle(1, palette.cyan).strokeCircle(beacon.x, beacon.y, 8);
    }
    for (const train of this.round.trains) drawTrain(g, train, this.width, scale);
    for (const token of this.round.tokens) {
      const alpha = Math.min(1, token.age / 0.22, (token.ttl - token.age) / 0.65);
      const entryScale = 0.78 + Math.min(1, token.age / 0.24) * 0.22;
      if (token.kind === 'powerup') {
        const color = Number.parseInt((token.power.color ?? POWER_COLORS[token.power.effect]).slice(1), 16);
        g.fillStyle(0x21182d, alpha).fillCircle(token.x, token.y, 15);
        g.lineStyle(3, color, alpha).strokeCircle(token.x, token.y, 15);
        g.lineBetween(token.x - 6, token.y, token.x + 6, token.y).lineBetween(token.x, token.y - 6, token.x, token.y + 6);
      } else drawToken(g, token.kind, token.x, token.y, this.round.tokenScale(token) * entryScale, alpha);
    }
    const { player, trainRecovery, rottenFlash, shielded, shieldTime } = this.round;
    const radius = this.round.playerRadius;
    const walk = Math.hypot(player.vx, player.vy) > 35 && !this.reduceMotion;
    if (shielded) drawShieldTimer(g, player.x, player.y, radius, shieldTime / SHIELD_DURATION);
    if (!shielded && trainRecovery > 0) g.lineStyle(2, palette.pink, 0.6 * trainRecovery / 1.35).strokeCircle(player.x, player.y, radius + 6);
    drawPlayer(g, player.x, player.y, radius, player.facing, walk ? time * 18 * this.round.speedMultiplier : 0, rottenFlash > 0);
    for (const particle of this.particles) {
      g.fillStyle(particle.color, Math.min(1, particle.life * 3)).fillRect(particle.x, particle.y, 3.5, 3.5);
    }
  }

  private visualFeedback(event: RoundEvent): void {
    if (event.kind === 'train-impact') {
      const { x, y } = this.round.player;
      const blocked = event.outcome === 'shield-broken';
      const color = blocked ? palette.cyan : palette.pink;
      if (!this.reduceMotion) {
        this.cameras.main.shake(145, 0.011, true);
        this.burst(x, y, color, 18);
      }
      if (blocked) this.popup(x, y, 'Shield broke', color, true);
      else if (event.outcome === 'life-lost') this.popup(x, y, '−1 life', color, true);
      return;
    }

    if (event.kind === 'end' || event.kind === 'campaign-clear') return;
    if (event.kind === 'powerup' || event.kind === 'task-complete' || event.kind === 'task-restart') {
      this.popup(this.width / 2, 112, event.label, event.kind === 'task-restart' ? palette.pink : palette.cyan, true);
      return;
    }
    if (event.kind === 'level-up') {
      this.popup(this.width / 2, 112, `Level ${event.level}`, palette.lime, true, 1.25);
      if (!this.reduceMotion) this.burst(this.round.player.x, this.round.player.y, palette.lime, 24);
      return;
    }
    if (!('token' in event)) return;
    const { x, y, kind } = event.token;
    if (kind === 'powerup') return;
    const boosted = event.kind === 'snack' && event.multiplierTenths > 10;
    const color = boosted ? palette.lime : tokenColor[kind];
    if (!this.reduceMotion) this.burst(x, y, color, boosted || event.kind === 'deadly' ? 13 : 6);
    if (event.kind === 'snack') return;

    switch (event.kind) {
      case 'rotten': {
        const points = event.pointsLost ? `−${formatScore(event.pointsLost)}` : '';
        const label = event.lifeLost ? [points, '−1 life'].filter(Boolean).join(' · ') : points;
        if (label) this.popup(x, y, label, event.lifeLost ? palette.pink : color, event.lifeLost);
        break;
      }
      case 'deadly': this.popup(x, y, '−1 life', color, true); break;
      case 'shield': this.popup(x, y, 'Shield up', color, true); break;
    }
  }

  private popup(x: number, y: number, content: string, color: number, prominent = false, duration = 0.76): void {
    const label = this.add.text(x, y - 23, content, {
      fontFamily: 'IBM Plex Mono, monospace', fontSize: prominent ? '19px' : '15px',
      fontStyle: 'bold', color: `#${color.toString(16)}`, stroke: '#1b1423', strokeThickness: 4,
    }).setOrigin(0.5);
    this.popups.push({ text: label, life: duration });
  }

  private burst(x: number, y: number, color: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const angle = Math.PI * 2 * (i + Math.random() * 0.75) / count;
      const speed = 42 + Math.random() * 90;
      this.particles.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life: 0.3 + Math.random() * 0.2, color });
    }
  }

  private updateEffects(dt: number): void {
    this.particles = this.particles.filter((particle) => {
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.life -= dt;
      return particle.life > 0;
    });
    this.popups = this.popups.filter((popup) => {
      popup.life -= dt;
      if (popup.life <= 0) {
        popup.text.destroy();
        return false;
      }
      if (!this.reduceMotion) popup.text.y -= 23 * dt;
      popup.text.alpha = Math.min(1, popup.life * 3);
      return true;
    });
  }
}

export function createGame(options: SceneOptions): void {
  new Phaser.Game({
    type: Phaser.AUTO,
    scene: [new MarketScene(options)],
    parent: options.parent,
    backgroundColor: '#241b31',
    scale: {
      mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH,
      width: WIDE_FIELD, height: FIELD_HEIGHT, autoRound: true,
    },
    fps: { target: 60 },
    audio: { noAudio: true },
    input: { keyboard: false, mouse: false, touch: false },
    banner: false,
  });
}
