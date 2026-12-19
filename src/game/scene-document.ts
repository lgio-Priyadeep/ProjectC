import { placementBounds, projectArenaPoint, withinBounds, type Point, type Wall } from './arena-geometry.ts';
import { validateCampaign, type Campaign, type EncounterZone, type Spawn, type Stage, type Wave } from './campaign.ts';
import { validateGameplay, type Gameplay, type GameplayObject } from './gameplay.ts';
import { EXPECTED, INPUT_KINDS, OBJECT_KINDS, key, record, referenceKey, ruleCost, scriptCost, validAttachment, validRef, validValue,
  type Binding, type InputKind, type LogicRule, type Ref, type ScriptAsset } from './gameplay-program.ts';

type Header = { id: string; parent?: string; name: string };
export type SceneNode = Header & (
  { kind: 'folder' }
  | { kind: 'start' | 'target' | 'beacon'; point: Point; task?: string }
  | { kind: 'wall'; wall: Wall }
  | { kind: 'spawn'; spawn: Spawn; zone?: Ref; taskLink?: Ref }
  | { kind: 'zone'; zone: EncounterZone }
  | { kind: 'object'; object: GameplayObject }
  | { kind: 'rule'; rule: LogicRule }
  | { kind: 'instance'; template: string; point: Point; bindings?: Record<string, Binding>; overrides?: SceneOverride[] }
);
export type SceneInstance = Extract<SceneNode, { kind: 'instance' }>;
export type ExtensionNode = Extract<SceneNode, { kind: 'folder' | 'object' | 'rule' | 'instance' }>;
export interface SceneOverride { path: string[]; values: Record<string, unknown> }
export interface SceneDocument { nodes: ExtensionNode[]; parents?: Record<string, string>; names?: Record<string, string>; order?: string[] }
export interface Template { id: string; name: string; nodes: SceneNode[]; inputs?: Record<string, InputKind> }
export interface Library { templates?: Template[]; scripts?: ScriptAsset[] }
export interface ExpandedNode { path: string[]; node: SceneNode; instance?: SceneInstance }

export const sceneKey = (path: string[]) => referenceKey({ path });

export function effectiveOverride(overrides: readonly SceneOverride[], path: string[]): SceneOverride | undefined {
  const address = sceneKey(path);
  for (let index = overrides.length - 1; index >= 0; index--) {
    if (sceneKey(overrides[index].path) === address) return overrides[index];
  }
}
const synthetic = (kind: string, index: number) => `${kind}-${index + 1}`;
const point = (value: unknown, min = 0, max = 1): value is Point => record(value)
  && [value.x, value.y].every((axis) => typeof axis === 'number' && axis >= min && axis <= max);
const pos = (node: SceneNode): Point | undefined => {
  switch (node.kind) {
    case 'wall': return node.wall;
    case 'zone': return node.zone.point;
    case 'spawn': return node.spawn.point;
    case 'object': return node.object.point;
    case 'folder': case 'rule': return undefined;
    default: return node.point;
  }
};
export { pos as nodePosition };
export type MarkedPoint = Point & { nodeId?: string };
export const ownedId = (value: MarkedPoint, kind: string, index: number) => value.nodeId ?? synthetic(kind, index);

export function ensureOwnedIds(stage: Stage, wave?: Wave): void {
  const walls = stage.walls as MarkedPoint[];
  walls.forEach((entry, i) => { entry.nodeId ??= synthetic('wall', i); });
  wave?.spawns.forEach((entry, i) => { (entry.point as MarkedPoint).nodeId ??= synthetic('spawn', i); });
}

export function sceneRows(stage: Stage, wave?: Wave, includeDormantMarkers = false): SceneNode[] {
  const doc = wave ? wave.scene : stage.scene;
  const rows: SceneNode[] = wave ? [
    ...(wave.target && (wave.goal === 'boss' || includeDormantMarkers)
      ? [{ id: 'target', kind: 'target' as const, point: wave.target, name: 'Boss switch' }] : []),
    ...(wave.tasks ?? []).flatMap((task) => task.point && (task.kind === 'reach' || includeDormantMarkers)
      ? [{ id: `beacon:${task.id}`, kind: 'beacon' as const, point: task.point, name: task.name, task: task.id }] : []),
    ...(wave.zones ?? []).map((zone) => ({ id: `zone:${zone.id}`, kind: 'zone' as const, zone, name: zone.name })),
    ...wave.spawns.map((spawn, index) => ({ id: ownedId(spawn.point, 'spawn', index), kind: 'spawn' as const, spawn, name: spawn.kind })),
  ] : [
    { id: 'start', kind: 'start', point: stage.start, name: 'Player start' },
    ...stage.walls.map((wall, index) => ({ id: ownedId(wall, 'wall', index), kind: 'wall' as const, wall, name: 'Wall' })),
  ];
  const all = [...rows, ...doc?.nodes ?? []].map((node) => ({
    ...node, name: doc?.names && Object.hasOwn(doc.names, node.id) ? doc.names[node.id] : node.name,
    parent: doc?.parents && Object.hasOwn(doc.parents, node.id) ? doc.parents[node.id] : node.parent,
  }));
  if (!doc?.order) return all;
  const rank = new Map(doc.order.map((id, i) => [id, i]));
  return all.sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity));
}

