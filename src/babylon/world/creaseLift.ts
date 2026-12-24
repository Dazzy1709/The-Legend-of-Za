// src/babylon/world/creaseLift.ts
// A way laid on the land (a road's stones, a lane's cobbles) has its points on the ground — but between two of them the land's own
// mesh, its triangles far bigger and folded where they meet, can rise over the straight line from one to the other (over a ridge or a
// crest), and there the grass comes up through the stones. Here: every edge and every cell of the way's grid looked at in its middle,
// and wherever the ground there stands higher than the way (less its lift), its corners raised just that much — only there, never
// along an even slope (where the way already lies on it).

/**
 * `positions`: the way's grid, `rows` × `cols` points (x, y, z each), row after row. `ground`: the drawn land's height; `lift`: how far
 * over it the way should lie. Raised in place.
 */
export function liftOverCreases(positions: number[], rows: number, cols: number, ground: (x: number, z: number) => number, lift: number) {
  const at = (r: number, c: number) => (r * cols + c) * 3;
  for (let pass = 0; pass < 2; pass++) {
    const raise = new Float32Array(rows * cols);
    const check = (pts: number[]) => {
      let x = 0;
      let y = 0;
      let z = 0;
      for (const k of pts) {
        x += positions[k];
        y += positions[k + 1];
        z += positions[k + 2];
      }
      x /= pts.length;
      y /= pts.length;
      z /= pts.length;
      const over = ground(x, z) + lift * 0.75 - y;
      if (over > 0.005) for (const k of pts) raise[k / 3] = Math.max(raise[k / 3], over);
    };
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        if (r + 1 < rows) check([at(r, c), at(r + 1, c)]);
        if (c + 1 < cols) check([at(r, c), at(r, c + 1)]);
        if (r + 1 < rows && c + 1 < cols) check([at(r, c), at(r + 1, c), at(r, c + 1), at(r + 1, c + 1)]);
      }
    for (let i = 0; i < raise.length; i++) positions[i * 3 + 1] += Math.min(0.6, raise[i]);
  }
}
