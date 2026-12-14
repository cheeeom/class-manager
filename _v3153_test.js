// _v3153_test.js — v3.15.3：续假可选「续到上午 / 下午 / 全天」
// ① cmPrompt 加可选第二输入（下拉），其余 15 处调用保持单输入（不能变成谁都有个空下拉）
// ② 时段先后：同一天 上午 < 下午 < 全天；日期按字符串比（new Date 会掉一天）
// ③ 续假校验：同日同时段拦、同日更早拦、同日更晚放行、次日放行
// ④ 执行体：endPeriod 必须写回（原来只改 endDate ⇒ 续到次日还按旧时段判超时）
// ⑤ 时长与历史文案都要跟着时段走
// 版本无关：本文件不写死版本号，跟版时无需改动。
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8').replace(/\r\n/g, '\n');

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log('  ✅', name); }
  catch (e) { fail++; console.log('  ❌', name, '—', e.message); }
}
function eq(a, b, msg) { if (a !== b) throw new Error((msg || '') + `期望 ${JSON.stringify(b)}，实际 ${JSON.stringify(a)}`); }
function has(a, b, msg) { if (a.indexOf(b) < 0) throw new Error((msg || '') + `缺少 ${JSON.stringify(b)}`); }
function notHas(a, b, msg) { if (a.indexOf(b) >= 0) throw new Error((msg || '') + `不应出现 ${JSON.stringify(b)}`); }
function cnt(a, b) { return a.split(b).length - 1; }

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
  return buf.join('\n');
}
/* 直接把函数体求值出来（纯函数，不依赖 DOM） */
function evalFn(name) { return eval('(' + extractFn(name) + ')'); }

// ============================================================
console.log('\n【1】cmPrompt 可选下拉（只给需要的调用挂）');
// ============================================================
t('弹窗里有下拉节点，且默认隐藏（不传 select 的调用不能多出个空框）', () => {
  has(html, 'id="cmPromptSelect"', '缺 cmPromptSelect 节点');
  const seg = html.slice(html.indexOf('id="cmPromptSelect"') - 40, html.indexOf('id="cmPromptSelect"') + 320);
  has(seg, 'display:none', '下拉默认应隐藏');
});
t('cmPrompt 按 o.select.options 重建选项并回填选中值', () => {
  const b = extractFn('cmPrompt');
  has(b, 'so.options', '未读 o.select.options');
  has(b, 'escapeAttr(it.v)', '选项 value 未过 escapeAttr');
  has(b, 'escapeHtml(it.t)', '选项文本未过 escapeHtml');
  has(b, 'sel.style.display = \'\'', '有选项时未显示下拉');
  has(b, 'sel.style.display = \'none\'', '无选项时未隐藏下拉');
});
t('cmPromptSubmit 把下拉值作为第二参传给 validate / onOk', () => {
  const b = extractFn('cmPromptSubmit');
  has(b, 'o.validate(val, extra)', 'validate 未收到时段');
  has(b, 'o.onOk(val, extra)', 'onOk 未收到时段');
  has(b, 'selEl.style.display !== \'none\'', '未判断下拉是否启用（隐藏时不该把空串当值）');
});
t('全站只有续假一处用了 select（其余调用不受影响）', () => {
  eq(cnt(html, 'select: {'), 1, 'select 选项出现了不止一处');
  has(extractFn('extendLeave'), 'select: { value: prevEp', '续假未挂时段下拉');
});

// ============================================================
console.log('\n【2】时段先后比较（纯函数真跑）');
// ============================================================
const normLvPeriod = evalFn('normLvPeriod');
const lvPeriodText = evalFn('lvPeriodText');
const lvPeriodRank = evalFn('lvPeriodRank');
const lvEndNotBefore = evalFn('lvEndNotBefore');

