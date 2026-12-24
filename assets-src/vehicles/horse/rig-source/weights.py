"""Compute skin weights for mainHorse.glb -> weights.npz (JOINTS_0 / WEIGHTS_0 per vertex)."""
import sys; sys.path.insert(0, ".")
import numpy as np
from scipy.sparse import coo_matrix, diags
from scipy.sparse.csgraph import dijkstra
from skeleton import J, NAMES, IDX, LEGS

P = np.load("P.npy").astype(np.float64)
I = np.load("I.npy")
weld = np.load("weld.npy")                      # original vertex -> welded id
nW = weld.max() + 1
# welded positions
PW = np.zeros((nW, 3)); PW[weld] = P

# ---- mesh graph on welded vertices ----
e = np.concatenate([I[:, [0, 1]], I[:, [1, 2]], I[:, [2, 0]]])
e = weld[e]; e = e[e[:, 0] != e[:, 1]]
e = np.unique(np.sort(e, axis=1), axis=0)
L = np.linalg.norm(PW[e[:, 0]] - PW[e[:, 1]], axis=1)
Gd = coo_matrix((np.r_[L, L], (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])), shape=(nW, nW)).tocsr()
A = coo_matrix((np.ones(2 * len(e)), (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])), shape=(nW, nW)).tocsr()
x, y, z = PW.T

# ---- 1) tail vs rest, by geodesic (surface) distance ----
tail_seed = np.where((x > 0.86) & (np.abs(z) < 0.07) & (y > -0.6) & (y < 0.2))[0]
rest_seed = np.where(((x < 0.70) & (y > 0.0)) |
                     ((np.abs(np.abs(z) - 0.13) < 0.04) & (y < -0.3) & (x < 0.80)))[0]
dt = dijkstra(Gd, indices=tail_seed, min_only=True)
dr = dijkstra(Gd, indices=rest_seed, min_only=True)
is_tail = dt < dr
print("tail verts:", is_tail.sum(), "unreached:", np.isinf(np.minimum(dt, dr)).sum())

# ---- 2) radius-normalised distance from every vertex to every bone segment ----
B = len(NAMES)
D = np.full((nW, B), np.inf)
for n, j in J.items():
    if j["r"] == 0: continue
    a, b = np.array(j["pos"]), np.array(j["end"])
    ab = b - a; t = np.clip(((PW - a) @ ab) / (ab @ ab), 0, 1)
    d = np.linalg.norm(PW - (a + t[:, None] * ab), axis=1)
    D[:, IDX[n]] = d / j["r"]

# ---- 3) gating: which bones may influence which vertices ----
allow = np.ones((nW, B), bool)
tail_bones = [IDX[f"tail{i}"] for i in range(1, 5)]
for i in tail_bones:
    allow[~is_tail, i] = False
allow[is_tail] = False
for i in tail_bones: allow[is_tail, i] = True
# around the dock (tail root) let body and tail share, so lifting the tail bends smoothly
dock = np.linalg.norm(PW - np.array(J["tail1"]["pos"]), axis=1) < 0.13
allow[dock, IDX["hips"]] = True
allow[dock, IDX["tail1"]] = True
for s in LEGS:
    side = 1 if s[1] == "L" else -1
    front = s[0] == "F"
    leg_bones = [IDX[n] for n in NAMES if n.startswith(s + "_")]
    ok = (z * side > 0.015) & ((x < 0.25) if front else (x > 0.15))
    for i in leg_bones: allow[~ok, i] = False
D[~allow] = np.inf

# ---- 4) hard assignment, then diffuse across the surface to soften joints ----
lab = np.argmin(D, axis=1)
W = np.zeros((nW, B)); W[np.arange(nW), lab] = 1.0
deg = np.asarray(A.sum(1)).ravel(); Mavg = diags(1 / np.maximum(deg, 1)) @ A
for it in range(30):
    W = 0.5 * W + 0.5 * (Mavg @ W)
    W[~allow] = 0                       # never leak through a gate
    W /= W.sum(1, keepdims=True) + 1e-12

# ---- 4b) extra smoothing along the tail so the hair bends in a curve, not at one hinge
tmask = is_tail | dock
for it in range(120):
    Wn = Mavg @ W
    W[tmask] = 0.5 * W[tmask] + 0.5 * Wn[tmask]
    W[~allow] = 0
    W /= W.sum(1, keepdims=True) + 1e-12

# ---- 5) keep 4 strongest, normalise, map back to original vertices ----
top = np.argsort(-W, axis=1)[:, :4]
tw = np.take_along_axis(W, top, 1); tw[tw < 0.01] = 0
tw /= tw.sum(1, keepdims=True)
J4 = top[weld].astype(np.uint8); W4 = tw[weld].astype(np.float32)
np.savez("weights.npz", joints=J4, weights=W4, lab=lab[weld])
for n in NAMES:
    print(f"{n:12s} dominant verts: {(lab == IDX[n]).sum()}")
