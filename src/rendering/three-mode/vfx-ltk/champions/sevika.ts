import type { TimelineCue } from '../timeline';
import { CHEST, OVERHEAD_TOP } from '../timeline';
// Attack: no 14.24 Sevika record on hand; the chest, as every S13 basic attack we have data for (inferred).
/** High Roller shield mod: 500 shield for 4 s (14.24b Bonus2ShieldDuration). */
const SHIELD_SECONDS = 4;
/**
 * The `_Mirrored` slot machine and result layers. The game ships both twins, which differ only in the sign of every x
 * offset; this board shows a +x offset on the screen's left (11-09 recording: the mod over the left reel, the reels
 * stopping right to left), so the twin that keeps the right reel on the right is the mirrored one.
 */
const SLOTS = '5ee3f587', SLOT_SECONDS = 2.3;
/**
 * Where the slot machine and its result layers stand: on the top of her bar row, so the stack reads her, her bar and
 * items, then the machine, whole, as in the original (11-25 footage 0BBf), and it follows her bar at every star level. On
 * her feet, as before, it covered her upper body; on her head it still sat on her bar (11-25 Windows rows).
 */
export const SLOT_BONE = OVERHEAD_TOP;
/**
 * Board units the machine's anchor sits under her bar's top: its own rise (its transform) lifts it clear of the bar, and
 * this brings its lower edge down to just clear of it, a few pixels. Any higher and, when she fights the row above (her
 * usual place, a melee unit), that row's bars cross the reels (11-25 Windows rows); this way they only graze its top frame.
 * Fitted to live footage (按正式服画面拟合，非原版数据).
 */
export const SLOT_LIFT = -19;
/** The rolled spell lands when the right reel stops: G23_POLICY.highRoller.slotTicks (25) × 0.05 s. */
export const SEVIKA_SLOT_SECONDS = 1.25;
/**
 * Her fist lands this many rule ticks after the slot machine stops: the rules' SEVIKA_PUNCH_HIT_TICKS (src/simulation/
 * cast-windup.ts), mirrored here as cue-overrides.ts mirrors CAST_WINDUP_TICKS (a test keeps the two equal). Her punch's
 * strike frame (CAST_STRIKE) and its glove layers are timed to it.
 */
export const SEVIKA_PUNCH_LAND_TICKS = 20;
const PUNCH_LANDS = SEVIKA_PUNCH_LAND_TICKS * 0.05;
/**
 * Her flamethrower's first burst lands this many ticks after the slot machine stops (mirrors the rules'
 * SEVIKA_FLAME_FIRST_TICKS; a test keeps the two equal). The flame's big flash comes out on that tick, with the first damage
 * number; the small flame before it starts earlier, but never before the slot machine stops.
 */
export const SEVIKA_FLAME_FIRST_TICKS = 12;
const SLOT_LAYERS = { flamethrower: '75cc1285', punch: '5875fa39', thrash: '85a3c691',
  rocket: '5dbfcb42', shield: 'e9258aa9', coin: 'ba45e98d', jackpot: '066fd22b' } as const;
