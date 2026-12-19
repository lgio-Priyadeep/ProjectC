import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GameInput } from '../src/game/input.ts';

test('a standard controller moves only when gameplay owns input and recovers after access is denied', (context) => {
  const document = new EventTarget();
  Object.defineProperty(globalThis, 'document', { configurable: true, value: document });
  context.after(() => Reflect.deleteProperty(globalThis, 'document'));
  let active = true;
  let denied = false;
  const pad = { connected: true, mapping: 'standard', axes: [1, 0],
    buttons: Array.from({ length: 16 }, () => ({ pressed: false })) };
  context.mock.getter(globalThis, 'navigator', () => ({
    getGamepads: () => {
      if (denied) throw new DOMException('Access denied', 'SecurityError');
      return [pad];
    },
  }));
  const input = new GameInput(new EventTarget() as HTMLElement, {} as HTMLElement, () => active);
  const navigation: number[] = [];
  let paused = 0;
  let confirmed = 0;
  const poll = () => input.pollGamepad(() => confirmed++, () => paused++, (direction) => navigation.push(direction));

  poll();
  assert.deepEqual(navigation, [1]);
  assert.deepEqual(input.read(), { x: 1, y: 0 });
  active = false;
  assert.deepEqual(input.read(), { x: 0, y: 0 });
  active = true;
  denied = true;
  poll();
  assert.deepEqual(input.read(), { x: 0, y: 0 });
  denied = false;
  pad.axes = [0, 0];
  pad.buttons[9].pressed = true;
  poll();
  poll();
  assert.equal(paused, 1);
  pad.buttons[9].pressed = false;
  pad.buttons[0].pressed = true;
  poll();
  poll();
  assert.equal(confirmed, 1);
});
