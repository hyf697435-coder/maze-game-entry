/*
 * render-board.js — all Canvas 2D drawing for Lantern Deep.
 *
 * One 1280x720 stage: HUD bar on top, the maze board on the left, and a
 * side panel with objective, minimap, tool buttons and legend on the right.
 * Walls are deep indigo, lit corridors warm sandstone, explored corridors
 * dimmer, unexplored cells near-black — so fog, route and exit read at a
 * glance, even as a thumbnail. Clickable regions are registered each frame
 * in LD.render.buttons for player-input.js to hit-test.
 */
(function () {
  'use strict';
  var LD = (window.LD = window.LD || {});
  var M = LD.maze;

  var W = 1280, H = 720;
  var BOARD = { x: 20, y: 88, w: 840, h: 612 };
  var PANEL = { x: 880, y: 88, w: 380, h: 612 };

  var COL = {
    ink: '#f5e9c9', dim: '#cdbd8f', faint: '#8fa0c4',
    panel: '#121e3d', panelEdge: '#2c4176',
    floorLit: '#f2dcab', floorLitAlt: '#ead09a',
    floorSeen: '#7e7054', floorSeenAlt: '#74664b',
    floorDark: '#0c1530', floorDarkAlt: '#0a1228',
    wall: '#1c2b52', wallHi: '#4663a8', wallGhost: 'rgba(64,92,160,0.30)',
    gold: '#ffd34d', magenta: '#ff5fa2', cyan: '#5fe8ff',
    red: '#ff6b5c', teal: '#19b8a6', orange: '#ffb35c',
  };

  function layout(state) {
    var level = state.level;
    var inner = { x: BOARD.x + 18, y: BOARD.y + 18, w: BOARD.w - 36, h: BOARD.h - 36 };
    var cell = Math.min(inner.w / level.cols, inner.h / level.rows);
    var mw = cell * level.cols, mh = cell * level.rows;
    var board = {
      x: inner.x + (inner.w - mw) / 2, y: inner.y + (inner.h - mh) / 2,
      w: mw, h: mh, cell: cell, cols: level.cols, rows: level.rows,
    };
    var mapW = PANEL.w - 48;
    var mapCell = Math.min(mapW / level.cols, 200 / level.rows);
    var minimap = {
      x: PANEL.x + 24 + (mapW - mapCell * level.cols) / 2, y: 214,
      w: mapCell * level.cols, h: mapCell * level.rows,
      cell: mapCell, cols: level.cols, rows: level.rows,
    };
    return { board: board, minimap: minimap };
  }
  function cellCenter(rect, x, y) {
    return { x: rect.x + (x + 0.5) * rect.cell, y: rect.y + (y + 0.5) * rect.cell };
  }

  function rr(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function panel(ctx, x, y, w, h, fill) {
    rr(ctx, x, y, w, h, 16);
    ctx.fillStyle = fill || COL.panel;
    ctx.fill();
    ctx.strokeStyle = COL.panelEdge;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  function text(ctx, str, x, y, size, color, align, weight) {
    ctx.font = (weight || 700) + ' ' + size + 'px "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = color;
    ctx.textAlign = align || 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(str, x, y);
  }
  function formatTime(seconds) {
    var s = Math.max(0, Math.floor(seconds));
    var m = Math.floor(s / 60);
    return (m < 10 ? '0' : '') + m + ':' + (s % 60 < 10 ? '0' : '') + (s % 60);
  }
  /* Stable per-cell hash for floor speckles (no flicker between frames). */
  function cellHash(x, y) {
    var h = (x * 374761393 + y * 668265263) ^ 0x5bf03635;
    h = Math.imul(h ^ (h >> 13), 1274126177);
    return ((h ^ (h >> 16)) >>> 0) / 4294967296;
  }

  var buttons = [];
  function button(ctx, id, x, y, w, h, label, sub, opts) {
    opts = opts || {};
    buttons.push({ id: id, x: x, y: y, w: w, h: h });
    rr(ctx, x, y, w, h, 12);
    ctx.fillStyle = opts.disabled ? '#1a2440' : (opts.primary ? '#b97e14' : '#1d2c52');
    ctx.fill();
    ctx.strokeStyle = opts.primary ? COL.gold : COL.panelEdge;
    ctx.lineWidth = 2;
    ctx.stroke();
    text(ctx, label, x + w / 2, y + h / 2 - (sub ? 11 : 0), opts.size || 21,
      opts.disabled ? COL.faint : (opts.primary ? '#fff6dd' : COL.ink), 'center', 800);
    if (sub) text(ctx, sub, x + w / 2, y + h / 2 + 15, 14, opts.disabled ? COL.faint : COL.dim, 'center', 600);
  }

  function drawHud(ctx, state) {
    panel(ctx, 20, 14, 1240, 60, '#101b38');
    text(ctx, '🏮 LANTERN DEEP', 42, 45, 25, COL.gold, 'left', 900);
    var stats = [
      ['LEVEL', state.levelIndex + 1 + ' / 5'],
      ['TIME', formatTime(state.time)],
      ['STEPS', String(state.steps)],
      ['SCORE', String(state.score)],
    ];
    var x = 360;
    stats.forEach(function (pair) {
      text(ctx, pair[0], x, 32, 13, COL.faint, 'left', 700);
      text(ctx, pair[1], x, 55, 25, COL.ink, 'left', 900);
      x += pair[0] === 'SCORE' ? 150 : 128;
    });
    /* Oxygen: the run's real clock. */
    var ox = 880, ow = 250;
    var frac = Math.max(0, Math.min(1, state.oxygen / state.oxygenMax));
    text(ctx, 'OXYGEN', ox, 32, 13, COL.faint, 'left', 700);
    text(ctx, String(Math.ceil(Math.max(0, state.oxygen))), ox + ow, 32, 17,
      frac < 0.22 ? COL.red : COL.ink, 'right', 900);
    rr(ctx, ox, 44, ow, 16, 8);
    ctx.fillStyle = '#0a1228'; ctx.fill();
    if (frac > 0) {
      rr(ctx, ox, 44, Math.max(16, ow * frac), 16, 8);
      ctx.fillStyle = frac < 0.22 ? COL.red : frac < 0.45 ? COL.orange : COL.teal;
      ctx.fill();
    }
    button(ctx, 'pause', 1150, 24, 44, 40, '❚❚', null, { size: 16 });
    button(ctx, 'mute', 1202, 24, 44, 40, LD.sound && LD.sound.isMuted() ? '✕' : '♪', null, { size: 18 });
  }

  function drawFloors(ctx, state, rect) {
    var level = state.level, cell = rect.cell;
    for (var y = 0; y < level.rows; y++) {
      for (var x = 0; x < level.cols; x++) {
        var id = M.cellId(x, y);
        var lit = state.visible.has(id), seen = state.explored.has(id);
        var alt = (x + y) % 2 === 0;
        ctx.fillStyle = lit ? (alt ? COL.floorLit : COL.floorLitAlt)
          : seen ? (alt ? COL.floorSeen : COL.floorSeenAlt)
          : (alt ? COL.floorDark : COL.floorDarkAlt);
        ctx.fillRect(rect.x + x * cell, rect.y + y * cell, cell + 0.5, cell + 0.5);
        if (!seen) {
          /* Faint stars in the dark: unexplored, but not a void. */
          if (cellHash(x, y) > 0.72) {
            ctx.fillStyle = 'rgba(143,160,196,0.35)';
            ctx.beginPath();
            ctx.arc(rect.x + (x + 0.25 + cellHash(y, x) * 0.5) * cell,
              rect.y + (y + 0.25 + cellHash(x + 9, y) * 0.5) * cell, Math.max(1, cell * 0.035), 0, 7);
            ctx.fill();
          }
        } else if (M.degree(level.maze, x, y) === 1 &&
            !(x === level.start.x && y === level.start.y) &&
            !(x === level.exit.x && y === level.exit.y)) {
          /* Cold draft: dead ends are tinted icy so you can sense them early. */
          ctx.fillStyle = lit ? 'rgba(120,190,235,0.38)' : 'rgba(120,190,235,0.20)';
          ctx.fillRect(rect.x + x * cell, rect.y + y * cell, cell + 0.5, cell + 0.5);
          if (lit && cell > 22) {
            var c = cellCenter(rect, x, y);
            ctx.strokeStyle = 'rgba(70,130,190,0.75)';
            ctx.lineWidth = Math.max(1.5, cell * 0.05);
            ctx.beginPath();
            ctx.arc(c.x, c.y, cell * 0.2, state.animTime * 2 + x, state.animTime * 2 + x + 4.2);
            ctx.stroke();
          }
        }
      }
    }
  }

  function drawWalls(ctx, state, rect) {
    var level = state.level, cell = rect.cell;
    var thick = Math.max(3.5, cell * 0.24);
    function segment(x1, y1, x2, y2, ghost) {
      ctx.strokeStyle = ghost ? COL.wallGhost : COL.wall;
      ctx.lineWidth = thick;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      if (!ghost) {
        ctx.strokeStyle = COL.wallHi;
        ctx.lineWidth = Math.max(1.2, thick * 0.28);
        ctx.beginPath(); ctx.moveTo(x1, y1 - thick * 0.22); ctx.lineTo(x2, y2 - thick * 0.22); ctx.stroke();
      }
    }
    for (var y = 0; y < level.rows; y++) {
      for (var x = 0; x < level.cols; x++) {
        var id = M.cellId(x, y);
        var known = state.explored.has(id);
        var px = rect.x + x * cell, py = rect.y + y * cell;
        if (M.hasWall(level.maze, x, y, 'N')) {
          var aboveKnown = y > 0 && state.explored.has(M.cellId(x, y - 1));
          segment(px, py, px + cell, py, !(known || aboveKnown));
        }
        if (M.hasWall(level.maze, x, y, 'W')) {
          var leftKnown = x > 0 && state.explored.has(M.cellId(x - 1, y));
          segment(px, py, px, py + cell, !(known || leftKnown));
        }
        if (x === level.cols - 1 && M.hasWall(level.maze, x, y, 'E')) segment(px + cell, py, px + cell, py + cell, !known);
        if (y === level.rows - 1 && M.hasWall(level.maze, x, y, 'S')) segment(px, py + cell, px + cell, py + cell, !known);
      }
    }
  }

  function drawExit(ctx, state, rect) {
    var level = state.level, cell = rect.cell;
    var c = cellCenter(rect, level.exit.x, level.exit.y);
    var pulse = 0.5 + 0.5 * Math.sin(state.animTime * 3.2);
    /* Light beam: the exit is findable from anywhere in the dark. */
    var beam = ctx.createLinearGradient(0, rect.y, 0, c.y);
    beam.addColorStop(0, 'rgba(255,211,77,0)');
    beam.addColorStop(1, 'rgba(255,211,77,' + (0.30 + pulse * 0.14) + ')');
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(c.x - cell * 0.16, c.y);
    ctx.lineTo(c.x - cell * 0.55, rect.y);
    ctx.lineTo(c.x + cell * 0.55, rect.y);
    ctx.lineTo(c.x + cell * 0.16, c.y);
    ctx.closePath(); ctx.fill();
    /* Portal arch. */
    var w = cell * 0.72, h = cell * 0.86;
    var grad = ctx.createLinearGradient(0, c.y - h / 2, 0, c.y + h / 2);
    grad.addColorStop(0, '#fff3c4'); grad.addColorStop(0.55, COL.gold); grad.addColorStop(1, '#e08a12');
    rr(ctx, c.x - w / 2, c.y - h / 2, w, h, w / 2);
    ctx.fillStyle = grad; ctx.fill();
    rr(ctx, c.x - w * 0.3, c.y - h * 0.34, w * 0.6, h * 0.72, w * 0.3);
    ctx.fillStyle = 'rgba(122,72,4,0.85)'; ctx.fill();
    rr(ctx, c.x - w * 0.18, c.y - h * 0.26, w * 0.36, h * 0.6, w * 0.18);
    ctx.fillStyle = '#fff3c4'; ctx.fill();
    ctx.strokeStyle = '#fff6dd'; ctx.lineWidth = Math.max(2, cell * 0.06); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,211,77,' + (0.45 + pulse * 0.4) + ')';
    ctx.lineWidth = Math.max(2, cell * 0.07);
    ctx.beginPath();
    ctx.ellipse(c.x, c.y + h * 0.42, cell * (0.42 + pulse * 0.1), cell * 0.14, 0, 0, 7);
    ctx.stroke();
    /* EXIT label pill. */
    var labelY = Math.max(rect.y + 14, c.y - h / 2 - 16);
    rr(ctx, c.x - 34, labelY - 13, 68, 26, 13);
    ctx.fillStyle = '#8a5a08'; ctx.fill();
    ctx.strokeStyle = COL.gold; ctx.lineWidth = 2; ctx.stroke();
    text(ctx, 'EXIT', c.x, labelY + 1, 17, '#fff6dd', 'center', 900);
  }

  function drawGate(ctx, state, rect) {
    var level = state.level, cell = rect.cell;
    var c = cellCenter(rect, level.gate.x, level.gate.y);
    var w = cell * 0.8, h = cell * 0.8;
    rr(ctx, c.x - w / 2, c.y - h / 2, w, h, 6);
    ctx.fillStyle = state.gateOpen ? 'rgba(255,95,162,0.16)' : 'rgba(120,18,66,0.85)';
    ctx.fill();
    ctx.strokeStyle = COL.magenta;
    ctx.lineWidth = Math.max(2, cell * 0.07);
    ctx.stroke();
    ctx.strokeStyle = state.gateOpen ? 'rgba(255,95,162,0.35)' : '#ffd0e4';
    ctx.lineWidth = Math.max(2, cell * 0.08);
    var lift = state.gateOpen ? h * 0.34 : 0;
    for (var i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.moveTo(c.x + i * w * 0.28, c.y - h / 2 + 3 - lift);
      ctx.lineTo(c.x + i * w * 0.28, c.y + h / 2 - 3 - lift);
      ctx.stroke();
    }
    if (!state.gateOpen) {
      ctx.fillStyle = COL.gold;
      ctx.beginPath(); ctx.arc(c.x, c.y + cell * 0.05, cell * 0.16, 0, 7); ctx.fill();
      ctx.fillStyle = '#5c3d05';
      ctx.beginPath(); ctx.arc(c.x, c.y, cell * 0.06, 0, 7); ctx.fill();
      ctx.fillRect(c.x - cell * 0.035, c.y, cell * 0.07, cell * 0.14);
    }
  }

  function drawItems(ctx, state, rect) {
    var level = state.level, cell = rect.cell;
    function known(id) { return state.explored.has(id); }
    level.gems.forEach(function (id) {
      if (!known(id)) return;
      var p = M.parseId(id), c = cellCenter(rect, p.x, p.y);
      var bob = Math.sin(state.animTime * 3 + p.x) * cell * 0.05;
      var r = cell * 0.26;
      ctx.fillStyle = COL.cyan;
      ctx.strokeStyle = '#e6fbff'; ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(c.x, c.y - r + bob); ctx.lineTo(c.x + r * 0.75, c.y + bob);
      ctx.lineTo(c.x, c.y + r + bob); ctx.lineTo(c.x - r * 0.75, c.y + bob);
      ctx.closePath(); ctx.fill(); ctx.stroke();
    });
    level.flasks.forEach(function (id) {
      if (!known(id)) return;
      var p = M.parseId(id), c = cellCenter(rect, p.x, p.y);
      ctx.fillStyle = COL.orange;
      rr(ctx, c.x - cell * 0.16, c.y - cell * 0.1, cell * 0.32, cell * 0.42, cell * 0.1); ctx.fill();
      ctx.fillStyle = '#8a5a08';
      ctx.fillRect(c.x - cell * 0.08, c.y - cell * 0.26, cell * 0.16, cell * 0.18);
      text(ctx, '+', c.x, c.y + cell * 0.12, Math.max(12, cell * 0.34), '#fff6dd', 'center', 900);
    });
    level.traps.forEach(function (id) {
      /* Traps only show inside lantern light — explored memory keeps a hint. */
      var lit = state.visible.has(id);
      if (!lit && !known(id)) return;
      var p = M.parseId(id), c = cellCenter(rect, p.x, p.y);
      ctx.fillStyle = lit ? '#5c1a12' : 'rgba(92,26,18,0.55)';
      ctx.beginPath();
      ctx.ellipse(c.x, c.y + cell * 0.18, cell * 0.34, cell * 0.13, 0, 0, 7);
      ctx.fill();
      ctx.fillStyle = lit ? '#d8dee9' : 'rgba(216,222,233,0.55)';
      for (var i = -1; i <= 1; i++) {
        ctx.beginPath();
        ctx.moveTo(c.x + i * cell * 0.2 - cell * 0.08, c.y + cell * 0.2);
        ctx.lineTo(c.x + i * cell * 0.2, c.y - cell * 0.22);
        ctx.lineTo(c.x + i * cell * 0.2 + cell * 0.08, c.y + cell * 0.2);
        ctx.closePath(); ctx.fill();
      }
    });
    if (!state.keyTaken && known(M.cellId(level.keyCell.x, level.keyCell.y))) {
      var kc = cellCenter(rect, level.keyCell.x, level.keyCell.y);
      var bobY = Math.sin(state.animTime * 2.6) * cell * 0.06;
      var glow = ctx.createRadialGradient(kc.x, kc.y + bobY, 2, kc.x, kc.y + bobY, cell * 0.75);
      glow.addColorStop(0, 'rgba(255,211,77,0.55)');
      glow.addColorStop(1, 'rgba(255,211,77,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(kc.x - cell, kc.y - cell, cell * 2, cell * 2);
      ctx.strokeStyle = COL.gold;
      ctx.lineWidth = Math.max(3, cell * 0.11);
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(kc.x - cell * 0.14, kc.y + bobY, cell * 0.17, 0, 7); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(kc.x, kc.y + bobY);
      ctx.lineTo(kc.x + cell * 0.34, kc.y + bobY);
      ctx.moveTo(kc.x + cell * 0.24, kc.y + bobY);
      ctx.lineTo(kc.x + cell * 0.24, kc.y + bobY + cell * 0.16);
      ctx.moveTo(kc.x + cell * 0.36, kc.y + bobY);
      ctx.lineTo(kc.x + cell * 0.36, kc.y + bobY + cell * 0.2);
      ctx.stroke();
    }
    /* Entrance marker. */
    var sc = cellCenter(rect, level.start.x, level.start.y);
    text(ctx, 'IN', sc.x, sc.y, Math.max(11, cell * 0.3), 'rgba(70,50,20,0.75)', 'center', 900);
  }

  function drawPulseTrail(ctx, state, rect) {
    if (state.pulseTimer <= 0 || !state.pulsePath.length) return;
    var alpha = Math.min(1, state.pulseTimer / 0.8);
    ctx.strokeStyle = 'rgba(255,211,77,' + (0.9 * alpha) + ')';
    ctx.lineWidth = Math.max(3, rect.cell * 0.13);
    ctx.lineCap = 'round';
    ctx.setLineDash([1, rect.cell * 0.42]);
    ctx.lineDashOffset = -state.animTime * rect.cell * 1.6;
    ctx.beginPath();
    var p = state.player;
    var start = cellCenter(rect, p.px, p.py);
    ctx.moveTo(start.x, start.y);
    state.pulsePath.forEach(function (c) {
      var cc = cellCenter(rect, c.x, c.y);
      ctx.lineTo(cc.x, cc.y);
    });
    ctx.stroke();
    ctx.setLineDash([]);
  }

  function drawSentinel(ctx, state, rect, s) {
    if (!state.visible.has(M.cellId(Math.round(s.px), Math.round(s.py)))) return;
    var cell = rect.cell;
    var c = cellCenter(rect, s.px, s.py);
    var hover = Math.sin(state.animTime * 4 + s.gx) * cell * 0.04;
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath(); ctx.ellipse(c.x, c.y + cell * 0.32, cell * 0.3, cell * 0.1, 0, 0, 7); ctx.fill();
    /* Spiked dark orb. */
    ctx.fillStyle = '#2a0f1e';
    ctx.strokeStyle = COL.red;
    ctx.lineWidth = Math.max(1.6, cell * 0.05);
    ctx.beginPath();
    for (var i = 0; i < 10; i++) {
      var a = (i / 10) * Math.PI * 2 + state.animTime * 0.8;
      var r = cell * (i % 2 ? 0.3 : 0.42);
      var px = c.x + Math.cos(a) * r, py = c.y + hover + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath(); ctx.fill(); ctx.stroke();
    /* Eyes track the facing direction. */
    var d = M.DIRS[s.face];
    [-1, 1].forEach(function (side) {
      var ex = c.x + d.dx * cell * 0.1 + (d.dy !== 0 ? side * cell * 0.13 : side * cell * 0.12);
      var ey = c.y + hover + d.dy * cell * 0.1 + (d.dx !== 0 ? side * cell * 0.1 : 0);
      ctx.fillStyle = '#ffdf6b';
      ctx.beginPath(); ctx.arc(ex, ey, Math.max(2, cell * 0.07), 0, 7); ctx.fill();
      ctx.fillStyle = '#7a0d0d';
      ctx.beginPath(); ctx.arc(ex + d.dx * 2, ey + d.dy * 2, Math.max(1.2, cell * 0.035), 0, 7); ctx.fill();
    });
  }

  function drawPlayer(ctx, state, rect) {
    var p = state.player, cell = rect.cell;
    var c = cellCenter(rect, p.px, p.py);
    var bob = p.moving ? Math.abs(Math.sin(p.stepPhase * Math.PI + state.animTime * 10)) * cell * 0.05 : 0;
    ctx.save();
    if (p.invuln > 0 && Math.floor(state.animTime * 10) % 2 === 0) ctx.globalAlpha = 0.45;
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath(); ctx.ellipse(c.x, c.y + cell * 0.38, cell * 0.34, cell * 0.11, 0, 0, 7); ctx.fill();
    /* Golden ring at the feet: the hero reads at thumbnail size. */
    ctx.strokeStyle = 'rgba(255,211,77,0.95)';
    ctx.lineWidth = Math.max(2, cell * 0.07);
    ctx.beginPath(); ctx.ellipse(c.x, c.y + cell * 0.38, cell * 0.4, cell * 0.15, 0, 0, 7); ctx.stroke();
    /* Cloak. */
    var cloak = ctx.createLinearGradient(0, c.y - cell * 0.4, 0, c.y + cell * 0.38);
    cloak.addColorStop(0, '#12b39b'); cloak.addColorStop(1, '#06594d');
    ctx.fillStyle = cloak;
    ctx.beginPath();
    ctx.moveTo(c.x, c.y - cell * 0.52 - bob);
    ctx.quadraticCurveTo(c.x + cell * 0.44, c.y - cell * 0.12 - bob, c.x + cell * 0.37, c.y + cell * 0.4);
    ctx.quadraticCurveTo(c.x, c.y + cell * 0.52, c.x - cell * 0.37, c.y + cell * 0.4);
    ctx.quadraticCurveTo(c.x - cell * 0.44, c.y - cell * 0.12 - bob, c.x, c.y - cell * 0.52 - bob);
    ctx.fill();
    ctx.strokeStyle = '#e6fff9'; ctx.lineWidth = Math.max(2, cell * 0.06); ctx.stroke();
    /* Face. */
    var d = M.DIRS[p.face];
    ctx.fillStyle = '#ffd9b0';
    ctx.beginPath();
    ctx.arc(c.x + d.dx * cell * 0.06, c.y - cell * 0.18 - bob + d.dy * cell * 0.04, cell * 0.21, 0, 7);
    ctx.fill();
    ctx.fillStyle = '#26304a';
    [-1, 1].forEach(function (side) {
      ctx.beginPath();
      ctx.arc(c.x + d.dx * cell * 0.1 + side * cell * 0.07,
        c.y - cell * 0.15 - bob + d.dy * cell * 0.05, Math.max(1.4, cell * 0.032), 0, 7);
      ctx.fill();
    });
    /* Lantern, held toward the facing side. */
    var lx = c.x + (d.dx !== 0 ? d.dx * cell * 0.42 : cell * 0.4);
    var ly = c.y + cell * 0.08 - bob + (d.dy !== 0 ? d.dy * cell * 0.2 : 0);
    var glow = ctx.createRadialGradient(lx, ly, 2, lx, ly, cell * 1.15);
    glow.addColorStop(0, 'rgba(255,211,77,0.65)');
    glow.addColorStop(1, 'rgba(255,211,77,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(lx - cell * 1.2, ly - cell * 1.2, cell * 2.4, cell * 2.4);
    ctx.fillStyle = '#8a5a08';
    rr(ctx, lx - cell * 0.11, ly - cell * 0.16, cell * 0.22, cell * 0.32, 3); ctx.fill();
    ctx.fillStyle = '#ffe89a';
    rr(ctx, lx - cell * 0.07, ly - cell * 0.1, cell * 0.14, cell * 0.2, 2); ctx.fill();
    ctx.restore();
  }

  function drawParticles(ctx, state, rect) {
    state.particles.forEach(function (pt) {
      var c = cellCenter(rect, pt.x, pt.y);
      ctx.globalAlpha = Math.max(0, Math.min(1, pt.life / pt.maxLife));
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(c.x, c.y, Math.max(1.5, pt.size * rect.cell), 0, 7);
      ctx.fill();
    });
    ctx.globalAlpha = 1;
  }

  function drawBoard(ctx, state, rect) {
    panel(ctx, BOARD.x, BOARD.y, BOARD.w, BOARD.h, '#0d1730');
    ctx.save();
    rr(ctx, BOARD.x + 4, BOARD.y + 4, BOARD.w - 8, BOARD.h - 8, 14);
    ctx.clip();
    if (state.shake > 0) {
      ctx.translate(Math.sin(state.animTime * 75) * state.shake * 9,
        Math.cos(state.animTime * 63) * state.shake * 7);
    }
    drawFloors(ctx, state, rect);
    drawExit(ctx, state, rect);
    drawGate(ctx, state, rect);
    drawItems(ctx, state, rect);
    drawWalls(ctx, state, rect);
    drawPulseTrail(ctx, state, rect);
    if (state.pathQueue.length && state.walkTarget) {
      var t = cellCenter(rect, state.walkTarget.x, state.walkTarget.y);
      ctx.strokeStyle = 'rgba(255,246,221,0.9)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(t.x, t.y, rect.cell * (0.3 + 0.06 * Math.sin(state.animTime * 6)), 0, 7);
      ctx.stroke();
    }
    state.sentinels.forEach(function (s) { drawSentinel(ctx, state, rect, s); });
    drawPlayer(ctx, state, rect);
    drawParticles(ctx, state, rect);
    /* Lantern falloff: darkness closes in beyond the light radius. */
    var p = state.player;
    var pc = cellCenter(rect, p.px, p.py);
    var radius = LD.world.visionRadius(state) * rect.cell;
    var dark = ctx.createRadialGradient(pc.x, pc.y, radius * 0.45, pc.x, pc.y, radius * 1.25);
    dark.addColorStop(0, 'rgba(255,190,80,0.10)');
    dark.addColorStop(0.55, 'rgba(5,8,20,0)');
    dark.addColorStop(1, 'rgba(5,8,20,0.52)');
    ctx.fillStyle = dark;
    ctx.fillRect(BOARD.x, BOARD.y, BOARD.w, BOARD.h);
    ctx.restore();

    /* Banner: pickups, warnings, level intros. */
    if (state.banner.timer > 0 && state.banner.text) {
      var bw = 620, bx = BOARD.x + (BOARD.w - bw) / 2, by = BOARD.y + 16;
      ctx.globalAlpha = Math.min(1, state.banner.timer / 0.4);
      rr(ctx, bx, by, bw, state.banner.sub ? 66 : 48, 14);
      ctx.fillStyle = 'rgba(10,17,40,0.92)'; ctx.fill();
      ctx.strokeStyle = COL.gold; ctx.lineWidth = 2; ctx.stroke();
      text(ctx, state.banner.text, bx + bw / 2, by + (state.banner.sub ? 22 : 25), 24, COL.gold, 'center', 900);
      if (state.banner.sub) text(ctx, state.banner.sub, bx + bw / 2, by + 48, 15, COL.ink, 'center', 600);
      ctx.globalAlpha = 1;
    }
  }

  function drawMinimap(ctx, state, map) {
    var level = state.level;
    rr(ctx, map.x - 6, map.y - 6, map.w + 12, map.h + 12, 10);
    ctx.fillStyle = '#0a1228'; ctx.fill();
    ctx.strokeStyle = COL.panelEdge; ctx.lineWidth = 2; ctx.stroke();
    for (var y = 0; y < level.rows; y++) {
      for (var x = 0; x < level.cols; x++) {
        var id = M.cellId(x, y);
        if (!state.explored.has(id)) continue;
        ctx.fillStyle = state.visible.has(id) ? '#e8d29a' : '#6d5f45';
        ctx.fillRect(map.x + x * map.cell, map.y + y * map.cell, map.cell + 0.4, map.cell + 0.4);
      }
    }
    /* Explored walls, thin. */
    ctx.strokeStyle = 'rgba(28,43,82,0.9)';
    ctx.lineWidth = Math.max(1, map.cell * 0.16);
    ctx.beginPath();
    for (var wy = 0; wy < level.rows; wy++) {
      for (var wx = 0; wx < level.cols; wx++) {
        if (!state.explored.has(M.cellId(wx, wy))) continue;
        var px = map.x + wx * map.cell, py = map.y + wy * map.cell;
        if (M.hasWall(level.maze, wx, wy, 'N')) { ctx.moveTo(px, py); ctx.lineTo(px + map.cell, py); }
        if (M.hasWall(level.maze, wx, wy, 'W')) { ctx.moveTo(px, py); ctx.lineTo(px, py + map.cell); }
      }
    }
    ctx.stroke();
    function dot(cx, cy, r, color) {
      var c = cellCenter(map, cx, cy);
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.arc(c.x, c.y, r, 0, 7); ctx.fill();
      ctx.strokeStyle = '#0a1128'; ctx.lineWidth = 1.6; ctx.stroke();
    }
    dot(level.exit.x, level.exit.y, Math.max(4, map.cell * 0.42), COL.gold);
    if (!state.gateOpen) dot(level.gate.x, level.gate.y, Math.max(3.5, map.cell * 0.36), COL.magenta);
    if (!state.keyTaken && state.explored.has(M.cellId(level.keyCell.x, level.keyCell.y))) {
      dot(level.keyCell.x, level.keyCell.y, Math.max(3.5, map.cell * 0.36), '#ffe89a');
    }
    state.sentinels.forEach(function (s) {
      if (state.visible.has(M.cellId(Math.round(s.px), Math.round(s.py)))) {
        dot(s.px, s.py, Math.max(3, map.cell * 0.3), COL.red);
      }
    });
    dot(state.player.px, state.player.py, Math.max(4.5, map.cell * 0.46), '#ffffff');
    var exploredPct = Math.round(100 * state.explored.size / (level.cols * level.rows));
    text(ctx, 'MAP ' + exploredPct + '% EXPLORED', PANEL.x + 24, map.y - 24, 15, COL.faint, 'left', 800);
  }

  function drawSidePanel(ctx, state, map) {
    panel(ctx, PANEL.x, PANEL.y, PANEL.w, PANEL.h);
    text(ctx, 'OBJECTIVE', PANEL.x + 24, PANEL.y + 30, 15, COL.faint, 'left', 800);
    text(ctx, LD.world.objectiveText(state), PANEL.x + 24, PANEL.y + 62, 27, COL.gold, 'left', 900);
    text(ctx, state.player.hasKey ? '🔑 key in hand' : state.keyTaken ? 'gate unlocked' : 'key not found yet',
      PANEL.x + PANEL.w - 24, PANEL.y + 30, 15, COL.dim, 'right', 700);
    drawMinimap(ctx, state, map);

    var ty = map.y + map.h + 34;
    text(ctx, 'TOOLS — click or press the key', PANEL.x + 24, ty, 15, COL.faint, 'left', 800);
    ty += 16;
    var tools = [
      ['pulse', 'Q · COMPASS PULSE ×' + state.tools.pulse, 'paint the route to the key / exit', state.tools.pulse <= 0],
      ['hammer', 'E · WALL HAMMER ×' + state.tools.hammer, 'break the wall you face (−4 oxygen)', state.tools.hammer <= 0],
      ['flare', 'F · FLARE ×' + state.tools.flare, 'widen the lantern light for 8s', state.tools.flare <= 0],
    ];
    tools.forEach(function (tool) {
      button(ctx, tool[0], PANEL.x + 24, ty, PANEL.w - 48, 52, tool[1], tool[2], { disabled: tool[3], size: 20 });
      ty += 60;
    });

    var ly = PANEL.y + PANEL.h - 54;
    var legend = [
      [COL.gold, 'exit'], [COL.magenta, 'gate'], ['#ffe89a', 'key'],
      [COL.cyan, 'gem +150'], [COL.orange, 'oxygen'], [COL.red, 'sentinel'],
    ];
    legend.forEach(function (item, i) {
      var lx = PANEL.x + 24 + (i % 3) * 118;
      var lyy = ly + Math.floor(i / 3) * 26;
      ctx.fillStyle = item[0];
      ctx.beginPath(); ctx.arc(lx + 7, lyy, 7, 0, 7); ctx.fill();
      text(ctx, item[1], lx + 20, lyy + 1, 15, COL.dim, 'left', 600);
    });
  }

  function overlayPanel(ctx, w, h) {
    ctx.fillStyle = 'rgba(5,8,20,0.62)';
    ctx.fillRect(0, 0, W, H);
    var x = (W - w) / 2, y = (H - h) / 2;
    panel(ctx, x, y, w, h, 'rgba(16,27,56,0.97)');
    return { x: x, y: y, w: w, h: h };
  }
  function statRows(ctx, rows, cx, y, gap) {
    rows.forEach(function (row, i) {
      text(ctx, row[0], cx - 190, y + i * gap, 20, COL.dim, 'left', 600);
      text(ctx, row[1], cx + 190, y + i * gap, 22, COL.ink, 'right', 900);
    });
  }

  function drawTitle(ctx, state) {
    var box = overlayPanel(ctx, 780, 560);
    var cx = W / 2;
    text(ctx, '🏮', cx, box.y + 74, 54, COL.gold, 'center');
    text(ctx, 'LANTERN DEEP', cx, box.y + 140, 76, COL.gold, 'center', 900);
    text(ctx, 'Five seeded mazes. One lantern. Not quite enough air.', cx, box.y + 188, 21, COL.ink, 'center', 600);
    var lines = [
      '🔑  Find the brass key — it hides in a dead end. Cold drafts mark them.',
      '🚪  Open the magenta gate, then reach the golden EXIT beam.',
      '🫧  Every step and second spends oxygen. Wrong turns cost air.',
      '🧭  Q pulse paints the route · E hammer breaks a wall · F flare widens light.',
      '👁  Sentinels patrol the dark. Caught = −18 oxygen, hurled back along your trail.',
      '⌨  WASD / arrows move · click a corridor to walk there · P pause · R restart.',
    ];
    lines.forEach(function (line, i) {
      text(ctx, line, cx, box.y + 238 + i * 34, 19, COL.dim, 'center', 600);
    });
    button(ctx, 'start', cx - 170, box.y + 452, 340, 64, '▶  ENTER THE DEEP', null, { primary: true, size: 26 });
    text(ctx, 'Level 1: ' + LD.world.LEVELS[0].name + '  ·  seed ' + state.seed, cx, box.y + 538, 14, COL.faint, 'center', 600);
  }

  function drawPaused(ctx) {
    var box = overlayPanel(ctx, 520, 360);
    var cx = W / 2;
    text(ctx, 'PAUSED', cx, box.y + 72, 52, COL.gold, 'center', 900);
    text(ctx, 'The lantern waits. Oxygen holds its breath too.', cx, box.y + 118, 18, COL.dim, 'center', 600);
    button(ctx, 'resume', cx - 150, box.y + 152, 300, 56, '▶  RESUME', null, { primary: true, size: 23 });
    button(ctx, 'restart', cx - 150, box.y + 222, 300, 52, '↺  RESTART LEVEL', null, { size: 20 });
  }

  function drawLevelComplete(ctx, state) {
    var s = state.lastLevelStats;
    var box = overlayPanel(ctx, 640, 520);
    var cx = W / 2;
    text(ctx, '✦ LEVEL ' + s.level + ' CLEAR ✦', cx, box.y + 66, 46, COL.gold, 'center', 900);
    text(ctx, s.name + ' — the exit light fades behind you.', cx, box.y + 108, 19, COL.dim, 'center', 600);
    statRows(ctx, [
      ['Time', formatTime(s.time) + '  (par ' + formatTime(state.parTime) + ')'],
      ['Steps', String(s.steps)],
      ['Oxygen left', s.oxygenLeft + '  →  +' + s.airBonus],
      ['Time bonus', '+' + s.timeBonus],
      ['Level bonus', '+' + s.bonus],
      ['TOTAL SCORE', String(s.score)],
    ], cx, box.y + 158, 40);
    button(ctx, 'next', cx - 180, box.y + 414, 360, 62, '▶  DESCEND TO LEVEL ' + (s.level + 1), null, { primary: true, size: 23 });
  }

  function drawVictory(ctx, state) {
    var s = state.lastLevelStats;
    var box = overlayPanel(ctx, 680, 560);
    var cx = W / 2;
    text(ctx, '🏆', cx, box.y + 64, 52, COL.gold, 'center');
    text(ctx, 'YOU ESCAPED THE DEEP', cx, box.y + 128, 48, COL.gold, 'center', 900);
    text(ctx, 'All five mazes, one lantern, air to spare.', cx, box.y + 170, 20, COL.dim, 'center', 600);
    statRows(ctx, [
      ['Total time', formatTime(state.totalTime)],
      ['Total steps', String(state.totalSteps)],
      ['Gems found', String(state.gemsFound)],
      ['Final level bonus', '+' + s.bonus],
      ['FINAL SCORE', String(state.score)],
    ], cx, box.y + 222, 42);
    button(ctx, 'again', cx - 180, box.y + 452, 360, 62, '↺  PLAY AGAIN (NEW SEED)', null, { primary: true, size: 22 });
  }

  function drawGameOver(ctx, state) {
    var box = overlayPanel(ctx, 640, 500);
    var cx = W / 2;
    text(ctx, '🫧', cx, box.y + 66, 50, COL.cyan, 'center');
    text(ctx, 'OUT OF OXYGEN', cx, box.y + 130, 52, COL.red, 'center', 900);
    text(ctx, 'The lantern gutters on level ' + (state.levelIndex + 1) + ' — ' + state.spec.name + '.', cx, box.y + 172, 20, COL.dim, 'center', 600);
    statRows(ctx, [
      ['Time survived', formatTime(state.time)],
      ['Steps taken', String(state.steps)],
      ['Map explored', Math.round(100 * state.explored.size / (state.level.cols * state.level.rows)) + '%'],
      ['Score', String(state.score)],
    ], cx, box.y + 224, 42);
    button(ctx, 'retry', cx - 170, box.y + 404, 340, 60, '↺  TRY THIS LEVEL AGAIN', null, { primary: true, size: 22 });
  }

  function render(ctx, state) {
    buttons = [];
    var bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#14224a');
    bg.addColorStop(0.55, '#0a1128');
    bg.addColorStop(1, '#05081a');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    var lay = layout(state);
    drawBoard(ctx, state, lay.board);
    drawSidePanel(ctx, state, lay.minimap);
    drawHud(ctx, state);

    if (state.screen === 'title') drawTitle(ctx, state);
    else if (state.screen === 'paused') drawPaused(ctx);
    else if (state.screen === 'levelComplete') drawLevelComplete(ctx, state);
    else if (state.screen === 'victory') drawVictory(ctx, state);
    else if (state.screen === 'gameOver') drawGameOver(ctx, state);
  }

  LD.render = {
    W: W, H: H, BOARD: BOARD, PANEL: PANEL,
    layout: layout, render: render, formatTime: formatTime,
    get buttons() { return buttons; },
  };
})();
