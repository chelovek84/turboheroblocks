'use strict';
/*
 * Touch controls: an arrow D-pad (slide between arrows, corners = diagonals),
 * drag anywhere else to look, and on-screen buttons. Buttons with data-k="<key code>"
 * press that key through pressKey(); data-a="break"/"place" repeat while held.
 * The layout CSS only applies while <body> has the "touch" class.
 */

const TOUCH_LOOK_SPEED = 0.0065;   // radians per pixel dragged
const TOUCH_ORBIT_SPEED = 0.008;
const BUILD_REPEAT_MS = 320;

let touchButtons = null;           // { jump, brk, plc, ... } filled by initTouch()
let dpadArrows = null;
let dpadPointer = null;            // pointerId of the finger on the D-pad
let lookPointer = null;            // pointerId of the finger dragging to look
let lookLastX = 0, lookLastY = 0;
const repeatTimers = new Set();

function setTouchMode(on) {
  if (on && game.remoteMode) setRemoteMode(false);
  game.touchMode = on;
  document.body.classList.toggle('touch', on);
  resetHUDCache();  // prompts and hints are worded differently for touch
}

/** Sets a button's emoji and caption (skips the DOM write if unchanged). */
function setButtonLabel(button, icon, text) {
  const html = icon + '<small>' + tr(text) + '</small>';
  if (button._html === html) return;
  button._html = html;
  button.innerHTML = html;
}

function setVisible(el, visible) {
  const display = visible ? '' : 'none';
  if (el.style.display !== display) el.style.display = display;
}

function setClass(el, name, on) {
  if (el.classList.contains(name) !== on) el.classList.toggle(name, on);
}

/** Buttons change with the situation: Drive / Get out / Light, Jump / Up / Horn, Run / TURBO. */
function updateTouchUI() {
  const b = touchButtons;
  const driving = !!player.driving;
  setVisible(b.brk, !driving);
  setVisible(b.plc, !driving);
  setVisible(b.down, !driving && player.flying);
  setVisible(b.v, !driving);
  setButtonLabel(b.jump, driving ? '📣' : '⬆️', driving ? 'Horn' : player.flying ? 'Up' : 'Jump');
  setButtonLabel(b.turbo, driving ? '⚡' : '🏃', driving ? 'TURBO' : 'Run');
  setClass(b.hero, 'on', player.hero);

  const t = game.target;
  const aimingAtTNT = !driving && t && t.id === BLOCK.TNT;
  const near = driving || aimingAtTNT ? null : nearbyInteraction(nearestCar());
  if (driving) setButtonLabel(b.e, '🚪', 'Get out');
  else if (aimingAtTNT) setButtonLabel(b.e, '💥', 'Light');
  else if (near && near.kind === 'friend') setButtonLabel(b.e, '🐾', near.creature.isPet ? 'Pat' : 'Friend');
  else setButtonLabel(b.e, '🚗', 'Drive');
  setClass(b.e, 'dim', !driving && !aimingAtTNT && !near);  // nothing to do right now

  setButtonLabel(b.mute, muted ? '🔇' : '🔊', '');
}

function setDpad(up, down, left, right) {
  dpad.up = up;
  dpad.down = down;
  dpad.left = left;
  dpad.right = right;
  for (const dir in dpadArrows) setClass(dpadArrows[dir], 'on', dpad[dir]);
}

/** The finger's direction from the D-pad centre picks up to two arrows (8 directions). */
function dpadFromPointer(e) {
  const rect = $('dpad').getBoundingClientRect();
  const dx = e.clientX - (rect.left + rect.width / 2);
  const dy = e.clientY - (rect.top + rect.height / 2);
  const d = Math.hypot(dx, dy);
  if (d < rect.width * 0.09) {  // dead zone in the middle
    setDpad(false, false, false, false);
    return;
  }
  const nx = dx / d, ny = dy / d;
  setDpad(ny < -0.4, ny > 0.4, nx < -0.4, nx > 0.4);
}

