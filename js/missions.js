'use strict';
/*
 * Missions: one at a time, in order, shown in the HUD. Finishing one plays a fanfare and may
 * unlock a car. To add a mission, add an entry to MISSIONS:
 *
 *   icon, text   what the HUD and the guide show
 *   event        the game event that counts (see the list in js/events.js) …
 *   when(data)   … optionally only when this returns true for the event's data
 *   goal         how many times (default 1)
 *   check()      instead of an event: done as soon as this returns true (tested every step)
 *   reward       { car: typeIndex } unlocks that car type (js/cars.js)
 *
 * Progress is stored in js/progress.js, so it survives New World. Missions about real places use
 * the 'streetVisited' / 'placeVisited' events from js/mapworld.js.
 */

const MISSIONS = [
  { icon: '🚗', text: 'Get into a car', event: 'carEntered' },
  { icon: '🚀', text: 'Drive over a Turbo Boost Pad', event: 'boostPad' },
  { icon: '⚡', text: 'Charge a car at a ⚡ charger (at a parking lot)', event: 'chargeStart', reward: { car: 3 } },
  { icon: '🛣️', text: 'Drive along Vilnius Street', event: 'streetVisited', when: s => s.driving && /Vilny/.test(s.en) },
  { icon: '🦸', text: 'Turn on Hero Mode', check: () => player.hero },
  { icon: '✈️', text: 'Fly higher than the rooftops', check: () => player.flying && player.y > 40 },
  { icon: '✨', text: 'Collect Hero Power Orbs', event: 'orbCollected', goal: 3, reward: { car: 4 } },
  { icon: '🏫', text: 'Go to a school', event: 'placeVisited', when: p => p.icon === '🏫' },
  { icon: '🛝', text: 'Find a playground', event: 'placeVisited', when: p => p.icon === '🛝' },
  { icon: '🛒', text: 'Drive to a supermarket', event: 'placeVisited', when: p => p.icon === '🛒' && !!player.driving, reward: { car: 5 } },
  { icon: '🧱', text: 'Build with blocks', event: 'blockPlaced', goal: 15 },
  { icon: '🐾', text: 'Make a dog or a cat your pet', event: 'petAdopted' },
  { icon: '💕', text: 'Pat your pet', event: 'petPatted', goal: 3 },
  { icon: '🚗', text: 'Take your pet for a drive', event: 'petRide', reward: { car: 7 } },
  { icon: '🗺️', text: 'Drive to Minsk Street', event: 'streetVisited', when: s => s.driving && /Minsk/.test(s.en), reward: { car: 6 } },
  { icon: '🏁', text: 'Drive all the way around Nor Nork (Vilnius + Minsk)', event: 'lap', when: l => l.ring === 'n89' },
  { icon: '⏱️', text: 'Drive around Nor Nork in under 65 seconds', event: 'lap', when: l => l.ring === 'n89' && l.time < 65, reward: { car: 8 } },
  { icon: '🚒', text: 'Drive all the way around the 7th block', event: 'lap', when: l => l.ring === 'n7', reward: { car: 9 } },
  { icon: '🚎', text: 'Drive all the way around the 5th block', event: 'lap', when: l => l.ring === 'n5', reward: { car: 10 } },
];

const MISSION_REWARD_DELAY_MS = 1900;  // the reward toast follows the "mission complete" toast

function currentMission() {
  return MISSIONS[progress.mission] || null;
}

function completeMission() {
  const mission = currentMission();
  progress.mission++;
  progress.count = 0;
  saveProgress();

  SFX.hero();
  SFX.chime();
  celebrate();
  showToast(tr('⭐ MISSION COMPLETE! ⭐'), MISSION_REWARD_DELAY_MS);

  const type = mission.reward && mission.reward.car;
  if (type !== undefined && !isCarUnlocked(type)) {
    unlockCar(type);
    setTimeout(() => {
      SFX.horn();
      showToast(tr('🎁 NEW CAR: {car}!', { car: CAR_TYPES[type].icon + ' ' + tr(CAR_TYPES[type].name) }) + ' ' +
        byInput('Press V to get it!', 'Tap 🚙 New EV to get it!', 'Press 💬 Subtitles to get it!'), 4000);
    }, MISSION_REWARD_DELAY_MS);
  } else if (!currentMission()) {
    setTimeout(() => showToast(tr('🏆 ALL MISSIONS DONE! You are a SUPER HERO! 🏆'), 4000), MISSION_REWARD_DELAY_MS);
  }
}

/** A ring of gold and cyan sparks around the player (no Math.random: keeps test replays exact). */
function celebrate() {
  const cx = player.x, cy = player.y + 1.2, cz = player.z;
  for (let i = 0; i < 36; i++) {
    const a = i / 36 * Math.PI * 2;
    spawnParticle({
      x: cx, y: cy, z: cz,
      vx: Math.cos(a) * 6, vy: 5 + (i % 3) * 2, vz: Math.sin(a) * 6,
      life: 1.1, color: i % 2 ? [1, 0.85, 0.2] : [0.3, 1, 1], size: 0.11, glow: true, gravity: 8, drag: 1,
    });
  }
}

function onMissionEvent(name, data) {
  const mission = currentMission();
  if (!mission || mission.event !== name) return;
  if (mission.when && !mission.when(data)) return;
  progress.count++;
  if (progress.count >= (mission.goal || 1)) {
    completeMission();
  } else {
    SFX.chime();
    saveProgress();
  }
}

function checkMission() {
  const mission = currentMission();
  if (mission && mission.check && mission.check()) completeMission();
}

/** One line for the HUD. */
function missionText() {
  const mission = currentMission();
  if (!mission) return tr('🏆 All missions done!') + ' ' +
    (progress.bestLap ? tr('Best lap {t} s – beat it!', { t: progress.bestLap.toFixed(1) }) : tr('You are a SUPER HERO!'));
  const goal = mission.goal || 1;
  const count = goal > 1 ? ' (' + progress.count + '/' + goal + ')' : '';
  const prize = mission.reward && mission.reward.car !== undefined ? ' 🎁' : '';
  return '🎯 ' + (progress.mission + 1) + '/' + MISSIONS.length + '  ' + mission.icon + ' ' + tr(mission.text) + count + prize;
}

/** For the guide: missions done and the car collection (🔒 = still locked). */
function progressSummary() {
  const cars = CAR_TYPES.map((t, i) => isCarUnlocked(i) ? t.icon : '🔒').join(' ');
  return tr('🎯 Missions: {done} / {all}', { done: Math.min(progress.mission, MISSIONS.length), all: MISSIONS.length }) +
    ' &nbsp;·&nbsp; ' + tr('🚗 Cars: {cars}', { cars });
}

function initMissions() {
  loadProgress();
  const names = new Set(MISSIONS.filter(m => m.event).map(m => m.event));
  for (const name of names) events.on(name, data => onMissionEvent(name, data));
  events.on('update', checkMission);
}
