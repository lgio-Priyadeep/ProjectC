import type Phaser from 'phaser';
import { FIELD_HEIGHT, TRAIN_HALF_WIDTH, type Train, type TokenKind } from './round.ts';

type Graphics = Phaser.GameObjects.Graphics;

export const palette = { lime: 0xdeff74, pink: 0xff789e, lilac: 0xbf9aff, amber: 0xffbf58, cyan: 0x83edff };
export const tokenColor: Record<TokenKind, number> = {
  bao: 0xffd99c, berry: 0xff789e, citrus: 0xffbf58,
  rotten: 0xc5cb79, deadly: 0xff5d77, shield: palette.cyan,
};

function rect(g: Graphics, color: number, x: number, y: number, w: number, h: number, radius = 0, alpha = 1): void {
  g.fillStyle(color, alpha);
  if (radius) g.fillRoundedRect(x, y, w, h, radius);
  else g.fillRect(x, y, w, h);
}

function oval(g: Graphics, color: number, x: number, y: number, w: number, h: number, alpha = 1): void {
  g.fillStyle(color, alpha).fillEllipse(x, y, w, h);
}

function line(g: Graphics, color: number, x: number, y: number, endX: number, endY: number, weight = 1, alpha = 1): void {
  g.lineStyle(weight, color, alpha).lineBetween(x, y, endX, endY);
}

function stall(g: Graphics, x: number, y: number, w: number, pale: number, dark: number, flip = false): void {
  const roof = flip ? y + 9 : y;
  rect(g, 0x0c0910, x - 3, y - 2, w + 6, 56, 5, 0.78);
  rect(g, dark, x, y + (flip ? 0 : 20), w, 31, 3);
  rect(g, 0x292131, x + 7, y + (flip ? 1 : 31), w - 14, 10, 2);
  for (let dot = x + 12; dot < x + w - 8; dot += 12) {
    oval(g, pale, dot, y + (flip ? 6 : 36), 3, 3, 0.58);
  }
  const stripe = w / 9;
  for (let i = 0; i < 9; i++) {
    const shade = i % 2 ? dark : pale;
    rect(g, shade, x + stripe * i, roof, stripe + 0.4, 21, 1);
    rect(g, shade, x + stripe * i, roof + 17, stripe + 0.4, 9, 2, 0.87);
    rect(g, 0xe5d8ef, x + stripe * i + 1, roof + 2, stripe - 1.6, 2, 0, 0.15);
  }
  line(g, pale, x + 2, y + (flip ? 0 : 47), x + w - 2, y + (flip ? 0 : 47), 1, 0.62);
}

function crate(g: Graphics, x: number, y: number): void {
  rect(g, 0x0c0912, x - 2, y + 2, 24, 19, 2, 0.8);
  rect(g, 0x4a3a45, x, y, 20, 17, 2);
  rect(g, 0x322634, x + 3, y + 2, 14, 12, 1);
  for (let offset = 4; offset <= 12; offset += 4) line(g, 0x5e4652, x + 3, y + offset, x + 17, y + offset);
  line(g, 0x6a4e57, x + 3, y + 3, x + 16, y + 13);
}

function lamp(g: Graphics, x: number, y: number, color: number): void {
  for (let i = 4; i > 0; i--) oval(g, color, x, y, i * 22, i * 21, 0.026);
  rect(g, 0x16111e, x - 10, y - 9, 20, 18, 4);
  rect(g, color, x - 6, y - 3, 12, 6, 2, 0.8);
  rect(g, 0xfef4e6, x - 4, y - 1, 8, 2, 1, 0.7);
}

