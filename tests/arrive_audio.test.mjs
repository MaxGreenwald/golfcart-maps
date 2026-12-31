// Arrival legend speech + goofy jingle (public/navfx.js, Max t887u).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const spoken = [];
const oscillators = [];

class FakeGain {
  constructor() {
    this.gain = {
      value: 0.2,
      cancelScheduledValues() {},
      setTargetAtTime(v) { this.value = v; },
      setValueAtTime(v) { this.value = v; },
      exponentialRampToValueAtTime(v) { this.value = v; },
    };
  }
  connect() {}
  disconnect() {}
}
class FakeOsc {
  constructor() {
    this.type = 'sine';
    this.frequency = { setValueAtTime() {}, exponentialRampToValueAtTime() {} };
    oscillators.push(this);
  }
  connect() {}
  start() { this.started = true; }
  stop() { this.stopped = true; }
  disconnect() {}
}
class FakeAC {
  constructor() { this.state = 'running'; this.currentTime = 0; this.destination = {}; FakeAC.made = (FakeAC.made || 0) + 1; }
  resume() { this.state = 'running'; return Promise.resolve(); }
  createBuffer() { return {}; }
  createBufferSource() { return { buffer: null, connect() {}, start() {}, stop() {}, disconnect() {} }; }
  createOscillator() { return new FakeOsc(); }
  createGain() { return new FakeGain(); }
}

globalThis.AudioContext = FakeAC;
globalThis.SpeechSynthesisUtterance = class {
  constructor(text) { this.text = text; this.pitch = 1; this.rate = 1; this.volume = 1; this.lang = ''; this.voice = null; }
};
globalThis.speechSynthesis = {
  spoken,
  getVoices() {
    return [
      { name: 'Samantha', lang: 'en-US', localService: true, default: true },
      { name: 'Google UK English Male', lang: 'en-GB', localService: true },
      { name: 'Anna', lang: 'de-DE', localService: true },
      { name: 'Microsoft David', lang: 'en-US', localService: true },
    ];
  },
  speak(u) {
    spoken.push(u);
    if (u.onstart) u.onstart();
    if (u.onend) setTimeout(() => u.onend(), 0);
  },
  cancel() { spoken.push({ cancel: true }); },
  addEventListener() {},
};

const require = createRequire(import.meta.url);
const X = require('../public/navfx.js');

test('Arnold picker prefers a deep male or German-accented English voice', () => {
  const voices = globalThis.speechSynthesis.getVoices();
  const pick = X.pickArnoldVoice(voices);
  assert.ok(pick);
  assert.notEqual(pick.name, 'Samantha');
  assert.ok(X.voiceScore(pick) > X.voiceScore(voices[0]));
  const accent = X.pickArnoldVoice([
    { name: 'Samantha', lang: 'en-US' },
    { name: 'Hans German English', lang: 'en-US' },
  ]);
  assert.equal(accent.name, 'Hans German English');
});

test('SPEAK matches the banner legend line without the unicorn emoji', () => {
  assert.equal(X.SPEAK, 'You have Arrived! Have a wonderful life you LEGEND');
  assert.ok(X.LINE2.startsWith('Have a wonderful life you LEGEND'));
  assert.ok(!/\u2014/.test(X.SPEAK));
  assert.ok(X.ARNOLD.pitch < 0.6);
  assert.ok(X.ARNOLD.rate < 0.9);
});

test('arrive speaks the legend once with Arnold profile and starts the jingle', async () => {
  spoken.length = 0;
  oscillators.length = 0;
  X.resetTrip();
  const trip = {};
  assert.equal(X.arrive(trip, { place: 'Crystal Pier' }), true);
  await new Promise(r => setTimeout(r, 80));
  const log = globalThis.__gcmArriveAudio;
  assert.equal(log.plays, 1);
  assert.equal(log.text, X.SPEAK);
  assert.equal(log.pitch, X.ARNOLD.pitch);
  assert.equal(log.rate, X.ARNOLD.rate);
  assert.equal(log.jingle, true);
  assert.ok(oscillators.length >= 8, 'jingle scheduled notes');
  const legend = spoken.filter(u => u && u.text === X.SPEAK);
  assert.equal(legend.length, 1);
  assert.equal(legend[0].pitch, X.ARNOLD.pitch);
  assert.equal(legend[0].rate, X.ARNOLD.rate);
  assert.ok(!spoken.some(u => u && /Arrive at/.test(u.text || '')));
  assert.equal(X.arrive(trip, { place: 'Crystal Pier' }), false);
  await new Promise(r => setTimeout(r, 80));
  assert.equal(globalThis.__gcmArriveAudio.plays, 1, 'second fix does not speak again');
  assert.equal(spoken.filter(u => u && u.text === X.SPEAK).length, 1);
  X.stopAudio();
  assert.equal(globalThis.__gcmArriveAudio.live, false);
  assert.ok(oscillators.every(o => o.stopped), 'jingle oscillators stop');
});

test('mute skips arrival speech and jingle', async () => {
  spoken.length = 0;
  oscillators.length = 0;
  X.resetTrip();
  globalThis.localStorage = {
    store: { gcm_voice_muted: '1' },
    getItem(k) { return this.store[k] || null; },
    setItem(k, v) { this.store[k] = String(v); },
  };
  const trip = {};
  assert.equal(X.arrive(trip, { place: 'Home' }), true);
  await new Promise(r => setTimeout(r, 80));
  assert.equal(globalThis.__gcmArriveAudio.mutedSkip, true);
  assert.equal(globalThis.__gcmArriveAudio.plays, 0);
  assert.equal(spoken.filter(u => u && u.text === X.SPEAK).length, 0);
  assert.equal(oscillators.length, 0);
  delete globalThis.localStorage;
  X.stopAudio();
});

test('resetTrip allows a later arrival to play again', async () => {
  spoken.length = 0;
  X.resetTrip();
  const trip = {};
  assert.equal(X.arrive(trip, { place: 'A' }), true);
  await new Promise(r => setTimeout(r, 80));
  X.resetTrip();
  assert.equal(X.arrive(trip, { place: 'A' }), true);
  await new Promise(r => setTimeout(r, 80));
  assert.equal(globalThis.__gcmArriveAudio.plays, 1, 'resetTrip starts a fresh arrival count');
  assert.equal(spoken.filter(u => u && u.text === X.SPEAK).length, 2);
  X.stopAudio();
});
