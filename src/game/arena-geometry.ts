export type Point = { x: number; y: number };

export const CUSTOM_WIDTH = 760;
export const FIELD_HEIGHT = 600;
export const PADDING = { x: 45, y: 54 };
export const WALL_SIZE = 54;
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

export function playerRadiusAtLevel(level: number, width = CUSTOM_WIDTH): number {
  const room = Math.min(width / 2 - PADDING.x, FIELD_HEIGHT / 2 - PADDING.y);
  return Math.min(START_PLAYER_RADIUS * SIZE_GROWTH ** (level - 1), room / 2);
}

export function wallClearance(playerRadius: number): number {
  return WALL_SIZE / 2 + playerRadius;
}

const clamp = (value: number, minimum: number, maximum: number) => Math.min(maximum, Math.max(minimum, value));

export function createWallLayout(points: readonly Point[], playerRadius: number) {
  const centers = points.map((point) => projectArenaPoint(point));
  const half = wallClearance(playerRadius);
  const walls = centers.map(({ x, y }) => ({
    left: x - half, right: x + half, top: y - half, bottom: y + half,
  })).sort((a, b) => a.top - b.top);
  const left = PADDING.x + playerRadius;
  const right = CUSTOM_WIDTH - left;
  const top = PADDING.y + playerRadius;
  const bottom = FIELD_HEIGHT - top;

  return {
    startInsideWall(point: Point): boolean {
      const start = projectArenaPoint(point);
      return centers.some(({ x, y }) => Math.abs(start.x - x) < WALL_SIZE / 2 - CONTACT_EPSILON
        && Math.abs(start.y - y) < WALL_SIZE / 2 - CONTACT_EPSILON);
    },
    hasContactSpace(point: Point, radius: number, inclusive = false): boolean {
      const center = projectArenaPoint(point);
      const limit = radius + (inclusive ? CONTACT_EPSILON : -CONTACT_EPSILON);
      const nearby = walls.filter((wall) => wall.left < center.x + limit && wall.right > center.x - limit
        && wall.top < center.y + limit && wall.bottom > center.y - limit);
      const columns = new Set([clamp(center.x, left, right)]);
      // Between wall edges the free vertical intervals are constant. The nearest viable
      // column is the target X or a boundary, where sliding along the wall is allowed.
      for (const wall of nearby) {
        columns.add(clamp(wall.left, left, right));
        columns.add(clamp(wall.right, left, right));
      }
      for (const x of columns) {
        const dx = x - center.x;
        if (Math.abs(dx) > limit) continue;
        const fits = (from: number, to: number) => Math.hypot(dx, clamp(center.y, from, to) - center.y) <= limit;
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
