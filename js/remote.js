'use strict';
/*
 * TV remote: play with one thumb on a standard Android TV remote (one-handed play).
 *
 * What a web page receives on Android TV (from the Android 14 and Chromium WebView source):
 *   arrows → ArrowUp/Down/Left/Right, OK → Enter, colour keys → ColorF0Red / ColorF1Green /
 *   ColorF2Yellow / ColorF3Blue (keyCode 0, so read e.key, not e.code), Page ▲▼ → PageUp /
 *   PageDown (Channel ▲▼ → ChannelUp / ChannelDown on other remotes), digits → "0"–"9",
 *   info → Info, subtitles → ClosedCaptionToggle.
 *   On the RockTek RC45 the colour keys are the small dots under the numbers ("Function" keys);
 *   the four wide bars at the bottom are app "Hot Keys" that the TV box keeps for itself.
 *   Back, volume, mute, Home, the mic and power never reach the page. Back goes "back" in the
 *   browser instead, so we keep one extra history entry and turn that into "pause".
 *
 * Remote mode (body.remote) is chosen on the start screen ("TV"). During play it also switches on
 * by itself when a remote-only key is pressed, or on Android when an arrow / OK / Page key is
 * pressed. In remote mode:
 *   ⬅️➡️ turn (instead of stepping sideways), ▲▼ look up/down (fly up/down while flying),
 *   OK does the obvious thing (get in / get out / light TNT / jump), and the view levels
 *   itself out while walking so it never stays stuck looking at the sky.
 */

const REMOTE_TURN_SLOW = 1.1;       // rad/s just after pressing ⬅️/➡️ (small taps aim precisely)
const REMOTE_TURN_FAST = 2.6;       // rad/s once held for REMOTE_TURN_RAMP seconds
const REMOTE_TURN_RAMP = 0.5;
const REMOTE_PITCH_SPEED = 1.3;     // rad/s while ▲/▼ is held
const REMOTE_LEVEL_PITCH = -0.12;   // where the view settles while walking
const REMOTE_LEVEL_DELAY = 1.0;     // seconds after the last ▲/▼ before levelling starts

/** Keys only a TV remote has: pressing one switches to remote mode. */
const REMOTE_ONLY_KEYS = new Set([
  'ColorF0Red', 'ColorF1Green', 'ColorF2Yellow', 'ColorF3Blue',
  'ChannelUp', 'ChannelDown', 'Info', 'ClosedCaptionToggle',
]);
/** On Android (TV box), these switch to remote mode too: a PC keyboard has them, a TV remote does as well. */
const REMOTE_NAV_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'PageUp', 'PageDown']);
const IS_ANDROID = /Android/.test(navigator.userAgent);

let backArmed = false;  // is our extra history entry in place?

function setRemoteMode(on) {
  if (game.remoteMode === on) return;
  game.remoteMode = on;
  document.body.classList.toggle('remote', on);
  if (on && game.touchMode) setTouchMode(false);
  resetHUDCache();  // hints and prompts are worded for the remote
}

/** True when the device has a mouse or a touch screen (VIA's own cursor doesn't count). */
function hasPointerDevice() {
  return !!(window.matchMedia && matchMedia('(any-pointer: fine), (any-pointer: coarse)').matches);
}

/**
 * Adds a history entry so the remote's Back button pauses instead of leaving the page.
 * Chrome skips history entries that were added without a key press or tap, so this is
 * (re)armed from key handlers only. After one Back the game is paused; a second Back at
 * the menu really leaves (the game has already saved).
 */
function armBackButton() {
  if (backArmed) return;
  try {
    history.pushState({ turboHeroPause: true }, '');
    backArmed = true;
  } catch (_) {
    // pushState can fail on some file:// setups: then Back just leaves (the game saves on the way out)
  }
}

function startRemotePlay() {
  armBackButton();  // runs inside the OK key press, so Chrome keeps the history entry
  hideMenu();
  releaseAllKeys();
}

/**
 * The nearby car the player is facing, or null. OK only gets into a car you walk up to,
 * so OK next to a car (for example right after getting out) still jumps.
 */
function carAhead() {
  const car = nearestCar();
  if (!car) return null;
  const f = forwardOf(player.yaw);
  const dx = car.x - player.x, dz = car.z - player.z;
  const d = Math.hypot(dx, dz) || 1;
  return (f.x * dx + f.z * dz) / d > 0.15 ? car : null;  // within about 80° of straight ahead
}

