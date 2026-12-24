// src/babylon/world/SurfaceGrain.ts
// Nothing in the world is a flat, perfectly even colour: every lit surface that has no texture of its own (the detail on the houses,
// the trims, posts, crates, rims — built cheaply in plain colours) is given one shared, faint grain — a little mottling and wear at
// several scales — so it reads as a material (painted wood, plaster, metal) rather than as plastic. One small texture for all of
// them; whatever already has its own texture, glows or is see-through is left as it is.

import { type Material, PBRMaterial, type Scene, StandardMaterial, Texture, DynamicTexture } from "@babylonjs/core";

/** How many times the grain repeats across a face's 0–1 texture space (a face is a box's side — most of them a metre or two). */
const GRAIN_REPEAT = 3;

/** Gives every lit, untextured, solid material in `scene` the grain — now, and each one added later (once it's been set up). */
export function applySurfaceGrain(scene: Scene) {
  const grain = grainTexture(scene);
  for (const m of scene.materials) dress(m, grain);
  // A material's look is set up after it's made (its colour, its texture, its glow) — so it's looked at a moment later.
  scene.onNewMaterialAddedObservable.add((m) => setTimeout(() => dress(m, grain), 0));
}

function dress(m: Material, grain: Texture) {
  if (m.isFrozen || m.alpha < 1) return;
  if (m instanceof StandardMaterial) {
    if (m.diffuseTexture || m.emissiveTexture || m.opacityTexture || m.disableLighting) return;
    if (m.emissiveColor.r + m.emissiveColor.g + m.emissiveColor.b > 0.6) return; // (a glow)
    m.diffuseTexture = grain;
  } else if (m instanceof PBRMaterial) {
    if (m.albedoTexture || m.emissiveTexture || m.opacityTexture || m.unlit) return;
    if (m.emissiveColor.r + m.emissiveColor.g + m.emissiveColor.b > 0.6) return;
    m.albedoTexture = grain;
  }
}

/**
 * The grain: soft mottling (large blotches and finer speckle, a few scratches) in near-white — 0.84 to 1 — so it only shades the
 * colour it's laid over, never tints it. Tiling, 128 px.
 */
function grainTexture(scene: Scene): Texture {
  const size = 128;
  const tex = new DynamicTexture("surface-grain", size, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const img = ctx.createImageData(size, size);
  // Value noise that wraps round the tile at a given cell count.
  const lattice = (cells: number, seed: number) => {
    const v: number[] = [];
    for (let i = 0; i < cells * cells; i++) {
      const s = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453;
      v.push(s - Math.floor(s));
    }
    return (x: number, y: number) => {
      const fx = (x / size) * cells;
      const fy = (y / size) * cells;
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const tx = fx - x0;
      const ty = fy - y0;
      const sx = tx * tx * (3 - 2 * tx);
      const sy = ty * ty * (3 - 2 * ty);
      const at = (i: number, j: number) => v[(((j % cells) + cells) % cells) * cells + (((i % cells) + cells) % cells)];
      const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx;
      const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx;
      return a + (b - a) * sy;
    };
  };
  const blotch = lattice(4, 1);
  const mid = lattice(12, 2);
  const fine = lattice(48, 3);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = blotch(x, y) * 0.5 + mid(x, y) * 0.3 + fine(x, y) * 0.2;
      const shade = Math.round(255 * (0.84 + 0.16 * n));
      const i = (y * size + x) * 4;
      img.data[i] = shade;
      img.data[i + 1] = shade;
      img.data[i + 2] = shade;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  // A few fine scratches and scuffs.
  ctx.strokeStyle = "rgba(0,0,0,0.07)";
  ctx.lineWidth = 1;
  for (let k = 0; k < 14; k++) {
    const s = Math.sin(k * 91.7) * 43758.5453;
    const r = s - Math.floor(s);
    const x = r * size;
    const y = ((r * 7.13) % 1) * size;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 6 + r * 14, y + (r - 0.5) * 6);
    ctx.stroke();
  }
  tex.update();
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = GRAIN_REPEAT;
  tex.vScale = GRAIN_REPEAT;
  return tex;
}
