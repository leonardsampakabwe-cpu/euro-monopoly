/** All sounds and the music are made here, so there are no files to load. */

const noteOf = (key: number) => 440 * 2 ** ((key - 69) / 12);

export type Effect =
  | 'pop' | 'dice' | 'coin' | 'whoosh' | 'thud' | 'stamp' | 'fanfare' | 'sad' | 'bars' | 'gavel' | 'flip' | 'right' | 'wrong';

// A small waltz: bass on one, chords on two and three. Keys are piano keys (60 is middle C).
const BARS: { bass: number; chord: number[]; tune: (number | null)[] }[] = [
  { bass: 48, chord: [60, 64, 67], tune: [76, null, 79] },
  { bass: 45, chord: [60, 64, 69], tune: [81, null, 76] },
  { bass: 50, chord: [62, 65, 69], tune: [77, 76, 74] },
  { bass: 43, chord: [59, 62, 67], tune: [74, null, null] },
  { bass: 48, chord: [60, 64, 67], tune: [72, 76, 79] },
  { bass: 53, chord: [60, 65, 69], tune: [81, null, 84] },
  { bass: 43, chord: [59, 65, 67], tune: [83, 79, 74] },
  { bass: 48, chord: [60, 64, 67], tune: [72, null, null] },
];
const BEAT = 0.36;

export class Sound {
  private context: AudioContext | null = null;
  private master!: GainNode;
  private music!: GainNode;
  private noise!: AudioBuffer;
  private beat = 0;
  private nextBeat = 0;
  private timer: ReturnType<typeof setInterval> | undefined;
  private on = true;
  private playing = false;

  /** Browsers only allow sound after a press, so this is called from the first one. */
  open(): void {
    if (this.context || typeof AudioContext === 'undefined') return;
    const context = new AudioContext();
    this.context = context;
    this.master = context.createGain();
    this.master.gain.value = this.on ? 1 : 0;
    const limiter = context.createDynamicsCompressor();
    this.master.connect(limiter).connect(context.destination);
    this.music = context.createGain();
    this.music.gain.value = 0;
    this.music.connect(this.master);
    this.noise = context.createBuffer(1, context.sampleRate, context.sampleRate);
    const samples = this.noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    this.nextBeat = context.currentTime + 0.1;
    this.timer = setInterval(() => this.compose(), 120);
  }

  close(): void {
    clearInterval(this.timer);
    void this.context?.close();
    this.context = null;
  }

  setOn(on: boolean): void {
    this.on = on;
    if (this.context) this.master.gain.setTargetAtTime(on ? 1 : 0, this.context.currentTime, 0.03);
  }

  /** The music stops while the tour is paused. */
  setPlaying(playing: boolean): void {
    this.playing = playing;
    if (this.context) this.music.gain.setTargetAtTime(playing ? 0.16 : 0, this.context.currentTime, 0.25);
  }

