import type { Point } from './round.ts';

const keyMap = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD']);
const JOYSTICK_RADIUS = 36;

export class GameInput {
  private keys = new Set<string>();
  private touch: Point = { x: 0, y: 0 };
  private pointer: number | null = null;
  private origin: Point = { x: 0, y: 0 };
  private pad: Gamepad | null = null;
  private buttons = { confirm: false, pause: false };
  private menuDirection = 0;
  private readonly target: HTMLElement;
  private readonly joystick: HTMLElement;
  private readonly active: () => boolean;

  constructor(target: HTMLElement, joystick: HTMLElement, active: () => boolean) {
    this.target = target;
    this.joystick = joystick;
    this.active = active;
    document.addEventListener('keydown', (event) => {
      if (!this.active() || event.altKey || event.ctrlKey || event.metaKey || !keyMap.has(event.code)) return;
      this.keys.add(event.code);
      event.preventDefault();
    });
    document.addEventListener('keyup', (event) => this.keys.delete(event.code));
    target.addEventListener('pointerdown', (event) => this.startPointer(event));
    target.addEventListener('pointermove', (event) => this.movePointer(event));
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      target.addEventListener(name, (event) => {
        if (event.pointerId === this.pointer) this.stopPointer();
      });
    }
  }

  read(): Point {
    if (!this.active()) return { x: 0, y: 0 };
    const held = (first: string, alternate: string) => Number(this.keys.has(first) || this.keys.has(alternate));
    const x = held('ArrowRight', 'KeyD') - held('ArrowLeft', 'KeyA');
    const y = held('ArrowDown', 'KeyS') - held('ArrowUp', 'KeyW');
    if (x || y) return { x, y };
    if (this.pointer !== null) return this.touch;
    if (!this.pad) return { x: 0, y: 0 };

    const dpadX = Number(this.pad.buttons[15]?.pressed ?? false) - Number(this.pad.buttons[14]?.pressed ?? false);
    const dpadY = Number(this.pad.buttons[13]?.pressed ?? false) - Number(this.pad.buttons[12]?.pressed ?? false);
    if (dpadX || dpadY) return { x: dpadX, y: dpadY };
    const [axisX = 0, axisY = 0] = this.pad.axes;
    const magnitude = Math.hypot(axisX, axisY);
    if (magnitude <= 0.18) return { x: 0, y: 0 };
    const strength = Math.min(1, (magnitude - 0.18) / 0.82) / magnitude;
    return { x: axisX * strength, y: axisY * strength };
  }

  pollGamepad(onConfirm: () => void, onPause: () => void, onNavigate: (direction: number) => void): void {
    try {
      this.pad = Array.from(navigator.getGamepads?.() ?? []).find((pad) => pad?.connected && pad.mapping === 'standard') ?? null;
    } catch (error) {
      if (!(error instanceof DOMException) || error.name !== 'SecurityError') throw error;
      this.pad = null;
    }
    const confirm = this.pad?.buttons[0]?.pressed ?? false;
    const pause = this.pad?.buttons[9]?.pressed ?? false;
    const x = this.pad?.axes[0] ?? 0;
    const left = this.pad?.buttons[14]?.pressed || x < -0.5;
    const right = this.pad?.buttons[15]?.pressed || x > 0.5;
    const direction = Number(right) - Number(left);
    if (direction && direction !== this.menuDirection) onNavigate(direction);
    if (pause && !this.buttons.pause) onPause();
    else if (confirm && !this.buttons.confirm) onConfirm();
    this.buttons.confirm = confirm;
    this.buttons.pause = pause;
    this.menuDirection = direction;
  }

  clear(): void {
    this.keys.clear();
    this.stopPointer();
  }

  private startPointer(event: PointerEvent): void {
    if (!this.active() || this.pointer !== null || event.pointerType === 'mouse') return;
    const area = this.target.getBoundingClientRect();
    this.origin = { x: event.clientX, y: event.clientY };
    this.pointer = event.pointerId;
    this.target.setPointerCapture(this.pointer);
    this.joystick.style.left = `${event.clientX - area.left}px`;
    this.joystick.style.top = `${event.clientY - area.top}px`;
    this.joystick.hidden = false;
    event.preventDefault();
  }

  private movePointer(event: PointerEvent): void {
    if (event.pointerId !== this.pointer) return;
    const dx = event.clientX - this.origin.x;
    const dy = event.clientY - this.origin.y;
    const distance = Math.hypot(dx, dy);
    const limit = Math.max(JOYSTICK_RADIUS, distance);
    this.touch = distance < 4 ? { x: 0, y: 0 } : { x: dx / limit, y: dy / limit };
    this.joystick.style.setProperty('--dx', `${this.touch.x * JOYSTICK_RADIUS}px`);
    this.joystick.style.setProperty('--dy', `${this.touch.y * JOYSTICK_RADIUS}px`);
  }

  private stopPointer(): void {
    const pointer = this.pointer;
    this.pointer = null;
    if (pointer !== null && this.target.hasPointerCapture(pointer)) this.target.releasePointerCapture(pointer);
    this.touch = { x: 0, y: 0 };
    this.joystick.style.removeProperty('--dx');
    this.joystick.style.removeProperty('--dy');
    this.joystick.hidden = true;
  }
}
