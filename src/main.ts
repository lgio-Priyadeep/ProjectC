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
import { mountEditor } from './editor.ts';
import { PlaytestInspector } from './playtest-inspector.ts';
import { PlaytestHistory } from './game/playtest-debug.ts';
import type { PlaytestRun } from './game/playtest.ts';
import { FLAVORS, formatScore, FRUIT_PER_LEVEL, FRUIT_POINT_SCALE, type Flavor, type Round, type RoundEvent } from './game/round.ts';
import type { MarketScene } from './game/scene.ts';
import { GameSound } from './game/sound.ts';
import { STARTER_CAMPAIGN } from './game/starter-campaign.ts';
import './style.css';

type Screen = 'menu' | 'running' | 'paused' | 'results';
type Run = { mode: 'arcade' } | { mode: 'campaign' } | { mode: 'playtest'; playtest: PlaytestRun };

const BEST_KEY = 'pantry-panic.best.v3';
const MUTE_KEY = 'pantry-panic.muted.v1';
const LEVEL_FULL_SECONDS = 0.16;
const LEVEL_RESET_SECONDS = 0.26;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const flavorNames: Record<Flavor, string> = { bao: 'Bao', berry: 'Berry', citrus: 'Citrus' };
const fruitSprites = new Map<Flavor, string>();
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
let run: Run = { mode: 'arcade' };
let playtestHistory: PlaytestHistory | undefined;
let lastLives = -1;
let levelUpDisplay: { round: Round; previousLevel: number; startedAt: number } | undefined;

const cabinet = document.querySelector<HTMLElement>('.cabinet')!;
const arena = element('arena');
const gameCanvas = element('game-canvas');
const menu = element('menu');
const paused = element('paused');
const results = element('results');
const arenaStats = element('arena-stats');
const sweepLabel = element('sweep');
const fruitStreak = element('fruit-streak');
const lastFruit = element<HTMLImageElement>('last-fruit');
const fruitMultiplier = element('fruit-multiplier');
const favoriteFruits = element('favorite-fruits');
const favoriteFruitRanking = element('favorite-fruit-ranking');
const scoreLabel = element('score');
const levelNumber = element('level-number');
const levelLabel = element('level');
const levelFill = element('level-fill');
const levelProgress = element<HTMLProgressElement>('level-progress');
const bestLabel = element('best');
const livesLabel = element('lives');
const activeShield = element('active-shield');
const shieldTime = element('shield-time');
const elapsedLabel = element('elapsed');
const status = element('arena-status');
const customObjective = element('custom-objective');
const pauseButton = element<HTMLButtonElement>('pause');
const fullscreenPause = element<HTMLButtonElement>('fullscreen-pause');
const soundButton = element<HTMLButtonElement>('sound');
const fullscreenButton = element<HTMLButtonElement>('fullscreen');
const startButton = element<HTMLButtonElement>('start');
const campaignButton = element<HTMLButtonElement>('start-campaign');
const resumeButton = element<HTMLButtonElement>('resume');
const retryButton = element<HTMLButtonElement>('again');
const input = new GameInput(gameCanvas, element('joystick'), () => state === 'running' && !inspector.root.contains(document.activeElement));
const sound = new GameSound(readPreference(MUTE_KEY) === 'true');
const editor = mountEditor((playtest, close) => start({ mode: 'playtest', playtest }, close));
const inspector = new PlaytestInspector({
  pause: togglePause,
  step: () => {
    if (run.mode === 'playtest' && state === 'paused' && !document.hidden && !editor.open && !leavingPlaytest) scene?.stepPlaytest();
  },
  restart: () => {
    if (run.mode === 'playtest' && state === 'paused') start(run);
  },
  back: () => void showTitle(),
  overlay: (collision, paths) => scene?.setDebugOverlays(collision, paths),
});
inspector.root.addEventListener('focusin', () => input.clear());
gameCanvas.addEventListener('pointerdown', () => {
  if (state === 'running' && inspector.root.contains(document.activeElement)) gameCanvas.focus({ preventScroll: true });
}, { capture: true });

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

