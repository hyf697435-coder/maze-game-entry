/*
 * sound-effects.js — every sound in Lantern Deep is synthesized with WebAudio.
 * No audio files, no network. The context is created lazily on the first user
 * gesture (browser autoplay rules); until then every call is a safe no-op,
 * which also keeps the deterministic screenshot scenes silent.
 */
(function () {
  'use strict';
  var LD = (window.LD = window.LD || {});

  var ctx = null;
  var master = null;
  var muted = false;

  function unlock() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.5;
    master.connect(ctx.destination);
  }

  function setMuted(value) {
    muted = !!value;
    if (master) master.gain.value = muted ? 0 : 0.5;
    return muted;
  }
  function isMuted() { return muted; }

  /* One enveloped oscillator note. type: sine/triangle/square/sawtooth. */
  function tone(freq, dur, opts) {
    if (!ctx || muted) return;
    opts = opts || {};
    var t0 = ctx.currentTime + (opts.delay || 0);
    var osc = ctx.createOscillator();
    var gain = ctx.createGain();
    osc.type = opts.type || 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    if (opts.slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.slideTo), t0 + dur);
    var peak = opts.volume || 0.22;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(peak, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain); gain.connect(master);
    osc.start(t0); osc.stop(t0 + dur + 0.05);
  }

  /* Filtered noise burst, for hammer cracks and trap snaps. */
  function noise(dur, opts) {
    if (!ctx || muted) return;
    opts = opts || {};
    var t0 = ctx.currentTime + (opts.delay || 0);
    var len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    var buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    var data = buffer.getChannelData(0);
    for (var i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    var src = ctx.createBufferSource(); src.buffer = buffer;
    var filter = ctx.createBiquadFilter();
    filter.type = opts.filter || 'lowpass';
    filter.frequency.value = opts.freq || 900;
    var gain = ctx.createGain();
    gain.gain.setValueAtTime(opts.volume || 0.3, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter); filter.connect(gain); gain.connect(master);
    src.start(t0);
  }

  var sounds = {
    step: function () { tone(180 + Math.random() * 40, 0.05, { type: 'triangle', volume: 0.05 }); },
    bump: function () { tone(90, 0.09, { type: 'square', volume: 0.08 }); },
    pickup: function () { tone(880, 0.12, { volume: 0.16 }); tone(1320, 0.16, { delay: 0.07, volume: 0.14 }); },
    gem: function () { tone(1175, 0.14, { volume: 0.16 }); tone(1568, 0.2, { delay: 0.08, volume: 0.15 }); tone(2093, 0.24, { delay: 0.16, volume: 0.1 }); },
    key: function () { tone(659, 0.14, { type: 'triangle', volume: 0.2 }); tone(988, 0.22, { delay: 0.1, type: 'triangle', volume: 0.2 }); },
    door: function () { noise(0.35, { freq: 500, volume: 0.22 }); tone(196, 0.4, { type: 'sawtooth', slideTo: 392, volume: 0.08 }); },
    locked: function () { tone(220, 0.1, { type: 'square', volume: 0.1 }); tone(185, 0.14, { delay: 0.1, type: 'square', volume: 0.1 }); },
    trap: function () { noise(0.16, { freq: 2600, filter: 'highpass', volume: 0.3 }); tone(140, 0.25, { type: 'sawtooth', slideTo: 70, volume: 0.16 }); },
    hurt: function () { tone(330, 0.3, { type: 'sawtooth', slideTo: 110, volume: 0.18 }); noise(0.2, { freq: 700, volume: 0.18 }); },
    pulse: function () { tone(520, 0.5, { slideTo: 1560, volume: 0.12 }); tone(1040, 0.4, { delay: 0.12, slideTo: 2080, volume: 0.07 }); },
    hammer: function () { noise(0.22, { freq: 1600, volume: 0.4 }); tone(75, 0.3, { type: 'sine', slideTo: 45, volume: 0.35 }); },
    flare: function () { noise(0.45, { freq: 3200, filter: 'highpass', volume: 0.12 }); tone(740, 0.4, { slideTo: 1180, volume: 0.08 }); },
    warning: function () { tone(988, 0.16, { type: 'square', volume: 0.1 }); tone(988, 0.16, { delay: 0.2, type: 'square', volume: 0.1 }); },
    click: function () { tone(660, 0.06, { type: 'triangle', volume: 0.12 }); },
    levelClear: function () { [523, 659, 784, 1047].forEach(function (f, i) { tone(f, 0.32, { delay: i * 0.11, type: 'triangle', volume: 0.18 }); }); },
    victory: function () { [523, 659, 784, 1047, 784, 1047, 1319].forEach(function (f, i) { tone(f, 0.4, { delay: i * 0.14, type: 'triangle', volume: 0.18 }); }); },
    gameOver: function () { [392, 330, 262, 196].forEach(function (f, i) { tone(f, 0.45, { delay: i * 0.18, type: 'triangle', volume: 0.16 }); }); },
  };

  function play(name) { if (sounds[name]) sounds[name](); }

  LD.sound = { unlock: unlock, play: play, setMuted: setMuted, isMuted: isMuted };
})();