t('归一：非法/空值一律按「全天」', () => {
  eq(normLvPeriod('am'), 'am');
  eq(normLvPeriod('pm'), 'pm');
  eq(normLvPeriod('day'), 'day');
  eq(normLvPeriod(undefined), 'day', '旧数据没有 endPeriod');
  eq(normLvPeriod('上午'), 'day', '中文值不该被当成 am');
});
t('文案：上午 / 下午 / 全天', () => {
  eq(lvPeriodText('am'), '上午');
  eq(lvPeriodText('pm'), '下午');
  eq(lvPeriodText('day'), '全天');
  eq(lvPeriodText(undefined), '全天');
});
t('同一天：上午 < 下午 < 全天', () => {
  ok(lvPeriodRank('am') < lvPeriodRank('pm'));
  ok(lvPeriodRank('pm') < lvPeriodRank('day'));
  function ok(c) { if (!c) throw new Error('次序不对'); }
});
t('lvEndNotBefore：同日按次序、跨日按日期字符串', () => {
  eq(lvEndNotBefore('2026-12-14', 'pm', '2026-12-14', 'am'), true, '同日 下午 应晚于 上午');
  eq(lvEndNotBefore('2026-12-14', 'am', '2026-12-14', 'pm'), false, '同日 上午 不该算晚于 下午');
  eq(lvEndNotBefore('2026-12-14', 'day', '2026-12-14', 'day'), true, '同刻应算「不早于」（相等）');
  eq(lvEndNotBefore('2026-12-15', 'am', '2026-12-14', 'day'), true, '次日 上午 晚于 前日 全天');
  eq(lvEndNotBefore('2026-12-13', 'day', '2026-12-14', 'am'), false, '前日 全天 不该算晚于 次日 上午');
  eq(lvEndNotBefore('', 'pm', '2026-12-14', 'am'), false, '空日期一律不通过');
});

// ============================================================
console.log('\n【3】续假弹窗：默认值 + 校验');
// ============================================================
function mkLeave(over) {
  return Object.assign({
    id: 7, studentId: 1, type: 'sick',
    startDate: '2026-12-12', startPeriod: 'am',
    endDate: '2026-12-14', endPeriod: 'am',
    duration: 2.5, reason: 'x', status: 'pending',
    createdAt: new Date('2026-12-12T01:00:00.000Z').toISOString(),
    updatedAt: Date.now(), history: []
  }, over || {});
}
function runExtend(leave) {
  const state = { leaves: [leave] };
  const captured = { opts: null, applied: null };
  const cmPrompt = function (o) { captured.opts = o; };
  const extendLeave = new Function(
    'state', 'cmPrompt', 'window', 'escapeHtml', 'normLvPeriod', 'lvPeriodText', 'lvEndNotBefore', 'extendLeaveApply',
    extractFn('extendLeave') + '\nreturn extendLeave;'
  )(state, cmPrompt, { __cmRole: null }, s => String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'), normLvPeriod, lvPeriodText, lvEndNotBefore,
    function (lv, d, p) { captured.applied = { leave: lv, date: d, period: p }; });
  extendLeave(leave.id);
  return captured;
}
t('弹窗默认落在当前结束时段（不是硬写「全天」）', () => {
  const c = runExtend(mkLeave({ endPeriod: 'am' }));
  eq(c.opts.select.value, 'am', '默认时段未跟随当前记录');
  eq(c.opts.select.options.map(o => o.v).join(','), 'am,pm,day', '选项不是 上午/下午/全天');
  eq(c.opts.value, '2026-12-14', '日期默认值不对');
});
t('旧记录没有 endPeriod → 默认「全天」（不会莫名其妙变上午）', () => {
  const c = runExtend(mkLeave({ endPeriod: undefined }));
  eq(c.opts.select.value, 'day');
});
t('校验：日期和时段都没变 → 拦下', () => {
  const c = runExtend(mkLeave({ endPeriod: 'am' }));
  has(String(c.opts.validate('2026-12-14', 'am')), '没变', '同日同时段应拦');
});
t('校验：同日往早改（下午→上午 / 全天→下午）→ 拦下', () => {
  const c = runExtend(mkLeave({ endPeriod: 'pm' }));
  has(String(c.opts.validate('2026-12-14', 'am')), '晚于当前结束', '同日改早应拦');
  const c2 = runExtend(mkLeave({ endPeriod: 'day' }));
  has(String(c2.opts.validate('2026-12-14', 'pm')), '晚于当前结束', '全天改下午等于缩短，应拦');
});
t('校验：同日往晚改（上午→下午）→ 放行', () => {
  const c = runExtend(mkLeave({ endPeriod: 'am' }));
  eq(c.opts.validate('2026-12-14', 'pm'), null, '同日加半天应允许');
});
t('校验：续到次日 → 放行；空日期 → 拦', () => {
  const c = runExtend(mkLeave({ endPeriod: 'day' }));
  eq(c.opts.validate('2026-12-16', 'am'), null, '次日应允许');
  has(String(c.opts.validate('', 'pm')), '选择日期', '空日期应拦');
});
t('onOk 把时段一起交给执行体（第三参，不是丢掉）', () => {
  const c = runExtend(mkLeave({ endPeriod: 'am' }));
  c.opts.onOk('2026-12-16', 'pm');
  eq(c.applied.date, '2026-12-16');
  eq(c.applied.period, 'pm', '时段没传到 extendLeaveApply');
});

