// [版本无关化 v1] 当版版本号从 sw.js 的 CACHE_NAME 反推；跟版时本文件无需改动。
const V = (function () {
  try {
    var m = /CACHE_NAME\s*=\s*'class-manager-(v[\d.]+)'/.exec(require('fs').readFileSync(require('path').join(__dirname, 'sw.js'), 'utf8'));
    return m ? m[1] : '';
  } catch (e) { return ''; }
})();
if (!V) throw new Error('[版本无关化] 未能从 sw.js 反推版本号（CACHE_NAME 缺失或路径不对）');
const VR = V.replace(/\./g, '\\.');
/* v2.17.30 回归测试：学分银行二期 —— 学生银行档案 / 月度结算统计 / 流水·预警筛选
   覆盖：settleHist 快照（结算写入/同月去重/云合并按月取新）+ 学生档案聚合助手 + 档案弹窗/筛选 UI 接入。
   运行：node _v2180_test.js */
const fs = require('fs');
const html = fs.readFileSync('index.html', 'utf8').replace(/\r\n/g, '\n');
/* v2.20.4 奖励资格线：本次改动给若干既有函数接入了新依赖（发币系数 / 资格线判定）。
   本文件只关心原有行为，故按真实语义提供最小同名替身；
   新依赖的完整行为由 _v2204_test.js 直接抽取源码逐项验证。 */
const CB_REWARD_MIN = Number((html.match(/const CB_REWARD_MIN = (\d+);/) || [])[1] || 100);
const cbRewardEligible = c => (Number(c) || 0) >= CB_REWARD_MIN;
const cbCoinOfAmount = (amount, creditAfter) => { const a = Number(amount) || 0; return a <= 0 ? 0 : (cbRewardEligible(creditAfter) ? a : a * 0.5); };
const cbCoinOfOp = o => { if (!o || o.state === 'revoked') return 0; const a = Number(o.amount) || 0; if (a <= 0) return 0; const c = Number(o.coin); return isFinite(c) ? c : a; };

const sw = fs.readFileSync('sw.js', 'utf8').replace(/\r\n/g, '\n');

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log('  ✅', name); }
  catch (e) { fail++; console.log('  ❌', name, '—', e.message); }
}
function eq(a, b, msg) { if (a !== b) throw new Error((msg || '') + `期望 ${JSON.stringify(b)}，实际 ${JSON.stringify(a)}`); }
function ok(c, msg) { if (!c) throw new Error(msg || '断言失败'); }
function has(a, b, msg) { if (String(a).indexOf(b) < 0) throw new Error((msg || '') + `缺少 ${JSON.stringify(b)}`); }
function extractFn(name) {
  const lines = html.split('\n');
  const start = lines.findIndex(l => l.indexOf('function ' + name + '(') >= 0);
  if (start < 0) throw new Error('未找到函数 ' + name);
  let depth = 0, buf = [], began = false;
  for (let i = start; i < lines.length; i++) {
    const ln = lines[i];
    for (const ch of ln) { if (ch === '{') { depth++; began = true; } else if (ch === '}') depth--; }
    buf.push(ln);
    if (began && depth === 0) break;
  }
  return eval('(' + buf.join('\n') + ')');
}
// 模块级常量
const CB_ALERT_MIN = 60;
// v2.18.0 净增五档（旧 CB_SETTLE_COINS / CB_SETTLE_LV1/LV2_COUPONS 已移除）
const CB_NET_TIERS = eval('(' + (html.match(/const CB_NET_TIERS = (\[[\s\S]*?\n\]);/) || [, '[]'])[1] + ')');
const CB_STORE = eval('(' + (html.match(/const CB_STORE = (\[[\s\S]*?\n\]);/) || [, '[]'])[1] + ')');
const CB_ALERT_TIERS = eval('(' + (html.match(/const CB_ALERT_TIERS = (\[[\s\S]*?\n\]);/) || [, '[]'])[1] + ')');
const CB_LEVEL_COLORS = eval('(' + (html.match(/const CB_LEVEL_COLORS = (\{[^\n]*\});/) || [, '{}'])[1] + ')');
const tierCoin = function (k) { const t = CB_NET_TIERS.find(function (x) { return x.key === k; }); return t ? t.coin : 0; };

