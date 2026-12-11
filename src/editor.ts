import { CUSTOM_WIDTH, MAX_ZONE_RADIUS, MIN_ZONE_RADIUS, newStage, newWave, POWER_COLORS, POWER_NAMES, TASK_NAMES, validateCampaign,
  type Campaign, type EncounterZone, type MiniTask, type PowerKind, type Spawn, type TaskGoal, type TrainDirection, type Wave } from './game/campaign.ts';
import { FIELD_HEIGHT, projectArenaPoint } from './game/arena-geometry.ts';
import type { PlaytestEntry, Point } from './game/round.ts';
import { decodeLevelFile, encodeLevelFile, newLevelFile, type LevelFile } from './game/level-file.ts';
import { capturePattern, instantiatePattern, shiftedDelays } from './game/encounter-pattern.ts';
import { FRUIT_PER_LEVEL, FRUIT_POINT_SCALE, FRESH_START, MAX_PICKUP_SPEED_PENALTY, MAX_PLAYTEST_LEVEL, MAX_PLAYTEST_SCORE, SCORE_POINT_SCALE,
  type PlaytestRun } from './game/playtest.ts';
import { DraftHistory } from './editor-history.ts';
import { eventName, renderTimeline } from './editor-timeline.ts';
import './editor.css';

const STORAGE_KEY = 'pantry-panic.level-file.v1';
const LEGACY_STORAGE_KEY = 'pantry-panic.campaign.v1';
const FRESH_SETUP_NAME = 'Fresh start';
const PLAYTEST_LOG_LIMIT = 500;
const tools = {
  start: 'Player start', wall: 'Wall', bao: 'Bao', berry: 'Berry', citrus: 'Citrus',
  shield: 'Shield', rotten: 'Rotten fruit', deadly: 'Deadly fruit', train: 'Train', powerup: 'Power-up', target: 'Boss switch',
  beacon: 'Task beacon', zone: 'Zone',
} as const;
type Tool = keyof typeof tools;
type EditorTool = Tool | 'select' | 'move';
type MapObject = { id: string; kind: Tool; point: Point; spawn?: Spawn; task?: MiniTask; zone?: EncounterZone };
const symbols: Record<Tool, string> = {
  start: 'P', wall: '×', bao: 'B', berry: 'Y', citrus: 'C',
  shield: '+', rotten: 'R', deadly: '!', train: '→', powerup: '✦', target: '◎', beacon: '◇', zone: '○',
};
const arrows: Record<TrainDirection, string> = { right: '→', left: '←', down: '↓', up: '↑' };
const inset = projectArenaPoint({ x: 0, y: 0 });
const bounds = { x: inset.x / CUSTOM_WIDTH, y: inset.y / FIELD_HEIGHT };
const control = <T extends HTMLElement = HTMLButtonElement>(id: string) => document.getElementById(`editor-${id}`) as T;
const select = (id: string) => control<HTMLSelectElement>(id);
const input = (id: string) => control<HTMLInputElement>(id);
const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));

function options(selectBox: HTMLSelectElement, entries: [string, string][], value: string): void {
  selectBox.replaceChildren(...entries.map(([key, label]) => new Option(label, key)));
  selectBox.value = value;
}

function readDraft(): LevelFile {
  try {
    const saved = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_STORAGE_KEY);
    if (saved !== null) return decodeLevelFile(saved);
  } catch { /* Use a fresh draft if storage is unavailable or unreadable. */ }
  return newLevelFile();
}

