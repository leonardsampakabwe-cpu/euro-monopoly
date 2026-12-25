import type { ReactNode } from 'react';
import { applyAction, playerById, type Action, type Game, type Piece } from '../engine';
import type { Move } from '../ui/session';
import { Sound, type Effect } from './sound';
import { readingTime, Voice } from './voice';

/** Where the camera looks. Without `at` it looks at the whole board. */
export interface Shot {
  /** Tiles that should be in the middle of the picture. */
  at?: number[];
  zoom: number;
  /** Degrees. */
  tilt?: number;
}
export const WHOLE_BOARD: Shot = { zoom: 1 };

export type Mood = 'calm' | 'happy' | 'wow' | 'sad' | 'sly';

export interface Choice {
  id: string;
  label: string;
}
export interface Ask {
  choices: Choice[];
  /** A tile to press on the board. */
  tap: number | null;
  /** Answers that something in the picture gives, such as a card that can be turned over. */
  inPicture: string[];
}
export interface Coins {
  id: number;
  /** The id of a player, or "bank". */
  from: string;
  to: string;
  count: number;
}

export interface View {
  mode: 'start' | 'playing' | 'end';
  chapter: number;
  /** Lines said in this chapter. */
  said: number;
  /** The big title between two chapters. */
  title: boolean;
  stamp: boolean;
  done: number[];
  paused: boolean;
  voice: boolean;
  sound: boolean;
  piece: Piece;
  game: Game;
  /** What the players see in their purse. Follows the game, but not before a piece has arrived. */
  cash: Record<string, number>;
  purses: boolean;
  line: string;
  speaking: boolean;
  mood: Mood;
  shot: Shot;
  picture: ReactNode;
  /** The picture stands next to what happens on the board, not on top of it. */
  aside: boolean;
  ask: Ask | null;
  jailBars: boolean;
  coins: Coins[];
  party: boolean;
}

export interface Chapter {
  title: string;
  /** Short, for the stamp and the list. */
  name: string;
  /** About how many lines it has, for the progress bar. */
  lines: number;
  play: (run: Run) => Promise<void>;
}

interface Options {
  /** For tests: no waiting, and this answers every question. */
  answer?: (ask: Ask, view: View) => string;
}

/** A timer that can be paused. */
interface Sleeper {
  left: number;
  since: number;
  timer: ReturnType<typeof setTimeout> | undefined;
  wake: () => void;
}

const cashOf = (game: Game) => Object.fromEntries(game.state.players.map(({ id, cash }) => [id, cash]));
const DICE_TIME = 1500;

/** How long a piece is under way. Follows the paces in ui/pieces3d/stage.ts. */
function travelTime(piece: Piece, steps: number, toJail: boolean): number {
  if (toJail) return 1500;
  if (steps === 0) return 0;
  if (piece === 'rocket') return 2400;
  if (piece === 'balloon') return 3200;
  return Math.min(4200, Math.max(900, 500 + steps * (piece === 'car' ? 175 : piece === 'ship' || piece === 'dinosaur' ? 300 : 235)));
}

/** Plays the chapters, one line after the other. The page draws whatever `view` says. */
export class Show {
  view: View;
  readonly speech = new Voice();
  readonly audio = new Sound();
  private readonly listeners = new Set<() => void>();
  private line: { start: () => void; halt: () => void; finish: () => void } | null = null;
  private sleepers: Sleeper[] = [];
  private reply: ((answer: string) => void) | null = null;
  private nextId = 1;

  constructor(readonly chapters: Chapter[], game: Game, readonly options: Options = {}) {
    this.view = {
      mode: 'start', chapter: 0, said: 0, title: false, stamp: false, done: [], paused: false, voice: true, sound: true, piece: 'ship', game,
      cash: cashOf(game), purses: false, line: '', speaking: false, mood: 'calm', shot: WHOLE_BOARD, picture: null, aside: false, ask: null, jailBars: false,
      coins: [], party: false,
    };
  }

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  set(part: Partial<View>): void {
    this.view = { ...this.view, ...part };
    for (const listener of this.listeners) listener();
  }

  // What the viewer can do

  choosePiece(piece: Piece): void {
    this.set({ piece });
  }

