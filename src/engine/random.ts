/** Seeded random numbers (mulberry32). The seed lives in the game state, so the same game always replays the same way. */
export interface RandomSource {
  randomSeed: number;
}

/** Returns a whole number from 0 to max - 1 and moves the seed on. */
export function randomInt(source: RandomSource, max: number): number {
  source.randomSeed = (source.randomSeed + 0x6d2b79f5) | 0;
  let t = source.randomSeed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return Math.floor((((t ^ (t >>> 14)) >>> 0) / 2 ** 32) * max);
}

export function rollTwoDice(source: RandomSource): [number, number] {
  return [randomInt(source, 6) + 1, randomInt(source, 6) + 1];
}

export function shuffle<T>(source: RandomSource, items: readonly T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = randomInt(source, i + 1);
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}