export function packCampaign(campaign: Campaign): unknown[] {
  return campaign.map((stage) => {
    const { start: _start, walls: _walls, scene: _scene, waves, ...stageSettings } = stage;
    return { ...stageSettings, layout: { nodes: sceneRows(stage) }, waves: waves.map((wave) => {
      const { target: _target, spawns: _spawns, zones, scene: _encounter, gameplay: _runtime, tasks, ...settings } = wave;
      const nodes = sceneRows(stage, wave, true);
      return { ...settings, tasks: tasks?.map((task) => task.point ? { ...task, point: null } : task),
        encounter: { nodes, emptyZones: zones?.length === 0 || undefined } };
    }) };
  });
}

export function unpackCampaign(value: unknown): unknown {
  if (!Array.isArray(value)) return value;
  function read(container: unknown, allowed: readonly string[]): SceneNode[] {
    if (!record(container) || !Array.isArray(container.nodes)) throw new Error('Invalid scene document.');
    const sourceIDs = new Set<string>();
    const ids = new Map<string, string>();
    const rows: SceneNode[] = [];
    for (const node of container.nodes as unknown[]) {
      if (!record(node) || typeof node.id !== 'string' || !node.id || sourceIDs.has(node.id) || typeof node.name !== 'string'
        || typeof node.kind !== 'string' || !allowed.includes(node.kind)) throw new Error('Invalid or duplicate authored scene node.');
      sourceIDs.add(node.id);
      // Native rows are addressed by their stage or wave role in the editor.
      const id = node.kind === 'start' || node.kind === 'target' ? node.kind
        : node.kind === 'zone' && record(node.zone) && typeof node.zone.id === 'string' ? `zone:${node.zone.id}`
          : node.kind === 'beacon' && typeof node.task === 'string' ? `beacon:${node.task}` : node.id;
      if (ids.has(id)) throw new Error('Invalid or duplicate authored scene node.');
      ids.set(id, node.kind);
      rows.push({ ...node, id } as SceneNode);
    }
    for (const node of rows) if (node.parent !== undefined && ids.get(node.parent) !== 'folder') {
      throw new Error('Scene parents must identify a folder in the same document.');
    }
    return rows;
  }
  function restoreOwnedId(value: Record<string, unknown>, id: string, fallback: string): void {
    if (id !== fallback) value.nodeId = id;
    else if (value.nodeId !== id) delete value.nodeId;
  }
  function restore(nodes: SceneNode[], naming: (node: SceneNode) => string): SceneDocument | undefined {
    const extension = nodes.filter((node): node is ExtensionNode => ['folder', 'object', 'instance', 'rule'].includes(node.kind));
    const parents = Object.fromEntries(nodes.flatMap((node) => node.parent ? [[node.id, node.parent]] : []));
    const names = Object.fromEntries(nodes.flatMap((node) => node.name === naming(node) ? [] : [[node.id, node.name]]));
    return extension.length || Object.keys(parents).length || Object.keys(names).length
      ? { nodes: extension.map(({ parent: _parent, ...node }) => node), order: nodes.map(({ id }) => id),
        ...(Object.keys(parents).length ? { parents } : {}), ...(Object.keys(names).length ? { names } : {}) } : undefined;
  }
  return value.map((stage: unknown) => {
    if (!record(stage) || stage.layout === undefined) return stage;
    const { layout, waves, ...settings } = stage;
    const source = read(layout, ['start', 'wall', 'folder', 'instance']);
    const starts = source.flatMap((entry) => entry.kind === 'start' ? [entry.point] : []);
    if (starts.length !== 1) throw new Error('A stage needs exactly one player start.');
    const walls = source.flatMap((entry) => entry.kind === 'wall' ? [entry.wall] : []);
    for (const [index, node] of source.filter((entry) => entry.kind === 'wall').entries()) {
      if (record(node.wall)) restoreOwnedId(node.wall, node.id, synthetic('wall', index));
    }
    const scene = restore(source, (node) => node.kind === 'start' ? 'Player start' : node.kind === 'wall' ? 'Wall' : node.name);
    return { ...settings, start: starts[0], walls, ...(scene ? { scene } : {}), waves: Array.isArray(waves) ? waves.map((wave: unknown) => {
      if (!record(wave)) return wave;
      const { encounter, tasks, ...settings } = wave;
      const rows = read(encounter, ['target', 'beacon', 'zone', 'spawn', 'folder', 'instance', 'object', 'rule']);
      const targets = rows.flatMap((node) => node.kind === 'target' ? [node.point] : []);
      if (targets.length > 1) throw new Error('A wave can have only one boss switch.');
      const beacons = new Map<string, Point>();
      for (const node of rows) if (node.kind === 'beacon') {
        if (typeof node.task !== 'string' || beacons.has(node.task) || !Array.isArray(tasks) || !tasks.some((task) => task?.id === node.task)) {
          throw new Error('A beacon must identify a unique task in its wave.');
        }
        beacons.set(node.task, node.point);
      }
      const spawns = rows.flatMap((node) => node.kind === 'spawn' ? [node.spawn] : []);
      for (const [index, node] of rows.filter((entry) => entry.kind === 'spawn').entries()) {
        if (record(node.spawn) && record(node.spawn.point)) restoreOwnedId(node.spawn.point, node.id, synthetic('spawn', index));
      }
      const zones = rows.flatMap((node) => node.kind === 'zone' ? [node.zone] : []);
      const scene = restore(rows, (node) => node.kind === 'target' ? 'Boss switch' : node.kind === 'beacon' && Array.isArray(tasks)
        ? tasks.find((task) => task?.id === node.task)?.name ?? node.name : node.kind === 'spawn' ? node.spawn?.kind
          : node.kind === 'zone' ? node.zone?.name : node.name);
      return { ...settings, target: targets[0] ?? null, spawns, ...(zones.length || record(encounter) && encounter.emptyZones ? { zones } : {}),
        ...(scene ? { scene } : {}), ...(tasks === undefined ? {} : { tasks: Array.isArray(tasks) ? tasks.map((task: unknown) =>
          record(task) && typeof task.id === 'string' && beacons.has(task.id) ? { ...task, point: beacons.get(task.id) } : task) : tasks }) };
    }) : waves };
  });
}

