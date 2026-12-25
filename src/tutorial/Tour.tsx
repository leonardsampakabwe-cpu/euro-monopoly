import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Button, Dialog, PlayerDot } from '../ui/parts';
import { PiecePicker } from '../ui/pieces';
import { BoardView, type Box } from './BoardView';
import { Amount, Stamp } from './pictures';
import { RexStage } from './rexStage';
import { chapters } from './script';
import { Show, type Coins } from './show';
import { parade } from './story';
import './tutorial.css';
import { ShowContext, useDirector, useView } from './useShow';

const BAR = 64;

interface Layout {
  tall: boolean;
  /** Where the board and the pictures go. Rex and the controls have the rest. */
  box: Box;
}

function layoutOf(w: number, h: number): Layout {
  const tall = w < 820 || w / h < 1.1;
  if (!tall) return { tall, box: { x: w * 0.345, y: 96, w: w * 0.655 - 20, h: h - 96 - BAR - 14 } };
  const side = Math.min(w - 16, (h - 72 - BAR) * 0.56);
  return { tall, box: { x: 8, y: 72, w: w - 16, h: side } };
}

function useLayout(): Layout {
  const [size, setSize] = useState(() => [innerWidth, innerHeight] as const);
  useEffect(() => {
    const measure = () => setSize([innerWidth, innerHeight]);
    addEventListener('resize', measure);
    return () => removeEventListener('resize', measure);
  }, []);
  return layoutOf(...size);
}

function Rex({ layout: { tall, box } }: { layout: Layout }) {
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<RexStage | null>(null);
  const mood = useView((view) => view.mood);
  const speaking = useView((view) => view.speaking);
  useEffect(() => {
    try {
      stage.current = new RexStage(host.current!);
    } catch {
      // Without 3D the tour still has his words.
    }
    return () => {
      stage.current?.dispose();
      stage.current = null;
    };
  }, []);
  useEffect(() => {
    if (stage.current) stage.current.acting = { mood, speaking, here: true };
  });
  return (
    <div
      ref={host} aria-hidden className="pointer-events-none absolute z-20"
      style={tall ? { left: -14, bottom: BAR, width: 150, height: Math.min(160, innerHeight - BAR - box.y - box.h - 78) } : { left: 0, bottom: BAR - 6, width: '35%', height: '54%' }}
    />
  );
}