export function mountEditor(playtest: (run: PlaytestRun) => void) {
  const dialog = document.getElementById('level-editor') as HTMLDialogElement;
  const map = control('map');
  const markers = control('markers');
  const palette = dialog.querySelector('.editor-palette')!;
  let draft = readDraft();
  const history = new DraftHistory<{
    stageIndex: number; waveIndex: number; taskIndex: number; selected: string; group: number[]; patternId: string;
  }>();
  const fileInput = input('level-file');
  let importRequest = 0;
  let ready = false;
  let stageIndex = 0;
  let waveIndex = 0;
  let taskIndex = 0;
  let tool: EditorTool = 'select';
  let selected = 'start';
  let checkedEvents = new Set<number>();
  let patternId = '';
  const patternMapping = new Map<string, string>();
  const patternZoneMapping = new Map<string, string>();
  const clearPatternMappings = () => { patternMapping.clear(); patternZoneMapping.clear(); };
  let cursor = { ...draft.campaign[0].start };
  let saveFailed = false;
  let playtestLog: { scope: PlaytestRun['scope']; setupName: string; entries: PlaytestEntry[]; total: number } | undefined;
  const stage = () => draft.campaign[stageIndex];
  const wave = () => stage().waves[waveIndex];
  const zones = () => wave().zones ?? [];
  const selectedZone = () => zones().find(({ id }) => selected === `zone-${id}`);
  const tasks = () => wave().tasks ?? [];
  const task = () => tasks()[taskIndex];
  const setup = () => draft.setups.find(({ id }) => id === draft.selectedSetup);
  const currentPattern = () => draft.patterns.find(({ id }) => id === patternId);

  input('setup-level').max = String(MAX_PLAYTEST_LEVEL);
  input('setup-progress').max = String(FRUIT_PER_LEVEL - 1 / FRUIT_POINT_SCALE);
  input('setup-score').max = String(MAX_PLAYTEST_SCORE / SCORE_POINT_SCALE);
  input('setup-slowdown').max = String(MAX_PICKUP_SPEED_PENALTY);
  input('zone-radius').min = String(MIN_ZONE_RADIUS);
  input('zone-radius').max = String(MAX_ZONE_RADIUS);

  function objects(): MapObject[] {
    const active = wave();
    return [
      { id: 'start', kind: 'start', point: stage().start },
      ...stage().walls.map((point, i) => ({ id: `wall-${i}`, kind: 'wall' as const, point })),
      ...(active.goal === 'boss' && active.target ? [{ id: 'target', kind: 'target' as const, point: active.target }] : []),
      ...tasks().flatMap((entry) => entry.kind === 'reach' && entry.point
        ? [{ id: `task-${entry.id}`, kind: 'beacon' as const, point: entry.point, task: entry }] : []),
      ...zones().map((zone) => ({ id: `zone-${zone.id}`, kind: 'zone' as const, point: zone.point, zone })),
      ...active.spawns.map((spawn, i) => ({ id: `spawn-${i}`, kind: spawn.kind, point: spawn.point, spawn })),
    ];
  }

  const snapshot = () => ({
    value: JSON.stringify(draft),
    selection: { stageIndex, waveIndex, taskIndex, selected, group: [...checkedEvents], patternId },
  });

  function save(value: string): void {
    try {
      localStorage.setItem(STORAGE_KEY, value);
      saveFailed = false;
    } catch { saveFailed = true; }
  }

  function change(action: () => void): void {
    const before = snapshot();
    action();
    const value = JSON.stringify(draft);
    if (history.record(before, value)) save(value);
    render();
  }

  function restore(direction: 'undo' | 'redo'): void {
    const revision = history[direction](snapshot());
    if (!revision) return;
    draft = JSON.parse(revision.value) as LevelFile;
    ({ stageIndex, waveIndex, taskIndex, selected, patternId } = revision.selection);
    checkedEvents = new Set(revision.selection.group);
    clearPatternMappings();
    showPatternStatus('');
    tool = 'select';
    cursor = { ...stage().start };
    save(revision.value);
    showFileStatus('');
    render();
  }

  function showFileStatus(message: string): void {
    const status = control('file-status');
    status.textContent = message;
    status.hidden = !message;
    control('export-text').hidden = true;
  }

  function screenPoint(point: Point): Point {
    const center = projectArenaPoint(point);
    return { x: center.x / CUSTOM_WIDTH, y: center.y / FIELD_HEIGHT };
  }

  function drawMap(items: MapObject[]): void {
    const features = items.map((item) => {
      const marker = document.createElement('button');
      const point = screenPoint(item.point);
      marker.type = 'button';
      marker.className = 'editor-marker';
      marker.dataset.kind = item.kind;
      marker.dataset.id = item.id;
      marker.setAttribute('aria-label', item.zone?.name ?? item.task?.name ?? (item.spawn ? eventName(item.spawn) : tools[item.kind]));
      marker.setAttribute('aria-pressed', String(item.id === selected));
      marker.style.left = `${point.x * 100}%`;
      marker.style.top = `${point.y * 100}%`;
      if (item.spawn?.kind === 'powerup') {
        marker.style.setProperty('--marker-color', item.spawn.power.color ?? POWER_COLORS[item.spawn.power.effect]);
      }
      marker.textContent = item.spawn?.kind === 'train' ? arrows[item.spawn.direction] : symbols[item.kind];
      marker.title = item.zone?.name ?? item.task?.name ?? (item.spawn ? `${eventName(item.spawn)} at ${item.spawn.at}s` : tools[item.kind]);
      if (item.zone) {
        const ring = document.createElement('span');
        ring.className = 'editor-zone-ring';
        ring.classList.toggle('selected-zone', item.id === selected);
        ring.style.left = marker.style.left;
        ring.style.top = marker.style.top;
        ring.style.width = `${item.zone.radius * 200 / CUSTOM_WIDTH}%`;
        ring.style.height = `${item.zone.radius * 200 / FIELD_HEIGHT}%`;
        return [ring, marker];
      }
      if (item.spawn?.kind !== 'train') return marker;
      const lane = document.createElement('span');
      const horizontal = item.spawn.direction === 'right' || item.spawn.direction === 'left';
      lane.className = `editor-lane ${horizontal ? 'editor-lane-row' : 'editor-lane-column'}`;
      lane.style[horizontal ? 'top' : 'left'] = `${(horizontal ? point.y : point.x) * 100}%`;
      lane.classList.toggle('selected-lane', item.id === selected);
      return [lane, marker];
    });
    markers.replaceChildren(...features.flat());
    const point = screenPoint(cursor);
    map.style.setProperty('--cursor-x', `${point.x * 100}%`);
    map.style.setProperty('--cursor-y', `${point.y * 100}%`);
    map.dataset.tool = tool;
  }

  function render(): void {
    const active = wave();
    const items = objects();
    const item = items.find(({ id }) => id === selected) ?? items[0];
    selected = item.id;
    input('position-x').value = String(Number((item.point.x * 100).toFixed(1)));
    input('position-y').value = String(Number((item.point.y * 100).toFixed(1)));
    options(select('stage'), draft.campaign.map((entry, i) => [String(i), `${i + 1}. ${entry.name}`]), String(stageIndex));
    options(select('wave'), stage().waves.map((entry, i) => [String(i), `${i + 1}. ${entry.name}`]), String(waveIndex));
    options(select('object'), items.map((entry) => [entry.id, entry.spawn ? `${eventName(entry.spawn)} · ${entry.spawn.at}s`
      : entry.zone?.name ?? entry.task?.name ?? tools[entry.kind]]), selected);
    input('stage-name').value = stage().name;
    input('wave-name').value = active.name;
    select('goal').value = active.goal;
    control('amount-label').textContent = { survive: 'Seconds to survive', collect: 'Snacks needed', boss: 'Switch hits needed' }[active.goal];
    input('amount').value = String(active.amount);
    control('window-label').hidden = active.goal !== 'boss';
    input('window').value = String(active.window);
    control('boss-fields').hidden = active.goal !== 'boss';
    input('boss-delay').value = String(active.bossDelay ?? 0);
    input('boss-rest').value = String(active.bossRest ?? 0);
    select('tasks-once').value = active.tasksOnce ? 'once' : 'repeat';
    renderTasks();
    control('zone-fields').hidden = !item.zone;
    if (item.zone) {
      input('zone-name').value = item.zone.name;
      input('zone-radius').value = String(item.zone.radius);
    }
    renderSpawn(item.spawn);
    renderSetup();
    renderTimeline(control('timeline'), active, selected, select('timeline-scale').value, checkedEvents, (index, included) => {
      if (included) checkedEvents.add(index);
      else checkedEvents.delete(index);
      showPatternStatus('');
      renderPatternSelection();
    }, (index) => {
      selected = `spawn-${index}`;
      render();
      select('object').focus({ preventScroll: true });
    }, (index, at) => {
      change(() => { active.spawns[index].at = at; selected = `spawn-${index}`; });
      document.getElementById(`timeline-event-${index}`)?.focus({ preventScroll: true });
    });
    renderPatternTools();

    control('stage-up').disabled = stageIndex === 0;
    control('stage-down').disabled = stageIndex === draft.campaign.length - 1;
    control('wave-up').disabled = waveIndex === 0;
    control('wave-down').disabled = waveIndex === stage().waves.length - 1;
    control('remove-stage').disabled = draft.campaign.length <= 1;
    control('remove-wave').disabled = stage().waves.length <= 1;
    control('remove-object').disabled = selected === 'start';
    control('duplicate-event').disabled = !item.spawn;
    for (const button of palette.querySelectorAll('button')) {
      button.hidden = (button.dataset.tool === 'target' && active.goal !== 'boss')
        || (button.dataset.tool === 'beacon' && task()?.kind !== 'reach');
      button.setAttribute('aria-pressed', String(button.dataset.tool === tool));
    }
    drawMap(items);
    const startLevel = setup()?.start.level ?? FRESH_START.level;
    const waveIssue = validateCampaign([{ ...stage(), waves: [active] }], startLevel);
    const issue = draft.campaign.length === 1 && stage().waves.length === 1 ? waveIssue : validateCampaign(draft.campaign, startLevel);
    control('play').disabled = !ready || Boolean(issue);
    control('play-wave').disabled = !ready || Boolean(waveIssue);
    control('undo').disabled = !history.canUndo;
    control('redo').disabled = !history.canRedo;
    control('status').textContent = waveIssue || issue || (saveFailed ? 'Browser storage is unavailable. This draft lasts until you leave the page.' : 'Changes save automatically in this browser');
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
    const zoneChoices: [string, string][] = [['', 'Choose a destination zone'], ...zones().map(({ id, name }, index): [string, string] =>
      [id, `${index + 1}. ${name}`])];
    const missingTasks = pattern.triggers.length > 0 && tasks().length === 0;
    const missingZones = Boolean(pattern.zoneTriggers?.length) && zones().length === 0;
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
      const choices: [string, string][] = [['', 'Choose a zone'], ...zones().map(({ id, name }, index): [string, string] =>
        [id, `${index + 1}. ${name}`])];
      if (current.zoneId && !zones().some(({ id }) => id === current.zoneId)) choices.push([current.zoneId, 'Missing zone']);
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
      ...zones().map(({ id, name }, index): [string, string] => [`zone:${id}`, `Enter zone ${index + 1}: ${name}`])];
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

  function place(point: Point): void {
    cursor = { ...point };
    const activeTool = tool;
    if (activeTool === 'select') return;
    change(() => {
      if (activeTool === 'move') {
        Object.assign(objects().find(({ id }) => id === selected)!.point, point);
      } else if (activeTool === 'start') {
        stage().start = point;
        selected = 'start';
      } else if (activeTool === 'wall') {
        selected = `wall-${stage().walls.push(point) - 1}`;
      } else if (activeTool === 'target') {
        wave().target = point;
        selected = 'target';
      } else if (activeTool === 'beacon') {
        const current = task();
        if (current?.kind === 'reach') {
          current.point = point;
          selected = `task-${current.id}`;
        }
      } else if (activeTool === 'zone') {
        const list = wave().zones ??= [];
        const zone = { id: crypto.randomUUID(), name: `Zone ${list.length + 1}`, point, radius: 60 };
        list.push(zone);
        selected = `zone-${zone.id}`;
      } else {
        const spawn: Spawn = activeTool === 'train'
          ? { at: 0, kind: 'train', point, direction: 'right', warning: 0.9 }
          : activeTool === 'powerup'
            ? { at: 0, kind: 'powerup', point, power: { label: POWER_NAMES.haste, effect: 'haste', duration: 5, strength: 50 } }
            : { at: 0, kind: activeTool, point };
        selected = `spawn-${wave().spawns.push(spawn) - 1}`;
      }
    });
  }

  for (const [key, text] of Object.entries({ select: 'Select', ...tools })) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = text;
    button.dataset.tool = key;
    button.addEventListener('click', () => { tool = key as EditorTool; render(); });
    palette.append(button);
  }

  map.addEventListener('click', (event) => {
    const marker = (event.target as HTMLElement).closest<HTMLElement>('[data-id]');
    if (marker && (tool === 'select' || event.detail === 0)) {
      selected = marker.dataset.id!;
      if (selected.startsWith('task-')) taskIndex = tasks().findIndex(({ id }) => `task-${id}` === selected);
      render();
      map.focus({ preventScroll: true });
      return;
    }
    if (tool === 'select') return;
    const rect = map.getBoundingClientRect();
    place({
      x: clamp(((event.clientX - rect.left) / rect.width - bounds.x) / (1 - 2 * bounds.x)),
      y: clamp(((event.clientY - rect.top) / rect.height - bounds.y) / (1 - 2 * bounds.y)),
    });
  });

  map.addEventListener('keydown', (event) => {
    if (event.target !== map) return;
    const { key } = event;
    if (key === 'Enter' || key === ' ') place(cursor);
    else if (key === 'ArrowLeft' || key === 'ArrowRight') cursor = { ...cursor, x: clamp(cursor.x + (key === 'ArrowLeft' ? -0.05 : 0.05)) };
    else if (key === 'ArrowUp' || key === 'ArrowDown') cursor = { ...cursor, y: clamp(cursor.y + (key === 'ArrowUp' ? -0.05 : 0.05)) };
    else return;
    event.preventDefault();
    drawMap(objects());
  });

  function selectLayout(): void {
    selected = 'start';
    checkedEvents.clear();
    clearPatternMappings();
    showPatternStatus('');
    taskIndex = 0;
    tool = 'select';
    cursor = { ...stage().start };
  }

  select('stage').addEventListener('change', () => { stageIndex = Number(select('stage').value); waveIndex = 0; selectLayout(); render(); });
  select('wave').addEventListener('change', () => { waveIndex = Number(select('wave').value); selectLayout(); render(); });
  select('object').addEventListener('change', () => {
    selected = select('object').value;
    if (selected.startsWith('task-')) taskIndex = tasks().findIndex(({ id }) => `task-${id}` === selected);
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
  const checkedSpawns = () => wave().spawns.filter((_event, index) => checkedEvents.has(index));
  control('save-pattern').onclick = () => {
    const name = input('pattern-name').value.trim();
    if (!name) {
      showPatternStatus('Enter a name for this pattern.');
      input('pattern-name').focus();
      return;
    }
    try {
      const pattern = capturePattern(crypto.randomUUID(), name, checkedSpawns(), tasks(), zones());
      change(() => {
        draft.patterns.push(pattern);
        patternId = pattern.id;
        clearPatternMappings();
      });
      input('pattern-name').value = '';
      showPatternStatus(`Saved ${pattern.name}.`);
    } catch (error) {
      showPatternStatus((error as Error).message);
    }
  };
  control('shift-events').onclick = () => {
    try {
      const events = checkedSpawns();
      const offset = input('shift-offset').valueAsNumber;
      const delays = shiftedDelays(events, offset);
      if (!offset) {
        showPatternStatus('Enter a nonzero offset to shift the checked events.');
        return;
      }
      change(() => events.forEach((event, index) => { event.at = delays[index]; }));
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
      const events = instantiatePattern(pattern, active, patternMapping, input('pattern-offset').valueAsNumber, patternZoneMapping);
      change(() => {
        const first = active.spawns.length;
        for (const event of events) active.spawns.push(event);
        checkedEvents = new Set(events.map((_event, index) => first + index));
        selected = `spawn-${first}`;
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
    if (activeTask.kind === 'hold' && zones().length === 1) activeTask.zoneId = zones()[0].id;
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
    draft.selectedSetup = id;
    save(JSON.stringify(draft));
    render();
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
      const item = objects().find(({ id }) => id === selected);
      if (item) item.point[axis] = value / 100;
    });
  }
  numberField('window', (value) => { wave().window = value; });
  numberField('boss-delay', (value) => { wave().bossDelay = Number(value.toFixed(1)); });
  numberField('boss-rest', (value) => { wave().bossRest = Number(value.toFixed(1)); });
  numberField('task-amount', (value) => { task().amount = value; });
  numberField('task-deadline', (value) => { task().deadline = Number(value.toFixed(1)); });
  numberField('zone-radius', (value) => {
    const zone = selectedZone();
    if (zone) zone.radius = value;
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
    if (power.label === POWER_NAMES[power.effect]) power.label = POWER_NAMES[effect];
    power.effect = effect;
  }));
  select('direction').addEventListener('change', () => change(() => {
    const spawn = selectedSpawn();
    if (spawn?.kind === 'train') spawn.direction = select('direction').value as TrainDirection;
  }));
  control('add-stage').onclick = () => change(() => {
    const campaign = draft.campaign;
    stageIndex = campaign.push(newStage(campaign.length + 1)) - 1;
    waveIndex = 0;
    selectLayout();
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
    if (selected === `task-${removed.id}`) selected = 'start';
    taskIndex = Math.max(0, Math.min(taskIndex, list.length - 1));
    if (task()?.kind !== 'reach' && tool === 'beacon') tool = 'select';
  });
  control('remove-stage').onclick = () => change(() => {
    const campaign = draft.campaign;
    campaign.splice(stageIndex, 1);
    stageIndex = Math.min(stageIndex, campaign.length - 1);
    waveIndex = 0;
    selectLayout();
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
    tool = 'move';
    cursor = { ...objects().find(({ id }) => id === selected)!.point };
    render();
    map.focus({ preventScroll: true });
  };
  control('remove-object').onclick = () => change(() => {
    if (selected === 'target') wave().target = null;
    else if (selected.startsWith('zone-')) wave().zones = zones().filter(({ id }) => `zone-${id}` !== selected);
    else if (selected.startsWith('task-')) {
      const entry = tasks().find(({ id }) => `task-${id}` === selected);
      if (entry) entry.point = null;
    }
    else if (selected.startsWith('wall-')) stage().walls.splice(Number(selected.slice(5)), 1);
    else if (selected.startsWith('spawn-')) {
      const removed = Number(selected.slice(6));
      wave().spawns.splice(removed, 1);
      checkedEvents = new Set([...checkedEvents].filter((index) => index !== removed)
        .map((index) => index > removed ? index - 1 : index));
    }
    selected = 'start';
  });
  control('duplicate-event').onclick = () => change(() => {
    const spawn = selectedSpawn();
    if (spawn) selected = `spawn-${wave().spawns.push(structuredClone(spawn)) - 1}`;
  });
  control('undo').onclick = () => restore('undo');
  control('redo').onclick = () => restore('redo');
  dialog.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.isComposing || event.altKey || (!event.ctrlKey && !event.metaKey)) return;
    const target = event.target;
    if (target instanceof HTMLInputElement && target.type !== 'range' && target.type !== 'checkbox') return;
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
    showFileStatus(`Opening ${file.name}…`);
    try {
      const imported = decodeLevelFile(await file.text());
      if (request !== importRequest) return;
      change(() => {
        draft = imported;
        stageIndex = waveIndex = 0;
        selectLayout();
      });
      showFileStatus(`Opened ${file.name}.`);
    } catch (error) {
      if (request === importRequest) showFileStatus(error instanceof Error ? error.message : 'Could not open this level file.');
    }
  });
  control('export').onclick = () => {
    const link = document.createElement('a');
    const url = URL.createObjectURL(new Blob([encodeLevelFile(draft)], { type: 'application/json' }));
    link.href = url;
    link.download = 'pantry-panic-levels.json';
    dialog.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  control('copy-levels').onclick = async () => {
    const json = encodeLevelFile(draft);
    try {
      await navigator.clipboard.writeText(json);
      showFileStatus('Level JSON copied. Paste it into a .json file to share.');
    } catch {
      showFileStatus('Copy the selected text and save it in a .json file.');
      const text = control<HTMLTextAreaElement>('export-text');
      text.hidden = false;
      text.value = json;
      text.focus();
      text.select();
    }
  };
  control('close').onclick = () => dialog.close();
  function runPlaytest(scope: PlaytestRun['scope']): void {
    const active = setup();
    const campaign: Campaign = scope === 'campaign' ? draft.campaign : [{ ...stage(), waves: [wave()] }];
    dialog.close();
    playtest(structuredClone({ campaign, scope, setupName: active?.name ?? FRESH_SETUP_NAME, start: active?.start ?? FRESH_START }));
  }
  control('play').onclick = () => runPlaytest('campaign');
  control('play-wave').onclick = () => runPlaytest('wave');
  return {
    get open() { return dialog.open; },
    show() { render(); renderPlaytestLog(); dialog.showModal(); },
    enablePlaytest() { ready = true; render(); },
    startPlaytestLog(scope: PlaytestRun['scope'], setupName: string) {
      playtestLog = { scope, setupName, entries: [], total: 0 };
      control<HTMLDetailsElement>('playtest-log').open = false;
    },
    recordPlaytestEntry(entry: PlaytestEntry) {
      if (!playtestLog) return;
      if (playtestLog.entries.length === PLAYTEST_LOG_LIMIT) playtestLog.entries.shift();
      playtestLog.entries.push(entry);
      playtestLog.total++;
    },
  };
}
