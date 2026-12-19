export type Value = number | boolean;
export type ObjectKind = 'plate' | 'door' | 'hazard' | 'actor' | 'objective' | 'controller' | 'waypoint';
export type SignalKind = 'start' | 'tick' | 'pressed' | 'entered' | 'task' | 'contact' | 'timer';
export type Ref = string | { path: string[]; scope?: 'owner' } | { input: string; scope?: 'owner' };
export type Binding = Ref | Value;
export type Expression = Value
  | { op: 'state' | 'number' | 'boolean'; name: string }
  | { op: 'pressed' | 'open' | 'enabled' | 'entered' | 'inside' | 'task' | 'complete' | 'contact'; target: Ref }
  | { op: 'timer'; name: string; target?: Ref }
  | { op: 'and' | 'or'; args: Expression[] }
  | { op: 'not'; value: Expression }
  | { op: 'eq' | 'lt' | 'lte' | 'gt' | 'gte' | 'add' | 'subtract' | 'multiply' | 'divide'; left: Expression; right: Expression };
export type Instruction =
  | { do: 'if'; when: Expression; then: Instruction[]; else?: Instruction[] }
  | { do: 'set' | 'add'; name: string; value: Expression }
  | { do: 'timer'; name: string; seconds: Expression }
  | { do: 'open' | 'enable'; target: Ref; value: Expression }
  | { do: 'complete'; target: Ref }
  | { do: 'move'; target: Ref | 'player'; speed: Expression; away?: boolean }
  | { do: 'direction'; x: Expression; y: Expression; speed: Expression }
  | { do: 'stop' | 'damage' };

export interface Signal {
  event: SignalKind;
  target?: Ref;
  name?: string;
}
export interface Handler {
  on: Signal;
  when?: Expression;
  actions: Instruction[];
}
export interface LogicRule {
  id: string;
  name: string;
  on?: Signal;
  when?: Expression;
  actions: Instruction[];
}
export type InputKind = ObjectKind | 'zone' | 'task' | 'number' | 'boolean';
export interface ScriptAsset {
  id: string;
  name: string;
  version: 1;
  inputs?: Record<string, InputKind>;
  state?: Record<string, Value>;
  timers?: string[];
  handlers: Handler[];
}
export interface Attachment {
  script: string;
  bindings: Record<string, Binding>;
}

export const OBJECT_KINDS: readonly ObjectKind[] = ['plate', 'door', 'hazard', 'actor', 'objective', 'controller', 'waypoint'];
export const INPUT_KINDS: readonly InputKind[] = [...OBJECT_KINDS, 'zone', 'task', 'number', 'boolean'];
const signals: readonly SignalKind[] = ['start', 'tick', 'pressed', 'entered', 'task', 'contact', 'timer'];
const predicates = ['pressed', 'open', 'enabled', 'entered', 'inside', 'task', 'complete', 'contact'];
const binary = ['eq', 'lt', 'lte', 'gt', 'gte', 'add', 'subtract', 'multiply', 'divide'];
export const PROGRAM_BUDGET = 16_384;

export const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
export const key = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0 && value.length <= 64;
export const validValue = (value: unknown): value is Value => typeof value === 'boolean'
  || (typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 1_000_000);

export function validRef(value: unknown): value is Ref {
  if (typeof value === 'string') return value.length > 0 && value.length <= 4096;
  return record(value) && (value.scope === undefined || value.scope === 'owner') && (key(value.input) && value.path === undefined ||
    value.input === undefined && Array.isArray(value.path) && value.path.length > 0 && value.path.length <= 17 && value.path.every(key));
}

export function validAttachment(value: unknown): value is Attachment {
  return record(value) && key(value.script) && record(value.bindings)
    && Object.keys(value.bindings).length <= 32
    && Object.entries(value.bindings).every(([name, binding]) => key(name) && (validRef(binding) || validValue(binding)));
}

class ProgramCheck {
  cost = 0;
  check(depth: number): boolean { return depth <= 12 && ++this.cost <= PROGRAM_BUDGET; }

