'use strict';
/*
 * The HTML overlay: hotbar, hero badge, key hints, car panel (speed + battery),
 * the "Press E" prompt and toast messages. DOM writes are cached so that an
 * unchanged HUD costs nothing per frame.
 */

const hotbarSlots = [];
let hudMode = '';            // 'walk' or 'drive': which hint set is showing
let hudCache = {};           // last value written to each HUD element
let toastTimer = null;
let blockNameTimer = null;

const HINTS_WALK = [
  ['WASD/Arrows', 'Move'], ['Space', 'Jump'], ['Click', 'Break'], ['R-Click', 'Build'],
  ['E', 'Drive / Pet / TNT'], ['V', 'Summon EV'], ['H', 'Hero'], ['F', 'Blast'], ['R', 'Unstuck'], ['M', 'Sound'], ['G', 'Guide'],
];
const HINTS_DRIVE = [
  ['W/S ↑↓', 'Go / Back'], ['A/D ←→', 'Steer'], ['Shift', 'TURBO'], ['Space', 'Hop + Horn'],
  ['E', 'Get out'], ['F', 'Blast'], ['Mouse', 'Look'], ['G', 'Guide'],
];
const HINTS_REMOTE_WALK = [
  ['⬆️⬇️', 'Walk'], ['⬅️➡️', 'Turn'], ['▲▼', 'Look'], ['OK', 'Jump / Drive'], ['🔴', 'Break'], ['🟢', 'Build'],
  ['🟡', 'Hero'], ['🔵', 'Run'], ['1-9', 'Block'], ['0', 'Home'], ['Back', 'Guide'],
];
const HINTS_REMOTE_DRIVE = [
  ['⬆️⬇️', 'Go / Back'], ['⬅️➡️', 'Steer'], ['🔵', 'TURBO'], ['🟡', 'Hop + Horn'], ['OK', 'Get out'], ['Back', 'Guide'],
];

/** A big friendly message at the top of the screen for `ms` milliseconds. */
function showToast(message, ms) {
  const el = $('toast');
  el.textContent = message;
  el.style.opacity = 1;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.style.opacity = 0; }, ms || 1800);
}

/** Forget what the HUD shows, so the next updateHUD() redraws everything. */
function resetHUDCache() {
  hudMode = '';
  hudCache = {};
}

function setTextCached(id, text) {
  if (hudCache[id] === text) return;
  hudCache[id] = text;
  $(id).textContent = text;
}

/** Draws a little isometric cube of a block (side, side, top) onto a 48×48 canvas. */
function drawBlockIcon(iconCanvas, id) {
  const g = iconCanvas.getContext('2d');
  g.imageSmoothingEnabled = false;
  g.clearRect(0, 0, 48, 48);
  const topTile = BLOCK_TEXTURES[id][TEX_TOP];
  const sideTile = BLOCK_TEXTURES[id][TEX_SIDE];

  // Draws a tile through an affine transform, then darkens it (only where the tile has pixels).
  const face = (tile, a, b, c, d, e, f, darken) => {
    g.setTransform(a, b, c, d, e, f);
    g.globalCompositeOperation = 'source-over';
    g.drawImage(atlasCanvas, tile * TILE_PX, 0, TILE_PX, TILE_PX, 0, 0, TILE_PX, TILE_PX);
    if (darken) {
      g.globalCompositeOperation = 'source-atop';
      g.fillStyle = 'rgba(0,0,0,' + darken + ')';
      g.fillRect(0, 0, TILE_PX, TILE_PX);
    }
  };
  face(sideTile, 1.25, 0.625, 0, 1.375, 4, 12, 0.22);    // left side
  face(sideTile, 1.25, -0.625, 0, 1.375, 24, 22, 0.42);  // right side
  face(topTile, 1.25, 0.625, -1.25, 0.625, 24, 2, 0);    // top
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'source-over';
}

function initHUD() {
  const hotbar = $('hotbar');
  for (let i = 0; i < HOTBAR_SIZE; i++) {
    const slot = document.createElement('div');
    slot.className = 'slot';
    const number = document.createElement('span');
    number.textContent = i + 1;
    const icon = document.createElement('canvas');
    icon.width = 48;
    icon.height = 48;
    drawBlockIcon(icon, i + 1);
    slot.appendChild(icon);
    slot.appendChild(number);
    hotbar.appendChild(slot);
    hotbarSlots.push(slot);
    slot.addEventListener('pointerdown', e => {
      e.preventDefault();
      selectSlot(i);
    });
  }
}