/** OK: get in or out of a car, light TNT, make friends with an animal, otherwise jump (hold = keep flying up). */
function okPressed() {
  if (player.driving) {
    exitCar();
    return;
  }
  const t = game.target;
  if (t && t.id === BLOCK.TNT) {
    interact();
    return;
  }
  const near = nearbyInteraction(carAhead());  // an animal or a car you face (js/pets.js)
  if (near) {
    if (near.kind === 'friend') befriend(near.creature);
    else enterCar(near.car);
    return;
  }
  keys.Space = true;  // released on keyup, like holding Space
  jumpPressed();
}

/** 🔴 / 🟢: break / build now, then again every BUILD_REPEAT_MS while held. */
function startBuildRepeat(key) {
  const action = key === 'ColorF0Red' ? breakBlock : placeBlock;
  if (remote.buildTimers[key]) return;
  if (!player.driving) action();
  remote.buildTimers[key] = setInterval(() => {
    if (!game.paused && !player.driving) action();
  }, BUILD_REPEAT_MS);
}

function stopBuildRepeat(key) {
  clearInterval(remote.buildTimers[key]);
  delete remote.buildTimers[key];
}

/**
 * Called first for every keydown. Returns true when the key was handled here
 * (the caller then stops; other keys go through the normal keyboard path).
 */
function handleRemoteKeyDown(e) {
  const key = e.key;
  if (REMOTE_ONLY_KEYS.has(key) || (IS_ANDROID && REMOTE_NAV_KEYS.has(key))) setRemoteMode(true);
  if (!game.remoteMode) return false;
  armBackButton();
  if (game.paused) return false;

  switch (key) {
    case 'Enter':
      if (!e.repeat) okPressed();
      return true;
    case 'ColorF0Red':
    case 'ColorF1Green':
      if (!e.repeat) startBuildRepeat(key);
      return true;
    case 'ColorF2Yellow':
      if (e.repeat) return true;
      if (player.driving) jumpPressed();  // horn + hop
      else setHeroMode(!player.hero);
      return true;
    case 'ColorF3Blue':
      keys.ShiftLeft = true;  // run / TURBO while held
      return true;
    case 'PageUp':
    case 'ChannelUp':
      remote.up = true;
      return true;
    case 'PageDown':
    case 'ChannelDown':
      remote.down = true;
      return true;
    case 'Info':
      if (!e.repeat) heroBlast();
      return true;
    case 'ClosedCaptionToggle':
      if (!e.repeat) summonEV();
      return true;
    case '0':
      if (!e.repeat) goHome();
      return true;
  }
  return false;
}

function handleRemoteKeyUp(e) {
  switch (e.key) {
    case 'Enter': keys.Space = false; break;
    case 'ColorF0Red': case 'ColorF1Green': stopBuildRepeat(e.key); break;
    case 'ColorF3Blue': keys.ShiftLeft = false; break;
    case 'PageUp': case 'ChannelUp': remote.up = false; break;
    case 'PageDown': case 'ChannelDown': remote.down = false; break;
  }
}

/** Per frame while walking or flying in remote mode: turning, looking up/down, auto-levelling. */
function updateRemote(dt) {
  const turn = (isLeftHeld() ? 1 : 0) - (isRightHeld() ? 1 : 0);
  if (turn) {
    remote.turnTime += dt;
    const ramp = Math.min(1, remote.turnTime / REMOTE_TURN_RAMP);
    player.yaw += turn * (REMOTE_TURN_SLOW + (REMOTE_TURN_FAST - REMOTE_TURN_SLOW) * ramp) * dt;
  } else {
    remote.turnTime = 0;
  }

  const look = (remote.up ? 1 : 0) - (remote.down ? 1 : 0);
  if (look && !player.flying) {  // while flying, ▲▼ move up/down instead (see isFlyUpHeld)
    player.pitch = clamp(player.pitch + look * REMOTE_PITCH_SPEED * dt, -MAX_PITCH, MAX_PITCH);
    remote.sinceLook = 0;
  } else {
    remote.sinceLook += dt;
    const moving = isForwardHeld() || isBackHeld();
    if (moving && remote.sinceLook > REMOTE_LEVEL_DELAY) {
      player.pitch += (REMOTE_LEVEL_PITCH - player.pitch) * Math.min(1, 2.5 * dt);
    }
  }
}

function initRemote() {
  window.addEventListener('popstate', () => {
    backArmed = false;
    if (!game.paused) pauseGame();
  });
}
