import { describe, expect, it } from 'vitest';
// @ts-expect-error Pure Node build utility.
import { makeModel } from '../scripts/assets3d/model.mjs';
// @ts-expect-error Pure Node build utility.
import { readGlb } from '../scripts/assets3d/glb.mjs';
// @ts-expect-error Pure Node build utility.
import { encodePng } from '../scripts/assets3d/texture.mjs';
// @ts-expect-error Offline Node script.
import { appendClips, assertBaseKept, assertDistinctClips, buildClipAppend, clipAgreement, clipsToAppend, entryAfterAppend, resolveFormActions, restOffsets, TIMED_FORM_ACTION_KEYS, TIMED_FORM_GRAPH_KEYS } from '../scripts/assets3d/clip-append.mjs';
// @ts-expect-error Pure Node build utility.
import { fnv1a } from '../scripts/assets3d/bin.mjs';

/** A two-submesh SKN (Body, Prop; one triangle each) on a one-joint rig, in the layout inspectSkn reads. */
function fixtures() {
  const submeshes = ['Body', 'Prop'], header = 12 + submeshes.length * 80, indexOffset = header + 20 + 40, vertices = 6;
  const mesh = Buffer.alloc(indexOffset + 6 * 2 + vertices * 52);
  mesh.writeUInt32LE(0x00112233); mesh.writeUInt16LE(4, 4); mesh.writeUInt32LE(submeshes.length, 8);
  submeshes.forEach((name, i) => {
    const at = 12 + i * 80; mesh.write(name, at);
    mesh.writeUInt32LE(i * 3, at + 64); mesh.writeUInt32LE(3, at + 68); mesh.writeUInt32LE(i * 3, at + 72); mesh.writeUInt32LE(3, at + 76);
  });
  mesh.writeUInt32LE(6, header + 4); mesh.writeUInt32LE(vertices, header + 8); mesh.writeUInt32LE(52, header + 12);
  [0, 1, 2, 3, 4, 5].forEach((n, i) => mesh.writeUInt16LE(n, indexOffset + i * 2));
  [[1, 3, 1], [3, 3, 1], [1, 5, 1], [5, 3, 1], [7, 3, 1], [5, 5, 1]].forEach((p, i) => {
    const o = indexOffset + 12 + i * 52;
    p.forEach((v, k) => mesh.writeFloatLE(v, o + k * 4));
    mesh.writeFloatLE(1, o + 16); mesh.writeFloatLE(1, o + 36);
  });
  const rig = Buffer.alloc(171);
  rig.writeUInt32LE(rig.length); rig.writeUInt32LE(0x22fd4fc3, 4); rig.writeUInt16LE(1, 14); rig.writeUInt32LE(1, 16);
  rig.writeInt32LE(64, 20); rig.writeInt32LE(164, 28); rig.writeInt16LE(-1, 68); rig.writeUInt32LE(123, 72);
  [1, 3, 1, 1, 1, 1, 0, 0, 0, 1, -1, -3, -1, 1, 1, 1, 0, 0, 0, 1].forEach((v, i) => rig.writeFloatLE(v, 80 + i * 4));
  rig.writeInt32LE(6, 160); rig.write('root\0', 166);
  const png = (r: number) => encodePng({ width: 1, height: 1, rgba: Buffer.from([r, 0, 0, 255]) });
  return { mesh, rig, body: png(255), prop: png(128) };
}

/** A two-frame clip on the rig's one joint (same layout as the model conversion tests' fixture). */
function anm() {
  const b = Buffer.alloc(134);
  b.write('r3d2anmd'); b.writeUInt32LE(5, 8); b.writeUInt32LE(1, 28); b.writeUInt32LE(2, 32); b.writeFloatLE(0.5, 36);
  b.writeUInt32LE(106, 40); b.writeUInt32LE(64, 52); b.writeUInt32LE(100, 56); b.writeUInt32LE(110, 60);
  [1, 1, 1, 1, 3, 1, 2, 4, 1].forEach((v, i) => b.writeFloatLE(v, 76 + i * 4));
  b.writeUIntLE(3 * 2 ** 45 + 16383 * 2 ** 30 + 16383 * 2 ** 15 + 16383, 112, 6);
  b.writeUInt32LE(123, 118); b.writeUInt16LE(1, 122); b.writeUInt16LE(2, 128);
  return b;
}

