export type Point = { x: number; y: number };
export type Size = { width: number; height: number };
export type Wall = Point & { size?: Size };
export type ZoneShape = { shape?: 'circle'; radius: number } | ({ shape: 'rectangle' | 'ellipse' } & Size);
export type Bounds = { left: number; right: number; top: number; bottom: number };

export const CUSTOM_WIDTH = 760;
export const FIELD_HEIGHT = 600;
export const PADDING = { x: 45, y: 54 };
export const WALL_SIZE = 54;
export const DEFAULT_DOOR_SIZE = { width: 72, height: 24 } as const;
export const MIN_WALL_SIZE = 24;
export const MAX_WALL_SIZE = 240;
export const TARGET_RADIUS = 19;
export const SIZE_GROWTH = 1.1;
const START_PLAYER_RADIUS = 10;
const CONTACT_EPSILON = 1e-8;

export function projectArenaPoint(point: Point, width = CUSTOM_WIDTH): Point {
  const insetX = PADDING.x + WALL_SIZE / 2;
  const insetY = PADDING.y + WALL_SIZE / 2;
  return {
    x: insetX + point.x * (width - 2 * insetX),
    y: insetY + point.y * (FIELD_HEIGHT - 2 * insetY),
  };
}

export function unprojectArenaPoint(point: Point): Point {
  const origin = projectArenaPoint({ x: 0, y: 0 });
  const end = projectArenaPoint({ x: 1, y: 1 });
  return { x: (point.x - origin.x) / (end.x - origin.x), y: (point.y - origin.y) / (end.y - origin.y) };
}

export function wallSize(wall: Pick<Wall, 'size'>): Size {
  return wall.size ?? { width: WALL_SIZE, height: WALL_SIZE };
}

export function wallBounds(wall: Wall, width = CUSTOM_WIDTH): Bounds {
  return centeredBounds(projectArenaPoint(wall, width), wallSize(wall));
}

export function centeredBounds(point: Point, size: Size): Bounds {
  return { left: point.x - size.width / 2, right: point.x + size.width / 2,
    top: point.y - size.height / 2, bottom: point.y + size.height / 2 };
}

export function placementBounds(wall?: Pick<Wall, 'size'>): Bounds {
  const origin = projectArenaPoint({ x: 0, y: 0 });
  const end = projectArenaPoint({ x: 1, y: 1 });
  const halfWidth = wall ? wallSize(wall).width / 2 : 0;
  const halfHeight = wall ? wallSize(wall).height / 2 : 0;
  return { left: Math.max(origin.x, PADDING.x + halfWidth), right: Math.min(end.x, CUSTOM_WIDTH - PADDING.x - halfWidth),
    top: Math.max(origin.y, PADDING.y + halfHeight), bottom: Math.min(end.y, FIELD_HEIGHT - PADDING.y - halfHeight) };
}

export function withinBounds(point: Point, bounds: Bounds): boolean {
  return point.x >= bounds.left - CONTACT_EPSILON && point.x <= bounds.right + CONTACT_EPSILON
    && point.y >= bounds.top - CONTACT_EPSILON && point.y <= bounds.bottom + CONTACT_EPSILON;
}

export function zoneSize(zone: ZoneShape): Size {
  return 'radius' in zone ? { width: 2 * zone.radius, height: 2 * zone.radius } : zone;
}

export function containsZone(zone: ZoneShape, center: Point, point: Point): boolean {
  const dx = Math.abs(point.x - center.x);
  const dy = Math.abs(point.y - center.y);
  if ('radius' in zone) return Math.hypot(dx, dy) <= zone.radius;
  if (zone.shape === 'rectangle') return dx <= zone.width / 2 && dy <= zone.height / 2;
  return Math.hypot(2 * dx / zone.width, 2 * dy / zone.height) <= 1;
}

export function playerRadiusAtLevel(level: number, width = CUSTOM_WIDTH): number {
  const room = Math.min(width / 2 - PADDING.x, FIELD_HEIGHT / 2 - PADDING.y);
  return Math.min(START_PLAYER_RADIUS * SIZE_GROWTH ** (level - 1), room / 2);
}

const clamp = (value: number, minimum: number, maximum: number) => Math.min(maximum, Math.max(minimum, value));

export function createWallLayout(points: readonly Wall[], playerRadius: number) {
  const physical = points.map((wall) => wallBounds(wall));
  const walls = physical.map((wall) => ({
    left: wall.left - playerRadius, right: wall.right + playerRadius,
    top: wall.top - playerRadius, bottom: wall.bottom + playerRadius,
  })).sort((a, b) => a.top - b.top);
  const left = PADDING.x + playerRadius;
  const right = CUSTOM_WIDTH - left;
  const top = PADDING.y + playerRadius;
  const bottom = FIELD_HEIGHT - top;

  return {
    startInsideWall(point: Point): boolean {
      const start = projectArenaPoint(point);
      return physical.some((wall) => start.x > wall.left + CONTACT_EPSILON && start.x < wall.right - CONTACT_EPSILON
        && start.y > wall.top + CONTACT_EPSILON && start.y < wall.bottom - CONTACT_EPSILON);
    },
    hasContactSpace(point: Point, shape: ZoneShape, strict = false): boolean {
      const center = projectArenaPoint(point);
      const area = centeredBounds(center, zoneSize(shape));
      const nearby = walls.filter((wall) => wall.left < area.right && wall.right > area.left
        && wall.top < area.bottom && wall.bottom > area.top);
      const columns = new Set([clamp(center.x, left, right)]);
      // Between wall edges the free vertical intervals are constant. The nearest viable
      // column is the target X or a boundary, where sliding along the wall is allowed.
      for (const wall of nearby) {
        columns.add(clamp(wall.left, left, right));
        columns.add(clamp(wall.right, left, right));
      }
      for (const x of columns) {
        const fits = (from: number, to: number) => {
          const nearest = { x, y: clamp(center.y, from, to) };
          return strict && 'radius' in shape
            ? Math.hypot(x - center.x, nearest.y - center.y) < shape.radius
            : containsZone(shape, center, nearest);
        };
        let freeFrom = top;
        for (const wall of nearby) {
          if (x <= wall.left || x >= wall.right || wall.bottom <= freeFrom) continue;
          if (freeFrom <= wall.top && fits(freeFrom, Math.min(bottom, wall.top))) return true;
          freeFrom = wall.bottom;
          if (freeFrom > bottom) break;
        }
        if (freeFrom <= bottom && fits(freeFrom, bottom)) return true;
      }
      return false;
    },
  };
}

export function sweepWall(wall: Bounds, axis: keyof Point, from: number, across: number, next: number, radius: number): number {
  const horizontal = axis === 'x';
  const near = horizontal ? wall.left : wall.top;
  const far = horizontal ? wall.right : wall.bottom;
  const crossNear = horizontal ? wall.top : wall.left;
  const crossFar = horizontal ? wall.bottom : wall.right;
  if (across <= crossNear - radius || across >= crossFar + radius) return next;
  let low = near - radius;
  let high = far + radius;
  if (from > low && from < high) {
    // A player already in the padding can retreat or slide along the physical edge.
    if (across <= crossNear || across >= crossFar) return next;
    low = near;
    high = far;
  }
  if (from <= low && next > low) return low;
  if (from >= high && next < high) return high;
  return next;
}
