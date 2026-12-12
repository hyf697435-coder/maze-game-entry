/*
 * game-world.js — Lantern Deep rules and state. No drawing, no DOM.
 *
 * You carry a lantern into five seeded mazes. Each level: find the brass key,
 * open the magenta gate that blocks the only easy route, and reach the golden
 * exit before your oxygen runs out. Oxygen is spent per step and per second,
 * so wrong turns literally cost air. Tools change routes: a compass pulse
 * paints the way to the exit, a hammer breaks one wall, a flare widens the
 * lantern light. Sentinels patrol the dark; being caught costs air and hurls
 * you back along your own trail. Dead ends breathe a cold draft you can see.
 */
(function () {
  'use strict';
  var LD = (window.LD = window.LD || {});
  var M = LD.maze;

  var LEVELS = [
    { name: 'The Shallows', cols: 15, rows: 11, braid: 0.10, gems: 3, traps: 2, flasks: 2, sentinels: 0, vision: 5.0 },
    { name: 'Cold Drafts', cols: 19, rows: 13, braid: 0.08, gems: 4, traps: 4, flasks: 2, sentinels: 1, vision: 4.6 },
    { name: 'The Gatehouse', cols: 23, rows: 15, braid: 0.07, gems: 5, traps: 6, flasks: 3, sentinels: 2, vision: 4.2 },
    { name: 'Sentinel Rows', cols: 27, rows: 17, braid: 0.06, gems: 6, traps: 8, flasks: 3, sentinels: 3, vision: 3.9 },
    { name: 'The Lantern Deep', cols: 31, rows: 19, braid: 0.05, gems: 8, traps: 10, flasks: 4, sentinels: 4, vision: 3.6 },
  ];

  var PLAYER_SPEED = 6.2;      /* cells per second */
  var OXYGEN_PER_STEP = 1;
  var OXYGEN_PER_SECOND = 0.32;
  var TRAP_COST = 12;
  var SENTINEL_COST = 18;
  var HAMMER_COST = 4;
  var FLASK_GAIN = 26;

  function emit(state, name) { state.events.push(name); }

  function banner(state, text, sub, seconds) {
    state.banner = { text: text, sub: sub || '', timer: seconds || 2.2 };
  }

  function spawnParticles(state, x, y, count, color, speed) {
    for (var i = 0; i < count; i++) {
      var angle = Math.random() * Math.PI * 2;
      var v = (0.4 + Math.random() * 0.9) * (speed || 1.6);
      state.particles.push({
        x: x, y: y,
        vx: Math.cos(angle) * v, vy: Math.sin(angle) * v - 0.6,
        life: 0.5 + Math.random() * 0.7, maxLife: 1.2,
        color: color, size: 0.05 + Math.random() * 0.09,
      });
    }
  }

  function createGame(seed) {
    var state = {
      screen: 'title',           /* title | playing | paused | levelComplete | victory | gameOver */
      seed: seed >>> 0,
      levelIndex: 0,
      score: 0,
      totalSteps: 0,
      totalTime: 0,
      gemsFound: 0,
      events: [],
      particles: [],
      banner: { text: '', sub: '', timer: 0 },
      animTime: 0,
      shake: 0,
      level: null,
      lastLevelStats: null,
    };
    startLevel(state, 0);
    state.screen = 'title';
    return state;
  }

  function startLevel(state, index) {
    var spec = LEVELS[index];
    var levelSeed = (state.seed ^ Math.imul(index + 1, 2654435761)) >>> 0;
    var level = M.buildLevel(spec, levelSeed);
    state.levelIndex = index;
    state.level = level;
    state.spec = spec;
    state.rng = M.makeRng(levelSeed ^ 0x9e3779b9);

    var solutionLen = level.solution.length;
    /* Generous enough to explore and survive one sentinel catch, tight
       enough that wandering every dead end still suffocates. */
    state.oxygenMax = Math.round(solutionLen * 3.1 + 72 - index * 2);
    state.oxygen = state.oxygenMax;
    state.parTime = Math.round(solutionLen * 1.15 + 20);
    state.steps = 0;
    state.time = 0;
    state.gateOpen = false;
    state.keyTaken = false;
    state.tools = { pulse: 3, hammer: 2, flare: 2 };
    state.pulseTimer = 0;
    state.pulsePath = [];
    state.flareTimer = 0;
    state.warnedLowOxygen = false;
    state.pathQueue = [];
    state.trail = [{ x: level.start.x, y: level.start.y }];
    state.explored = new Set();
    state.visible = new Set();
    state.shake = 0;
    state.particles = [];

    state.player = {
      gx: level.start.x, gy: level.start.y,
      px: level.start.x, py: level.start.y,
      tx: level.start.x, ty: level.start.y,
      moving: false, face: 'E', hasKey: false, invuln: 0, stepPhase: 0,
    };
    state.sentinels = level.sentinelSpawns.map(function (s, i) {
      return {
        gx: s.x, gy: s.y, px: s.x, py: s.y, tx: s.x, ty: s.y,
        moving: false, face: 'W', wait: 0.4 + i * 0.35, lastDir: null,
      };
    });
    revealAroundPlayer(state);
    banner(state, 'LEVEL ' + (index + 1) + ' — ' + spec.name.toUpperCase(),
      'Find the brass key, open the gate, reach the golden exit.', 2.6);
  }

  function visionRadius(state) {
    return state.spec.vision + (state.flareTimer > 0 ? 2.3 : 0);
  }

  /* Fog of war: explored grows by lantern light flooding through passages. */
  function revealAroundPlayer(state) {
    var level = state.level, p = state.player;
    var radius = visionRadius(state);
    var reach = Math.ceil(radius);
    var seen = new Set([M.cellId(p.gx, p.gy)]);
    var queue = [{ x: p.gx, y: p.gy, d: 0 }];
    state.visible = new Set();
    while (queue.length) {
      var cur = queue.shift();
      var dist = Math.hypot(cur.x - p.px, cur.y - p.py);
      if (dist <= radius) {
        state.explored.add(M.cellId(cur.x, cur.y));
        state.visible.add(M.cellId(cur.x, cur.y));
      }
      if (cur.d >= reach) continue;
      var ns = M.openNeighbours(level.maze, cur.x, cur.y);
      for (var i = 0; i < ns.length; i++) {
        var id = M.cellId(ns[i].x, ns[i].y);
        if (!seen.has(id)) { seen.add(id); queue.push({ x: ns[i].x, y: ns[i].y, d: cur.d + 1 }); }
      }
    }
    /* The exit beam and the gate are landmarks: always on the map. */
    state.explored.add(M.cellId(level.exit.x, level.exit.y));
    state.explored.add(M.cellId(level.gate.x, level.gate.y));
  }

  function blockedCells(state) {
    var blocked = new Set();
    if (!state.gateOpen) blocked.add(M.cellId(state.level.gate.x, state.level.gate.y));
    return blocked;
  }
  function routeCost(state) {
    var traps = state.level.traps;
    var sentinelIds = new Set(state.sentinels.map(function (s) { return M.cellId(s.gx, s.gy); }));
    return function (id) {
      var cost = 0;
      if (traps.has(id) && state.explored.has(id)) cost += 9;
      if (sentinelIds.has(id)) cost += 14;
      return cost;
    };
  }
  function routeTo(state, target, from) {
    var p = state.player;
    from = from || { x: p.gx, y: p.gy };
    var blocked = blockedCells(state);
    /* With the key in hand the gate is a door, not a wall. */
    if (p.hasKey) blocked.delete(M.cellId(state.level.gate.x, state.level.gate.y));
    var result = M.findPath(state.level.maze, from, target, blocked, routeCost(state));
    return result ? result.path : null;
  }

  /* Click-to-walk: queue a route; keyboard input cancels it instantly. */
  function walkTo(state, target) {
    if (state.screen !== 'playing') return false;
    var p = state.player;
    /* Route from the cell we are heading into, so clicking mid-stride works. */
    var from = p.moving ? { x: p.tx, y: p.ty } : { x: p.gx, y: p.gy };
    if (target.x === from.x && target.y === from.y) { state.pathQueue = []; return true; }
    var path = routeTo(state, target, from);
    if (!path || !path.length) {
      banner(state, 'NO ROUTE THERE', 'A wall or the locked gate is in the way. Try the hammer (E).', 1.8);
      emit(state, 'locked');
      return false;
    }
    state.pathQueue = path;
    state.walkTarget = target;
    return true;
  }

  function tryStep(state, dir) {
    var p = state.player, level = state.level, d = M.DIRS[dir];
    p.face = dir;
    var nx = p.gx + d.dx, ny = p.gy + d.dy;
    if (!M.inside(level.maze, nx, ny) || M.hasWall(level.maze, p.gx, p.gy, dir)) {
      emit(state, 'bump');
      return false;
    }
    if (nx === level.gate.x && ny === level.gate.y && !state.gateOpen) {
      if (!p.hasKey) {
        banner(state, 'THE GATE IS LOCKED', 'It needs the brass key. Follow the cold drafts — keys hide in dead ends.', 2.0);
        emit(state, 'locked');
        state.pathQueue = [];
        return false;
      }
      openGate(state);
    }
    p.tx = nx; p.ty = ny; p.moving = true;
    return true;
  }

  function openGate(state) {
    state.gateOpen = true;
    state.score += 100;
    banner(state, 'GATE OPENED  +100', 'The way to the exit is clear. Mind the sentinels.', 2.2);
    emit(state, 'door');
    spawnParticles(state, state.level.gate.x, state.level.gate.y, 26, '#ff5fa2', 2.2);
  }

  function onEnterCell(state) {
    var p = state.player, level = state.level;
    var id = M.cellId(p.gx, p.gy);
    state.steps++; state.totalSteps++;
    state.trail.push({ x: p.gx, y: p.gy });
    if (state.trail.length > 80) state.trail.shift();
    state.oxygen -= OXYGEN_PER_STEP;
    p.stepPhase += 1;
    emit(state, 'step');
    revealAroundPlayer(state);

    if (!state.keyTaken && p.gx === level.keyCell.x && p.gy === level.keyCell.y) {
      state.keyTaken = true;
      p.hasKey = true;
      state.score += 100;
      banner(state, 'BRASS KEY FOUND  +100', 'Now open the magenta gate.', 2.2);
      emit(state, 'key');
      spawnParticles(state, p.gx, p.gy, 22, '#ffd34d', 1.8);
    }
    if (level.gems.has(id)) {
      level.gems.delete(id);
      state.gemsFound++;
      state.score += 150;
      banner(state, 'GEM  +150', 'Dead ends pay the brave.', 1.4);
      emit(state, 'gem');
      spawnParticles(state, p.gx, p.gy, 18, '#5fe8ff', 1.7);
    }
    if (level.flasks.has(id)) {
      level.flasks.delete(id);
      state.oxygen = Math.min(state.oxygenMax, state.oxygen + FLASK_GAIN);
      banner(state, 'OXYGEN FLASK  +' + FLASK_GAIN, 'Breathe easy — for now.', 1.4);
      emit(state, 'pickup');
      spawnParticles(state, p.gx, p.gy, 14, '#ffb35c', 1.4);
    }
    if (level.traps.has(id)) {
      level.traps.delete(id);
      state.oxygen -= TRAP_COST;
      state.shake = 0.45;
      banner(state, 'SPIKE TRAP!  −' + TRAP_COST + ' OXYGEN', 'The cold draft warned you.', 1.8);
      emit(state, 'trap');
      spawnParticles(state, p.gx, p.gy, 16, '#ff6b5c', 2.0);
    }
    if (p.gx === level.exit.x && p.gy === level.exit.y) {
      if (state.gateOpen) completeLevel(state);
      else {
        /* A braided loop may reach the exit early; the seal still holds. */
        banner(state, 'THE EXIT IS SEALED', 'Open the magenta gate with the brass key first.', 2.0);
        emit(state, 'locked');
      }
    }
  }

  function completeLevel(state) {
    var timeBonus = Math.max(0, Math.round((state.parTime - state.time) * 2));
    var airBonus = Math.max(0, Math.round(state.oxygen) * 5);
    var bonus = 500 + timeBonus + airBonus;
    state.score += bonus;
    state.lastLevelStats = {
      level: state.levelIndex + 1, name: state.spec.name,
      time: state.time, steps: state.steps,
      oxygenLeft: Math.max(0, Math.round(state.oxygen)),
      bonus: bonus, timeBonus: timeBonus, airBonus: airBonus,
      score: state.score,
    };
    spawnParticles(state, state.level.exit.x, state.level.exit.y, 60, '#ffd34d', 3.0);
    spawnParticles(state, state.level.exit.x, state.level.exit.y, 40, '#5fe8ff', 2.4);
    if (state.levelIndex >= LEVELS.length - 1) {
      state.screen = 'victory';
      emit(state, 'victory');
    } else {
      state.screen = 'levelComplete';
      emit(state, 'levelClear');
    }
    state.pathQueue = [];
  }

  function failRun(state) {
    state.screen = 'gameOver';
    state.pathQueue = [];
    emit(state, 'gameOver');
  }

  /* ---- Tools: each one changes the route you can take. ---- */
  function usePulse(state) {
    if (state.screen !== 'playing') return;
    if (state.tools.pulse <= 0) { banner(state, 'NO PULSES LEFT', '', 1.2); emit(state, 'locked'); return; }
    var target = state.player.hasKey || state.gateOpen ? state.level.exit : state.level.keyCell;
    if (state.keyTaken && !state.gateOpen) target = state.level.gate;
    var path = routeTo(state, target);
    if (!path) { banner(state, 'THE PULSE FADES', 'No route to reveal from here.', 1.4); return; }
    state.tools.pulse--;
    state.pulsePath = path;
    state.pulseTimer = 3.6;
    /* The pulse sketches the route onto your map as it passes. */
    path.forEach(function (c) { state.explored.add(M.cellId(c.x, c.y)); });
    banner(state, 'COMPASS PULSE', state.keyTaken ? 'The golden trail leads onward.' : 'The golden trail leads to the key.', 1.6);
    emit(state, 'pulse');
    spawnParticles(state, state.player.gx, state.player.gy, 20, '#ffd34d', 2.6);
  }

  function useHammer(state) {
    if (state.screen !== 'playing') return;
    if (state.tools.hammer <= 0) { banner(state, 'NO HAMMER CHARGES', '', 1.2); emit(state, 'locked'); return; }
    var p = state.player, d = M.DIRS[p.face];
    var nx = p.gx + d.dx, ny = p.gy + d.dy;
    if (!M.inside(state.level.maze, nx, ny)) { banner(state, 'SOLID ROCK', 'The outer wall cannot be broken.', 1.4); emit(state, 'bump'); return; }
    if (!M.hasWall(state.level.maze, p.gx, p.gy, p.face)) {
      banner(state, 'NO WALL THERE', 'Face a wall, then swing with E.', 1.4);
      emit(state, 'bump');
      return;
    }
    M.knockWall(state.level.maze, p.gx, p.gy, p.face);
    state.tools.hammer--;
    state.oxygen -= HAMMER_COST;
    state.shake = 0.35;
    banner(state, 'WALL BROKEN  −' + HAMMER_COST + ' OXYGEN', 'A new shortcut, bought with air.', 1.8);
    emit(state, 'hammer');
    spawnParticles(state, (p.gx + nx) / 2, (p.gy + ny) / 2, 24, '#c9b18c', 2.4);
    revealAroundPlayer(state);
  }

  function useFlare(state) {
    if (state.screen !== 'playing') return;
    if (state.tools.flare <= 0) { banner(state, 'NO FLARES LEFT', '', 1.2); emit(state, 'locked'); return; }
    state.tools.flare--;
    state.flareTimer = 8;
    banner(state, 'FLARE LIT', 'The lantern light swells for 8 seconds.', 1.6);
    emit(state, 'flare');
    revealAroundPlayer(state);
    spawnParticles(state, state.player.gx, state.player.gy, 18, '#ffb35c', 2.0);
  }

  /* ---- Sentinels: slow patrols that punish careless routes. ---- */
  function updateSentinel(state, s, dt) {
    if (s.moving) {
      var speed = 1.85 + state.levelIndex * 0.18;
      var dx = s.tx - s.px, dy = s.ty - s.py;
      var dist = Math.hypot(dx, dy);
      var step = speed * dt;
      if (step >= dist) { s.px = s.tx; s.py = s.ty; s.gx = s.tx; s.gy = s.ty; s.moving = false; s.wait = 0.12; }
      else { s.px += (dx / dist) * step; s.py += (dy / dist) * step; }
      return;
    }
    s.wait -= dt;
    if (s.wait > 0) return;
    var options = M.openNeighbours(state.level.maze, s.gx, s.gy).filter(function (n) {
      return state.gateOpen || !(n.x === state.level.gate.x && n.y === state.level.gate.y);
    });
    if (!options.length) { s.wait = 0.5; return; }
    /* Prefer not to reverse; drift toward the player when close and visible. */
    var p = state.player;
    var playerDist = Math.hypot(p.gx - s.gx, p.gy - s.gy);
    var chosen;
    if (playerDist <= 3.2 && state.visible.has(M.cellId(s.gx, s.gy)) && state.rng() < 0.45) {
      var hunt = M.findPath(state.level.maze, { x: s.gx, y: s.gy }, { x: p.gx, y: p.gy }, blockedCells(state), null);
      chosen = hunt && hunt.path.length ? hunt.path[0] : null;
      if (chosen) {
        s.face = chosen.x > s.gx ? 'E' : chosen.x < s.gx ? 'W' : chosen.y > s.gy ? 'S' : 'N';
        s.tx = chosen.x; s.ty = chosen.y; s.moving = true; s.lastDir = s.face;
        return;
      }
    }
    var forward = options.filter(function (n) { return n.dir !== (s.lastDir ? M.DIRS[s.lastDir].opposite : null); });
    var pool = forward.length ? forward : options;
    chosen = pool[Math.floor(state.rng() * pool.length)];
    s.face = chosen.dir;
    s.lastDir = chosen.dir;
    s.tx = chosen.x; s.ty = chosen.y; s.moving = true;
  }

  function checkSentinelCatch(state) {
    var p = state.player;
    if (p.invuln > 0 || state.screen !== 'playing') return;
    for (var i = 0; i < state.sentinels.length; i++) {
      var s = state.sentinels[i];
      if (Math.hypot(s.px - p.px, s.py - p.py) < 0.42) {
        state.oxygen -= SENTINEL_COST;
        state.shake = 0.6;
        p.invuln = 2.5;
        /* Knocked back along your own trail: costly, not run-ending. */
        var back = state.trail[Math.max(0, state.trail.length - 15)] || state.level.start;
        p.gx = back.x; p.gy = back.y;
        p.px = p.gx; p.py = p.gy; p.tx = p.gx; p.ty = p.gy; p.moving = false;
        state.pathQueue = [];
        banner(state, 'CAUGHT BY A SENTINEL!  −' + SENTINEL_COST + ' OXYGEN', 'It hurls you back down the corridor you came from.', 2.4);
        emit(state, 'hurt');
        spawnParticles(state, p.gx, p.gy, 20, '#ff6b5c', 2.0);
        revealAroundPlayer(state);
        return;
      }
    }
  }

  function updateParticles(state, dt) {
    for (var i = state.particles.length - 1; i >= 0; i--) {
      var pt = state.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) { state.particles.splice(i, 1); continue; }
      pt.x += pt.vx * dt; pt.y += pt.vy * dt;
      pt.vx *= 0.92; pt.vy = pt.vy * 0.92 - 0.35 * dt;
    }
  }

  /*
   * Advance the world. `heldDir` is the keyboard direction currently held
   * (or null); a held direction always overrides click-to-walk.
   */
  function update(state, dt, heldDir) {
    state.animTime += dt;
    if (state.banner.timer > 0) state.banner.timer -= dt;
    if (state.shake > 0) state.shake = Math.max(0, state.shake - dt);
    updateParticles(state, dt);
    if (state.screen !== 'playing') return;

    state.time += dt;
    state.totalTime += dt;
    state.oxygen -= OXYGEN_PER_SECOND * dt;
    if (state.pulseTimer > 0) state.pulseTimer -= dt;
    if (state.flareTimer > 0) {
      state.flareTimer -= dt;
      if (state.flareTimer <= 0) revealAroundPlayer(state);
    }
    var p = state.player;
    if (p.invuln > 0) p.invuln -= dt;

    if (p.moving) {
      var dx = p.tx - p.px, dy = p.ty - p.py;
      var dist = Math.hypot(dx, dy);
      var step = PLAYER_SPEED * dt;
      if (step >= dist) {
        p.px = p.tx; p.py = p.ty; p.gx = p.tx; p.gy = p.ty; p.moving = false;
        onEnterCell(state);
      } else {
        p.px += (dx / dist) * step;
        p.py += (dy / dist) * step;
      }
    }
    if (!p.moving && state.screen === 'playing') {
      if (heldDir) {
        state.pathQueue = [];
        tryStep(state, heldDir);
      } else if (state.pathQueue.length) {
        var next = state.pathQueue[0];
        var dir = next.x > p.gx ? 'E' : next.x < p.gx ? 'W' : next.y > p.gy ? 'S' : 'N';
        if (Math.abs(next.x - p.gx) + Math.abs(next.y - p.gy) !== 1) {
          state.pathQueue = []; /* route invalidated (caught, hammered…) */
        } else if (tryStep(state, dir)) {
          state.pathQueue.shift();
        } else {
          state.pathQueue = [];
        }
      }
    }

    state.sentinels.forEach(function (s) { updateSentinel(state, s, dt); });
    checkSentinelCatch(state);

    if (!state.warnedLowOxygen && state.oxygen < state.oxygenMax * 0.22 && state.screen === 'playing') {
      state.warnedLowOxygen = true;
      banner(state, 'LOW OXYGEN!', 'Find a flask, or hurry for the exit beam.', 2.2);
      emit(state, 'warning');
    }
    if (state.oxygen <= 0 && state.screen === 'playing') {
      state.oxygen = 0;
      failRun(state);
    }
  }

  function objectiveText(state) {
    if (!state.keyTaken) return 'Find the BRASS KEY';
    if (!state.gateOpen) return 'Open the magenta GATE';
    return 'Reach the golden EXIT';
  }

  LD.world = {
    LEVELS: LEVELS,
    createGame: createGame,
    startLevel: startLevel,
    update: update,
    walkTo: walkTo,
    routeTo: routeTo,
    usePulse: usePulse,
    useHammer: useHammer,
    useFlare: useFlare,
    revealAroundPlayer: revealAroundPlayer,
    visionRadius: visionRadius,
    objectiveText: objectiveText,
    banner: banner,
    spawnParticles: spawnParticles,
  };
})();
