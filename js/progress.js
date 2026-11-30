'use strict';
/*
 * The player's progress: missions done, unlocked cars, best lap. It is saved separately from
 * the world (localStorage[PROGRESS_KEY]), so "New World" never takes away anything earned.
 *
 * localStorage[PROGRESS_KEY] = JSON {
 *   v: 2,
 *   mission,   // index of the current mission in MISSIONS (= number of missions done)
 *   count,     // progress toward the current mission's goal (e.g. orbs collected so far)
 *   cars,      // unlocked non-starter car type indices
 *   pet,       // CREATURE_TYPES index of the pet (js/pets.js), −1 = none
 *   timeMode,  // 'auto' | 'day' | 'night' (js/daynight.js)
 *   bestLap,   // seconds for a lap of the main ring road (js/laps.js), 0 = none
 *   bestLaps,  // the same for the other rings: { ring id: seconds }
 * }
 */

const PROGRESS_KEY = SAVE_KEY + '-progress';

const progress = {
  mission: 0,
  count: 0,
  cars: [],
  pet: -1,         // CREATURE_TYPES index of the player's pet, −1 = none
  bestLap: 0,      // seconds for a lap of the ring road (js/laps.js), 0 = none yet
  bestLaps: {},    // the same for the other rings: { ring id: seconds }
  timeMode: 'auto',// 'auto' | 'day' | 'night' (js/daynight.js)
  newCars: [],     // unlocked but not summoned yet: the next summons give these first (not saved)
};

function loadProgress() {
  try {
    const data = JSON.parse(localStorage.getItem(PROGRESS_KEY) || 'null');
    if (!data) return;
    if (data.v === 2) {  // v1 had different missions (and worlds): those start over, cars and pet stay
      if (Number.isInteger(data.mission) && data.mission >= 0) progress.mission = data.mission;
      if (Number.isInteger(data.count) && data.count >= 0) progress.count = data.count;
    }
    if (Array.isArray(data.cars)) progress.cars = data.cars.filter(t => validCarType(t) === t && t > 0);
    if (data.v === 2 && typeof data.bestLap === 'number' && data.bestLap > 0) progress.bestLap = data.bestLap;
    if (data.bestLaps && typeof data.bestLaps === 'object') {
      for (const id in data.bestLaps) if (data.bestLaps[id] > 0) progress.bestLaps[id] = +data.bestLaps[id];
    }
    if (Number.isInteger(data.pet) && data.pet >= 0) {
      // v1 had more animals: its cat (index 8) is a cat now, every other pet becomes a dog.
      progress.pet = data.v === 2 ? Math.min(data.pet, CREATURE_TYPES.length - 1) : data.pet === 8 ? 1 : 0;
    }
    if (['auto', 'day', 'night'].includes(data.timeMode)) progress.timeMode = data.timeMode;
  } catch (e) {
    // broken or blocked storage: start fresh
  }
}

function saveProgress() {
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify({
      v: 2, mission: progress.mission, count: progress.count, cars: progress.cars, pet: progress.pet, timeMode: progress.timeMode, bestLap: progress.bestLap, bestLaps: progress.bestLaps,
    }));
  } catch (e) {
    // storage full or blocked: progress just isn't kept
  }
}

function isCarUnlocked(type) {
  return !!CAR_TYPES[type].starter || progress.cars.includes(type);
}

/** All car types the player can summon, in registry order. */
function unlockedCarTypes() {
  return CAR_TYPES.map((_, type) => type).filter(isCarUnlocked);
}

function unlockCar(type) {
  if (isCarUnlocked(type)) return;
  progress.cars.push(type);
  progress.newCars.push(type);
  saveProgress();
}