/** What Rex says, with the buttons to answer him. */
function Talk({ layout: { tall, box } }: { layout: Layout }) {
  const show = useDirector();
  const line = useView((view) => view.line);
  const ask = useView((view) => view.ask);
  const mode = useView((view) => view.mode);
  if (mode !== 'playing') return null;
  return (
    <div
      className="absolute z-30 flex flex-col gap-[min(0.75rem,1.4vh)]"
      style={tall
        ? { left: 10, right: 10, top: box.y + box.h + 12, bottom: BAR + 8 }
        : { left: 24, width: '30%', bottom: `calc(54% + ${BAR - 46}px)`, top: 20, justifyContent: 'flex-end' }}
    >
      {line && (
        <div className="relative rounded-2xl bg-panel px-5 py-[min(1rem,1.8vh)] shadow-xl">
          <p key={line} aria-live="polite" className={`font-semibold text-pretty ${tall ? 'text-[clamp(1rem,2.6vh,1.25rem)] leading-snug' : 'text-[clamp(1.2rem,1.95vw,2.1rem)] leading-snug'}`}>
            {line.split(' ').map((word, index) => (
              <span key={index}><span className="tour-word" style={{ '--n': index } as CSSProperties}>{word}</span>{' '}</span>
            ))}
          </p>
          {!tall && !ask?.choices.length && <span className="absolute -bottom-2.5 left-[46%] size-6 rotate-45 bg-panel" />}
        </div>
      )}
      {ask && ask.choices.length > 0 && (
        <div className={`flex flex-wrap gap-2 ${tall ? 'ml-32' : ''}`}>
          {ask.choices.map((choice, index) => (
            <Button
              key={choice.id} variant="primary"
              className={`tour-pop min-h-[min(3rem,7.4vh)]! text-lg ${tall ? 'grow px-3!' : 'px-5!'} ${ask.choices.length === 1 ? 'tour-shine' : ''}`} style={{ animationDelay: `${index * 90}ms` }}
              onClick={() => show.answer(choice.id)}
            >
              {choice.label}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

function Purses({ box }: { box: Box }) {
  const { state } = useView((view) => view.game);
  const cash = useView((view) => view.cash);
  const visible = useView((view) => view.purses && view.mode === 'playing');
  if (!visible) return null;
  return (
    <ul className="absolute top-3 z-30 flex justify-center gap-2 sm:gap-4" style={{ left: box.x, width: box.w }}>
      {state.players.map((player) => (
        <li
          key={player.id} data-purse={player.id}
          className={`tour-pop flex min-w-0 flex-1 items-center gap-2 rounded-2xl bg-panel py-1.5 pr-2 pl-1.5 shadow-lg sm:max-w-60 sm:gap-3 sm:pr-4 ${
            state.currentPlayerId === player.id ? 'ring-4 ring-accent' : ''}`}
        >
          <PlayerDot state={state} playerId={player.id} className="size-10 sm:size-15" />
          <span className="min-w-0">
            <span className="block truncate text-sm sm:text-base">{player.name}</span>
            <strong className="block text-lg leading-tight sm:text-2xl"><Amount value={cash[player.id] ?? player.cash} /></strong>
          </span>
        </li>
      ))}
    </ul>
  );
}

function centerOf(id: string): { x: number; y: number } | null {
  const box = document.querySelector(`[data-purse="${id}"]`)?.getBoundingClientRect();
  return box ? { x: box.left + box.width / 2, y: box.top + box.height / 2 } : null;
}

/** Coins that fly from one purse to another. */
function CoinFlight({ coins: { from, to, count } }: { coins: Coins }) {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const [start, end] = [centerOf(from), centerOf(to)];
    if (!start || !end) return;
    const flights = [...host.current!.children].map((coin, index) => {
      const spread = () => (Math.random() - 0.5) * 90;
      const middle = { x: (start.x + end.x) / 2 + spread() * 1.6, y: Math.max(start.y, end.y) + 90 + Math.random() * 90 };
      const step = (x: number, y: number, size: number, turn: number) => ({ transform: `translate(${x}px, ${y}px) scale(${size}) rotateY(${turn}deg)` });
      return coin.animate(
        [step(start.x, start.y, 0.3, 0), step(middle.x, middle.y, 1.25, 540), { ...step(end.x, end.y, 0.55, 1060), opacity: 1, offset: 0.96 }, { ...step(end.x, end.y, 0.5, 1080), opacity: 0 }],
        { duration: 950 + Math.random() * 250, delay: index * 55, easing: 'ease-in-out', fill: 'both' },
      );
    });
    return () => { for (const flight of flights) flight.cancel(); };
  }, [from, to]);
  return (
    <div ref={host} aria-hidden className="pointer-events-none absolute inset-0 z-50">
      {Array.from({ length: count }, (_, index) => <span key={index} className="tour-coin" style={{ transform: 'translate(-200px, -200px)' }}>€</span>)}
    </div>
  );
}

function Confetti() {
  const [pieces] = useState(() => Array.from({ length: 90 }, () => ({
    left: `${Math.random() * 100}%`, width: 8 + Math.random() * 10, height: 12 + Math.random() * 12,
    backgroundColor: ['#f4c22b', '#d93a37', '#1b56b0', '#2f9e58', '#d6589b', '#ffffff'][Math.floor(Math.random() * 6)],
    '--time': `${3.5 + Math.random() * 3.5}s`, '--wait': `${-Math.random() * 6}s`, '--drift': `${(Math.random() - 0.5) * 240}px`,
  }) as CSSProperties));
  return <div aria-hidden className="pointer-events-none absolute inset-0 z-40 overflow-hidden">{pieces.map((style, index) => <span key={index} className="tour-confetti" style={style} />)}</div>;
}

/** Makes a picture smaller when there is not enough room for it. */
function Fit({ box, children }: { box: Box; children: ReactNode }) {
  const inside = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const measure = () => {
      const { offsetWidth, offsetHeight } = inside.current!;
      if (offsetHeight > 0) setScale(Math.min(1.25, box.w / offsetWidth, box.h / offsetHeight));
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(inside.current!);
    return () => watch.disconnect();
  }, [box.w, box.h]);
  return (
    <div
      ref={inside} className="absolute z-30 w-max"
      style={{ left: box.x + box.w / 2, top: box.y + box.h / 2, maxWidth: Math.max(box.w, 340), transform: `translate(-50%, -50%) scale(${scale})` }}
    >
      {children}
    </div>
  );
}

function Picture({ box }: { box: Box }) {
  const picture = useView((view) => view.picture);
  const aside = useView((view) => view.aside);
  if (!picture) return null;
  // Next to what happens on the board, instead of on top of it.
  if (aside) return <Fit box={{ ...box, x: box.x + box.w * 0.46, w: box.w * 0.54 }}>{picture}</Fit>;
  return (
    <>
      <div className="absolute inset-0 z-20 bg-table-deep/55" />
      <Fit box={box}>{picture}</Fit>
    </>
  );
}

const icons = {
  play: 'M8 5v14l11-7z', pause: 'M7 5h4v14H7zM13 5h4v14h-4z', next: 'M5 5v14l9-7zM15 5h4v14h-4z',
  voice: 'M4 4h16v12h-9l-5 5v-5H4z', sound: 'M3 9v6h4l6 5V4L7 9zM16 8c2 2 2 6 0 8l1.5 1.5c3-3 3-8 0-11z', list: 'M4 5h16v3H4zM4 10.5h16v3H4zM4 16h16v3H4z',
  close: 'M5.6 3.5L12 9.9l6.4-6.4 2.1 2.1L14.1 12l6.4 6.4-2.1 2.1L12 14.1l-6.4 6.4-2.1-2.1L9.9 12 3.5 5.6z',
};

function Control({ icon, label, off, className = '', onClick }: { icon: keyof typeof icons; label: string; off?: boolean; className?: string; onClick: () => void }) {
  return (
    <button
      type="button" aria-label={label} title={label} aria-pressed={off === undefined ? undefined : !off} onClick={onClick}
      className={`relative grid size-11 shrink-0 place-items-center rounded-lg text-panel transition-colors hover:bg-table ${off ? 'opacity-55' : ''} ${className}`}
    >
      <svg viewBox="0 0 24 24" aria-hidden className="size-7"><path d={icons[icon]} fill="currentColor" />{off && <path d="M3 21L21 3" stroke="currentColor" strokeWidth="2.6" />}</svg>
    </button>
  );
}

function Controls({ onList, onClose }: { onList: () => void; onClose: () => void }) {
  const show = useDirector();
  const mode = useView((view) => view.mode);
  const paused = useView((view) => view.paused);
  const voice = useView((view) => view.voice);
  const sound = useView((view) => view.sound);
  const now = useView((view) => view.chapter);
  const said = useView((view) => view.said);
  const done = useView((view) => view.done);
  const playing = mode === 'playing';
  return (
    <div className="absolute inset-x-0 bottom-0 z-40 flex items-center gap-1 bg-table-deep px-2 sm:gap-2 sm:px-4" style={{ height: BAR }}>
      {playing && <Control icon={paused ? 'play' : 'pause'} label={paused ? 'Go on' : 'Pause'} onClick={() => show.setPaused(!paused)} />}
      {playing && <Control icon="next" label="Next line" onClick={() => show.skipLine()} />}
      <div className="flex h-11 min-w-0 flex-1 items-center gap-0.5 sm:gap-1">
        {chapters.map((chapter, index) => {
          const filled = playing && index === now ? Math.min(1, said / chapter.lines) : done.includes(index) ? 1 : 0;
          return (
            <button
              key={chapter.name} type="button" title={chapter.name} aria-label={`Chapter ${index + 1}: ${chapter.name}`} aria-current={playing && index === now}
              className="group grid h-full min-w-0 items-center" style={{ flexGrow: chapter.lines, flexBasis: 0 }} onClick={() => void show.playFrom(index)}
            >
              <span className="block overflow-hidden rounded-full bg-panel/25 group-hover:bg-panel/45">
                <span className="block h-2.5 origin-left rounded-full bg-accent transition-transform duration-300" style={{ transform: `scaleX(${filled})` }} />
              </span>
            </button>
          );
        })}
      </div>
      {playing && <p className="hidden shrink-0 font-semibold text-panel md:block">{chapters[now]!.name}</p>}
      <Control icon="voice" label={voice ? 'Voice is on' : 'Voice is off'} off={!voice} onClick={() => show.setVoice(!voice)} />
      <Control icon="sound" label={sound ? 'Music and sounds are on' : 'Music and sounds are off'} off={!sound} onClick={() => show.setSound(!sound)} />
      <Control icon="list" label="All chapters" onClick={onList} />
      <Control icon="close" label="Back to the game" onClick={onClose} />
    </div>
  );
}

function ChapterList({ onClose }: { onClose: () => void }) {
  const show = useDirector();
  const done = useView((view) => view.done);
  return (
    <Dialog title="All chapters" onClose={onClose} wide>
      <ol className="grid gap-2 sm:grid-cols-2">
        {chapters.map((chapter, index) => (
          <li key={chapter.name}>
            <button
              type="button" className="flex w-full items-center gap-3 rounded-lg border border-line bg-white p-2 text-left hover:border-muted"
              onClick={() => { onClose(); void show.playFrom(index); }}
            >
              <Stamp index={index} name={chapter.name} className={`size-14 shrink-0 ${done.includes(index) ? '' : 'opacity-25'}`} />
              <span className="text-lg font-semibold">{chapter.title}</span>
            </button>
          </li>
        ))}
      </ol>
    </Dialog>
  );
}

function StartScreen({ box, onList }: { box: Box; onList: () => void }) {
  const show = useDirector();
  const piece = useView((view) => view.piece);
  return (
    <Fit box={box}>
      <div className="w-[34rem] max-w-full rounded-2xl bg-panel p-6 shadow-2xl">
        <h1 className="text-5xl leading-none font-bold">The tour with Rex</h1>
        <p className="mt-2 mb-4 text-lg">Learn Euro Monopoly by playing along. Turn on your sound and pick your piece.</p>
        <PiecePicker label="Your piece" seat={0} players={[{ name: 'You', piece, color: 'red' }]} onPick={(next) => show.choosePiece(next)} />
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="primary" className="tour-shine min-h-13! px-8! text-xl" onClick={() => void show.playFrom(0)}>Start the tour</Button>
          <Button className="min-h-13! text-lg" onClick={onList}>Choose a chapter</Button>
        </div>
      </div>
    </Fit>
  );
}

function EndScreen({ box, onList, onClose }: { box: Box; onList: () => void; onClose: () => void }) {
  const show = useDirector();
  const done = useView((view) => view.done);
  return (
    <Fit box={box}>
      <div className="w-[36rem] max-w-full rounded-2xl bg-panel p-6 text-center shadow-2xl">
        <h2 className="text-4xl leading-none font-bold">{done.length === chapters.length ? 'You know everything!' : 'Good trip!'}</h2>
        <p className="mt-2 text-lg">{done.length === chapters.length ? 'Your travel pass is full.' : `You have ${done.length} of ${chapters.length} stamps.`}</p>
        <div className="my-4 grid grid-cols-4 gap-2 rounded-xl bg-board p-3">
          {chapters.map((chapter, index) => (
            <div key={chapter.name} className="tour-pop" style={{ animationDelay: `${index * 120}ms` }}>
              <Stamp index={index} name={chapter.name} className={`w-full ${done.includes(index) ? '' : 'opacity-15'}`} />
            </div>
          ))}
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          <Button variant="primary" className="text-lg" onClick={onClose}>Play the game</Button>
          <Button className="text-lg" onClick={() => void show.playFrom(0)}>Watch again</Button>
          <Button className="text-lg" onClick={onList}>Choose a chapter</Button>
        </div>
      </div>
    </Fit>
  );
}

function Screen({ onClose }: { onClose: () => void }) {
  const show = useDirector();
  const layout = useLayout();
  /** The list of chapters, and whether the tour goes on when it closes. */
  const [list, setList] = useState<{ goOn: boolean } | null>(null);
  const mode = useView((view) => view.mode);
  const title = useView((view) => view.title);
  const stamp = useView((view) => view.stamp);
  const chapter = useView((view) => view.chapter);
  const coins = useView((view) => view.coins);
  const party = useView((view) => view.party);
  const { tall, box } = layout;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLElement && event.target.closest('button, input, dialog')) return;
      if (event.key === ' ') { event.preventDefault(); show.setPaused(!show.view.paused); }
      if (event.key === 'ArrowRight') show.skipLine();
    };
    // Nobody is watching a page in the background.
    const onHide = () => { if (document.hidden) show.setPaused(true); };
    addEventListener('keydown', onKey);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      removeEventListener('keydown', onKey);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, [show]);

  const openList = () => {
    setList({ goOn: mode === 'playing' && !show.view.paused });
    show.setPaused(true);
  };
  const closeList = () => {
    setList(null);
    if (list?.goOn) show.setPaused(false);
  };
  return (
    <main className="tour">
      <BoardView box={box} />
      <div className={`pointer-events-none absolute inset-0 z-10 ${tall ? 'tour-shade-tall' : 'tour-shade'}`} />
      <span data-purse="bank" className="absolute" style={{ left: box.x + box.w / 2, top: box.y + box.h / 2 }} />
      <Picture box={box} />
      <Rex layout={layout} />
      <Purses box={box} />
      <Talk layout={layout} />
      {mode === 'start' && <StartScreen box={tall ? { ...box, y: 12, h: innerHeight - BAR - 180 } : { ...box, y: 16, h: box.h + 80 }} onList={openList} />}
      {mode === 'end' && <EndScreen box={tall ? { ...box, y: 12, h: innerHeight - BAR - 180 } : { ...box, y: 16, h: box.h + 80 }} onList={openList} onClose={onClose} />}
      {coins.map((flight) => <CoinFlight key={flight.id} coins={flight} />)}
      {party && <Confetti />}
      {title && (
        <div className="tour-title-shade absolute inset-0 z-50 grid place-items-center bg-table-deep">
          <div key={chapter} className="tour-title px-6 text-center text-panel">
            <p className="text-2xl font-semibold text-accent">Stop {chapter + 1} of {chapters.length}</p>
            <h2 className="font-condensed text-[clamp(3rem,9vw,8rem)] leading-[0.95] font-semibold text-balance">{chapters[chapter]!.title}</h2>
          </div>
        </div>
      )}
      {stamp && (
        <div className="pointer-events-none absolute inset-0 z-50 grid place-items-center">
          <div className="tour-stamp rounded-full bg-panel/95 p-3 shadow-2xl"><Stamp index={chapter} name={chapters[chapter]!.name} className="size-72" /></div>
        </div>
      )}
      <Controls onList={openList} onClose={onClose} />
      {list && <ChapterList onClose={closeList} />}
    </main>
  );
}

export function Tour({ onClose }: { onClose: () => void }) {
  const [show, setShow] = useState<Show | null>(null);
  useEffect(() => {
    const next = new Show(chapters, parade());
    setShow(next);
    return () => next.dispose();
  }, []);
  return show && <ShowContext value={show}><Screen onClose={onClose} /></ShowContext>;
}
