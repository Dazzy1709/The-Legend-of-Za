"""Procedural, biomechanics-based horse animations with foot-planting IK.

Coordinates: glTF, horse faces -X, Y up. Animations are "in place": the ground slides
backwards under the hooves at the gait's speed, so in a game you move the horse forward
at that speed (printed when this runs) and the hooves don't skate.

Angle convention for legs (2D, side view): angle measured from straight down,
positive = pointing backwards (+X). A rotation of +t about +Z adds t to that angle.
"""
import sys; sys.path.insert(0, ".")
import numpy as np
from skeleton import J, NAMES, G, FRONT, HIND

FPS = 30
rad, deg = np.radians, np.degrees

def d(a):            # unit vector for angle a (radians) from straight down
    return np.array([np.sin(a), -np.cos(a)])
def ang(v):          # angle of 2D vector v
    return np.arctan2(v[0], -v[1])
def rot2(v, t):
    c, s = np.cos(t), np.sin(t)
    return np.array([c * v[0] - s * v[1], s * v[0] + c * v[1]])
def P2(n):
    return np.array(J[n]["pos"][:2])

# ---------------------------------------------------------------- leg geometry
class Leg:
    def __init__(self, s):
        self.s = s; self.front = s[0] == "F"
        names = ([f"{s}_shoulder", f"{s}_forearm", f"{s}_cannon", f"{s}_hoof"] if self.front
                 else [f"{s}_thigh", f"{s}_gaskin", f"{s}_cannon", f"{s}_hoof"])
        self.names = names
        pts = [P2(n) for n in names] + [np.array(J[names[3]]["end"][:2])]
        self.L = [np.linalg.norm(pts[i + 1] - pts[i]) for i in range(4)]
        self.abind = [ang(pts[i + 1] - pts[i]) for i in range(4)]
        self.pivot0 = pts[0]
        self.parent = "chest" if self.front else "hips"
        self.toe0 = pts[4]
        if not self.front:
            self.srel0 = self.abind[1] - self.abind[0]     # stifle angle (thigh -> gaskin)
            self.hrel0 = self.abind[2] - self.abind[1]     # hock angle (gaskin -> cannon)

    # front: 2-bone IK (shoulder bone, elbow->fetlock with knee flex k)
    def solve_front(self, S, F, k, phi):
        l1, l2, l3 = self.L[0], self.L[1], self.L[2]
        L2 = np.sqrt(l2 * l2 + l3 * l3 + 2 * l2 * l3 * np.cos(k))
        dl = np.arctan2(l3 * np.sin(k), l2 + l3 * np.cos(k))
        v = F - S; D = np.linalg.norm(v)
        Dc = np.clip(D, abs(l1 - L2) + 1e-4, l1 + L2 - 1e-4)
        al = np.arccos(np.clip((l1 * l1 + Dc * Dc - L2 * L2) / (2 * l1 * Dc), -1, 1))
        a_sh = ang(v) + al                         # elbow sits behind the line
        E = S + l1 * d(a_sh)
        a_v = ang(F - E) if D > abs(l1 - L2) else a_sh
        a_fa = a_v - dl
        return [a_sh, a_fa, a_fa + k], D - Dc

    # hind: stifle + hock flex together (reciprocal apparatus); f = extra flexion
    def hind_vec(self, f):
        l1, l2, l3 = self.L[0], self.L[1], self.L[2]
        sr, hr = self.srel0 + f, self.hrel0 - f
        return l1 * d(0) + l2 * d(sr) + l3 * d(sr + hr)
    def hind_len(self, f):
        return np.linalg.norm(self.hind_vec(f))
    def solve_hind(self, H, F):
        v = F - H; D = np.linalg.norm(v)
        lo, hi = rad(-28), rad(115)                # max extension .. max flexion
        Dmax, Dmin = self.hind_len(lo), self.hind_len(hi)
        Dc = np.clip(D, Dmin, Dmax)
        for _ in range(40):                        # length shrinks as f grows
            m = 0.5 * (lo + hi)
            if self.hind_len(m) > Dc: lo = m
            else: hi = m
        f = 0.5 * (lo + hi)
        a_th = ang(v) - ang(self.hind_vec(f))
        a_ga = a_th + self.srel0 + f
        return [a_th, a_ga, a_ga + self.hrel0 - f], D - Dc
    def max_reach(self, k=0.0):
        if self.front:
            l1, l2, l3 = self.L[0], self.L[1], self.L[2]
            return l1 + np.sqrt(l2 * l2 + l3 * l3 + 2 * l2 * l3 * np.cos(k))
        return self.hind_len(rad(-28))

