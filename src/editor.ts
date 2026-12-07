import { CUSTOM_WIDTH, newStage, newWave, POWER_COLORS, POWER_NAMES, validateCampaign, WALL_SIZE,
  type Campaign, type MiniTask, type PowerKind, type Spawn, type TaskGoal, type TrainDirection, type Wave } from './game/campaign.ts';
import { FIELD_HEIGHT, PADDING, type Point } from './game/round.ts';
import { eventName, renderTimeline } from './editor-timeline.ts';
import './editor.css';

const STORAGE_KEY = 'pantry-panic.campaign.v1';
const tools = {
  start: 'Player start', wall: 'Wall', bao: 'Bao', berry: 'Berry', citrus: 'Citrus',
  shield: 'Shield', rotten: 'Rotten fruit', deadly: 'Deadly fruit', train: 'Train', powerup: 'Power-up', target: 'Boss switch', beacon: 'Task beacon',
} as const;
type Tool = keyof typeof tools;
type EditorTool = Tool | 'select' | 'move';
type MapObject = { id: string; kind: Tool; point: Point; spawn?: Spawn; task?: MiniTask };
const symbols: Record<Tool, string> = {
  start: 'P', wall: '×', bao: 'B', berry: 'Y', citrus: 'C',
  shield: '+', rotten: 'R', deadly: '!', train: '→', powerup: '✦', target: '◎', beacon: '◇',
};
const arrows: Record<TrainDirection, string> = { right: '→', left: '←', down: '↓', up: '↑' };
const bounds = { x: (PADDING.x + WALL_SIZE / 2) / CUSTOM_WIDTH, y: (PADDING.y + WALL_SIZE / 2) / FIELD_HEIGHT };
const control = <T extends HTMLElement = HTMLButtonElement>(id: string) => document.getElementById(`editor-${id}`) as T;
const select = (id: string) => control<HTMLSelectElement>(id);
const input = (id: string) => control<HTMLInputElement>(id);
const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));

function options(selectBox: HTMLSelectElement, entries: [string, string][], value: string): void {
  selectBox.replaceChildren(...entries.map(([key, label]) => new Option(label, key)));
  selectBox.value = value;
}

function readDraft(): Campaign {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Campaign | null;
    if (Array.isArray(saved) && saved.length && saved.every((stage) => stage.start && Array.isArray(stage.walls)
      && Array.isArray(stage.waves) && stage.waves.length && stage.waves.every((wave) => Array.isArray(wave.spawns)))) return saved;
  } catch { /* Use a fresh draft if storage is unavailable or unreadable. */ }
  return [newStage(1)];
}