/** Selects a hotbar slot (wraps around) and briefly shows the block's name unless showName is false. */
function selectSlot(i, showName) {
  game.selectedSlot = (i + HOTBAR_SIZE) % HOTBAR_SIZE;
  hotbarSlots.forEach((slot, k) => slot.classList.toggle('sel', k === game.selectedSlot));
  if (showName === false) return;
  const label = $('blockName');
  label.textContent = tr(BLOCK_NAMES[game.selectedSlot + 1]);
  label.style.opacity = 1;
  clearTimeout(blockNameTimer);
  blockNameTimer = setTimeout(() => { label.style.opacity = 0; }, 1500);
}

function updateHUD() {
  const car = player.driving;

  // Walking vs driving: different hints, car panel, crosshair.
  const mode = car ? 'drive' : 'walk';
  if (mode !== hudMode) {
    hudMode = mode;
    const hints = game.remoteMode
      ? (mode === 'drive' ? HINTS_REMOTE_DRIVE : HINTS_REMOTE_WALK)
      : (mode === 'drive' ? HINTS_DRIVE : HINTS_WALK);
    $('hints').innerHTML = hints.map(([key, what]) => '<span class="chip"><b>' + tr(key) + '</b> ' + tr(what) + '</span>').join('');
    $('carPanel').style.display = mode === 'drive' ? 'block' : 'none';
    $('cross').style.display = mode === 'drive' ? 'none' : 'block';
  }

  const heroText = player.hero
    ? tr(player.flying ? '🦸 HERO MODE • ✈️ FLYING' : '🦸 HERO MODE ON')
    : byInput('🙂 Hero Mode: OFF (press H)', '🙂 Hero Mode: OFF (press H)', '🙂 Hero Mode: OFF (press 🟡)');
  if (hudCache.hero !== heroText) {
    hudCache.hero = heroText;
    const badge = $('heroBadge');
    badge.textContent = heroText;
    badge.classList.toggle('on', player.hero);
  }

  if (car) updateCarPanel(car);
  setTextCached('mission', missionText());
  setTextCached('place', placeText());  // street / nearby place in real-map worlds (js/mapworld.js)

  // Context prompt in the middle of the screen.
  let prompt = '';
  const t = game.target;
  if (!car && !game.paused) {
    if (t && t.id === BLOCK.TNT) {
      prompt = litTNT.has(blockIndex(t.x, t.y, t.z)) ? tr('💥 RUN!') : byInput('Press E to light the TNT! 💥', 'Tap 💥 Light for the TNT!', 'Press OK to light the TNT! 💥');
    } else {
      const near = nearbyInteraction(game.remoteMode ? carAhead() : nearestCar());
      if (near && near.kind === 'friend') prompt = friendPrompt(near.creature);
      else if (near) prompt = byInput('Press E to drive! 🚗', 'Tap 🚗 Drive to hop in!', 'Press OK to drive! 🚗');
    }
  }
  if (hudCache.prompt !== prompt) {
    hudCache.prompt = prompt;
    const el = $('prompt');
    el.textContent = prompt;
    el.style.display = prompt ? 'block' : 'none';
  }

  if (game.touchMode) updateTouchUI();
}

function updateCarPanel(car) {
  setTextCached('spdNum', String(Math.round(Math.abs(car.speed) * 6)));  // "km/h"
  const battery = Math.round(car.battery);
  setTextCached('battTxt', (car.charging ? '⚡ ' : '🔋 ') + battery + '%');

  const fill = $('battFill');
  const width = battery + '%';
  if (hudCache.battWidth !== width) {
    hudCache.battWidth = width;
    fill.style.width = width;
  }
  const color = battery > 50 ? '#4cff7a' : battery > 20 ? '#ffd23f' : '#ff4b4b';
  if (hudCache.battColor !== color) {
    hudCache.battColor = color;
    fill.style.background = color;
  }

  let status = '';
  if (car.turboOn) status = '⚡ LUDICROUS TURBO! ⚡';
  else if (car.charging) status = '⚡ SUPERCHARGING ⚡';
  else if (battery < 1) status = '🐢 Eco mode – find a ⚡ charger!';
  setTextCached('turboTxt', tr(status));
  setTextCached('lapTxt', lapText());  // ring laps (js/laps.js)
}
