// scripts/build-outfits.mjs
// Dresses the townsfolk: puts together the user's two Quaternius packs — "Universal Base Characters" (the bodies: the head is all of
// them that's used, the clothes covering the rest) and "Modular Character Outfits - Fantasy" (the clothes, whole outfits or parts of
// them mixed) — into whole characters, one .glb each (OUTFITS below: each its clothes, colours, skin, hair). Each comes out ready for
// build-characters (which shrinks, compresses and rigs it for the game):
//
//  - their bones (Unreal's mannequin: pelvis, spine_01, upperarm_l…) renamed as the animation library's Mixamo ones — both stand in
//    the same T-pose, so the clips carry over (Babylon's retargeting matches each bone by its rest pose, not its axes);
//  - the base body cut down to its head and neck (the clothes would only clip through the rest of it);
//  - a light skin worked out for the outfits' bare arms and hands (the pack has only a dark one): the dark texture brought up by as
//    much as the base body's own light skin is lighter than its dark;
//  - a recolour of the clothes where an outfit asks for one (a hue turned).
//
// Run: node scripts/build-outfits.mjs assets-src/characters/quaternius-outfits <out folder>   (the packs' files, flat, textures at 1024)
//      then: npm run characters -- <out>/<id>.glb <id> …

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { mergeDocuments, prune } from "@gltf-transform/functions";
import sharp from "sharp";

const [stage, out] = process.argv.slice(2);
if (!stage || !out) {
  console.error("usage: node scripts/build-outfits.mjs <stage folder> <out folder>");
  process.exit(1);
}
mkdirSync(out, { recursive: true });
const io = new NodeIO();

/** Each outfit: the clothes (whole outfits or parts, by file), a hue turn for the clothes' colour map, the skin, the hair and its colour (sRGB). */
const OUTFITS = {
  villagerMan: { sex: "Male", parts: ["Male_Peasant"], skin: "dark", hairColour: [38, 28, 22], hair: ["Hair_SimpleParted", "Hair_Beard"] },
  villagerWoman: { sex: "Female", parts: ["Female_Peasant"], cloth: "T_Peasant_2_BaseColor", skin: "light", hairColour: [150, 72, 34], hair: ["Hair_Buns"] },
  rangerMan: { sex: "Male", parts: ["Male_Ranger"], skin: "light", hairColour: [92, 62, 40], hair: [] }, // (his hood up: no hair)
  rangerWoman: { sex: "Female", parts: ["Female_Ranger"], drop: /Head_Hood/, cloth: "T_Ranger_3_BaseColor", skin: "dark", hairColour: [24, 20, 20], hair: ["Hair_Long"] },
  // Mixed: a farmhand in a peasant's shirt and trousers with a ranger's boots and shoulder guard, his clothes dyed blue…
  farmhand: {
    sex: "Male",
    parts: ["Male_Peasant_Body", "Male_Peasant_Legs", "Male_Peasant_Arms", "Male_Ranger_Feet_Boots", "Male_Ranger_Acc_Pauldron"],
    hue: 200,
    skin: "light",
    hairColour: [196, 160, 98],
    hair: ["Hair_Buzzed", "Hair_Beard"],
  },
  // …and a traveller: a peasant's dress over a ranger's leggings, boots and shoulder guards, in a warm red.
  traveller: {
    sex: "Female",
    parts: ["Female_Peasant_Body", "Female_Peasant_Arms", "Female_Ranger_Legs", "Female_Ranger_Feet", "Female_Ranger_Acc_Pauldrons"],
    hue: 330,
    skin: "light",
    hairColour: [70, 44, 30],
    hair: ["Hair_BuzzedFemale"],
  },
};

/** Unreal's mannequin bones → the Mixamo names the clips are made for. */
const SIDES = { l: "Left", r: "Right" };
function mixamoName(name) {
  const fixed = { pelvis: "Hips", spine_01: "Spine", spine_02: "Spine1", spine_03: "Spine2", neck_01: "Neck", Head: "Head" }[name];
  if (fixed) return `mixamorig:${fixed}`;
  const m = /^([a-z]+)_(?:(\d\d)_)?(?:leaf_)?([lr])$/.exec(name);
  if (!m) return null;
  const [, part, n, side] = m;
  const s = SIDES[side];
  const limb = { clavicle: "Shoulder", upperarm: "Arm", lowerarm: "ForeArm", hand: "Hand", thigh: "UpLeg", calf: "Leg", foot: "Foot", ball: "ToeBase" }[part];
  if (limb) return `mixamorig:${s}${name.includes("leaf") && part === "ball" ? "Toe_End" : limb}`;
  const finger = { thumb: "Thumb", index: "Index", middle: "Middle", ring: "Ring", pinky: "Pinky" }[part];
  if (finger && n) return `mixamorig:${s}Hand${finger}${Number(n)}`;
  return null;
}

