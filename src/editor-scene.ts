import { expandScene, captureTemplate, descendants, duplicateLinkedInstance, effectiveOverride, fitInstance, sceneKey, sceneRows, setParents, type SceneDocument,
  type SceneInstance, type SceneNode, type Template } from './game/scene-document.ts';
import { key, record, ruleCost, scriptCost, type Binding, type LogicRule, type ObjectKind, type ScriptAsset } from './game/gameplay-program.ts';
import type { LevelFile } from './game/level-file.ts';
import type { Stage, Wave } from './game/campaign.ts';
import { DEFAULT_DOOR_SIZE, type Point } from './game/arena-geometry.ts';

export type Scope = 'stage' | 'wave';
export interface SceneSelection { scope: Scope; focused: string; instance: string }
export const freshID = () => crypto.randomUUID();
export const makeDocument = (): SceneDocument => ({ nodes: [] });
const get = <T extends HTMLElement = HTMLButtonElement>(id: string) => document.querySelector<T>(`#editor-${id}`)!;
const input = (id: string) => get<HTMLInputElement>(id);
const select = (id: string) => get<HTMLSelectElement>(id);
const area = (id: string) => get<HTMLTextAreaElement>(id);
const json = (value: unknown) => JSON.stringify(value, null, 2);
const read = (id: string): unknown => JSON.parse(area(id).value);
const sceneSources = ['scene-rule-source', 'scene-script-bindings', 'scene-instance-bindings', 'scene-overrides', 'scene-leaf-overrides'];
const librarySources = ['scene-template-source', 'scene-script-source'];

function choices(id: string, rows: [string, string][], selected: string): void {
  const control = select(id);
  control.replaceChildren(...rows.map(([value, label]) => new Option(label, value)));
  control.value = rows.some(([value]) => value === selected) ? selected : rows[0]?.[0] ?? '';
}

function referenceChoices(id: string, rows: [string, string][], selected: string, missing: string): void {
  if (selected && !rows.some(([value]) => value === selected)) rows.push([selected, `${missing} · ${selected}`]);
  choices(id, rows, selected);
}

function resetSources(ids: readonly string[]): void {
  for (const id of ids) delete area(id).dataset.version;
}

function sourceText(id: string, value: unknown, identity = ''): void {
  const control = area(id);
  const text = value === undefined ? '' : json(value);
  const version = JSON.stringify([identity, text]);
  if (control.dataset.version !== version) {
    control.dataset.version = version;
    control.value = text;
  }
}

export function makeObject(kind: ObjectKind, at?: Point): SceneNode & { kind: 'object' } {
  const id = freshID();
  const name = { plate: 'Pressure plate', door: 'Door', hazard: 'Hazard', actor: 'Actor', objective: 'Objective', controller: 'Controller', waypoint: 'Waypoint' }[kind];
  const size = kind === 'door' ? { ...DEFAULT_DOOR_SIZE } : kind === 'plate' ? { width: 36, height: 36 }
    : kind === 'hazard' ? { width: 64, height: 64 } : undefined;
  return { id, kind: 'object', name, object: { id, kind, name, point: at, size, speed: kind === 'actor' ? 95 : undefined } };
}

function patrol(): ScriptAsset {
  return { id: freshID(), name: 'Patrol and chase', version: 1, inputs: { first: 'waypoint', second: 'waypoint', alarm: 'plate' },
    state: { outbound: true }, timers: ['turn'], handlers: [
      { on: { event: 'start' }, actions: [{ do: 'timer', name: 'turn', seconds: 2 }] },
      { on: { event: 'timer', name: 'turn' }, actions: [{ do: 'set', name: 'outbound', value: { op: 'not', value: { op: 'state', name: 'outbound' } } },
        { do: 'timer', name: 'turn', seconds: 2 }] },
      { on: { event: 'tick' }, actions: [{ do: 'if', when: { op: 'pressed', target: { input: 'alarm' } },
        then: [{ do: 'move', target: 'player', speed: 90 }],
        else: [{ do: 'if', when: { op: 'state', name: 'outbound' }, then: [{ do: 'move', target: { input: 'first' }, speed: 65 }],
          else: [{ do: 'move', target: { input: 'second' }, speed: 65 }] }] }] },
      { on: { event: 'contact' }, actions: [{ do: 'damage' }] },
    ] };
}

