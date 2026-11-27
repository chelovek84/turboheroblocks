'use strict';
/*
 * Sound: everything is synthesised with Web Audio, no sound files.
 * The AudioContext can only start after a user gesture, so initAudio() runs on PLAY.
 */

const MASTER_VOLUME = 0.55;

let audioCtx = null;
let masterGain = null;
let noiseBuffer = null;  // 1 s of white noise, reused by every noise sound
let motor = null;        // the always-running electric motor hum
let muted = false;

function initAudio() {
  if (audioCtx) {
    if (audioCtx.state === 'suspended') audioCtx.resume();
    return;
  }
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return;
  try {
    audioCtx = new AudioContextClass();
  } catch (e) {
    audioCtx = null;
    return;
  }

  masterGain = audioCtx.createGain();
  masterGain.gain.value = muted ? 0 : MASTER_VOLUME;
  masterGain.connect(audioCtx.destination);

  noiseBuffer = audioCtx.createBuffer(1, audioCtx.sampleRate, audioCtx.sampleRate);
  const samples = noiseBuffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;

  motor = createMotor();
}

/**
 * Electric motor: a sawtooth, a sine an octave up and a wobbling triangle two octaves up,
 * through a resonant low-pass filter. Silent until updateMotor() turns it up.
 */
function createMotor() {
  const gain = audioCtx.createGain();
  gain.gain.value = 0;
  const filter = audioCtx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 500;
  filter.Q.value = 5;

  const base = audioCtx.createOscillator();
  base.type = 'sawtooth';
  base.frequency.value = 50;
  const octave = audioCtx.createOscillator();
  octave.type = 'sine';
  octave.frequency.value = 100;
  const whine = audioCtx.createOscillator();
  whine.type = 'triangle';
  whine.frequency.value = 200;
  const whineGain = audioCtx.createGain();
  whineGain.gain.value = 0.35;

  // 7 Hz vibrato on the whine.
  const lfo = audioCtx.createOscillator();
  lfo.frequency.value = 7;
  const lfoDepth = audioCtx.createGain();
  lfoDepth.gain.value = 4;
  lfo.connect(lfoDepth);
  lfoDepth.connect(whine.frequency);

  base.connect(filter);
  octave.connect(filter);
  whine.connect(whineGain);
  whineGain.connect(filter);
  filter.connect(gain);
  gain.connect(masterGain);
  base.start();
  octave.start();
  whine.start();
  lfo.start();
  return { gain, filter, base, octave, whine };
}

/** Pitches the motor with the speed of the car being driven (or silences it when walking). */
function updateMotor(car) {
  if (!motor) return;
  const t = audioCtx.currentTime;
  let volume = 0, freq = 45, cutoff = 300;
  if (car && !muted) {
    const speed = Math.abs(car.speed);
    volume = 0.05 + Math.min(1, speed / 25) * 0.11;
    freq = 42 + speed * 9 + (car.turboOn ? 45 : 0);
    cutoff = 300 + speed * 85 + (car.turboOn ? 1600 : 0);
  }
  motor.gain.gain.setTargetAtTime(volume, t, 0.08);
  motor.base.frequency.setTargetAtTime(freq, t, 0.08);
  motor.octave.frequency.setTargetAtTime(freq * 2.01, t, 0.08);
  motor.whine.frequency.setTargetAtTime(freq * 4.03, t, 0.08);
  motor.filter.frequency.setTargetAtTime(cutoff, t, 0.1);
}

function setMuted(on) {
  muted = on;
  if (masterGain) masterGain.gain.setTargetAtTime(muted ? 0 : MASTER_VOLUME, audioCtx.currentTime, 0.02);
}

/** Quick 12 ms attack, then exponential decay to silence over `duration`. */
function applyEnvelope(gainNode, t0, volume, duration) {
  gainNode.gain.setValueAtTime(0.0001, t0);
  gainNode.gain.exponentialRampToValueAtTime(volume, t0 + 0.012);
  gainNode.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
}

