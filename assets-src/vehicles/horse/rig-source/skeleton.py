"""Skeleton for mainHorse.glb (glTF coordinates: head toward -X, Y up, left side +Z).

Each joint: name -> (parent, pivot position, segment end used for skinning, skin radius)
The skin radius says how "fat" the body part around the bone is: big for the barrel,
small for the lower legs. Skinning uses distance / radius, so the belly does not get
grabbed by a thin leg bone just because it happens to be close.
"""
G = -0.846  # ground height (lowest hoof vertex)

J = {}
def joint(name, parent, pos, end, radius):
    J[name] = dict(parent=parent, pos=tuple(pos), end=tuple(end), r=radius)

joint("root",   None,    (0, G, 0),          (0, G, 0),            0.0)
joint("hips",   "root",  (0.30, 0.18, 0),    (0.84, 0.24, 0),      0.30)
joint("spine",  "hips",  (0.30, 0.18, 0),    (-0.05, 0.17, 0),     0.30)
joint("chest",  "spine", (-0.05, 0.17, 0),   (-0.40, 0.14, 0),     0.30)
joint("neck1",  "chest", (-0.30, 0.30, 0),   (-0.49, 0.47, 0),     0.17)
joint("neck2",  "neck1", (-0.49, 0.47, 0),   (-0.65, 0.61, 0),     0.14)
joint("head",   "neck2", (-0.65, 0.61, 0),   (-0.98, 0.42, 0),     0.13)

joint("tail1",  "hips",  (0.80, 0.33, 0),    (0.90, 0.15, 0),      0.12)
joint("tail2",  "tail1", (0.90, 0.15, 0),    (0.91, -0.10, 0),     0.08)
joint("tail3",  "tail2", (0.91, -0.10, 0),   (0.92, -0.35, 0),     0.08)
joint("tail4",  "tail3", (0.92, -0.35, 0),   (0.90, -0.62, 0),     0.08)

# Front legs: shoulder (pivot high in the shoulder) -> elbow -> knee -> fetlock -> toe
FRONT = {
    "FL": dict(z=0.12,  sh=(-0.20, 0.36), el=(-0.21, -0.14), kn=(-0.23, -0.46), fe=(-0.235, -0.73), toe=(-0.275, G)),
    "FR": dict(z=-0.13, sh=(-0.20, 0.36), el=(-0.19, -0.14), kn=(-0.135, -0.48), fe=(-0.11, -0.73), toe=(-0.15, G)),
}
for s, L in FRONT.items():
    z = L["z"]
    P = lambda k: (L[k][0], L[k][1], z)
    joint(f"{s}_shoulder", "chest",         P("sh"), P("el"), 0.12)
    joint(f"{s}_forearm",  f"{s}_shoulder", P("el"), P("kn"), 0.065)
    joint(f"{s}_cannon",   f"{s}_forearm",  P("kn"), P("fe"), 0.045)
    joint(f"{s}_hoof",     f"{s}_cannon",   P("fe"), P("toe"), 0.05)

# Hind legs: hip -> stifle -> hock -> fetlock -> toe
HIND = {
    "BL": dict(z=0.13,  hip=(0.62, 0.18), st=(0.58, -0.02), ho=(0.775, -0.37), fe=(0.785, -0.73), toe=(0.745, G)),
    "BR": dict(z=-0.13, hip=(0.60, 0.18), st=(0.50, -0.02), ho=(0.665, -0.38), fe=(0.665, -0.73), toe=(0.60, G)),
}
for s, L in HIND.items():
    z = L["z"]
    P = lambda k: (L[k][0], L[k][1], z)
    joint(f"{s}_thigh",  "hips",         P("hip"), P("st"), 0.16)
    joint(f"{s}_gaskin", f"{s}_thigh",   P("st"),  P("ho"), 0.08)
    joint(f"{s}_cannon", f"{s}_gaskin",  P("ho"),  P("fe"), 0.045)
    joint(f"{s}_hoof",   f"{s}_cannon",  P("fe"),  P("toe"), 0.05)

NAMES = list(J.keys())
IDX = {n: i for i, n in enumerate(NAMES)}
LEGS = ["FL", "FR", "BL", "BR"]
