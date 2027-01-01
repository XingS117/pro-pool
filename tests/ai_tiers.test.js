/* 四档难度梯度验收：固定球局，真实物理回放每杆；超时降级单独用可控时钟测试。 */
const assert = require('node:assert/strict');
global.window=global;
for (const f of ['config','physics','levels','ai','game']) require('../js/'+f+'.js');
const P=window.Pool,AI=P.AI,C=P.CONFIG,R=C.table.ballRadius,W=C.table.width,H=C.table.height;
let pass=0,fail=0;const bad=[];
function ok(n,c,d){if(c)pass++;else{fail++;bad.push(n+' :: '+d);}}
function mkRack(seed,n){
  let s=seed;
  const rnd=()=>{s=(s*1103515245+12345)&0x7fffffff;return s/0x7fffffff;};
  const w=new P.Physics.PhysicsWorld();
  w.addBall({id:'cue',number:0,x:0.30+rnd()*0.5,y:R+0.09+rnd()*(H-2*R-0.18)});
  const placed=[{x:w.getBall('cue').x,y:w.getBall('cue').y}];
  for(let k=1;k<=n;k++) for(let t2=0;t2<600;t2++){
    const x=R+0.07+rnd()*(W-2*R-0.14), y=R+0.07+rnd()*(H-2*R-0.14);
    let good=true;
    for(const b of placed) if(Math.hypot(b.x-x,b.y-y)<2*R+0.06){good=false;break;}
    if(!good)continue;
    for(const pk of w.pockets) if(Math.hypot(pk.x-x,pk.y-y)<pk.radius+R*2.5){good=false;break;}
    if(!good)continue;
    w.addBall({id:'b'+k,number:k,x:x,y:y}); placed.push({x,y}); break;
  }
  return w;
}
function choose(w,ids,diff){
  const s=AI.chooseShot(w,{cueBallId:'cue',group:'solid',targetIds:ids,difficulty:diff,ballInHand:false,maxTimeMs:diff==='legend'?420:250,cuePower:1,cueSpin:1});
  assert.ok(s.plan==='pot'||s.plan==='safety', diff+' 无效计划');
  assert.ok(ids.includes(s.ballId), diff+' 非法目标 '+s.ballId);
  if(s.plan==='safety') assert.equal(s.pocketIndex,null,diff+' 安全球保留了进攻袋口');
  return s;
}
function play(w,s){
  w.strike('cue',s);
  for(let k=0;k<900;k++){w.step(1/60);if(w.allStopped())break;}
  assert.ok(w.allStopped(),'回放未停稳');
  return w.getBall('cue').active && !w.getBall(s.ballId).active;
}
function shotStats(diff,trials){
  let pot=0,made=0,safe=0;
  for(let i=0;i<trials*4&&(pot+safe)<trials;i++){
    const w=mkRack(7000+i*13,4);
    const ids=w.balls.filter(b=>b.number>0).map(b=>b.id);
    const an=AI.analyze(w,{cueBallId:'cue',group:'solid',targetIds:ids,difficulty:diff,ballInHand:false,maxTimeMs:300});
    const best=an.candidates&&an.candidates[0];
    if(!best||!(best.cutDeg<15&&best.dcg<0.7)) continue;
    const s=choose(w,ids,diff);
    if(s.plan==='safety'){ safe++; continue; }
    pot++;
    if(play(w,s))made++;
  }
  return {pot,safe,rate:pot?made/pot:0};
}
function runOut(diff,balls,seed){
  const w=mkRack(seed,balls);
  let pots=0;
  for(let i=0;i<12;i++){
    const ids=w.balls.filter(b=>b.active&&b.number>0).map(b=>b.id);
    if(!ids.length)break;
    const s=choose(w,ids,diff);
    if(s.plan==='safety')break;
    const before=ids.length;
    if(!play(w,s))break;
    const after=w.balls.filter(b=>b.active&&b.number>0).length;
    if(after<before) pots+=(before-after); else break;
  }
  return pots;
}
function avgPots(diff,racks){ let tot=0; for(let i=0;i<racks;i++) tot+=runOut(diff,7,9000+i*17); return tot/racks; }