function objectiveScript(): ScriptAsset {
  return { id: freshID(), name: 'Timed contact objective', version: 1, inputs: { guard: 'actor', duration: 'number', contacts: 'number' },
    state: { count: 0 }, timers: ['time'], handlers: [
      { on: { event: 'start' }, actions: [{ do: 'timer', name: 'time', seconds: { op: 'number', name: 'duration' } }] },
      { on: { event: 'contact', target: { input: 'guard' } }, actions: [{ do: 'add', name: 'count', value: 1 }] },
      { on: { event: 'tick' }, when: { op: 'and', args: [{ op: 'timer', name: 'time' },
        { op: 'gte', left: { op: 'state', name: 'count' }, right: { op: 'number', name: 'contacts' } }] },
        actions: [{ do: 'complete', target: '$self' }] },
    ] };
}

interface EditorSceneActions {
  stage: () => Stage;
  wave: () => Wave;
  file: () => LevelFile;
  edit: (action: () => void) => void;
  mapSelection: (scope: Scope) => string[];
  pick: (scope: Scope, ids: string[], linked: boolean) => void;
  remove: (scope: Scope, row: SceneNode) => void;
  validateDraft: (draft: LevelFile) => void;
}

export function mountSceneEditor(actions: EditorSceneActions) {
  let scope: Scope = 'wave';
  let focused = '';
  let pickedInstance = '';
  let templateID = '';
  let scriptID = '';
  let context: Stage | Wave | undefined;
  let libraryContext: LevelFile | undefined;
  const closed = new Set<string>();
  const owner = () => scope === 'stage' ? actions.stage() : actions.wave();
  const rows = () => sceneRows(actions.stage(), scope === 'wave' ? actions.wave() : undefined);
  const documentOf = () => owner().scene ??= makeDocument();
  const selectedTemplate = () => actions.file().templates?.find(({ id }) => id === templateID);
  const selectedScript = () => actions.file().scripts?.find(({ id }) => id === scriptID);
  function syncOwner(): void {
    const next = owner();
    if (context === next) return;
    context = next;
    focused = '';
    pickedInstance = '';
    closed.clear();
    resetSources(sceneSources);
  }
  function renderBindingHelp(): void {
    const id = select('scene-attachment').value;
    const script = actions.file().scripts?.find((asset) => asset.id === id);
    get('scene-binding-help').textContent = id && !script ? `Missing script “${id}”. Choose another script or None to detach it.`
      : Object.entries(script?.inputs ?? {}).map(([name, kind]) => `${name} (${kind})`).join(', ');
  }
  const message = (value: string) => { get('scene-message').textContent = value; };
  function attempt(action: () => void): void {
    try { message(''); action(); }
    catch (error) { message((error as Error).message); }
  }
  function mutate(action: () => void): void { attempt(() => actions.edit(action)); }

  function drawTree(list: HTMLElement, entries: SceneNode[]): void {
    const byParent = new Map<string, SceneNode[]>();
    for (const entry of entries) {
      const parent = entry.parent ?? '';
      const group = byParent.get(parent) ?? [];
      group.push(entry);
      byParent.set(parent, group);
    }
    list.replaceChildren();
    const mapSelected = actions.mapSelection(scope);
    function renderRows(parent: string, target: HTMLElement) {
      for (const node of byParent.get(parent) ?? []) {
        const item = document.createElement('li');
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = node.kind === 'folder' ? `Group · ${node.name}` : node.name;
        button.dataset.nodeId = node.id;
        button.setAttribute('aria-pressed', String(focused === node.id || mapSelected.includes(node.id)));
        button.onclick = () => {
          focused = node.id;
          pickedInstance = node.kind === 'instance' ? node.id : '';
          actions.pick(scope, descendants(entries, [node.id]).map(({ id }) => id), false);
          render();
          const restored = [...list.querySelectorAll<HTMLButtonElement>('[data-node-id]')].find((element) => element.dataset.nodeId === node.id);
          restored?.focus({ preventScroll: true });
        };
        const branch = node.kind === 'folder' || node.kind === 'instance';
        if (branch) {
          const toggle = document.createElement('button');
          toggle.type = 'button';
          const isClosed = closed.has(node.id);
          toggle.textContent = isClosed ? '▸' : '▾';
          toggle.setAttribute('aria-label', `${isClosed ? 'Expand' : 'Collapse'} ${node.name}`);
          toggle.setAttribute('aria-expanded', String(!isClosed));
          toggle.onclick = () => {
            if (!closed.delete(node.id)) closed.add(node.id);
            child.hidden = closed.has(node.id);
            toggle.setAttribute('aria-expanded', String(!child.hidden));
            toggle.setAttribute('aria-label', `${child.hidden ? 'Expand' : 'Collapse'} ${node.name}`);
            toggle.textContent = child.hidden ? '▸' : '▾';
          };
          item.append(toggle);
          item.append(button);
          const child = document.createElement('ul');
          child.hidden = isClosed;
          if (node.kind === 'folder') renderRows(node.id, child);
          else for (const entry of expandScene([node], actions.file()).leaves) {
            const nested = document.createElement('li');
            const leaf = document.createElement('button');
            leaf.type = 'button';
            const path = sceneKey(entry.path);
            leaf.textContent = entry.path.length > 2 ? `${entry.path.slice(1, -1).join(' / ')} · ${entry.node.name}` : entry.node.name;
            leaf.dataset.nodeId = path;
            leaf.setAttribute('aria-pressed', String(focused === path));
            leaf.onclick = () => {
              focused = path;
              pickedInstance = node.id;
              actions.pick(scope, [path], true);
              render();
              [...list.querySelectorAll<HTMLButtonElement>('[data-node-id]')].find((element) => element.dataset.nodeId === path)?.focus();
            };
            nested.append(leaf);
            child.append(nested);
          }
          item.append(child);
        } else item.append(button);
        target.append(item);
      }
    }
    renderRows('', list);
  }

  function render(): void {
    syncOwner();
    const file = actions.file();
    if (libraryContext !== file) {
      libraryContext = file;
      resetSources(librarySources);
    }
    const entries = rows();
    const row = entries.find(({ id }) => id === focused);
    const instance = entries.find((value): value is SceneInstance => value.kind === 'instance' && value.id === pickedInstance);
    const leaf = instance && expandScene([instance], file).leaves.find(({ path }) => sceneKey(path) === focused);
    const object = row?.kind === 'object' ? row.object : undefined;
    const rule = row?.kind === 'rule' ? row.rule : undefined;
    drawTree(get('scene-tree'), entries);
    get('scene-row-fields').hidden = !row && !leaf;
    input('scene-name').value = row?.name ?? leaf?.node.name ?? '';
    input('scene-name').disabled = !row;
    input('scene-node-id').value = row?.id ?? (leaf ? focused : '');
    get('scene-remove').disabled = !row || row.kind === 'start';
    choices('scene-parent', [['', 'Scene root'], ...entries.filter(({ kind, id }) => kind === 'folder' && id !== focused)
      .map(({ id, name }): [string, string] => [id, name])], row?.parent ?? '');
    get('scene-reparent').disabled = Boolean(leaf) || (!row && !actions.mapSelection(scope).length);
    get('scene-object-fields').hidden = !object;
    if (object) {
      input('scene-active').checked = object.active !== false;
      input('scene-width').value = String(object.size?.width ?? '');
      input('scene-height').value = String(object.size?.height ?? '');
      input('scene-speed').value = String(object.speed ?? 95);
      get('scene-size-fields').hidden = !object.size;
      get('scene-speed-row').hidden = object.kind !== 'actor';
      referenceChoices('scene-attachment', [['', 'None'], ...file.scripts?.map(({ id, name }): [string, string] => [id, name]) ?? []],
        object.attachment?.script ?? '', 'Missing script');
      sourceText('scene-script-bindings', object.attachment?.bindings ?? {}, object.id);
      renderBindingHelp();
    }
    get('scene-rule-fields').hidden = !rule;
    if (rule) sourceText('scene-rule-source', rule, rule.id);
    get('scene-instance-fields').hidden = !instance;
    get('scene-leaf-fields').hidden = !leaf;
    if (instance) {
      sourceText('scene-instance-bindings', instance.bindings ?? {}, instance.id);
      sourceText('scene-overrides', instance.overrides ?? [], instance.id);
      const template = file.templates?.find(({ id }) => id === instance.template);
      get('scene-template-inputs').textContent = template ? Object.entries(template.inputs ?? {}).map(([name, kind]) => `${name} (${kind})`).join(', ')
        : `Missing template “${instance.template}”.`;
      if (leaf) sourceText('scene-leaf-overrides',
        effectiveOverride(instance.overrides ?? [], leaf.path.slice(1))?.values ?? {}, focused);
    }
    choices('scene-template', file.templates?.map(({ id, name }) => [id, name]) ?? [], templateID);
    templateID = select('scene-template').value;
    sourceText('scene-template-source', selectedTemplate());
    for (const action of ['place-template', 'apply-template', 'delete-template']) get(`scene-${action}`).disabled = !templateID;
    choices('scene-script', file.scripts?.map(({ id, name }) => [id, name]) ?? [], scriptID);
    scriptID = select('scene-script').value;
    sourceText('scene-script-source', selectedScript());
    get('scene-apply-script').disabled = !scriptID;
    const waveRows = expandScene(sceneRows(actions.stage(), actions.wave()), file).leaves;
    const objects = waveRows.flatMap(({ node }) => node.kind === 'object' ? [node.object] : []);
    const refs = (kind: ObjectKind): [string, string][] => objects.filter((object) => object.kind === kind).map(({ id, name }) => [id, name]);
    referenceChoices('scene-goal-objective', [['', 'Choose objective'], ...refs('objective')], actions.wave().objective ?? '', 'Missing objective');
    get('scene-goal-row').hidden = actions.wave().goal !== 'scripted';
    for (const name of ['first', 'second', 'door']) {
      const id = `scene-gate-${name}`;
      choices(id, [['', 'Choose object'], ...refs(name === 'door' ? 'door' : 'plate')], select(id).value);
    }
    for (const action of ['add-rule', 'add-gate', 'add-objective', 'add-controller']) get(`scene-${action}`).disabled = scope !== 'wave';
  }

  get('scene-scope').onchange = () => { scope = select('scene-scope').value as Scope; render(); };
  get('scene-add-group').onclick = () => mutate(() => {
    const id = freshID();
    const doc = documentOf();
    doc.nodes.push({ id, name: 'Group', kind: 'folder' });
    const selected = rows().some((row) => row.id === focused && (row.kind === 'folder' || row.kind === 'instance'))
      ? [focused] : actions.mapSelection(scope);
    if (selected.length) setParents(doc, selected, id, rows());
    focused = id;
    pickedInstance = '';
  });
  get('scene-reparent').onclick = () => mutate(() => {
    const entries = rows();
    const selected = entries.some(({ id }) => id === focused) ? [focused] : actions.mapSelection(scope);
    setParents(documentOf(), selected, select('scene-parent').value || undefined, entries);
  });
  input('scene-name').onchange = () => mutate(() => {
    if (!key(input('scene-name').value)) throw new Error('Enter a node name of up to 64 characters.');
    const doc = documentOf();
    doc.names = { ...doc.names, [focused]: input('scene-name').value.trim() };
  });
  get('scene-remove').onclick = () => attempt(() => {
    const entry = rows().find(({ id }) => id === focused);
    if (entry) actions.remove(scope, entry);
  });
  for (const kind of ['objective', 'controller'] as const) get(`scene-add-${kind}`).onclick = () => mutate(() => {
    const object = makeObject(kind);
    documentOf().nodes.push(object);
    focused = object.id;
  });
  function addRule(on: Omit<LogicRule, 'id'>): void {
    const id = freshID();
    documentOf().nodes.push({ id, name: on.name, kind: 'rule', rule: { ...on, id } });
    focused = id;
  }
  get('scene-add-rule').onclick = () => mutate(() => addRule({ name: 'Rule', on: { event: 'start' }, actions: [] }));
  get('scene-add-gate').onclick = () => mutate(() => {
    const first = select('scene-gate-first').value, second = select('scene-gate-second').value, door = select('scene-gate-door').value;
    if (!first || !second || !door || first === second) throw new Error('Choose two different plates and a door.');
    addRule({ name: 'Open after both plates', when: { op: 'and', args: [{ op: 'pressed', target: first }, { op: 'pressed', target: second }] },
      actions: [{ do: 'open', target: door, value: true }] });
  });
  get('scene-apply-rule').onclick = () => mutate(() => {
    const node = documentOf().nodes.find(({ id }) => id === focused);
    const rule = read('scene-rule-source') as LogicRule;
    if (node?.kind !== 'rule' || !record(rule)) throw new Error('Select a rule and enter a rule object.');
    ruleCost({ ...rule, id: node.id });
    if (rule.name !== node.rule.name) documentOf().names = { ...documentOf().names, [node.id]: rule.name };
    node.rule = { ...rule, id: node.id };
  });
  get('scene-goal-objective').onchange = () => mutate(() => { actions.wave().objective = select('scene-goal-objective').value || undefined; });

  get('scene-save-template').onclick = () => mutate(() => {
    const selected = rows().some((row) => row.id === focused && (row.kind === 'folder' || row.kind === 'instance'))
      ? [focused] : actions.mapSelection(scope);
    const name = input('scene-template-name').value.trim() || 'Scene template';
    const template = captureTemplate(freshID(), name, rows(), selected.length ? selected : [focused], actions.file());
    (actions.file().templates ??= []).push(template);
    templateID = template.id;
  });
  get('scene-template').onchange = () => { templateID = select('scene-template').value; render(); };
  get('scene-place-template').onclick = () => mutate(() => {
    const template = selectedTemplate();
    if (!template) return;
    const name = template.name;
    const id = freshID();
    const instance: SceneInstance = { id, name, kind: 'instance', template: template.id, point: { x: 0.5, y: 0.5 } };
    if (!fitInstance(instance, actions.file())) throw new Error('This template does not fit within the arena.');
    documentOf().nodes.push(instance);
    focused = pickedInstance = id;
  });
  get('scene-apply-template').onclick = () => mutate(() => {
    const template = selectedTemplate();
    const next = read('scene-template-source') as Template;
    if (!template || !record(next)) throw new Error('Enter a template object.');
    const templates = actions.file().templates!;
    const index = templates.indexOf(template);
    const result = { ...next, id: template.id };
    actions.validateDraft({ ...actions.file(), templates: templates.map((old, i) => i === index ? result : old) });
    templates[index] = result;
  });
  get('scene-delete-template').onclick = () => mutate(() => {
    const template = selectedTemplate();
    if (!template) return;
    const file = actions.file();
    const used = (nodes: readonly SceneNode[]) => nodes.some((node) => node.kind === 'instance' && node.template === template.id);
    if (file.templates?.some(({ nodes }) => used(nodes)) || file.campaign.some((stage) => used(stage.scene?.nodes ?? [])
      || stage.waves.some((wave) => used(wave.scene?.nodes ?? [])))) throw new Error('Remove the linked instances before deleting this template.');
    file.templates = file.templates?.filter(({ id }) => id !== template.id);
    templateID = '';
  });
  for (const [field, property] of [['instance-bindings', 'bindings'], ['overrides', 'overrides'], ['leaf-overrides', 'leaf']] as const) {
    get(`scene-apply-${field}`).onclick = () => mutate(() => {
      const instance = documentOf().nodes.find((node): node is SceneInstance => node.kind === 'instance' && node.id === pickedInstance);
      if (!instance) throw new Error('Choose a linked instance.');
      const value = read(`scene-${field}`);
      const next = structuredClone(instance);
      if (property === 'bindings') next.bindings = value as SceneInstance['bindings'];
      else if (property === 'overrides') next.overrides = value as SceneInstance['overrides'];
      else {
        if (!record(value)) throw new Error('Enter an override object.');
        const child = expandScene([instance], actions.file()).leaves.find(({ path }) => sceneKey(path) === focused);
        const path = child?.path.slice(1);
        if (!path) throw new Error('Choose a linked child.');
        next.overrides = (next.overrides ?? []).filter((item) => sceneKey(item.path) !== sceneKey(path));
        if (Object.keys(value).length) next.overrides.push({ path, values: value });
      }
      Object.assign(instance, next);
    });
  }
  get('scene-duplicate-instance').onclick = () => mutate(() => {
    const instance = documentOf().nodes.find((node): node is SceneInstance => node.kind === 'instance' && node.id === pickedInstance);
    if (!instance) return;
    const copy = duplicateLinkedInstance(instance, freshID(), actions.file());
    const offsets = [{ x: 0.05, y: 0 }, { x: 0, y: 0.05 }, { x: -0.05, y: 0 }, { x: 0, y: -0.05 }];
    const fitted = offsets.some(({ x, y }) => {
      copy.point = { x: instance.point.x + x, y: instance.point.y + y };
      return fitInstance(copy, actions.file()) && (Math.abs(copy.point.x - instance.point.x) > 1e-9 || Math.abs(copy.point.y - instance.point.y) > 1e-9);
    });
    if (!fitted) throw new Error('There is no room to offset this instance.');
    documentOf().nodes.push(copy);
    setParents(documentOf(), [copy.id], rows().find(({ id }) => id === instance.id)?.parent, rows());
    focused = pickedInstance = copy.id;
  });
  for (const [id, create] of [
    ['new-script', () => ({ id: freshID(), name: 'Gameplay script', version: 1 as const, handlers: [] })],
    ['patrol-script', patrol], ['objective-script', objectiveScript],
  ] as const) get(`scene-${id}`).onclick = () => mutate(() => {
    const script = create();
    (actions.file().scripts ??= []).push(script);
    scriptID = script.id;
  });
  get('scene-script').onchange = () => { scriptID = select('scene-script').value; render(); };
  get('scene-apply-script').onclick = () => mutate(() => {
    const script = selectedScript();
    const next = read('scene-script-source');
    if (!script || !record(next)) throw new Error('Select a script and enter a script object.');
    const result = { ...next, id: script.id };
    scriptCost(result);
    Object.assign(script, result);
    for (const field of ['inputs', 'state', 'timers'] as const) if (!Object.hasOwn(result, field)) delete script[field];
  });
  function activeObject() {
    const node = documentOf().nodes.find(({ id }) => id === focused);
    if (node?.kind !== 'object') throw new Error('Select a gameplay object.');
    return node.object;
  }
  get('scene-apply-object').onclick = () => mutate(() => {
    const object = activeObject();
    object.active = input('scene-active').checked;
    if (object.size) object.size = { width: input('scene-width').valueAsNumber, height: input('scene-height').valueAsNumber };
    if (object.kind === 'actor') object.speed = input('scene-speed').valueAsNumber;
  });
  select('scene-attachment').onchange = renderBindingHelp;
  get('scene-apply-attachment').onclick = () => mutate(() => {
    const object = activeObject();
    const script = select('scene-attachment').value;
    if (!script) { delete object.attachment; return; }
    const result = read('scene-script-bindings');
    if (!record(result)) throw new Error('Enter a bindings object.');
    object.attachment = { ...object.attachment, script, bindings: result as Record<string, Binding> };
  });
  return { render, selection: (): SceneSelection => ({ scope, focused, instance: pickedInstance }),
    restore(selection: SceneSelection, preserveSource = false) {
      scope = selection.scope;
      focused = selection.focused;
      pickedInstance = selection.instance;
      select('scene-scope').value = scope;
      context = owner();
      libraryContext = actions.file();
      if (!preserveSource) resetSources([...sceneSources, ...librarySources]);
    },
    focus(scopeValue: Scope, id: string) {
    if (scope !== scopeValue) { scope = scopeValue; select('scene-scope').value = scope; }
    syncOwner();
    focused = id;
    const part = rows().find((node) => node.id === id);
    pickedInstance = part?.kind === 'instance' ? id
      : expandScene(rows(), actions.file()).leaves.find(({ path }) => sceneKey(path) === id)?.instance?.id ?? '';
    },
  };
}
