/** Rex's voice, spoken by the browser. Every line is also on the screen, so the tour works without it. */

/** About how long someone needs to read a line, in milliseconds. */
export const readingTime = (text: string) => Math.max(1700, 650 + text.split(/\s+/).length * 330);

/** "€1,500" is written for the eye. This is for the ear. */
const forTheEar = (text: string) =>
  text.replace(/€([\d,]+)/g, (_, amount: string) => (amount === '1' ? '1 euro' : `${amount.replaceAll(',', '')} euros`));

function score({ lang, name }: SpeechSynthesisVoice): number {
  if (!/^en/i.test(lang)) return -1;
  return (/en.GB/i.test(lang) ? 2 : /en.US/i.test(lang) ? 1 : 0) + (/natural|online/i.test(name) ? 6 : /google/i.test(name) ? 4 : 0)
    + (/ryan|george|daniel|guy|male\b/i.test(name) && !/female/i.test(name) ? 1 : 0);
}

export class Voice {
  private readonly synth = typeof window === 'undefined' ? undefined : window.speechSynthesis;
  /** Chrome forgets a line halfway if nothing holds on to it. */
  private current: SpeechSynthesisUtterance | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    // Some browsers only start loading their voices when asked.
    this.synth?.getVoices();
  }

  get available(): boolean {
    return !!this.synth && this.synth.getVoices().some((voice) => score(voice) >= 0);
  }

  /** `done` is always called once, unless `stop` comes first. */
  speak(text: string, done: () => void): void {
    this.stop();
    const best = this.synth?.getVoices().toSorted((a, b) => score(b) - score(a))[0];
    if (!this.synth || !best) return;
    const line = new SpeechSynthesisUtterance(forTheEar(text));
    this.current = line;
    line.voice = best;
    line.lang = best.lang;
    line.rate = 1.04;
    line.pitch = 0.85;
    const finish = () => {
      if (this.current !== line) return;
      this.stop();
      done();
    };
    const limit = (time: number) => {
      clearTimeout(this.timer);
      this.timer = setTimeout(finish, time);
    };
    const began = Date.now();
    line.onend = () => {
      if (this.current !== line) return;
      // Some browsers say at once that they are done, without a sound. Then there must still be time to read.
      const [spoken, needed] = [Date.now() - began, readingTime(text)];
      if (spoken < needed * 0.35) limit(needed - spoken);
      else finish();
    };
    line.onerror = () => { if (this.current === line) limit(readingTime(text)); };
    line.onstart = () => { if (this.current === line) limit(readingTime(text) * 2 + 3000); };
    // A computer without sound may never start speaking.
    limit(readingTime(text) + 1500);
    this.synth.speak(line);
  }

  stop(): void {
    clearTimeout(this.timer);
    this.current = null;
    this.synth?.cancel();
  }
}