  /** Plays from this chapter to the end. Whatever was going on is dropped. */
  playFrom(chapter: number): Promise<void> {
    this.drop();
    this.audio.open();
    this.audio.setPlaying(true);
    this.set({ mode: 'playing', paused: false, party: false });
    return this.playAll(new Run(this), chapter);
  }

  private async playAll(run: Run, from: number): Promise<void> {
    for (let chapter = from; chapter < this.chapters.length; chapter++) {
      this.set({
        chapter, said: 0, title: true, stamp: false, picture: null, ask: null, jailBars: false, coins: [], line: '', speaking: false, mood: 'calm',
        purses: false, party: false,
      });
      this.audio.play('whoosh');
      await this.sleep(2100);
      this.set({ title: false });
      await this.chapters[chapter]!.play(run);
      this.set({ stamp: true, picture: null, ask: null, line: '', done: [...new Set([...this.view.done, chapter])] });
      this.audio.play('stamp');
      await this.sleep(1500);
      this.set({ stamp: false });
    }
    this.audio.play('fanfare');
    this.set({ mode: 'end', party: true, mood: 'happy' });
  }

  setPaused(paused: boolean): void {
    if (this.view.mode !== 'playing' || paused === this.view.paused) return;
    this.set({ paused });
    this.audio.setPlaying(!paused);
    if (paused) {
      this.line?.halt();
      for (const sleeper of this.sleepers) {
        clearTimeout(sleeper.timer);
        sleeper.left -= Date.now() - sleeper.since;
      }
    } else {
      this.line?.start();
      for (const sleeper of this.sleepers) this.start(sleeper);
    }
  }

  /** Goes on to the next line. */
  skipLine(): void {
    if (this.view.paused) this.setPaused(false);
    this.line?.finish();
  }

  setVoice(voice: boolean): void {
    this.set({ voice });
    if (this.view.paused || !this.line) return;
    this.line.halt();
    this.line.start();
  }

  setSound(sound: boolean): void {
    this.set({ sound });
    this.audio.setOn(sound);
  }

  answer(id: string): void {
    const { ask, paused } = this.view;
    if (!ask || !this.reply || ![...ask.choices.map((choice) => choice.id), ...ask.inPicture].includes(id)) return;
    if (paused) this.setPaused(false);
    const { reply } = this;
    this.reply = null;
    this.line?.finish();
    this.audio.play('pop');
    this.set({ ask: null });
    reply(id);
  }

  tapTile(index: number): void {
    const { ask, game } = this.view;
    if (ask?.tap == null) return;
    if (ask.tap === index) return this.answer('tap');
    this.audio.play('wrong');
    const { tiles } = game.data.board;
    void this.narrate(`That is ${tiles[index]!.name}. Lovely, but I meant ${tiles[ask.tap]!.name}.`);
  }

  dispose(): void {
    this.drop();
    this.audio.close();
  }

  // What a run needs

  private drop(): void {
    // Nothing that a dropped run is waiting for will ever happen, so it stops where it is.
    this.line?.halt();
    this.line = null;
    this.reply = null;
    for (const { timer } of this.sleepers) clearTimeout(timer);
    this.sleepers = [];
  }

  private start(sleeper: Sleeper): void {
    sleeper.since = Date.now();
    sleeper.timer = setTimeout(() => {
      this.sleepers = this.sleepers.filter((other) => other !== sleeper);
      sleeper.wake();
    }, Math.max(0, sleeper.left));
  }

  sleep(time: number): Promise<void> {
    if (this.options.answer) return Promise.resolve();
    return new Promise((wake) => {
      const sleeper: Sleeper = { left: time, since: Date.now(), timer: undefined, wake };
      this.sleepers.push(sleeper);
      if (!this.view.paused) this.start(sleeper);
    });
  }