export function drawMarket(g: Graphics, width: number): void {
  const height = FIELD_HEIGHT;
  rect(g, 0x17121f, 0, 0, width, height);
  for (let y = 0; y < height; y += 24) {
    for (let x = 0; x < width; x += 24) {
      const shade = (x / 24 + y / 24) % 2 === 0 ? 0x201928 : 0x1d1725;
      rect(g, shade, x + 1, y + 1, 23, 23);
    }
  }
  rect(g, 0x241c31, 37, 47, width - 74, height - 94, 15);
  for (let y = 57; y < height - 52; y += 28) {
    for (let x = 45; x < width - 45; x += 28) {
      const shade = (x * 7 + y * 3) % 13;
      const colors = [0x292036, 0x271e34, 0x251d31, 0x2b2238];
      const tileWidth = Math.min(27, width - 45 - x);
      const tileHeight = Math.min(27, height - 52 - y);
      rect(g, colors[shade % colors.length], x, y, tileWidth, tileHeight);
      if (shade < 2 && tileWidth > 10) rect(g, 0x4c3959, x + 6, y + 9, 2, 2, 0, 0.48);
    }
  }

  for (const offset of [0, 9, 16]) {
    g.lineStyle(1, 0x6f5288, offset === 0 ? 0.52 : 0.22);
    g.strokeRoundedRect(36 + offset, 46 + offset, width - 72 - offset * 2, height - 92 - offset * 2, 13);
  }

  const centerX = width / 2;
  g.lineStyle(1, 0xae8cbb, 0.13);
  g.strokeCircle(centerX, height / 2, 113).strokeCircle(centerX, height / 2, 121);
  for (const [x, y] of [[79, 91], [width - 79, 91], [79, height - 91], [width - 79, height - 91]]) {
    line(g, 0x7d608f, x - 7, y, x + 7, y, 1, 0.58);
    line(g, 0x7d608f, x, y - 7, x, y + 7, 1, 0.58);
  }

  for (const y of [133, 225, 365, 459]) {
    const color = y % 2 === 0 ? 0xf5d46d : 0xba89ff;
    lamp(g, 15, y, color);
    lamp(g, width - 15, height - y, color);
    rect(g, 0x493653, 31, y - 11, 4, 23, 2);
    rect(g, 0x493653, width - 35, height - y - 11, 4, 23, 2);
  }
  for (const y of [73, height - 96]) {
    crate(g, 8, y);
    crate(g, width - 28, height - y - 19);
  }

  const w = width >= 700 ? 112 : 76;
  const stalls = [
    { x: 46, pale: 0x9971ae, dark: 0x503553 },
    { x: centerX - w / 2, pale: 0xaf6b81, dark: 0x6e405b },
    { x: width - 46 - w, pale: 0xa18561, dark: 0x5e4851 },
  ];
  for (const stand of stalls) {
    stall(g, stand.x, -6, w, stand.pale, stand.dark);
    stall(g, width - stand.x - w, height - 33, w, stand.pale, stand.dark, true);
  }
  for (const x of [width * 0.29, width * 0.71]) {
    for (const y of [17, height - 16]) {
      line(g, 0x816086, x - 18, y, x + 18, y, 1, 0.7);
      lamp(g, x - 16, y, 0xff7b9e);
      lamp(g, x, y + (y < 30 ? 4 : -4), 0xffcb75);
      lamp(g, x + 16, y, 0xff7b9e);
    }
  }
}

