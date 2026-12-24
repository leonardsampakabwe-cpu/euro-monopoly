import { useState, type ReactNode } from 'react';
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

export function App() {
  const local = useLocalGame();
  const online = useOnlineGame();
  const [screen, setScreen] = useState<Screen>(invitedTo ? 'online' : 'home');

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
  return (
    <Card>
      <h1 className="mb-2 text-4xl font-bold">Euro Monopoly</h1>
      <p className="mb-6 text-lg">Buy cities, build houses and hotels, and play the stock market. 2 to 8 players.</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" onClick={() => setScreen('online')}>Play online</Button>
        <Button onClick={() => setScreen('hotseat')}>{local.session ? 'Continue on this computer' : 'Play on this computer'}</Button>
      </div>
    </Card>
  );
}
