import { CUSTOM_WIDTH, FIELD_HEIGHT, type Bounds, type Point } from './game/arena-geometry.ts';

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

export class MapViewport {
  zoom = 1;
  offset: Point = { x: 0, y: 0 };
  private readonly map: HTMLElement;
  private readonly world: HTMLElement;

  constructor(map: HTMLElement, world: HTMLElement) {
    this.map = map;
    this.world = world;
  }

  point(client: Point): Point {
    const frame = this.map.getBoundingClientRect();
    return { x: (client.x - frame.left - this.offset.x) * CUSTOM_WIDTH / (frame.width * this.zoom),
      y: (client.y - frame.top - this.offset.y) * FIELD_HEIGHT / (frame.height * this.zoom) };
  }

  pan(offset: Point): void {
    const { width, height } = this.map.getBoundingClientRect();
    this.offset = { x: clamp(offset.x, width * (1 - this.zoom), 0), y: clamp(offset.y, height * (1 - this.zoom), 0) };
    this.world.style.transform = `translate(${this.offset.x}px, ${this.offset.y}px) scale(${this.zoom})`;
  }

  setZoom(value: number, client?: Point): void {
    const frame = this.map.getBoundingClientRect();
    const x = client ? client.x - frame.left : frame.width / 2;
    const y = client ? client.y - frame.top : frame.height / 2;
    const previous = this.zoom;
    this.zoom = clamp(value, 1, 4);
    this.pan({ x: x - (x - this.offset.x) * this.zoom / previous, y: y - (y - this.offset.y) * this.zoom / previous });
  }
}

export function snapPosition(value: number, low: number, high: number, step: number): number {
  if (!step) return clamp(value, low, high);
  const first = Math.ceil(low / step);
  const last = Math.floor(high / step);
  return first <= last ? clamp(Math.round(value / step), first, last) * step : clamp(value, low, high);
}

function snapDelta(anchor: number, requested: number, low: number, high: number, step: number): number {
  const bounded = clamp(requested, low, high);
  if (!bounded || !step) return bounded;
  const epsilon = 1e-10;
  const first = bounded > 0 ? Math.floor(anchor / step + epsilon) + 1 : Math.ceil((anchor + low) / step - epsilon);
  const last = bounded > 0 ? Math.floor((anchor + high) / step + epsilon) : Math.ceil(anchor / step - epsilon) - 1;
  if (first > last) return bounded;
  const line = clamp(Math.round((anchor + bounded) / step), first, last);
  const candidate = clamp(line * step - anchor, low, high);
  return Math.abs(candidate - bounded) < Math.abs(bounded) ? candidate : 0;
}

export function groupDelta(anchor: Point, request: Point, entries: readonly { point: Point; bounds: Bounds }[], step: number): Point {
  let left = -Infinity, right = Infinity, top = -Infinity, bottom = Infinity;
  for (const { point, bounds } of entries) {
    left = Math.max(left, bounds.left - point.x);
    right = Math.min(right, bounds.right - point.x);
    top = Math.max(top, bounds.top - point.y);
    bottom = Math.min(bottom, bounds.bottom - point.y);
  }
  return { x: snapDelta(anchor.x, request.x, Math.min(left, 0), Math.max(right, 0), step),
    y: snapDelta(anchor.y, request.y, Math.min(top, 0), Math.max(bottom, 0), step) };
}