describe('clip append', () => {
  it('names each timed form\'s entry and exit clip by graph key hash', () => {
    expect(TIMED_FORM_GRAPH_KEYS).toEqual({ swain: { enter: '0x70eb0dad', exit: '0xe1ad931b' } });
    expect(TIMED_FORM_ACTION_KEYS).toEqual({ swain: { idle: '0x9dd9dc06', move: '0x2acd4eca', attack: '0x56b1e924', attackAlt: '0x59b1eddd', enter: '0xfd5939c8' } });
    for (const keys of [...Object.values(TIMED_FORM_GRAPH_KEYS), ...Object.values(TIMED_FORM_ACTION_KEYS)])
      for (const key of Object.values(keys as Record<string, string>)) expect(key).toMatch(/^0x[0-9a-f]{8}$/);
  });
  it('appends the donor\'s clips after the base, keeps every base entry and byte, and retargets channels by node name', async () => {
    const f = fixtures();
    const base = makeModel(f.mesh, f.rig, [{ name: 'x_idle', bytes: anm() }], { Body: f.body, Prop: f.prop }).glb;
    const donor = makeModel(f.mesh, f.rig, [{ name: 'x_enter', bytes: anm() }, { name: 'x_exit', bytes: anm() }], { Body: f.body, Prop: f.prop }).glb;
    const out: Buffer = await appendClips(base, donor, ['x_enter', 'x_exit']);
    const a = readGlb(base), b = readGlb(out);
    expect(b.binary.subarray(0, a.binary.length).equals(a.binary)).toBe(true);
    expect(b.document.animations.map((c: { name: string }) => c.name)).toEqual(['x_idle', 'x_enter', 'x_exit']);
    expect(b.document.accessors.slice(0, a.document.accessors.length)).toEqual(a.document.accessors);
    // Same keys as the donor's own clip, on the base's node of the same name.
    const donorDoc = readGlb(donor).document, added = b.document.animations[1], from = donorDoc.animations[0];
    expect(added.channels.map((c: { target: { node: number; path: string } }) => [b.document.nodes[c.target.node].name, c.target.path]))
      .toEqual(from.channels.map((c: { target: { node: number; path: string } }) => [donorDoc.nodes[c.target.node].name, c.target.path]));
    await expect(appendClips(out, donor, ['x_enter'])).rejects.toThrow('clip-append-already-present:x_enter');
    await expect(appendClips(base, donor, ['nope'])).rejects.toThrow('clip-append-missing-donor-clip:nope');
  });
  it('the base check refuses a changed JSON entry or a changed base byte, and appendClips runs it on its output', async () => {
    const f = fixtures();
    const base = makeModel(f.mesh, f.rig, [{ name: 'x_idle', bytes: anm() }], { Body: f.body, Prop: f.prop }).glb;
    const donor = makeModel(f.mesh, f.rig, [{ name: 'x_enter', bytes: anm() }], { Body: f.body, Prop: f.prop }).glb;
    const out: Buffer = await appendClips(base, donor, ['x_enter']);
    expect(() => assertBaseKept(base, out)).not.toThrow();
    // One prior BIN byte changed.
    const jl = out.readUInt32LE(12), binAt = 20 + jl + 8, byte = Buffer.from(out); byte[binAt] ^= 0xff;
    expect(() => assertBaseKept(base, byte)).toThrow('clip-append-base-bin-changed');
    // One prior JSON entry changed (same length, so the chunk layout stays valid).
    const text = out.subarray(20, 20 + jl).toString('utf8'), edited = text.replace('"x_idle"', '"y_idle"');
    expect(edited).not.toBe(text);
    const entry = Buffer.from(out); entry.write(edited, 20, 'utf8');
    expect(() => assertBaseKept(base, entry)).toThrow('clip-append-base-changed:animations');
    // appendClips hands its output to the check: a check that refuses makes the append fail.
    const seen: Buffer[] = [];
    await expect(appendClips(base, donor, ['x_enter'], { verify: (b: Buffer, o: Buffer) => { seen.push(b, o); throw new Error('refused'); } })).rejects.toThrow('refused');
    expect(seen[0]).toBe(base); expect(seen[1]!.equals(out)).toBe(true);
  });

  // Parsed skin bins (parseBin's shape) naming a skeleton and a mesh, and a parsed animation graph of atomic clips.
  const skin = (skl: string, skn: string) => ({ entries: [{ hash: 1, type: fnv1a('SkinCharacterDataProperties'), fields: [
    { hash: fnv1a('skinMeshProperties'), value: { fields: [{ hash: fnv1a('skeleton'), value: skl }, { hash: fnv1a('simpleSkin'), value: skn }] } }] }] });
  const graphOf = (clips: Record<string, string>) => ({ fields: [{ hash: fnv1a('mClipDataMap'), value: { entries: Object.entries(clips).map(([key, path]) => [
    { hash: Number.parseInt(key, 16) >>> 0 }, { type: fnv1a('AtomicClipData'), fields: [{ hash: fnv1a('mAnimationResourceData'), value: { fields: [{ hash: fnv1a('mAnimationFilePath'), value: path }] } }] }]) } }] });
  const unitSkin = skin('ASSETS/Characters/X/Skins/Base/X.skl', 'ASSETS/Characters/X/Skins/Base/X.skn');
  it('resolves the form\'s actions through its own graph when it draws the unit\'s own skeleton and mesh', () => {
    const formGraph = graphOf({ '0x00000011': 'ASSETS/Characters/Y/Animations/Y_Idle.anm', '0x00000022': 'ASSETS/Characters/Y/Animations/Y_Run.anm' });
    // Same rig: the paths compare canonically (case and the set suffix do not matter).
    const formSkin = skin('assets/characters/x/skins/base/x.skl', 'ASSETS/Characters/X/Skins/Base/X.skn');
    expect(resolveFormActions({ unitSkin, formSkin, formGraph, actionKeys: { idle: '0x00000011', move: '0x00000022' }, id: 'x' }))
      .toEqual({ idle: 'ASSETS/Characters/Y/Animations/Y_Idle.anm', move: 'ASSETS/Characters/Y/Animations/Y_Run.anm' });
  });
  it('refuses a form character with another skeleton or mesh, and a graph key its graph lacks', () => {
    const formGraph = graphOf({ '0x00000011': 'ASSETS/Characters/Y/Animations/Y_Idle.anm' });
    for (const formSkin of [skin('ASSETS/Characters/Z/Z.skl', 'ASSETS/Characters/X/Skins/Base/X.skn'), skin('ASSETS/Characters/X/Skins/Base/X.skl', 'ASSETS/Characters/Z/Z.skn'), { entries: [] }])
      expect(() => resolveFormActions({ unitSkin, formSkin, formGraph, actionKeys: { idle: '0x00000011' }, id: 'x' })).toThrow('clip-append-form-rig-differs:x');
    expect(() => resolveFormActions({ unitSkin, formSkin: unitSkin, formGraph, actionKeys: { idle: '0x00000011', move: '0x00000099' }, id: 'x' }))
      .toThrow('clip-append-form-graph-key:x:0x00000099');
  });
  it('appends only the clips the base does not carry yet', async () => {
    const f = fixtures();
    const base = makeModel(f.mesh, f.rig, [{ name: 'x_idle', bytes: anm() }], { Body: f.body, Prop: f.prop }).glb;
    const donor = makeModel(f.mesh, f.rig, [{ name: 'x_enter', bytes: anm() }, { name: 'x_form', bytes: anm() }], { Body: f.body, Prop: f.prop }).glb;
    const once: Buffer = await appendClips(base, donor, clipsToAppend(base, ['x_enter']));
    expect(clipsToAppend(once, ['x_enter', 'x_form'])).toEqual(['x_form']);
    const twice: Buffer = await appendClips(once, donor, clipsToAppend(once, ['x_enter', 'x_form']));
    expect(readGlb(twice).document.animations.map((c: { name: string }) => c.name)).toEqual(['x_idle', 'x_enter', 'x_form']);
    expect(clipsToAppend(twice, ['x_enter', 'x_form'])).toEqual([]);
  });
  it('refuses a form source without a form character, and the reverse', async () => {
    await expect(buildClipAppend({ from: 'x', units: ['swain'], formSource: 'y' })).rejects.toThrow('usage: --form-source and --form-character go together');
    await expect(buildClipAppend({ from: 'x', units: ['swain'], formCharacter: 'y' })).rejects.toThrow('usage: --form-source and --form-character go together');
  });

  it('shifts a joint the base keeps at another rest translation; refuses one whose rotation or scale differs', () => {
    const base = { nodes: [{ name: 'root', translation: [0, 40, 0] }, { name: 'arm', translation: [1, 2, 3] }, { name: 'skin', mesh: 0 }] };
    const donor = { nodes: [{ name: 'root' }, { name: 'arm', translation: [1, 2, 3.0004] }, { name: 'skin', mesh: 0, translation: [9, 9, 9] }, { name: 'extra', translation: [5, 5, 5] }] };
    // Only the root moved; a difference within the tolerance, a mesh node and a joint the base lacks give no shift.
    expect([...restOffsets(base, donor)]).toEqual([['root', [0, 40, 0]]]);
    expect(() => restOffsets({ nodes: [{ name: 'root', translation: [0, 40, 0], rotation: [0, 0, 0.7071, 0.7071] }] }, { nodes: [{ name: 'root' }] }))
      .toThrow('clip-append-rest-differs:root');
    expect(() => restOffsets({ nodes: [{ name: 'root', translation: [0, 40, 0], scale: [2, 2, 2] }] }, { nodes: [{ name: 'root' }] }))
      .toThrow('clip-append-rest-differs:root');
    // A quaternion and its negation are the same rest rotation.
    expect([...restOffsets({ nodes: [{ name: 'root', translation: [0, 1, 0], rotation: [0, 0, 0, -1] }] }, { nodes: [{ name: 'root' }] })]).toEqual([['root', [0, 1, 0]]]);
  });
  it('on a recentred base, appended translation keys and the agreement check both carry the rest shift', async () => {
    const f = fixtures();
    const glb = (json: unknown, bin: Buffer) => {
      const text = Buffer.from(JSON.stringify(json)), pad = (n: number) => (4 - n % 4) % 4;
      const j = Buffer.concat([text, Buffer.alloc(pad(text.length), 0x20)]), b = Buffer.concat([bin, Buffer.alloc(pad(bin.length))]);
      const head = Buffer.alloc(20); head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + j.length + b.length, 8);
      head.writeUInt32LE(j.length, 12); head.writeUInt32LE(0x4e4f534a, 16);
      const bh = Buffer.alloc(8); bh.writeUInt32LE(b.length, 0); bh.writeUInt32LE(0x004e4942, 4);
      return Buffer.concat([head, j, bh, b]);
    };
    const plain = makeModel(f.mesh, f.rig, [{ name: 'x_idle', bytes: anm() }], { Body: f.body, Prop: f.prop }).glb;
    const donor = makeModel(f.mesh, f.rig, [{ name: 'x_idle', bytes: anm() }, { name: 'x_slam', bytes: anm() }], { Body: f.body, Prop: f.prop }).glb;
    // The base as a compressed export leaves it: its joint 40 units higher at rest, and its idle keys moved with it.
    const parsed = readGlb(plain), json = structuredClone(parsed.document), bin = Buffer.from(parsed.binary);
    const joint = json.nodes.findIndex((n: { name: string }) => n.name === 'root');
    json.nodes[joint].translation = (json.nodes[joint].translation ?? [0, 0, 0]).map((v: number, k: number) => k === 1 ? v + 40 : v);
    const idle = json.animations[0], moved = new Set<number>();
    for (const c of idle.channels) if (c.target.node === joint && c.target.path === 'translation') {
      const a = json.accessors[idle.samplers[c.sampler].output], v = json.bufferViews[a.bufferView], at = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
      for (let i = 0; i < a.count; i++) { bin.writeFloatLE(bin.readFloatLE(at + i * 12 + 4) + 40, at + i * 12 + 4); moved.add(i); }
    }
    expect(moved.size).toBeGreaterThan(0);
    const base = glb(json, bin);
    // Without the shift the conversion would disagree by 40 units; with it, it agrees.
    expect((await clipAgreement(base, donor, 'x_idle')).translation).toBeLessThan(1e-4);
    const out: Buffer = await appendClips(base, donor, ['x_slam']);
    const read = readGlb(out), slam = read.document.animations.find((a: { name: string }) => a.name === 'x_slam');
    const from = readGlb(donor), source = from.document.animations.find((a: { name: string }) => a.name === 'x_slam');
    const values = (g: { document: any; binary: Buffer }, clip: any, path: string) => {
      const c = clip.channels.find((x: any) => g.document.nodes[x.target.node].name === 'root' && x.target.path === path);
      const a = g.document.accessors[clip.samplers[c.sampler].output], v = g.document.bufferViews[a.bufferView], at = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
      const n = path === 'rotation' ? 4 : 3;
      return Array.from({ length: a.count * n }, (_, i) => g.binary.readFloatLE(at + Math.floor(i / n) * (v.byteStride ?? n * 4) + (i % n) * 4));
    };
    const after = values(read, slam, 'translation'), before = values(from, source, 'translation');
    after.forEach((v, i) => expect(v).toBeCloseTo(before[i]! + (i % 3 === 1 ? 40 : 0), 4));
    expect(values(read, slam, 'rotation')).toEqual(values(from, source, 'rotation'));
  });
  it('plain clips by graph key take one unit, no form options, and hashes only', async () => {
    const usage = 'usage: --keys <graph key hash,...> takes one unit and no form options';
    await expect(buildClipAppend({ from: 'x', units: ['a', 'b'], keys: ['0x00000001'] })).rejects.toThrow(usage);
    await expect(buildClipAppend({ from: 'x', units: ['a'], keys: ['slam'] })).rejects.toThrow(usage);
    await expect(buildClipAppend({ from: 'x', units: ['a'], keys: [] })).rejects.toThrow(usage);
    await expect(buildClipAppend({ from: 'x', units: ['a'], keys: ['0x00000001'], formSource: 'y', formCharacter: 'z' })).rejects.toThrow(usage);
  });
  it('plain clips leave the manifest entry as it was; a timed form records its clips', () => {
    const entry = { path: 'models/x/model.glb', animations: { idle: 'x_idle' } };
    expect(entryAfterAppend(entry, { plain: true, enter: 'x_slam', exit: 'x_idle' })).toBe(entry);
    expect(entryAfterAppend(entry, { plain: false, enter: 'x_enter', exit: 'x_exit' })).toEqual({ ...entry, timedFormClips: { enter: 'x_enter', exit: 'x_exit' } });
    expect(entryAfterAppend(entry, { plain: false, enter: 'x_enter', exit: 'x_exit', formActions: { idle: 'y_idle' } }))
      .toEqual({ ...entry, timedFormClips: { enter: 'x_enter', exit: 'x_exit' }, timedFormAnimations: { idle: 'y_idle' } });
  });
  it('refuses a clip name twice (two keys naming one file, or a key naming the check clip)', () => {
    expect(() => assertDistinctClips(['x_slam', 'x_idle'], 'x')).not.toThrow();
    expect(() => assertDistinctClips(['x_slam', 'x_slam', 'x_idle'], 'x')).toThrow('clip-append-duplicate-clip:x');
    expect(() => assertDistinctClips(['x_idle', 'x_idle'], 'x')).toThrow('clip-append-duplicate-clip:x');
  });
});
