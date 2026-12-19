import { centeredBounds, FIELD_HEIGHT, PADDING, projectArenaPoint, sweepWall, type Bounds, type Point, type Size } from './arena-geometry.ts';
import { SIMULATION_TICK } from './timing.ts';
import type { DebugDetail, DoorRequest } from './playtest-debug.ts';
import { EXPECTED, PROGRAM_BUDGET, referenceKey, ruleCost, scriptCost, validValue, type Attachment, type Binding,
  type Expression, type Handler, type InputKind, type Instruction, type LogicRule, type ObjectKind, type Ref,
  type ScriptAsset, type Signal, type Value } from './gameplay-program.ts';

export interface GameplayObject {
  id: string;
  kind: ObjectKind;
  name: string;
  point?: Point;
  size?: Size;
  active?: boolean;
  speed?: number;
  attachment?: Attachment;
}

export interface Gameplay {
  objects: GameplayObject[];
  rules: LogicRule[];
  scripts: ScriptAsset[];
  objective?: string;
}

interface SignalSample { event: Signal['event']; target?: string; name?: string }
interface Timer { remaining: number; expired: boolean }
interface ScriptState { values: Map<string, Value>; timers: Map<string, Timer>; started: boolean }
export interface GameplayView extends GameplayObject {
  location?: Point;
  bounds?: Bounds;
  enabled: boolean;
  pressed: boolean;
  open: boolean;
  desiredOpen: boolean;
  complete: boolean;
  velocity: Point;
}
type Command = { property: 'open' | 'enabled' | 'velocity' | 'complete' | 'damage'; target: string; value?: boolean | Point };
type Note = (message: string, detail?: DebugDetail) => void;
type Observation = {
  tick: () => number;
  record: (message: string, detail: DebugDetail) => number | undefined;
};
interface Context { self?: GameplayView; script?: ScriptAsset; state?: ScriptState; bindings?: Record<string, Binding> }
export const ACTOR_RADIUS = 13;
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max));
const intersects = (bounds: Bounds, point: Point, padding = 0) => point.x >= bounds.left - padding && point.x <= bounds.right + padding
  && point.y >= bounds.top - padding && point.y <= bounds.bottom + padding;
const blank = (): Context => ({});
const own = <T>(values: Record<string, T> | undefined, name: string): T | undefined =>
  values && Object.hasOwn(values, name) ? values[name] : undefined;

export function boundReference(ref: Ref, context: Pick<Context, 'bindings' | 'self'>, kinds: readonly InputKind[] = []): string {
  if (typeof ref !== 'string' && 'input' in ref) {
    const value = own(context.bindings, ref.input);
    if (typeof value === 'string' || typeof value === 'object') ref = value;
  }
  if (ref === '$self' && context.self && !kinds.includes('zone') && !kinds.includes('task')) return context.self.id;
  return referenceKey(ref);
}

export class GameplayRuntime {
  readonly entities = new Map<string, GameplayView>();
  private readonly scripts: Map<string, ScriptAsset>;
  private readonly states = new Map<string, ScriptState>();
  private readonly rising = new Map<string, boolean>();
  private readonly pressedBeforeMove = new Set<string>();
  private readonly contacts = new Set<string>();
  private readonly completedTasks = new Set<string>();
  private pending: Command[] = [];
  private cooldown = 0;
  private started = false;
  private budget = 0;
  private readonly game: Gameplay;
  private readonly width: number;
  private readonly observation?: Observation;
  private readonly doors?: {
    pending: Map<string, DoorRequest>;
    deferred: Map<string, DoorRequest>;
    checked: Set<string>;
  };