const S={},A={},tiers=['easy','normal','hard','legend'];
// 这里只测搜索质量，不能让机器负载、JIT 预热或 GC 决定哪一杆被截断。
const wallClock=global.performance;
try {
  global.performance={now:()=>0};
  for(const d of tiers){
    S[d]=shotStats(d,24);
    assert.equal(S[d].pot+S[d].safe,24,d+' 机会样本不足');
    A[d]=avgPots(d,12);
  }

  // 单独验证传奇专有路径，不能仅把 hard 换个档位名也通过。
  const blocked=new P.Physics.PhysicsWorld();
  blocked.addBall({id:'cue',number:0,x:0.6,y:0.4});
  blocked.addBall({id:'b1',number:1,x:1.85,y:0.22});
  blocked.addBall({id:'b9',number:9,x:1.225,y:0.31});
  const kick=choose(blocked,['b1'],'legend');
  const hit=play(blocked,kick);
  const first=blocked.events.find(e=>e.type==='cushion'||e.type==='ball-hit');
  ok('传奇被遮挡时先碰库再解球入袋',kick.plan==='pot'&&hit&&first?.type==='cushion'&&first.ball.id==='cue',JSON.stringify(kick));
  const side=mkRack(8933,3), english=choose(side,['b1','b2','b3'],'legend');
  ok('传奇纯侧旋不被默认轻高杆覆盖',english.plan==='pot'&&english.spinX!==0&&english.spinY===0&&play(side,english),JSON.stringify(english));
} finally { global.performance=wallClock; }

console.log('  出手命中率: '+tiers.map(d=>d+'='+(S[d].rate*100).toFixed(0)+'%').join('  '));
console.log('  敢出手/机会: '+tiers.map(d=>d+'='+S[d].pot+'/24').join('  '));
console.log('  单次上手:   '+tiers.map(d=>d+'='+A[d].toFixed(2)).join('  '));

/* A. 出手命中率：四档都不能"瞄了打不进" */
ok('新手出手命中率 >= 97%', S.easy.rate >= 0.97, (S.easy.rate*100).toFixed(1)+'%');
ok('职业陪练出手命中率 >= 97%', S.normal.rate >= 0.97, (S.normal.rate*100).toFixed(1)+'%');
ok('黑八高手出手命中率 >= 99%', S.hard.rate >= 0.99, (S.hard.rate*100).toFixed(1)+'%');

/* B. 机会识别梯度：越高档越敢打 */
ok('机会识别: 新手 <= 陪练', S.easy.pot <= S.normal.pot + 2, 'easy='+S.easy.pot+' normal='+S.normal.pot);
ok('机会识别: 陪练 <= 高手', S.normal.pot <= S.hard.pot + 2, 'normal='+S.normal.pot+' hard='+S.hard.pot);

/* C. 连续作战梯度 */
ok('单次上手: 新手 < 陪练', A.easy < A.normal - 0.8, 'easy='+A.easy.toFixed(2)+' normal='+A.normal.toFixed(2));
ok('单次上手: 陪练 < 高手', A.normal < A.hard - 0.8, 'normal='+A.normal.toFixed(2)+' hard='+A.hard.toFixed(2));
ok('职业陪练达到中上水平(>=2.8球/次)', A.normal >= 2.8, 'normal='+A.normal.toFixed(2));
ok('黑八高手具备清台能力(>=5.0球/次)', A.hard >= 5.0, 'hard='+A.hard.toFixed(2));

/* D. 传奇：同样的 24 个机会与 12 台七球，接近清台上限时允许与高手持平。 */
ok('传奇出手命中率 >= 99%', S.legend.rate >= 0.99, (S.legend.rate*100).toFixed(1)+'%');
ok('机会识别: 高手 <= 传奇', S.hard.pot <= S.legend.pot, 'hard='+S.hard.pot+' legend='+S.legend.pot);
ok('单次上手: 高手 <= 传奇', A.hard <= A.legend, 'hard='+A.hard.toFixed(2)+' legend='+A.legend.toFixed(2));
ok('传奇具备稳定清台能力(>=6.0球/次)', A.legend >= 6.0, 'legend='+A.legend.toFixed(2));

// 沿用现有 Node 回归入口，同时允许单独运行降级场景。
require('./ai_deadline.test.js');
console.log('=== 四档梯度 ===');
console.log('PASS: '+pass+'  FAIL: '+fail);
if(bad.length)console.log(bad.join('\n'));
process.exit(fail?1:0);
