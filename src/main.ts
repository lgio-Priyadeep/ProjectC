import '@fontsource/barlow-condensed/latin-800.css';
import '@fontsource/barlow-condensed/latin-900-italic.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import '@fontsource/ibm-plex-mono/latin-600.css';
import '@fontsource/space-grotesk/latin-400.css';
import '@fontsource/space-grotesk/latin-600.css';
import '@fontsource/space-grotesk/latin-700.css';
import { Capacitor } from '@capacitor/core';
import GamepadIcon from 'lucide/icons/gamepad-2.svg?raw';
import HeartIcon from 'lucide/icons/heart.svg?raw';
import InfoIcon from 'lucide/icons/info.svg?raw';
import MaximizeIcon from 'lucide/icons/maximize.svg?raw';
import MinimizeIcon from 'lucide/icons/minimize.svg?raw';
import PauseIcon from 'lucide/icons/pause.svg?raw';
import PlayIcon from 'lucide/icons/play.svg?raw';
import RotateIcon from 'lucide/icons/rotate-ccw.svg?raw';
import ShieldIcon from 'lucide/icons/shield.svg?raw';
import TrophyIcon from 'lucide/icons/trophy.svg?raw';
import VolumeIcon from 'lucide/icons/volume-2.svg?raw';
import MutedIcon from 'lucide/icons/volume-x.svg?raw';
import { GameInput } from './game/input.ts';
import { FRUIT_PER_LEVEL, FRUIT_POINT_SCALE, type Round, type RoundEvent } from './game/round.ts';
import type { MarketScene } from './game/scene.ts';
import { GameSound } from './game/sound.ts';
import './style.css';

type Screen = 'menu' | 'running' | 'paused' | 'results';

const BEST_KEY = 'pantry-panic.best.v2';
const MUTE_KEY = 'pantry-panic.muted.v1';
const icons: Record<string, string> = {
  gamepad: GamepadIcon, info: InfoIcon, minimize: MinimizeIcon, pause: PauseIcon,
  play: PlayIcon, rotate: RotateIcon, shield: ShieldIcon, trophy: TrophyIcon,
};

function element<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

function readPreference(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

function savePreference(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* Play continues with in-memory state. */ }
}

const digits = (value: number, width: number) => String(value).padStart(width, '0');
const storedBest = Number(readPreference(BEST_KEY));
let best = Number.isSafeInteger(storedBest) && storedBest > 0 ? storedBest : 0;
let bestAtStart = best;
let state: Screen = 'menu';
let scene: MarketScene | undefined;
let lastLives = -1;

const cabinet = document.querySelector<HTMLElement>('.cabinet')!;
const arena = element('arena');
const gameCanvas = element('game-canvas');
const menu = element('menu');
const paused = element('paused');
const results = element('results');
const streaks = element('streaks');
const globalStreak = element('global-streak');
const localStreak = element('local-streak');
const streakMultiplier = element('streak-multiplier');
const scoreLabel = element('score');
const levelLabel = element('level');
const levelProgress = element<HTMLProgressElement>('level-progress');
const levelCount = element('level-count');
const bestLabel = element('best');
const livesLabel = element('lives');
const activeShield = element('active-shield');
const shieldTime = element('shield-time');
const elapsedLabel = element('elapsed');
const status = element('arena-status');
const pauseButton = element<HTMLButtonElement>('pause');
const fullscreenPause = element<HTMLButtonElement>('fullscreen-pause');
const soundButton = element<HTMLButtonElement>('sound');
const fullscreenButton = element<HTMLButtonElement>('fullscreen');
const startButton = element<HTMLButtonElement>('start');
const resumeButton = element<HTMLButtonElement>('resume');
const retryButton = element<HTMLButtonElement>('again');
const input = new GameInput(gameCanvas, element('joystick'), () => state === 'running');
const sound = new GameSound(readPreference(MUTE_KEY) === 'true');

gameCanvas.tabIndex = -1;
levelProgress.max = FRUIT_PER_LEVEL;
document.querySelectorAll<HTMLElement>('[data-icon]').forEach((node) => {
  node.innerHTML = icons[node.dataset.icon ?? ''] ?? '';
  node.firstElementChild?.setAttribute('aria-hidden', 'true');
});

