// 本地回归和公开导出共用清单。正式站人工诊断脚本不属于发布验收。
export const nodeTests = [
  'tests/physics.test.js','tests/ai.sim.js','tests/coins.test.js','tests/level_placements.test.js',
  'tests/rules.test.js','tests/game_logic.test.js','tests/break_rules.test.js','tests/reward.test.js',
  'tests/break_spread.test.js','tests/scratch_rules.test.js',
  'tests/regressions.test.js','tests/collision_fidelity.test.js','tests/physics_contract.test.js','tests/physics_snapshot.test.js','tests/player_perspective.test.js','tests/jitter_check.js','tests/cue_points.test.js','tests/spin_points_ui.test.js','tests/ghost_ball.test.js',
  'tests/ai_aimable.test.js','tests/ai_tiers.test.js','tests/ai_eight_ball.test.js','tests/ai_lipcheck.js','tests/ai_runout.js',
  'tests/ai_e2e_hard.js','tests/full_audit.js',
  'tests/net_server.test.mjs','tests/net_e2e.test.mjs',
  'tests/net_aim_sync.test.mjs','tests/online_aim_sync.test.mjs',
  'tests/regressions_online_cues.test.mjs','tests/web_regressions.test.js'
];
export const pyTests = [
  'tests/e2e_acceptance.py','tests/soak.py','tests/browser_audit.py',
  'tests/spin_ui_audit.py','tests/ghost_ball_ui.py','tests/cross_browser.test.py',
  'tests/master_acceptance.py','tests/online_chat_emote.test.py','tests/web_stability.py',
  'tests/online_aim_sync.test.py','tests/web_3d_p2.test.py','tests/web_i18n.test.py'
];
export const fixtures = [
  'tests/run_all.mjs', 'tests/web_suites.mjs', 'tests/pool_local.py', 'tests/local_ws.mjs',
  'tests/physics_snapshot.golden.json', 'tests/ai_deadline.test.js'
];