LEGS = {s: Leg(s) for s in ["FL", "FR", "BL", "BR"]}
# shared neutral toe x so left/right move symmetrically
NEUTRAL_X = {"F": np.mean([LEGS["FL"].toe0[0], LEGS["FR"].toe0[0]]) - 0.02,
             "B": np.mean([LEGS["BL"].toe0[0], LEGS["BR"].toe0[0]])}
PASTERN0 = {"F": np.mean([LEGS["FL"].abind[3], LEGS["FR"].abind[3]]),
            "B": np.mean([LEGS["BL"].abind[3], LEGS["BR"].abind[3]])}

# ---------------------------------------------------------------- body FK
def body_frames(rootT, th_h, th_s, th_c):
    """world (x,y) and angle of hips, chest frames for given root translation + pitches."""
    root = np.array([0.0, G]) + rootT
    hips = root + (P2("hips") - np.array([0, G]))
    a_h = th_h
    spine = hips  # same pivot
    a_s = a_h + th_s
    chest = spine + rot2(P2("chest") - P2("spine"), a_s)
    a_c = a_s + th_c
    return {"hips": (hips, a_h), "chest": (chest, a_c)}

def pivot_world(leg, frames):
    o, a = frames[leg.parent]
    return o + rot2(leg.pivot0 - P2(leg.parent), a), a

def leg_pose(leg, frames, toe, a_pa, k=0.0):
    """IK: toe target (world 2D), pastern world angle, knee flex (front). -> local Z rotations"""
    piv, phi = pivot_world(leg, frames)
    F = toe - leg.L[3] * d(a_pa)                    # fetlock target
    if leg.front:
        a3, err = leg.solve_front(piv, F, k, phi)
    else:
        a3, err = leg.solve_hind(piv, F)
    a = a3 + [a_pa]
    loc = [(a[0] - phi) - leg.abind[0]] + [(a[i] - a[i - 1]) - (leg.abind[i] - leg.abind[i - 1]) for i in range(1, 4)]
    return loc, err

def reach_ok(leg, frames, toe, a_pa, k=0.0, margin=0.004):
    piv, _ = pivot_world(leg, frames)
    F = toe - leg.L[3] * d(a_pa)
    return np.linalg.norm(F - piv) <= leg.max_reach(k) - margin

# ---------------------------------------------------------------- helpers
def quat_z(t):  return np.array([0, 0, np.sin(t / 2), np.cos(t / 2)])
def quat_mul(a, b):
    x1, y1, z1, w1 = a; x2, y2, z2, w2 = b
    return np.array([w1*x2 + x1*w2 + y1*z2 - z1*y2, w1*y2 - x1*z2 + y1*w2 + z1*x2,
                     w1*z2 + x1*y2 - y1*x2 + z1*w2, w1*w2 - x1*x2 - y1*y2 - z1*z2])
def quat_euler(z=0.0, y=0.0, x=0.0):   # radians, applied Y(yaw) * Z(pitch) * X(roll)
    qy = np.array([0, np.sin(y / 2), 0, np.cos(y / 2)])
    qx = np.array([np.sin(x / 2), 0, 0, np.cos(x / 2)])
    return quat_mul(quat_mul(qy, quat_z(z)), qx)
def smooth(u):  u = np.clip(u, 0, 1); return u * u * (3 - 2 * u)
def wrap(p):    return p % 1.0
def circ_blur(a, r):
    if r <= 0: return a
    k = np.exp(-0.5 * (np.arange(-3 * r, 3 * r + 1) / r) ** 2); k /= k.sum()
    pad = np.r_[a[-3 * r:], a, a[:3 * r]]
    return np.convolve(pad, k, "valid")

