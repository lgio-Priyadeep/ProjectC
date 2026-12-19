import { Capacitor, registerPlugin } from '@capacitor/core';
import { CUSTOM_WIDTH, MAX_ZONE_RADIUS, MIN_ZONE_RADIUS, newStage, newWave, POWER_COLORS, POWER_NAMES, TASK_NAMES, withPowerEffect,
  type Campaign, type EncounterZone, type MiniTask, type PowerKind, type Spawn, type Stage, type TaskGoal, type TrainDirection, type Wave } from './game/campaign.ts';
import { FIELD_HEIGHT, MAX_WALL_SIZE, PADDING, placementBounds, projectArenaPoint, unprojectArenaPoint, wallSize, withinBounds, zoneSize } from './game/arena-geometry.ts';
import { MAX_DECOR_LAYERS, newDecorLayer, paintDecor, TILE_NAMES, type Tile } from './game/decor.ts';
import { mapDelta, mapObjectBounds, mountMap, movementItems, moveTo, tools, translateObject, type EditorTool, type MapObject } from './editor-map.ts';
import type { Point } from './game/round.ts';
import { decodeLevelFile, encodeLevelFile, newLevelFile, type LevelFile } from './game/level-file.ts';
import { capturePattern, instantiatePattern, shiftedDelays } from './game/encounter-pattern.ts';
import type { PlaytestSummary } from './game/playtest-debug.ts';
import { FRUIT_PER_LEVEL, FRUIT_POINT_SCALE, FRESH_START, MAX_PICKUP_SPEED_PENALTY, MAX_PLAYTEST_LEVEL, MAX_PLAYTEST_SCORE, SCORE_POINT_SCALE,
  type PlaytestRun } from './game/playtest.ts';
import { DraftHistory } from './editor-history.ts';
import { eventName, renderTimeline } from './editor-timeline.ts';
import { freshID, makeDocument, makeObject, mountSceneEditor, type SceneSelection, type Scope } from './editor-scene.ts';
import { compileCampaign, effectiveOverride, ensureOwnedIds, expandScene, nodePosition, ownedId, removeSceneRow, sceneKey, sceneRows,
  type MarkedPoint, type SceneInstance } from './game/scene-document.ts';
import './editor.css';

const STORAGE_KEY = 'pantry-panic.level-file.v4';
const LEGACY_STORAGE_KEYS = ['pantry-panic.level-file.v3', 'pantry-panic.level-file.v1', 'pantry-panic.campaign.v1'];
const FRESH_SETUP_NAME = 'Fresh start';
const LEVEL_FILENAME = 'pantry-panic-levels.json';
const levelExport = registerPlugin<{
  save(options: { name: string; json: string }): Promise<{ saved: boolean }>;
}>('LevelExport');
const control = <T extends HTMLElement = HTMLButtonElement>(id: string) => document.getElementById(`editor-${id}`) as T;
const select = (id: string) => control<HTMLSelectElement>(id);
const input = (id: string) => control<HTMLInputElement>(id);
const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));

function options(selectBox: HTMLSelectElement, entries: [string, string][], value: string): void {
  selectBox.replaceChildren(...entries.map(([key, label]) => new Option(label, key)));
  selectBox.value = value;
}

function readDraft(): { file: LevelFile; recovered: boolean } {
  let recovered = false;
  for (const key of [STORAGE_KEY, ...LEGACY_STORAGE_KEYS]) {
    try {
      const value = localStorage.getItem(key);
      if (value !== null) return { file: decodeLevelFile(value), recovered };
    } catch { recovered = true; }
  }
  return { file: newLevelFile(), recovered };
}

function initializeDraftIDs(draft: LevelFile): void {
  for (const stage of draft.campaign) for (const wave of stage.waves) ensureOwnedIds(stage, wave);
}

