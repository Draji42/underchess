/** Tohumlu rastgelelik yardımcıları. Aynı tohum aynı saldırıyı üretir. */

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function between(rng: () => number, min: number, max: number): number {
  return min + rng() * (max - min);
}

export function intBetween(rng: () => number, min: number, max: number): number {
  return Math.floor(between(rng, min, max + 1));
}

export function pick<T>(rng: () => number, items: readonly T[]): T {
  return items[Math.min(items.length - 1, Math.floor(rng() * items.length))];
}

export function shuffle<T>(items: T[], rng: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export interface WeightedOption<T> {
  key: string;
  weight: number;
  value: T;
}

/**
 * Ağırlıklı seçim. Verilen anahtarlar (ör. önceki seçim) mümkünse atlanır;
 * böylece ardışık aynı saldırı/desen spam'i sınırlanır.
 */
export function weightedPick<T>(
  rng: () => number,
  options: readonly WeightedOption<T>[],
  blockedKeys: readonly string[] = [],
): WeightedOption<T> {
  const allowed = options.filter((option) => !blockedKeys.includes(option.key));
  const pool = allowed.length > 0 ? allowed : options;
  const total = pool.reduce((sum, option) => sum + option.weight, 0);
  let roll = rng() * total;
  for (const option of pool) {
    roll -= option.weight;
    if (roll <= 0) return option;
  }
  return pool[pool.length - 1];
}