export function setParents(doc: SceneDocument, selected: readonly string[], parent: string | undefined, rows: readonly SceneNode[]): void {
  const byID = new Map(rows.map((row) => [row.id, row]));
  if (parent && byID.get(parent)?.kind !== 'folder') throw new Error('Choose a group in this scene.');
  for (let check = parent; check; check = byID.get(check)?.parent) {
    if (selected.includes(check)) throw new Error('A group cannot contain itself.');
  }
  const parents = new Map(Object.entries(doc.parents ?? {}));
  for (const id of selected) {
    if (parent) parents.set(id, parent);
    else parents.delete(id);
    const existing = doc.nodes.find((node) => node.id === id);
    if (existing) delete existing.parent;
  }
  doc.parents = Object.fromEntries(parents);
}

export function removeSceneRow(stage: Stage, wave: Wave | undefined, id: string): SceneNode | undefined {
  const node = sceneRows(stage, wave, true).find((row) => row.id === id);
  if (!node || node.kind === 'start') return;
  const doc = (wave ?? stage).scene;
  if (doc) {
    doc.nodes = doc.nodes.filter((child) => child.id !== id);
    for (const child of doc.nodes) if (child.parent === id) {
      if (node.parent) child.parent = node.parent;
      else delete child.parent;
    }
    if (doc.order) doc.order = doc.order.filter((entry) => entry !== id);
    if (doc.names) delete doc.names[id];
    if (doc.parents) {
      delete doc.parents[id];
      for (const [child, parent] of Object.entries(doc.parents)) if (parent === id) {
        if (node.parent) doc.parents[child] = node.parent;
        else delete doc.parents[child];
      }
    }
  }
  if (node.kind === 'wall') stage.walls = stage.walls.filter((wall) => wall !== node.wall);
  else if (wave) {
    if (node.kind === 'zone') wave.zones = wave.zones?.filter((zone) => zone !== node.zone);
    if (node.kind === 'spawn') wave.spawns = wave.spawns.filter((spawn) => spawn !== node.spawn);
    if (node.kind === 'target') wave.target = null;
    if (node.kind === 'beacon') {
      const task = wave.tasks?.find((entry) => entry.id === node.task);
      if (task) task.point = null;
    }
  }
  return node;
}

export function descendants(rows: readonly SceneNode[], ids: readonly string[]): SceneNode[] {
  const selected = new Set(ids);
  const parents = new Map(rows.map((row) => [row.id, row.parent]));
  return rows.filter((row) => {
    for (let at: string | undefined = row.id; at; at = parents.get(at)) if (selected.has(at)) return true;
    return false;
  });
}

const editableKey = (node: SceneNode, property: string) => ({
  wall: ['size'], zone: ['shape'], spawn: ['at', 'count', 'every', 'lifetime', 'speed', 'warning', 'direction', 'power'],
  object: ['active', 'size', 'speed', 'attachment'],
} as Partial<Record<SceneNode['kind'], string[]>>)[node.kind]?.includes(property) ?? false;

function applyOverride(node: SceneNode, values: Record<string, unknown>): void {
  for (const [property, value] of Object.entries(values)) {
    if (!editableKey(node, property)) throw new Error(`“${property}” cannot override ${node.name}.`);
    switch (node.kind) {
      case 'wall':
        if (!record(value) || !Number.isInteger(value.width) || !Number.isInteger(value.height)
          || !dimension(value.width, 24) || !dimension(value.height, 24)) throw new Error('Invalid wall dimensions.');
        node.wall.size = value as Wall['size'];
        break;
      case 'zone': {
        if (!record(value) || !validZoneShape(value)) throw new Error('Invalid zone geometry.');
        const { id, name, point } = node.zone;
        node.zone = { ...value, id, name, point } as EncounterZone;
        break;
      }
      case 'spawn': {
        const updated = { ...node.spawn, [property]: value };
        if (!validSpawnOverride(updated, property, value)) throw new Error('Invalid spawn override.');
        node.spawn = updated;
        break;
      }
      case 'object': {
        const updated = { ...node.object, [property]: value };
        if (!validObject(updated, -17, 17)) throw new Error('Invalid gameplay override.');
        node.object = updated;
        break;
      }
    }
  }
}

