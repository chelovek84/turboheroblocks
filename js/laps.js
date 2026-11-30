'use strict';
/*
 * Laps of the ring roads: Vilnius + Minsk streets go all the way around the 8th and 9th blocks (the main
 * ring, map.rings[0]), Hunan Avetisyan + Davit Bek around the 7th, so you can drive round and round. Lap
 * progress is the angle the player's car turns through around the ring's centre (cx/cz, from
 * tools/maps/build_map.js) while it is ON that ring's streets; a full turn either way is a lap. Driving
 * through the districts doesn't count, so shortcuts don't help. Moving to another ring starts over.
 *
 * Emits 'lap' ({ ring, time, record }). Best laps are kept in progress.bestLap (main ring) / bestLaps (others). keepCarInside puts a car that
 * somehow got over the hedge back on the road.
 */

const lap = {
  car: null,      // the car being timed
  ring: null,     // the ring it is on (or was on last)
  angle: 0,       // radians turned around the centre so far (signed)
  last: null,     // the last angle seen while on the ring (null after leaving it)
  start: 0,       // game.time when this lap started
  timing: false,
};

/** The ring whose road is under (x, z), or null. */
function ringAt(x, z) {
  if (!mapLayers) return null;
  const px = Math.floor(x), pz = Math.floor(z), sx = worldTheme.map.sizeX;
  if (px < 0 || pz < 0 || px >= sx || pz >= worldTheme.map.sizeZ) return null;
  const street = mapLayers.street[pz * sx + px];
  return street && worldTheme.map.rings.find(ring => ring.streets.includes(street)) || null;
}

/** Best lap time of a ring in seconds (0 = none yet). */
function bestLapOf(ring) {
  return (ring === worldTheme.map.rings[0] ? progress.bestLap : progress.bestLaps[ring.id]) || 0;
}

function setBestLap(ring, time) {
  if (ring === worldTheme.map.rings[0]) progress.bestLap = time;
  else progress.bestLaps[ring.id] = time;
  saveProgress();
}

function updateLaps() {
  const car = player.driving;
  if (car !== lap.car) {  // got in, out, or into another car: start over
    lap.car = car;
    lap.timing = false;
    lap.last = null;
  }
  if (!car) return;
  const ring = ringAt(car.x, car.z);
  if (!ring) {
    lap.last = null;  // off the ring: this part doesn't count
    return;
  }
  if (ring !== lap.ring) {  // drove over to the other ring: start over
    lap.ring = ring;
    lap.timing = false;
    lap.last = null;
  }
  const a = Math.atan2(car.z - ring.cz, car.x - ring.cx);
  if (!lap.timing) {
    lap.timing = true;
    lap.start = game.time;
    lap.angle = 0;
  }
  if (lap.last !== null) {
    const d = a - lap.last;
    lap.angle += Math.atan2(Math.sin(d), Math.cos(d));
  }
  lap.last = a;
  if (Math.abs(lap.angle) < Math.PI * 2) return;

  const time = game.time - lap.start;
  const best = bestLapOf(ring);
  const record = !best || time < best;
  if (record) setBestLap(ring, time);
  lap.angle -= Math.sign(lap.angle) * Math.PI * 2;  // the next lap starts right away
  lap.start = game.time;
  SFX.chime();
  showToast(tr('🏁 LAP AROUND {ring}! {t} s', { ring: tr(ring.name).toUpperCase(), t: time.toFixed(1) }) + (record ? '  ' + tr('🏆 NEW RECORD!') : ''), 2600);
  events.emit('lap', { ring: ring.id, time, record });
}

/** For the car panel: the running lap time (on the ring) and the best lap. */
function lapText() {
  const bestTime = bestLapOf(lap.timing && lap.ring || worldTheme.map.rings[0]);
  const best = bestTime ? tr('🏆 Best {t} s', { t: bestTime.toFixed(1) }) : '';
  if (player.driving && lap.timing && lap.car === player.driving) {
    const done = Math.min(99, Math.floor(Math.abs(lap.angle) / (Math.PI * 2) * 100));
    return tr('🏁 {t} s · {done}%', { t: (game.time - lap.start).toFixed(1), done }) + (best ? '  ' + best : '');
  }
  return best;
}

/**
 * Safety net: the hedge keeps cars inside, but a wild boost-pad jump could still land one
 * outside. Then it is put back where it last was inside, so nobody gets stranded.
 */
const carHome = { car: null, x: 0, y: 0, z: 0, yaw: 0, outside: 0 };
function keepCarInside(dt) {
  const car = player.driving;
  if (!car) return;
  if (car !== carHome.car) Object.assign(carHome, { car, x: car.x, y: car.y, z: car.z, yaw: car.yaw, outside: 0 });
  if (isPlayArea(car.x, car.z)) {
    if (car.onGround) Object.assign(carHome, { x: car.x, y: car.y, z: car.z, yaw: car.yaw, outside: 0 });
    return;
  }
  carHome.outside += dt;
  if (carHome.outside < 0.4) return;
  car.x = carHome.x;
  car.y = carHome.y + 0.2;
  car.z = carHome.z;
  car.yaw = carHome.yaw;
  car.speed = 0;
  car.vy = 0;
  carHome.outside = 0;
  showToast(tr('🌳 Oops, the hedge! Back on the road!'), 1600);
}

function initLaps() {
  events.on('update', updateLaps);
  events.on('update', keepCarInside);
}