function showFruitSprite(image: HTMLImageElement, flavor: Flavor): void {
  image.alt = flavorNames[flavor];
  image.src = fruitSprites.get(flavor)!;
}

function showLevelProgress(round: Round): void {
  const fruitProgress = round.levelProgressHundredths / FRUIT_POINT_SCALE;
  if (levelProgress.value !== fruitProgress) levelProgress.value = fruitProgress;
  const accessibleProgress = `Level ${round.level}, ${fruitProgress} of ${FRUIT_PER_LEVEL} fruit points`;
  if (levelProgress.getAttribute('aria-valuetext') !== accessibleProgress) {
    levelProgress.setAttribute('aria-valuetext', accessibleProgress);
  }

  let visualLevel = round.level;
  let fill = fruitProgress / FRUIT_PER_LEVEL;
  if (levelUpDisplay) {
    const elapsed = round.seconds - levelUpDisplay.startedAt;
    if (levelUpDisplay.round !== round || round.ended || reducedMotion.matches || elapsed >= LEVEL_RESET_SECONDS) {
      levelUpDisplay = undefined;
    } else if (elapsed < LEVEL_FULL_SECONDS) {
      visualLevel = levelUpDisplay.previousLevel;
      fill = 1;
    } else {
      fill = 0;
    }
  }
  const number = String(visualLevel);
  updateText(levelLabel, number);
  updateText(levelFill, number);
  const fillPercent = `${fill * 100}%`;
  if (levelNumber.style.getPropertyValue('--level-fill') !== fillPercent) {
    levelNumber.style.setProperty('--level-fill', fillPercent);
  }
}

function showRound(round: Round): void {
  customObjective.hidden = !round.campaign || state !== 'running';
  updateText(customObjective, [round.objective, round.activePowers].filter(Boolean).join(' · '));
  if (run.mode === 'campaign' && state === 'running' && !round.ended) {
    updateText(status, `Stage ${round.stagesCleared + 1} of ${STARTER_CAMPAIGN.length}`);
  }
  updateText(scoreLabel, formatScore(round.score));
  showLevelProgress(round);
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
  updateText(sweepLabel, `Sweep ${round.globalStreak}`);
  fruitStreak.hidden = round.lastFruit === null;
  if (round.lastFruit && lastFruit.alt !== flavorNames[round.lastFruit]) showFruitSprite(lastFruit, round.lastFruit);
  const multiplierTenths = round.localMultiplierTenths;
  fruitMultiplier.hidden = multiplierTenths <= 10;
  if (multiplierTenths > 10) updateText(fruitMultiplier, `${multiplierTenths / 10}×`);

  if (!round.campaign && round.peakScore > best) {
    best = round.peakScore;
    savePreference(BEST_KEY, String(best));
    updateText(bestLabel, formatScore(best));
  }
}

function showScreen(next: Screen, focus = true): void {
  state = next;
  arena.dataset.state = next;
  arena.classList.toggle('playtest-paused', next === 'paused' && run.mode === 'playtest');
  inspector.show(next, run.mode === 'playtest');
  menu.hidden = next !== 'menu';
  paused.hidden = next !== 'paused' || run.mode === 'playtest';
  results.hidden = next !== 'results';
  arenaStats.hidden = next !== 'running';
  customObjective.hidden = next !== 'running' || run.mode === 'arcade';
  for (const id of ['quit', 'title-screen']) {
    element(id).textContent = run.mode === 'playtest' ? 'Back to editor' : 'Return to title';
  }
  element('pause-mode').textContent = { arcade: 'Arcade', campaign: 'Campaign', playtest: 'Playtest' }[run.mode];
  const allowPause = next === 'paused' || next === 'running';
  const pauseLabel = next === 'paused' ? 'Resume game' : 'Pause game';
  for (const button of [pauseButton, fullscreenPause]) {
    button.disabled = !allowPause;
    setButtonIcon(button, next === 'paused' ? PlayIcon : PauseIcon, pauseLabel);
  }
  pauseButton.title = `${pauseLabel} (Esc)`;
  status.textContent = { menu: 'Ready to play', running: 'Run in progress', paused: 'Paused', results: 'Run complete' }[next];

  if (!focus) return;
  const target = { menu: startButton, running: gameCanvas, paused: run.mode === 'playtest' ? inspector.pause : resumeButton, results: retryButton }[next];
  target.focus({ preventScroll: true });
}

