/* v3.14.1 回归测试：请假时段细化（新增「早自习」「晚自习」）
   老板口径：新增请假时间要更细，加早自习 / 晚自习两个选项。
   本套件钉的契约：
   ① 两个下拉都有五档，顺序 早自习 → 上午 → 下午 → 晚自习 → 全天，默认仍是全天
   ② 权重：早晚自习各 0.5 天（请假条按半天开），**am/pm/day 的历史口径一个字没改**
   ③ calcLeaveDuration 真跑：同日 / 跨日 / 早自习开头 / 晚自习收尾 的补半天规则
   ④ lvPeriodName 唯一来源：五档 + 空 + 脏值都兜底成「全天」，绝不把原始码印给老师
   ⑤ 超时判定：结束于早自习中午 12 点后算超时；结束于晚自习当天不算超时
   ⑥ 反向：源码里不再有 `=== 'am' ? '上午'` 这类各写一套的三元表达式
   用法：node _v3127_test.js */
const fs = require('fs');
const html = fs.readFileSync(__dirname + '/index.html', 'utf8').replace(/\r\n/g, '\n');
let pass = 0, fail = 0;
function t(name, fn){
  try{ fn(); pass++; console.log('  ✅ ' + name); }
  catch(e){ fail++; console.log('  ❌ ' + name + ' — ' + e.message); }
}
function eq(a, b, what){ if(a !== b) throw new Error((what || '') + '期望 ' + JSON.stringify(b) + '，实际 ' + JSON.stringify(a)); }
function ok(c, what){ if(!c) throw new Error(what || '断言失败'); }
function has(s, sub, what){ if(s.indexOf(sub) < 0) throw new Error((what || '') + '缺少 "' + sub.slice(0, 80) + '"'); }
function notHas(s, sub, what){ if(s.indexOf(sub) >= 0) throw new Error((what || '') + '不应出现 "' + sub.slice(0, 80) + '"'); }

function grabFn(name){
  const i = html.indexOf('function ' + name + '(');
  if(i < 0) throw new Error('找不到函数 ' + name);
  const lines = html.slice(i).split('\n');
  let d = 0, began = false, out = [];
  for(const ln of lines){
    for(const ch of ln){ if(ch === '{'){ d++; began = true; } else if(ch === '}') d--; }
    out.push(ln);
    if(began && d === 0) break;
  }
  return out.join('\n');
}
function grabLine(prefix){
  const i = html.indexOf(prefix);
  if(i < 0) throw new Error('找不到 ' + prefix);
  return html.slice(i, html.indexOf('\n', i));
}

/* ---------- 沙箱：时长 + 时段名（纯函数） ---------- */
const SRC = [
  grabLine('var PERIOD_WEIGHT ='),
  grabLine('var LV_PERIOD_NAME ='),
  grabFn('lvPeriodName'),
  grabFn('calcLeaveDuration'),
  'return { PERIOD_WEIGHT, LV_PERIOD_NAME, lvPeriodName, calcLeaveDuration };'
].join('\n');
const S = new Function(SRC)();

console.log('=== ① 两个下拉都是五档 ===');
t('开始/结束时段各有五档，顺序 早自习→上午→下午→晚自习→全天', () => {
  const block = html.slice(html.indexOf('<label>开始时段</label>'), html.indexOf('<label>结束时段</label>'));
  const vals = (block.match(/<option value="(\w+)"/g) || []).map(x => x.replace(/.*"(\w+)"/, '$1'));
  eq(vals.join(','), 'morning,am,pm,evening,day', '开始时段');
  const block2 = html.slice(html.indexOf('<label>结束时段</label>'), html.indexOf('<label>请假时长</label>'));
  const vals2 = (block2.match(/<option value="(\w+)"/g) || []).map(x => x.replace(/.*"(\w+)"/, '$1'));
  eq(vals2.join(','), 'morning,am,pm,evening,day', '结束时段');
});
t('默认仍选「全天」（不擅自改老师习惯）', () => {
  ok(html.indexOf('<option value="day" selected>全天</option>') >= 0, 'day 带 selected');
  ok(html.indexOf('<option value="morning">早自习</option>') >= 0, '早自习选项');
  ok(html.indexOf('<option value="evening">晚自习</option>') >= 0, '晚自习选项');
});

