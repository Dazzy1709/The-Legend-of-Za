// scripts/fbx-to-glb.mjs
// Turns Mixamo animation downloads (binary FBX, "without skin" or with) into the one-clip GLBs that assets-src/animations/humanoid holds:
// the skeleton's bones as nodes and their keys as one animation, in metres. No third-party converter: FBX is read here directly.
//
// Run: node scripts/fbx-to-glb.mjs in.fbx out.glb [in2.fbx out2.glb ...]
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { Document, NodeIO } from "@gltf-transform/core";

/** One FBX node: its name, its properties, its children. */
function parseFbx(buffer) {
  if (buffer.toString("latin1", 0, 18) !== "Kaydara FBX Binary") throw new Error("not a binary FBX");
  const version = buffer.readUInt32LE(23);
  const wide = version >= 7500;
  let at = 27;
  const readArray = (read, size) => {
    const length = buffer.readUInt32LE(at);
    const encoding = buffer.readUInt32LE(at + 4);
    const bytes = buffer.readUInt32LE(at + 8);
    at += 12;
    const raw = encoding === 1 ? inflateSync(buffer.subarray(at, at + bytes)) : buffer.subarray(at, at + bytes);
    at += bytes;
    const out = new Array(length);
    for (let i = 0; i < length; i++) out[i] = read(raw, i * size);
    return out;
  };
  const readProperty = () => {
    const type = String.fromCharCode(buffer[at++]);
    let v;
    switch (type) {
      case "Y":
        v = buffer.readInt16LE(at);
        at += 2;
        return v;
      case "C":
        v = buffer[at] !== 0;
        at += 1;
        return v;
      case "I":
        v = buffer.readInt32LE(at);
        at += 4;
        return v;
      case "F":
        v = buffer.readFloatLE(at);
        at += 4;
        return v;
      case "D":
        v = buffer.readDoubleLE(at);
        at += 8;
        return v;
      case "L":
        v = buffer.readBigInt64LE(at);
        at += 8;
        return v;
      case "f":
        return readArray((b, o) => b.readFloatLE(o), 4);
      case "d":
        return readArray((b, o) => b.readDoubleLE(o), 8);
      case "l":
        return readArray((b, o) => b.readBigInt64LE(o), 8);
      case "i":
        return readArray((b, o) => b.readInt32LE(o), 4);
      case "b":
        return readArray((b, o) => b[o], 1);
      case "S":
      case "R":
        v = buffer.readUInt32LE(at);
        at += 4;
        at += v;
        return type === "S" ? buffer.toString("utf8", at - v, at) : null;
      default:
        throw new Error(`unknown FBX property type ${type}`);
    }
  };
  const readNode = () => {
    const end = wide ? Number(buffer.readBigUInt64LE(at)) : buffer.readUInt32LE(at);
    const count = wide ? Number(buffer.readBigUInt64LE(at + 8)) : buffer.readUInt32LE(at + 4);
    at += wide ? 24 : 12;
    const nameLength = buffer[at++];
    const name = buffer.toString("latin1", at, at + nameLength);
    at += nameLength;
    if (end === 0) return null;
    const props = [];
    for (let i = 0; i < count; i++) props.push(readProperty());
    const children = [];
    while (at < end) {
      const child = readNode();
      if (child) children.push(child);
    }
    at = end;
    return { name, props, children };
  };
  const top = [];
  while (at < buffer.length - 200) {
    const node = readNode();
    if (!node) break;
    top.push(node);
  }
  return top;
}

const child = (node, name) => node.children.find((c) => c.name === name);
const RAD = Math.PI / 180;

/** An FBX Euler (degrees, XYZ order: X applied first) as a quaternion [x, y, z, w]. */
function eulerToQuat([x, y, z]) {
  const [cx, sx, cy, sy, cz, sz] = [Math.cos((x * RAD) / 2), Math.sin((x * RAD) / 2), Math.cos((y * RAD) / 2), Math.sin((y * RAD) / 2), Math.cos((z * RAD) / 2), Math.sin((z * RAD) / 2)];
  return [sx * cy * cz - cx * sy * sz, cx * sy * cz + sx * cy * sz, cx * cy * sz - sx * sy * cz, cx * cy * cz + sx * sy * sz];
}
const mulQuat = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];

