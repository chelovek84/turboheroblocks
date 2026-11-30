'use strict';
/*
 * A tiny event bus, so new features can react to what happens in the game without the core
 * code knowing about them. Gameplay calls events.emit('boostPad', car); a feature (missions,
 * achievements, a sound, a statistic…) subscribes with events.on('boostPad', car => …).
 *
 * Listeners must not use Math.random() for gameplay-relevant things: tests replay the game
 * with seeded randomness, and an extra random call would change everything after it.
 *
 * The events the game emits (keep this list up to date when adding one):
 *   update        (dt)                    every simulation step, after physics
 *   worldStarted  ()                      a world was built/loaded and the player placed (js/save.js startWorld)
 *   carEntered    (car)                   the player got into a car
 *   carExited     (car)
 *   carSummoned   (car)
 *   boostPad      (car)                   the player's car hit a Turbo Boost Pad
 *   chargeStart   (car)                   the player's car started supercharging
 *   orbCollected  (orb)
 *   heroMode      (on)                    Hero Mode switched on/off
 *   flyStart / flyStop
 *   blockPlaced   ({ x, y, z, id })
 *   blockBroken   ({ x, y, z, id })
 *   explosion     ({ x, y, z, power })
 *   streetVisited ({ hy, en, driving })   the player reached another named street (js/mapworld.js)
 *   placeVisited  ({ icon, hy, en })      the player came near another named place (school, shop…)
 *   language      (code)                  the language was switched (js/i18n.js)
 *   petAdopted    (creature)              an animal became the player's pet (js/pets.js)
 *   petPatted     (creature)
 *   petRide       (car)                   the pet hopped onto the car the player got into
 */

const events = {
  listeners: new Map(),

  on(name, fn) {
    if (!this.listeners.has(name)) this.listeners.set(name, []);
    this.listeners.get(name).push(fn);
  },

  emit(name, data) {
    const list = this.listeners.get(name);
    if (list) for (const fn of list) fn(data);
  },
};