export function expandScene(rows: readonly SceneNode[], library: Library): { leaves: ExpandedNode[]; issues: string[] } {
  const leaves: ExpandedNode[] = [];
  const keys = new Set<string>();
  const issues: string[] = [];
  const byID = new Map(library.templates?.map((entry) => [entry.id, entry]));
  let expanded = 0;
  type Environment = { prefix: string[]; bindings: Record<string, Binding> };
  type OverrideLayer = { owner: Environment; entries: ReadonlyMap<string, SceneOverride['values']> };
  function visit(nodes: readonly SceneNode[], env: Environment, offset: Point, ancestors: string[], outer?: SceneInstance,
    overrides: OverrideLayer[] = []): void {
    for (const source of nodes) {
      if (outer && ++expanded > 4096) throw new Error('Linked scene exceeds 4,096 expanded records.');
      const path = [...env.prefix, source.id];
      const node = outer ? structuredClone(source) : source;
      if (node.kind === 'instance') {
        const template = byID.get(node.template);
        if (!template) { issues.push(`${node.name}: missing template.`); continue; }
        if (ancestors.length >= 16 || ancestors.includes(template.id)) throw new Error(`${node.name}: recursive or overly deep template.`);
        try {
          const layer = new Map(node.overrides?.map(({ path: inner, values }) => [sceneKey([...path, ...inner]), values]));
          const bound = Object.fromEntries(Object.entries(node.bindings ?? {}).map(([name, ref]) => [name, qualifyBinding(ref, env)]));
          for (const [name, type] of Object.entries(template.inputs ?? {})) {
            const value = bound[name];
            if (value === undefined || (type === 'number' || type === 'boolean' ? typeof value !== type : !validRef(value))) {
              issues.push(`${node.name}: input “${name}” needs a ${type} binding.`);
            }
          }
          visit(template.nodes, { prefix: path, bindings: bound }, { x: offset.x + node.point.x, y: offset.y + node.point.y },
            [...ancestors, template.id], outer ?? node, [{ owner: env, entries: layer }, ...overrides]);
          for (const address of layer.keys()) if (!keys.has(address)) {
            issues.push(`${node.name}: override target ${address} no longer exists.`);
          }
        } catch (error) {
          if (expanded > 4096) throw error;
          issues.push(`${node.name}: ${(error as Error).message}`);
        }
        continue;
      }
      if (node.kind === 'folder') continue;
      try {
        if (outer) {
          let attachmentOwner: Environment | undefined;
          for (const layer of overrides) {
            const values = layer.entries.get(sceneKey(path));
            if (values) {
              applyOverride(node, structuredClone(values));
              if (Object.hasOwn(values, 'attachment')) attachmentOwner = layer.owner;
            }
          }
          const at = pos(node);
          if (at) { at.x += offset.x; at.y += offset.y; }
          if (node.kind === 'zone') node.zone.id = sceneKey(path);
          if (node.kind === 'spawn') {
            if (node.zone) node.spawn.onZone = referenceKey(qualify(node.zone, env));
            if (node.taskLink) node.spawn.afterTask = referenceKey(qualify(node.taskLink, env));
          }
          if (node.kind === 'object') {
            node.object.id = sceneKey(path);
            if (node.object.attachment) node.object.attachment.bindings = Object.fromEntries(
              Object.entries(node.object.attachment.bindings).map(([name, ref]) => {
                const scope = typeof ref === 'object' && ref.scope === 'owner' ? attachmentOwner : env;
                if (!scope) throw new Error('Owner-scoped bindings require an attachment override.');
                return [name, qualifyBinding(ref, scope)];
              }));
          }
          if (node.kind === 'rule') {
            node.rule = rewriteTargets(node.rule, (ref) => qualify(ref, env));
            node.rule.id = sceneKey(path);
          }
        }
        leaves.push({ path, node, instance: outer });
        keys.add(sceneKey(path));
      } catch (error) { issues.push(`${path.join(' / ')}: ${(error as Error).message}`); }
    }
  }
  try { visit(rows, { prefix: [], bindings: {} }, { x: 0, y: 0 }, []); }
  catch (error) { issues.push((error as Error).message); }
  return { leaves, issues };
}

function qualify(ref: Ref, env: { prefix: string[]; bindings: Record<string, Binding> }): Ref {
  if (typeof ref === 'string') return ref;
  if ('path' in ref) {
    const path = [...env.prefix, ...ref.path];
    const qualified = sceneKey(path);
    // A path can outgrow the string limit after escaping, and a literal ID can be named $self.
    return qualified === '$self' || !validRef(qualified) ? { path } : qualified;
  }
  const bound = Object.hasOwn(env.bindings, ref.input) ? env.bindings[ref.input] : undefined;
  if (!validRef(bound) || typeof bound !== 'string' && 'input' in bound) throw new Error(`Unbound input “${ref.input}”.`);
  return bound;
}

