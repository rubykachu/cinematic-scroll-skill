// Single source for the story: scene ranges, thresholds, audio levels, camera paths.
import * as THREE from 'three';
import { smoothstep, triangle } from './math.js';
import { TUNING } from './tuning.js';

export const PAGE_VH = 2000;           // total page height in viewport heights
export const INTRO_P = 0.06;           // progress reached by the intro push after the gate click
export const INTRO_SECONDS = 2.4;

export const SCENES = [
  { id: 'gate',  label: '01', from: 0.0,  to: 0.05 },
  { id: 'drift', label: '02', from: 0.05, to: 0.4 },
  { id: 'storm', label: '03', from: 0.4,  to: 0.6 },
  { id: 'field', label: '04', from: 0.6,  to: 0.8 },
  { id: 'dawn',  label: '05', from: 0.8,  to: 1.0 },
];
export const sceneIndexAt = (p) => {
  const i = SCENES.findIndex((s) => p < s.to);
  return i < 0 ? SCENES.length - 1 : i;
};
export const localU = (scene, p) => (p - scene.from) / (scene.to - scene.from);
export const byId = (id) => SCENES.find((s) => s.id === id);

// The hero scene (character, specks, gradient) is fully visible at the start and fades out over this p range.
export const HERO = { from: 0.1, to: 0.2, headFrom: INTRO_P, headTo: 0.14 };   // head tracking fades out earlier, after the intro push
export const heroWeight = (p) => 1 - smoothstep(HERO.from, HERO.to, p);
// The run scene (second section) shares the hero's stage (backdrop, specks, smoke, subject). The subject moves from its hero
// pose to the run anchor over `run.transition`, and the whole stage fades out into the whiteout over `run.fadeOut`.
export const RUN = TUNING.run;
export const stageWeight = (p) => 1 - smoothstep(RUN.fadeOut.from, RUN.fadeOut.to, p);
export const runBlend = (p) => smoothstep(RUN.transition.from, RUN.transition.to, p);
export const inRun = (p) => p >= RUN.transition.to && p <= RUN.fadeOut.from;

export const VIDEO = TUNING.video;
export const SLOWMO = TUNING.slowmo;
export const SOUND = TUNING.sound;
export const inVideoBand = (p) => p >= VIDEO.from && p <= VIDEO.to;

export const WHITEOUT = { from: 0.38, to: 0.42 };
export const BURST = { from: 0.58, to: 0.62 };
export const HOLD = {
  uFrom: 0.2, uTo: 0.8,               // hold works in this local range of the field scene
  ...TUNING.hold,                     // thresholdMs, durationMs, reverseMs, soundFadeMs, graceMs, decayMs
};
export const SPEED = { slowBelow: 8, fastAbove: 30, smoothing: 0.12 };

export const PALETTE = { night: '#05070d', teal: '#0f2a33', amber: '#ffb347', whiteout: '#fffaf0', dawn: '#f6c9a8' };

// Backdrop key frames and the opacity each one has as a function of master progress.
// Swaps happen at the whiteout peak, so a step there is invisible and exactly reversible.
const WHITEOUT_PEAK = (WHITEOUT.from + WHITEOUT.to) / 2;
const fieldScene = byId('field');
const fieldU = (p) => (p - fieldScene.from) / (fieldScene.to - fieldScene.from);
const dawnMix = (p) => smoothstep(0.85, 1.0, fieldU(p));   // field fades to dawn over its last 15%
const stormFadeFrom = VIDEO.enabled ? VIDEO.from : VIDEO.to - VIDEO.edge;
const stormFadeTo = VIDEO.enabled ? VIDEO.from + VIDEO.edge : VIDEO.to;
export const BACKDROPS = [
  // Each backdrop is drawn in code (`art`, see procedural-art.js) or loaded from a picture (`url`).
  { id: 'gate-sea', art: 'gate-sea', opacity: (p) => (p < WHITEOUT_PEAK ? 1 : 0) * (1 - stageWeight(p)) },
  { id: 'storm-sea', art: 'storm-sea', opacity: (p) => (p >= WHITEOUT_PEAK ? 1 - smoothstep(stormFadeFrom, stormFadeTo, p) : 0) },
  // The scrubbed clip sits between the storm still and the field still and fades in and out over `edge` at each side.
  { id: 'transition', video: true, opacity: (p) => smoothstep(VIDEO.from, VIDEO.from + VIDEO.edge, p) * (1 - smoothstep(VIDEO.to - VIDEO.edge, VIDEO.to, p)) },
  { id: 'field', art: 'field', opacity: (p) => smoothstep(VIDEO.to - VIDEO.edge, VIDEO.to, p) * (1 - dawnMix(p)) },
  { id: 'dawn', art: 'dawn', opacity: (p) => dawnMix(p) },
].filter((b) => !b.video || VIDEO.enabled);

