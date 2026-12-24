// src/babylon/world/fastBox.ts
// A plain box mesh, the same as MeshBuilder.CreateBox makes (same corners,
// same order, same UVs) — but worked out once and scaled, where Babylon's
// builds every box from scratch through a few hundred throwaway arrays
// (~25 KB of garbage a box). The towns are made of some 40,000 boxes that
// are merged straight away: that was over a gigabyte of garbage while the
// world is built, which is what a phone's browser tab runs out of.

import { CreateBoxVertexData, Mesh, VertexBuffer, type Scene } from "@babylonjs/core";

interface BoxOptions {
  size?: number;
  width?: number;
  height?: number;
  depth?: number;
}

let unit: { positions: number[]; normals: number[]; uvs: number[]; indices: number[] } | null = null;

export function createBox(name: string, options: BoxOptions, scene: Scene): Mesh {
  if (!unit) {
    const data = CreateBoxVertexData({ size: 1 });
    unit = { positions: Array.from(data.positions!), normals: Array.from(data.normals!), uvs: Array.from(data.uvs!), indices: Array.from(data.indices!) };
  }
  const dims = [options.width || options.size || 1, options.height || options.size || 1, options.depth || options.size || 1];
  const positions = unit.positions.slice();
  for (let i = 0; i < positions.length; i++) positions[i] *= dims[i % 3];
  const mesh = new Mesh(name, scene);
  // Each box its own copies: what's built from them is free to change them in place.
  mesh.setVerticesData(VertexBuffer.PositionKind, positions);
  mesh.setVerticesData(VertexBuffer.NormalKind, unit.normals.slice());
  mesh.setVerticesData(VertexBuffer.UVKind, unit.uvs.slice());
  mesh.setIndices(unit.indices.slice());
  return mesh;
}
