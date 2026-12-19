import type { EncounterZone, MiniTask, Spawn, Wave } from './campaign.ts';

export interface EncounterPattern {
  id: string;
  name: string;
  events: Spawn[];
  triggers: Pick<MiniTask, 'id' | 'name' | 'kind'>[];
  zoneTriggers?: Pick<EncounterZone, 'id' | 'name'>[];
}

function cloneCue(event: Spawn): Spawn {
  const { x, y } = event.point;
  return { ...structuredClone(event), point: { x, y } };
}

export function capturePattern(id: string, name: string, events: Spawn[], tasks: readonly MiniTask[],
  zones: readonly EncounterZone[] = []): EncounterPattern {
  if (!events.length) throw new Error('Check at least one event to save a pattern.');
  const outside = events.findIndex(({ point: { x, y } }) => !(x >= 0 && x <= 1 && y >= 0 && y <= 1));
  if (outside !== -1) throw new Error(`Selected event ${outside + 1} is outside the arena. Move it before saving the pattern.`);
  const triggerIds = new Set(events.flatMap(({ afterTask }) => afterTask === undefined ? [] : [afterTask]));
  const triggers = tasks.filter((task) => triggerIds.has(task.id))
    .map(({ id, name, kind }) => ({ id, name, kind }));
  if (triggers.length !== triggerIds.size) throw new Error('Replace the missing task trigger before saving this pattern.');
  const zoneIds = new Set(events.flatMap(({ onZone }) => onZone === undefined ? [] : [onZone]));
  const zoneTriggers = zones.filter((zone) => zoneIds.has(zone.id)).map(({ id, name }) => ({ id, name }));
  if (zoneTriggers.length !== zoneIds.size) throw new Error('Replace the missing zone trigger before saving this pattern.');
  return { id, name, events: events.map(cloneCue), triggers, ...(zoneTriggers.length ? { zoneTriggers } : {}) };
}

export function shiftedDelays(events: readonly Pick<Spawn, 'at'>[], offset: number): number[] {
  if (!Number.isFinite(offset)) throw new Error('Enter a timing offset in seconds.');
  return events.map(({ at }) => {
    // Keep equal authored delays equal in the queue when the decimals fit in safe integers.
    const scale = 10 ** Math.max(0, decimalPlaces(at), decimalPlaces(offset));
    const delay = Number.isSafeInteger(Math.ceil((at + Math.abs(offset)) * scale))
      ? (Math.round(at * scale) + Math.round(offset * scale)) / scale
      : at + offset;
    if (delay < 0 || delay > 300) throw new Error('Every first spawn delay must stay between 0 and 300 seconds.');
    return delay;
  });
}

function decimalPlaces(seconds: number): number {
  const [digits, exponent = '0'] = String(seconds).split('e');
  return (digits.split('.')[1]?.length ?? 0) - Number(exponent);
}

export function instantiatePattern(pattern: EncounterPattern, wave: Wave, mapping: ReadonlyMap<string, string>, offset: number,
  zoneMapping?: ReadonlyMap<string, string>): Spawn[] {
  const taskIds = new Set(wave.tasks?.map(({ id }) => id));
  const zoneIds = new Set(wave.zones?.map(({ id }) => id));
  const delays = shiftedDelays(pattern.events, offset);
  return pattern.events.map((source, index) => {
    const event = cloneCue(source);
    event.at = delays[index];
    if (event.afterTask !== undefined) {
      const destination = mapping.get(event.afterTask);
      if (destination === undefined || !taskIds.has(destination)) throw new Error('Choose a destination task for each pattern trigger.');
      event.afterTask = destination;
    }
    if (event.onZone !== undefined) {
      const destination = zoneMapping?.get(event.onZone);
      if (destination === undefined || !zoneIds.has(destination)) throw new Error('Choose a destination zone for each pattern zone trigger.');
      event.onZone = destination;
    }
    return event;
  });
}