  play(effect: Effect): void {
    if (!this.context || !this.on) return;
    const at = this.context.currentTime + 0.01;
    switch (effect) {
      case 'pop': return this.slide(at, 420, 760, 0.09, 0.16);
      case 'flip': return this.hiss(at, 0.16, 2600, 0.16);
      case 'whoosh': return this.hiss(at, 0.5, 900, 0.14, 2600);
      case 'dice':
        for (const time of [0, 0.33, 0.42, 0.62, 0.7, 0.84, 0.95]) this.knock(at + time, 900 + Math.random() * 500, 0.22 * (1 - time * 0.5));
        return;
      case 'coin':
        for (let i = 0; i < 5; i++) this.ring(at + i * 0.09, [88, 95, 91, 96, 100][i]!, 0.09, 0.35);
        return;
      case 'thud': this.slide(at, 150, 45, 0.28, 0.5); return this.hiss(at, 0.12, 500, 0.18);
      case 'stamp': this.slide(at, 220, 55, 0.2, 0.55); return this.hiss(at, 0.07, 1500, 0.25);
      case 'gavel': this.knock(at, 420, 0.5); return this.knock(at + 0.22, 420, 0.5);
      case 'bars':
        for (const [i, key] of [52, 59, 63, 70].entries()) this.ring(at + i * 0.015, key, 0.13, 0.9, 'square');
        return;
      case 'right': return [79, 84, 88].forEach((key, i) => this.ring(at + i * 0.09, key, 0.12, 0.4));
      case 'wrong': return [58, 54].forEach((key, i) => this.ring(at + i * 0.17, key, 0.12, 0.3, 'triangle'));
      case 'sad': return [67, 66, 65, 64].forEach((key, i) => this.ring(at + i * 0.3, key, 0.13, i === 3 ? 0.9 : 0.32, 'sawtooth'));
      case 'fanfare':
        for (const [time, key] of [[0, 72], [0.13, 72], [0.26, 72], [0.39, 76], [0.65, 79], [0.78, 76], [0.91, 84]] as const) {
          this.ring(at + time, key, 0.12, time > 0.9 ? 1.4 : 0.3, 'triangle');
          this.ring(at + time, key - 8, 0.07, time > 0.9 ? 1.4 : 0.3, 'triangle');
        }
    }
  }

  private voice(at: number, length: number, volume: number, to: AudioNode = this.master): GainNode {
    const gain = this.context!.createGain();
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(volume, at + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0008, at + length);
    gain.connect(to);
    return gain;
  }
  private tone(at: number, length: number, type: OscillatorType, pitch: number, gain: GainNode): OscillatorNode {
    const tone = this.context!.createOscillator();
    tone.type = type;
    tone.frequency.setValueAtTime(pitch, at);
    tone.connect(gain);
    tone.start(at);
    tone.stop(at + length + 0.02);
    return tone;
  }
  private ring(at: number, key: number, volume: number, length: number, type: OscillatorType = 'sine', to?: AudioNode): void {
    this.tone(at, length, type, noteOf(key), this.voice(at, length, volume, to));
  }
  private slide(at: number, from: number, to: number, length: number, volume: number): void {
    this.tone(at, length, 'sine', from, this.voice(at, length, volume)).frequency.exponentialRampToValueAtTime(to, at + length);
  }
  private knock(at: number, pitch: number, volume: number): void {
    this.tone(at, 0.07, 'triangle', pitch, this.voice(at, 0.07, volume)).frequency.exponentialRampToValueAtTime(pitch * 0.5, at + 0.07);
  }
  private hiss(at: number, length: number, pitch: number, volume: number, to = pitch): void {
    const source = this.context!.createBufferSource();
    source.buffer = this.noise;
    const filter = this.context!.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(pitch, at);
    filter.frequency.exponentialRampToValueAtTime(to, at + length);
    source.connect(filter).connect(this.voice(at, length, volume));
    source.start(at);
    source.stop(at + length);
  }

  /** Writes the next notes a moment before they are heard. */
  private compose(): void {
    const { context } = this;
    if (!context) return;
    // After a pause, go on from now instead of catching up.
    if (this.nextBeat < context.currentTime) this.nextBeat = context.currentTime + 0.05;
    while (this.playing && this.nextBeat < context.currentTime + 0.4) {
      const { bass, chord, tune } = BARS[Math.floor(this.beat / 3) % BARS.length]!;
      const step = this.beat % 3;
      if (step === 0) this.ring(this.nextBeat, bass, 0.5, 0.7, 'triangle', this.music);
      else for (const key of chord) this.ring(this.nextBeat, key, 0.14, 0.22, 'triangle', this.music);
      const key = tune[step];
      // The tune rests every other time round.
      if (key && Math.floor(this.beat / 24) % 2 === 0) this.ring(this.nextBeat, key, 0.22, 0.5, 'sine', this.music);
      this.beat += 1;
      this.nextBeat += BEAT;
    }
  }
}