  constructor(game: Gameplay, width: number, completed: readonly string[] = [], observation?: Observation) {
    this.game = game;
    this.width = width;
    this.observation = observation;
    this.scripts = new Map(game.scripts.map((script) => [script.id, script]));
    if (observation) this.doors = { pending: new Map(), deferred: new Map(), checked: new Set() };
    for (const id of completed) this.completedTasks.add(id);
    for (const object of game.objects) {
      const location = object.point && projectArenaPoint(object.point, width);
      this.entities.set(object.id, { ...object, location, ...(location && object.size ? { bounds: centeredBounds(location, object.size) } : {}),
        open: true, desiredOpen: object.active === false, enabled: object.kind === 'door' || object.active !== false,
        pressed: false, complete: false, velocity: { x: 0, y: 0 } });
      const script = object.attachment && this.scripts.get(object.attachment.script);
      if (script) this.states.set(object.id, { values: new Map(Object.entries(script.state ?? {})), timers: new Map(), started: false });
    }
  }

  get complete(): boolean { return Boolean(this.game.objective && this.entities.get(this.game.objective)?.complete); }
  get objectiveName(): string | undefined { return this.game.objective ? this.entities.get(this.game.objective)?.name : undefined; }
  get walls(): Bounds[] {
    return [...this.entities.values()].flatMap((item) => item.kind === 'door' && !item.open && item.bounds ? [item.bounds] : []);
  }

  private doorNote(item: GameplayView, phase: Extract<DebugDetail, { kind: 'door' }>['phase'],
    request: DoorRequest, message: string): number | undefined {
    return this.observation?.record(`${item.name}: ${message}`, { kind: 'door', target: item.id, phase, request, open: item.open });
  }

  private consumeDoorRequest(item: GameplayView, desired: boolean): void {
    const doors = this.doors;
    const request = doors?.pending.get(item.id);
    if (!doors || !request) return;
    doors.pending.delete(item.id);
    if (desired === item.desiredOpen) {
      this.doorNote(item, 'no-op', request, `${desired ? 'open' : 'close'} already requested`);
      return;
    }
    const previous = doors.deferred.get(item.id);
    doors.deferred.delete(item.id);
    if (previous) this.doorNote(item, 'superseded', previous, 'request superseded');
    if (item.open === desired) this.doorNote(item, 'satisfied', request, `already ${desired ? 'open' : 'closed'}`);
    else doors.deferred.set(item.id, request);
  }

  retire(reason: string): void {
    if (!this.doors) return;
    for (const requests of [this.doors.pending, this.doors.deferred]) {
      for (const [id, request] of requests) this.doorNote(this.entities.get(id)!, 'cancelled', request, `request cancelled · ${reason}`);
      requests.clear();
    }
  }

  get hasSampled(): boolean { return this.started; }

  inspect(offset: number, limit: number, ended = false) {
    const items = [];
    let index = 0;
    for (const item of this.entities.values()) {
      if (index++ < offset) continue;
      if (items.length === limit) break;
      const state = this.states.get(item.id);
      const script = item.attachment && this.scripts.get(item.attachment.script);
      const timers = (script?.timers ?? []).map((name) => {
        const timer = state?.timers.get(name);
        return { name, remaining: timer ? Math.max(0, timer.remaining) : undefined,
          status: !timer ? 'unarmed' : timer.expired ? 'expired' : ended ? 'stopped' : item.enabled ? 'running' : 'frozen' };
      });
      items.push({
        id: item.id, name: item.name, kind: item.kind, enabled: item.enabled,
        x: item.location?.x, y: item.location?.y, vx: item.velocity.x, vy: item.velocity.y,
        open: item.open, desiredOpen: item.desiredOpen, checked: this.doors?.checked.has(item.id) ?? false,
        queued: this.doors?.pending.get(item.id)?.open, pressed: item.pressed, touching: this.contacts.has(item.id),
        complete: item.complete, selectedObjective: item.id === this.game.objective, timers,
      });
    }
    return { items, total: this.entities.size, sampled: this.started };
  }

