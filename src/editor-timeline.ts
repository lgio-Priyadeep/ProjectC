import { POWER_NAMES, type Spawn, type Wave } from './game/campaign.ts';
import { shiftedDelays } from './game/encounter-pattern.ts';

export function eventName(spawn: Spawn): string {
  if (spawn.kind === 'powerup') return spawn.power.label || POWER_NAMES[spawn.power.effect];
  if (spawn.kind === 'train') return `Train ${{ up: '↑', down: '↓', left: '←', right: '→' }[spawn.direction]}`;
  if (spawn.kind === 'deadly') return 'Deadly fruit';
  if (spawn.kind === 'rotten') return 'Rotten fruit';
  return spawn.kind[0].toUpperCase() + spawn.kind.slice(1);
}

export function renderTimeline(
  container: HTMLElement,
  wave: Wave,
  selection: string,
  scale: string,
  checked: ReadonlySet<number>,
  checkEvent: (index: number, included: boolean) => void,
  choose: (index: number) => void,
  retime: (index: number, at: number) => void,
): void {
  if (!wave.spawns.length) {
    container.textContent = 'Place a pickup, train, or power-up to add its first event.';
    return;
  }

  const latest = Math.max(...wave.spawns.map((event) => event.at + ((event.count ?? 1) - 1) * (event.every ?? 1)));
  const extent = scale === 'auto' ? Math.max(10, Math.min(300, Math.ceil(latest / 5) * 5)) : Number(scale);
  const ruler = document.createElement('div');
  ruler.className = 'timeline-ruler';
  for (let step = 0; step <= 4; step++) {
    const label = document.createElement('span');
    label.textContent = `${Number((extent * step / 4).toFixed(1))}s`;
    ruler.append(label);
  }
  const rows = wave.spawns.map((spawn, index) => ({ spawn, index })).sort((a, b) => a.spawn.at - b.spawn.at);
  const elements = rows.map(({ spawn, index }) => {
    const row = document.createElement('div');
    row.className = 'timeline-row';
    if (selection === `spawn-${index}`) row.classList.add('timeline-picked');
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'timeline-check';
    checkbox.id = `timeline-check-${index}`;
    checkbox.checked = checked.has(index);
    checkbox.setAttribute('aria-label', `Include ${eventName(spawn)}, event ${index + 1}, in group`);
    checkbox.onchange = () => checkEvent(index, checkbox.checked);
    const label = document.createElement('button');
    label.type = 'button';
    label.textContent = eventName(spawn);
    label.onclick = () => choose(index);
    const origin = document.createElement('span');
    origin.textContent = spawn.onZone
      ? `Enter ${wave.zones?.find(({ id }) => id === spawn.onZone)?.name ?? 'missing zone'}`
      : spawn.afterTask ? `After ${wave.tasks?.find(({ id }) => id === spawn.afterTask)?.name ?? 'missing task'}` : 'Wave start';
    label.append(origin);

    const track = document.createElement('div');
    track.className = 'timeline-track';
    const marks = document.createElement('div');
    marks.className = 'timeline-repeats';
    const slider = document.createElement('input');
    slider.type = 'range';
    slider.min = '0';
    slider.max = String(extent);
    slider.step = 'any';
    slider.value = String(spawn.at);
    slider.id = `timeline-event-${index}`;
    slider.setAttribute('aria-label', `Start time for ${eventName(spawn)}, event ${index + 1}`);
    const time = document.createElement('output');
    time.htmlFor.add(slider.id);
    track.append(marks, slider, time);

    function draw(at: number): void {
      const count = spawn.count ?? 1;
      time.textContent = `${at}s${count > 1 ? ` ×${count}` : ''}`;
      marks.replaceChildren();
      for (let occurrence = 1; occurrence < count; occurrence++) {
        const next = at + occurrence * (spawn.every ?? 1);
        if (next > extent) break;
        const dot = document.createElement('i');
        dot.style.left = `${next / extent * 100}%`;
        marks.append(dot);
      }
    }

    draw(spawn.at);
    if (spawn.at > extent) {
      slider.disabled = true;
      time.title = 'Choose a larger scale to drag this event';
    }
    slider.oninput = () => {
      const at = Math.round(slider.valueAsNumber * 10) / 10;
      slider.value = String(at);
      draw(at);
    };
    slider.onchange = () => retime(index, slider.valueAsNumber);
    slider.onkeydown = (event) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const step = event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -0.1
        : event.key === 'ArrowRight' || event.key === 'ArrowUp' ? 0.1 : 0;
      if (!step) return;
      event.preventDefault();
      const at = slider.valueAsNumber;
      const bounded = Math.max(0, Math.min(extent, at + step));
      const next = bounded === 0 || bounded === extent ? bounded : shiftedDelays([{ at }], step)[0];
      if (next !== at) retime(index, next);
    };
    row.append(checkbox, label, track);
    return row;
  });

  container.replaceChildren(ruler, ...elements);
}