var state = { className: '', classNameFull: '', students: [], operations: [], creditBank: null };
const cbDefaultBank = extractFn('cbDefaultBank');
const cbBankSafe = extractFn('cbBankSafe');
const cbNormalizeShape = extractFn('cbNormalizeShape');
const cbMergeBanks = extractFn('cbMergeBanks');
const cbWalletKey = extractFn('cbWalletKey');
const cbWallet = extractFn('cbWallet');
const cbVouchers = extractFn('cbVouchers');
const cbMonthKey = extractFn('cbMonthKey');
const cbStoreItems = extractFn('cbStoreItems');
const cbStoreAll = extractFn('cbStoreAll');
const cbStoreItemByKey = extractFn('cbStoreItemByKey');
const cbSettleTier = extractFn('cbSettleTier');
const cbSettleLv3Coupons = extractFn('cbSettleLv3Coupons');
const cbGiveVoucher = extractFn('cbGiveVoucher');
const cbSname = extractFn('cbSname');
const cbPushLedger = extractFn('cbPushLedger');
const cbDoSettle = extractFn('cbDoSettle');
const cbMonthNetOf = extractFn('cbMonthNetOf');   // v2.18.0 cbDoSettle 闭包依赖
const cbMonthOfTs = extractFn('cbMonthOfTs');     // cbMonthNetOf 闭包依赖
const cbBankProfileOf = extractFn('cbBankProfileOf');
const cbTierOf = extractFn('cbTierOf');
const cbLedgerTypeName = extractFn('cbLedgerTypeName');
function showToast() {}
function freshState(students, ops) {
  return { className: '', classNameFull: '', students: students || [], operations: ops || [], creditBank: cbDefaultBank() };
}

console.log('=== 语法与版本 ===');
/* ===== v3.12.5 纪律处分新增依赖（本套件不覆盖处分逻辑，正主在 _v3125_test.js） =====
   被测函数体内新引用了下列符号；不给桩会落回 Node 全局、报 "xxx is not defined"，
   看起来像产品码坏了，实际只是沙箱缺符号。 */
var defaultDisciplineSetting = function(){
  return { months:{ warn:2, serious:3, demerit:6, probation:12 }, singleThreshold:10,
           cumulativeOn:false, cumulativeThreshold:15, autoMaxLevel:'probation',
           freezeExchange:true, freezeHonor:true, freezeRewardTier:true,
           freezeCoin:false, freezeSeating:false, earlyDays:30, at:0 };
};
var dsRestricted = function(){ return false; };        // 本套件场景：无处分在期

t('index.html 主 <script> 块可被完整编译', () => {
  [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].forEach(m => new Function(m[1]));
});
t('版本三处同步 = v2.18.13（登录页/侧栏/SW CACHE_NAME）', () => {
  if (!new RegExp('login-version">' + VR + '<').test(html)) throw new Error('登录页版本号未更新');
  if (!new RegExp('sidebar-footer">' + VR + ' ·').test(html)) throw new Error('侧栏版本号未更新');
  if (!sw.includes('class-manager-' + V + '')) throw new Error('SW CACHE_NAME 未更新');
});

