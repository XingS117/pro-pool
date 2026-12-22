import assert from 'node:assert/strict';
/* 在线对战双端一致性 e2e：两个网页 Game 实例连同一信令服务器，
   验证 A 的出杆参数经服务器转发给 B 后，两端物理结果逐位一致。 */
import { startLocalWS } from './local_ws.mjs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const WebSocket = require('../server/node_modules/ws');
const { proc, url } = await startLocalWS();
let pass=0,fail=0; const bad=[];
function ok(n,c,d){if(c)pass++;else{fail++;bad.push(n+' :: '+(d||''));}}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function cli(){return new Promise((res,rej)=>{const ws=new WebSocket(url);const q=[];const w=[];
  ws.on('message',raw=>{const m=JSON.parse(raw.toString());const i=w.findIndex(x=>x.p(m));if(i>=0){const it=w.splice(i,1)[0];clearTimeout(it.t);it.r(m);}else q.push(m);});
  ws.on('open',()=>res({ws,s:o=>ws.send(JSON.stringify(o)),
    n:(p,ms=5000)=>new Promise(r=>{const i=q.findIndex(p);if(i>=0)return r(q.splice(i,1)[0]);
      const it={p,r,t:setTimeout(()=>{const k=w.indexOf(it);if(k>=0)w.splice(k,1);r({_timeout:true,type:'__timeout__'})},ms)};w.push(it);})}));
  ws.on('error',rej);});}
global.window = global;   // 网页经典 script
let A,B;
try{
  A=await cli();B=await cli();
  A.s({type:'create_room',protocol:2});const cr=await A.n(m=>m.type==='room_created');
  ok('房间号4位纯数字',/^\d{4}$/.test(cr.code),cr.code);
  B.s({type:'join_room',protocol:2,code:cr.code});const bj=await B.n(m=>m.type==='room_joined');
  const {matchId}=await A.n(m=>m.type==='start');await B.n(m=>m.type==='start');
  ok('双方开局成功',bj.seat===1,String(bj.seat));
  // 由网页 Game 连续推进，同步前先比较全部球位和实际判罚，不使用小游戏 core。
  for (const name of ['config','physics','levels','ai','game']) require('../js/'+name+'.js');
  const games=[0,1].map(seat=>{
    const g=new Pool.Game({});
    g.startMatch('online'); g.onlineSeat=seat;
    if(seat) g.cue=g.findCue('dragon');
    return g;
  });
  const shots=[[-.038,.92/1.26,0,-.35/1.24],[.3,.7,.2,-.2],[-.5,.85,-.3,.4],[.1,.6,0,0],[.25,.9,.5,-.5]];
  for(const [i,[angle,power,sx,sy]] of shots.entries()) {
    const seat=games[0].activePlayer, sender=[A,B][seat], receiver=[B,A][seat];
    const g=games[seat], other=games[1-seat];
    if(g.ballInHand){const spot=g.findSafeSpot(.3,.36);assert.ok(g.placeCueAt(spot.x,spot.y));}
    let packet,settled;
    g.onLocalShot=p=>{packet=p;sender.s({...p,type:'shot',matchId,version:i});};
    g.onStateSettled=s=>{settled=s;};
    g.aimAngle=angle;assert.ok(g.shoot(power,sx,sy));
    const got=await receiver.n(m=>m.type==='opponent_shot');
    assert.equal((await sender.n(m=>m.type==='shot_accepted')).version,i+1);
    assert.ok(other.applyRemoteShot(got));
    for (const key of ['power','angle','spinX','spinY']) assert.equal(packet[key],other.shotCtx[key]);
    ok('第'+(i+1)+'杆参数经服务器转发一致',true);
    for(const game of games){
      for(let k=0;k<1150 && game.phase==='shooting';k++) game.update(1/60);
      assert.equal(game.phase,'aim');
    }
    const board=game=>{const s=game.exportState();delete s.ballInHand;return s;};
    assert.deepEqual(board(g),board(other));
    assert.deepEqual(g.shotCtx.potted.map(b=>b.id),other.shotCtx.potted.map(b=>b.id));
    assert.equal(g.shots,i+1);
    sender.s({type:'settle',matchId,version:i+1,snapshot:settled.snapshot});
    for(const client of [sender,receiver]){
      const sync=await client.n(m=>m.type==='turn_sync');
      assert.equal(sync.seat,g.activePlayer);
      assert.deepEqual(sync.snapshot,JSON.parse(JSON.stringify(settled.snapshot)));
    }
    ok('第'+(i+1)+'杆两端球位逐位一致',true);
    if (i === 0) {
      // 同一结算被重复投递时，服务端只能返回已确认的静止检查点，不能再次换手或走钟。
      sender.s({type:'settle',matchId,version:i+1,snapshot:settled.snapshot});
      const rejected=await sender.n(m=>m.type==='error');
      assert.equal(rejected.recovery.version,i+1);
      assert.equal(rejected.recovery.turn,g.activePlayer);
      assert.equal(rejected.recovery.lastShot,null);
      assert.deepEqual(rejected.recovery.snapshot,JSON.parse(JSON.stringify(settled.snapshot)));
      ok('重复结算返回同一球局',true);
    }
    await sleep(350);
  }
}catch(e){fail++;bad.push('EXCEPTION :: '+String(e&&e.stack||e).slice(0,300));}
try{A&&A.ws.close();}catch(e){}try{B&&B.ws.close();}catch(e){}
proc.kill();await sleep(200);
console.log('=== 在线双端一致性 e2e ===');
console.log('PASS: '+pass+'  FAIL: '+fail);
if(bad.length)console.log(bad.join('\n'));
process.exit(fail?1:0);