function qualifyBinding(binding: Binding, env: { prefix: string[]; bindings: Record<string, Binding> }): Binding {
  if (typeof binding === 'object' && 'input' in binding) return Object.hasOwn(env.bindings, binding.input) ? env.bindings[binding.input] : binding;
  return validValue(binding) ? binding : qualify(binding, env);
}

export function rewriteTargets<T>(value: T, rewrite: (ref: Ref) => Ref): T {
  if (Array.isArray(value)) return value.map((item) => rewriteTargets(item, rewrite)) as T;
  if (!record(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([name, child]) =>
    [name, name === 'target' && validRef(child) && child !== 'player' && child !== '$self' ? rewrite(child) : rewriteTargets(child, rewrite)])) as T;
}

export function captureTemplate(id: string, name: string, rows: readonly SceneNode[], selected: readonly string[], library: Library): Template {
  const scripts = library.scripts ?? [];
  const nodes = descendants(rows, selected).filter(({ kind }) => !['start', 'target', 'beacon'].includes(kind)).map((node) => structuredClone(node));
  if (!nodes.some(({ kind }) => kind !== 'folder')) throw new Error('Select a reusable object or a group that contains one.');
  const byID = new Map(nodes.map((node) => [node.id, node]));
  const source = expandScene(rows, library).leaves;
  const objects = new Map(source.flatMap(({ node, path }) => node.kind === 'object' ? [[node.object.id, { kind: node.object.kind, path }]] : []));
  const zones = new Map(source.flatMap(({ node, path }) => node.kind === 'zone' ? [[node.zone.id, path]] : []));
  const aliases = new Map<string, string>();
  let zoneAlias = 0;
  for (const node of nodes) {
    if (node.kind !== 'zone' || key(node.id)) continue;
    let alias: string;
    do { alias = `zone-${++zoneAlias}`; } while (byID.has(alias));
    aliases.set(node.id, alias);
    byID.set(alias, node);
  }
  const origin = nodes.map(pos).find(Boolean) ?? { x: 0.5, y: 0.5 };
  const x = origin.x, y = origin.y;
  const inputs: Record<string, InputKind> = {};
  const mapping = new Map<string, string>();
  const bind = (ref: Ref, kind: InputKind): Exclude<Ref, string> => {
    const lookup = referenceKey(ref);
    const target = objects.get(lookup);
    const path = kind === 'zone' ? zones.get(lookup) : target?.kind === kind ? target.path : undefined;
    if (path && byID.has(path[0])) return { path: [aliases.get(path[0]) ?? path[0], ...path.slice(1)] };
    const combined = JSON.stringify([kind, lookup]);
    let input = mapping.get(combined);
    if (!input) {
      input = `${kind}${mapping.size + 1}`;
      mapping.set(combined, input);
      inputs[input] = kind;
    }
    return { input };
  };
  for (const node of nodes) {
    if (node.parent && !byID.has(node.parent)) delete node.parent;
    node.id = aliases.get(node.id) ?? node.id;
    const at = pos(node);
    if (at) { at.x -= x; at.y -= y; }
    if (node.kind === 'spawn') {
      if (node.spawn.onZone) { node.zone = bind(node.spawn.onZone, 'zone'); delete node.spawn.onZone; }
      if (node.spawn.afterTask) { node.taskLink = bind(node.spawn.afterTask, 'task'); delete node.spawn.afterTask; }
    }
    if (node.kind === 'object' && node.object.attachment) {
      const attachment = node.object.attachment;
      const script = scripts.find(({ id }) => id === attachment.script);
      for (const [name, type] of Object.entries(script?.inputs ?? {})) {
        const ref = attachment.bindings[name];
        if (validRef(ref) && (ref !== '$self' || type === 'zone' || type === 'task')) attachment.bindings[name] = bind(ref, type);
      }
    }
    if (node.kind === 'instance') {
      const template = library.templates?.find(({ id }) => id === node.template);
      for (const [name, type] of Object.entries(template?.inputs ?? {})) {
        const ref = node.bindings?.[name];
        if (node.bindings && validRef(ref)) node.bindings[name] = bind(ref, type);
      }
      for (const { values } of node.overrides ?? []) {
        const attachment = values.attachment;
        if (!validAttachment(attachment)) continue;
        const script = scripts.find(({ id }) => id === attachment.script);
        for (const [name, type] of Object.entries(script?.inputs ?? {})) {
          const ref = attachment.bindings[name];
          // Relative paths and forwarded inputs already resolve in the member's own template.
          if (!validRef(ref) || typeof ref !== 'string' && (!('path' in ref) || ref.scope !== 'owner')) continue;
          if (ref === '$self' && type !== 'zone' && type !== 'task') continue;
          attachment.bindings[name] = { ...bind(ref, type), scope: 'owner' };
        }
      }
    }
    if (node.kind === 'rule') {
      const visit = (entry: unknown): unknown => {
        if (Array.isArray(entry)) return entry.map(visit);
        if (!record(entry)) return entry;
        const code = String(entry.do ?? entry.op ?? entry.event);
        const target = entry.target;
        const kinds = Object.hasOwn(EXPECTED, code) ? EXPECTED[code] : code === 'enable' ? EXPECTED.enabled : [];
        const needsKind = code === 'timer' || kinds.length > 1;
        const actual = needsKind && validRef(target) ? objects.get(referenceKey(target))?.kind : undefined;
        const type = kinds.length === 1 ? kinds[0] : actual && (code === 'timer' || kinds.includes(actual)) ? actual : undefined;
        if (needsKind && validRef(target) && !type) {
          throw new Error(`${node.name}: resolve the ${code} target “${referenceKey(target)}” before capturing.`);
        }
        return Object.fromEntries(Object.entries(entry).map(([field, value]) => [field,
          field === 'target' && validRef(value) && type ? bind(value, type) : visit(value)]));
      };
      node.rule = visit(node.rule) as LogicRule;
    }
  }
  if (Object.keys(inputs).length > 32) throw new Error('Template has more than 32 external inputs.');
  return { id, name, nodes, inputs };
}

