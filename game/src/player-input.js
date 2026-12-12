/*
 * player-input.js — keyboard and mouse for Lantern Deep.
 *
 * Held movement keys are polled every frame (so holding a direction glides
 * cell to cell), one-shot keys become queued actions for main.js, and mouse
 * clicks are translated into stage coordinates, then into either a button
 * press (hit-tested against render-board's registry) or a walk-to cell on
 * the board / minimap.
 */
(function () {
  'use strict';
  var LD = (window.LD = window.LD || {});

  var KEY_DIRS = {
    KeyW: 'N', ArrowUp: 'N',
    KeyS: 'S', ArrowDown: 'S',
    KeyA: 'W', ArrowLeft: 'W',
    KeyD: 'E', ArrowRight: 'E',
  };
  var KEY_ACTIONS = {
    KeyQ: 'pulse', Digit1: 'pulse',
    KeyE: 'hammer', Digit2: 'hammer',
    KeyF: 'flare', Digit3: 'flare',
    KeyP: 'pause', Escape: 'pause',
    KeyR: 'restart',
    KeyM: 'mute',
    Enter: 'confirm', Space: 'confirm',
  };

  function attach(canvas, handlers) {
    var held = [];          /* direction codes, most recent last */
    var actions = [];       /* queued one-shot action ids */

    window.addEventListener('keydown', function (ev) {
      if (KEY_DIRS[ev.code] || KEY_ACTIONS[ev.code]) ev.preventDefault();
      if (ev.repeat) return;
      handlers.onGesture();
      var dir = KEY_DIRS[ev.code];
      if (dir) {
        held = held.filter(function (d) { return d !== dir; });
        held.push(dir);
        return;
      }
      var action = KEY_ACTIONS[ev.code];
      if (action) actions.push(action);
    });
    window.addEventListener('keyup', function (ev) {
      var dir = KEY_DIRS[ev.code];
      if (dir) held = held.filter(function (d) { return d !== dir; });
    });
    window.addEventListener('blur', function () { held = []; });

    function stagePoint(ev) {
      var rect = canvas.getBoundingClientRect();
      return {
        x: (ev.clientX - rect.left) * (LD.render.W / rect.width),
        y: (ev.clientY - rect.top) * (LD.render.H / rect.height),
      };
    }
    canvas.addEventListener('contextmenu', function (ev) { ev.preventDefault(); });
    canvas.addEventListener('pointerdown', function (ev) {
      handlers.onGesture();
      var pt = stagePoint(ev);
      var buttons = LD.render.buttons;
      for (var i = buttons.length - 1; i >= 0; i--) {
        var b = buttons[i];
        if (pt.x >= b.x && pt.x <= b.x + b.w && pt.y >= b.y && pt.y <= b.y + b.h) {
          actions.push(b.id);
          return;
        }
      }
      handlers.onBoardClick(pt);
    });

    return {
      heldDir: function () { return held.length ? held[held.length - 1] : null; },
      drainActions: function () {
        var out = actions;
        actions = [];
        return out;
      },
    };
  }

  /* Convert a stage point to a maze cell via a layout rect, or null. */
  function cellAtPoint(rect, pt) {
    var x = Math.floor((pt.x - rect.x) / rect.cell);
    var y = Math.floor((pt.y - rect.y) / rect.cell);
    if (x < 0 || y < 0 || x >= rect.cols || y >= rect.rows) return null;
    return { x: x, y: y };
  }

  LD.input = { attach: attach, cellAtPoint: cellAtPoint };
})();
