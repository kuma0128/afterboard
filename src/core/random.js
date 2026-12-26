// Seeded randomness, so the drawn example is the same on every run.

export function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashText(text) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

// Smooth one-dimensional noise in the range -1 to 1.
export function smoothNoise(random) {
  const table = Float32Array.from({ length: 256 }, () => random() * 2 - 1);
  return (t) => {
    const base = Math.floor(t);
    const k = t - base;
    const ease = k * k * (3 - 2 * k);
    const a = table[((base % 256) + 256) % 256];
    const b = table[(((base + 1) % 256) + 256) % 256];
    return a + (b - a) * ease;
  };
}