  beforeMove(dt: number, player: Point, radius: number, walls: readonly Bounds[], note: Note): void {
    this.cooldown = Math.max(0, this.cooldown - dt);
    for (const { property, target, value } of this.pending) {
      const item = this.entities.get(target)!;
      if (property === 'open') {
        this.consumeDoorRequest(item, value === true);
        item.desiredOpen = value === true;
      }
      if (property === 'enabled' && item.enabled !== value) {
        item.enabled = value === true;
        item.velocity = { x: 0, y: 0 };
        note(`${item.name} ${item.enabled ? 'enabled' : 'disabled'}`);
      }
      if (property === 'velocity' && item.enabled && value && typeof value === 'object') item.velocity = value;
    }
    this.pending = [];
    const actors = [...this.entities.values()].filter((item) => item.kind === 'actor' && item.enabled && item.location);
    for (const item of this.entities.values()) {
      if (item.kind === 'door' && item.bounds) {
        this.doors?.checked.add(item.id);
        const before = item.open;
        if (item.desiredOpen) item.open = true;
        else if (item.open && !intersects(item.bounds, player, radius)
          && !actors.some((actor) => intersects(item.bounds!, actor.location!, ACTOR_RADIUS))) item.open = false;
        if (before !== item.open) {
          const request = this.doors?.deferred.get(item.id);
          this.doors?.deferred.delete(item.id);
          note(`${item.name} ${item.open ? 'opened' : 'closed'}`,
            this.doors && { kind: 'door', target: item.id, phase: 'changed', open: item.open, request });
        }
      }
      if (!this.started && item.kind === 'plate' && item.bounds && intersects(item.bounds, player)) this.pressedBeforeMove.add(item.id);
    }
    const blockers = [...walls, ...this.walls];
    for (const actor of actors) {
      const point = actor.location!;
      let x = clamp(point.x + actor.velocity.x * dt, PADDING.x + ACTOR_RADIUS, this.width - PADDING.x - ACTOR_RADIUS);
      for (const wall of blockers) x = sweepWall(wall, 'x', point.x, point.y, x, ACTOR_RADIUS);
      let y = clamp(point.y + actor.velocity.y * dt, PADDING.y + ACTOR_RADIUS, FIELD_HEIGHT - PADDING.y - ACTOR_RADIUS);
      for (const wall of blockers) y = sweepWall(wall, 'y', point.y, x, y, ACTOR_RADIUS);
      actor.location = { x, y };
    }
  }