export function duplicateLinkedInstance(instance: SceneInstance, id: string, library: Library): SceneInstance {
  const copy = structuredClone(instance);
  copy.id = id;
  const objects = new Map<string, string[]>();
  const zones = new Map<string, string[]>();
  for (const { node, path } of expandScene([instance], library).leaves) {
    const replacement = [id, ...path.slice(1)];
    if (node.kind === 'object') objects.set(node.object.id, replacement);
    else if (node.kind === 'zone') zones.set(node.zone.id, replacement);
  }
  const remap = (bindings: Record<string, Binding>, inputs: Record<string, InputKind>, absolutePaths: boolean) => {
    for (const [name, binding] of Object.entries(bindings)) {
      if (!Object.hasOwn(inputs, name) || !validRef(binding) || typeof binding !== 'string'
        && ('input' in binding || !absolutePaths && binding.scope !== 'owner')) continue;
      const kind = inputs[name];
      const references = kind === 'zone' ? zones : OBJECT_KINDS.some((candidate) => candidate === kind) ? objects : undefined;
      const path = references?.get(referenceKey(binding));
      if (path) bindings[name] = typeof binding === 'string' ? sceneKey(path) : { ...binding, path };
    }
  };
  const template = library.templates?.find((entry) => entry.id === instance.template);
  if (copy.bindings && template?.inputs) remap(copy.bindings, template.inputs, true);
  const scripts = new Map(library.scripts?.map((script) => [script.id, script.inputs]));
  for (const { values } of copy.overrides ?? []) {
    const attachment = values.attachment;
    if (!validAttachment(attachment)) continue;
    const inputs = scripts.get(attachment.script);
    if (inputs) remap(attachment.bindings, inputs, false);
  }
  return copy;
}

export function fitInstance(instance: SceneInstance, library: Library): boolean {
  let minX = 0, minY = 0, maxX = 1, maxY = 1;
  const origin = projectArenaPoint({ x: 0, y: 0 });
  const edge = projectArenaPoint({ x: 1, y: 1 });
  for (const { node } of expandScene([instance], library).leaves) {
    const point = pos(node);
    if (!point) continue;
    const bounds = placementBounds(node.kind === 'wall' ? node.wall
      : node.kind === 'object' && node.object.kind === 'door' ? { ...point, size: node.object.size } : undefined);
    const dx = point.x - instance.point.x;
    const dy = point.y - instance.point.y;
    minX = Math.max(minX, (bounds.left - origin.x) / (edge.x - origin.x) - dx);
    maxX = Math.min(maxX, (bounds.right - origin.x) / (edge.x - origin.x) - dx);
    minY = Math.max(minY, (bounds.top - origin.y) / (edge.y - origin.y) - dy);
    maxY = Math.min(maxY, (bounds.bottom - origin.y) / (edge.y - origin.y) - dy);
  }
  if (minX > maxX + 1e-9 || minY > maxY + 1e-9) return false;
  instance.point = { x: Math.max(minX, Math.min(maxX, instance.point.x)), y: Math.max(minY, Math.min(maxY, instance.point.y)) };
  return true;
}

