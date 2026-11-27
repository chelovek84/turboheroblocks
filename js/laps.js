'use strict';
/*
 * Laps of the ring road: Vilnius + Minsk streets go all the way around both districts, so you can
 * drive round and round. Lap progress is the angle the player's car turns through around the ring's
 * centre (map.ring.cx/cz, from tools/maps/build_map.py) while it is ON the ring road; a full turn
 * either way is a lap. Driving through the districts doesn't count, so shortcuts don't help.
 *
 * Emits 'lap' ({ time, record }). The best lap is kept in progress.bestLap. keepCarInside puts a car that
 * somehow got over the hedge back on the road.
 */

const lap = {
  car: null,      // the car being timed
  angle: 0,       // radians turned around the centre so far (signed)
  last: null,     // the last angle seen while on the ring (null after leaving it)
  start: 0,       // game.time when this lap started
  timing: false,
};

function isOnRing(x, z) {
  const ring = worldTheme.map.ring;
  if (!ring || !mapLayers) return false;
  const px = Math.floor(x), pz = Math.floor(z), sx = worldTheme.map.sizeX;
  if (px < 0 || pz < 0 || px >= sx || pz >= worldTheme.map.sizeZ) return false;
  return ring.streets.includes(mapLayers.street[pz * sx + px]);
}

function updateLaps() {
  const ring = worldTheme.map.ring;
  const car = player.driving;
  if (car !== lap.car) {  // got in, out, or into another car: start over
    lap.car = car;
    lap.timing = false;
    lap.last = null;
  }
  if (!ring || !car) return;
  if (!isOnRing(car.x, car.z)) {
    lap.last = null;  // off the ring: this part doesn't count
    return;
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
  const record = !progress.bestLap || time < progress.bestLap;
  if (record) {
    progress.bestLap = time;
    saveProgress();
  }
  lap.angle -= Math.sign(lap.angle) * Math.PI * 2;  // the next lap starts right away
  lap.start = game.time;
  SFX.chime();
  showToast('🏁 LAP AROUND NOR NORK! ' + time.toFixed(1) + ' s' + (record ? '  🏆 NEW RECORD!' : ''), 2600);
  events.emit('lap', { time, record });
}

/** For the car panel: the running lap time (on the ring) and the best lap. */
function lapText() {
  const best = progress.bestLap ? '🏆 Best ' + progress.bestLap.toFixed(1) + ' s' : '';
  if (player.driving && lap.timing && lap.car === player.driving) {
    const done = Math.min(99, Math.floor(Math.abs(lap.angle) / (Math.PI * 2) * 100));
    return '🏁 ' + (game.time - lap.start).toFixed(1) + ' s · ' + done + '%' + (best ? '  ' + best : '');
  }
  return best;
}

/**
 * Safety net: the hedge keeps cars inside the ring, but a wild boost-pad jump could still land one
 * outside. Then it is put back where it last was inside, so nobody gets stranded.
 */
const carHome = { car: null, x: 0, y: 0, z: 0, yaw: 0, outside: 0 };
function keepCarInside(dt) {
  const car = player.driving;
  if (!car || !worldTheme.map.ring) return;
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
  showToast('🌳 Oops, the hedge! Back on the road!', 1600);
}

function initLaps() {
  events.on('update', updateLaps);
  events.on('update', keepCarInside);
}
