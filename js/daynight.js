'use strict';
/*
 * Day and night. game.dayTime goes from 0 to 1 once every DAY_LENGTH seconds:
 *
 *   0.00 ─ day ─ 0.50 ─ sunset ─ 0.58 ─ night ─ 0.90 ─ sunrise ─ 1.00 (= 0.00)
 *
 * nightAmount() is 0 by day and 1 at night. The renderer multiplies the world and the solid
 * entities by dayLight() (white by day, dim blue at night, warm at sunset) and uses skyColor()
 * for the sky and fog. Glowing blocks, lights, headlights and hero blasts are not dimmed, so
 * they shine at night. By day both functions return exactly the world's normal values, so the
 * day looks the same as before day and night existed.
 *
 * Worlds with dayNight: false keep their day sky. The player can choose
 * Auto / Always day / Always night in the guide (progress.timeMode). The time of day is saved
 * with each world (save field `t`).
 */

const DAY_LENGTH = 600;                    // seconds for a whole day + night
const DAY_START_TIME = 0.05;               // a new world starts in the morning
const SUNSET = 0.5, NIGHT = 0.58, SUNRISE = 0.9;
const NIGHT_SKY = [0.03, 0.05, 0.13];
const SUNSET_SKY = [0.98, 0.56, 0.36];
const NIGHT_LIGHT = [0.42, 0.47, 0.72];    // the world at night: darker and bluer, but never pitch black
const SUNSET_LIGHT = [1, 0.8, 0.64];
const TIME_MODES = ['auto', 'day', 'night'];
const TIME_MODE_LABELS = { auto: '🌗 Day & night', day: '☀️ Always day', night: '🌙 Always night' };

const WHITE_LIGHT = [1, 1, 1];

/** The time of day that is shown, after the player's Auto / Always day / Always night choice. */
function shownDayTime() {
  if (progress.timeMode === 'day') return 0.25;
  if (progress.timeMode === 'night') return 0.75;
  return game.dayTime;
}

const smooth = t => t * t * (3 - 2 * t);

/** 0 by day, 1 at night, smooth in between. Always 0 in worlds without day and night. */
function nightAmount() {
  if (!worldTheme.dayNight) return 0;
  const t = shownDayTime();
  if (t < SUNSET) return 0;
  if (t < NIGHT) return smooth((t - SUNSET) / (NIGHT - SUNSET));
  if (t < SUNRISE) return 1;
  return 1 - smooth((t - SUNRISE) / (1 - SUNRISE));
}

/** 0…1: how orange the sky is (strongest in the middle of sunset and sunrise). */
function sunsetAmount() {
  if (!worldTheme.dayNight) return 0;
  const t = shownDayTime();
  if (t >= SUNSET && t < NIGHT) return Math.sin(Math.PI * (t - SUNSET) / (NIGHT - SUNSET));
  if (t >= SUNRISE) return Math.sin(Math.PI * (t - SUNRISE) / (1 - SUNRISE));
  return 0;
}

const mix3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

function skyColor() {
  const night = nightAmount(), sunset = sunsetAmount();
  if (!night && !sunset) return worldTheme.sky;
  return mix3(mix3(worldTheme.sky, NIGHT_SKY, night), SUNSET_SKY, sunset * 0.7);
}

function dayLight() {
  const night = nightAmount(), sunset = sunsetAmount();
  if (!night && !sunset) return WHITE_LIGHT;
  return mix3(mix3(WHITE_LIGHT, NIGHT_LIGHT, night), SUNSET_LIGHT, sunset * 0.5);
}

/**
 * Where the sun and the moon are: unit directions, or null when below the horizon.
 * The sun rises at SUNRISE and sets at the end of the sunset; the moon has the other half.
 */
function skyBodies() {
  const t = shownDayTime();
  const dayLength = (1 - SUNRISE) + NIGHT;                   // sunrise → end of sunset
  const sunU = ((t - SUNRISE + 1) % 1) / dayLength;          // 0 at sunrise, 1 at sunset
  const moonU = (t - NIGHT + 1) % 1 / (SUNRISE - NIGHT);     // 0 at nightfall, 1 at sunrise
  const arc = u => (u >= 0 && u <= 1 ? [Math.cos(Math.PI * u) * 0.92, Math.sin(Math.PI * u) * 0.92, -0.38] : null);
  return { sun: arc(sunU), moon: arc(moonU) };
}

/** A short announcement when the sun sets, night falls and morning comes (Auto mode only). */
let lastDayPhase = '';
function dayPhase(t) {
  return t < SUNSET ? 'day' : t < NIGHT ? 'sunset' : t < SUNRISE ? 'night' : 'sunrise';
}

function updateDayNight(dt) {
  game.dayTime = (game.dayTime + dt / DAY_LENGTH) % 1;
  const phase = dayPhase(game.dayTime);
  if (phase !== lastDayPhase && lastDayPhase && progress.timeMode === 'auto' && worldTheme.dayNight) {
    if (phase === 'sunset') showToast('🌇 The sun is setting…', 2500);
    if (phase === 'night') showToast('🌙 Night time! Your car lights are on.', 2500);
    if (phase === 'day') showToast('🌅 Good morning!', 2500);
  }
  lastDayPhase = phase;
}

/** The guide's day/night button: Auto → Always day → Always night → Auto. */
function cycleTimeMode() {
  const i = TIME_MODES.indexOf(progress.timeMode);
  progress.timeMode = TIME_MODES[(i + 1) % TIME_MODES.length];
  saveProgress();
  return TIME_MODE_LABELS[progress.timeMode];
}

function timeModeLabel() {
  return TIME_MODE_LABELS[progress.timeMode] || TIME_MODE_LABELS.auto;
}

function initDayNight() {
  events.on('update', updateDayNight);
  events.on('worldStarted', () => { lastDayPhase = ''; });
}
