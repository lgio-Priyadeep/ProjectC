type Cue = 'start' | 'snack' | 'combo' | 'rotten' | 'deadly' | 'shield' | 'shield-break' | 'train-impact' | 'level-up' | 'end';

const sounds: Record<Cue, { wave: OscillatorType; notes: number[] }> = {
  start: { wave: 'triangle', notes: [440, 554, 659] },
  snack: { wave: 'sine', notes: [660, 990] },
  combo: { wave: 'triangle', notes: [587, 740, 880, 1175] },
  rotten: { wave: 'triangle', notes: [235, 174] },
  deadly: { wave: 'triangle', notes: [258, 193, 128] },
  shield: { wave: 'sine', notes: [740, 1110, 1480] },
  'shield-break': { wave: 'triangle', notes: [822, 470, 235] },
  'train-impact': { wave: 'sawtooth', notes: [125, 85] },
  'level-up': { wave: 'triangle', notes: [523, 659, 784, 1046] },
  end: { wave: 'triangle', notes: [392, 294, 196] },
};

export class GameSound {
  private context?: AudioContext;
  private output?: GainNode;

  constructor(public muted: boolean) {}

  unlock(): void {
    if (this.muted || typeof AudioContext === 'undefined') return;
    if (!this.context) {
      this.context = new AudioContext();
      this.output = this.context.createGain();
      this.output.gain.value = 0.38;
      this.output.connect(this.context.destination);
    }
    if (this.context.state !== 'running') void this.context.resume().catch(() => {});
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.output && this.context) this.output.gain.setTargetAtTime(muted ? 0 : 0.38, this.context.currentTime, 0.022);
    if (!muted) this.unlock();
  }

  play(cue: Cue): void {
    const { context, output } = this;
    if (this.muted || !context || !output) return;
    const { wave, notes } = sounds[cue];
    notes.forEach((note, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const start = context.currentTime + index * 0.053;
      oscillator.type = wave;
      oscillator.frequency.value = note;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(wave === 'sawtooth' ? 0.075 : 0.15, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.12);
      oscillator.connect(gain).connect(output);
      oscillator.start(start);
      oscillator.stop(start + 0.13);
      oscillator.onended = () => {
        oscillator.disconnect();
        gain.disconnect();
      };
    });
  }
}
