import { CUSTOM_WIDTH, DEFAULT_DOOR_SIZE, FIELD_HEIGHT, placementBounds, projectArenaPoint, unprojectArenaPoint, wallSize, zoneSize, type Point, type Wall } from './game/arena-geometry.ts';
import { POWER_COLORS, type EncounterZone, type MiniTask, type Spawn } from './game/campaign.ts';
import { TILE_COLUMNS, TILE_ROWS, TILE_SIZE, tileAt, traceTiles, type Tile } from './game/decor.ts';
import { groupDelta, MapViewport, snapPosition } from './editor-viewport.ts';
import { eventName } from './editor-timeline.ts';
import type { GameplayObject } from './game/gameplay.ts';
import type { ExpandedNode } from './game/scene-document.ts';

export const tools = {
  start: 'Player start', wall: 'Wall', bao: 'Bao', berry: 'Berry', citrus: 'Citrus',
  shield: 'Shield', rotten: 'Rotten fruit', deadly: 'Deadly fruit', train: 'Train', powerup: 'Power-up', target: 'Boss switch',
  beacon: 'Task beacon', zone: 'Zone',
  plate: 'Pressure plate', door: 'Door', hazard: 'Hazard', actor: 'Actor', waypoint: 'Waypoint',
} as const;
type Tool = keyof typeof tools;
export type EditorTool = Tool | 'select' | 'move' | 'box' | 'pan' | 'paint' | 'erase';
export type MapObject = { id: string; kind: Tool; point: Point; wall?: Wall; spawn?: Spawn; task?: MiniTask; zone?: EncounterZone;
  object?: GameplayObject; linked?: ExpandedNode; scope?: 'stage' | 'wave'; sceneId?: string };
const symbols: Record<Tool, string> = {
  start: 'P', wall: '×', bao: 'B', berry: 'Y', citrus: 'C', shield: '+', rotten: 'R', deadly: '!',
  train: '→', powerup: '✦', target: '◎', beacon: '◇', zone: '○',
  plate: 'P', door: '▥', hazard: '!', actor: 'A', waypoint: '•',
};
const arrows = { right: '→', left: '←', down: '↓', up: '↑' };
const clamp = (n: number, lo = 0, hi = 1) => Math.max(lo, Math.min(n, hi));
const difference = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
const clientPoint = (event: MouseEvent): Point => ({ x: event.clientX, y: event.clientY });
const node = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(`editor-${id}`) as T;

export function translateObject(item: MapObject, delta: Point): Point {
  const start = projectArenaPoint(item.point);
  const translated = unprojectArenaPoint({ x: start.x + delta.x, y: start.y + delta.y });
  return { x: delta.x ? clamp(translated.x) : item.point.x, y: delta.y ? clamp(translated.y) : item.point.y };
}

function linkedRootKey(item: MapObject): string | undefined {
  if (item.linked?.instance) return `${item.scope}:${item.linked.instance.id}`;
}

export function movementItems(selected: readonly MapObject[], available: readonly MapObject[]): MapObject[] {
  const roots = new Set(selected.map(linkedRootKey).filter((key) => key !== undefined));
  if (!roots.size) return [...selected];
  const selectedIDs = new Set(selected.map(({ id }) => id));
  return [...selected, ...available.filter((item) => {
    const key = linkedRootKey(item);
    return key !== undefined && roots.has(key) && !selectedIDs.has(item.id);
  })];
}

export function mapObjectBounds(item: Pick<MapObject, 'wall' | 'object' | 'point'>) {
  return placementBounds(item.wall ?? (item.object?.kind === 'door' ? item.object : undefined));
}

export function placementPoint(tool: EditorTool, point: Point, step: number): Point {
  const bounds = placementBounds(tool === 'door' ? { size: DEFAULT_DOOR_SIZE } : undefined);
  return { x: snapPosition(point.x, bounds.left, bounds.right, step),
    y: snapPosition(point.y, bounds.top, bounds.bottom, step) };
}

