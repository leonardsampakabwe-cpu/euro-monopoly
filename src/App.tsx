import { useState, type ComponentType, type ReactNode } from 'react';
import { invitedTo, useOnlineGame } from './online/useOnlineGame';
import { GameScreen } from './ui/GameScreen';
import { HotseatSetup } from './ui/HotseatSetup';
import { Lobby, OnlineHome } from './ui/OnlineScreens';
import { Button } from './ui/parts';
import { useLocalGame } from './ui/useLocalGame';

function Card({ children }: { children: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <div className="w-full max-w-lg rounded-xl bg-panel p-6 shadow-xl md:p-8">{children}</div>
    </main>
  );
}

type Screen = 'home' | 'hotseat' | 'online';

/** The tour with Rex. It is only loaded when someone asks for it, so the game itself starts just as fast. */
function useTutorial() {
  const [Tour, setTour] = useState<ComponentType<{ onClose: () => void }> | null>(null);
  const [status, setStatus] = useState<'ready' | 'loading' | 'failed'>('ready');
  const open = async () => {
    setStatus('loading');
    try {
      const { Tour: loaded } = await import('./tutorial/Tour');
      setTour(() => loaded);
      setStatus('ready');
    } catch {
      setStatus('failed');
    }
  };
  return { Tour, status, open, close: () => setTour(null) };
}

export function App() {
  const local = useLocalGame();
  const online = useOnlineGame();
  const [screen, setScreen] = useState<Screen>(invitedTo ? 'online' : 'home');
  const tutorial = useTutorial();

  if (online.session) return <GameScreen session={online.session} />;
  if (online.seat) {
    return (
      <Card>
        {online.view
          ? <Lobby online={online} view={online.view} seat={online.seat} />
          : <div className="space-y-4"><p role="status">Connecting to room {online.seat.code}.</p><Button onClick={() => void online.leave()}>Cancel</Button></div>}
      </Card>
    );
  }
  if (screen === 'online') return <Card><OnlineHome online={online} onBack={() => setScreen('home')} /></Card>;
  if (screen === 'hotseat') {
    if (local.session) return <GameScreen session={{ ...local.session, leave: () => { local.session!.leave(); setScreen('home'); } }} />;
    return <Card><HotseatSetup onStart={local.start} onBack={() => setScreen('home')} /></Card>;
  }
  if (tutorial.Tour) return <tutorial.Tour onClose={tutorial.close} />;
  return (
    <Card>
      <h1 className="mb-2 text-4xl font-bold">Euro Monopoly</h1>
      <p className="mb-6 text-lg">Buy cities, build houses and hotels, and play the stock market. 2 to 8 players.</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" onClick={() => setScreen('online')}>Play online</Button>
        <Button onClick={() => setScreen('hotseat')}>{local.session ? 'Continue on this computer' : 'Play on this computer'}</Button>
        <Button disabled={tutorial.status === 'loading'} onClick={() => void tutorial.open()}>Tutorial</Button>
      </div>
      {tutorial.status === 'failed' && <p role="alert" className="mt-3 text-danger">The tutorial did not load. Refresh the page and try again.</p>}
    </Card>
  );
}