def tail_wave(t, period, base=(0, 0, 0, 0), swing_z=0.0, swing_y=0.0, base_lag=0.12):
    """Tail rotations. base = extra angle each bone adds to the one above it (radians),
    so the tail forms a smooth arc. On top, a wave travels down the tail with a delay
    per bone, so the hair follows the body's motion instead of moving as one stiff piece."""
    out = {}
    w = 2 * np.pi / period
    for i in range(4):
        lag = i * base_lag * period
        z = base[i] + swing_z * [0.3, 0.6, 0.85, 1.0][i] * np.sin(w * (t - lag))
        y = swing_y * [0.3, 0.6, 0.9, 1.0][i] * np.sin(w * (t - lag) + 0.6)
        out[f"tail{i+1}"] = (z, y)
    return out

# ---------------------------------------------------------------- gait generator
def gait(name, period, stride, offsets, duty, lift_h, knee_max, fetlock_flex, breakover,
         body, tail, root_base=0.0, suspension=None, reach_fwd=None):
    """offsets/duty per leg: phase of touchdown and stance fraction (0..1)."""
    T = int(round(period * FPS)); times = np.arange(T + 1) / FPS
    v = stride / period                                   # ground speed (units/s)
    N = T + 1
    rot = {n: np.zeros((N, 4)) for n in NAMES}
    for n in NAMES: rot[n][:, 3] = 1
    pose = []
    # body curves
    th = {k: np.array([body[k](t / period) for t in times]) for k in ("hips", "spine", "chest", "neck1", "neck2", "head", "y")}
    roll = np.array([body.get("roll", lambda p: 0)(t / period) for t in times])
    # first pass: feasible root height so every planted hoof can reach the ground
    def leg_target(s, p):
        leg = LEGS[s]; fb = s[0]; ph = wrap(p - offsets[s]); D = duty[s]
        sweep = v * D * period
        fwd = reach_fwd[fb] if reach_fwd else 0.0
        x_td = NEUTRAL_X[fb] - sweep / 2 - fwd
        x_lo = x_td + sweep
        a0 = PASTERN0[fb]
        if ph < D:                                       # stance: toe planted, slides back
            u = ph / D
            x = x_td + sweep * u
            bo = smooth((u - (1 - breakover)) / breakover) if breakover > 0 else 0
            a_pa = a0 - rad(6 if name == "walk" else 14) * np.sin(np.pi * u) * (1 - bo) + rad(60 if name == "run" else 38) * bo
            return dict(stance=True, toe=np.array([x, G]), a_pa=a_pa, k=0.0)
        s_ = (ph - D) / (1 - D)                          # swing
        a_lo = a0 + rad(60 if name == "run" else 38)
        x = x_lo + (x_td - x_lo) * smooth(s_ ** 0.9)
        h = lift_h[fb] * np.sin(np.pi * np.clip(s_, 0, 1) ** (0.75 if fb == "F" else 0.9))
        flex = np.sin(np.pi * s_ ** 0.8)
        a_pa = (a_lo * (1 - smooth(s_ / 0.3)) + (a0 + fetlock_flex[fb]) * smooth(s_ / 0.3)) * (1 - smooth((s_ - 0.55) / 0.45)) \
               + (a0 - rad(10)) * smooth((s_ - 0.55) / 0.45)
        k = knee_max * flex if fb == "F" else 0.0
        return dict(stance=False, toe=np.array([x, G + h]), a_pa=a_pa, k=k)

    targets = [{s: leg_target(s, t / period) for s in LEGS} for t in times]
    ys = np.zeros(N)
    for i, t in enumerate(times):
        y_des = root_base + th["y"][i]
        lo, hi = -0.5, y_des
        def ok(y):
            fr = body_frames(np.array([0, y]), th["hips"][i], th["spine"][i], th["chest"][i])
            return all(reach_ok(LEGS[s], fr, tg["toe"], tg["a_pa"], tg["k"]) for s, tg in targets[i].items() if tg["stance"])
        if ok(hi): ys[i] = hi; continue
        for _ in range(30):
            m = 0.5 * (lo + hi)
            if ok(m): lo = m
            else: hi = m
        ys[i] = lo
    # smooth the dips without letting the body rise above what's reachable
    des = root_base + th["y"]
    deficit = des - ys
    dil = np.array([deficit[[(i + j) % (N - 1) for j in range(-2, 3)]].max() for i in range(N)])
    sm = circ_blur(dil[:-1], 2)
    ys = des - np.r_[sm, sm[0]]                 # last frame == first frame (seamless loop)
    maxerr = 0.0
    trans = np.zeros((N, 3))
    for i, t in enumerate(times):
        fr = body_frames(np.array([0, ys[i]]), th["hips"][i], th["spine"][i], th["chest"][i])
        for s, tg in targets[i].items():
            loc, err = leg_pose(LEGS[s], fr, tg["toe"], tg["a_pa"], tg["k"])
            if tg["stance"]: maxerr = max(maxerr, err)
            for n, r in zip(LEGS[s].names, loc): rot[n][i] = quat_z(r)
        trans[i, 1] = ys[i]
        rot["hips"][i] = quat_euler(z=th["hips"][i], x=roll[i])
        rot["spine"][i] = quat_z(th["spine"][i]); rot["chest"][i] = quat_z(th["chest"][i])
        rot["neck1"][i] = quat_z(th["neck1"][i]); rot["neck2"][i] = quat_z(th["neck2"][i]); rot["head"][i] = quat_z(th["head"][i])
        for n, (z, y) in tail(t).items(): rot[n][i] = quat_euler(z=z, y=y)
    print(f"{name}: period {period}s, ground speed {v:.2f} units/s ({v/0.79:.1f} m/s), "
          f"stance reach error max {maxerr*100:.1f} cm(units*100), body dip {(des - ys).max():.3f}")
    return dict(name=name, times=times, rot=rot, trans={"root": trans}, speed=v)