export function mountEditor(playtest: (run: PlaytestRun, close: () => void) => boolean) {
  const dialog = document.getElementById('level-editor') as HTMLDialogElement;
  const decorContext = control<HTMLCanvasElement>('decor-canvas').getContext('2d')!;
  const palette = dialog.querySelector('.editor-palette')!;
  const initial = readDraft();
  let draft = initial.file;
  initializeDraftIDs(draft);
  let recovered = initial.recovered;
  const history = new DraftHistory<{
    stageIndex: number; waveIndex: number; taskIndex: number; selected: string; group: string[]; patternId: string;
    mapGroup: string[]; decorIndex: number; scene: SceneSelection;
  }>();
  const fileInput = input('level-file');
  let importRequest = 0;
  let pendingImport: number | undefined;
  let fileStatusRevision = 0;
  let showingCopyFeedback = false;
  let ready = false;
  let stageIndex = 0;
  let waveIndex = 0;
  let taskIndex = 0;
  let tool: EditorTool = 'select';
  let selected = 'start';
  let mapGroup = new Set([selected]);
  let decorIndex = 0;
  let mapMessage = '';
  let checkedEvents = new Set<string>();
  let patternId = '';
  const patternMapping = new Map<string, string>();
  const patternZoneMapping = new Map<string, string>();
  const clearPatternMappings = () => { patternMapping.clear(); patternZoneMapping.clear(); };
  let saveFailed = false;
  let playtestLog: PlaytestSummary | undefined;
  const stage = () => draft.campaign[stageIndex];
  const wave = () => stage().waves[waveIndex];
  const zones = () => wave().zones ?? [];
  const selectedZone = () => zones().find(({ id }) => selected === `zone-${id}`);
  const tasks = () => wave().tasks ?? [];
  const task = () => tasks()[taskIndex];
  const setup = () => draft.setups.find(({ id }) => id === draft.selectedSetup);
  const currentPattern = () => draft.patterns.find(({ id }) => id === patternId);

  const layers = () => stage().decor ?? [];
  const mapItems = () => objects().filter(({ id }) => mapGroup.has(id));
  const canCopy = (item: MapObject) => !item.linked && Boolean(item.wall || item.zone || item.spawn);
  const layoutRows = (scope: Scope) => sceneRows(stage(), scope === 'wave' ? wave() : undefined);
  let mapCache: { stage: Stage; wave: Wave; items: MapObject[] } | undefined;
  const arena = mountMap({
    tool: () => tool,
    selection: () => mapGroup,
    primary: () => selected,
    objects,
    select(ids, extend, toggle) {
      if (!extend) mapGroup.clear();
      for (const id of ids) {
        if (!toggle || !extend || !mapGroup.delete(id)) mapGroup.add(id);
      }
      selected = ids.find((id) => mapGroup.has(id)) ?? mapGroup.values().next().value ?? 'start';
      focusSceneObject(selected);
      syncTaskSelection();
      mapMessage = '';
      render();
    },
    move(items, anchor, delta) {
      change(() => {
        if (!mapGroup.has(anchor)) chooseObject(anchor);
        moveMapObjects(items, delta);
      });
    },
    place,
    readPaint() {
      const layer = layers()[decorIndex];
      if (layer?.visible) return { rows: [...layer.rows], tile: tool === 'erase' ? '.' : select('decor-tile').value as Tile };
    },
    previewPaint(rows) {
      const decor = layers();
      paintDecor(decorContext, rows ? decor.map((layer, i) => i === decorIndex ? { ...layer, rows } : layer) : decor);
    },
    commitPaint(rows) {
      change(() => { layers()[decorIndex].rows = rows; });
    },
  });
  const sceneEditor = mountSceneEditor({
    stage, wave, file: () => draft, edit: (action) => change(action, true),
    mapSelection: (scope) => [...new Set(mapItems().flatMap((item) => {
      const id = item.linked?.instance?.id ?? item.sceneId;
      return item.scope === scope && id ? [id] : [];
    }))],
    pick(scope, ids, linked) {
      const found = objects().filter((item) => item.scope === scope && (linked
        ? Boolean(item.linked && ids.includes(sceneKey(item.linked.path)))
        : Boolean(item.sceneId && ids.includes(item.sceneId) || item.linked?.instance && ids.includes(item.linked.instance.id))));
      mapGroup = new Set(found.map(({ id }) => id));
      selected = found[0]?.id ?? 'start';
      syncTaskSelection();
      render();
    },
    remove: (scope, node) => change(() => removeSceneNode(scope, node.id), true),
    validateDraft: (file) => { decodeLevelFile(JSON.stringify(file)); },
  });

  function focusSceneObject(id: string): void {
    const item = objects().find((entry) => entry.id === id);
    if (item?.scope && item.sceneId) sceneEditor.focus(item.scope, item.sceneId);
  }

  function chooseObject(id: string): void {
    selected = id;
    mapGroup = new Set([id]);
    mapMessage = '';
    syncTaskSelection();
    focusSceneObject(id);
  }

  function syncTaskSelection(): void {
    if (selected.startsWith('task-')) taskIndex = tasks().findIndex(({ id }) => `task-${id}` === selected);
  }

  input('setup-level').max = String(MAX_PLAYTEST_LEVEL);
  input('setup-progress').max = String(FRUIT_PER_LEVEL - 1 / FRUIT_POINT_SCALE);
  input('setup-score').max = String(MAX_PLAYTEST_SCORE / SCORE_POINT_SCALE);
  input('setup-slowdown').max = String(MAX_PICKUP_SPEED_PENALTY);
  input('zone-radius').min = String(MIN_ZONE_RADIUS);
  input('zone-radius').max = String(MAX_ZONE_RADIUS);

  function objects(): MapObject[] {
    const layout = stage();
    const active = wave();
    if (mapCache?.stage === layout && mapCache.wave === active) return mapCache.items;
    const base: MapObject[] = [
      { id: 'start', scope: 'stage', sceneId: 'start', kind: 'start', point: layout.start },
      ...layout.walls.map((wall, i): MapObject => ({ id: `wall-${i}`, scope: 'stage', sceneId: ownedId(wall, 'wall', i), kind: 'wall', point: wall, wall })),
      ...(active.goal === 'boss' && active.target ? [{ id: 'target', sceneId: 'target', scope: 'wave' as const, kind: 'target' as const, point: active.target }] : []),
      ...tasks().flatMap((entry) => entry.kind === 'reach' && entry.point
        ? [{ id: `task-${entry.id}`, sceneId: `beacon:${entry.id}`, scope: 'wave' as const, kind: 'beacon' as const, point: entry.point, task: entry }] : []),
      ...zones().map((zone): MapObject => ({ id: `zone-${zone.id}`, sceneId: `zone:${zone.id}`, scope: 'wave', kind: 'zone', point: zone.point, zone })),
      ...active.spawns.map((spawn, i): MapObject => ({ id: `spawn-${i}`, sceneId: ownedId(spawn.point, 'spawn', i), scope: 'wave', kind: spawn.kind, point: spawn.point, spawn })),
    ];
    for (const scope of ['stage', 'wave'] as const) {
      if (!(scope === 'stage' ? layout : active).scene) continue;
      for (const entry of expandScene(layoutRows(scope), draft).leaves) {
        const point = nodePosition(entry.node);
        if (!point) continue;
        const sceneId = sceneKey(entry.path);
        const id = entry.instance ? `linked-${scope}-${sceneId}` : `object-${sceneId}`;
        const common = { id, sceneId, scope, point, linked: entry.instance ? entry : undefined };
        const { node } = entry;
        if (node.kind === 'object' && node.object.kind !== 'objective' && node.object.kind !== 'controller') {
          base.push({ ...common, kind: node.object.kind, object: node.object });
        } else if (entry.instance) {
          if (node.kind === 'wall') base.push({ ...common, kind: 'wall', wall: node.wall });
          if (node.kind === 'zone') base.push({ ...common, kind: 'zone', zone: node.zone });
          if (node.kind === 'spawn') base.push({ ...common, kind: node.spawn.kind, spawn: node.spawn });
        }
      }
    }
    mapCache = { stage: layout, wave: active, items: base };
    return base;
  }

  function timelineObjects(): (MapObject & { spawn: Spawn; sceneId: string })[] {
    const available = objects().filter((item): item is MapObject & { spawn: Spawn; sceneId: string } => Boolean(item.spawn && item.sceneId));
    if (!wave().scene) return available;
    const byId = new Map(available.map((item) => [item.sceneId, item]));
    return expandScene(layoutRows('wave'), draft).leaves.flatMap(({ path, node }) => {
      const item = node.kind === 'spawn' ? byId.get(sceneKey(path)) : undefined;
      return item ? [item] : [];
    });
  }

  const availableZones = () => objects().flatMap((item) => item.scope === 'wave' && item.zone ? [item.zone] : []);

  function retime(item: MapObject & { spawn: Spawn }, at: number): void {
    const linked = item.linked;
    if (!linked?.instance) { item.spawn.at = at; return; }
    const instance = wave().scene?.nodes.find((node): node is SceneInstance => node.kind === 'instance' && node.id === linked.instance?.id);
    if (!instance) throw new Error('The linked instance could not be found.');
    const path = linked.path.slice(1);
    const entry = effectiveOverride(instance.overrides ??= [], path);
    if (entry) entry.values.at = at;
    else instance.overrides.push({ path, values: { at } });
  }

  function moveMapObjects(items: MapObject[], delta: Point): void {
    const roots = new Map<SceneInstance, Scope>();
    for (const item of items) if (item.linked?.instance) roots.set(item.linked.instance, item.scope!);
    for (const [instance, scope] of roots) {
      const owner = scope === 'stage' ? stage() : wave();
      const node = owner.scene?.nodes.find((node): node is SceneInstance => node.kind === 'instance' && node.id === instance.id);
      if (!node) continue;
      const from = projectArenaPoint(node.point);
      const to = { x: from.x + delta.x, y: from.y + delta.y };
      const expanded = expandScene([node], draft).leaves;
      if (!withinBounds(to, placementBounds()) || expanded.some(({ node: leaf }) => {
        const point = nodePosition(leaf);
        if (!point) return false;
        const at = projectArenaPoint(point);
        const footprint = leaf.kind === 'wall' ? leaf.wall
          : leaf.kind === 'object' && leaf.object.kind === 'door' ? { ...point, size: leaf.object.size } : undefined;
        return !withinBounds({ x: at.x + delta.x, y: at.y + delta.y }, placementBounds(footprint));
      })) throw new Error('The linked layout would extend past the arena boundary.');
      Object.assign(node.point, unprojectArenaPoint(to));
    }
    for (const item of items) if (!item.linked) Object.assign(item.point, translateObject(item, delta));
  }

  function removeSceneNode(scope: Scope, id: string): void {
    const node = removeSceneRow(stage(), scope === 'wave' ? wave() : undefined, id);
    if (!node) return;
    if (node.kind === 'spawn') checkedEvents.delete(node.id);
    mapCache = undefined;
    chooseObject('start');
    sceneEditor.focus(scope, node.parent ?? (scope === 'stage' ? 'start' : ''));
  }

  function normalizeDraft(): void {
    function ids(points: MarkedPoint[]): void {
      const keys = new Set<string>();
      for (const point of points) {
        if (!point.nodeId || keys.has(point.nodeId)) point.nodeId = freshID();
        keys.add(point.nodeId);
      }
    }
    for (const stage of draft.campaign) {
      ids(stage.walls);
      for (const wave of stage.waves) ids(wave.spawns.map(({ point }) => point));
      function preserveOrder(wave?: Wave): void {
        const doc = (wave ?? stage).scene;
        if (!doc) return;
        const current = new Set(sceneRows(stage, wave, true).map(({ id }) => id));
        const order = new Set((doc.order ?? []).filter((id) => current.has(id)));
        for (const id of current) order.add(id);
        doc.order = [...order];
      }
      preserveOrder();
      for (const wave of stage.waves) preserveOrder(wave);
    }
  }

  const snapshot = () => ({
    value: JSON.stringify(draft),
    selection: { stageIndex, waveIndex, taskIndex, selected, group: [...checkedEvents], patternId,
      mapGroup: [...mapGroup], decorIndex, scene: sceneEditor.selection() },
  });

  function save(): void {
    clearCopyFeedback();
    try {
      localStorage.setItem(STORAGE_KEY, encodeLevelFile(draft));
      saveFailed = false;
      recovered = false;
    } catch { saveFailed = true; }
  }

  function change(action: () => void, check = false): void {
    arena.cancel();
    const before = snapshot();
    mapCache = undefined;
    try {
      action();
      normalizeDraft();
      if (check) decodeLevelFile(JSON.stringify(draft));
    } catch (error) {
      const status = (error as Error).message;
      draft = JSON.parse(before.value) as LevelFile;
      ({ stageIndex, waveIndex, taskIndex, selected, patternId, decorIndex } = before.selection);
      mapGroup = new Set(before.selection.mapGroup);
      checkedEvents = new Set(before.selection.group);
      sceneEditor.restore(before.selection.scene, true);
      mapCache = undefined;
      mapMessage = status;
      render();
      if (check) throw error;
      return;
    }
    mapCache = undefined;
    const value = JSON.stringify(draft);
    if (history.record(before, value)) save();
    render();
  }

  function restore(direction: 'undo' | 'redo'): void {
    arena.cancel();
    const revision = history[direction](snapshot());
    if (!revision) return;
    draft = JSON.parse(revision.value) as LevelFile;
    mapCache = undefined;
    ({ stageIndex, waveIndex, taskIndex, selected, patternId, decorIndex } = revision.selection);
    mapGroup = new Set(revision.selection.mapGroup);
    mapMessage = '';
    checkedEvents = new Set(revision.selection.group);
    sceneEditor.restore(revision.selection.scene);
    clearPatternMappings();
    showPatternStatus('');
    tool = 'select';
    arena.cursor(stage().start);
    save();
    showFileStatus('');
    render();
  }

  function clearCopyFeedback(): void {
    if (showingCopyFeedback) showFileStatus('');
    else fileStatusRevision++;
  }

  function showFileStatus(message: string, copyFeedback = false): void {
    fileStatusRevision++;
    showingCopyFeedback = copyFeedback;
    const status = control('file-status');
    status.textContent = message;
    status.hidden = !message;
    const text = control<HTMLTextAreaElement>('export-text');
    text.hidden = true;
    text.value = '';
  }

  function render(): void {
    const active = wave();
    const items = objects();
    const ids = new Set(items.map(({ id }) => id));
    mapGroup = new Set([...mapGroup].filter((id) => ids.has(id)));
    if (mapGroup.size && !mapGroup.has(selected)) selected = mapGroup.values().next().value!;
    const item = items.find(({ id }) => id === selected) ?? items[0];
    selected = item.id;
    const group = items.filter(({ id }) => mapGroup.has(id));
    const canEdit = group.length === 1 && !item.linked;
    control('object-position').hidden = !canEdit;
    input('position-x').value = String(Number((item.point.x * 100).toFixed(1)));
    input('position-y').value = String(Number((item.point.y * 100).toFixed(1)));
    options(select('stage'), draft.campaign.map((entry, i) => [String(i), `${i + 1}. ${entry.name}`]), String(stageIndex));
    options(select('wave'), stage().waves.map((entry, i) => [String(i), `${i + 1}. ${entry.name}`]), String(waveIndex));
    const objectOptions: [string, string][] = items.map((entry) => [entry.id, entry.spawn ? `${eventName(entry.spawn)} · ${entry.spawn.at}s`
      : entry.object?.name ?? entry.zone?.name ?? entry.task?.name ?? tools[entry.kind]]);
    if (!group.length) objectOptions.unshift(['', 'Choose an object']);
    options(select('object'), objectOptions, group.length ? selected : '');
    input('stage-name').value = stage().name;
    input('wave-name').value = active.name;
    select('goal').value = active.goal;
    control('amount-label').textContent = { survive: 'Seconds to survive', collect: 'Snacks needed', boss: 'Switch hits needed', scripted: 'Scripted objective' }[active.goal];
    input('amount').disabled = active.goal === 'scripted';
    input('amount').value = String(active.amount);
    control('window-label').hidden = active.goal !== 'boss';
    input('window').value = String(active.window);
    control('boss-fields').hidden = active.goal !== 'boss';
    input('boss-delay').value = String(active.bossDelay ?? 0);
    input('boss-rest').value = String(active.bossRest ?? 0);
    select('tasks-once').value = active.tasksOnce ? 'once' : 'repeat';
    renderTasks();
    renderGeometry(item, canEdit);
    renderSpawn(canEdit ? item.spawn : undefined);
    renderSetup();
    const timeline = timelineObjects();
    checkedEvents = new Set(timeline.filter((entry) => checkedEvents.has(entry.sceneId)).map(({ sceneId }) => sceneId));
    const marks = new Set(timeline.flatMap((entry, index) => checkedEvents.has(entry.sceneId) ? [index] : []));
    const activeIndex = timeline.findIndex(({ id }) => id === selected);
    renderTimeline(control('timeline'), { ...active, zones: availableZones(), spawns: timeline.map(({ spawn }) => spawn) },
      `spawn-${activeIndex}`, select('timeline-scale').value, marks, (index, included) => {
      if (included) checkedEvents.add(timeline[index].sceneId);
      else checkedEvents.delete(timeline[index].sceneId);
      showPatternStatus('');
      renderPatternSelection();
    }, (index) => {
      chooseObject(timeline[index].id);
      render();
      select('object').focus({ preventScroll: true });
    }, (index, at) => {
      change(() => { retime(timeline[index], at); chooseObject(timeline[index].id); });
      document.getElementById(`timeline-event-${index}`)?.focus({ preventScroll: true });
    });
    renderPatternTools();

    control('stage-up').disabled = stageIndex === 0;
    control('stage-down').disabled = stageIndex === draft.campaign.length - 1;
    control('wave-up').disabled = waveIndex === 0;
    control('wave-down').disabled = waveIndex === stage().waves.length - 1;
    control('remove-stage').disabled = draft.campaign.length <= 1;
    control('remove-wave').disabled = stage().waves.length <= 1;
    control('remove-object').disabled = !canEdit || selected === 'start';
    control('duplicate-event').disabled = !canEdit || !item.spawn;
    control('move-object').disabled = !group.length;
    control('move-object').textContent = group.length > 1 ? 'Move selection' : 'Move on map';
    control('duplicate-selection').disabled = !group.length || !group.every(canCopy);
    const selectionStatus = control('selection-status');
    selectionStatus.textContent = mapMessage || (group.length > 1
      ? `${group.length} selected${group.every(canCopy) ? '' : '. Starts, switches, and task beacons can only be moved.'}` : '');
    selectionStatus.hidden = !selectionStatus.textContent;
    for (const button of palette.querySelectorAll('button')) {
      button.hidden = (button.dataset.tool === 'target' && active.goal !== 'boss')
        || (button.dataset.tool === 'beacon' && task()?.kind !== 'reach');
      button.setAttribute('aria-pressed', String(button.dataset.tool === tool));
    }
    renderDecor();
    arena.draw(items);
    sceneEditor.render();
    const startLevel = setup()?.start.level ?? FRESH_START.level;
    const waveIssue = compileCampaign([{ ...stage(), waves: [active] }], draft, startLevel).issue;
    const issue = draft.campaign.length === 1 && stage().waves.length === 1 ? waveIssue : compileCampaign(draft.campaign, draft, startLevel).issue;
    control('play').disabled = !ready || pendingImport !== undefined || Boolean(issue);
    control('play-wave').disabled = !ready || pendingImport !== undefined || Boolean(waveIssue);
    control('undo').disabled = !history.canUndo;
    control('redo').disabled = !history.canRedo;
    const storageNotice = saveFailed ? 'Browser storage is unavailable. This draft lasts until you leave the page.' : recovered
      ? 'Could not read a saved draft. You can edit or export the draft shown here.' : '';
    control('status').textContent = [storageNotice, waveIssue || issue].filter(Boolean).join(' ')
      || 'Changes save automatically in this browser';
  }

  function renderGeometry(item: MapObject, canEdit: boolean): void {
    control('wall-fields').hidden = !canEdit || !item.wall;
    if (item.wall) {
      const size = wallSize(item.wall);
      const { x, y } = projectArenaPoint(item.wall);
      input('wall-width').value = String(size.width);
      input('wall-height').value = String(size.height);
      input('wall-width').max = String(Math.min(MAX_WALL_SIZE, Math.floor(2 * Math.min(x - PADDING.x, CUSTOM_WIDTH - PADDING.x - x) + 1e-8)));
      input('wall-height').max = String(Math.min(MAX_WALL_SIZE, Math.floor(2 * Math.min(y - PADDING.y, FIELD_HEIGHT - PADDING.y - y) + 1e-8)));
    }
    control('zone-fields').hidden = !canEdit || !item.zone;
    const zone = item.zone;
    if (!zone) return;
    input('zone-name').value = zone.name;
    select('zone-shape').value = zone.shape ?? 'circle';
    control('zone-radius-field').hidden = !('radius' in zone);
    control('zone-size').hidden = 'radius' in zone;
    if ('radius' in zone) input('zone-radius').value = String(zone.radius);
    else {
      input('zone-width').value = String(zone.width);
      input('zone-height').value = String(zone.height);
    }
  }

  function renderDecor(): void {
    const decor = layers();
    decorIndex = clamp(decorIndex, 0, Math.max(0, decor.length - 1));
    const active = decor[decorIndex];
    paintDecor(decorContext, decor);
    options(select('decor-layer'), decor.map(({ name }, index) => [String(index), name]), String(decorIndex));
    select('decor-layer').disabled = !decor.length;
    control('decor-fields').hidden = !active;
    control('decor-add').disabled = decor.length >= MAX_DECOR_LAYERS;
    if (!active) return;
    input('decor-name').value = active.name;
    input('decor-visible').checked = active.visible;
    control('decor-back').disabled = decorIndex === 0;
    control('decor-front').disabled = decorIndex === decor.length - 1;
    for (const mode of ['paint', 'erase'] as const) {
      control(`decor-${mode}`).disabled = !active.visible;
      control(`decor-${mode}`).setAttribute('aria-pressed', String(tool === mode));
    }
  }

  function showPatternStatus(message: string): void {
    control('pattern-status').textContent = message;
  }

  function renderPatternSelection(): void {
    const count = checkedEvents.size;
    control('pattern-selection').textContent = count
      ? `${count} ${count === 1 ? 'event' : 'events'} checked.`
      : 'Check events in the timeline to work with them as a group.';
    control('save-pattern').disabled = count === 0;
    control('shift-events').disabled = count === 0;
  }

  function renderPatternTools(): void {
    renderPatternSelection();
    if (!currentPattern()) {
      patternId = draft.patterns[0]?.id ?? '';
      clearPatternMappings();
    }
    const pattern = currentPattern();
    control('saved-patterns').hidden = !pattern;
    if (!pattern) return;
    options(select('pattern'), draft.patterns.map(({ id, name, events }, index) =>
      [id, `${index + 1}. ${name} (${events.length})`]), patternId);
    const taskChoices: [string, string][] = [['', 'Choose a destination task'], ...tasks().map(({ id, name, kind }, index): [string, string] =>
      [id, `${index + 1}. ${name} · ${TASK_NAMES[kind]}`])];
    const zoneChoices: [string, string][] = [['', 'Choose a destination zone'], ...availableZones().map(({ id, name }, index): [string, string] =>
      [id, `${index + 1}. ${name}`])];
    const missingTasks = pattern.triggers.length > 0 && tasks().length === 0;
    const missingZones = Boolean(pattern.zoneTriggers?.length) && availableZones().length === 0;
    const help = control('pattern-trigger-help');
    help.hidden = !missingTasks && !missingZones;
    help.textContent = missingTasks && missingZones ? 'Add a mini-task and a zone to map all pattern triggers.'
      : missingTasks ? 'Add a mini-task to this wave to map the pattern’s task triggers.'
      : 'Place a zone in this wave to map the pattern’s zone triggers.';
    control('place-pattern').disabled = missingTasks || missingZones;
    const fields = control('pattern-triggers');
    const triggerField = (labelText: string, id: string, choices: [string, string][], mapping: Map<string, string>) => {
      const label = document.createElement('label');
      label.textContent = labelText;
      const destination = document.createElement('select');
      options(destination, choices, mapping.get(id) ?? '');
      if (destination.selectedIndex < 0) destination.value = '';
      destination.onchange = () => {
        mapping.set(id, destination.value);
        showPatternStatus('');
      };
      label.append(destination);
      return label;
    };
    const mappings = [
      ...pattern.triggers.map((trigger, index) => triggerField(
        `Task trigger ${index + 1}: ${trigger.name} · ${TASK_NAMES[trigger.kind]}`, trigger.id, taskChoices, patternMapping)),
      ...(pattern.zoneTriggers ?? []).map((trigger, index) => triggerField(
        `Zone trigger ${index + 1}: ${trigger.name}`, trigger.id, zoneChoices, patternZoneMapping)),
    ];
    fields.hidden = missingTasks || missingZones || mappings.length === 0;
    fields.replaceChildren(...mappings);
  }

  function renderSetup(): void {
    const active = setup();
    options(select('setup'), [['', FRESH_SETUP_NAME], ...draft.setups.map(({ id, name }): [string, string] => [id, name])],
      draft.selectedSetup ?? '');
    control('setup-fields').hidden = !active;
    if (!active) return;
    const { start } = active;
    input('setup-name').value = active.name;
    input('setup-level').value = String(start.level);
    input('setup-progress').value = String(start.progress / FRUIT_POINT_SCALE);
    input('setup-lives').value = String(start.lives);
    input('setup-score').value = String(start.score / SCORE_POINT_SCALE);
    input('setup-slowdown').value = String(start.slowdown);
  }

  function renderPlaytestLog(): void {
    if (!playtestLog) return;
    const { scope, setupName, entries, total } = playtestLog;
    control('playtest-log').hidden = false;
    control('log-title').textContent = `Last ${scope} playtest log (${total} ${total === 1 ? 'event' : 'events'})`;
    const omitted = total - entries.length;
    const details = !total ? 'No simulation events yet.'
      : omitted ? `Showing the last ${entries.length} events. Times are measured from the start of the run.`
      : 'Times are measured from the start of the run.';
    control('log-status').textContent = `${setupName} · ${details}`;
    const list = control('log-entries');
    list.hidden = entries.length === 0;
    list.replaceChildren(...entries.map(({ seconds, stage, wave, message }) => {
      const item = document.createElement('li');
      const clock = document.createElement('span');
      clock.className = 'playtest-clock';
      clock.textContent = `${seconds.toFixed(2)}s`;
      const description = document.createElement('span');
      description.textContent = `${stage} · ${wave} · ${message}`;
      item.append(clock, description);
      return item;
    }));
  }

  function renderTasks(): void {
    const current = task();
    control('task-settings').hidden = !current;
    if (!current) return;
    options(select('task'), tasks().map((entry, i) => [String(i), `${i + 1}. ${entry.name}`]), String(taskIndex));
    input('task-name').value = current.name;
    select('task-goal').value = current.kind;
    control('task-amount-field').hidden = current.kind === 'reach';
    control('task-amount-label').textContent = { reach: 'Target', collect: 'Snacks to collect', survive: 'Seconds to survive',
      dodge: 'Trains to dodge', hold: 'Seconds to hold' }[current.kind];
    input('task-amount').value = String(current.amount);
    control('task-zone-field').hidden = current.kind !== 'hold';
    if (current.kind === 'hold') {
      const choices: [string, string][] = [['', 'Choose a zone'], ...availableZones().map(({ id, name }, index): [string, string] =>
        [id, `${index + 1}. ${name}`])];
      if (current.zoneId && !availableZones().some(({ id }) => id === current.zoneId)) choices.push([current.zoneId, 'Missing zone']);
      options(select('task-zone'), choices, current.zoneId ?? '');
    }
    input('task-deadline').value = String(current.deadline);
    control('beacon-help').hidden = current.kind !== 'reach';
    control('task-up').disabled = taskIndex === 0;
    control('task-down').disabled = taskIndex === tasks().length - 1;
  }

  function renderSpawn(spawn?: Spawn): void {
    control('spawn-fields').hidden = !spawn;
    control('train-fields').hidden = spawn?.kind !== 'train';
    control('power-fields').hidden = spawn?.kind !== 'powerup';
    if (!spawn) return;
    const triggers: [string, string][] = [['', 'Wave start'],
      ...tasks().map(({ id, name }, index): [string, string] => [`task:${id}`, `After task ${index + 1}: ${name}`]),
      ...availableZones().map(({ id, name }, index): [string, string] => [`zone:${id}`, `Enter zone ${index + 1}: ${name}`])];
    const trigger = spawn.onZone ? `zone:${spawn.onZone}` : spawn.afterTask ? `task:${spawn.afterTask}` : '';
    if (!triggers.some(([id]) => id === trigger)) triggers.push([trigger, spawn.onZone ? 'Missing zone' : 'Missing task']);
    options(select('trigger'), triggers, trigger);
    input('time').value = String(spawn.at);
    input('repeat-count').value = String(spawn.count ?? 1);
    control('repeat-interval-field').hidden = (spawn.count ?? 1) < 2;
    input('repeat-interval').value = String(spawn.every ?? 1);
    control('lifetime-field').hidden = spawn.kind === 'train';
    if (spawn.kind === 'train') {
      select('direction').value = spawn.direction;
      input('warning').value = String(spawn.warning);
      input('train-speed').value = String(spawn.speed ?? 235);
      return;
    }
    input('lifetime').value = String(spawn.lifetime ?? 0);
    if (spawn.kind !== 'powerup') return;
    const { label, effect, duration, strength } = spawn.power;
    input('power-name').value = label;
    input('power-color').value = spawn.power.color ?? POWER_COLORS[effect];
    select('power-effect').value = effect;
    input('power-duration').value = String(duration);
    input('power-strength').value = String(strength);
    control('power-duration-field').hidden = effect === 'heal';
    control('power-strength-field').hidden = effect === 'heal' || effect === 'guard';
    control('power-strength-label').textContent = effect === 'slow' ? 'Train speed reduction (%)' : 'Player speed increase (%)';
  }

  function place(at: Point): void {
    const activeTool = tool;
    if (activeTool === 'select' || activeTool === 'box' || activeTool === 'pan' || activeTool === 'paint' || activeTool === 'erase') return;
    const point = unprojectArenaPoint(at);
    change(() => {
      if (activeTool === 'move') {
        const items = movementItems(mapItems(), objects());
        const anchor = items.find(({ id }) => id === selected);
        if (!anchor) return;
        const delta = moveTo(items, anchor, at, arena.snap());
        moveMapObjects(items, delta);
        arena.cursor(anchor.point);
        tool = 'select';
      } else if (activeTool === 'start') {
        stage().start = point;
        chooseObject('start');
      } else if (activeTool === 'wall') {
        chooseObject(`wall-${stage().walls.push(point) - 1}`);
      } else if (activeTool === 'target') {
        wave().target = point;
        chooseObject('target');
      } else if (activeTool === 'beacon') {
        const current = task();
        if (current?.kind === 'reach') {
          current.point = point;
          chooseObject(`task-${current.id}`);
        }
      } else if (activeTool === 'zone') {
        const list = wave().zones ??= [];
        const zone = { id: crypto.randomUUID(), name: `Zone ${list.length + 1}`, point, radius: 60 };
        list.push(zone);
        chooseObject(`zone-${zone.id}`);
      } else if (activeTool === 'plate' || activeTool === 'door' || activeTool === 'hazard' || activeTool === 'actor' || activeTool === 'waypoint') {
        const entry = makeObject(activeTool, point);
        (wave().scene ??= makeDocument()).nodes.push(entry);
        mapCache = undefined;
        chooseObject(`object-${entry.id}`);
      } else {
        const spawn: Spawn = activeTool === 'train'
          ? { at: 0, kind: 'train', point, direction: 'right', warning: 0.9 }
          : activeTool === 'powerup'
            ? { at: 0, kind: 'powerup', point, power: { label: POWER_NAMES.haste, effect: 'haste', duration: 5, strength: 50 } }
            : { at: 0, kind: activeTool, point };
        chooseObject(`spawn-${wave().spawns.push(spawn) - 1}`);
      }
    });
  }

  for (const [key, text] of Object.entries({ select: 'Select', box: 'Box select', pan: 'Pan', ...tools })) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = text;
    button.dataset.tool = key;
    button.onclick = () => { arena.cancel(); tool = key as EditorTool; render(); };
    palette.append(button);
  }

  function selectLayout(newStage = false): void {
    arena.cancel();
    chooseObject('start');
    checkedEvents.clear();
    clearPatternMappings();
    showPatternStatus('');
    taskIndex = 0;
    tool = 'select';
    if (newStage) {
      decorIndex = 0;
      arena.fit();
    }
    arena.cursor(stage().start);
  }

  select('stage').addEventListener('change', () => {
    arena.cancel();
    stageIndex = Number(select('stage').value);
    waveIndex = 0;
    selectLayout(true);
    render();
  });
  select('wave').addEventListener('change', () => { arena.cancel(); waveIndex = Number(select('wave').value); selectLayout(); render(); });
  select('object').addEventListener('change', () => {
    const id = select('object').value;
    if (!id) return;
    arena.cancel();
    chooseObject(id);
    render();
  });
  select('timeline-scale').addEventListener('change', render);
  select('pattern').addEventListener('change', () => {
    patternId = select('pattern').value;
    clearPatternMappings();
    showPatternStatus('');
    renderPatternTools();
  });
  for (const field of ['pattern-name', 'pattern-offset', 'shift-offset']) {
    input(field).addEventListener('input', () => showPatternStatus(''));
  }
  const checkedTimeline = () => timelineObjects().filter(({ sceneId }) => checkedEvents.has(sceneId));
  control('save-pattern').onclick = () => {
    const name = input('pattern-name').value.trim();
    if (!name) {
      showPatternStatus('Enter a name for this pattern.');
      input('pattern-name').focus();
      return;
    }
    try {
      const pattern = capturePattern(crypto.randomUUID(), name, checkedTimeline().map(({ spawn }) => spawn), tasks(), availableZones());
      change(() => {
        draft.patterns.push(pattern);
        patternId = pattern.id;
        clearPatternMappings();
      }, true);
      input('pattern-name').value = '';
      showPatternStatus(`Saved ${pattern.name}.`);
    } catch (error) {
      showPatternStatus((error as Error).message);
    }
  };
  control('shift-events').onclick = () => {
    try {
      const events = checkedTimeline();
      const offset = input('shift-offset').valueAsNumber;
      const delays = shiftedDelays(events.map(({ spawn }) => spawn), offset);
      if (!offset) {
        showPatternStatus('Enter a nonzero offset to shift the checked events.');
        return;
      }
      change(() => events.forEach((event, index) => retime(event, delays[index])));
      showPatternStatus(`Shifted ${events.length} ${events.length === 1 ? 'event' : 'events'}.`);
    } catch (error) {
      showPatternStatus((error as Error).message);
    }
  };
  control('place-pattern').onclick = () => {
    const pattern = currentPattern();
    if (!pattern) return;
    try {
      const active = wave();
      const events = instantiatePattern(pattern, { ...active, zones: availableZones() }, patternMapping, input('pattern-offset').valueAsNumber, patternZoneMapping);
      change(() => {
        const first = active.spawns.length;
        const ids = events.map((event) => {
          const id = freshID();
          (event.point as MarkedPoint).nodeId = id;
          active.spawns.push(event);
          return id;
        });
        checkedEvents = new Set(ids);
        chooseObject(`spawn-${first}`);
      });
      showPatternStatus(`Placed ${pattern.name} in ${active.name}.`);
    } catch (error) {
      showPatternStatus((error as Error).message);
    }
  };
  control('remove-pattern').onclick = () => {
    const pattern = currentPattern();
    if (!pattern) return;
    change(() => {
      draft.patterns = draft.patterns.filter(({ id }) => id !== pattern.id);
      patternId = draft.patterns[0]?.id ?? '';
      clearPatternMappings();
    });
    showPatternStatus(`Removed ${pattern.name} from saved patterns.`);
    (currentPattern() ? select('pattern') : input('pattern-name')).focus({ preventScroll: true });
  };
  for (const button of dialog.querySelectorAll<HTMLButtonElement>('[data-editor-section]')) {
    button.onclick = () => {
      const heading = document.getElementById(button.dataset.editorSection!);
      heading?.scrollIntoView({ block: 'start' });
    };
  }
  select('task').addEventListener('change', () => {
    taskIndex = Number(select('task').value);
    if (task()?.kind !== 'reach' && tool === 'beacon') tool = 'select';
    render();
  });
  select('goal').addEventListener('change', () => change(() => {
    wave().goal = select('goal').value as Wave['goal'];
    wave().amount = wave().goal === 'survive' ? 10 : 1;
    if (wave().goal !== 'boss' && tool === 'target') tool = 'select';
  }));
  input('stage-name').addEventListener('change', () => change(() => { stage().name = input('stage-name').value.trim() || `Stage ${stageIndex + 1}`; }));
  input('wave-name').addEventListener('change', () => change(() => { wave().name = input('wave-name').value.trim() || `Wave ${waveIndex + 1}`; }));
  input('task-name').addEventListener('change', () => change(() => { task().name = input('task-name').value.trim() || `Task ${taskIndex + 1}`; }));
  select('task-goal').addEventListener('change', () => change(() => {
    const activeTask = task();
    activeTask.kind = select('task-goal').value as TaskGoal;
    activeTask.amount = activeTask.kind === 'survive' ? 5 : 1;
    if (activeTask.kind === 'hold' && availableZones().length === 1) activeTask.zoneId = availableZones()[0].id;
    if (activeTask.kind !== 'hold') delete activeTask.zoneId;
    if (activeTask.kind !== 'reach' && tool === 'beacon') tool = 'select';
  }));
  select('task-zone').addEventListener('change', () => change(() => {
    task().zoneId = select('task-zone').value || undefined;
  }));
  input('zone-name').addEventListener('change', () => change(() => {
    const zone = selectedZone();
    if (zone) zone.name = input('zone-name').value.trim() || zone.name;
  }));

  function numberField(id: string, apply: (value: number) => void): void {
    const field = input(id);
    field.addEventListener('change', () => {
      if (!Number.isFinite(field.valueAsNumber)) { render(); return; }
      const step = Number(field.step);
      change(() => apply(clamp(Math.round(field.valueAsNumber / step) * step, Number(field.min), Number(field.max))));
    });
  }
  select('setup').addEventListener('change', () => {
    const id = select('setup').value || null;
    if (id === draft.selectedSetup) return;
    change(() => { draft.selectedSetup = id; });
  });
  control('add-setup').onclick = () => {
    change(() => {
      const id = crypto.randomUUID();
      const names = new Set(draft.setups.map(({ name }) => name));
      let index = 1;
      while (names.has(`Setup ${index}`)) index++;
      draft.setups.push({ id, name: `Setup ${index}`, start: { ...(setup()?.start ?? FRESH_START) } });
      draft.selectedSetup = id;
    });
    control<HTMLDetailsElement>('setup-fields').open = true;
    input('setup-name').select();
    input('setup-name').focus();
  };
  control('remove-setup').onclick = () => {
    change(() => {
      draft.setups = draft.setups.filter(({ id }) => id !== draft.selectedSetup);
      draft.selectedSetup = null;
    });
    select('setup').focus();
  };
  input('setup-name').addEventListener('change', () => change(() => {
    const active = setup();
    if (active) active.name = input('setup-name').value.trim() || active.name;
  }));
  for (const field of ['level', 'progress', 'lives', 'score', 'slowdown'] as const) {
    numberField(`setup-${field}`, (value) => {
      const active = setup();
      if (!active) return;
      const scale = field === 'progress' ? FRUIT_POINT_SCALE : field === 'score' ? SCORE_POINT_SCALE : 1;
      active.start[field] = field === 'slowdown' ? Number(value.toFixed(2)) : Math.round(value * scale);
    });
  }
  const selectedSpawn = () => objects().find(({ id }) => id === selected)?.spawn;
  const selectedPower = () => {
    const spawn = selectedSpawn();
    return spawn?.kind === 'powerup' ? spawn.power : undefined;
  };
  numberField('amount', (value) => { wave().amount = value; });
  for (const axis of ['x', 'y'] as const) {
    numberField(`position-${axis}`, (value) => {
      const item = mapItems()[0];
      if (!item) return;
      const proposed = projectArenaPoint({ ...item.point, [axis]: value / 100 });
      const bounds = mapObjectBounds(item);
      proposed.x = clamp(proposed.x, bounds.left, bounds.right);
      proposed.y = clamp(proposed.y, bounds.top, bounds.bottom);
      item.point[axis] = clamp(unprojectArenaPoint(proposed)[axis]);
    });
  }
  numberField('window', (value) => { wave().window = value; });
  numberField('boss-delay', (value) => { wave().bossDelay = Number(value.toFixed(1)); });
  numberField('boss-rest', (value) => { wave().bossRest = Number(value.toFixed(1)); });
  numberField('task-amount', (value) => { task().amount = value; });
  numberField('task-deadline', (value) => { task().deadline = Number(value.toFixed(1)); });
  numberField('zone-radius', (value) => {
    const zone = selectedZone();
    if (zone && 'radius' in zone) zone.radius = value;
  });
  for (const dimension of ['width', 'height'] as const) {
    numberField(`wall-${dimension}`, (value) => {
      const wall = mapItems()[0]?.wall;
      if (wall) wall.size = { ...wallSize(wall), [dimension]: value };
    });
    numberField(`zone-${dimension}`, (value) => {
      const zone = selectedZone();
      if (zone && !('radius' in zone)) zone[dimension] = value;
    });
  }
  select('zone-shape').onchange = () => change(() => {
    const zone = selectedZone();
    if (!zone) return;
    const shape = select('zone-shape').value as NonNullable<EncounterZone['shape']>;
    const size = zoneSize(zone);
    const { id, name, point } = zone;
    const next: EncounterZone = shape === 'circle'
      ? { id, name, point, radius: Math.min(size.width, size.height) / 2 }
      : { id, name, point, shape, ...size };
    zones()[zones().indexOf(zone)] = next;
  });
  numberField('time', (value) => { const spawn = selectedSpawn(); if (spawn) spawn.at = Number(value.toFixed(1)); });
  numberField('repeat-count', (value) => { const spawn = selectedSpawn(); if (spawn) spawn.count = value; });
  numberField('repeat-interval', (value) => { const spawn = selectedSpawn(); if (spawn) spawn.every = Number(value.toFixed(1)); });
  numberField('lifetime', (value) => { const spawn = selectedSpawn(); if (spawn && spawn.kind !== 'train') spawn.lifetime = Number(value.toFixed(1)); });
  numberField('warning', (value) => { const spawn = selectedSpawn(); if (spawn?.kind === 'train') spawn.warning = Number(value.toFixed(1)); });
  numberField('train-speed', (value) => { const spawn = selectedSpawn(); if (spawn?.kind === 'train') spawn.speed = value; });
  numberField('power-duration', (value) => { const power = selectedPower(); if (power) power.duration = Number(value.toFixed(1)); });
  numberField('power-strength', (value) => { const power = selectedPower(); if (power) power.strength = value; });
  select('trigger').addEventListener('change', () => change(() => {
    const spawn = selectedSpawn();
    if (!spawn) return;
    const value = select('trigger').value;
    spawn.afterTask = value.startsWith('task:') ? value.slice(5) : undefined;
    spawn.onZone = value.startsWith('zone:') ? value.slice(5) : undefined;
  }));
  select('tasks-once').addEventListener('change', () => change(() => {
    wave().tasksOnce = select('tasks-once').value === 'once';
  }));
  input('power-name').addEventListener('change', () => change(() => {
    const power = selectedPower();
    if (power) power.label = input('power-name').value.trim() || POWER_NAMES[power.effect];
  }));
  input('power-color').addEventListener('change', () => change(() => {
    const power = selectedPower();
    if (power) power.color = input('power-color').value;
  }));
  select('power-effect').addEventListener('change', () => change(() => {
    const power = selectedPower();
    if (!power) return;
    const effect = select('power-effect').value as PowerKind;
    Object.assign(power, withPowerEffect(power, effect));
  }));
  select('direction').addEventListener('change', () => change(() => {
    const spawn = selectedSpawn();
    if (spawn?.kind === 'train') spawn.direction = select('direction').value as TrainDirection;
  }));
  control('add-stage').onclick = () => change(() => {
    const campaign = draft.campaign;
    stageIndex = campaign.push(newStage(campaign.length + 1)) - 1;
    waveIndex = 0;
    selectLayout(true);
  });
  control('add-wave').onclick = () => change(() => { waveIndex = stage().waves.push(newWave(stage().waves.length + 1)) - 1; selectLayout(); });
  control('duplicate-wave').onclick = () => change(() => {
    const copy = structuredClone(wave());
    copy.name = `${copy.name.slice(0, 41)} (copy)`;
    waveIndex++;
    stage().waves.splice(waveIndex, 0, copy);
    selectLayout();
  });
  control('add-task').onclick = () => change(() => {
    const list = wave().tasks ??= [];
    const id = crypto.randomUUID();
    taskIndex = list.push({ id, name: `Task ${list.length + 1}`, kind: 'reach', amount: 1, deadline: 0, point: null }) - 1;
    tool = 'beacon';
  });
  control('remove-task').onclick = () => change(() => {
    const list = tasks();
    const [removed] = list.splice(taskIndex, 1);
    mapGroup.delete(`task-${removed.id}`);
    if (selected === `task-${removed.id}`) selected = 'start';
    taskIndex = Math.max(0, Math.min(taskIndex, list.length - 1));
    if (task()?.kind !== 'reach' && tool === 'beacon') tool = 'select';
  });
  control('remove-stage').onclick = () => change(() => {
    const campaign = draft.campaign;
    campaign.splice(stageIndex, 1);
    stageIndex = Math.min(stageIndex, campaign.length - 1);
    waveIndex = 0;
    selectLayout(true);
  });
  control('remove-wave').onclick = () => change(() => {
    stage().waves.splice(waveIndex, 1);
    waveIndex = Math.min(waveIndex, stage().waves.length - 1);
    selectLayout();
  });

  for (const [id, offset] of [['up', -1], ['down', 1]] as const) {
    control(`stage-${id}`).onclick = () => change(() => {
      const campaign = draft.campaign;
      const next = stageIndex + offset;
      [campaign[stageIndex], campaign[next]] = [campaign[next], campaign[stageIndex]];
      stageIndex = next;
    });
    control(`wave-${id}`).onclick = () => change(() => {
      const list = stage().waves;
      const next = waveIndex + offset;
      [list[waveIndex], list[next]] = [list[next], list[waveIndex]];
      waveIndex = next;
    });
    control(`task-${id}`).onclick = () => change(() => {
      const list = tasks();
      const next = taskIndex + offset;
      [list[taskIndex], list[next]] = [list[next], list[taskIndex]];
      taskIndex = next;
    });
  }

  control('move-object').onclick = () => {
    arena.cancel();
    tool = 'move';
    arena.cursor(objects().find(({ id }) => id === selected)!.point);
    render();
    arena.focus();
  };
  control('duplicate-selection').onclick = () => {
    const items = mapItems();
    if (!items.length || !items.every(canCopy)) return;
    const amount = arena.snap() || 20;
    const requests = [{ x: amount, y: 0 }, { x: 0, y: amount }, { x: -amount, y: 0 }, { x: 0, y: -amount }];
    const anchor = items.find(({ id }) => id === selected) ?? items[0];
    const delta = requests.map((request) => mapDelta(items, anchor, request, 0)).find(({ x, y }) => x || y);
    if (!delta) {
      mapMessage = 'There is no room to offset this selection within the arena.';
      render();
      return;
    }
    change(() => {
      const copied = new Set<string>();
      const zoneIds = new Map<string, string>();
      for (const item of items) if (item.zone) zoneIds.set(item.zone.id, crypto.randomUUID());
      for (const item of items) {
        const point = translateObject(item, delta);
        if (item.wall) {
          const copy = { ...structuredClone(item.wall), ...point };
          copied.add(`wall-${stage().walls.push(copy) - 1}`);
        } else if (item.zone) {
          const id = zoneIds.get(item.zone.id)!;
          (wave().zones ??= []).push({ ...structuredClone(item.zone), id, point });
          copied.add(`zone-${id}`);
        } else if (item.spawn) {
          const copy = { ...structuredClone(item.spawn), point };
          if (copy.onZone) copy.onZone = zoneIds.get(copy.onZone) ?? copy.onZone;
          copied.add(`spawn-${wave().spawns.push(copy) - 1}`);
        }
      }
      mapGroup = copied;
      selected = copied.values().next().value!;
      mapMessage = '';
    });
  };

  options(select('decor-tile'), Object.entries(TILE_NAMES), '1');
  select('decor-layer').onchange = () => {
    arena.cancel();
    decorIndex = Number(select('decor-layer').value);
    if (!layers()[decorIndex].visible) tool = 'select';
    render();
  };
  select('decor-tile').onchange = () => { arena.cancel(); };
  control('decor-add').onclick = () => change(() => {
    const decor = stage().decor ??= [];
    if (decor.length >= MAX_DECOR_LAYERS) return;
    let index = 1;
    while (decor.some(({ name }) => name === `Layer ${index}`)) index++;
    decorIndex = decor.push(newDecorLayer(`Layer ${index}`)) - 1;
  });
  input('decor-name').onchange = () => change(() => {
    const layer = layers()[decorIndex];
    layer.name = input('decor-name').value.trim() || layer.name;
  });
  input('decor-visible').onchange = () => change(() => {
    layers()[decorIndex].visible = input('decor-visible').checked;
    if (!layers()[decorIndex].visible && (tool === 'paint' || tool === 'erase')) tool = 'select';
  });
  for (const mode of ['paint', 'erase'] as const) {
    control(`decor-${mode}`).onclick = () => {
      arena.cancel();
      tool = mode;
      render();
      arena.focus();
    };
  }
  for (const [key, step] of [['back', -1], ['front', 1]] as const) {
    control(`decor-${key}`).onclick = () => change(() => {
      const decor = layers();
      const next = decorIndex + step;
      [decor[next], decor[decorIndex]] = [decor[decorIndex], decor[next]];
      decorIndex = next;
    });
  }
  control('decor-remove').onclick = () => change(() => {
    const decor = layers();
    decor.splice(decorIndex, 1);
    if (!decor.length) delete stage().decor;
    decorIndex = Math.min(decorIndex, Math.max(decor.length - 1, 0));
    if (!decor[decorIndex]?.visible && (tool === 'paint' || tool === 'erase')) tool = 'select';
  });
  control('remove-object').onclick = () => {
    const item = objects().find(({ id }) => id === selected);
    if (!item?.scope || !item.sceneId || item.linked) return;
    const { scope, sceneId } = item;
    change(() => removeSceneNode(scope, sceneId));
  };
  control('duplicate-event').onclick = () => change(() => {
    const spawn = selectedSpawn();
    if (spawn) chooseObject(`spawn-${wave().spawns.push(structuredClone(spawn)) - 1}`);
  });
  control('undo').onclick = () => restore('undo');
  control('redo').onclick = () => restore('redo');
  dialog.addEventListener('cancel', (event) => { if (arena.cancel()) event.preventDefault(); });
  dialog.addEventListener('close', () => {
    if (!dialog.open) {
      arena.cancel();
      clearCopyFeedback();
    }
  });
  dialog.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.isComposing || event.altKey || (!event.ctrlKey && !event.metaKey)) return;
    const target = event.target;
    if (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement && target.type !== 'range' && target.type !== 'checkbox') return;
    const key = event.key.toLowerCase();
    if (key !== 'z' && key !== 'y') return;
    event.preventDefault();
    const timelineControl = target instanceof HTMLInputElement && control('timeline').contains(target) ? target.id : '';
    restore(key === 'y' || event.shiftKey ? 'redo' : 'undo');
    if (timelineControl) {
      (document.getElementById(timelineControl) ?? select('timeline-scale')).focus({ preventScroll: true });
    }
  });
  control('import').onclick = () => fileInput.click();
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    fileInput.value = '';
    const request = ++importRequest;
    pendingImport = request;
    control('play').disabled = control('play-wave').disabled = true;
    showFileStatus(`Opening ${file.name}…`);
    try {
      const source = await file.text();
      if (request !== pendingImport) return;
      const imported = decodeLevelFile(source);
      initializeDraftIDs(imported);
      change(() => {
        draft = imported;
        stageIndex = waveIndex = 0;
        selectLayout(true);
      });
      showFileStatus(`Opened ${file.name}.`);
    } catch (error) {
      if (request === pendingImport) showFileStatus(error instanceof Error ? error.message : 'Could not open this level file.');
    } finally {
      if (request === pendingImport) {
        pendingImport = undefined;
        render();
      }
    }
  });
  const exportButton = control('export');
  exportButton.onclick = async () => {
    const json = encodeLevelFile(draft);
    if (Capacitor.getPlatform() === 'android') {
      exportButton.disabled = true;
      try {
        const { saved } = await levelExport.save({ name: LEVEL_FILENAME, json });
        showFileStatus(saved ? 'Level file saved.' : 'Level export canceled.');
      } catch {
        showFileStatus('Could not save the level file. Use Copy level JSON to keep a copy.');
      } finally {
        exportButton.disabled = false;
      }
      return;
    }
    const link = document.createElement('a');
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    link.href = url;
    link.download = LEVEL_FILENAME;
    dialog.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  control('copy-levels').onclick = async () => {
    showFileStatus('');
    const revision = fileStatusRevision;
    const json = encodeLevelFile(draft);
    let copied = false;
    try {
      await navigator.clipboard.writeText(json);
      copied = true;
    } catch { /* The selected text provides a fallback when clipboard access fails. */ }
    if (revision !== fileStatusRevision || !dialog.open) return;
    if (copied) {
      showFileStatus('Level JSON copied. Paste it into a .json file to share.', true);
      return;
    }
    showFileStatus('Copy the selected text and save it in a .json file.', true);
    const text = control<HTMLTextAreaElement>('export-text');
    text.hidden = false;
    text.value = json;
    text.focus();
    text.select();
  };
  control('close').onclick = () => { arena.cancel(); dialog.close(); };
  function runPlaytest(scope: PlaytestRun['scope']): void {
    if (!dialog.open || !ready || pendingImport !== undefined) return;
    const active = setup();
    const start = active?.start ?? FRESH_START;
    const input: Campaign = scope === 'campaign' ? draft.campaign : [{ ...stage(), waves: [wave()] }];
    const { campaign, issue } = compileCampaign(input, draft, start.level);
    if (issue) { showFileStatus(issue); return; }
    const started = playtest(structuredClone({ campaign, scope, setupName: active?.name ?? FRESH_SETUP_NAME, start }), () => {
      arena.cancel();
      showFileStatus('');
      dialog.close();
    });
    if (!started) showFileStatus('Could not start the playtest. Return to this tab and try again.');
  }
  control('play').onclick = () => runPlaytest('campaign');
  control('play-wave').onclick = () => runPlaytest('wave');
  return {
    get open() { return dialog.open; },
    show(fromPlaytest = false) {
      dialog.showModal();
      if (!fromPlaytest) arena.fit();
      render();
      renderPlaytestLog();
    },
    enablePlaytest() { ready = true; render(); },
    setPlaytestLog(summary: PlaytestSummary) {
      playtestLog = summary;
      control<HTMLDetailsElement>('playtest-log').open = false;
    },
  };
}
