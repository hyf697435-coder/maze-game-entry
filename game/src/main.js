/*
 * main.js — Lantern Deep bootstrap: seed, game loop, action dispatch.
 *
 * The seed comes from ?seed=<n> when present (shareable mazes, deterministic
 * screenshots), otherwise from the clock. ?shot=cover|title|tool|result asks
 * screenshot-scenes.js to drive the real engine to a preset moment and then
 * hold it still for capture.
 */
(function () {
  'use strict';
  var LD = (window.LD = window.LD || {});
  var W = LD.world;

  var params = new URLSearchParams(window.location.search);
  var seedParam = params.get('seed');
  var seed = seedParam !== null && seedParam !== ''
    ? (parseInt(seedParam, 10) >>> 0)
    : (Date.now() % 1000000000) >>> 0;
  var shot = params.get('shot');

  var canvas = document.getElementById('board');
  var ctx = canvas.getContext('2d');
  var state = W.createGame(seed);
  var shotMode = shot ? LD.shots.applyShot(state, shot) : false;

  function newRun(newSeed) {
    state.seed = newSeed >>> 0;
    state.score = 0;
    state.totalSteps = 0;
    state.totalTime = 0;
    state.gemsFound = 0;
    W.startLevel(state, 0);
    state.screen = 'playing';
  }

  function handleAction(action) {
    LD.sound.unlock();
    switch (action) {
      case 'start':
        if (state.screen === 'title') { state.screen = 'playing'; LD.sound.play('click'); }
        break;
      case 'confirm':
        if (state.screen === 'title') handleAction('start');
        else if (state.screen === 'levelComplete') handleAction('next');
        else if (state.screen === 'victory') handleAction('again');
        else if (state.screen === 'gameOver') handleAction('retry');
        else if (state.screen === 'paused') handleAction('resume');
        break;
      case 'pause':
        if (state.screen === 'playing') { state.screen = 'paused'; LD.sound.play('click'); }
        else if (state.screen === 'paused') handleAction('resume');
        break;
      case 'resume':
        if (state.screen === 'paused') { state.screen = 'playing'; LD.sound.play('click'); }
        break;
      case 'restart':
        if (state.screen === 'playing' || state.screen === 'paused') {
          var keepScore = state.score;
          W.startLevel(state, state.levelIndex);
          state.score = keepScore;
          state.screen = 'playing';
          LD.sound.play('click');
        }
        break;
      case 'retry':
        if (state.screen === 'gameOver') {
          W.startLevel(state, state.levelIndex);
          state.screen = 'playing';
          LD.sound.play('click');
        }
        break;
      case 'next':
        if (state.screen === 'levelComplete') {
          W.startLevel(state, state.levelIndex + 1);
          state.screen = 'playing';
          LD.sound.play('click');
        }
        break;
      case 'again':
        if (state.screen === 'victory') {
          newRun((Date.now() % 1000000000) >>> 0);
          LD.sound.play('click');
        }
        break;
      case 'pulse': W.usePulse(state); break;
      case 'hammer': W.useHammer(state); break;
      case 'flare': W.useFlare(state); break;
      case 'mute': {
        var muted = LD.sound.setMuted(!LD.sound.isMuted());
        W.banner(state, muted ? 'SOUND OFF' : 'SOUND ON', '', 1.0);
        if (!muted) LD.sound.play('click');
        break;
      }
    }
  }

  var input = LD.input.attach(canvas, {
    onGesture: function () { LD.sound.unlock(); },
    onBoardClick: function (pt) {
      if (state.screen !== 'playing') return;
      var lay = LD.render.layout(state);
      var cell = LD.input.cellAtPoint(lay.board, pt) || LD.input.cellAtPoint(lay.minimap, pt);
      if (cell) W.walkTo(state, cell);
    },
  });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden && state.screen === 'playing' && !shotMode) state.screen = 'paused';
  });

  var last = performance.now();
  function frame(now) {
    var dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!shotMode) {
      input.drainActions().forEach(handleAction);
      W.update(state, dt, input.heldDir());
      state.events.forEach(function (name) { LD.sound.play(name); });
      state.events = [];
    }
    LD.render.render(ctx, state);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  /* Exposed for debugging and automated self-tests. */
  window.LanternDeep = { state: state, world: W, seed: seed, shotMode: shotMode };
})();
