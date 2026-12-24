import sys; sys.path.insert(0, ".")
import numpy as np
from anim import gait, tail_wave, rad
import gltf_out

def walk():
    # 4-beat lateral sequence LH, LF, RH, RF, footfalls 25% apart, duty ~0.62
    period = 1.15
    return gait("walk", period=period, stride=1.2,
        offsets={"BL": 0.0, "FL": 0.25, "BR": 0.5, "FR": 0.75},
        duty={"FL": 0.62, "FR": 0.62, "BL": 0.64, "BR": 0.64},
        lift_h={"F": 0.10, "B": 0.075}, knee_max=rad(55),
        fetlock_flex={"F": rad(45), "B": rad(40)}, breakover=0.15,
        body={
            "hips":  lambda p: rad(0.8) * np.sin(4 * np.pi * (p - 0.1)),
            "spine": lambda p: 0.0,
            "chest": lambda p: 0.0,
            # head nods twice per stride, lowest as each forelimb takes weight
            "neck1": lambda p: rad(3) + rad(3.5) * np.sin(4 * np.pi * (p - 0.2)),
            "neck2": lambda p: rad(1.5) * np.sin(4 * np.pi * (p - 0.27)),
            "head":  lambda p: -rad(2.0) * np.sin(4 * np.pi * (p - 0.2)),
            "y":     lambda p: 0.0,
            "roll":  lambda p: rad(1.5) * np.sin(2 * np.pi * (p - 0.1)),
        },
        tail=lambda t: tail_wave(t, period, base=(rad(1.5), 0, 0, 0), swing_z=rad(1), swing_y=rad(2.5), base_lag=0.1))

def run():
    # transverse gallop, right lead: LH, RH, LF, RF(lead) then one suspension phase
    period = 0.5
    return gait("run", period=period, stride=3.2,
        offsets={"BL": 0.0, "BR": 0.10, "FL": 0.32, "FR": 0.42},
        duty={"BL": 0.24, "BR": 0.24, "FL": 0.26, "FR": 0.30},
        lift_h={"F": 0.36, "B": 0.28}, knee_max=rad(105),
        fetlock_flex={"F": rad(62), "B": rad(35)}, breakover=0.2,
        reach_fwd={"F": 0.08, "B": 0.14}, root_base=-0.03,
        body={
            "hips":  lambda p: rad(4.5) * np.sin(2 * np.pi * (p - 0.30)),
            "spine": lambda p: rad(3) * np.sin(2 * np.pi * (p - 0.85)),
            "chest": lambda p: 0.0,
            "neck1": lambda p: rad(9) + rad(10) * np.sin(2 * np.pi * (p - 0.45)),
            "neck2": lambda p: rad(3) * np.sin(2 * np.pi * (p - 0.52)),
            "head":  lambda p: -rad(6) - rad(5) * np.sin(2 * np.pi * (p - 0.45)),
            "y":     lambda p: 0.05 * np.sin(2 * np.pi * (p - 0.61)),
            "roll":  lambda p: rad(2) * np.sin(2 * np.pi * (p - 0.2)),
        },
        tail=lambda t: tail_wave(t, period, base=(rad(5), rad(1.5), rad(0.5), 0),
                                 swing_z=rad(2.5), swing_y=rad(1.5), base_lag=0.16))

from anim import keyed_clip, curve, LEGS, NEUTRAL_X, PASTERN0

def idle():
    # calm standing: ~15 breaths/min, slow look left/right, tiny weight shift, tiny tail swish
    D = 8.0; w = 2 * np.pi
    legs = {s: [(0, "g", L.toe0[0], 0, L.abind[3], 0), (D, "g", L.toe0[0], 0, L.abind[3], 0)]
            for s, L in LEGS.items()}
    body = {
        "hips":  lambda t: 0.0,
        "spine": lambda t: rad(0.35) * np.sin(w * t / 4),
        "chest": lambda t: rad(0.25) * np.sin(w * t / 4 + 0.5),
        "y":     lambda t: 0.003 * np.sin(w * t / 4),
        "neck1": lambda t: rad(2.5) * np.sin(w * t / D - 0.8) + rad(1.0) * np.sin(w * t / 4),
        "neck2": lambda t: rad(1.5) * np.sin(w * t / D - 1.2),
        "head":  lambda t: -rad(2.0) * np.sin(w * t / D - 0.8),
        "neck2_yaw": lambda t: rad(7) * np.sin(w * t / D),
        "head_yaw":  lambda t: rad(5) * np.sin(w * t / D - 0.5),
        "roll":  lambda t: rad(0.6) * np.sin(w * t / D + 1.0),
    }
    tail = lambda t: {f"tail{i+1}": (rad(0.5) * np.sin(w * t / 2.7 - i * 0.5),
                                     rad([0.8, 1.6, 2.4, 3.0][i]) * np.sin(w * t / D * 2 - i * 0.6)) for i in range(4)}
    return keyed_clip("idle", D, body, legs, tail)

