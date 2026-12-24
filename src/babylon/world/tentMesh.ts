// src/babylon/world/tentMesh.ts
// A canvas ridge tent: two sloping sides sagging a little between the poles, a closed back and an open front. Flat-shaded, one sheet of it
// (seen from inside as well as out), for merging into a builder's batch.

import { Mesh, type Scene, VertexData } from "@babylonjs/core";

export function tentMesh(scene: Scene, x: number, y: number, z: number, yaw: number, width: number, height: number, length: number): Mesh {
  const w = width / 2;
  const l = length / 2;
  // Local: x across, y up, z along — the mouth at +z. Ridge sagging at its middle, the sides pulled out a touch at theirs.
  const ridge = [
    [0, height, l],
    [0, height * 0.9, 0],
    [0, height, -l],
  ];
  const left = [
    [-w, 0, l],
    [-w * 1.08, 0, 0],
    [-w, 0, -l],
  ];
  const right = [
    [w, 0, l],
    [w * 1.08, 0, 0],
    [w, 0, -l],
  ];
  const tris: number[][][] = [];
  for (let i = 0; i < 2; i++) {
    tris.push([left[i], ridge[i], ridge[i + 1]], [left[i], ridge[i + 1], left[i + 1]]);
    tris.push([right[i], ridge[i + 1], ridge[i]], [right[i], right[i + 1], ridge[i + 1]]);
  }
  tris.push([left[2], ridge[2], right[2]]);
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const positions: number[] = [];
  const indices: number[] = [];
  const put = (p: number[]) => positions.push(x + p[0] * cos + p[2] * sin, y + p[1], z - p[0] * sin + p[2] * cos);
  for (const [a, b, c] of tris) {
    for (const [p, q, r] of [
      [a, b, c],
      [a, c, b],
    ]) {
      const at = positions.length / 3;
      put(p);
      put(q);
      put(r);
      indices.push(at, at + 1, at + 2);
    }
  }
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  data.normals = normals;
  data.uvs = positions.flatMap((_, i) => (i % 3 === 0 ? [positions[i] * 0.3, positions[i + 1] * 0.3] : []));
  const mesh = new Mesh("tent", scene);
  data.applyToMesh(mesh);
  return mesh;
}