/** Each spell layer's right-reel emitters (Flamethrower: Alpha_Right_Slot, Punch: _Slot2, Thrash: _Slot3; all: Add_Right_Slot). */
const SPELL_RIGHT_REEL = ['Alpha_Right_Slot', 'Alpha_Right_Slot2', 'Alpha_Right_Slot3', 'Add_Right_Slot'];
export const sevikaSkills: Record<string, readonly TimelineCue[]> = {
  sevika: [{ system: '0f2af66b', action: 'attack', event: 'hit', bone: CHEST, delay: .3, duration: .5 }],
  'sevika-flamethrower': [
    // Her claw's burst plays its whole own life (it was cut short before its big flash), and the flamethrower starts early
    // enough that this flash comes out on the rules' first burst (landsOn: the wait is the asset's own, read when it plays).
    { system: '2ef508db', event: 'cast-start', bone: 'L_ClampB', delay: 0, duration: .4, ownLife: true, landsOn: 'Flare' },
    // The flame cone reaches across the board at the arena size; held on the claw, it takes the body's, which is the same (fx-size.ts).
    { system: '5d6a1033', event: 'cast-start', bone: 'L_ClampB', delay: 0, duration: 3, stopAfter: 2, fadeOut: true },
    { system: 'e4e1dab4', event: 'hit', delay: .2, duration: 2, stopAfter: 1.5 },
  ],
  'sevika-blue-flamethrower': [
    { system: '83de8443', event: 'cast-start', bone: 'L_ClampB', delay: 0, duration: 3, stopAfter: 2 },
    { system: '892df721', event: 'hit', delay: .2, duration: 2, stopAfter: 1.5 },
  ],
  // Her glove's whoosh and spring, a little before her fist is farthest out, which lands with the rules' fist (CAST_STRIKE):
  // the same times after the slot machine as before, now tied to that landing.
  'sevika-punch': [
    { system: '42ceec5b', event: 'cast-start', bone: 'BoxingGlove', delay: PUNCH_LANDS - 10 / 30, duration: .7, stopAfter: 20 / 30 },
    { system: '0badab98', event: 'cast-start', bone: 'BoxingGlove', delay: PUNCH_LANDS - 8 / 30, duration: .6, stopAfter: .5, fadeOut: true },
  ],
  // Her punch's hits play on the rules' landing of her fist (batch2-bridge.ts: the 'sevika-punch-thrown' marker's arrival
  // tick), where her punch's damage settles; they used to play a fixed time after the slot machine stopped, a little early.
  // Known difference (Fable 12-01): which hit the original's punch shows is uncertain; clean original footage shows no clear
  // hit effect there, and these two small ones are kept as they are until there is layer-by-layer evidence.
  'sevika-punch-hit': [
    { system: '8ccb497d', event: 'hit', delay: 0, duration: .8 },
    { system: '95fb90ce', event: 'hit', delay: 0, duration: .8 },
  ],
  'sevika-chomp': [
    { system: '7029bc3c', event: 'projectile', bone: 'BUFFBONE_GLB_WEAPON_1', delay: 11 / 30, duration: .3, travelSeconds: .3 },
    { system: '0fbf9f17', event: 'hit', primary: true, delay: 11 / 30 + .3, duration: .8 },
    { system: '38d5b37a', event: 'hit', primary: true, delay: 11 / 30 + .3, duration: .8 },
  ],
  'sevika-jackpot': [
    { system: '91985f5e', event: 'cast-start', delay: 0, duration: .8, stopAfter: .3 },
    { system: 'dcebd22f', event: 'projectile', bone: 'Buffbone_Glb_Weapon_1', delay: .1, duration: .3, travelSeconds: .3 },
    { system: 'd98fb49e', event: 'hit', primary: true, delay: .4, duration: 1 },
  ],
  'sevika-rocket': [
    { system: 'dcebd22f', event: 'projectile', bone: 'Buffbone_Glb_Weapon_1', delay: 0, duration: .3, travelSeconds: .3 },
    { system: '4e1283b2', event: 'hit', primary: true, delay: .3, duration: .6 },
  ],
  // The original bubble stays up for the whole shield (11-08 footage) and only the shared tail fade ends it.
  'sevika-shield': [{ system: '518dee63', event: 'cast-start', delay: 0, duration: SHIELD_SECONDS }],
  'sevika-coin': [{ system: '91985f5e', event: 'cast-start', delay: 0, duration: .8, stopAfter: .3 }],
  // High Roller slot machine (14.24 map22.bin Maps/Shipping/Map22/Particles/set13/TFT13_Lieutenant_Base_Slots*_Mirrored): the
  // frame high over her (its transform), the reels locking one after another and the result flash last, all gone soon
  // after. The result layers place their own emitters as high up (EmitterPosition), so they play on her as they are.
  // Known difference (12-02): the machine fades about 0.1 s later than the original's (量自正式服画面，非原版数据); kept
  // until its fade is measured on live footage.
  'sevika-slots': [{ system: SLOTS, event: 'cast-start', bone: SLOT_BONE, lift: SLOT_LIFT, delay: 0, duration: SLOT_SECONDS }],
  ...Object.fromEntries(Object.entries(SLOT_LAYERS).map(([result, system]) =>
    [`sevika-slots-${result}`, [{ system, event: 'cast-start', bone: SLOT_BONE, lift: SLOT_LIFT, delay: 0, duration: SLOT_SECONDS }] as const])),
  // A plain roll's spell on the left and middle reels only: the mod's layer draws the right reel (its own back, icon and
  // flash), and the spell's larger right icon showed round the mod's smaller back (11-09 e85a856a recording).
  ...Object.fromEntries((['flamethrower', 'punch', 'thrash'] as const).map(spell =>
    [`sevika-slots-${spell}-pair`, [{ system: SLOT_LAYERS[spell], event: 'cast-start', bone: SLOT_BONE, lift: SLOT_LIFT, delay: 0, duration: SLOT_SECONDS, hide: SPELL_RIGHT_REEL }] as const])),
};
/**
 * The slot layers one cast shows: the rolled spell on the reels; a plain roll's mod replaces the right reel, a Triple is
 * three of the spell, and Jackpot is its own reel set.
 */
export function sevikaSlotSkills(move: string, outcome: string): string[] {
  if (outcome === 'jackpot' || move === 'jackpot') return ['sevika-slots', 'sevika-slots-jackpot'];
  const spell = ({ flamethrower: 'flamethrower', punch: 'punch', chomp: 'thrash' } as Record<string, string>)[move];
  if (!spell) return [];
  return ['rocket', 'shield', 'coin'].includes(outcome) ? ['sevika-slots', `sevika-slots-${spell}-pair`, `sevika-slots-${outcome}`] : ['sevika-slots', `sevika-slots-${spell}`];
}
export function sevikaSkill(move: string, outcome: string): string | undefined {
  // 14.24b Jackpot is its own spell (coins), not one of the three moves plus a bonus.
  if (move === 'jackpot') return 'sevika-jackpot';
  if (!['flamethrower', 'punch', 'chomp'].includes(move)) return;
  return outcome === 'blue-flamethrower' && move === 'flamethrower' ? 'sevika-blue-flamethrower' : `sevika-${move}`;
}