export function drawPlayer(g: Graphics, x: number, y: number, radius: number, facing: number, tilt: number, flash: boolean): void {
  const scale = radius / 20;
  const step = Math.sin(tilt) * 2 * scale;
  const shell = flash ? 0xffe683 : palette.lime;
  const base = flash ? 0x996530 : 0x8aaf42;
  oval(g, 0x100815, x, y + 18 * scale, 42 * scale, 13 * scale, 0.67);
  rect(g, 0x15131e, x - 13 * scale, y + 11 * scale + step, 10 * scale, 11 * scale, 3 * scale);
  rect(g, 0x15131e, x + 4 * scale, y + 11 * scale - step, 10 * scale, 11 * scale, 3 * scale);
  rect(g, base, x - 11 * scale, y + 16 * scale + step, 6 * scale, 4 * scale, 1 * scale);
  rect(g, base, x + 6 * scale, y + 16 * scale - step, 6 * scale, 4 * scale, 1 * scale);
  rect(g, 0x16131d, x - 9 * scale, y - 23 * scale, 18 * scale, 13 * scale, 5 * scale);
  rect(g, base, x - 6 * scale, y - 20 * scale, 12 * scale, 7 * scale, 3 * scale);
  rect(g, 0x1a1820, x - 3.5 * scale, y - 17.5 * scale, 7 * scale, 4 * scale, 1 * scale);
  rect(g, 0x19131f, x - 22 * scale, y - 14 * scale, 44 * scale, 34 * scale, 8 * scale);
  rect(g, base, x - 20 * scale, y - 12 * scale, 40 * scale, 29 * scale, 6 * scale);
  rect(g, shell, x - 20 * scale, y - 12 * scale, 40 * scale, 22 * scale, 6 * scale);
  rect(g, 0xf7ffbd, x - 13 * scale, y - 10 * scale, 25 * scale, 2 * scale, 1 * scale, 0.8);
  rect(g, 0x4b6531, x - 18 * scale, y + 9 * scale, 36 * scale, 2 * scale, 1 * scale, 0.65);
  const eyeShift = facing * 2 * scale;
  rect(g, 0x27232b, x - 8 * scale + eyeShift, y - 4 * scale, 4 * scale, 6 * scale, 1 * scale);
  rect(g, 0x27232b, x + 4 * scale + eyeShift, y - 4 * scale, 4 * scale, 6 * scale, 1 * scale);
  rect(g, 0x3e4c29, x - 2 * scale + eyeShift, y + 3 * scale, 4 * scale, 2 * scale, 1 * scale);
  oval(g, 0xffc77a, x - 12 * scale + eyeShift, y + 3 * scale, 5 * scale, 2 * scale, 0.86);
  oval(g, 0xffc77a, x + 12 * scale + eyeShift, y + 3 * scale, 5 * scale, 2 * scale, 0.86);
}

