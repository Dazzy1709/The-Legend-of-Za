// scripts/build-animations.mjs
// Bundles the shared humanoid clips (assets-src/animations/humanoid/*.glb, one Mixamo clip each) into the few packs the game
// loads (public/assets/animations/humanoid/<pack>.glb — see animationPack in src/content/animations/humanoidAnimations.ts):
// every clip an animation of its own named after its source file, clips sharing a skeleton where their rest poses agree, bones
// held still at rest left out, keys a straight line between their neighbours would give anyway dropped (resample), rotations
// stored 16-bit, the rest meshopt-compressed.
//
// Run: npm run animations
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { Document, NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, meshopt, prune, resample } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import { ANIMATION_PACKS, HUMANOID_ANIMATION_FILES, animationPack, packedClipName } from "../src/content/animations/humanoidAnimations.ts";

const SRC = "assets-src/animations/humanoid";
const OUT = "public/assets/animations/humanoid";

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });

/** Whether two nodes stand the same way at rest. */
const sameRest = (a, b) => [a.getTranslation(), a.getRotation(), a.getScale()].every((v, k) => v.every((x, i) => Math.abs(x - [b.getTranslation(), b.getRotation(), b.getScale()][k][i]) < 1e-3));

for (const pack of ANIMATION_PACKS) {
  const clips = new Map(); // clip name -> source file (two names on one file: one clip)
  for (const [name, file] of Object.entries(HUMANOID_ANIMATION_FILES)) {
    if (animationPack(name) !== pack) continue;
    // (A clip not converted yet is left out — the game goes on without it — rather than the whole build failing.)
    if (!existsSync(join(SRC, file))) console.warn(`  ${pack}: ${file} missing from ${SRC} — left out`);
    else clips.set(packedClipName(name), file);
  }
  const doc = new Document();
  const buffer = doc.createBuffer();
  const scene = doc.createScene();
  // The skeletons in the pack, by bone name. The downloads don't all share one rest pose (and a clip is retargeted against its own),
  // so a clip goes onto a skeleton standing the way its own does — a new one where none does.
  const skeletons = [];
  let before = 0;
  for (const [clip, file] of clips) {
    const path = join(SRC, file);
    before += statSync(path).size;
    const src = await io.read(path);
    const anim = src.getRoot().listAnimations()[0];
    const srcNodes = src.getRoot().listNodes();
    // (Mixamo sometimes numbers its rig — "mixamorig10:Hips": named as every other clip's, or no skeleton finds a bone in it.)
    for (const node of srcNodes) node.setName(node.getName().replace(/^mixamorig\d+:/, "mixamorig:"));
    let nodes = skeletons.find((bones) => srcNodes.every((n) => !bones.has(n.getName()) || sameRest(n, bones.get(n.getName()))));
    if (!nodes) skeletons.push((nodes = new Map()));
    // A bone the skeleton hasn't got yet (some downloads carry the fingers, some don't) joins it, at its rest pose, under its parent.
    const bone = (node) => {
      let own = nodes.get(node.getName());
      if (own) return own;
      own = doc.createNode(node.getName()).setTranslation(node.getTranslation()).setRotation(node.getRotation()).setScale(node.getScale());
      const parent = node.getParentNode();
      if (parent) bone(parent).addChild(own);
      else scene.addChild(own);
      nodes.set(node.getName(), own);
      return own;
    };
    const copy = (accessor) => doc.createAccessor().setType(accessor.getType()).setArray(accessor.getArray().slice()).setNormalized(accessor.getNormalized()).setBuffer(buffer);
    const into = doc.createAnimation(clip);
    for (const channel of anim.listChannels()) {
      const target = bone(channel.getTargetNode());
      const s = channel.getSampler();
      const sampler = doc.createAnimationSampler().setInput(copy(s.getInput())).setOutput(copy(s.getOutput())).setInterpolation(s.getInterpolation());
      into.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(target).setTargetPath(channel.getTargetPath()).setSampler(sampler));
    }
  }
  // A bone's position or scale held still at its rest pose all the way through (every bone's but the hips', in a Mixamo clip) is
  // no track at all: it's there already — the same ones the game drops itself when it retargets a clip (pruneStillTracks).
  for (const anim of doc.getRoot().listAnimations())
    for (const channel of anim.listChannels()) {
      const path = channel.getTargetPath();
      const node = channel.getTargetNode();
      if ((path !== "translation" && path !== "scale") || node.getName().endsWith("Hips")) continue;
      const rest = path === "translation" ? node.getTranslation() : node.getScale();
      const values = channel.getSampler().getOutput().getArray();
      const tolerance = 1e-4 * Math.max(1, Math.hypot(...rest));
      if (values.every((v, i) => Math.abs(v - rest[i % 3]) < tolerance)) {
        channel.getSampler().dispose();
        channel.dispose();
      }
    }
  await doc.transform(resample({ tolerance: 1e-5 }));
  // Rotations as 16-bit (normalized) rather than 32-bit floats: half the size, far below what an eye can see.
  for (const anim of doc.getRoot().listAnimations())
    for (const channel of anim.listChannels()) {
      const output = channel.getSampler().getOutput();
      if (channel.getTargetPath() !== "rotation" || output.getComponentType() !== 5126) continue;
      const floats = output.getArray();
      const shorts = new Int16Array(floats.length);
      for (let i = 0; i < floats.length; i++) shorts[i] = Math.round(Math.max(-1, Math.min(1, floats[i])) * 32767);
      channel.getSampler().setOutput(doc.createAccessor().setType("VEC4").setArray(shorts).setNormalized(true).setBuffer(output.getBuffer()));
    }
  await doc.transform(dedup(), prune({ keepLeaves: true }), meshopt({ encoder: MeshoptEncoder, level: "medium" }));
  const out = join(OUT, `${pack}.glb`);
  await io.write(out, doc);
  console.log(`${pack}: ${clips.size} clips on ${skeletons.length} skeleton(s), ${(before / 1024).toFixed(0)} KB -> ${(statSync(out).size / 1024).toFixed(0)} KB`);
}