function convert(src, dst, io) {
  const top = parseFbx(readFileSync(src));
  const objects = top.find((n) => n.name === "Objects");
  const connections = top.find((n) => n.name === "Connections");
  const unit =
    child(
      top.find((n) => n.name === "GlobalSettings"),
      "Properties70",
    )?.children.find((p) => p.props[0] === "UnitScaleFactor")?.props[4] ?? 1;
  const toMetres = unit / 100;

  const models = new Map();
  const curveNodes = new Map();
  const curves = new Map();
  for (const o of objects.children) {
    const id = o.props[0];
    if (o.name === "Model" && (o.props[2] === "LimbNode" || o.props[2] === "Null" || o.props[2] === "Root")) {
      const props = {};
      for (const p of child(o, "Properties70")?.children ?? []) props[p.props[0]] = p.props.slice(4);
      models.set(id, { name: String(o.props[1]).split("\0")[0], type: o.props[2], props, parent: null, anim: {} });
    } else if (o.name === "AnimationCurveNode") curveNodes.set(id, { kind: String(o.props[1]).split("\0")[0], axes: {} });
    else if (o.name === "AnimationCurve") curves.set(id, { times: child(o, "KeyTime").props[0], values: child(o, "KeyValueFloat").props[0] });
  }
  for (const c of connections.children) {
    const [kind, from, to, what] = c.props;
    if (kind === "OO" && models.has(from) && models.has(to)) models.get(from).parent = to;
    if (kind === "OP" && curves.has(from) && curveNodes.has(to)) curveNodes.get(to).axes[String(what).replace("d|", "")] = curves.get(from);
    if (kind === "OP" && curveNodes.has(from) && models.has(to)) models.get(to).anim[curveNodes.get(from).kind] = curveNodes.get(from);
  }

  const doc = new Document();
  const buffer = doc.createBuffer();
  const scene = doc.createScene();
  const animation = doc.createAnimation("mixamo.com");
  const nodes = new Map();
  const lcl = (m, key, fallback) => m.props[key]?.map(Number) ?? fallback;
  for (const [id, m] of models) {
    const pre = eulerToQuat(lcl(m, "PreRotation", [0, 0, 0]));
    const post = eulerToQuat(lcl(m, "PostRotation", [0, 0, 0]));
    const postInverse = [-post[0], -post[1], -post[2], post[3]];
    const rotation = (euler) => mulQuat(mulQuat(pre, eulerToQuat(euler)), postInverse);
    const restT = lcl(m, "Lcl Translation", [0, 0, 0]);
    const restR = lcl(m, "Lcl Rotation", [0, 0, 0]);
    const node = doc
      .createNode(m.name)
      .setTranslation(restT.map((v) => v * toMetres))
      .setRotation(rotation(restR))
      .setScale(lcl(m, "Lcl Scaling", [1, 1, 1]));
    nodes.set(id, node);
    const channel = (kind, path, rest, map, type) => {
      const curve = m.anim[kind];
      if (!curve) return;
      const reference = curve.axes.X ?? curve.axes.Y ?? curve.axes.Z;
      if (!reference) return;
      const times = reference.times.map((t) => Number(t) / 46186158000);
      const at = (axis, i, fallback) => {
        const a = curve.axes[axis];
        return a ? a.values[Math.min(i, a.values.length - 1)] : fallback;
      };
      const output = times.flatMap((_, i) => map([at("X", i, rest[0]), at("Y", i, rest[1]), at("Z", i, rest[2])]));
      const input = doc.createAccessor().setType("SCALAR").setArray(new Float32Array(times)).setBuffer(buffer);
      const values = doc.createAccessor().setType(type).setArray(new Float32Array(output)).setBuffer(buffer);
      const sampler = doc.createAnimationSampler().setInput(input).setOutput(values).setInterpolation("LINEAR");
      animation.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath(path).setSampler(sampler));
    };
    channel("T", "translation", restT, (v) => v.map((x) => x * toMetres), "VEC3");
    channel("R", "rotation", restR, rotation, "VEC4");
  }
  const root = doc.createNode("RootNode");
  scene.addChild(root);
  for (const [id, m] of models) (m.parent !== null && nodes.has(m.parent) ? nodes.get(m.parent) : root).addChild(nodes.get(id));
  return io.write(dst, doc);
}

const io = new NodeIO();
const args = process.argv.slice(2);
for (let i = 0; i + 1 < args.length; i += 2) {
  await convert(args[i], args[i + 1], io);
  console.log("ok", args[i + 1]);
}