/** One oscillator note, sliding from freqStart to freqEnd. */
function playTone(type, freqStart, freqEnd, duration, volume, delay) {
  if (!audioCtx || muted) return;
  const t0 = audioCtx.currentTime + (delay || 0);
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freqStart, t0);
  if (freqEnd !== freqStart) osc.frequency.exponentialRampToValueAtTime(Math.max(1, freqEnd), t0 + duration);
  applyEnvelope(gain, t0, volume, duration);
  osc.connect(gain);
  gain.connect(masterGain);
  osc.start(t0);
  osc.stop(t0 + duration + 0.05);
}

/** A burst of filtered white noise; the filter sweeps from freqStart to freqEnd. */
function playNoise(duration, volume, filterType, freqStart, freqEnd, delay, q) {
  if (!audioCtx || muted) return;
  const t0 = audioCtx.currentTime + (delay || 0);
  const source = audioCtx.createBufferSource();
  source.buffer = noiseBuffer;
  source.loop = true;
  const filter = audioCtx.createBiquadFilter();
  filter.type = filterType;
  filter.Q.value = q || 1;
  filter.frequency.setValueAtTime(freqStart, t0);
  filter.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + duration);
  const gain = audioCtx.createGain();
  applyEnvelope(gain, t0, volume, duration);
  source.connect(filter);
  filter.connect(gain);
  gain.connect(masterGain);
  source.start(t0);
  source.stop(t0 + duration + 0.05);
}

/** Every one-shot sound effect in the game. */
const SFX = {
  horn() {  // two-tone "beep-beep"
    playTone('square', 523, 523, 0.16, 0.09);
    playTone('square', 659, 659, 0.16, 0.07);
    playTone('square', 523, 523, 0.2, 0.09, 0.2);
    playTone('square', 784, 784, 0.2, 0.07, 0.2);
  },
  laser() {
    playTone('sawtooth', 1500, 160, 0.38, 0.16);
    playTone('square', 2400, 300, 0.25, 0.05);
    playNoise(0.25, 0.12, 'highpass', 4000, 900);
  },
  chime() {  // rising arpeggio
    [784, 988, 1175, 1568].forEach((f, i) => {
      playTone('sine', f, f, 0.45, 0.13, i * 0.08);
      playTone('triangle', f * 2, f * 2, 0.3, 0.03, i * 0.08);
    });
  },
  whoosh() {
    playNoise(0.7, 0.35, 'bandpass', 250, 3500, 0, 2);
    playTone('sine', 200, 900, 0.5, 0.08);
  },
  pop() {  // breaking a block
    playTone('sine', 650, 110, 0.12, 0.22);
    playNoise(0.08, 0.14, 'lowpass', 5000, 700);
  },
  place() {
    playTone('triangle', 280, 520, 0.09, 0.2);
  },
  boom(power) {
    playNoise(1.3, 0.6 * power, 'lowpass', 1500, 50);
    playTone('sine', 130, 28, 0.9, 0.5 * power);
  },
  tick() {  // TNT fuse
    playTone('square', 1300, 1300, 0.05, 0.06);
  },
  orb() {
    [660, 880, 1320, 1760, 2200].forEach((f, i) => playTone('sine', f, f * 1.02, 0.25, 0.12, i * 0.05));
  },
  hero() {
    playTone('sawtooth', 180, 1300, 0.45, 0.07);
    [523, 659, 784, 1046].forEach((f, i) => playTone('triangle', f, f, 0.3, 0.12, 0.15 + i * 0.08));
  },
  bonk() {  // "can't do that"
    playTone('sine', 220, 70, 0.2, 0.25);
  },
  thud() {  // superhero landing
    playNoise(0.4, 0.4, 'lowpass', 800, 60);
    playTone('sine', 90, 40, 0.3, 0.3);
  },
  bump() {  // car hits a wall
    playTone('sine', 140, 60, 0.15, 0.2);
    playNoise(0.1, 0.15, 'lowpass', 1500, 200);
  },
  door() {
    playTone('sine', 400, 800, 0.12, 0.15);
    playTone('sine', 800, 1200, 0.1, 0.1, 0.1);
  },
};
