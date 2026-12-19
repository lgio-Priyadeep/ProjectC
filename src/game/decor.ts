import { CUSTOM_WIDTH, FIELD_HEIGHT, type Point } from './arena-geometry.ts';

export const TILE_SIZE = 20;
export const TILE_COLUMNS = CUSTOM_WIDTH / TILE_SIZE;
export const TILE_ROWS = FIELD_HEIGHT / TILE_SIZE;
export const MAX_DECOR_LAYERS = 4;
export const TILE_NAMES = { '1': 'Mosaic', '2': 'Floor stripe', '3': 'Market mat' } as const;
export type Tile = '.' | keyof typeof TILE_NAMES;
const TILE_COLORS = {
  '1': ['#45344f', '#594464'],
  '2': ['#362940', '#76506a'],
  '3': ['#45353e', '#675049'],
} as const;

export interface DecorLayer {
  name: string;
  visible: boolean;
  rows: string[];
}

export function newDecorLayer(name: string): DecorLayer {
  return { name, visible: true, rows: Array<string>(TILE_ROWS).fill('.'.repeat(TILE_COLUMNS)) };
}

export function validDecor(value: unknown): value is DecorLayer[] {
  return Array.isArray(value) && value.length <= MAX_DECOR_LAYERS && value.every((layer) =>
    layer && typeof layer.name === 'string' && layer.name.trim().length > 0 && layer.name.length <= 48
    && typeof layer.visible === 'boolean' && Array.isArray(layer.rows) && layer.rows.length === TILE_ROWS
    && layer.rows.every((row: unknown) => typeof row === 'string' && row.length === TILE_COLUMNS && /^[.123]+$/.test(row)));
}

export function tileAt(point: Point): Point | undefined {
  if (point.x < 0 || point.y < 0 || point.x >= CUSTOM_WIDTH || point.y >= FIELD_HEIGHT) return;
  return { x: Math.floor(point.x / TILE_SIZE), y: Math.floor(point.y / TILE_SIZE) };
}

function strokeEntry(from: Point, to: Point): Point | undefined {
  let entry = 0;
  let exit = 1;
  for (const axis of ['x', 'y'] as const) {
    const edge = axis === 'x' ? CUSTOM_WIDTH : FIELD_HEIGHT;
    const travel = to[axis] - from[axis];
    if (!travel) {
      if (from[axis] < 0 || from[axis] >= edge) return;
      continue;
    }
    const first = -from[axis] / travel;
    const last = (edge - from[axis]) / travel;
    entry = Math.max(entry, Math.min(first, last));
    exit = Math.min(exit, Math.max(first, last));
    if (entry > exit) return;
  }
  const at = { x: from.x + (to.x - from.x) * entry, y: from.y + (to.y - from.y) * entry };
  if (entry === exit) return tileAt(at) ? at : undefined;
  // Entry on the right or bottom edge belongs to the first tile inside the arena.
  return { x: Math.max(0, Math.min(at.x, CUSTOM_WIDTH - 1e-9)), y: Math.max(0, Math.min(at.y, FIELD_HEIGHT - 1e-9)) };
}

export function traceTiles(from: Point, to: Point, visit: (cell: Point) => void): void {
  if (!tileAt(from)) {
    const start = strokeEntry(from, to);
    if (!start) return;
    from = start;
  }
  const cell = tileAt(from);
  if (!cell) return;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const stepX = Math.sign(dx);
  const stepY = Math.sign(dy);
  const intervalX = dx ? TILE_SIZE / Math.abs(dx) : Infinity;
  const intervalY = dy ? TILE_SIZE / Math.abs(dy) : Infinity;
  let nextX = dx ? ((cell.x + Number(dx > 0)) * TILE_SIZE - from.x) / dx : Infinity;
  let nextY = dy ? ((cell.y + Number(dy > 0)) * TILE_SIZE - from.y) / dy : Infinity;
  while (cell.x >= 0 && cell.x < TILE_COLUMNS && cell.y >= 0 && cell.y < TILE_ROWS) {
    visit(cell);
    const next = Math.min(nextX, nextY);
    if (next >= 1) break;
    if (nextX - next <= 1e-12) { cell.x += stepX; nextX += intervalX; }
    if (nextY - next <= 1e-12) { cell.y += stepY; nextY += intervalY; }
  }
  const last = tileAt(to);
  if (last) visit(last);
}

export function paintDecor(context: CanvasRenderingContext2D, layers: readonly DecorLayer[]): void {
  context.clearRect(0, 0, CUSTOM_WIDTH, FIELD_HEIGHT);
  for (const layer of layers) {
    if (!layer.visible) continue;
    layer.rows.forEach((row, cy) => {
      for (let cx = 0; cx < row.length; cx++) {
        const tile = row[cx] as Tile;
        if (tile === '.') continue;
        const x = cx * TILE_SIZE;
        const y = cy * TILE_SIZE;
        const [base, accent] = TILE_COLORS[tile];
        context.fillStyle = base;
        context.fillRect(x, y, TILE_SIZE, TILE_SIZE);
        context.fillStyle = accent;
        if (tile === '1') {
          context.fillRect(x + 2, y + 2, 7, 7);
          context.fillRect(x + 11, y + 11, 7, 7);
        } else if (tile === '2') {
          context.fillRect(x, y + 8, TILE_SIZE, 4);
        } else {
          context.fillRect(x + 2, y + 2, 16, 2);
          context.fillRect(x + 2, y + 16, 16, 2);
        }
      }
    });
  }
}
