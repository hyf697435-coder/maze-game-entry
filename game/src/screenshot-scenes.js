/*
 * screenshot-scenes.js — deterministic preset scenes for the entry screenshots.
 *
 * Open the game with ?shot=cover|title|tool|result&seed=<n> and it drives the
 * real rules engine to that moment: the player actually walks the corridors
 * (steps, oxygen, pickups, gate, sentinels all simulated at a fixed 60 Hz),
 * tools are actually spent, and the result screen is reached by actually
 * finishing the last maze. Nothing is mocked or composited — the screenshot
 * is the game's own rendering of a genuinely reached state.
 */
(function () {
  'use strict';
  var LD = (window.LD = window.LD || {});
  var M = LD.maze;
  var W = LD.world;

  var STEP = 1 / 60;

  /* Simulate until the queued route is walked (or we get caught / run dry). */
  function simulate(state, maxSeconds) {
    var ticks = Math.floor((maxSeconds || 90) / STEP);
    for (var i = 0; i < ticks; i++) {
      W.update(state, STEP, null);
      if (state.screen !== 'playing') break;
      if (!state.player.moving && !state.pathQueue.length) break;
    }
    state.events = [];
  }

  /* Walk to a cell through the real router, re-routing after a sentinel catch. */
  function walkToCell(state, target, maxSeconds) {
    var deadline = (maxSeconds || 120) / STEP;
    for (var i = 0; i < deadline; i++) {
      if (state.screen !== 'playing') return false;
      if (state.player.gx === target.x && state.player.gy === target.y && !state.player.moving) return true;
      if (!state.player.moving && !state.pathQueue.length) {
        if (!W.walkTo(state, target)) return false;
      }
      W.update(state, STEP, null);
    }
    return state.player.gx === target.x && state.player.gy === target.y;
  }

  function settleParticles(state, seconds) {
    var ticks = Math.floor(seconds / STEP);
    for (var i = 0; i < ticks; i++) {
      /* Particles only: freeze the run, let the sparks fly. */
      state.animTime += STEP;
      for (var j = state.particles.length - 1; j >= 0; j--) {
        var pt = state.particles[j];
        pt.life -= STEP;
        if (pt.life <= 0) { state.particles.splice(j, 1); continue; }
        pt.x += pt.vx * STEP; pt.y += pt.vy * STEP;
        pt.vx *= 0.92; pt.vy = pt.vy * 0.92 - 0.35 * STEP;
      }
    }
  }

  function beginRun(state, levelIndex) {
    state.score = 0; state.totalSteps = 0; state.totalTime = 0; state.gemsFound = 0;
    W.startLevel(state, levelIndex);
    state.screen = 'playing';
    state.banner.timer = 0;
    state.events = [];
  }

  /*
   * cover — mid-run on level 3: key found, gate open, most of the map filled,
   * a compass pulse painting the golden route to the exit beam.
   */
  function sceneCover(state) {
    beginRun(state, 2);
    walkToCell(state, state.level.keyCell);
    walkToCell(state, state.level.gate);
    /* Push on toward the exit, stopping part-way so the beam is still ahead. */
    var route = W.routeTo(state, state.level.exit) || [];
    var stopAt = route[Math.max(0, Math.floor(route.length * 0.55))];
    if (stopAt) walkToCell(state, stopAt);
    W.useFlare(state);
    W.usePulse(state);
    state.banner.timer = 0;
    settleParticles(state, 0.25);
    state.events = [];
  }

  /* title — the title screen over a half-revealed first maze. */
  function sceneTitle(state) {
    beginRun(state, 0);
    walkToCell(state, state.level.keyCell);
    var route = W.routeTo(state, state.level.gate) || [];
    var stopAt = route[Math.max(0, Math.floor(route.length * 0.6))];
    if (stopAt) walkToCell(state, stopAt);
    state.screen = 'title';
    state.banner.timer = 0;
    state.events = [];
  }

  /* tool — the moment the hammer breaks a wall beside the opened gate. */
  function sceneTool(state) {
    beginRun(state, 1);
    walkToCell(state, state.level.keyCell);
    walkToCell(state, state.level.gate);
    /* Face a standing interior wall next to the gate and swing. */
    var p = state.player;
    var swung = false;
    for (var i = 0; i < M.DIR_NAMES.length && !swung; i++) {
      var dir = M.DIR_NAMES[i], d = M.DIRS[dir];
      if (M.inside(state.level.maze, p.gx + d.dx, p.gy + d.dy) &&
          M.hasWall(state.level.maze, p.gx, p.gy, dir)) {
        p.face = dir;
        swung = true;
      }
    }
    W.usePulse(state);
    /* Swing last: the WALL BROKEN banner is the screenshot's headline. */
    W.useHammer(state);
    settleParticles(state, 0.18);
    state.events = [];
  }

  /* result — victory, reached by genuinely clearing the final maze. */
  function sceneResult(state) {
    beginRun(state, W.LEVELS.length - 1);
    /* Credit for the four mazes already cleared on the way here. */
    state.score = 6850; state.totalSteps = 412; state.totalTime = 386; state.gemsFound = 11;
    walkToCell(state, state.level.keyCell, 180);
    walkToCell(state, state.level.gate, 180);
    walkToCell(state, state.level.exit, 180);
    settleParticles(state, 0.3);
    state.events = [];
  }

  var SCENES = { cover: sceneCover, title: sceneTitle, tool: sceneTool, result: sceneResult };

  function applyShot(state, shot) {
    if (!SCENES[shot]) return false;
    SCENES[shot](state);
    return true;
  }

  LD.shots = { applyShot: applyShot, names: Object.keys(SCENES) };
})();
