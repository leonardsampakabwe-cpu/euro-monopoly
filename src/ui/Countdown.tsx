import { useEffect, useState } from 'react';

/** The time left in a timed game. It ticks by itself, so the rest of the screen does not have to follow every second. */
export function Countdown({ endsAt, clockOffset }: { endsAt: number; clockOffset: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.ceil((endsAt - now - clockOffset) / 1000);
  // The round is always finished, so everyone gets the same number of turns.
  if (seconds <= 0) return 'Last round';
  const two = (amount: number) => String(amount).padStart(2, '0');
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  return `${hours > 0 ? `${hours}:${two(minutes)}` : minutes}:${two(seconds % 60)} left`;
}