console.log('\n=== ② 权重：加档不动历史口径 ===');
t('早晚自习各 0.5 天；am/pm 仍 0.5、day 仍 1（历史数据天数不变）', () => {
  eq(S.PERIOD_WEIGHT.morning, 0.5, '早自习');
  eq(S.PERIOD_WEIGHT.evening, 0.5, '晚自习');
  eq(S.PERIOD_WEIGHT.am, 0.5, '上午（历史口径）');
  eq(S.PERIOD_WEIGHT.pm, 0.5, '下午（历史口径）');
  eq(S.PERIOD_WEIGHT.day, 1, '全天（历史口径）');
});
t('没有多出第六档（权重表就是五个键）', () => {
  eq(Object.keys(S.PERIOD_WEIGHT).sort().join(','), 'am,day,evening,morning,pm');
});

console.log('\n=== ③ 时长真跑 ===');
const D = (a, b) => S.calcLeaveDuration(a[0], a[1], b[0], b[1]);
t('同一天只请早自习 = 半天；只请晚自习 = 半天', () => {
  eq(D(['2026-12-11', 'morning'], ['2026-12-11', 'morning']), 0.5);
  eq(D(['2026-12-11', 'evening'], ['2026-12-11', 'evening']), 0.5);
});
t('同一天 早自习 → 晚自习 = 整天（跨段一律按整天）', () => {
  eq(D(['2026-12-11', 'morning'], ['2026-12-11', 'evening']), 1);
  eq(D(['2026-12-11', 'am'], ['2026-12-11', 'pm']), 1);
});
t('跨天：早自习 起 → 次日早自习 止 = 1.5 天（首日补半天、末日不补）', () => {
  eq(D(['2026-12-11', 'morning'], ['2026-12-12', 'morning']), 1.5);
  eq(D(['2026-12-11', 'am'], ['2026-12-12', 'am']), 1.5, '老的 am→次日 am 也是 1.5，未变');
});
t('跨天：下午 起 → 次日晚自习 止 = 1.5 天（首日不补、末日补半天）', () => {
  eq(D(['2026-12-11', 'pm'], ['2026-12-12', 'evening']), 1.5);
  eq(D(['2026-12-11', 'pm'], ['2026-12-12', 'pm']), 1.5, '老的 pm→次日 pm 也是 1.5，未变');
});
t('跨天：早自习 起 → 次日晚自习 止 = 2 天（两头都补）', () => {
  eq(D(['2026-12-11', 'morning'], ['2026-12-12', 'evening']), 2);
});
t('结束早于开始返回 null（不静默补 0）', () => {
  eq(S.calcLeaveDuration('2026-12-12', 'day', '2026-12-11', 'day'), null);
  eq(S.calcLeaveDuration('', 'day', '2026-12-11', 'day'), null);
});

console.log('\n=== ④ 时段名唯一来源 ===');
t('五档名字对得上', () => {
  eq(S.lvPeriodName('morning'), '早自习');
  eq(S.lvPeriodName('am'), '上午');
  eq(S.lvPeriodName('pm'), '下午');
  eq(S.lvPeriodName('evening'), '晚自习');
  eq(S.lvPeriodName('day'), '全天');
});
t('空 / 未知值兜底「全天」，不把原始码印给老师看', () => {
  eq(S.lvPeriodName(''), '全天');
  eq(S.lvPeriodName(undefined), '全天');
  eq(S.lvPeriodName('xxx'), '全天');
});

console.log('\n=== ⑤ 超时判定 ===');
t('结束于早自习：中午 12 点后算超时（与上午同口径，宁宽不冤枉）', () => {
  has(html, "if(l.endPeriod === 'am' || l.endPeriod === 'morning') return new Date().getHours() >= 12;", '早自习并入 am 判定');
});
t('结束于晚自习/全天：当天不标超时（原逻辑不动）', () => {
  const src = grabFn('lvIsOverdue');
  notHas(src, "l.endPeriod === 'evening'", '晚自习不该被算进「中午后超时」');
  has(src, "if(end < today) return true;", '跨日仍按日期比');
});

console.log('\n=== ⑥ 反向：不许再各写一套三元 ===');
t('四处时段文案都改走 lvPeriodName', () => {
  notHas(html, "==='am'?'上午':", '旧的 am/pm 三元已清除');
  const n = (html.match(/lvPeriodName\(/g) || []).length;
  ok(n >= 5, '调用点应 ≥ 5（定义 1 + 使用 4+），实际 ' + n);
});
t('统计五桶不再把早晚自习并进「全天」', () => {
  has(html, "var period = { morning: 0, am: 0, pm: 0, evening: 0, day: 0 };", '五桶初始化');
  has(html, "{ key: 'morning', label: '早自习起', count: period.morning },", '早自习桶');
  has(html, "{ key: 'evening', label: '晚自习起', count: period.evening },", '晚自习桶');
});

console.log('\n----------------------------------------');
console.log((fail === 0 ? '✅ ' : '❌ ') + 'v3.14.1 请假时段细化：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
process.exit(fail ? 1 : 0);
