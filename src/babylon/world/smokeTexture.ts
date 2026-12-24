// src/babylon/world/smokeTexture.ts
// A soft, lumpy puff of smoke or mist for particles: many faint blobs heaped together inside a feathered round edge — billowing and
// irregular, not the plain round gradient that read as a flat disc. Drawn once per scene and shared (smoke, fire smoke).

import { DynamicTexture, type Scene } from "@babylonjs/core";

const cache = new WeakMap<Scene, DynamicTexture>();

export function smokePuffTexture(scene: Scene): DynamicTexture {
  const known = cache.get(scene);
  if (known) return known;
  const size = 128;
  const tex = new DynamicTexture("smoke-puff-lumpy", { width: size, height: size }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, size, size);
  // (Seeded: the same puff every game.)
  let seed = 7;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  // The heap: a few big soft lobes, then many small ones round their edges — a billow's lumps.
  const blob = (x: number, y: number, r: number, a: number) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(255,255,255,${a})`);
    g.addColorStop(0.6, `rgba(255,255,255,${a * 0.45})`);
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  };
  for (let i = 0; i < 7; i++) {
    const a = rand() * Math.PI * 2;
    const d = rand() * size * 0.14;
    blob(size / 2 + Math.cos(a) * d, size / 2 + Math.sin(a) * d, size * (0.2 + rand() * 0.12), 0.38);
  }
  for (let i = 0; i < 26; i++) {
    const a = rand() * Math.PI * 2;
    const d = size * (0.12 + rand() * 0.22);
    blob(size / 2 + Math.cos(a) * d, size / 2 + Math.sin(a) * d, size * (0.06 + rand() * 0.1), 0.22 + rand() * 0.2);
  }
  // Feathered to nothing well inside the square: no edge of it ever shows.
  ctx.globalCompositeOperation = "destination-in";
  const mask = ctx.createRadialGradient(size / 2, size / 2, size * 0.18, size / 2, size / 2, size * 0.5);
  mask.addColorStop(0, "rgba(255,255,255,1)");
  mask.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = mask;
  ctx.fillRect(0, 0, size, size);
  ctx.globalCompositeOperation = "source-over";
  tex.hasAlpha = true;
  tex.update();
  cache.set(scene, tex);
  return tex;
}