export function compileCampaign(campaign: Campaign, library: Library, level = 1): { campaign: Campaign; issue: string } {
  let issue = '';
  const linkedPoint = (entry: ExpandedNode, label: string) => {
    const at = pos(entry.node);
    const bounds = placementBounds(entry.node.kind === 'wall' ? entry.node.wall
      : entry.node.kind === 'object' && entry.node.object.kind === 'door' && at ? { ...at, size: entry.node.object.size } : undefined);
    if (at && !withinBounds(projectArenaPoint(at), bounds)) issue ||= `${label} · ${entry.node.name}: outside the playable layout.`;
  };
  const result = campaign.map((stage) => {
    const layout = expandScene(sceneRows(stage), library);
    issue ||= layout.issues[0] && `${stage.name} · ${layout.issues[0]}` || '';
    for (const entry of layout.leaves) {
      if (entry.node.kind !== 'wall' && entry.node.kind !== 'start') issue ||= `${stage.name} · ${entry.node.name}: this object belongs in a wave.`;
      if (entry.instance) linkedPoint(entry, stage.name);
    }
    return { ...stage, scene: undefined, walls: layout.leaves.flatMap(({ node }) => node.kind === 'wall' ? [node.wall] : []),
      waves: stage.waves.map((wave) => {
        const label = `${stage.name} · ${wave.name}`;
        const scene = expandScene(sceneRows(stage, wave), library);
        issue ||= scene.issues[0] && `${label} · ${scene.issues[0]}` || '';
        const zones: EncounterZone[] = [];
        const spawns: Spawn[] = [];
        const game: Gameplay = { objects: [], rules: [], scripts: library.scripts ?? [], objective: wave.goal === 'scripted' ? wave.objective : undefined };
        const linkedRuleSourceIDs = new Map<LogicRule, string>();
        for (const entry of scene.leaves) {
          const { node, instance } = entry;
          if (instance && node.kind === 'wall') issue ||= `${label} · ${node.name}: put wall templates in the stage layout.`;
          if (instance || node.kind === 'object') linkedPoint(entry, label);
          if (node.kind === 'zone') zones.push(node.zone);
          if (node.kind === 'spawn') spawns.push(node.spawn);
          if (node.kind === 'object') game.objects.push({ ...node.object, name: node.name });
          if (node.kind === 'rule') {
            const rule = { ...node.rule, name: node.name };
            game.rules.push(rule);
            if (instance) linkedRuleSourceIDs.set(rule, node.id);
          }
        }
        const tasks = wave.tasks ?? [];
        if (new Set(zones.map(({ id }) => id)).size !== zones.length || new Set(game.objects.map(({ id }) => id)).size !== game.objects.length
          || new Set(game.rules.map(({ id }) => id)).size !== game.rules.length) issue ||= `${label} · Scene references must be unique.`;
        if (wave.goal === 'scripted' && !wave.objective) issue ||= `${label} · Choose an objective controller.`;
        const gameplayIssue = validateGameplay(game, zones, tasks, linkedRuleSourceIDs);
        if (gameplayIssue) issue ||= `${label} · ${gameplayIssue}`;
        return { ...wave, scene: undefined, zones, spawns, gameplay: game.objects.length || game.rules.length || wave.goal === 'scripted' ? game : undefined };
      }),
    };
  });
  issue ||= validateCampaign(result, level);
  return { campaign: result, issue };
}

const dimension = (n: unknown, min = 12): n is number => typeof n === 'number' && n >= min && n <= 240;
const validZoneShape = (zone: Record<string, unknown>): boolean => {
  if (zone.shape === undefined || zone.shape === 'circle') return typeof zone.radius === 'number' && zone.radius >= 24 && zone.radius <= 120
    && zone.width === undefined && zone.height === undefined;
  return (zone.shape === 'rectangle' || zone.shape === 'ellipse') && zone.radius === undefined
    && dimension(zone.width, 48) && dimension(zone.height, 48);
};

