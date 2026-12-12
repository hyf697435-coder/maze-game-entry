/*
 * maze-generation.js — seeded maze building for Lantern Deep.
 *
 * A maze is a grid of cells; each cell knows which of its four walls stand.
 * Generation is a recursive backtracker (iterative, so big mazes are safe),
 * then a light "braid" pass knocks out a few extra walls to create loops —
 * route choices matter because oxygen is spent per step.
 * Feature placement (exit, gate, key, gems, traps, flasks) is driven by
 * breadth-first distances from the entrance, so the key is always reachable
 * before the gate and the exit is always the far end of a real solution path.
 */
(function () {
  'use strict';
  var LD = (window.LD = window.LD || {});

  var DIRS = {
    N: { dx: 0, dy: -1, opposite: 'S' },
    E: { dx: 1, dy: 0, opposite: 'W' },
    S: { dx: 0, dy: 1, opposite: 'N' },
    W: { dx: -1, dy: 0, opposite: 'E' },
  };
  var DIR_NAMES = ['N', 'E', 'S', 'W'];

  function cellId(x, y) { return x + ',' + y; }
  function parseId(id) { var p = id.split(','); return { x: +p[0], y: +p[1] }; }

  /* Deterministic RNG (mulberry32): same seed, same maze, every machine. */
  function makeRng(seed) {
    var a = (seed >>> 0) || 1;
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hashSeed(text) {
    var h = 2166136261;
    for (var i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function shuffle(list, rng) {
    for (var i = list.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var t = list[i]; list[i] = list[j]; list[j] = t;
    }
    return list;
  }

  function blankCells(cols, rows) {
    var cells = [];
    for (var y = 0; y < rows; y++) {
      var row = [];
      for (var x = 0; x < cols; x++) {
        row.push({ x: x, y: y, walls: { N: true, E: true, S: true, W: true }, carved: false });
      }
      cells.push(row);
    }
    return cells;
  }
  function inside(maze, x, y) { return x >= 0 && y >= 0 && x < maze.cols && y < maze.rows; }
  function cellAt(maze, x, y) { return inside(maze, x, y) ? maze.cells[y][x] : null; }

  function knockWall(maze, x, y, dir) {
    var d = DIRS[dir];
    var a = cellAt(maze, x, y), b = cellAt(maze, x + d.dx, y + d.dy);
    if (!a || !b) return false;
    a.walls[dir] = false;
    b.walls[d.opposite] = false;
    return true;
  }
  function hasWall(maze, x, y, dir) {
    var c = cellAt(maze, x, y);
    return !c || c.walls[dir];
  }
  /* Open neighbours of a cell: [{x, y, dir}] through standing passages. */
  function openNeighbours(maze, x, y) {
    var out = [];
    for (var i = 0; i < DIR_NAMES.length; i++) {
      var dir = DIR_NAMES[i], d = DIRS[dir];
      if (!hasWall(maze, x, y, dir) && inside(maze, x + d.dx, y + d.dy)) {
        out.push({ x: x + d.dx, y: y + d.dy, dir: dir });
      }
    }
    return out;
  }
  function degree(maze, x, y) { return openNeighbours(maze, x, y).length; }

  /* Recursive backtracker, written iteratively with an explicit stack. */
  function carveMaze(cols, rows, rng) {
    var maze = { cols: cols, rows: rows, cells: blankCells(cols, rows) };
    var stack = [{ x: 0, y: 0 }];
    maze.cells[0][0].carved = true;
    while (stack.length) {
      var cur = stack[stack.length - 1];
      var options = [];
      for (var i = 0; i < DIR_NAMES.length; i++) {
        var dir = DIR_NAMES[i], d = DIRS[dir];
        var nx = cur.x + d.dx, ny = cur.y + d.dy;
        if (inside(maze, nx, ny) && !maze.cells[ny][nx].carved) options.push(dir);
      }
      if (!options.length) { stack.pop(); continue; }
      var chosen = options[Math.floor(rng() * options.length)];
      knockWall(maze, cur.x, cur.y, chosen);
      var next = { x: cur.x + DIRS[chosen].dx, y: cur.y + DIRS[chosen].dy };
      maze.cells[next.y][next.x].carved = true;
      stack.push(next);
    }
    return maze;
  }

  /* Braiding: remove a few interior walls so the maze has loops, not one answer. */
  function braidMaze(maze, rng, chance) {
    for (var y = 0; y < maze.rows; y++) {
      for (var x = 0; x < maze.cols; x++) {
        if (rng() > chance) continue;
        var walled = DIR_NAMES.filter(function (dir) {
          var d = DIRS[dir];
          return hasWall(maze, x, y, dir) && inside(maze, x + d.dx, y + d.dy);
        });
        if (walled.length) knockWall(maze, x, y, walled[Math.floor(rng() * walled.length)]);
      }
    }
  }

  /*
   * Weighted shortest path (Dijkstra over a small grid). `blocked` is a Set of
   * cell ids that may not be entered; `costOf(id)` adds soft penalties, so the
   * click-to-walk router prefers detours around traps and sentinels.
   * Returns { path: [{x,y}...] excluding the start, dist: Map } or null.
   */
  function findPath(maze, from, to, blocked, costOf) {
    var startId = cellId(from.x, from.y), goalId = cellId(to.x, to.y);
    var dist = new Map(), prev = new Map(), done = new Set();
    dist.set(startId, 0);
    var queue = [{ x: from.x, y: from.y, d: 0 }];
    while (queue.length) {
      var bi = 0;
      for (var i = 1; i < queue.length; i++) if (queue[i].d < queue[bi].d) bi = i;
      var cur = queue.splice(bi, 1)[0];
      var curId = cellId(cur.x, cur.y);
      if (done.has(curId)) continue;
      done.add(curId);
      if (curId === goalId) break;
      var ns = openNeighbours(maze, cur.x, cur.y);
      for (var k = 0; k < ns.length; k++) {
        var n = ns[k], nid = cellId(n.x, n.y);
        if (blocked && blocked.has(nid) && nid !== goalId) continue;
        var nd = cur.d + 1 + (costOf ? costOf(nid) : 0);
        if (nd < (dist.has(nid) ? dist.get(nid) : Infinity)) {
          dist.set(nid, nd);
          prev.set(nid, curId);
          queue.push({ x: n.x, y: n.y, d: nd });
        }
      }
    }
    if (!dist.has(goalId)) return null;
    var path = [], at = goalId;
    while (at !== startId) { path.push(parseId(at)); at = prev.get(at); }
    path.reverse();
    return { path: path, dist: dist };
  }

  /* Plain BFS distances from a cell, optionally refusing to enter blocked ids. */
  function distancesFrom(maze, from, blocked) {
    var dist = new Map();
    dist.set(cellId(from.x, from.y), 0);
    var queue = [{ x: from.x, y: from.y }];
    while (queue.length) {
      var cur = queue.shift();
      var cd = dist.get(cellId(cur.x, cur.y));
      var ns = openNeighbours(maze, cur.x, cur.y);
      for (var i = 0; i < ns.length; i++) {
        var nid = cellId(ns[i].x, ns[i].y);
        if (dist.has(nid)) continue;
        if (blocked && blocked.has(nid)) continue;
        dist.set(nid, cd + 1);
        queue.push(ns[i]);
      }
    }
    return dist;
  }

  function pickSpread(candidates, rng, count, minGap) {
    var picked = [];
    var pool = shuffle(candidates.slice(), rng);
    for (var i = 0; i < pool.length && picked.length < count; i++) {
      var c = pool[i], ok = true;
      for (var j = 0; j < picked.length; j++) {
        if (Math.abs(picked[j].x - c.x) + Math.abs(picked[j].y - c.y) < minGap) { ok = false; break; }
      }
      if (ok) picked.push(c);
    }
    return picked;
  }

  /*
   * Build one level: maze + placed features.
   * spec: { cols, rows, braid, gems, traps, flasks, sentinels }
   */
  function buildLevel(spec, seed) {
    var rng = makeRng(seed);
    var maze = carveMaze(spec.cols, spec.rows, rng);
    braidMaze(maze, rng, spec.braid);

    var start = { x: 0, y: 0 };
    var dist = distancesFrom(maze, start, null);

    /* Exit: the farthest cell from the entrance (ties broken by the seed). */
    var exit = start, best = -1;
    dist.forEach(function (d, id) {
      var jitter = rng() * 2;
      if (d + jitter > best) { best = d + jitter; exit = parseId(id); }
    });

    var solution = findPath(maze, start, exit, null, null).path;
    var onSolution = new Set(solution.map(function (c) { return cellId(c.x, c.y); }));
    onSolution.add(cellId(start.x, start.y));

    /* Gate: a locked door cell a little past halfway along the solution. */
    var gateIndex = Math.max(3, Math.min(solution.length - 3, Math.floor(solution.length * 0.58)));
    var gate = solution[gateIndex];
    var gateId = cellId(gate.x, gate.y);

    /* Key: reachable without crossing the gate or stepping on the exit,
       preferably a far dead end. */
    var beforeGate = distancesFrom(maze, start, new Set([gateId, cellId(exit.x, exit.y)]));
    var keyCandidates = [];
    beforeGate.forEach(function (d, id) {
      var c = parseId(id);
      if (d >= 6 && id !== cellId(start.x, start.y)) {
        keyCandidates.push({ x: c.x, y: c.y, d: d, deadEnd: degree(maze, c.x, c.y) === 1, onSol: onSolution.has(id) });
      }
    });
    keyCandidates.sort(function (a, b) {
      var scoreA = (a.deadEnd ? 100 : 0) + (a.onSol ? 0 : 40) + a.d;
      var scoreB = (b.deadEnd ? 100 : 0) + (b.onSol ? 0 : 40) + b.d;
      return scoreB - scoreA;
    });
    var keyPool = keyCandidates.slice(0, Math.max(1, Math.min(4, keyCandidates.length)));
    var keyCell = keyPool[Math.floor(rng() * keyPool.length)] || { x: 1, y: 0 };
    var keyId = cellId(keyCell.x, keyCell.y);

    /* Everything else lives off the solution where possible, so detours pay. */
    var reserved = new Set([cellId(start.x, start.y), cellId(exit.x, exit.y), gateId, keyId]);
    var deadEnds = [], branches = [];
    for (var y = 0; y < maze.rows; y++) {
      for (var x = 0; x < maze.cols; x++) {
        var id = cellId(x, y);
        if (reserved.has(id)) continue;
        var deg = degree(maze, x, y);
        if (deg === 1) deadEnds.push({ x: x, y: y });
        else if (!onSolution.has(id)) branches.push({ x: x, y: y });
      }
    }
    var gems = pickSpread(deadEnds, rng, spec.gems, 4);
    var gemIds = new Set(gems.map(function (c) { return cellId(c.x, c.y); }));
    var trapPool = deadEnds.concat(branches).filter(function (c) { return !gemIds.has(cellId(c.x, c.y)); });
    var traps = pickSpread(trapPool, rng, spec.traps, 5);
    var trapIds = new Set(traps.map(function (c) { return cellId(c.x, c.y); }));
    var flaskPool = branches.concat(deadEnds).filter(function (c) {
      var id = cellId(c.x, c.y);
      return !gemIds.has(id) && !trapIds.has(id);
    });
    var flasks = pickSpread(flaskPool, rng, spec.flasks, 6);

    /* Sentinels start far from the entrance, spread across the maze. */
    var sentinelPool = [];
    dist.forEach(function (d, id) {
      if (d > solution.length * 0.45 && !reserved.has(id)) sentinelPool.push(parseId(id));
    });
    var sentinelSpawns = pickSpread(sentinelPool, rng, spec.sentinels, 7);

    return {
      maze: maze,
      cols: spec.cols, rows: spec.rows,
      start: start, exit: exit, gate: gate, keyCell: { x: keyCell.x, y: keyCell.y },
      solution: solution,
      gems: gemIds, traps: trapIds,
      flasks: new Set(flasks.map(function (c) { return cellId(c.x, c.y); })),
      sentinelSpawns: sentinelSpawns,
      seed: seed,
    };
  }

  LD.maze = {
    DIRS: DIRS, DIR_NAMES: DIR_NAMES,
    cellId: cellId, parseId: parseId,
    makeRng: makeRng, hashSeed: hashSeed, shuffle: shuffle,
    inside: inside, cellAt: cellAt, knockWall: knockWall, hasWall: hasWall,
    openNeighbours: openNeighbours, degree: degree,
    findPath: findPath, distancesFrom: distancesFrom, buildLevel: buildLevel,
  };
})();
