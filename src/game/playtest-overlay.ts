import type Phaser from 'phaser';
import { FIELD_HEIGHT, PADDING, TARGET_RADIUS, zoneSize, type Bounds } from './arena-geometry.ts';
import { ACTOR_RADIUS } from './gameplay.ts';
import type { Round } from './round.ts';

type Lane = ReturnType<Round['debugTrainLanes']>[number];
const solid = 0x9cf8ff;
const contact = 0xff9ab6;
const trigger = 0xd1f7a0;
const dormant = 0xc4a6ee;

export class PlaytestOverlay {
  private round?: Round;
  private wave = '';
  private lanes: Lane[][] = [];
  private visible = false;

  constructor(private readonly graphics: Phaser.GameObjects.Graphics) {}

  clear(): void {
    this.graphics.clear().setVisible(false);
    this.visible = false;
    this.round = undefined;
    this.lanes = [];
  }

  draw(round: Round, collision: boolean, paths: boolean): void {
    if (!collision && !paths) {
      if (this.visible) this.clear();
      return;
    }
    this.visible = true;
    this.graphics.clear().setVisible(true);
    if (paths) this.drawPaths(round);
    if (collision) this.drawCollision(round);
  }

  private drawPaths(round: Round): void {
    const g = this.graphics;
    if (round !== this.round || this.wave !== round.debugWave) {
      this.round = round;
      this.wave = round.debugWave;
      const groups = new Map<string, Lane[]>();
      for (const lane of round.debugTrainLanes()) {
        const key = `${lane.horizontal}/${lane.across}`;
        const group = groups.get(key) ?? [];
        group.push(lane);
        groups.set(key, group);
      }
      this.lanes = [...groups.values()];
    }
    for (const group of this.lanes) {
      const { horizontal, across } = group[0];
      const directions = new Set<Lane['direction']>();
      let waiting = 0;
      for (const cue of group) {
        directions.add(cue.direction);
        if (round.debugCueDormant(cue)) waiting++;
      }
      const length = horizontal ? round.debugArenaWidth : FIELD_HEIGHT;
      g.lineStyle(2, waiting === 0 ? trigger : waiting === group.length ? dormant : 0xffda81, 0.85);
      if (horizontal) g.lineBetween(0, across, length, across);
      else g.lineBetween(across, 0, across, length);
      for (const direction of directions) {
        const sign = direction === 'right' || direction === 'down' ? 1 : -1;
        const along = length * (sign > 0 ? 0.75 : 0.25);
        if (horizontal) this.arrow(along - sign * 15, across, along, across);
        else this.arrow(across, along - sign * 15, across, along);
      }
    }
    for (const item of round.gameplayObjects) {
      if (item.kind !== 'actor' || !item.location || !item.enabled) continue;
      const { x, y } = item.location;
      const length = Math.hypot(item.velocity.x, item.velocity.y);
      if (length > 0) {
        const scale = Math.min(0.3, 70 / length);
        g.lineStyle(2, trigger, 0.95);
        this.arrow(x, y, x + item.velocity.x * scale, y + item.velocity.y * scale);
      }
    }
  }

  private arrow(x: number, y: number, endX: number, endY: number): void {
    const angle = Math.atan2(endY - y, endX - x);
    const g = this.graphics;
    g.lineBetween(x, y, endX, endY);
    for (const side of [-1, 1]) {
      const tip = angle + side * 0.55;
      g.lineBetween(endX, endY, endX - 9 * Math.cos(tip), endY - 9 * Math.sin(tip));
    }
  }

  private rectangle({ left, right, top, bottom }: Bounds): void {
    this.graphics.strokeRect(left, top, right - left, bottom - top);
  }

  private drawCollision(round: Round): void {
    const g = this.graphics;
    g.lineStyle(2, solid, 0.9).strokeCircle(round.player.x, round.player.y, round.playerRadius);
    g.strokeRect(PADDING.x, PADDING.y, round.debugArenaWidth - 2 * PADDING.x, FIELD_HEIGHT - 2 * PADDING.y);
    for (const wall of round.walls) this.rectangle(wall);
    for (const item of round.gameplayObjects) {
      const color = item.kind === 'door' ? item.open ? dormant : solid : item.kind === 'plate' ? trigger : contact;
      g.lineStyle(2, color, item.enabled ? 0.9 : 0.35);
      if (item.bounds) this.rectangle(item.bounds);
      if (item.kind === 'actor' && item.location) g.strokeCircle(item.location.x, item.location.y, ACTOR_RADIUS);
    }
    g.lineStyle(2, trigger, 0.9);
    for (const zone of round.zones) {
      const { x, y } = zone.point;
      const { width, height } = zoneSize(zone);
      if (zone.shape === 'rectangle') g.strokeRect(x - width / 2, y - height / 2, width, height);
      else g.strokeEllipse(x, y, width, height);
    }
    for (const target of [round.bossSwitch, round.taskBeacon]) {
      if (target) g.strokeCircle(target.x, target.y, TARGET_RADIUS);
    }
    for (const token of round.tokens) {
      g.lineStyle(2, contact, round.pickupCanContact(token) ? 0.95 : 0.32).strokeCircle(token.x, token.y, round.pickupRadius(token));
    }
    for (const train of round.trains) {
      if (!round.trainCanContact(train)) continue;
      const half = round.trainHalfExtents(train);
      g.lineStyle(2, contact, 0.95).strokeRect(train.x - half.x, train.y - half.y, half.x * 2, half.y * 2);
    }
  }
}