  expression(value: unknown, depth = 0): boolean {
    if (!this.check(depth)) return false;
    if (validValue(value)) return true;
    if (!record(value) || typeof value.op !== 'string') return false;
    const isExpr = (child: unknown) => this.expression(child, depth + 1);
    if (['state', 'number', 'boolean'].includes(value.op)) return key(value.name);
    if (predicates.includes(value.op)) return validRef(value.target);
    if (value.op === 'timer') return key(value.name) && (value.target === undefined || validRef(value.target));
    if (value.op === 'not') return isExpr(value.value);
    if (value.op === 'and' || value.op === 'or') return Array.isArray(value.args) && value.args.length > 0 && value.args.length <= 32 && value.args.every(isExpr);
    return binary.includes(value.op) && isExpr(value.left) && isExpr(value.right);
  }

  instructions(value: unknown, depth = 0): boolean {
    return Array.isArray(value) && value.length <= 64 && value.every((item: unknown) => {
      if (!this.check(depth) || !record(item)) return false;
      const expr = (child: unknown) => this.expression(child, depth + 1);
      switch (item.do) {
        case 'if': return expr(item.when) && this.instructions(item.then, depth + 1)
          && (item.else === undefined || this.instructions(item.else, depth + 1));
        case 'set': case 'add': return key(item.name) && expr(item.value);
        case 'timer': return key(item.name) && expr(item.seconds);
        case 'open': case 'enable': return validRef(item.target) && expr(item.value);
        case 'complete': return validRef(item.target);
        case 'move': return validRef(item.target) && expr(item.speed) && (item.away === undefined || typeof item.away === 'boolean');
        case 'direction': return expr(item.x) && expr(item.y) && expr(item.speed);
        case 'stop': case 'damage': return true;
        default: return false;
      }
    });
  }
}

function validSignal(value: unknown): value is Signal {
  if (!record(value) || !signals.includes(value.event as SignalKind)) return false;
  if (value.event === 'start' || value.event === 'tick') return value.target === undefined && value.name === undefined;
  if (value.event === 'timer') return key(value.name) && (value.target === undefined || validRef(value.target));
  return value.name === undefined && (value.target === undefined ? value.event === 'contact' : validRef(value.target));
}

export function ruleCost(value: unknown): number {
  const check = new ProgramCheck();
  if (!record(value) || !key(value.id) || !key(value.name)
    || (value.on === undefined ? value.when === undefined : !validSignal(value.on))
    || (value.when !== undefined && !check.expression(value.when))
    || !check.instructions(value.actions)) throw new Error('Invalid rule event, condition, or action list.');
  return 1 + check.cost;
}

export function scriptCost(value: unknown): number {
  const check = new ProgramCheck();
  if (!record(value) || !key(value.id) || !key(value.name) || value.version !== 1
    || (value.inputs !== undefined && (!record(value.inputs) || Object.keys(value.inputs).length > 32
      || !Object.entries(value.inputs).every(([name, kind]) => key(name) && INPUT_KINDS.includes(kind as InputKind))))
    || (value.state !== undefined && (!record(value.state) || Object.keys(value.state).length > 32
      || !Object.entries(value.state).every(([name, initial]) => key(name) && validValue(initial))))
    || (value.timers !== undefined && (!Array.isArray(value.timers) || value.timers.length > 16
      || !value.timers.every(key) || new Set(value.timers).size !== value.timers.length))
    || !Array.isArray(value.handlers) || value.handlers.length > 32
    || !value.handlers.every((handler: unknown) => record(handler) && validSignal(handler.on)
      && (handler.when === undefined || check.expression(handler.when)) && check.instructions(handler.actions))) {
    throw new Error('Invalid script version, inputs, state, timers, or handlers.');
  }
  return value.handlers.length + check.cost;
}

export function referenceKey(ref: Ref): string {
  if (typeof ref === 'string') return ref;
  if ('path' in ref) return ref.path.length === 1 ? ref.path[0] : JSON.stringify(ref.path);
  throw new Error(`Unbound input “${ref.input}”.`);
}

export const EXPECTED: Record<string, readonly InputKind[]> = {
  pressed: ['plate'], open: ['door'], enabled: ['actor', 'hazard'], entered: ['zone'], inside: ['zone'],
  task: ['task'], complete: ['objective'], contact: ['actor'], move: ['waypoint', 'actor', 'plate', 'door', 'hazard'],
};
