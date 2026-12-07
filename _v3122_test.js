// [版本无关化 v1] 当版版本号从 sw.js 的 CACHE_NAME 反推；跟版时本文件无需改动。
/* 回归：v3.12.2 学分银行 —— 兑换门禁可开关（允许总分 <100 的学生兑换）
   ── 需求（老板原话）──
   「学分银行中允许用户开关是否允许 100 分以下的同学开启兑换权限」
   ── 为什么不能直接改 cbRewardEligible ──
   CB_REWARD_MIN(100) 这条线同时管三件事：① 月度阶梯定档 ② 加分发币 1:1 / 5 折 ③ 兑换资格。
   老板要开的是**只有第③件**。若把 cbRewardEligible 改成读开关，①② 会跟着松 ——
   发币系数松了会让历史账目失去可解释性（币是按"加分当时的总分"定死存进 op.coin 的）。
   故另起一条 cbRedeemAllowed / cbRedeemBlocked 只服务兑换，奖励线原样不动。
   ── 存储 ──
   state.creditBank.settings.allowBelowMinRedeem（随 creditBank 一起上云，不开新 state 字段、
   不动 STATE_SCHEMA/CFS 计数 —— 少一条会忘的同步链路）。
   运行：node _v3122_test.js */
const fs = require('fs');
const html = fs.readFileSync('index.html', 'utf8').replace(/\r\n/g, '\n');

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log('  ✅', name); }
  catch (e) { fail++; console.log('  ❌', name, '— ' + e.message); }
}
function ok(v, msg) { if (!v) throw new Error(msg || '断言失败'); }
function eq(a, b, msg) { if (a !== b) throw new Error((msg || '') + '（期望 ' + JSON.stringify(b) + '，实得 ' + JSON.stringify(a) + '）'); }
function has(a, b, msg) { if (String(a).indexOf(b) < 0) throw new Error((msg || '') + '缺少 ' + JSON.stringify(b)); }
function notHas(a, b, msg) { if (String(a).indexOf(b) >= 0) throw new Error((msg || '') + '不应出现 ' + JSON.stringify(b)); }
/* ⚠️ cbRedeem 是 cbRedeemUI / cbRedeemAllowed 的前缀，按名字抽会抽错函数 →
   这里支持传完整签名做锚点（'FunctionName(sid, key)'） */
function extractFn(sig) {
  const s = html.indexOf('function ' + sig);
  if (s < 0) throw new Error('未找到函数 ' + sig);
  const lines = html.slice(s).split('\n');
  let depth = 0, began = false, out = [];
  for (const ln of lines) {
    for (const ch of ln) { if (ch === '{') { depth++; began = true; } else if (ch === '}') depth--; }
    out.push(ln);
    if (began && depth === 0) break;
  }
  return eval('(' + out.join('\n') + ')');
}

const CB_REWARD_MIN = 100, CB_COIN_DISCOUNT = 0.5;   // 与 index.html 的常量同值（写死护栏另测）
const cbRewardEligible = extractFn('cbRewardEligible');
const cbCoinOfAmount = extractFn('cbCoinOfAmount');
const cbAllowBelowMin = extractFn('cbAllowBelowMin');
const cbRedeemAllowed = extractFn('cbRedeemAllowed');
const cbRedeemBlocked = extractFn('cbRedeemBlocked');
const cbDefaultBank = extractFn('cbDefaultBank');
const cbNormalizeShape = extractFn('cbNormalizeShape');
const cbMergeBanks = extractFn('cbMergeBanks');
global.state = { creditBank: null };

console.log('\n【甲、开关的默认值与存储位置】');

t('默认关闭（= 保持既有口径：<100 不可兑换）', () => {
  const b = cbDefaultBank();
  eq(b.settings.allowBelowMinRedeem, false, '默认必须 false，老班级升级后行为不变');
  eq(b.settings.autoCoin, true, '既有设置未被破坏（autoCoin）');
  eq(b.settings.alertEnabled, true, '既有设置未被破坏（alertEnabled）');
});

t('schema 未新增字段（开关塞在 creditBank.settings 里，不新开同步链路）', () => {
  const ssStart = html.indexOf('const STATE_SCHEMA');
  const seg = html.slice(ssStart, html.indexOf('\n];', ssStart) + 3);
  notHas(seg, 'allowBelowMinRedeem', 'STATE_SCHEMA 不该新增这个字段');
  has(seg, "{ key:'creditBank', def:function(){ return cbDefaultBank(); }, cfs:1, ms:'creditBank' }", 'creditBank 仍须 cfs:1（设置随银行上云）');
});

t('老数据没有该键 → 读出来按 false（补齐形状，不写脏值）', () => {
  const old = { settings: { autoCoin: true, alertEnabled: false }, wallets: {}, ledger: [] };
  const n = cbNormalizeShape(old);
  eq(n.settings.allowBelowMinRedeem, false, '缺键补 false');
  eq(n.settings.alertEnabled, false, '但已设置的值不能被默认值顶掉');
});