/** Lifts every finger: keys, D-pad, look drag and build/break repeats. */
function releaseAllTouch() {
  releaseAllKeys();
  dpadPointer = null;
  setDpad(false, false, false, false);
  lookPointer = null;
  repeatTimers.forEach(timer => clearInterval(timer));
  repeatTimers.clear();
  document.querySelectorAll('#touchUI .down').forEach(b => b.classList.remove('down'));
}

const POINTER_END_EVENTS = ['pointerup', 'pointercancel', 'lostpointercapture'];

function capturePointer(el, e) {
  try {
    el.setPointerCapture(e.pointerId);
  } catch (_) {
    // not supported: the events still arrive while the finger stays on the element
  }
}

function initTouch() {
  touchButtons = {
    jump: $('tbJump'), brk: $('tbBreak'), plc: $('tbPlace'), turbo: $('tbTurbo'), down: $('tbDown'),
    e: $('tbE'), hero: $('tbHero'), v: $('tbV'), mute: $('tbMute'),
  };
  dpadArrows = { up: $('aU'), down: $('aD'), left: $('aL'), right: $('aR') };

  // D-pad
  const pad = $('dpad');
  pad.addEventListener('pointerdown', e => {
    e.preventDefault();
    if (game.paused) return;
    dpadPointer = e.pointerId;
    capturePointer(pad, e);
    dpadFromPointer(e);
  });
  pad.addEventListener('pointermove', e => { if (e.pointerId === dpadPointer) dpadFromPointer(e); });
  const endDpad = e => {
    if (e.pointerId !== dpadPointer) return;
    dpadPointer = null;
    setDpad(false, false, false, false);
  };
  POINTER_END_EVENTS.forEach(type => pad.addEventListener(type, endDpad));

  // Drag to look (anywhere on the canvas that isn't covered by a control).
  canvas.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' || game.paused || lookPointer !== null) return;
    if (!game.touchMode) setTouchMode(true);
    lookPointer = e.pointerId;
    lookLastX = e.clientX;
    lookLastY = e.clientY;
    capturePointer(canvas, e);
  });
  canvas.addEventListener('pointermove', e => {
    if (e.pointerId !== lookPointer) return;
    const dx = e.clientX - lookLastX, dy = e.clientY - lookLastY;
    lookLastX = e.clientX;
    lookLastY = e.clientY;
    if (player.driving) {
      camera.orbit = clamp(camera.orbit - dx * TOUCH_ORBIT_SPEED, -MAX_ORBIT, MAX_ORBIT);
    } else {
      player.yaw -= dx * TOUCH_LOOK_SPEED;
      player.pitch = clamp(player.pitch - dy * TOUCH_LOOK_SPEED, -MAX_PITCH, MAX_PITCH);
    }
  });
  const endLook = e => { if (e.pointerId === lookPointer) lookPointer = null; };
  POINTER_END_EVENTS.forEach(type => canvas.addEventListener(type, endLook));

  // On-screen buttons
  document.querySelectorAll('#touchUI [data-k], #touchUI [data-a]').forEach(button => {
    let repeatTimer = null, held = false;
    const down = e => {
      e.preventDefault();
      if (game.paused || held) return;
      held = true;
      capturePointer(button, e);
      button.classList.add('down');
      if (button.dataset.k) {
        pressKey(button.dataset.k);
      } else {
        const action = button.dataset.a === 'break' ? breakBlock : placeBlock;
        if (!player.driving) action();
        repeatTimer = setInterval(() => { if (!game.paused && !player.driving) action(); }, BUILD_REPEAT_MS);
        repeatTimers.add(repeatTimer);
      }
    };
    const up = () => {
      if (!held) return;
      held = false;
      button.classList.remove('down');
      if (button.dataset.k) releaseKey(button.dataset.k);
      if (repeatTimer) {
        clearInterval(repeatTimer);
        repeatTimers.delete(repeatTimer);
        repeatTimer = null;
      }
    };
    button.addEventListener('pointerdown', down);
    POINTER_END_EVENTS.forEach(type => button.addEventListener(type, up));
  });
}
