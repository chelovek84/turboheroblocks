'use strict';
/*
 * Saving, loading and starting worlds. (The player's progress, missions and unlocked cars, is saved
 * separately in js/progress.js and survives New World.)
 *
 * Every world type (js/worlds.js) has its own save: worldSaveKey(id) . The world played last is
 * remembered in localStorage[CURRENT_WORLD_KEY].
 *
 * localStorage[worldSaveKey(id)] = JSON {
 *   v: 1,
 *   seed,                      // the world is regenerated from this…
 *   edits: "idx:id,idx:id,…",  // …then these block changes are re-applied (both numbers in base 36)
 *   p: [x, y, z, yaw, pitch],  // player
 *   hero, sel, muted,
 *   cars: [[x, y, z, yaw, type, [r, g, b], battery], …],
 *   t,                         // time of day 0…1 (js/daynight.js)
 * }
 */

const CURRENT_WORLD_KEY = SAVE_KEY + '-current-world';

function worldSaveKey(id) {
  return SAVE_KEY + '-world-' + id;
}

function saveGame() {
  try {
    const round = v => Math.round(v * 100) / 100;
    const editList = [];
    edits.forEach((id, index) => editList.push(index.toString(36) + ':' + id.toString(36)));
    const data = {
      v: 1,
      seed: game.seed,
      edits: editList.join(','),
      p: [round(player.x), round(player.y), round(player.z), round(player.yaw), round(player.pitch)],
      hero: player.hero,
      sel: game.selectedSlot,
      muted,
      t: Math.round(game.dayTime * 1000) / 1000,
      cars: cars.map(c => [round(c.x), round(c.y), round(c.z), round(c.yaw), c.type, c.color.map(round), Math.round(c.battery)]),
    };
    localStorage.setItem(worldSaveKey(worldTheme.id), JSON.stringify(data));
  } catch (e) {
    // Storage full or blocked (private mode): the game just doesn't save.
  }
}

function loadSave() {
  try {
    const text = localStorage.getItem(worldSaveKey(worldTheme.id));
    return text ? JSON.parse(text) : null;
  } catch (e) {
    return null;
  }
}

/** Builds the world from a save (or a fresh random world when `save` is null). Every field is validated. */
function startWorld(save) {
  game.seed = save && typeof save.seed === 'number' ? save.seed : (Math.random() * 2147483647) | 0;
  generateWorld(game.seed);  // js/mapworld.js (sets the world size from the map)

  edits.clear();
  if (save && typeof save.edits === 'string' && save.edits.length) {
    for (const pair of save.edits.split(',')) {
      const colon = pair.indexOf(':');
      if (colon < 0) continue;
      const index = parseInt(pair.slice(0, colon), 36);
      const id = parseInt(pair.slice(colon + 1), 36);
      if (index >= 0 && index < world.length && id >= 0 && id < NUM_BLOCKS) {
        world[index] = id;
        edits.set(index, id);
      }
    }
  }
  for (const chunk of chunks) chunk.dirty = true;

  litTNT.clear();
  particles.length = 0;
  beams.length = 0;
  cars.length = 0;
  player.driving = null;
  if (save && Array.isArray(save.cars) && save.cars.length) {
    for (const c of save.cars) {
      if (Array.isArray(c) && c.length >= 7) cars.push(makeCar(+c[0], +c[1], +c[2], +c[3], validCarType(c[4]), c[5], +c[6]));
    }
  }
  if (!cars.length) spawnStarterCars();
  spawnOrbs();
  spawnClouds();

  game.dayTime = save && typeof save.t === 'number' && save.t >= 0 && save.t < 1 ? save.t : DAY_START_TIME;

  player.vx = player.vy = player.vz = 0;
  player.flying = false;
  player.stepOffset = 0;
  player.hero = !!(save && save.hero);
  if (save && Array.isArray(save.p) && save.p.every(v => isFinite(v))) {
    player.x = clamp(save.p[0], 1, WORLD_X - 1);
    player.y = save.p[1];
    player.z = clamp(save.p[2], 1, WORLD_Z - 1);
    player.yaw = save.p[3];
    player.pitch = save.p[4];
  } else {
    const home = homePoint();
    player.x = home.x;
    player.z = home.z;
    player.y = home.y;
    player.yaw = home.yaw;
    player.pitch = -0.1;
  }
  // Never start inside a block.
  for (let i = 0; i < 40 && boxHitsBlocks(player.x, player.y, player.z, PLAYER_SIZE.halfWidth, PLAYER_SIZE.height); i++) player.y += 1;

  selectSlot(save && typeof save.sel === 'number' ? save.sel : 0, false);
  if (save && save.muted) muted = true;
  updateCamera(1);  // dt >= 1 snaps the chase cam into place
  events.emit('worldStarted');  // features fill the new world (animals, the pet, …)
}

/** The world played last time (the first world the first time). */
function loadCurrentWorld() {
  try {
    worldTheme = findWorldTheme(localStorage.getItem(CURRENT_WORLD_KEY));
  } catch (e) {
    worldTheme = WORLD_THEMES[0];
  }
}

/** Saves this world and opens another one (its own save, or a fresh one). Nothing is ever lost. */
function switchWorld(id) {
  if (id === worldTheme.id) return;
  saveGame();
  worldTheme = findWorldTheme(id);
  try {
    localStorage.setItem(CURRENT_WORLD_KEY, worldTheme.id);
  } catch (e) {
    // ignore
  }
  startWorld(loadSave());
  resetHUDCache();
  showToast(worldTheme.icon + ' Welcome to ' + worldTheme.name + '!', 2500);
}

function newWorld() {
  if (!confirm('Start a brand NEW ' + worldTheme.name + ' world?\n\nEverything you built in this world will be erased!')) return;
  try {
    localStorage.removeItem(worldSaveKey(worldTheme.id));
  } catch (e) {
    // ignore
  }
  game.summonCount = 0;
  startWorld(null);
  saveGame();
  showToast('🌍 A brand new world!');
}