console.log('\n=== settleHist 数据层（月度结算统计快照）===');
t('state 默认 / cbDefaultBank / cbBankSafe 兜底 均含 settleHist:[]', () => {
  has(html, 'settleHist: [], store:{ items:[], nextItemId:1 } };', 'cbDefaultBank（= state 默认工厂）缺 settleHist');
  ok(Array.isArray(cbDefaultBank().settleHist), 'cbDefaultBank 缺 settleHist');
  state = freshState([{ id: 1, name: '甲', credit: 100 }]);
  state.creditBank.settleHist = undefined;      // 模拟老数据
  state.creditBank = cbBankSafe();
  ok(Array.isArray(state.creditBank.settleHist), 'cbBankSafe 未兜底补齐');
});
t('cbNormalizeShape 保留老数据 settleHist', () => {
  const n = cbNormalizeShape({ settleHist: [{ month: '2026-08', at: 1 }] });
  eq(n.settleHist.length, 1);
});
t('cbDoSettle 写快照（v2.18.0 净增五档）：各档人数/实发币/发券 + 同月不重复建档', () => {
  const now = Date.now();
  state = freshState([
    { id: 1, name: '甲', credit: 100 },   // 当月净增 +80 → t5 巅峰
    { id: 2, name: '乙', credit: 100 },   // +60 → t4 卓越
    { id: 3, name: '丙', credit: 100 },   // +35 → t3 优秀
    { id: 4, name: '丁', credit: 100 },   // +22 → t2 勤学
    { id: 5, name: '戊', credit: 100 },   // +15 → t1 进取
    { id: 6, name: '己', credit: 100 }    // +5  → 无奖励（不进快照）
  ], [
    { id: 1, studentId: 1, amount: 80, time: now },
    { id: 2, studentId: 2, amount: 60, time: now },
    { id: 3, studentId: 3, amount: 35, time: now },
    { id: 4, studentId: 4, amount: 22, time: now },
    { id: 5, studentId: 5, amount: 15, time: now },
    { id: 6, studentId: 6, amount: 5,  time: now }
  ]);
  const month = cbMonthKey();
  cbDoSettle();
  const hist = state.creditBank.settleHist;
  eq(hist.length, 1, '建档一条');
  const h = hist[0];
  eq(h.month, month);
  eq(h.net, 1, '新快照带 net:1 标记');
  eq(h.counts.t1, 1); eq(h.counts.t2, 1); eq(h.counts.t3, 1); eq(h.counts.t4, 1); eq(h.counts.t5, 1);
  eq(h.coins.t5, tierCoin('t5'), 't5 实发币 = 1 人 × 档额');
  eq(h.coins.t4, tierCoin('t4'));
  eq(h.coins.t3, tierCoin('t3'));
  eq(h.coins.t2, tierCoin('t2'));
  eq(h.coins.t1, tierCoin('t1'));
  eq(h.vouchers, 15 + 5 + 4 + 3 + 1, '实发券：全目录15 + t4五 + t3四 + t2三 + t1一');
  ok(h.at > 0);
  cbDoSettle();
  eq(state.creditBank.settleHist.length, 1, '同月重复结算不追加建档');
});
t('cbMergeBanks 合并 settleHist：按月并集、同月取 at 大者、倒序', () => {
  const mk = hist => ({ wallets: {}, ledger: [], alerts: [], nextLedgerId: 1, nextAlertId: 1,
                        nextVoucherId: 1, lastSettleMonth: '', store: { items: [], nextItemId: 1 }, settleHist: hist });
  const L = mk([{ month: '2026-08', at: 100, counts: { lv1: 1, lv2: 0, lv3: 0 } },
                { month: '2026-07', at: 50, counts: { lv1: 0, lv2: 1, lv3: 0 } }]);
  const R = mk([{ month: '2026-08', at: 200, counts: { lv1: 2, lv2: 0, lv3: 0 } },   // 同月，取新
                { month: '2026-09', at: 300, counts: { lv1: 0, lv2: 0, lv3: 1 } }]);
  const m = cbMergeBanks(L, R);
  const byMonth = {};
  m.settleHist.forEach(h => byMonth[h.month] = h);
  eq(Object.keys(byMonth).sort().join(','), '2026-07,2026-08,2026-09');
  eq(byMonth['2026-08'].at, 200, '同月 at 大者胜');
  eq(m.settleHist[0].month, '2026-09', '最新月份在前');
  eq(m.settleHist[2].month, '2026-07');
  eq(L.settleHist.length, 2, '输入不被修改');
});

console.log('\n=== 学生银行档案聚合（cbBankProfileOf）===');
t('档案聚合：币 = 有效加分 + 银行收支 分解正确', () => {
  state = freshState([{ id: 1, name: '张一', sid: '1', credit: 120 }],
    [{ id: 10, studentId: 1, amount: 8, reason: 'x' }, { id: 11, studentId: 1, amount: -3 }, { id: 12, studentId: 1, amount: 5, state: 'revoked' }]);
  cbPushLedger('redeem', 1, -4, '买券', '');
  cbPushLedger('settle', 1, 20, '进取奖', '');
  const p = cbBankProfileOf(1);
  eq(p.sid, '1'); eq(p.name, '张一');
  eq(p.opCoin, 8, '撤销的不计');
  eq(p.lgCoin, 16, '-4+20');
  eq(p.coin, 24, '8+16');
  eq(p.credit, 120);
  eq(p.tier, null, '120 ≥60 无预警档');
  const p2 = cbBankProfileOf(1);
  eq(p2.sid, '1');
  eq(p.ledger.length, 2);
});
t('档案聚合：券按状态计数 + 预警记录按生过滤', () => {
  state = freshState([{ id: 1, name: '甲', credit: 90 }, { id: 2, name: '乙', credit: 55 }]);
  const m = cbMonthKey();
  const a = cbGiveVoucher(1, 'lateFree', 'redeem', m, 10, '');
  cbGiveVoucher(1, 'lunch', 'settle', m, 0, '');
  const c = cbGiveVoucher(2, 'movie', 'redeem', m, 50, '');
  cbVouchers(1).find(v => v.id === a.id).status = 'used';
  cbVouchers(2).find(v => v.id === c.id).status = 'expired';
  const p1 = cbBankProfileOf(1);
  eq(p1.vStat.used, 1); eq(p1.vStat.unused, 1); eq(p1.vouchers.length, 2);
  const p2 = cbBankProfileOf(2);
  eq(p2.vStat.expired, 1); eq(p2.vouchers.length, 1);
  ok(cbBankProfileOf('nobody').s == null, '不存在学生返回 s=null');
});
t('cbTierOf / cbLedgerTypeName 供档案复用未破坏', () => {
  eq(cbTierOf(55).level, 'yellow');
  eq(cbLedgerTypeName('redeem'), '商店兑换');
  eq(cbLedgerTypeName('adjust'), '手动调整');
});