def jump():
    NF, NB, PF, PB = NEUTRAL_X["F"], NEUTRAL_X["B"], PASTERN0["F"], PASTERN0["B"]
    k = lambda *pts: curve([(t, rad(v)) for t, v in pts])
    body = {   # angles in degrees; hips + = nose down
        "y":     curve([(0, 0.0), (0.15, -0.035), (0.30, 0.0), (0.44, 0.12), (0.56, 0.32), (0.70, 0.42),
                        (0.84, 0.28), (0.95, 0.04), (1.08, -0.06), (1.25, -0.02), (1.6, 0.0)]),
        "hips":  k((0, 2), (0.15, 5), (0.30, -8), (0.44, -18), (0.56, -11), (0.70, 1), (0.84, 15),
                   (0.95, 19), (1.08, 9), (1.25, -2), (1.6, 0)),
        "spine": k((0, 0), (0.30, -2), (0.44, -3), (0.68, 7), (0.95, 0), (1.6, 0)),
        "chest": k((0, 0), (1.6, 0)),
        "neck1": k((0, 8), (0.15, 13), (0.30, 6), (0.44, 2), (0.62, 18), (0.80, 12), (0.95, -9),
                   (1.15, -3), (1.6, 0)),
        "neck2": k((0, 0), (0.44, -3), (0.60, 5), (0.95, -5), (1.6, 0)),
        "head":  k((0, -3), (0.44, 6), (0.62, -5), (0.95, 5), (1.6, 0)),
    }
    def front(dt, land_dt):
        return [(0.00 + dt, "g", NF - 0.30, 0, PF, 0),
                (0.24 + dt, "g", NF + 0.40, 0, PF + rad(25), 0),
                (0.36 + dt, "b", 0.10, 0.42, rad(60), rad(115)),
                (0.55 + dt, "b", 0.02, 0.55, rad(70), rad(130)),
                (0.72 + dt, "b", -0.05, 0.50, rad(60), rad(115)),
                (0.84 + land_dt, "b", -0.30, 0.12, PF - rad(12), rad(15)),
                (0.90 + land_dt, "g", NF - 0.28, 0, PF - rad(5), 0),
                (1.10 + land_dt, "g", NF + 0.27, 0, PF + rad(25), 0),
                (1.24 + land_dt, "b", -0.05, 0.12, rad(30), rad(60)),
                (1.36 + land_dt, "g", NF, 0, PF, 0),
                (1.60, "g", NF, 0, PF, 0)]
    def hind(dt, land_x):
        return [(0.00, "b", 0.25, 0.20, rad(30), 0),
                (0.14 + dt, "g", NB - 0.30, 0, PB, 0),
                (0.44 + dt, "g", NB + 0.32, 0, PB + rad(35), 0),
                (0.54 + dt, "b", 0.30, 0.22, rad(45), 0),
                (0.70 + dt, "b", 0.00, 0.40, rad(55), 0),
                (0.88 + dt, "b", -0.10, 0.25, rad(20), 0),
                (1.02 + dt, "g", land_x, 0, PB, 0),
                (1.60, "g", NB, 0, PB, 0)]
    legs = {"FL": front(0.0, 0.0),     # left fore: trailing -> leaves first, lands first
            "FR": front(0.04, 0.07),   # right fore: leading -> leaves last, lands second
            "BL": hind(0.0, NB - 0.22),
            "BR": hind(0.03, NB - 0.15)}
    air = curve([(0, 0), (0.45, 0), (0.62, 1), (0.85, 1), (1.05, 0), (1.6, 0)])
    tail = lambda t: {f"tail{i+1}": (rad([3, 1, 0.5, 0][i]) * air(t) + rad([1, 0.5, 0, 0][i]), 0.0) for i in range(4)}
    return keyed_clip("jump", 1.6, body, legs, tail)

if __name__ == "__main__":
    which = sys.argv[1:] or ["idle", "walk", "run", "jump"]
    anims = [globals()[w]() for w in which]
    gltf_out.write("out.glb", anims)
    print("wrote out.glb")