function start(nextRun: Run, closeEditor?: () => void): boolean {
  if (!scene || document.hidden || leavingPlaytest) return false;
  const restarting = run === nextRun;
  if (run.mode === 'playtest') scene.round.retireDebug('playtest restarted');
  closeEditor?.();
  run = nextRun;
  playtestHistory = run.mode === 'playtest' ? new PlaytestHistory() : undefined;
  if (run.mode === 'playtest') inspector.begin(run.playtest, playtestHistory!, restarting);
  bestAtStart = best;
  input.clear();
  sound.unlock();
  sound.play('start');
  showScreen('running');
  if (run.mode === 'playtest') {
    const { campaign, start } = run.playtest;
    scene.startRound({ campaign, start, history: playtestHistory });
    scene.setDebugOverlays(inspector.collisionEnabled, inspector.pathsEnabled);
  } else {
    scene.startRound(run.mode === 'campaign' ? { campaign: STARTER_CAMPAIGN } : undefined);
  }
  return true;
}

function pause(automatic = false): void {
  if (state !== 'running') return;
  scene?.setRunning(false);
  input.clear();
  showScreen('paused', !document.hidden && !(automatic && inspector.root.contains(document.activeElement)));
  inspector.refresh();
}

function resume(): void {
  if (state !== 'paused' || document.hidden || editor.open || leavingPlaytest) return;
  sound.unlock();
  scene?.setRunning(true);
  showScreen('running');
}

let leavingPlaytest = false;
async function showTitle(): Promise<void> {
  if (leavingPlaytest) return;
  const mode = run.mode;
  if (run.mode === 'playtest') {
    leavingPlaytest = true;
    if (document.fullscreenElement === cabinet) {
      try { await document.exitFullscreen(); } catch { /* The editor dialog can still open. */ }
    }
    scene?.round.retireDebug('returned to editor');
    if (playtestHistory) editor.setPlaytestLog(playtestHistory.summary(run.playtest));
    playtestHistory = undefined;
    leavingPlaytest = false;
  }
  run = { mode: 'arcade' };
  input.clear();
  showScreen('menu', false);
  scene?.showTitle();
  const button = mode === 'campaign' ? campaignButton : startButton;
  button.focus({ preventScroll: true });
  if (mode === 'playtest') editor.show(true);
}

function confirm(): void {
  if (editor.open || leavingPlaytest) return;
  if (state === 'menu') start({ mode: document.activeElement === campaignButton ? 'campaign' : 'arcade' });
  if (state === 'results') start(run);
  if (state === 'paused') resume();
}

function selectMode(direction: number): void {
  if (state !== 'menu' || editor.open) return;
  (direction > 0 ? campaignButton : startButton).focus({ preventScroll: true });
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
  if (event.kind === 'level-up' && scene && !reducedMotion.matches) {
    levelUpDisplay = { round: scene.round, previousLevel: event.level - 1, startedAt: scene.round.seconds };
  }
  if ((event.kind === 'end' || event.kind === 'campaign-clear') && scene) {
    const { round } = scene;
    showRound(round);
    scene.setRunning(false);
    input.clear();
    const record = element('record');
    record.hidden = Boolean(round.campaign) || round.peakScore <= bestAtStart;
    element('results-title').textContent = round.gameplayFault ? `Gameplay error · ${round.gameplayFault}` : round.campaignCleared
      ? run.mode === 'playtest' && run.playtest.scope === 'wave' ? 'Wave cleared' : 'Campaign cleared'
      : 'Game over';
    const campaignProgress = element('campaign-progress');
    campaignProgress.hidden = run.mode !== 'campaign';
    campaignProgress.textContent = `${round.stagesCleared} of ${STARTER_CAMPAIGN.length} stages cleared`;
    element('again-label').textContent = run.mode === 'campaign' && !round.campaignCleared ? 'Retry campaign' : 'Play again';
    record.textContent = `New high score · ${formatScore(round.peakScore)}`;
    element('final-score').textContent = formatScore(round.score);
    element('final-level').textContent = String(round.level);
    element('final-sweep').textContent = String(round.bestGlobalStreak);
    const ranking = round.favoriteFruits;
    favoriteFruits.hidden = ranking.length === 0;
    favoriteFruitRanking.replaceChildren(...ranking.map(({ flavor, count }) => {
      const entry = document.createElement('li');
      const sprite = document.createElement('img');
      sprite.className = 'fruit-sprite';
      showFruitSprite(sprite, flavor);
      entry.append(sprite, ` (${count})`);
      return entry;
    }));
    showScreen('results');
  }
  if (event.kind === 'campaign-clear') sound.play('level-up');
  else if (event.kind === 'powerup' || event.kind === 'task-complete') sound.play('shield');
  else if (event.kind === 'task-restart') sound.play('rotten');
  else if (event.kind === 'rotten' && event.lifeLost) sound.play('deadly');
  else if (event.kind === 'train-impact' && event.outcome === 'shield-broken') sound.play('shield-break');
  else if (!('label' in event)) sound.play(event.kind === 'snack' && event.multiplierTenths > 10 ? 'combo' : event.kind);
}