console.log('\n=== UI 接入（档案入口 + 筛选器 + 弹窗）===');
t('UI 状态变量齐：cbProfileSid/cbLedgerSid/cbLedgerType/cbAlertStatus', () => {
  ['var cbProfileSid', 'var cbLedgerSid', 'var cbLedgerType', 'var cbAlertStatus'].forEach(v => has(html, v, '缺 ' + v));
});
t('概览排行行可点开档案（onclick=cbOpenBankProfile + <svg class="ic"><use href="#i-chart-bars"/></svg> 提示）', () => {
  has(html, `onclick="cbOpenBankProfile(' + s.id + ')" title="查看 ' + cbEsc(s.name) + ' 的银行档案"`, '排行行缺档案入口');
  has(html, 'rankHint', '排行卡缺档案提示变量');
  has(html, '点任意一行查看该生完整银行档案');
});
t('券包页卡片 + 商店页均有 <svg class="ic"><use href="#i-chart-bars"/></svg> 档案按钮', () => {
  has(html, `cbOpenBankProfile(' + s.id + ')"><svg class="ic"><use href="#i-chart-bars"/></svg> 档案</button>`, '券包页缺档案按钮');
  has(html, `cbOpenBankProfile(' + cbStoreSid + ')"`, '商店页缺档案按钮');
});
t('档案弹窗 #cbBankProfileModal：标题/主体/刷新 齐', () => {
  const m = html.match(/<div class="modal-overlay" id="cbBankProfileModal">[\s\S]*?\n<\/div>\n\n<!--/);
  ok(m, '未找到档案弹窗');
  has(m[0], 'id="cbBankProfileTitle"'); has(m[0], 'id="cbBankProfileBody"');
  has(m[0], 'cbProfileRefresh()', '缺刷新按钮'); has(m[0], 'modal-close');
});
t('cbOpenBankProfile 渲染五段：头部/状态卡/收支/券包/预警', () => {
  const fn = html.match(/function cbOpenBankProfile\(sid\)\{[\s\S]*?\n\}/)[0];
  ['银行收支明细', '券包（', '预警记录（', 'statChips', '= 加分发币'].forEach(s => has(fn, s, '缺段 ' + s));
  has(fn, 'cbVoucherChip(p.sid, v)', '券应复用 cbVoucherChip 快照渲染');
});
t('cbPersist 刷新档案弹窗（操作后自动更新）', () => {
  const fn = html.match(/function cbPersist\(\)\{[\s\S]*?\n\}/)[0];
  has(fn, "cbBankProfileModal", '缺弹窗刷新钩子');
  has(fn, 'cbOpenBankProfile(cbProfileSid)');
});
t('概览渲染含「<svg class="ic"><use href="#i-chart-cal"/></svg> 月度结算历史」卡', () => {
  has(html, '<svg class="ic"><use href="#i-chart-cal"/></svg> 月度结算历史（v2.17.30 起记录）');
  has(html, 'h.vouchers || 0', '缺发券统计');
});
t('流水页筛选条：搜索框/类型下拉/清除/合计', () => {
  has(html, 'id="cbLedgerSearch"', '缺流水学生搜索');
  has(html, 'cbLedgerSearchInput(', '缺输入匹配');
  has(html, 'cbLedgerTypeTo(this.value)', '缺类型筛选绑定');
  has(html, 'cbLedgerSidClear()', '缺清除筛选按钮');
  has(html, '共 \' + led.length + \' 条', '缺计数');
});
t('流水筛选逻辑：按学生 + 按类型双条件过滤', () => {
  has(html, "if(cbLedgerSid && String(e.sid) !== cbLedgerSid) return false;", '缺学生过滤');
  has(html, "if(cbLedgerType && e.type !== cbLedgerType) return false;", '缺类型过滤');
});
t('预警页状态筛选 chips（全部有效/待处理/已通知 + 计数；已办结移入流水归档区 v3.5.4）', () => {
  has(html, 'cbAlertStatusTo(', '缺状态切换');
  has(html, "{ v: '', l: '全部有效', n: activeAlerts.length }", '缺全部有效');
  has(html, `<svg class="ic"><use href="#i-book"/></svg> 预警流水（' + doneAlerts.length + ' 条）`, '缺流水归档区');
  has(html, '!cbAlertStatus || a.status === cbAlertStatus', '缺状态过滤');
});

console.log(`\n结果：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