// ============================================================
console.log('\n【4】执行体：写回 endPeriod + 时长 + 历史');
// ============================================================
function runApply(leave, newEnd, newPeriod) {
  const calls = { saved: 0, toast: '' };
  const fn = new Function(
    'normLvPeriod', 'lvPeriodText', 'calcLeaveDuration', 'withImmediatePush', 'saveData', 'renderAttendance',
    'showToast', 'Date',
    extractFn('extendLeaveApply') + '\nreturn extendLeaveApply;'
  )(normLvPeriod, lvPeriodText, evalFn('calcLeaveDuration'),
    function (f) { f(); }, function () { calls.saved++; }, function () {},
    function (m) { calls.toast = m; }, Date);
  fn(leave, newEnd, newPeriod);
  return calls;
}
t('续到次日 下午：endDate / endPeriod / 时长 三者都更新', () => {
  const lv = mkLeave({ endPeriod: 'am', duration: 2.5 });
  const c = runApply(lv, '2026-12-16', 'pm');
  eq(lv.endDate, '2026-12-16');
  eq(lv.endPeriod, 'pm', 'endPeriod 没写回（续到次日还按旧时段判超时）');
  eq(lv.duration, 5, '时长未按时段重算（12-12 上午 → 12-16 下午 = 4 天 + 首尾各半天）');
  eq(lv.status, 'extended');
  eq(c.saved, 1, '未立即推送');
  has(c.toast, '下午', 'toast 没带时段');
});
t('不传时段（老调用）→ 沿用原时段，不擅自改成全天', () => {
  const lv = mkLeave({ endPeriod: 'pm' });
  runApply(lv, '2026-12-18');
  eq(lv.endPeriod, 'pm');
});
t('原值为空 + 不传时段 → 归一成 day（不写 undefined 进数据）', () => {
  const lv = mkLeave({ endPeriod: undefined });
  runApply(lv, '2026-12-18');
  eq(lv.endPeriod, 'day');
});
t('历史文案带时段：续假 2026-12-14 上午 → 2026-12-16 下午', () => {
  const lv = mkLeave({ endPeriod: 'am' });
  runApply(lv, '2026-12-16', 'pm');
  const h = lv.history[lv.history.length - 1];
  eq(h.from, '2026-12-14 上午', 'from 缺时段');
  eq(h.to, '2026-12-16 下午', 'to 缺时段');
});
t('同日加半天也算续假：2026-12-14 上午 → 2026-12-14 下午', () => {
  const lv = mkLeave({ endPeriod: 'am', duration: 2.5 });
  runApply(lv, '2026-12-14', 'pm');
  eq(lv.endDate, '2026-12-14');
  eq(lv.endPeriod, 'pm');
  eq(lv.duration, 3, '同日上午→下午应 +0.5 天');
});

// ============================================================
console.log('\n' + '='.repeat(56));
console.log('通过 ' + pass + ' 项，失败 ' + fail + ' 项');
if (fail) { console.log('\n失败项：'); }
process.exit(fail ? 1 : 0);