# ---------------------------------------------------------------- keyframed clips
from scipy.interpolate import PchipInterpolator

def curve(keys):
    """keys: [(t, value), ...] -> smooth monotone-preserving function of t"""
    ts, vs = zip(*keys)
    if len(ts) == 1: return lambda t: vs[0]
    f = PchipInterpolator(ts, vs)
    return lambda t: float(f(np.clip(t, ts[0], ts[-1])))

def keyed_clip(name, duration, body, legs, tail, loop=False):
    """body: dict of curves (radians / units). legs: {leg: [(t, mode, x, h, a_pa, k)]}
    mode 'g' = planted: x is world x, h ignored (on ground); consecutive 'g' keys = stance slide
    mode 'b' = airborne: x, h are offsets from the leg's neutral toe in its parent (body) frame."""
    N = int(round(duration * FPS)) + 1
    times = np.linspace(0, duration, N)
    rot = {n: np.tile([0, 0, 0, 1.0], (N, 1)) for n in NAMES}
    th = {k: np.array([body[k](t) for t in times]) for k in ("hips", "spine", "chest", "neck1", "neck2", "head", "y")}
    yaw2 = np.array([body.get("neck2_yaw", lambda t: 0)(t) for t in times])
    yawh = np.array([body.get("head_yaw", lambda t: 0)(t) for t in times])
    roll = np.array([body.get("roll", lambda t: 0)(t) for t in times])

    def frames_at(i, y):
        return body_frames(np.array([0, y]), th["hips"][i], th["spine"][i], th["chest"][i])
    # leg targets per frame (needs body frames, so use design height first; ground keys are world anyway)
    def local_of_world(leg, fr, pw):
        o, a = fr[leg.parent]
        return rot2(pw - o, -a)
    def world_of_local(leg, fr, pl):
        o, a = fr[leg.parent]
        return o + rot2(pl, a)

    def targets(i, y):
        fr = frames_at(i, y); t = times[i]; out = {}
        for s, keys in legs.items():
            leg = LEGS[s]; fb = s[0]
            neutral_w = np.array([NEUTRAL_X[fb], G])
            # neutral toe in parent frame at rest pose
            fr0 = body_frames(np.zeros(2), 0, 0, 0)
            nl = local_of_world(leg, fr0, neutral_w)
            # stance?
            st = None
            for a, b in zip(keys[:-1], keys[1:]):
                if a[1] == "g" and b[1] == "g" and a[0] <= t <= b[0]:
                    u = (t - a[0]) / max(b[0] - a[0], 1e-6)
                    st = (a[2] + (b[2] - a[2]) * u, a[4] + (b[4] - a[4]) * u)
            if st is not None:
                out[s] = dict(stance=True, toe=np.array([st[0], G]), a_pa=st[1], k=0.0)
                continue
            # airborne: interpolate in parent-local coordinates
            loc = []
            for (tk, mode, x, h, apa, k) in keys:
                if mode == "g":
                    j = int(round(tk * FPS)); frk = frames_at(min(j, N - 1), th["y"][min(j, N - 1)])
                    loc.append((tk, *local_of_world(leg, frk, np.array([x, G])), apa, k))
                else:
                    loc.append((tk, nl[0] + x, nl[1] + h, apa, k))
            fx = curve([(l[0], l[1]) for l in loc]); fy = curve([(l[0], l[2]) for l in loc])
            fa = curve([(l[0], l[3]) for l in loc]); fk = curve([(l[0], l[4]) for l in loc])
            toe = world_of_local(leg, fr, np.array([fx(t), fy(t)]))
            toe[1] = max(toe[1], G)
            out[s] = dict(stance=False, toe=toe, a_pa=fa(t), k=fk(t))
        return out

    ys = np.zeros(N); tg_all = []
    for i in range(N):
        y_des = th["y"][i]
        tg = targets(i, y_des)
        def ok(y):
            fr = frames_at(i, y); tg2 = targets(i, y)
            return all(reach_ok(LEGS[s], fr, g["toe"], g["a_pa"], g["k"]) for s, g in tg2.items() if g["stance"])
        if not ok(y_des):
            lo, hi = y_des - 0.4, y_des
            for _ in range(25):
                m = 0.5 * (lo + hi)
                if ok(m): lo = m
                else: hi = m
            ys[i] = lo
        else:
            ys[i] = y_des
    # soften the corrections
    deficit = th["y"] - ys
    k = np.exp(-0.5 * (np.arange(-6, 7) / 2.0) ** 2); k /= k.sum()
    dil = np.array([deficit[max(0, i - 2):i + 3].max() for i in range(N)])
    ys = th["y"] - np.convolve(np.pad(dil, 6, mode="edge"), k, "valid")
    trans = np.zeros((N, 3)); maxerr = 0
    for i, t in enumerate(times):
        fr = frames_at(i, ys[i])
        for s, g in targets(i, ys[i]).items():
            loc, err = leg_pose(LEGS[s], fr, g["toe"], g["a_pa"], g["k"])
            if g["stance"]: maxerr = max(maxerr, err)
            for n, r in zip(LEGS[s].names, loc): rot[n][i] = quat_z(r)
        trans[i, 1] = ys[i]
        rot["hips"][i] = quat_euler(z=th["hips"][i], x=roll[i])
        rot["spine"][i] = quat_z(th["spine"][i]); rot["chest"][i] = quat_z(th["chest"][i])
        rot["neck1"][i] = quat_z(th["neck1"][i])
        rot["neck2"][i] = quat_euler(z=th["neck2"][i], y=yaw2[i])
        rot["head"][i] = quat_euler(z=th["head"][i], y=yawh[i])
        for n, (z, yv) in tail(t).items(): rot[n][i] = quat_euler(z=z, y=yv)
    print(f"{name}: {duration}s, stance reach error max {maxerr:.3f}, max body correction {deficit.max():.3f}")
    return dict(name=name, times=times, rot=rot, trans={"root": trans})


def rest_legs():
    """legs exactly as modelled (standing pose)"""
    return None