t('已设置为 true → 形状补齐与合并都不许把它抹回 false', () => {
  const b = { settings: { autoCoin: true, alertEnabled: true, allowBelowMinRedeem: true } };
  eq(cbNormalizeShape(b).settings.allowBelowMinRedeem, true, 'normalize 保留 true');
  /* 云合并 settings 是 Object.assign({}, local, remote)：远端带 true → 合并后 true */
  const merged = cbMergeBanks(cbDefaultBank(), Object.assign(cbDefaultBank(), b));
  eq(merged.settings.allowBelowMinRedeem, true, '远端 true 合并后仍 true');
  const merged2 = cbMergeBanks(Object.assign(cbDefaultBank(), b), cbDefaultBank());
  eq(merged2.settings.allowBelowMinRedeem, false, '远端是旧数据（默认 false）时以远端为准 —— 与 autoCoin/alertEnabled 既有口径一致');
});

console.log('\n【乙、门禁判定：只看兑换，不动奖励线】');

t('默认（开关关）：<100 拦住，≥100 放行', () => {
  state.creditBank = cbDefaultBank();
  eq(cbRedeemBlocked(99), true, '99 应拦住');
  eq(cbRedeemAllowed(99), false, '99 不可兑换');
  eq(cbRedeemAllowed(100), true, '100 可兑换');
  eq(cbRedeemAllowed(101.5), true, '101.5 可兑换');
});

t('开关打开：<100 也放行（含 0 与负数，但币不够自然还是兑不了）', () => {
  const b = cbDefaultBank(); b.settings.allowBelowMinRedeem = true;
  state.creditBank = b;
  eq(cbRedeemAllowed(0), true, '0 分也要放行（能不能兑取决于币）');
  eq(cbRedeemAllowed(99), true, '99 放行');
  eq(cbRedeemAllowed(-5), true, '负数放行（门禁只管分数，不管账面）');
  eq(cbRedeemBlocked(99), false, '不再拦住');
});

t('★ 奖励线本身纹丝不动：99 分仍不达标、加分发币仍 5 折', () => {
  const b = cbDefaultBank(); b.settings.allowBelowMinRedeem = true;
  state.creditBank = b;
  eq(cbRewardEligible(99), false, '开关不得影响奖励资格线');
  eq(cbCoinOfAmount(10, 99), 5, '99 分加分 10 分仍只发 5 币');
  eq(cbCoinOfAmount(10, 100), 10, '100 分仍 1:1');
});

t('state 里没有 creditBank（极端兜底）→ 按关闭处理，不崩', () => {
  state.creditBank = null;
  eq(cbAllowBelowMin(), false, '无银行结构时不放宽');
  eq(cbRedeemAllowed(99), false, '仍按奖励线');
});

console.log('\n【丙、接线：门禁与文案都认这个开关】');

t('兑换入口改用可放宽的判定（核心层 + UI 层 + 商店 + 详情）', () => {
  has(extractFn('cbRedeem(sid, key)').toString(), 'if(cbRedeemBlocked(s.credit)){', '核心层未接开关');
  has(extractFn('cbRedeemUI(key)').toString(), 'cbRedeemBlocked(s.credit)', 'UI 层未接开关');
  has(html, 'var selElig = !!selS && cbRedeemAllowed(selS.credit);', '商店卡片未接开关');
  has(html, 'var elig = !!s && cbRedeemAllowed(s.credit);', '详情弹窗未接开关');
});

t('奖励线相关的三处（定档 / 发币 / 档案资格）仍用 cbRewardEligible', () => {
  has(extractFn('cbDoSettle').toString(), 'cbRewardEligible', '月度定档不得放宽');
  has(extractFn('cbCoinOfAmount').toString(), 'cbRewardEligible', '发币系数不得放宽');
  has(html, 'eligible: cbRewardEligible(credit)', '档案资格字段不得放宽');
});

t('开关 UI：兑换商店页里的复选框 + 变更回调', () => {
  has(html, 'id="cbAllowBelowMin"', '缺复选框 id');
  has(html, "onchange=\"cbToggleAllowBelowMin(this.checked)\"", '缺 onchange 接线');
  has(html, '允许总分低于 ', '缺开关文案');
  const src = extractFn('cbToggleAllowBelowMin').toString();
  has(src, 'b.settings.allowBelowMinRedeem = !!v;', '未写入设置');
  has(src, 'saveData();', '改了设置必须落盘（否则刷新就回默认）');
  has(src, 'renderBankPage();', '改完要重渲染，否则商店按钮状态不跟着变');
});

t('放宽后的文案已同步（不再一律写「兑换未开放」）', () => {
  has(html, "'兑换<b>已放宽</b>'", '汇总卡缺放宽态');
  has(html, '兑换<b>已放宽</b>（低于该线也可兑换）', '概览说明缺放宽态');
  has(html, '兑换门禁已放宽：总分低于 ', '商店页说明缺放宽态');
  has(html, '（兑换已放宽）', '学生档案弹窗缺放宽态');
});

t('cbRedeem 的拒绝提示指向开关位置（老师找得到）', () => {
  has(extractFn('cbRedeem(sid, key)').toString(), '可在兑换商店页放宽', '提示没告诉老师去哪儿开');
});

console.log('\n' + (fail === 0 ? '✅ PASS' : '❌ FAIL') + ' — ' + pass + ' passed, ' + fail + ' failed\n');
process.exit(fail === 0 ? 0 : 1);
