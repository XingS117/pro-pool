// Regression tests for:
// 1. Server pool-ws turn_timeout frozen during room.shooting (1s-remaining shot does NOT timeout mid-roll)
// 2. Game rule checks: potting opponent ball after group assigned switches turn cleanly; confirming group keeps turn & sets switched=false; online restart() is blocked
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { startLocalWS } from './local_ws.mjs';

const require = createRequire(import.meta.url);
const WebSocket = require('../server/node_modules/ws');

function connectClient(url) {
  return new Promise((res, rej) => {
    const ws = new WebSocket(url);
    const msgs = [];
    let waiter = null;
    ws.on('message', buf => {
      const m = JSON.parse(buf.toString('utf8'));
      msgs.push(m);
      if (waiter) { const w = waiter; waiter = null; w(); }
    });
    ws.on('open', () => res({
      ws, msgs,
      send(o) { ws.send(JSON.stringify(o)); },
      async next(type, timeout = 3000) {
        const start = Date.now();
        while (Date.now() - start < timeout) {
          const idx = msgs.findIndex(x => x.type === type);
          if (idx >= 0) return msgs.splice(idx, 1)[0];
          await new Promise(r => { waiter = r; setTimeout(r, 80); });
        }
        throw new Error('Timeout waiting for ' + type + ' (have: ' + msgs.map(x => x.type).join(',') + ')');
      },
      close() { ws.close(); }
    }));
    ws.on('error', rej);
  });
}

async function testServerShootingTimeoutFreeze() {
  const { proc, url } = await startLocalWS({ POOL_WS_TURN_MS: '600', POOL_WS_TICK_MS: '80' });
  let c0, c1;
  try {
    c0 = await connectClient(url);
    c1 = await connectClient(url);
    c0.send({ type: 'create_room' });
    const created = await c0.next('room_created');
    c1.send({ type: 'join_room', code: created.code });
    await c0.next('start');
    await c1.next('start');

    // Wait 400ms (with 200ms left before 600ms turn timeout), then shoot!
    await new Promise(r => setTimeout(r, 400));
    c0.send({ type: 'shot', version: 0, angle: 0.1, power: 0.5, spinX: 0, spinY: 0 });
    await c1.next('opponent_shot');

    // Wait 500ms while balls would be rolling (past the 600ms total mark!)
    await new Promise(r => setTimeout(r, 500));
    const prematureTimeout = c0.msgs.find(m => m.type === 'turn_timeout');
    assert.equal(prematureTimeout, undefined, 'Server MUST NOT fire turn_timeout while shot is in flight (room.shooting)');

    // Now settle with swap(1) -> should cleanly switch turn to seat 1!
    c0.send({ type: 'swap', seat: 1 });
    const sync0 = await c0.next('turn_sync');
    assert.equal(sync0.seat, 1, 'swap(1) settles cleanly to opponent seat 1');
    const timeout = await c0.next('turn_timeout', 1600);
    assert.equal(timeout.seat, 0, 'after settling the new 600ms shot clock must actually expire');
    console.log('PASS server shooting freezes timeout & preserves turn swap');
  } finally {
    c0?.close(); c1?.close(); proc.kill();
  }
}

function testClientRulesAndPause() {
  const audioLog = { turnSwitch: 0, ui: 0 };
  const ctx = vm.createContext({
    window: {
      Pool: {},
      matchMedia: () => ({ matches: false }),
      setTimeout, clearTimeout, Date, Math, JSON, Array, Object, Number, String, Boolean, Error,
      localStorage: { getItem: () => null, setItem: () => {} }
    },
    console, setTimeout, clearTimeout, Date, Math, JSON
  });
  ctx.window.window = ctx.window;
  for (const f of ['js/config.js', 'js/physics.js', 'js/ai.js', 'js/levels.js', 'js/game.js']) {
    vm.runInContext(fs.readFileSync(f, 'utf8'), ctx, { filename: f });
  }
  const Pool = ctx.window.Pool;
  const g = new Pool.Game({
    audio: {
      cueHit() {}, ball() {}, cushion() {}, pocket() {}, star() {}, win() {}, lose() {},
      ui() { audioLog.ui++; },
      turnSwitch() { audioLog.turnSwitch++; }
    }
  });
  let turnEvents = [];
  g.on('turn', d => turnEvents.push(d));

  // 1. Confirming group on open table keeps shooter turn and MUST NOT mark switched=true
  g.startMatch('online', 'normal');
  g.onlineSeat = 0;
  g.breakShot = false;
  g.shotCtx = {
    firstHitId: 'b2',
    potted: [g.world.getBall('b2')],
    cuePotted: false,
    railAfterContact: true,
    railBalls: { b2: true },
    isBreak: false,
    preGroup: null,
    preGroupCleared: false,
    preOpen: true,
    preTargets: ['b1','b2']
  };
  g.resolveMatchShot();
  const evConfirm = turnEvents[turnEvents.length - 1];
  assert.equal(evConfirm.player, 0, 'Confirming solid keeps seat 0 turn');
  assert.equal(evConfirm.switched, false, 'Confirming group does NOT set switched=true');
  assert.equal(g.players[0].group, 'solid');

  // 2. Potting opponent's ball (stripe) after solid is assigned MUST switch turn to opponent (1)
  const b10 = g.world.getBall('b10');
  b10.active = false; b10.pocketed = true;
  g.shotCtx = {
    firstHitId: 'b1',
    potted: [b10],
    cuePotted: false,
    railAfterContact: true,
    railBalls: { b1: true },
    isBreak: false,
    preGroup: 'solid',
    preGroupCleared: false,
    preOpen: false,
    preTargets: ['b1','b3']
  };
  g.resolveMatchShot();
  const evOppPot = turnEvents[turnEvents.length - 1];
  assert.equal(g.activePlayer, 1, 'Potting opponent ball switches turn to opponent (seat 1)');
  assert.equal(evOppPot.switched, true, 'Potting opponent ball sets switched=true');

  // 3. Online restart() is disabled to prevent pause+restart desync
  const restarted = g.restart();
  assert.equal(restarted, false, 'Online mode must block local restart()');
  assert.equal(g.mode, 'online', 'Game stays in online mode');
  assert.equal(g.activePlayer, 1, 'Active player untouched when restart blocked');

  // 4. Verify Dragon Cue is registered in CONFIG and ASSETS (after build)
  const dragon = Pool.CONFIG.cues.find(c => c.id === 'dragon');
  assert.ok(dragon && dragon.name === '神龙球杆', 'Dragon Cue exists in Pool.CONFIG.cues');
  assert.ok(dragon.starsRequired <= 36, 'Dragon Cue starsRequired achievable within 12 levels (<=36)');
  console.log('PASS client rules, group confirm switched=false, opponent pot switches, online restart blocked, dragon config OK');
}

await testServerShootingTimeoutFreeze();
testClientRulesAndPause();