// Sum of the opacities of the storm still, the clip and the field still: 1 from the whiteout peak until the field fades to dawn.
export const backdropOpacitySum = (p) => BACKDROPS.filter((b) => ['storm-sea', 'transition', 'field'].includes(b.id)).reduce((s, b) => s + b.opacity(p), 0);

// Sound: the mix map (public/audio-v2/mix-map.json) owns tempo, per-section gains and SFX rules. The sound sections
// below are the fifths of the page it is keyed by; they do not have to match the visual scene boundaries.
export const SOUND_SECTIONS = ['hero', 'run', 'shatter', 'moon', 'gate'].map((id, i) => ({ id, from: i / 5, to: (i + 1) / 5 }));
export const MIX_URL = '/audio-v2/mix-map.json';
export const AUDIO_URL = (file) => `/audio-v2/${file}.opus`;
// Bus gains match the offline mix used to measure the map (stems x1, beds x1, ambience x0.6).
export const MIX = { master: 1, music: 1, bed: 1, ambience: 0.6, sfx: 0.8, musicFadeInMs: 2000, mutedKey: 'lantern-tide.muted' };
// After the first click the melody joins the hero mix this many bars later (the map's note for the hero section).
export const ENTRY_MELODY = { gain: 0.4, afterBars: 1 };
// Interaction speed tilts one-shots up by this many semitones at full speed.
export const SPEED_TILT = { hover: 5 };

// Camera: every scene maps local progress u to a pose; poses join end-to-start.
const driftPath = new THREE.CatmullRomCurve3([
  new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.5, 0.12, -2.2), new THREE.Vector3(0.9, 0.05, -4.2), new THREE.Vector3(1.2, 0, -6),
]);
const stormPath = new THREE.CatmullRomCurve3([
  new THREE.Vector3(1.2, 0, -6), new THREE.Vector3(0.6, -0.1, -8.4), new THREE.Vector3(0.1, 0, -10.2), new THREE.Vector3(0, 0, -12),
]);
const ORBIT_CENTER = new THREE.Vector3(0, 0, -18);
const ORBIT_RADIUS = 6;
const deg = THREE.MathUtils.degToRad;

export function cameraPose(p, out = { pos: new THREE.Vector3(), yaw: 0, pitch: 0, lookAt: new THREE.Vector3() }) {
  const i = sceneIndexAt(p);
  const u = Math.min(1, Math.max(0, localU(SCENES[i], p)));
  switch (SCENES[i].id) {
    case 'gate':
      out.pos.set(0, 0, 0); out.yaw = 0; out.pitch = 0; break;
    case 'drift':
      driftPath.getPoint(u, out.pos); out.yaw = deg(-4) * u; out.pitch = 0; break;
    case 'storm':
      stormPath.getPoint(u, out.pos); out.yaw = deg(-4) * (1 - u); out.pitch = 0; break;
    case 'field': {
      const theta = deg(25) * u;
      out.pos.set(-ORBIT_RADIUS * Math.sin(theta), 0, ORBIT_CENTER.z + ORBIT_RADIUS * Math.cos(theta));
      out.yaw = theta;                                   // keep the cluster centred while orbiting left
      out.pitch = deg(12) * smoothstep(0.85, 1, u);
      break;
    }
    default: {
      const theta = deg(25);
      out.pos.set(-ORBIT_RADIUS * Math.sin(theta), 0, ORBIT_CENTER.z + ORBIT_RADIUS * Math.cos(theta));
      out.yaw = theta; out.pitch = deg(12) + deg(3) * u;
    }
  }
  return out;
}

export const whiteoutOpacity = (p) => triangle(WHITEOUT.from, WHITEOUT.to, p);
export const burstMask = (p) => triangle(BURST.from, BURST.to, p);