startButton.addEventListener('click', () => start({ mode: 'arcade' }));
campaignButton.addEventListener('click', () => start({ mode: 'campaign' }));
element('open-editor').addEventListener('click', () => {
  pause();
  editor.show();
});
retryButton.addEventListener('click', () => start(run));
resumeButton.addEventListener('click', resume);
element('quit').addEventListener('click', () => void showTitle());
element('title-screen').addEventListener('click', () => void showTitle());
pauseButton.addEventListener('click', togglePause);
fullscreenPause.addEventListener('click', togglePause);
soundButton.addEventListener('click', toggleSound);
fullscreenButton.addEventListener('click', () => void toggleFullscreen());
element('fullscreen-exit').addEventListener('click', () => void toggleFullscreen());
document.addEventListener('fullscreenchange', showFullscreen);
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(true); });
window.addEventListener('blur', () => pause(true));
window.addEventListener('pagehide', () => pause(true));
window.addEventListener('pantry-panic:activity-pause', () => pause(true));
document.addEventListener('keydown', (event) => {
  if (editor.open || leavingPlaytest || event.defaultPrevented) return;
  if (event.target instanceof Node && inspector.root.contains(event.target) && event.target instanceof HTMLSelectElement) return;
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (event.repeat) {
    if (event.code === 'Enter' && event.target instanceof HTMLButtonElement) event.preventDefault();
    return;
  }
  if (event.code === 'Enter' && !(event.target instanceof HTMLButtonElement)
    && !(event.target instanceof Node && inspector.root.contains(event.target))) {
    event.preventDefault();
    confirm();
  } else if (event.code === 'Escape' && (state === 'running' || state === 'paused')) {
    event.preventDefault();
    togglePause();
  } else if (event.code === 'KeyM') toggleSound();
  else if (event.code === 'KeyF') void toggleFullscreen();
});

function pollGamepad(): void {
  input.pollGamepad(confirm, togglePause, selectMode);
  requestAnimationFrame(pollGamepad);
}

bestLabel.textContent = formatScore(best);
showSound();
showFullscreen();
showScreen('menu', false);

void import('./game/scene.ts').then(({ createGame }) => {
  const fruitCanvases = FLAVORS.map((flavor) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 56;
    canvas.dataset.art = flavor;
    return { flavor, canvas };
  });
  createGame({
    parent: gameCanvas,
    thumbnails: [
      ...document.querySelectorAll<HTMLCanvasElement>('#mascot, canvas[data-art]'),
      ...fruitCanvases.map(({ canvas }) => canvas),
    ],
    input: () => input.read(),
    onEvent,
    onFrame: (round, immediate) => {
      showRound(round);
      inspector.frame(round, immediate);
    },
    onReady: (ready) => {
      scene = ready;
      for (const { flavor, canvas } of fruitCanvases) fruitSprites.set(flavor, canvas.toDataURL());
      showRound(scene.round);
      startButton.disabled = false;
      campaignButton.disabled = false;
      editor.enablePlaytest();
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
