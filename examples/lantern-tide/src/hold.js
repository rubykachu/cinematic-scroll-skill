import { RUN, HOLD, byId, localU } from './story.js';
import { clamp } from './math.js';
import * as sound from './audio.js';

const field = byId('field');
// Holding works over the hero (the character reacts) and over the field scene (ignites the lantern).
export const inHeroRange = (p) => p <= RUN.fadeOut.from;   // hero and run scene: the subject reacts to a hold
export const inHoldRange = (p) => {
  if (inHeroRange(p)) return true;
  if (p < field.from || p > field.to) return false;
  const u = localU(field, p);
  return u >= HOLD.uFrom && u <= HOLD.uTo;
};

// Hold-to-ignite state machine. `value` (uHold) is derived from timestamps every frame, so a release
// is just the value falling again, never a second animation.
export const hold = {
  phase: 'idle',      // idle | pending | charging | lit | grace | decay | reversing
  value: 0,           // 0..1, drives the particle shader and the ring
  igniteCount: 0,
  igniteAt: -1e9,     // performance.now() of the last ignite, drives the one-shot bloom/burst
  down: false,
  _downAt: 0, _enteredAt: 0, _from: 0, _touch: false,
};

const enter = (phase, now) => { hold.phase = phase; hold._enteredAt = now; hold._from = hold.value; };

function ignite(now) {
  hold.igniteCount += 1;
  hold.igniteAt = now;
  sound.play('ignite');
  enter('lit', now);
}

export function pointerDown(now, p, pointerType) {
  if (!inHoldRange(p)) return false;
  hold.down = true;
  hold._downAt = now;
  if (pointerType === 'touch') { hold._touch = true; return true; }
  hold._touch = false;
  if (hold.phase === 'grace' || hold.phase === 'decay' || hold.phase === 'lit') {
    hold.value = 1;
    enter('lit', now);               // already ignited: go straight to the lit state
  } else {
    hold.value = 0;
    enter('pending', now);
  }
  return true;
}

export function pointerUp(now) {
  if (!hold.down) return;
  hold.down = false;
  if (hold._touch) {                    // tap toggles the lit state on touch devices
    if (hold.phase === 'lit') enter('decay', now);
    else { hold.value = 1; ignite(now); }
    return;
  }
  if (hold.phase === 'pending') { enter('idle', now); hold.value = 0; }
  else if (hold.phase === 'charging') { sound.chargeStop(HOLD.soundFadeMs, now - hold._downAt); enter('reversing', now); }
  else if (hold.phase === 'lit') enter('grace', now);
}

export function update(now, p) {
  if (hold.down && !hold._touch && !inHoldRange(p)) pointerUp(now);
  const elapsed = now - hold._enteredAt;
  switch (hold.phase) {
    case 'pending':
      if (now - hold._downAt >= HOLD.thresholdMs) { enter('charging', now); sound.chargeStart(); }
      break;
    case 'charging': {
      hold.value = clamp((now - hold._downAt) / HOLD.durationMs);
      sound.chargeUpdate(hold.value);
      if (hold.value >= 1) { sound.chargeStop(HOLD.soundFadeMs); ignite(now); }
      break;
    }
    case 'reversing':
      hold.value = hold._from * (1 - clamp(elapsed / HOLD.reverseMs));
      if (elapsed >= HOLD.reverseMs) { hold.value = 0; enter('idle', now); }
      break;
    case 'lit': hold.value = 1; break;
    case 'grace': if (elapsed >= HOLD.graceMs) enter('decay', now); break;
    case 'decay':
      hold.value = 1 - clamp(elapsed / HOLD.decayMs);
      if (elapsed >= HOLD.decayMs) { hold.value = 0; enter('idle', now); }
      break;
    default: break;
  }
}

export const holdMs = (now) => (hold.down ? now - hold._downAt : 0);
