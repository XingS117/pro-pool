/* Lead: 开球规则 / 开放球台测试 */
global.window = global;
require('../js/config.js');
require('../js/physics.js');
require('../js/levels.js');
require('../js/ai.js');
require('../js/game.js');
const Pool=global.Pool;
let fails=[];
const ok=(c,m)=>{ if(!c) fails.push(m); else console.log('OK',m); };
function save(){return {version:1,coins:0,stars:{},cleared:{},ownedCues:['oak'],equipped:'oak',settings:{guide:true,sound:false},record:{wins:0,losses:0,matches:0}};}
function game(){const g=new Pool.Game({save:save(),persist(){},renderer:null,audio:null}); g.startMatch('pvp','normal'); return g;}
function deactivate(g,ids){for(const b of g.world.balls){if(b.id==='cue')continue; b.active=!ids.includes(b.id); b.pocketed=ids.includes(b.id);}}
function ctx(g, first, pottedIds, extra){
  const potted=[]; for(const id of pottedIds){const b=g.world.getBall(id); b.active=false;b.pocketed=true;potted.push(b);}
  return Object.assign({firstHitId:first,potted, cuePotted:false,railAfterContact:false,railBalls:{},isBreak:true,
    preGroup:null,preGroupCleared:false,preOpen:true,preTargets:[],power:.8,angle:0,spinX:0,spinY:0},extra||{});
}
function resolve(g,c){g.shotCtx=c; g.phase='shooting'; g.resolveMatchShot();}

// 1 开球进球：继续出杆、球台仍开放
(function(){
  const g=game(); deactivate(g,['b1','b2','b3']);
  const c=ctx(g,'b1',['b1'],{railBalls:{b2:true,b3:true}});
  resolve(g,c);
  ok(g.players.every(p=>p.group===null),'break pot leaves table open');
  ok(g.activePlayer===0,'break pot keeps turn');
  ok(g.breakShot===false,'break flag cleared');
  ok(g.phase==='aim','phase aim after break pot');
  console.log('break pot toast last:', g.getState().coins);
})();

// 2 合法开球无进球（4 颗不同目标球吃库）：正常换人，不算犯规
(function(){
  const g=game(); deactivate(g,['b1','b2']);
  const c=ctx(g,'b1',[],{railBalls:{b2:true,b3:true,b4:true,b5:true}});
  resolve(g,c);
  ok(g.activePlayer===1,'legal break switches');
  ok(g.ballInHand===false,'legal break no ball in hand');
  ok(g.players.every(p=>p.group===null),'table still open after legal break');
})();

// 3 无效开球（只有 1 球吃库）：犯规 + 自由球
(function(){
  const g=game(); deactivate(g,['b1','b2']);
  const c=ctx(g,'b1',[],{railBalls:{b2:true}});
  resolve(g,c);
  ok(g.activePlayer===1,'illegal break switches');
  ok(g.ballInHand===true,'illegal break gives ball in hand');
})();

// 4 开球后第一次合法进球：定组
(function(){
  const g=game(); deactivate(g,['b1','b2','b3']);
  resolve(g, ctx(g,'b1',[],{railBalls:{b2:true,b3:true,b4:true,b5:true}}));
  // now player 1, table open; make player 0? Just force active 0 for test
  g.activePlayer=0; g.ballInHand=false;
  const c=Object.assign(ctx(g,'b1',['b1'],{railBalls:{b3:true}}),{isBreak:false});
  resolve(g,c);
  ok(g.players[0].group==='solid','first post-break pot assigns solid');
  ok(g.players[1].group==='stripe','opponent gets stripe');
  ok(g.activePlayer===0,'post-break pot keeps turn');
})();

// 开球进八复位；首碰黑八犯规则交由对手选择，不能又复位又判负。
for (const first of ['b1','b8']) {
  const g=game(); resolve(g,ctx(g, first, ['b8']));
  ok(g.world.getBall('b8').active && !g.breakShot,'8 on break respots');
  ok(g.phase==='aim' && !g.matchResult,'8 on break never ends match');
  if (first==='b1') ok(g.activePlayer===0 && g.breakEightChoice,'legal break gives breaker choice');
  else ok(g.activePlayer===1 && g.breakFoulChoice && g.ballInHand && g.kitchenOnly,'illegal first hit gives opponent choice');
  ok(g.rebreakFromFoul() && g.breakShot && !g.ballInHand && !g.breakEightChoice && !g.breakFoulChoice,'rebreak restarts and clears choice');
}

if(fails.length){console.error('FAILURES',fails);process.exit(1);} console.log('BREAK RULE TESTS PASSED');