function validSpawnOverride(spawn: Spawn, property: string, value: unknown): boolean {
  if (property === 'direction') return spawn.kind === 'train' && ['left', 'right', 'up', 'down'].includes(String(value));
  if (property === 'power') {
    return spawn.kind === 'powerup' && record(value) && key(value.label) && ['haste', 'slow', 'guard', 'heal'].includes(String(value.effect))
      && typeof value.duration === 'number' && value.duration >= (value.effect === 'heal' ? 0 : 0.5) && value.duration <= 120
      && typeof value.strength === 'number' && value.strength >= (value.effect === 'heal' || value.effect === 'guard' ? 0 : 10) && value.strength <= 90
      && (value.color === undefined || typeof value.color === 'string' && /^#[0-9a-f]{6}$/i.test(value.color));
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) return false;
  if (property === 'count') return Number.isInteger(value) && value >= 1 && value <= 30;
  if (property === 'every') return value >= 0.1 && value <= 300;
  if (property === 'speed') return spawn.kind === 'train' && value >= 50 && value <= 900;
  if (property === 'warning') return spawn.kind === 'train' && value >= 0 && value <= 10;
  return (property === 'at' || property === 'lifetime' && spawn.kind !== 'train') && value >= 0 && value <= 300;
}

function validObject(value: unknown, min: number, max: number): value is GameplayObject {
  if (!record(value) || !key(value.id) || !key(value.name) || !OBJECT_KINDS.includes(value.kind as GameplayObject['kind'])) return false;
  const physical = !['objective', 'controller'].includes(String(value.kind));
  const rectangular = ['plate', 'door', 'hazard'].includes(String(value.kind));
  return (physical ? point(value.point, min, max) : value.point === undefined)
    && (rectangular ? record(value.size) && dimension(value.size.width) && dimension(value.size.height) : value.size === undefined)
    && (value.active === undefined || typeof value.active === 'boolean')
    && (value.speed === undefined || value.kind === 'actor' && typeof value.speed === 'number' && value.speed >= 0 && value.speed <= 900)
    && (value.attachment === undefined || value.kind !== 'waypoint' && validAttachment(value.attachment));
}

export function checkScene(value: unknown, template: boolean, spawnValid: (value: unknown) => boolean): void {
  if (value === undefined && !template) return;
  if (!record(value) || !Array.isArray(value.nodes)) throw new Error('Invalid scene document.');
  const nodes = value.nodes as unknown[];
  const ids = new Map<string, Record<string, unknown>>();
  const layoutKeys = ['parents', 'names'];
  for (const name of layoutKeys) {
    const metadata = value[name];
    if (metadata !== undefined && (!record(metadata) || !Object.values(metadata).every(key))) throw new Error('Invalid scene metadata.');
  }
  if (value.order !== undefined && (!Array.isArray(value.order) || !value.order.every((id: unknown) => typeof id === 'string' && id.length > 0)
    || new Set(value.order).size !== value.order.length)) {
    throw new Error('Invalid scene order.');
  }
  for (const node of nodes) {
    if (!record(node) || !key(node.id) || ids.has(node.id) || !key(node.name) || (node.parent !== undefined && !key(node.parent))) {
      throw new Error('Scene nodes need unique IDs and names.');
    }
    ids.set(node.id, node);
    const min = template ? -1 : 0, max = 1;
    let valid = false;
    switch (node.kind) {
      case 'folder': valid = true; break;
      case 'wall': {
        const size = record(node.wall) ? node.wall.size : undefined;
        valid = template && point(node.wall, min, max) && (size === undefined
          || record(size) && Number.isInteger(size.width) && Number.isInteger(size.height)
            && dimension(size.width, 24) && dimension(size.height, 24));
        break;
      }
      case 'zone':
        valid = template && record(node.zone) && key(node.zone.id) && key(node.zone.name) && point(node.zone.point, min, max) && validZoneShape(node.zone); break;
      case 'spawn':
        valid = template && record(node.spawn) && point(node.spawn.point, min, max) && spawnValid({ ...node.spawn, point: { x: 0.5, y: 0.5 } })
          && (node.zone === undefined || validRef(node.zone)) && (node.taskLink === undefined || validRef(node.taskLink))
          && Number(node.zone !== undefined || Boolean(node.spawn.onZone)) + Number(node.taskLink !== undefined || Boolean(node.spawn.afterTask)) <= 1; break;
      case 'object': valid = validObject(node.object, min, max) && node.object.id === node.id; break;
      case 'rule': valid = ruleCost(node.rule) > 0 && (node.rule as LogicRule).id === node.id; break;
      case 'instance':
        valid = key(node.template) && point(node.point, min, max)
          && (node.bindings === undefined || record(node.bindings) && Object.keys(node.bindings).length <= 32
            && Object.values(node.bindings).every((ref) => validRef(ref) || validValue(ref)))
          && (node.overrides === undefined || Array.isArray(node.overrides) && node.overrides.length <= 4096
            && node.overrides.every((override: unknown) => record(override) && Array.isArray(override.path) && override.path.length > 0
              && override.path.length <= 16 && override.path.every(key) && record(override.values)));
        break;
    }
    if (!valid) throw new Error(`${node.name}: invalid scene node.`);
  }
  for (const node of ids.values()) {
    const chain = new Set([node.id]);
    const parentOf = (entry: Record<string, unknown>) => record(value.parents) && Object.hasOwn(value.parents, String(entry.id))
      ? value.parents[String(entry.id)] : entry.parent;
    for (let parent = parentOf(node); parent !== undefined;) {
      const group = ids.get(parent as string);
      if (group?.kind !== 'folder' || chain.has(parent) || chain.size > 32) throw new Error('Invalid or cyclic scene hierarchy.');
      chain.add(parent);
      parent = parentOf(group);
    }
  }
  if (record(value.parents)) for (const parent of Object.values(value.parents)) {
    if (ids.get(parent as string)?.kind !== 'folder') throw new Error('The scene parent must be a group.');
  }
}

export function checkLibrary(value: Record<string, unknown>, spawnValid: (value: unknown) => boolean): void {
  if (value.scripts !== undefined) {
    if (!Array.isArray(value.scripts)) throw new Error('Invalid script library.');
    const ids = new Set<string>();
    for (const script of value.scripts) {
      scriptCost(script);
      if (ids.has(script.id)) throw new Error('Duplicate script ID.');
      ids.add(script.id);
    }
  }
  if (value.templates === undefined) return;
  if (!Array.isArray(value.templates)) throw new Error('Invalid template library.');
  const byID = new Map<string, Template>();
  for (const template of value.templates) {
    if (!record(template) || !key(template.id) || byID.has(template.id) || !key(template.name)
      || (template.inputs !== undefined && (!record(template.inputs) || Object.keys(template.inputs).length > 32
        || !Object.entries(template.inputs).every(([name, kind]) => key(name) && INPUT_KINDS.includes(kind as InputKind))))) {
      throw new Error('Invalid or duplicate template.');
    }
    checkScene(template, true, spawnValid);
    byID.set(template.id, template as unknown as Template);
  }
  const depth = new Map<string, number>();
  const active = new Set<string>();
  function visit(id: string, level: number): number {
    if (active.has(id) || level > 16) throw new Error('Recursive or overly deep template.');
    const cached = depth.get(id);
    if (cached !== undefined) return cached;
    active.add(id);
    let longest = 1;
    for (const node of byID.get(id)?.nodes ?? []) if (node.kind === 'instance' && byID.has(node.template)) {
      longest = Math.max(longest, 1 + visit(node.template, level + 1));
    }
    active.delete(id);
    depth.set(id, longest);
    return longest;
  }
  for (const id of byID.keys()) if (visit(id, 1) > 16) throw new Error('Template depth exceeds 16.');
}