export function drawToken(g: Graphics, kind: TokenKind, x: number, y: number, s = 1, alpha = 1): void {
  oval(g, tokenColor[kind], x, y + 1 * s, 41 * s, 35 * s, 0.075 * alpha);
  oval(g, 0x130e18, x, y + 10 * s, 25 * s, 8 * s, 0.72 * alpha);
  if (kind === 'bao') {
    oval(g, 0x7a4e57, x, y + 3 * s, 26 * s, 20 * s, alpha);
    oval(g, 0xffd69d, x, y, 24 * s, 18 * s, alpha);
    oval(g, 0xffebc8, x - 2 * s, y - 2 * s, 19 * s, 14 * s, alpha);
    for (const offset of [-5, 0, 5]) line(g, 0xc08972, x + offset * s, y - 4 * s, x + offset * 1.35 * s, y + 2 * s, 1.1 * s, alpha);
  } else if (kind === 'berry') {
    oval(g, 0x993b66, x, y + 2 * s, 23 * s, 22 * s, alpha);
    oval(g, 0xff7398, x - 1 * s, y, 21 * s, 19 * s, alpha);
    oval(g, 0xfdaac3, x - 4 * s, y - 3 * s, 8 * s, 5 * s, alpha);
    rect(g, 0xa7d76a, x - 5 * s, y - 12 * s, 12 * s, 5 * s, 2 * s, alpha);
    for (const [dx, dy] of [[-5, 4], [3, 4], [5, -2], [-1, 7]]) oval(g, 0xffdfac, x + dx * s, y + dy * s, 2 * s, 2 * s, alpha);
  } else if (kind === 'citrus') {
    oval(g, 0x975048, x, y + 2 * s, 24 * s, 23 * s, alpha);
    oval(g, 0xffbc5d, x, y, 22 * s, 21 * s, alpha);
    oval(g, 0xffdc86, x, y - 1 * s, 17 * s, 16 * s, alpha);
    for (let a = 0; a < 6; a++) {
      const angle = a * Math.PI / 3;
      line(g, 0xd9855d, x, y - 1 * s, x + Math.cos(angle) * 7.5 * s, y + (Math.sin(angle) * 7.5 - 1) * s, 1 * s, alpha);
    }
  } else if (kind === 'rotten') {
    const bittenPeel = [
      [-13, 0], [-10, -7], [-5, -10], [3, -10], [2, -6], [5, -4], [5, -1], [9, 1],
      [13, 0], [12, 6], [7, 11], [-1, 12], [-8, 9], [-12, 5],
    ].map(([dx, dy]) => ({ x: x + dx * s, y: y + dy * s }));
    line(g, 0xb19372, x - 4 * s, y - 8 * s, x - 7 * s, y - 13 * s, 2.5 * s, alpha);
    g.fillStyle(0x8f995d, alpha).fillPoints(bittenPeel, true);
    g.lineStyle(2 * s, 0x332740, alpha).strokePoints(bittenPeel, true);
    line(g, 0xd2ca85, x + 3 * s, y - 9 * s, x + 2 * s, y - 6 * s, 1.7 * s, alpha);
    line(g, 0xd2ca85, x + 2 * s, y - 6 * s, x + 5 * s, y - 4 * s, 1.7 * s, alpha);
    for (const [dx, dy, size] of [[-7, -4, 4], [-4, -7, 2], [6, 7, 4], [9, 4, 2], [-7, 6, 3]]) {
      oval(g, 0x544058, x + dx * s, y + dy * s, size * s, size * s, alpha);
    }
    rect(g, 0x33302c, x - 8 * s, y - 2 * s, 14 * s, 7 * s, 2 * s, alpha);
    rect(g, 0xfff5d4, x - 6 * s, y, 10 * s, 3 * s, 1 * s, alpha);
  } else if (kind === 'deadly') {
    g.fillStyle(0xb33057, alpha).fillTriangle(x, y - 16 * s, x - 15 * s, y + 7 * s, x + 15 * s, y + 7 * s);
    oval(g, 0x771e43, x, y + 3 * s, 25 * s, 24 * s, alpha);
    oval(g, 0xf14b70, x, y, 23 * s, 21 * s, alpha);
    oval(g, 0xfff0d8, x, y - 1 * s, 14 * s, 12 * s, alpha);
    rect(g, 0xfff0d8, x - 4 * s, y + 2 * s, 8 * s, 5 * s, 1 * s, alpha);
    for (const dx of [-3, 3]) oval(g, 0x632441, x + dx * s, y - 1.5 * s, 3.3 * s, 3.8 * s, alpha);
    line(g, 0xb44966, x, y + 4 * s, x, y + 7 * s, 1.4 * s, alpha);
  } else {
    g.fillStyle(0x367eae, alpha).fillTriangle(x - 12 * s, y + s, x + 12 * s, y + s, x, y + 15 * s);
    rect(g, 0x367eae, x - 12 * s, y - 12 * s, 24 * s, 15 * s, 4 * s, alpha);
    g.fillStyle(palette.cyan, alpha).fillTriangle(x - 9 * s, y, x + 9 * s, y, x, y + 11 * s);
    rect(g, palette.cyan, x - 9 * s, y - 9 * s, 18 * s, 11 * s, 3 * s, alpha);
    line(g, 0x27658a, x - 4 * s, y, x - s, y + 3 * s, 2 * s, alpha);
    line(g, 0x27658a, x - s, y + 3 * s, x + 5 * s, y - 4 * s, 2 * s, alpha);
  }
}