export function mapDelta(items: readonly MapObject[], anchor: MapObject, request: Point, step: number): Point {
  const limits = items.map((item) => ({ point: projectArenaPoint(item.point), bounds: mapObjectBounds(item) }));
  const roots = new Set<string>();
  for (const item of items) {
    const root = item.linked?.instance;
    const key = linkedRootKey(item);
    if (!root || key === undefined || roots.has(key)) continue;
    roots.add(key);
    limits.push({ point: projectArenaPoint(root.point), bounds: placementBounds() });
  }
  return groupDelta(projectArenaPoint(anchor.point), request, limits, step);
}

export function moveTo(items: readonly MapObject[], anchor: MapObject, to: Point, step: number): Point {
  return mapDelta(items, anchor, difference(to, projectArenaPoint(anchor.point)), step);
}

interface MapActions {
  tool: () => EditorTool;
  selection: () => ReadonlySet<string>;
  primary: () => string;
  objects: () => MapObject[];
  select: (ids: string[], extend: boolean, toggle: boolean) => void;
  move: (items: MapObject[], anchor: string, delta: Point) => void;
  place: (point: Point) => void;
  readPaint: () => { rows: string[]; tile: Tile } | undefined;
  previewPaint: (rows?: string[]) => void;
  commitPaint: (rows: string[]) => void;
}

type Gesture = {
  pointer: number; tool: EditorTool; client: Point; origin: Point; pan: Point; extend: boolean; moved: boolean;
  marker?: string; items?: MapObject[]; anchor?: MapObject; delta?: Point; paint?: { rows: string[]; tile: Tile }; lastPaint?: Point;
};

function paintSegment(rows: string[], tile: Tile, from: Point, to: Point): void {
  traceTiles(from, to, ({ x, y }) => {
    const row = rows[y];
    if (row[x] !== tile) rows[y] = row.slice(0, x) + tile + row.slice(x + 1);
  });
}

