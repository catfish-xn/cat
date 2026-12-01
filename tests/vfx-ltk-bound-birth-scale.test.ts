import { BoxGeometry, Group, Mesh } from 'three';
import { describe, expect, it } from 'vitest';
import { readVfxSystem } from '../src/rendering/three-mode/vfx-ltk/engine/parsing/readVfxSystem';
import { createDriver } from '../src/rendering/three-mode/vfx-ltk/engine/simulation/driver';
import { pointAnchor, ROOT_PARTICLES } from '../src/rendering/three-mode/vfx-ltk/particles';
import { BOUND_OBJECT_BIRTH_SCALE, boundRadiusOf } from '../src/rendering/three-mode/vfx-ltk/runtime';
import { ARENA_UNIT_SCALE } from '../src/rendering/three-mode/vfx-ltk/fx-size';
import { nameHash } from '../src/rendering/three-mode/vfx-ltk/binHash';
import type { VfxSystem, VfxValue } from '../src/rendering/three-mode/vfx-ltk/bindings';
import { constant, num, struct, vec } from './vfx-ltk-synthetic';

// scaleBirthScaleByBoundObjectSize (a verification switch, Fable 12-01): the birth scale times the bound object's bounding
// radius times the field. Synthetic values only, not exported game data.
const yes: VfxValue = { type: 'bool', value: true } as VfxValue;
const emitter = (name: string, fields: Record<string, VfxValue>) => struct('VfxEmitterDefinitionData', {
  emitterName: { type: 'string', value: name }, rate: constant(num(1)), isSingleParticle: yes, lifetime: num(1), particleLifetime: constant(num(0.5)),
  birthScale0: constant(vec(10, 20, 30)), birthColor: constant(vec(1, 1, 1, 1)), texture: { type: 'asset', path: 'synthetic.tex', asset: null }, ...fields });
const SYSTEM: VfxSystem = { entry: nameHash('synthetic'), name: 'synthetic-only', classHash: nameHash('VfxSystemDefinitionData'),
  class: 'VfxSystemDefinitionData', materials: [], root: struct('VfxSystemDefinitionData', { complexEmitterDefinitionData: { type: 'container', items: [
    emitter('bound', { FlexShapeDefinition: struct('VfxFlexShapeDefinitionData', { scaleBirthScaleByBoundObjectSize: num(0.01) }) }),
    emitter('plain', {}),
  ] } }) };

function births(bound: number, scale = 1) {
  const model = readVfxSystem(SYSTEM as never), anchor = pointAnchor([0, 0, 0]);
  const driver = createDriver(3, { capacity: ROOT_PARTICLES, seekable: false, childBudget: 0, maxChildren: 0 });
  driver.setScale(scale); driver.setBound(bound); driver.swap(model);
  driver.steer({ life: 'once', height: 0, joints: () => anchor, motion: { kind: 'bone', anchor, target: null } } as never);
  driver.advance(1 / 60);
  const out: Record<string, number[]> = {};
  for (let i = 0; i < driver.pool.count; i++) out[model.emitters[driver.pool.emitter[i]!]!.name] = [...driver.pool.birthScale.subarray(i * 3, i * 3 + 3)];
  return out;
}

describe('scaleBirthScaleByBoundObjectSize', () => {
  it('multiplies the birth scale by the bound radius times the field; an emitter without it, or no bound, is unchanged', () => {
    expect(births(200).bound).toEqual([20, 40, 60].map(v => expect.closeTo(v, 4)));
    expect(births(200).plain).toEqual([10, 20, 30].map(v => expect.closeTo(v, 4)));
    expect(births(0).bound).toEqual([10, 20, 30].map(v => expect.closeTo(v, 4)));
    // With a cue scale too, both apply.
    expect(births(200, 0.5).bound).toEqual([10, 20, 30].map(v => expect.closeTo(v, 4)));
  });
  it("a unit's bound radius is its body's bounding sphere in League units", () => {
    const root = new Group(), body = new Mesh(new BoxGeometry(20, 40, 20)); root.add(body); root.updateMatrixWorld(true);
    expect(boundRadiusOf({ root, body })).toBeCloseTo(Math.hypot(10, 20, 10) / ARENA_UNIT_SCALE, 6);
    expect(boundRadiusOf({ root: new Group(), body: null })).toBe(0);
  });
  it('is off outside the verification recording', () => {
    expect(typeof BOUND_OBJECT_BIRTH_SCALE).toBe('boolean');
  });
});