function setButtonIcon(button: HTMLButtonElement, icon: string, label: string): void {
  button.innerHTML = icon;
  button.firstElementChild?.setAttribute('aria-hidden', 'true');
  button.setAttribute('aria-label', label);
}

function showSound(): void {
  const label = sound.muted ? 'Unmute sound' : 'Mute sound';
  setButtonIcon(soundButton, sound.muted ? MutedIcon : VolumeIcon, label);
  soundButton.title = `${label} (M)`;
}

function showFullscreen(): void {
  const active = document.fullscreenElement === cabinet;
  setButtonIcon(fullscreenButton, active ? MinimizeIcon : MaximizeIcon, active ? 'Exit fullscreen' : 'Enter fullscreen');
  fullscreenButton.title = active ? 'Exit fullscreen (F)' : 'Fullscreen (F)';
  fullscreenButton.hidden = !document.fullscreenEnabled;
}

function updateText(node: HTMLElement, value: string): void {
  if (node.textContent !== value) node.textContent = value;
}

function showRound(round: Round): void {
  updateText(scoreLabel, digits(round.score, 5));
  updateText(levelLabel, digits(round.level, 2));
  const fruitProgress = round.levelProgressHundredths / FRUIT_POINT_SCALE;
  if (levelProgress.value !== fruitProgress) {
    levelProgress.value = fruitProgress;
    levelProgress.setAttribute('aria-valuetext', `${fruitProgress} of ${FRUIT_PER_LEVEL} fruit points`);
    updateText(levelCount, `${fruitProgress}/${FRUIT_PER_LEVEL}`);
  }
  if (round.lives !== lastLives) {
    lastLives = round.lives;
    livesLabel.setAttribute('aria-label', `${round.lives} ${round.lives === 1 ? 'life' : 'lives'} remaining`);
    livesLabel.replaceChildren(...Array.from({ length: 3 }, (_, index) => {
      const heart = document.createElement('span');
      heart.setAttribute('aria-hidden', 'true');
      heart.className = index < round.lives ? 'heart-full' : 'heart-empty';
      heart.innerHTML = HeartIcon;
      return heart;
    }));
  }
  activeShield.hidden = !round.shielded;
  if (round.shielded) {
    const seconds = Math.ceil(round.shieldTime - 1e-9);
    if (shieldTime.textContent !== `${seconds}s`) {
      shieldTime.textContent = `${seconds}s`;
      activeShield.setAttribute('aria-label', `Shield active, ${seconds} ${seconds === 1 ? 'second' : 'seconds'} remaining`);
    }
  }

  const seconds = Math.floor(round.seconds);
  updateText(elapsedLabel, `${digits(Math.floor(seconds / 60), 2)}:${digits(seconds % 60, 2)}`);
  streaks.hidden = state !== 'running';
  updateText(globalStreak, `Global ${round.globalStreak}`);
  const flavor = round.localFlavor;
  const flavorName = flavor ? ` ${flavor[0].toUpperCase()}${flavor.slice(1)}` : '';
  updateText(localStreak, `Local ${round.localStreak}${flavorName}`);
  updateText(streakMultiplier, `${round.localMultiplierTenths / 10}×`);

  if (round.peakScore > best) {
    best = round.peakScore;
    savePreference(BEST_KEY, String(best));
    updateText(bestLabel, digits(best, 5));
  }
}

function showScreen(next: Screen, focus = true): void {
  state = next;
  arena.dataset.state = next;
  menu.hidden = next !== 'menu';
  paused.hidden = next !== 'paused';
  results.hidden = next !== 'results';
  streaks.hidden = next !== 'running';
  const allowPause = next === 'paused' || next === 'running';
  const pauseLabel = next === 'paused' ? 'Resume game' : 'Pause game';
  for (const button of [pauseButton, fullscreenPause]) {
    button.disabled = !allowPause;
    setButtonIcon(button, next === 'paused' ? PlayIcon : PauseIcon, pauseLabel);
  }
  pauseButton.title = `${pauseLabel} (Esc)`;
  status.textContent = { menu: 'Ready to play', running: 'Run in progress', paused: 'Paused', results: 'Run complete' }[next];

  if (!focus) return;
  const target = { menu: startButton, running: gameCanvas, paused: resumeButton, results: retryButton }[next];
  target.focus({ preventScroll: true });
}