export function mountMap(actions: MapActions) {
  const map = node('map');
  const markers = node('markers');
  const marquee = node('marquee');
  const viewport = new MapViewport(map, node('world'));
  const snapControl = node<HTMLSelectElement>('snap');
  const snap = () => Number(snapControl.value);
  const features = new Map<string, HTMLElement[]>();
  map.style.setProperty('--tile-x', `${100 / TILE_COLUMNS}%`);
  map.style.setProperty('--tile-y', `${100 / TILE_ROWS}%`);
  let cursor = { x: 0.5, y: 0.5 };
  let paintCursor = { x: 19, y: 15 };
  let gesture: Gesture | undefined;
  let paintFrame = 0;

  function updateCursor(): void {
    const tool = actions.tool();
    const point = projectArenaPoint(cursor);
    const at = tool === 'paint' || tool === 'erase'
      ? { x: (paintCursor.x + 0.5) * TILE_SIZE, y: (paintCursor.y + 0.5) * TILE_SIZE }
      : tool === 'move' ? point : placementPoint(tool, point, snap());
    map.style.setProperty('--cursor-x', `${at.x * 100 / CUSTOM_WIDTH}%`);
    map.style.setProperty('--cursor-y', `${at.y * 100 / FIELD_HEIGHT}%`);
    map.dataset.tool = tool;
  }

  function position(parts: HTMLElement[], point: Point): void {
    const { x, y } = projectArenaPoint(point);
    for (const part of parts) {
      if (!part.classList.contains('editor-lane-row')) part.style.left = `${x * 100 / CUSTOM_WIDTH}%`;
      if (!part.classList.contains('editor-lane-column')) part.style.top = `${y * 100 / FIELD_HEIGHT}%`;
    }
  }

  function draw(items: MapObject[]): void {
    features.clear();
    markers.replaceChildren(...items.flatMap((item) => {
      const marker = document.createElement('button');
      marker.type = 'button';
      marker.className = 'editor-marker';
      marker.dataset.kind = item.kind;
      marker.dataset.id = item.id;
      const selected = actions.selection().has(item.id);
      const label = item.object?.name ?? item.zone?.name ?? item.task?.name ?? (item.spawn ? eventName(item.spawn) : tools[item.kind]);
      marker.setAttribute('aria-label', label);
      marker.setAttribute('aria-pressed', String(selected));
      marker.title = item.spawn ? `${label} at ${item.spawn.at}s` : label;
      marker.textContent = item.spawn?.kind === 'train' ? arrows[item.spawn.direction] : symbols[item.kind];
      if (item.spawn?.kind === 'powerup') marker.style.setProperty('--marker-color', item.spawn.power.color ?? POWER_COLORS[item.spawn.power.effect]);
      const area = item.wall ? wallSize(item.wall) : item.object?.size;
      if (area) {
        const { width, height } = area;
        marker.style.width = `${width * 100 / CUSTOM_WIDTH}%`;
        marker.style.height = `${height * 100 / FIELD_HEIGHT}%`;
      }
      const parts: HTMLElement[] = [marker];
      if (item.zone) {
        const ring = document.createElement('span');
        ring.className = 'editor-zone-ring';
        ring.classList.toggle('selected-zone', selected);
        ring.dataset.shape = item.zone.shape ?? 'circle';
        const { width, height } = zoneSize(item.zone);
        ring.style.width = `${width * 100 / CUSTOM_WIDTH}%`;
        ring.style.height = `${height * 100 / FIELD_HEIGHT}%`;
        parts.unshift(ring);
      }
      if (item.spawn?.kind === 'train') {
        const lane = document.createElement('span');
        const horizontal = item.spawn.direction === 'right' || item.spawn.direction === 'left';
        lane.className = `editor-lane ${horizontal ? 'editor-lane-row' : 'editor-lane-column'}`;
        lane.classList.toggle('selected-lane', selected);
        parts.unshift(lane);
      }
      position(parts, item.point);
      features.set(item.id, parts);
      return parts;
    }));
    updateCursor();
  }

  function zoom(value: number, anchor?: Point): void {
    if (gesture) return;
    viewport.setZoom(value, anchor);
    node('zoom-level').textContent = `${Math.round(viewport.zoom * 100)}%`;
    node<HTMLButtonElement>('zoom-out').disabled = viewport.zoom === 1;
    node<HTMLButtonElement>('zoom-in').disabled = viewport.zoom === 4;
  }

  function finish(): Gesture | undefined {
    const active = gesture;
    if (!active) return;
    gesture = undefined;
    if (paintFrame) cancelAnimationFrame(paintFrame);
    paintFrame = 0;
    if (map.hasPointerCapture(active.pointer)) map.releasePointerCapture(active.pointer);
    marquee.hidden = true;
    delete map.dataset.dragging;
    return active;
  }

  function cancel(): boolean {
    const active = finish();
    if (!active) return false;
    if (active.tool === 'pan') viewport.pan(active.pan);
    if (active.items) for (const item of active.items) position(features.get(item.id) ?? [], item.point);
    if (active.paint) actions.previewPaint();
    return true;
  }

  function update(active: Gesture, client: Point): void {
    const travel = difference(client, active.client);
    active.moved ||= Math.hypot(travel.x, travel.y) >= 4;
    if (active.tool === 'pan') {
      if (active.moved) viewport.pan({ x: active.pan.x + travel.x, y: active.pan.y + travel.y });
      return;
    }
    const end = viewport.point(client);
    if (active.paint) {
      const cell = tileAt(end);
      const from = active.lastPaint ?? (cell ? end : undefined);
      if (from) paintSegment(active.paint.rows, active.paint.tile, from, end);
      active.lastPaint = end;
      if (cell) { paintCursor = cell; updateCursor(); }
      if (!paintFrame) paintFrame = requestAnimationFrame(() => {
        paintFrame = 0;
        if (gesture === active && active.paint) actions.previewPaint(active.paint.rows);
      });
    } else if (active.moved && active.items && active.anchor && !active.extend) {
      active.delta = mapDelta(active.items, active.anchor, difference(end, active.origin), snap());
      map.dataset.dragging = '';
      for (const item of active.items) position(features.get(item.id) ?? [], translateObject(item, active.delta));
    } else if (active.moved && !active.marker && (active.tool === 'select' || active.tool === 'box')) {
      marquee.hidden = false;
      marquee.style.left = `${Math.min(end.x, active.origin.x) * 100 / CUSTOM_WIDTH}%`;
      marquee.style.top = `${Math.min(end.y, active.origin.y) * 100 / FIELD_HEIGHT}%`;
      marquee.style.width = `${Math.abs(end.x - active.origin.x) * 100 / CUSTOM_WIDTH}%`;
      marquee.style.height = `${Math.abs(end.y - active.origin.y) * 100 / FIELD_HEIGHT}%`;
    }
  }

  function place(point: Point): void {
    const tool = actions.tool();
    if (tool === 'move') { actions.place(point); return; }
    const snapped = placementPoint(tool, point, snap());
    cursor = unprojectArenaPoint(snapped);
    actions.place(snapped);
  }

  node('fit').onclick = () => zoom(1);
  node('zoom-out').onclick = () => zoom(viewport.zoom / 1.25);
  node('zoom-in').onclick = () => zoom(viewport.zoom * 1.25);
  snapControl.onchange = () => {
    cancel();
    map.style.setProperty('--grid-x', snap() ? `${snap() * 100 / CUSTOM_WIDTH}%` : '');
    map.style.setProperty('--grid-y', snap() ? `${snap() * 100 / FIELD_HEIGHT}%` : '');
    updateCursor();
  };
  map.addEventListener('wheel', (event) => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    if (event.deltaY) zoom(viewport.zoom * (event.deltaY < 0 ? 1.12 : 1 / 1.12), clientPoint(event));
  }, { passive: false });
  new ResizeObserver(() => {
    if (!map.clientWidth) return;
    cancel();
    viewport.pan(viewport.offset);
  }).observe(map);

  map.addEventListener('pointerdown', (event) => {
    if (gesture || !event.isPrimary || event.button !== 0) return;
    const tool = actions.tool();
    const client = clientPoint(event);
    const origin = viewport.point(client);
    const marker = tool === 'select' ? (event.target as Element).closest<HTMLElement>('[data-id]')?.dataset.id : undefined;
    const active: Gesture = { pointer: event.pointerId, tool, client, origin, pan: viewport.offset,
      marker, extend: event.shiftKey, moved: false };
    const selection = actions.selection();
    if (marker) {
      const available = actions.objects();
      const selected = available.filter(({ id }) => id === marker || (selection.has(marker) && selection.has(id)));
      active.anchor = selected.find(({ id }) => id === actions.primary()) ?? selected.find(({ id }) => id === marker);
      active.items = movementItems(selected, available);
    }
    if (tool === 'paint' || tool === 'erase') {
      active.paint = actions.readPaint();
      if (!active.paint || !tileAt(origin)) return;
    }
    gesture = active;
    map.setPointerCapture(event.pointerId);
    event.preventDefault();
    if (active.paint) update(active, client);
  });
  map.addEventListener('pointermove', (event) => {
    if (gesture?.pointer === event.pointerId) update(gesture, clientPoint(event));
  });
  map.addEventListener('pointerup', (event) => {
    if (gesture?.pointer !== event.pointerId) return;
    const client = clientPoint(event);
    update(gesture, client);
    const active = finish()!;
    const end = viewport.point(client);
    if (active.paint) actions.commitPaint(active.paint.rows);
    else if (active.marker) {
      if (active.items && active.delta && (active.delta.x || active.delta.y)) actions.move(active.items, active.marker, active.delta);
      else if (!active.moved) actions.select([active.marker], active.extend, true);
    } else if (active.tool === 'select' || active.tool === 'box') {
      const ids = active.moved ? actions.objects().filter(({ point }) => {
        const { x, y } = projectArenaPoint(point);
        return x >= Math.min(active.origin.x, end.x) && x <= Math.max(active.origin.x, end.x)
          && y >= Math.min(active.origin.y, end.y) && y <= Math.max(active.origin.y, end.y);
      }).map(({ id }) => id) : [];
      actions.select(ids, active.extend, false);
    } else if (active.tool !== 'pan' && !active.moved) place(end);
    map.focus({ preventScroll: true });
  });
  for (const eventName of ['pointercancel', 'lostpointercapture'] as const) {
    map.addEventListener(eventName, (event) => { if (gesture?.pointer === event.pointerId) cancel(); });
  }

  function activateMarker(marker: HTMLElement, extend: boolean): void {
    const id = marker.dataset.id!;
    actions.select([id], extend, true);
    (features.get(id)?.find((part) => part.matches('button')) ?? map).focus({ preventScroll: true });
  }

  map.addEventListener('click', (event) => {
    const marker = (event.target as Element).closest<HTMLElement>('[data-id]');
    if (event.detail === 0 && marker) activateMarker(marker, event.shiftKey);
  });
  map.addEventListener('keydown', (event) => {
    if (gesture) return;
    if (event.target !== map) {
      const marker = (event.target as Element).closest<HTMLElement>('[data-id]');
      if (marker && event.key === ' ' && event.shiftKey) { event.preventDefault(); activateMarker(marker, true); }
      return;
    }
    const { key } = event;
    const dx = Number(key === 'ArrowRight') - Number(key === 'ArrowLeft');
    const dy = Number(key === 'ArrowDown') - Number(key === 'ArrowUp');
    const tool = actions.tool();
    const painting = tool === 'paint' || tool === 'erase';
    if (key === 'Enter' || key === ' ') {
      if (painting) {
        const paint = actions.readPaint();
        if (!paint) return;
        const at = { x: (paintCursor.x + 0.5) * TILE_SIZE, y: (paintCursor.y + 0.5) * TILE_SIZE };
        paintSegment(paint.rows, paint.tile, at, at);
        actions.commitPaint(paint.rows);
      } else if (tool !== 'select' && tool !== 'box' && tool !== 'pan') place(projectArenaPoint(cursor));
    } else if (dx || dy) {
      if (tool === 'pan') viewport.pan({ x: viewport.offset.x - dx * 36, y: viewport.offset.y - dy * 36 });
      else if (painting) paintCursor = { x: clamp(paintCursor.x + dx, 0, TILE_COLUMNS - 1), y: clamp(paintCursor.y + dy, 0, TILE_ROWS - 1) };
      else if (snap()) {
        const point = projectArenaPoint(cursor);
        const step = snap();
        if (tool === 'move') {
          const bounds = placementBounds();
          if (dx) point.x = clamp((Math.round(point.x / step) + dx) * step, bounds.left, bounds.right);
          if (dy) point.y = clamp((Math.round(point.y / step) + dy) * step, bounds.top, bounds.bottom);
          cursor = unprojectArenaPoint(point);
        } else {
          const start = placementPoint(tool, point, step);
          cursor = unprojectArenaPoint(placementPoint(tool, { x: start.x + dx * step, y: start.y + dy * step }, step));
        }
      } else cursor = { x: clamp(cursor.x + dx * 0.05), y: clamp(cursor.y + dy * 0.05) };
    } else return;
    event.preventDefault();
    updateCursor();
  });

  return { draw, cancel, snap, fit: () => zoom(1), focus: () => map.focus({ preventScroll: true }),
    cursor: (point: Point) => { cursor = { ...point }; updateCursor(); } };
}