  sample(dt: number, player: Point, radius: number, zoneEntries: readonly string[], zonesEntered: ReadonlySet<string>,
    zonesInside: ReadonlySet<string>, newTask: string | undefined, legacyHurt: boolean, note: Note): boolean {
    const signals: SignalSample[] = this.started ? [] : [{ event: 'start' }];
    this.started = true;
    for (const id of zoneEntries) signals.push({ event: 'entered', target: id });
    if (newTask !== undefined) {
      this.completedTasks.add(newTask);
      signals.push({ event: 'task', target: newTask });
    }
    const touching = new Set<string>();
    let hazard = false;
    for (const item of this.entities.values()) {
      if (!item.enabled) continue;
      if (item.kind === 'hazard' && item.bounds && intersects(item.bounds, player)) hazard = true;
      if (item.kind === 'plate' && !item.pressed && item.bounds
        && (this.pressedBeforeMove.has(item.id) || intersects(item.bounds, player))) {
        item.pressed = true;
        signals.push({ event: 'pressed', target: item.id });
        note(`${item.name} pressed`, this.doors && { kind: 'plate', target: item.id });
      }
      if (item.kind === 'actor' && item.location && Math.hypot(item.location.x - player.x, item.location.y - player.y) <= radius + ACTOR_RADIUS) {
        touching.add(item.id);
        if (!this.contacts.has(item.id)) signals.push({ event: 'contact', target: item.id });
      }
    }
    for (const id of touching) this.contacts.add(id);
    for (const id of this.contacts) if (!touching.has(id)) this.contacts.delete(id);
    const states = new Map([...this.states].map(([id, state]) => [id, {
      values: new Map(state.values), timers: new Map([...state.timers].map(([name, timer]) => [name, { ...timer }])), started: state.started,
    }]));
    const timerSnapshot = new Map<string, Set<string>>();
    for (const [id, state] of states) {
      if (!this.entities.get(id)!.enabled) continue;
      const expired = new Set<string>();
      for (const [name, timer] of state.timers) {
        timer.remaining -= dt;
        if (!timer.expired && timer.remaining <= 1e-9) {
          timer.expired = true;
          signals.push({ event: 'timer', target: id, name });
        }
        if (timer.expired) expired.add(name);
      }
      timerSnapshot.set(id, expired);
    }
    signals.push({ event: 'tick' });
    this.budget = PROGRAM_BUDGET;
    const edges = new Map(this.rising);
    const commands: Command[] = [];
    const number = (value: Value): number => {
      if (typeof value !== 'number') throw new Error('Expected a number.');
      return value;
    };
    const bool = (value: Value): boolean => {
      if (typeof value !== 'boolean') throw new Error('Expected true or false.');
      return value;
    };
    const evaluate = (expr: Expression, context: Context): Value => {
      this.spend();
      if (typeof expr !== 'object') return expr;
      const target = 'target' in expr && expr.target !== undefined ? boundReference(expr.target, context, EXPECTED[expr.op]) : context.self?.id;
      const entity = target === undefined ? undefined : this.entities.get(target);
      const ev = (value: Expression) => evaluate(value, context);
      switch (expr.op) {
        case 'state': return context.state!.values.get(expr.name)!;
        case 'number': return number(own(context.bindings, expr.name) as Value);
        case 'boolean': return bool(own(context.bindings, expr.name) as Value);
        case 'pressed': return entity!.pressed;
        case 'open': return entity!.open;
        case 'enabled': return entity!.enabled;
        case 'complete': return entity!.complete;
        case 'entered': return zonesEntered.has(target!);
        case 'inside': return zonesInside.has(target!);
        case 'task': return this.completedTasks.has(target!);
        case 'contact': return touching.has(target!);
        case 'timer': return timerSnapshot.get(target!)?.has(expr.name) ?? false;
        case 'and': return expr.args.every((arg) => bool(ev(arg)));
        case 'or': return expr.args.some((arg) => bool(ev(arg)));
        case 'not': return !bool(ev(expr.value));
        case 'eq': return ev(expr.left) === ev(expr.right);
        case 'lt': return number(ev(expr.left)) < number(ev(expr.right));
        case 'lte': return number(ev(expr.left)) <= number(ev(expr.right));
        case 'gt': return number(ev(expr.left)) > number(ev(expr.right));
        case 'gte': return number(ev(expr.left)) >= number(ev(expr.right));
        default: {
          const a = number(ev(expr.left));
          const b = number(ev(expr.right));
          const result = expr.op === 'add' ? a + b : expr.op === 'subtract' ? a - b : expr.op === 'multiply' ? a * b : a / b;
          if (!validValue(result)) throw new Error('Arithmetic exceeded the supported range.');
          return result;
        }
      }
    };
    const execute = (instructions: Instruction[], context: Context): void => {
      for (const instruction of instructions) {
        this.spend();
        const ev = (value: Expression) => evaluate(value, context);
        const movesToPlayer = instruction.do === 'move' && instruction.target === 'player';
        const target = 'target' in instruction && !movesToPlayer ? boundReference(instruction.target, context) : context.self?.id;
        switch (instruction.do) {
          case 'if': execute(bool(ev(instruction.when)) ? instruction.then : instruction.else ?? [], context); break;
          case 'set': case 'add': {
            const previous = context.state!.values.get(instruction.name)!;
            const next = instruction.do === 'add' ? number(previous) + number(ev(instruction.value)) : ev(instruction.value);
            if (!validValue(next) || typeof next !== typeof previous) throw new Error('State assignment has the wrong type or range.');
            context.state!.values.set(instruction.name, next);
            break;
          }
          case 'timer': {
            const seconds = number(ev(instruction.seconds));
            if (seconds < 0 || seconds > 300) throw new Error('Timer duration must be between 0 and 300 seconds.');
            context.state!.timers.set(instruction.name, { remaining: Math.max(seconds, SIMULATION_TICK), expired: false });
            break;
          }
          case 'open': case 'enable':
            commands.push({ property: instruction.do === 'open' ? 'open' : 'enabled', target: target!, value: bool(ev(instruction.value)) });
            break;
          case 'complete': commands.push({ property: 'complete', target: target! }); break;
          case 'damage': if (touching.has(context.self!.id)) commands.push({ property: 'damage', target: context.self!.id }); break;
          case 'stop': commands.push({ property: 'velocity', target: context.self!.id, value: { x: 0, y: 0 } }); break;
          case 'move': case 'direction': {
            const self = context.self!;
            const to = instruction.do === 'direction' ? undefined : instruction.target === 'player' ? player : this.entities.get(target!)?.location;
            if (instruction.do === 'move' && !to) throw new Error('Movement target has no position.');
            const direction = instruction.do === 'direction' ? { x: number(ev(instruction.x)), y: number(ev(instruction.y)) }
              : { x: to!.x - self.location!.x, y: to!.y - self.location!.y };
            const requested = number(ev(instruction.speed));
            if (requested < 0 || requested > 900) throw new Error('Movement speed must be between 0 and 900.');
            const distance = Math.hypot(direction.x, direction.y);
            const speed = Math.min(requested, self.speed ?? 900) * (instruction.do === 'move' && instruction.away ? -1 : 1);
            const scale = distance ? speed / distance : 0;
            commands.push({ property: 'velocity', target: self.id, value: { x: direction.x * scale, y: direction.y * scale } });
            break;
          }
        }
      }
    };
    const matching = (sample: SignalSample, on: Signal, context: Context) => {
      this.spend();
      if (sample.event !== on.event || sample.name !== on.name) return false;
      const target = on.target === undefined ? (on.event === 'timer' || on.event === 'contact' ? context.self?.id : undefined)
        : boundReference(on.target, context, EXPECTED[on.event]);
      return target === undefined || sample.target === target;
    };
    const dispatch = (handler: Handler, context: Context, events: readonly SignalSample[] = signals) => {
      for (const signal of events) {
        if (matching(signal, handler.on, context) && (handler.when === undefined || bool(evaluate(handler.when, context)))) execute(handler.actions, context);
      }
    };
    for (const rule of this.game.rules) {
      try {
        if (rule.on) dispatch({ ...rule, on: rule.on }, blank());
        else {
          const active = bool(evaluate(rule.when!, blank()));
          if (active && !edges.get(rule.id)) execute(rule.actions, blank());
          edges.set(rule.id, active);
        }
      } catch (error) { throw new Error(`${rule.name}: ${(error as Error).message}`); }
    }
    for (const self of this.entities.values()) {
      const attachment = self.attachment;
      if (!self.enabled || !attachment) continue;
      const script = this.scripts.get(attachment.script)!;
      const state = states.get(self.id)!;
      const context = { self, script, state, bindings: attachment.bindings };
      const events: readonly SignalSample[] = !state.started && signals[0]?.event !== 'start' ? [{ event: 'start' }, ...signals] : signals;
      state.started = true;
      for (const [index, handler] of script.handlers.entries()) {
        try { dispatch(handler, context, events); }
        catch (error) { throw new Error(`${script.name} on ${self.name} [${self.id}], handler ${index + 1}: ${(error as Error).message}`); }
      }
    }
    for (const [id, state] of states) this.states.set(id, state);
    for (const [id, value] of edges) this.rising.set(id, value);
    const last = new Map<string, Command>();
    let hurt = hazard;
    for (const command of commands) {
      if (command.property === 'damage') hurt = true;
      else if (command.property === 'complete') {
        const item = this.entities.get(command.target)!;
        if (!item.complete) note(`Objective complete: ${item.name}`);
        item.complete = true;
      } else last.set(JSON.stringify([command.target, command.property]), command);
    }
    this.pending = [...last.values()];
    if (this.doors && this.observation) {
      for (const command of this.pending) {
        if (command.property !== 'open') continue;
        const request = { tick: this.observation.tick(), open: command.value === true };
        const id = this.doorNote(this.entities.get(command.target)!, 'queued', request, `queued ${request.open ? 'open' : 'close'}`);
        this.doors.pending.set(command.target, { ...request, id });
      }
    }
    if (hurt && !legacyHurt && !this.cooldown) { this.cooldown = 0.75; return true; }
    return false;
  }