function start(): void {
  if (!scene || document.hidden) return;
  bestAtStart = best;
  input.clear();
  sound.unlock();
  sound.play('start');
  showScreen('running');
  scene.startRound();
}

function pause(): void {
  if (state !== 'running') return;
  scene?.setRunning(false);
  input.clear();
  showScreen('paused', !document.hidden);
}

function resume(): void {
  if (state !== 'paused' || document.hidden) return;
  sound.unlock();
  scene?.setRunning(true);
  showScreen('running');
}

function showTitle(): void {
  input.clear();
  showScreen('menu');
  scene?.showTitle();
}

function confirm(): void {
  if (state === 'menu' || state === 'results') start();
  if (state === 'paused') resume();
}

function togglePause(): void {
  if (state === 'paused') resume();
  else pause();
}

function toggleSound(): void {
  sound.setMuted(!sound.muted);
  savePreference(MUTE_KEY, String(sound.muted));
  showSound();
}

async function toggleFullscreen(): Promise<void> {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (document.fullscreenEnabled) await cabinet.requestFullscreen();
  } catch { /* Some embeds deny fullscreen. */ }
}

function onEvent(event: RoundEvent): void {
  if (event.kind === 'end' && scene) {
    const { round } = scene;
    showRound(round);
    scene.setRunning(false);
    input.clear();
    const record = element('record');
    record.hidden = round.peakScore <= bestAtStart;
    record.textContent = `New high score · ${round.peakScore}`;
    element('final-score').textContent = String(round.score);
    element('final-level').textContent = String(round.level);
    element('final-global-streak').textContent = String(round.bestGlobalStreak);
    element('final-local-streak').textContent = String(round.bestLocalStreak);
    showScreen('results');
  }
  if (event.kind === 'rotten' && event.lifeLost) sound.play('deadly');
  else if (event.kind === 'train-impact' && event.outcome === 'shield-broken') sound.play('shield-break');
  else sound.play(event.kind === 'snack' && event.multiplierTenths > 10 ? 'combo' : event.kind);
}

startButton.addEventListener('click', start);
retryButton.addEventListener('click', start);
resumeButton.addEventListener('click', resume);
element('quit').addEventListener('click', showTitle);
element('title-screen').addEventListener('click', showTitle);
pauseButton.addEventListener('click', togglePause);
fullscreenPause.addEventListener('click', togglePause);
soundButton.addEventListener('click', toggleSound);
fullscreenButton.addEventListener('click', () => void toggleFullscreen());
element('fullscreen-exit').addEventListener('click', () => void toggleFullscreen());
document.addEventListener('fullscreenchange', showFullscreen);
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
window.addEventListener('blur', pause);
window.addEventListener('pagehide', pause);
document.addEventListener('keydown', (event) => {
  if (event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (event.code === 'Enter' && !(event.target instanceof HTMLButtonElement)) {
    event.preventDefault();
    confirm();
  } else if (event.code === 'Escape' && (state === 'running' || state === 'paused')) {
    event.preventDefault();
    togglePause();
  } else if (event.code === 'KeyM') toggleSound();
  else if (event.code === 'KeyF') void toggleFullscreen();
});

function pollGamepad(): void {
  input.pollGamepad(confirm, togglePause);
  requestAnimationFrame(pollGamepad);
}

bestLabel.textContent = digits(best, 5);
showSound();
showFullscreen();
showScreen('menu', false);

void import('./game/scene.ts').then(({ createGame }) => {
  createGame({
    parent: gameCanvas,
    thumbnails: document.querySelectorAll<HTMLCanvasElement>('#mascot, canvas[data-art]'),
    input: () => input.read(),
    onEvent,
    onFrame: showRound,
    onReady: (ready) => {
      scene = ready;
      showRound(scene.round);
      startButton.disabled = false;
      requestAnimationFrame(pollGamepad);
    },
  });
}).catch((error: unknown) => {
  console.error('Pantry Panic failed to load', error);
  element('load-error').hidden = false;
});

if (import.meta.env.PROD && !Capacitor.isNativePlatform() && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register(new URL('./sw.js', document.baseURI)).catch((error: unknown) => {
      console.warn('Offline play could not be enabled', error);
    });
  });
}