  narrate(text: string): Promise<void> {
    this.line?.finish();
    this.set({ line: text, speaking: true });
    if (this.options.answer) return Promise.resolve();
    return new Promise((resolve) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const halt = () => {
        clearTimeout(timer);
        this.speech.stop();
        this.set({ speaking: false });
      };
      const finish = () => {
        if (this.line !== line) return;
        this.line = null;
        halt();
        resolve();
      };
      const start = () => {
        this.set({ speaking: true });
        if (this.view.voice && this.speech.available) this.speech.speak(text, finish);
        else timer = setTimeout(finish, readingTime(text));
      };
      const line = { start, halt, finish };
      this.line = line;
      if (!this.view.paused) start();
    });
  }

  question(ask: Ask): Promise<string> {
    this.set({ ask });
    if (this.options.answer) {
      const answer = this.options.answer(ask, this.view);
      this.set({ ask: null });
      return Promise.resolve(answer);
    }
    void this.sleep(14_000).then(() => {
      if (this.view.ask !== ask || this.view.speaking) return;
      const where = ask.tap !== null ? 'Tap the shining tile on the board.' : ask.choices.length > 0 ? 'Press one of the buttons.' : 'Press something in the picture.';
      void this.narrate(`Psst! It is your turn. ${where}`);
    });
    return new Promise((reply) => { this.reply = reply; });
  }

  throwCoins(from: string, to: string, count: number): void {
    const id = this.nextId++;
    this.audio.play('coin');
    this.set({ coins: [...this.view.coins, { id, from, to, count }] });
    if (this.options.answer) return;
    setTimeout(() => this.set({ coins: this.view.coins.filter((coins) => coins.id !== id) }), 2600);
  }
}

/** What a chapter can do. Chapters are written as a list of these, from top to bottom. */
export class Run {
  constructor(private readonly show: Show) {}

  get game(): Game { return this.show.view.game; }
  get piece(): Piece { return this.show.view.piece; }

  async say(text: string, mood?: Mood): Promise<void> {
    this.show.set({ said: this.show.view.said + 1, ...(mood && { mood }) });
    await this.show.narrate(text);
    await this.show.sleep(280);
  }
  wait(time: number): Promise<void> { return this.show.sleep(time); }

  /** Says a line and waits for an answer. The viewer does not have to hear the end of it. */
  async ask(text: string, choices: Record<string, string>, extra: { tap?: number; inPicture?: string[]; mood?: Mood } = {}): Promise<string> {
    this.show.set({ said: this.show.view.said + 1, ...(extra.mood && { mood: extra.mood }) });
    void this.show.narrate(text);
    return this.show.question({
      choices: Object.entries(choices).map(([id, label]) => ({ id, label })), tap: extra.tap ?? null,
      inPicture: [...(extra.inPicture ?? []), ...(extra.tap === undefined ? [] : ['tap'])],
    });
  }

  look(shot: Shot = WHOLE_BOARD): void { this.show.set({ shot }); }
  mood(mood: Mood): void { this.show.set({ mood }); }
  picture(picture: ReactNode, aside = false): void { this.show.set({ picture, aside }); }
  purses(purses: boolean): void { this.show.set({ purses }); }
  jailBars(jailBars: boolean): void {
    if (jailBars !== this.show.view.jailBars) this.show.audio.play('bars');
    this.show.set({ jailBars });
  }
  sound(effect: Effect): void { this.show.audio.play(effect); }
  party(party: boolean): void { this.show.set({ party }); }

  /** Changes the game as it is, for a new example. */
  setGame(game: Game): void { this.show.set({ game, cash: cashOf(game) }); }

  /** Plays a real move, with the real rules. */
  act(playerId: string, move: Move): void { this.setGame(applyAction(this.game, { ...move, playerId } as Action, 0)); }

  coins(from: string, to: string, count = 8): void { this.show.throwCoins(from, to, count); }

  /** The current player throws these dice, and the camera follows the piece. */
  async roll(dice: [number, number], prepare: (game: Game, dice: [number, number]) => Game, landed?: () => void): Promise<void> {
    const before = prepare(this.game, dice);
    const { currentPlayerId } = before.state;
    const after = applyAction(before, { type: 'rollDice', playerId: currentPlayerId }, 0);
    const [from, to] = [playerById(before.state, currentPlayerId), playerById(after.state, currentPlayerId)];
    this.look();
    await this.wait(from.position === to.position ? 0 : 500);
    this.sound('dice');
    // The purses wait until the piece has arrived.
    this.show.set({ game: after });
    await this.wait(DICE_TIME);
    landed?.();
    const steps = (to.position - from.position + 40) % 40;
    if (steps > 0) {
      this.look({ at: [to.position], zoom: 1.75 });
      await this.wait(travelTime(to.piece, steps, to.inJail) + 250);
    }
    this.show.set({ cash: cashOf(after) });
  }
}