export function drawShieldTimer(g: Graphics, x: number, y: number, radius: number, fraction: number): void {
  const ringRadius = radius + 9;
  const startAngle = -Math.PI / 2;
  g.lineStyle(3, palette.cyan, 0.22).strokeCircle(x, y, ringRadius);
  g.lineStyle(3, palette.cyan, 0.95).beginPath();
  g.arc(x, y, ringRadius, startAngle, startAngle + fraction * 2 * Math.PI).strokePath();
}

export function drawTrain(g: Graphics, train: Train, width: number, scale = 1): void {
  const { x, y, horizontal, direction, warning } = train;
  if (warning > 0) {
    const alpha = 0.24 + 0.16 * Math.sin(warning * 25);
    const lane = TRAIN_HALF_WIDTH * scale + 3;
    if (horizontal) {
      rect(g, palette.pink, 0, y - lane, width, lane * 2, 0, 0.08);
      for (const side of [-1, 1]) line(g, palette.pink, 0, y + side * lane, width, y + side * lane, 1, alpha);
      for (let p = 40; p < width - 30; p += 54) {
        line(g, palette.pink, p - direction * 6, y - 6, p, y, 2, alpha);
        line(g, palette.pink, p, y, p - direction * 6, y + 6, 2, alpha);
      }
    } else {
      rect(g, palette.pink, x - lane, 0, lane * 2, FIELD_HEIGHT, 0, 0.08);
      for (const side of [-1, 1]) line(g, palette.pink, x + side * lane, 0, x + side * lane, FIELD_HEIGHT, 1, alpha);
      for (let p = 38; p < FIELD_HEIGHT - 28; p += 54) {
        line(g, palette.pink, x - 6, p - direction * 6, x, p, 2, alpha);
        line(g, palette.pink, x, p, x + 6, p - direction * 6, 2, alpha);
      }
    }
    const markerX = horizontal ? (direction > 0 ? 47 : width - 47) : x;
    const markerY = horizontal ? y : (direction > 0 ? 56 : FIELD_HEIGHT - 56);
    oval(g, 0x592d48, markerX, markerY, 29, 29, 0.94);
    g.lineStyle(2, palette.pink, 0.8).strokeCircle(markerX, markerY, 12);
    rect(g, palette.pink, markerX - 1.3, markerY - 6, 2.6, 8, 1);
    oval(g, palette.pink, markerX, markerY + 5, 3, 3);
    return;
  }

  const block = (color: number, along: number, across: number, length: number, thickness: number, radius: number) => {
    const long = along * direction * scale;
    const cross = across * scale;
    const w = (horizontal ? length : thickness) * scale;
    const h = (horizontal ? thickness : length) * scale;
    rect(g, color, x + (horizontal ? long : cross) - w / 2, y + (horizontal ? cross : long) - h / 2, w, h, radius * scale);
  };
  oval(g, 0x110a16, x, y + 9 * scale, (horizontal ? 102 : 46) * scale, (horizontal ? 41 : 98) * scale, 0.60);
  block(0x19121e, 0, 0, 87, 26, 3);
  for (const wheel of [-34, -12, 11, 31]) {
    for (const side of [-16, 16]) block(0x1c1420, wheel, side, 12, 7, 2);
  }
  block(0x482740, -24, 0, 42, 35, 6);
  block(0x833b5b, -24, 0, 37, 30, 5);
  block(0xe77a99, -24, 0, 32, 22, 4);
  for (const window of [-34, -24, -14]) block(0x663858, window, 0, 6, 15, 1);
  block(0x482740, 22, 0, 46, 36, 8);
  block(0xc54f75, 22, 0, 42, 31, 6);
  block(0xff86a5, 20, 0, 36, 24, 5);
  block(0x673d60, 28, 0, 12, 19, 4);
  block(0xf5c5ca, 30, 0, 5, 15, 2);
  block(0xffedac, 41, -9, 5, 6, 2);
  block(0xffedac, 41, 9, 5, 6, 2);
}