export function mountEditor(playtest: (campaign: Campaign, scope: 'campaign' | 'wave') => void) {
  const dialog = document.getElementById('level-editor') as HTMLDialogElement;
  const map = control('map');
  const markers = control('markers');
  const palette = dialog.querySelector('.editor-palette')!;
  const campaign = readDraft();
  let ready = false;
  let stageIndex = 0;
  let waveIndex = 0;
  let taskIndex = 0;
  let tool: EditorTool = 'select';
  let selected = 'start';
  let cursor = { x: 0.5, y: 0.5 };
  let saveFailed = false;
  const stage = () => campaign[stageIndex];
  const wave = () => stage().waves[waveIndex];
  const tasks = () => wave().tasks ?? [];
  const task = () => tasks()[taskIndex];

  function objects(): MapObject[] {
    const active = wave();
    return [
      { id: 'start', kind: 'start', point: stage().start },
      ...stage().walls.map((point, i) => ({ id: `wall-${i}`, kind: 'wall' as const, point })),
      ...(active.goal === 'boss' && active.target ? [{ id: 'target', kind: 'target' as const, point: active.target }] : []),
      ...tasks().flatMap((entry) => entry.kind === 'reach' && entry.point
        ? [{ id: `task-${entry.id}`, kind: 'beacon' as const, point: entry.point, task: entry }] : []),
      ...active.spawns.map((spawn, i) => ({ id: `spawn-${i}`, kind: spawn.kind, point: spawn.point, spawn })),
    ];
  }

  function change(action: () => void): void {
    action();
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(campaign)); } catch { saveFailed = true; }
    render();
  }

  function screenPoint(point: Point): Point {
    return { x: bounds.x + point.x * (1 - 2 * bounds.x), y: bounds.y + point.y * (1 - 2 * bounds.y) };
  }

  function drawMap(items: MapObject[]): void {
    const features = items.map((item) => {
      const marker = document.createElement('button');
      const point = screenPoint(item.point);
      marker.type = 'button';
      marker.className = 'editor-marker';
      marker.dataset.kind = item.kind;
      marker.dataset.id = item.id;
      marker.setAttribute('aria-label', item.task?.name ?? (item.spawn ? eventName(item.spawn) : tools[item.kind]));
      marker.setAttribute('aria-pressed', String(item.id === selected));
      marker.style.left = `${point.x * 100}%`;
      marker.style.top = `${point.y * 100}%`;
      if (item.spawn?.kind === 'powerup') {
        marker.style.setProperty('--marker-color', item.spawn.power.color ?? POWER_COLORS[item.spawn.power.effect]);
      }
      marker.textContent = item.spawn?.kind === 'train' ? arrows[item.spawn.direction] : symbols[item.kind];
      marker.title = item.task?.name ?? (item.spawn ? `${eventName(item.spawn)} at ${item.spawn.at}s` : tools[item.kind]);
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
    options(select('stage'), campaign.map((entry, i) => [String(i), `${i + 1}. ${entry.name}`]), String(stageIndex));
    options(select('wave'), stage().waves.map((entry, i) => [String(i), `${i + 1}. ${entry.name}`]), String(waveIndex));
    options(select('object'), items.map((entry) => [entry.id, entry.spawn ? `${eventName(entry.spawn)} · ${entry.spawn.at}s`
      : entry.task?.name ?? tools[entry.kind]]), selected);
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
    renderSpawn(item.spawn);
    renderTimeline(control('timeline'), active, selected, select('timeline-scale').value, (index) => {
      selected = `spawn-${index}`;
      render();
      select('object').focus({ preventScroll: true });
    }, (index, at) => {
      change(() => { active.spawns[index].at = at; selected = `spawn-${index}`; });
      document.getElementById(`timeline-event-${index}`)?.focus({ preventScroll: true });
    });

    control('stage-up').disabled = stageIndex === 0;
    control('stage-down').disabled = stageIndex === campaign.length - 1;
    control('wave-up').disabled = waveIndex === 0;
    control('wave-down').disabled = waveIndex === stage().waves.length - 1;
    control('remove-stage').disabled = campaign.length <= 1;
    control('remove-wave').disabled = stage().waves.length <= 1;
    control('remove-object').disabled = selected === 'start';
    control('duplicate-event').disabled = !item.spawn;
    for (const button of palette.querySelectorAll('button')) {
      button.hidden = (button.dataset.tool === 'target' && active.goal !== 'boss')
        || (button.dataset.tool === 'beacon' && task()?.kind !== 'reach');
      button.setAttribute('aria-pressed', String(button.dataset.tool === tool));
    }
    drawMap(items);
    const issue = validateCampaign(campaign);
    control('play').disabled = !ready || Boolean(issue);
    control('play-wave').disabled = !ready || Boolean(validateCampaign([{ ...stage(), waves: [active] }]));
    control('status').textContent = issue || (saveFailed ? 'Browser storage is unavailable. This draft lasts until you leave the page.' : 'Changes save automatically in this browser');
  }

  function renderTasks(): void {
    const current = task();
    control('task-settings').hidden = !current;
    if (!current) return;
    options(select('task'), tasks().map((entry, i) => [String(i), `${i + 1}. ${entry.name}`]), String(taskIndex));
    input('task-name').value = current.name;
    select('task-goal').value = current.kind;
    control('task-amount-field').hidden = current.kind === 'reach';
    control('task-amount-label').textContent = { reach: 'Target', collect: 'Snacks to collect', survive: 'Seconds to survive', dodge: 'Trains to dodge' }[current.kind];
    input('task-amount').value = String(current.amount);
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
    const triggers: [string, string][] = [['', 'Wave start'], ...tasks().map(({ id, name }): [string, string] => [id, `After ${name}`])];
    if (spawn.afterTask && !triggers.some(([id]) => id === spawn.afterTask)) triggers.push([spawn.afterTask, 'Missing task']);
    options(select('trigger'), triggers, spawn.afterTask ?? '');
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
    cursor = point;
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
    taskIndex = 0;
    tool = 'select';
    cursor = { ...stage().start };
    render();
  }

  select('stage').addEventListener('change', () => { stageIndex = Number(select('stage').value); waveIndex = 0; selectLayout(); });
  select('wave').addEventListener('change', () => { waveIndex = Number(select('wave').value); selectLayout(); });
  select('object').addEventListener('change', () => {
    selected = select('object').value;
    if (selected.startsWith('task-')) taskIndex = tasks().findIndex(({ id }) => `task-${id}` === selected);
    render();
  });
  select('timeline-scale').addEventListener('change', render);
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
    if (activeTask.kind !== 'reach' && tool === 'beacon') tool = 'select';
  }));

  function numberField(id: string, apply: (value: number) => void): void {
    const field = input(id);
    field.addEventListener('change', () => {
      if (!Number.isFinite(field.valueAsNumber)) { render(); return; }
      const step = Number(field.step);
      change(() => apply(clamp(Math.round(field.valueAsNumber / step) * step, Number(field.min), Number(field.max))));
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
    if (spawn) spawn.afterTask = select('trigger').value || undefined;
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
    else if (selected.startsWith('task-')) {
      const entry = tasks().find(({ id }) => `task-${id}` === selected);
      if (entry) entry.point = null;
    }
    else if (selected.startsWith('wall-')) stage().walls.splice(Number(selected.slice(5)), 1);
    else if (selected.startsWith('spawn-')) wave().spawns.splice(Number(selected.slice(6)), 1);
    selected = 'start';
  });
  control('duplicate-event').onclick = () => change(() => {
    const spawn = selectedSpawn();
    if (spawn) selected = `spawn-${wave().spawns.push(structuredClone(spawn)) - 1}`;
  });
  control('close').onclick = () => dialog.close();
  control('play').onclick = () => {
    dialog.close();
    playtest(structuredClone(campaign), 'campaign');
  };
  control('play-wave').onclick = () => {
    dialog.close();
    playtest(structuredClone([{ ...stage(), waves: [wave()] }]), 'wave');
  };
  return {
    get open() { return dialog.open; },
    show() { render(); dialog.showModal(); },
    enablePlaytest() { ready = true; render(); },
  };
}