/** The base body cut to its head and neck: every triangle not hung (mostly) on those dropped. */
function keepHead(doc) {
  const root = doc.getRoot();
  for (const node of root.listNodes()) {
    const skin = node.getSkin();
    const mesh = node.getMesh();
    if (!skin || !mesh) continue;
    const joints = skin.listJoints();
    const head = new Set(joints.map((j, i) => (/^(Head|neck_01)$/.test(j.getName()) ? i : -1)).filter((i) => i >= 0));
    for (const prim of mesh.listPrimitives()) {
      const J = prim.getAttribute("JOINTS_0");
      const W = prim.getAttribute("WEIGHTS_0");
      const index = prim.getIndices();
      if (!J || !W || !index) continue;
      const j = [];
      const w = [];
      const onHead = (v) => {
        J.getElement(v, j);
        W.getElement(v, w);
        return head.has(j[w.indexOf(Math.max(...w))]);
      };
      const keep = [];
      for (let t = 0; t < index.getCount(); t += 3) {
        const tri = [index.getScalar(t), index.getScalar(t + 1), index.getScalar(t + 2)];
        if (tri.every(onHead)) keep.push(...tri);
      }
      index.setArray(new Uint32Array(keep));
    }
  }
}

/** A PNG with each channel scaled (×) — or a hue turned. */
async function recolour(file, { scale, hue }) {
  let img = sharp(file);
  if (scale) img = img.linear(scale, [0, 0, 0]);
  if (hue) img = img.modulate({ hue });
  return new Uint8Array(await img.png().toBuffer());
}

/** How much lighter the light skin is than the dark, per channel (from the base bodies' own two). */
async function lightening(sex) {
  const mean = async (f) => (await sharp(join(stage, f)).stats()).channels.slice(0, 3).map((c) => c.mean);
  const light = await mean(sex === "Male" ? "T_Superhero_Male_Ligh.png" : "T_Superhero_Female_Light_BaseColor.png");
  const dark = await mean(sex === "Male" ? "T_Superhero_Male_Dark.png" : "T_Superhero_Female_Dark_BaseColor.png");
  return light.map((l, i) => l / dark[i]);
}

async function build(id, o) {
  const doc = await io.read(join(stage, `Superhero_${o.sex}_FullBody.gltf`));
  keepHead(doc);
  for (const f of [...o.parts, ...o.hair, o.sex === "Male" ? "Eyebrows_Regular" : "Eyebrows_Female"]) mergeDocuments(doc, await io.read(join(stage, `${f}.gltf`)));
  const root = doc.getRoot();
  // Everything in the one scene.
  const [scene, ...others] = root.listScenes();
  for (const other of others) {
    for (const child of other.listChildren()) scene.addChild(child);
    other.dispose();
  }
  if (o.drop) for (const node of root.listNodes()) if (o.drop.test(node.getMesh()?.getName() ?? "")) node.dispose();
  // The bones as Mixamo's.
  for (const node of root.listNodes()) {
    const name = mixamoName(node.getName());
    if (name) node.setName(name);
  }
  // The skin: the head's (and the bare arms' and hands') colour maps.
  const skinScale = o.skin === "light" ? await lightening(o.sex) : null;
  // The hair (and brows): the pack's hair maps are a plain grey, tinted by the material — to this one's colour.
  const linear = (c) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const grey = linear(142);
  for (const mat of root.listMaterials()) if (/^MI_Hair/.test(mat.getName())) mat.setBaseColorFactor([...o.hairColour.map((c) => Math.min(1, linear(c) / grey)), 1]);
  for (const mat of root.listMaterials()) {
    const tex = mat.getBaseColorTexture();
    if (!tex) continue;
    const uri = tex.getURI();
    if (/Superhero/.test(mat.getName()))
      tex.setImage(
        new Uint8Array(
          await sharp(
            join(
              stage,
              o.skin === "light"
                ? o.sex === "Male"
                  ? "T_Superhero_Male_Ligh.png"
                  : "T_Superhero_Female_Light_BaseColor.png"
                : o.sex === "Male"
                  ? "T_Superhero_Male_Dark.png"
                  : "T_Superhero_Female_Dark_BaseColor.png",
            ),
          )
            .png()
            .toBuffer(),
        ),
      );
    else if (/Regular/.test(mat.getName()) && skinScale) tex.setImage(await recolour(join(stage, uri), { scale: skinScale }));
    else if (/Peasant|Ranger/.test(mat.getName()) && (o.cloth || o.hue)) {
      const base = o.cloth && uri.startsWith(o.cloth.replace(/_\d_BaseColor$|_BaseColor$/, "")) ? `${o.cloth}.png` : uri;
      tex.setImage(await recolour(join(stage, base), { hue: o.hue }));
    }
    tex.setURI(`${id}_${uri}`); // (a texture per character: the same file recoloured twice mustn't be merged into one)
  }
  // (One buffer for it all, as a .glb holds.)
  const [buffer, ...extra] = root.listBuffers();
  for (const accessor of root.listAccessors()) accessor.setBuffer(buffer);
  for (const b of extra) b.dispose();
  await doc.transform(prune());
  const file = join(out, `${id}.glb`);
  await io.write(file, doc);
  console.log(`${id}: ${root.listMeshes().length} meshes, ${root.listSkins().length} skins`);
}

for (const [id, o] of Object.entries(OUTFITS)) await build(id, o);