  private spend(): void {
    if (--this.budget < 0) throw new Error('Gameplay instruction budget exceeded.');
  }
}

export function validateGameplay(game: Gameplay, zones: readonly { id: string }[], tasks: readonly { id: string }[],
  linkedRuleSourceIDs?: ReadonlyMap<LogicRule, string>): string {
  const index = new Map(game.objects.map((item) => [item.id, item]));
  const scripts = new Map(game.scripts.map((script) => [script.id, script]));
  const kindAt = (ref: string, kinds: readonly InputKind[]) => kinds.some((kind) => kind === 'task' ? tasks.some(({ id }) => id === ref)
    : kind === 'zone' ? zones.some(({ id }) => id === ref) : index.get(ref)?.kind === kind);
  const endpoint = (value: Ref, kinds: readonly InputKind[], context: Context): string => {
    const id = boundReference(value, context, kinds);
    if (!kindAt(id, kinds)) throw new Error(`“${id}” needs a ${kinds.join(' or ')} target.`);
    return id;
  };
  function expression(expr: Expression, context: Context): 'number' | 'boolean' {
    if (typeof expr !== 'object') return typeof expr as 'number' | 'boolean';
    const typed = (expr: Expression, kind: 'number' | 'boolean') => {
      if (expression(expr, context) !== kind) throw new Error(`Expected a ${kind} expression.`);
    };
    switch (expr.op) {
      case 'state': {
        const value = own(context.script?.state, expr.name);
        if (value === undefined) throw new Error(`Unknown variable “${expr.name}”.`);
        return typeof value as 'number' | 'boolean';
      }
      case 'number': case 'boolean':
        if (own(context.script?.inputs, expr.name) !== expr.op) throw new Error(`Unknown ${expr.op} input “${expr.name}”.`);
        return expr.op;
      case 'not': typed(expr.value, 'boolean'); return 'boolean';
      case 'and': case 'or': for (const arg of expr.args) typed(arg, 'boolean'); return 'boolean';
      case 'timer': timerOwner(expr.target, expr.name, context); return 'boolean';
      case 'eq':
        if (expression(expr.left, context) !== expression(expr.right, context)) throw new Error('Equality compares two values of the same type.');
        return 'boolean';
      case 'lt': case 'lte': case 'gt': case 'gte': case 'add': case 'subtract': case 'multiply': case 'divide':
        typed(expr.left, 'number'); typed(expr.right, 'number');
        return ['add', 'subtract', 'multiply', 'divide'].includes(expr.op) ? 'number' : 'boolean';
      default: endpoint(expr.target, EXPECTED[expr.op], context); return 'boolean';
    }
  }
  function timerOwner(target: Ref | undefined, name: string, context: Context): void {
    const owner = target === undefined ? context.self : index.get(boundReference(target, context));
    if (!owner?.attachment || !scripts.get(owner.attachment.script)?.timers?.includes(name)) throw new Error(`Unknown timer “${name}”.`);
  }
  function verify(on: Signal | undefined, when: Expression | undefined, actions: Instruction[], context: Context): void {
    if (on?.event === 'timer') timerOwner(on.target, on.name!, context);
    else if (on?.target !== undefined) endpoint(on.target, EXPECTED[on.event], context);
    if (when !== undefined && expression(when, context) !== 'boolean') throw new Error('Condition must evaluate to true or false.');
    for (const action of actions) {
      switch (action.do) {
        case 'if': verify(undefined, action.when, action.then, context); verify(undefined, undefined, action.else ?? [], context); break;
        case 'open': case 'enable':
          endpoint(action.target, action.do === 'open' ? EXPECTED.open : EXPECTED.enabled, context);
          if (expression(action.value, context) !== 'boolean') throw new Error('Action value must be true or false.');
          break;
        case 'complete': endpoint(action.target, EXPECTED.complete, context); break;
        case 'set': case 'add': {
          const value = own(context.script?.state, action.name);
          if (value === undefined || (action.do === 'add' && typeof value !== 'number')
            || expression(action.value, context) !== typeof value) throw new Error(`Invalid assignment to “${action.name}”.`);
          break;
        }
        case 'timer':
          timerOwner(undefined, action.name, context);
          if (expression(action.seconds, context) !== 'number') throw new Error('Timer duration must be numeric.');
          break;
        case 'move': case 'direction': case 'stop': case 'damage':
          if (context.self?.kind !== 'actor') throw new Error('This action requires an actor attachment.');
          if (action.do === 'move' && action.target !== 'player') endpoint(action.target, EXPECTED.move, context);
          if ((action.do === 'move' || action.do === 'direction') && expression(action.speed, context) !== 'number') throw new Error('Speed must be numeric.');
          if (action.do === 'direction' && (expression(action.x, context) !== 'number' || expression(action.y, context) !== 'number')) {
            throw new Error('Direction must be numeric.');
          }
          break;
      }
    }
  }
  let cost = 0;
  try {
    if (game.objective !== undefined) endpoint(game.objective, ['objective'], blank());
    for (const rule of game.rules) {
      try {
        // Scene expansion qualifies runtime IDs. Only the authored ID has the source key limit.
        const sourceID = linkedRuleSourceIDs?.get(rule);
        cost += ruleCost(sourceID === undefined ? rule : { ...rule, id: sourceID });
        verify(rule.on, rule.when, rule.actions, blank());
      }
      catch (error) { throw new Error(`${rule.name}: ${(error as Error).message}`); }
    }
    for (const object of game.objects) {
      const attachment = object.attachment;
      if (!attachment) continue;
      try {
        const script = scripts.get(attachment.script);
        if (!script) throw new Error('Missing script.');
        cost += scriptCost(script);
        const context = { self: object as GameplayView, script, bindings: attachment.bindings };
        for (const [input, kind] of Object.entries(script.inputs ?? {})) {
          const binding = own(attachment.bindings, input);
          if (kind === 'number' || kind === 'boolean') {
            if (typeof binding !== kind) throw new Error(`Input “${input}” needs a ${kind} binding.`);
          } else {
            if (binding === undefined || typeof binding === 'number' || typeof binding === 'boolean') throw new Error(`Input “${input}” is unbound.`);
            endpoint(binding, [kind], context);
          }
        }
        for (const handler of script.handlers) verify(handler.on, handler.when, handler.actions, context);
      } catch (error) { throw new Error(`${object.name} [${object.id}]: ${(error as Error).message}`); }
    }
    const eventCeiling = 3 + zones.length + game.objects.reduce((limit, object) => limit + Number(object.kind === 'plate' || object.kind === 'actor')
      + (object.attachment ? scripts.get(object.attachment.script)?.timers?.length ?? 0 : 0), 0);
    if (cost * eventCeiling > PROGRAM_BUDGET) throw new Error('This wave may exceed the gameplay instruction budget.');
  } catch (error) { return (error as Error).message; }
  return '';
}
