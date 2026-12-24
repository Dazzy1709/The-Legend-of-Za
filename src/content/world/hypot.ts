// src/content/world/hypot.ts
/** The length of (a, b). Math.hypot does the same but allocates on every call — and the ground's height asks millions of times while the world is built. */
export function hypot(a: number, b: number): number {
  return Math.sqrt(a * a + b * b);
}
