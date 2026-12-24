/**
 * Pure deterministic Mulberry32 PRNG.
 * All functions return the next RNG state alongside their output so the engine
 * stays 100% pure and replayable.
 */

export function normalizeSeed(seed: number): number {
  return (seed >>> 0) || 0x9e3779b9;
}

export function nextFloat(rngState: number): [number, number] {
  let t = (rngState + 0x6d2b79f5) >>> 0;
  const nextState = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const floatVal = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return [floatVal, nextState];
}

export function nextInt(rngState: number, minInclusive: number, maxInclusive: number): [number, number] {
  const [f, nextState] = nextFloat(rngState);
  const span = maxInclusive - minInclusive + 1;
  return [minInclusive + Math.floor(f * span), nextState];
}

export function rollTwoDice(rngState: number): [[number, number], number] {
  const [d1, s1] = nextInt(rngState, 1, 6);
  const [d2, s2] = nextInt(s1, 1, 6);
  return [[d1, d2], s2];
}

export function shuffleArray<T>(items: readonly T[], rngState: number): [T[], number] {
  const copy = [...items];
  let currentRng = rngState;
  for (let i = copy.length - 1; i > 0; i--) {
    const [j, nextState] = nextInt(currentRng, 0, i);
    currentRng = nextState;
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return [copy, currentRng];
}
