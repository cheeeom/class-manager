// [版本无关化 v1] 当版版本号从 sw.js 的 CACHE_NAME 反推；跟版时本文件无需改动。
/* v3.12.4 回归：成绩表点表头按单科排名
   ── 起因 ──
   成绩表只能按总分排。想看「数学谁最强」只能自己眯着眼在那一列里找，
   60 行的表还看不出并列第几。
   ── 做了什么 ──
   点任一科目名（表头）→ 整表按该科重排、名次跟着变、该列描边加淡底；
   点「总分」回总分排名；再点当前科目 = 取消。
   ── 本测试钉住的契约 ──
   ① 版本四处同源（跟版不能漏）+ 速览只许出现当版号
   ② 排序键是内存态：点表头不写 state、不 saveData（否则点一下表头就推一次云）
   ③ 默认仍是总分降序（老行为不许变）
   ④ 点某科 → 按该科降序，名次重编，且该列每行恰好一个 .gs-col
   ⑤ 单科同分 → 比总分，再比学号（不这么做，同分学生每次重画互相换位）
   ⑥ 同分并列名次 1,2,2,4（老师看到的必须是「并列」，不是 1,2,3,4）
   ⑦ 单科缺考 = -Infinity 垫底，不能被当成「考了 0 分」
   ⑧ 科目改名/删掉后，记住的键自动退回总分（不许高亮到「姓名」列去）
   ⑨ 点同一科第二次 = 取消回总分；点不存在的考试不炸
   ⑩ 安全：科目名带引号/尖括号时 data-gsort 被转义，不撑破属性
   ⑪ 结构：点表头走文档层委托（一科一内联 onclick 会被引号撑破）
   ⑫ 样式：高亮走 --tone-rgb（硬编码在换肤/暗色下必串色）；hover 守卫写在选中态之前

   运行：node _v3124_test.js */
const fs = require('fs');
const html = fs.readFileSync('index.html', 'utf8').replace(/\r\n/g, '\n');
const sw = fs.readFileSync('sw.js', 'utf8').replace(/\r\n/g, '\n');
const cmgx = fs.readFileSync('cmgx.js', 'utf8').replace(/\r\n/g, '\n');
const mani = fs.readFileSync('manifest.json', 'utf8').replace(/\r\n/g, '\n');

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log('  ✅', name); }
  catch (e) { fail++; console.log('  ❌', name, '— ' + e.message); }
}
function eq(a, b, msg) { if (a !== b) throw new Error((msg || '') + '期望 ' + JSON.stringify(b) + '，实际 ' + JSON.stringify(a)); }
function ok(v, msg) { if (!v) throw new Error(msg || '断言失败'); }
function has(a, b, msg) { if (String(a).indexOf(b) < 0) throw new Error((msg || '') + '缺少 ' + JSON.stringify(b)); }
function notHas(a, b, msg) { if (String(a).indexOf(b) >= 0) throw new Error((msg || '') + '不应出现 ' + JSON.stringify(b)); }
function countOf(a, re) { return (String(a).match(re) || []).length; }

/* ---------- 版本号（从 CACHE_NAME 反推） ---------- */
const VM = sw.match(/CACHE_NAME\s*=\s*'class-manager-(v[\d.]+)'/);
if (!VM) throw new Error('无法从 sw.js 反推版本号');
const VER = VM[1];
const NUM = VER.slice(1);
console.log('  当前版本：' + VER);

/* ---------- 切真函数 ---------- */
function grab(name) {
  const sig = 'function ' + name + '(';
  const i = html.indexOf(sig);
  if (i < 0) throw new Error('找不到函数 ' + name);
  const j = html.indexOf('\n}', i);
  if (j < 0) throw new Error('切不出函数 ' + name);
  return html.slice(i, j + 2);
}

/* ---------- 沙箱 ---------- */
let curDoc = { getElementById: function () { return null; } };
const docProxy = { getElementById: function (id) { return curDoc.getElementById(id); } };
let saveCount = 0;
const state = { students: [], exams: [], semester: { name: '2026 秋', startAt: new Date(2026, 8, 1).getTime() } };
const S = {};

const ctx = [
  'var _gradeRange = "all";',
  'var _gradeCollapsed = {};',
  'var _gsEditOn = false;',   // v3.15.6 订正模式开关（默认关，renderGrades 的 title 依赖）
  'var _gradeSortKey = {};',
  grab('escapeHtml'),
  grab('defaultFullOf'),
  grab('examMaxOf'),
  grab('examFullTotal'),
  grab('examPassLine'),
  grab('examGoodLine'),
  grab('hasAnySubjectScore'),
  grab('examDateTs'),
  grab('gradeTermStartTs'),
  grab('gradeYearStartTs'),
  grab('filterExamsByRange'),
  grab('sidCmp'),
  'function dsMiniBadgeOf(){ return ""; }',   // v3.12.5 处分徽章：本套件不测徽章，等价桩（正主在 _v3125_test.js）
  grab('gsFmtEditAt'),
  grab('gradeSortKeyOf'),
  grab('gradeSortVal'),
  grab('gradeSortBy'),
  grab('renderGrades'),
  'S.setRange = function(v){ _gradeRange = v; };',
  'S.resetSort = function(){ _gradeSortKey = {}; };',
  'S.peekSort = function(id){ return _gradeSortKey[id]; };',
  'S.sortBy = gradeSortBy; S.sortKey = gradeSortKeyOf; S.sortVal = gradeSortVal;',
  'S.render = renderGrades; S.sidCmp = sidCmp;'
].join('\n');
new Function('S', 'state', 'document', 'saveData', 'pfSemesterStartTs', ctx)(
  S, state, docProxy,
  function () { saveCount++; },
  function () { return new Date(2026, 8, 1).getTime(); }
);

function makeDoc() {
  const box = { innerHTML: '' };
  return { box: box, doc: { getElementById: function (id) { return id === 'examList' ? box : null; } } };
}
function renderInto() { const d = makeDoc(); curDoc = d.doc; S.render(); return d.box.innerHTML; }

/* 名次 + 姓名（按表格实际渲染顺序读回来，不是读中间数组 —— 要钉的是「看到的那张表」） */
function rowsOf(out) {
  const re = /<tr><td[^>]*>(\d+)<\/td><td[^>]*><span[^>]*>([^<]+)<\/span><\/td>/g;
  const rows = []; let m;
  while ((m = re.exec(out))) rows.push({ rank: Number(m[1]), name: m[2] });
  return rows;
}

/* 期中：语文 / 数学。张三与李四数学同分（100），赵六数学缺考。 */
function seed(subjects) {
  state.students = [
    { id: 1, name: '张三', sid: '01' }, { id: 2, name: '李四', sid: '02' },
    { id: 3, name: '王五', sid: '03' }, { id: 4, name: '赵六', sid: '04' }
  ];
  state.exams = [{
    id: 101, name: '期中考试', date: '2026-11-10',
    subjects: subjects || ['语文', '数学'],
    maxScores: { 语文: 150, 数学: 150 },
    scores: {
      1: { 语文: 120, 数学: 100 },   // 总分 220
      2: { 语文: 110, 数学: 100 },   // 总分 210
      3: { 语文: 100, 数学: 130 },   // 总分 230
      4: { 语文: 90 }                // 总分 90，数学缺考
    }
  }];
  S.resetSort();
}

/* ==================== 一、跟版与速览 ==================== */

t('① 版本四处同源（CACHE_NAME / cmgx 引用 / manifest / cmgx 头注释）', function () {
  has(sw, 'class-manager-' + VER, 'sw CACHE_NAME 不符');
  has(html, './cmgx.js?v=' + NUM, 'index 里 cmgx 引用未跟版');
  has(html, 'icon_192.png?v=' + NUM, 'apple-touch-icon 未跟版');
  has(cmgx, '（' + VER + '）', 'cmgx 头注释未跟版');
  ok(mani.indexOf('?v=' + NUM) >= 0, 'manifest 未跟版');
  has(html, '近版更新速览（' + VER + '）', '速览标题未跟版');
});

t('①·二 速览只许出现当版号（上一版条目要整条替换，不许叠着留）', function () {
  const seg = html.slice(html.indexOf('id="settingsReleaseNotes"'), html.indexOf('id="settingsReleaseNotes"') + 1400);
  ok(seg.length > 200, '速览正文切片失败');
  has(seg, VER, '速览正文缺当版条目');
  const others = (seg.match(/v3\.\d+\.\d+/g) || []).filter(function (v) { return v !== VER; });
  eq(others.length, 0, '速览正文里混进了别的版本号：' + others.join(','));
});

/* ==================== 二、排序键是「看表方式」，不是数据 ==================== */
t('② 排序键是内存态：不写 state、点表头不落盘（saveData 一次都不许调）', function () {
  const seg = html.slice(html.indexOf('v3.12.4 成绩表按列排名'), html.indexOf('v3.12.4 成绩表按列排名') + 1400);
  has(seg, 'var _gradeSortKey = {}', '排序键声明不见了');
  has(seg, '不进 state', '缺少「不进 state」的说明——下一个人会把它塞进 schema 并加一条同步链路');
  seed();
  saveCount = 0;
  S.sortBy(101, '数学');
  S.sortBy(101, '语文');
  S.sortBy(101, 'total');
  eq(saveCount, 0, '点表头触发了落盘/云推送次数：');
});

/* ==================== 三、默认仍按总分（老行为不许变） ==================== */
t('③ 默认总分降序：王五 → 张三 → 李四 → 赵六', function () {
  seed();
  S.resetSort();
  const rows = rowsOf(renderInto());
  eq(rows.map(function (r) { return r.name; }).join(','), '王五,张三,李四,赵六');
  eq(rows.map(function (r) { return r.rank; }).join(','), '1,2,3,4');
});

t('③·二 默认（总分）时高亮落在「总分」列，不是别的列', function () {
  seed();
  const out = renderInto();
  eq(countOf(out, /class="gs-col"/g), 4, '每行应恰好一个高亮格：');
  has(out, 'data-gsort="total" title="按总分排名">总分<span class="gs-sort-dot">', '总分表头没进入选中态');
});

/* ==================== 四、点单科 ==================== */
t('④ 点「数学」→ 按数学降序，名次重编，该列每行恰好一个 .gs-col', function () {
  seed();
  S.sortBy(101, '数学');
  const out = renderInto();
  const rows = rowsOf(out);
  eq(rows.map(function (r) { return r.name; }).join(','), '王五,张三,李四,赵六', '数学降序（130/100/100/缺考）：');
  eq(rows.map(function (r) { return r.rank; }).join(','), '1,2,2,4', '同分必须并列（1,2,2,4）：');
  eq(countOf(out, /class="gs-col"/g), 4, '每行应恰好一个高亮格：');
  has(out, 'data-gsort="数学" title="点击按该科排名，再点一次回到总分">数学<span class="gs-sort-dot">', '被点的科目表头没进入选中态');
  notHas(out, 'data-gsort="total" title="按总分排名">总分<span class="gs-sort-dot">', '总分表头不该同时是选中态');
});

t('④·二 点「语文」→ 换成语文降序（张三 120 领跑）', function () {
  seed();
  S.sortBy(101, '语文');
  eq(rowsOf(renderInto()).map(function (r) { return r.name; }).join(','), '张三,李四,王五,赵六');
});

t('⑤ 单科同分：比总分，总分也同则按学号（保证每次重画顺序稳定）', function () {
  /* 甲乙数学同为 100，总分也相同（语文都 100）—— 只剩学号能定序，顺序必须固定 */
  state.students = [
    { id: 1, name: '甲', sid: '07' }, { id: 2, name: '乙', sid: '03' }
  ];
  state.exams = [{
    id: 102, name: '周测', date: '2026-11-20', subjects: ['语文', '数学'],
    scores: { 1: { 语文: 100, 数学: 100 }, 2: { 语文: 100, 数学: 100 } }
  }];
  S.resetSort();
  S.sortBy(102, '数学');
  const a = rowsOf(renderInto()).map(function (r) { return r.name; }).join(',');
  const b = rowsOf(renderInto()).map(function (r) { return r.name; }).join(',');
  eq(a, '乙,甲', '学号 03 应排在 07 之前：');
  eq(a, b, '同分且总分也相同时，两次重画顺序必须一致（否则列表会闪来闪去）：');
});

t('⑦ 单科缺考 = 垫底，不当成「考了 0 分」', function () {
  seed();
  S.sortBy(101, '数学');
  eq(S.sortVal({ total: 0, scores: {} }, '数学'), -Infinity, '缺考取值应为 -Infinity：');
  eq(S.sortVal({ total: 0, scores: { 数学: 0 } }, '数学'), 0, '真 0 分必须还是 0：');
  /* 反向：有人考 0 分时，0 分也要排在缺考前面 */
  state.students = [{ id: 1, name: '零分', sid: '01' }, { id: 2, name: '缺考', sid: '02' }];
  state.exams = [{ id: 103, name: '小测', date: '2026-11-21', subjects: ['语文', '数学'],
    scores: { 1: { 语文: 50, 数学: 0 }, 2: { 语文: 60 } } }];
  S.resetSort(); S.sortBy(103, '数学');
  eq(rowsOf(renderInto()).map(function (r) { return r.name; }).join(','), '零分,缺考', '0 分应排在缺考之前：');
});

/* ==================== 五、取消 / 回退 / 容错 ==================== */
t('⑨ 再点同一科 = 取消回总分；点总分永远回总分', function () {
  seed();
  S.sortBy(101, '数学');
  eq(S.sortKey(state.exams[0]), '数学', '第一次点应选中数学：');
  S.sortBy(101, '数学');
  eq(S.sortKey(state.exams[0]), 'total', '再点一次应取消回总分：');
  S.sortBy(101, '语文');
  S.sortBy(101, 'total');
  eq(S.sortKey(state.exams[0]), 'total', '点总分应回总分：');
  eq(rowsOf(renderInto()).map(function (r) { return r.name; }).join(','), '王五,张三,李四,赵六');
});

t('⑨·二 反向：点不存在的考试不炸、不改任何状态', function () {
  seed();
  S.sortBy(99999, '数学');
  eq(S.sortKey(state.exams[0]), 'total', '不存在的考试不该改到别的场次：');
});

t('⑧ 科目改名/删掉后，记住的键自动退回总分（不许高亮到「姓名」列）', function () {
  seed();
  S.sortBy(101, '数学');
  /* 老师把「数学」改名成「数学A」 —— 老键失效 */
  state.exams[0].subjects = ['语文', '数学A'];
  eq(S.sortKey(state.exams[0]), 'total', '失效的键应退回总分：');
  const stale = renderInto();
  S.resetSort();
  eq(stale, renderInto(), '键失效时渲染结果必须与全新状态一致（说明高亮没落到错列）：');
  has(stale, 'data-gsort="total" title="按总分排名">总分<span class="gs-sort-dot">', '总分表头应重新成为选中态');
});

/* ==================== 六、安全与结构 ==================== */
t('⑩ 安全：科目名带引号/尖括号时 data-gsort 被转义，不撑破属性', function () {
  seed(['语文', 'A&B"C<D>']);
  const out = renderInto();
  has(out, 'data-gsort="A&amp;B&quot;C&lt;D&gt;"', '科目名未 escapeHtml —— 带引号就会把 th 属性撑破：');
  notHas(out, 'data-gsort="A&B"C', '原样输出会直接破坏属性结构');
  eq(rowsOf(out).length, 4, '转义不该影响行数：');
});

t('⑪ 结构：点表头走文档层委托，且只绑一次', function () {
  has(html, "window.__gsSortBound", '委托缺幂等哨兵（会被重复绑定）');
  const seg = html.slice(html.indexOf('v3.12.4 表头排序也走委托'), html.indexOf('v3.12.4 表头排序也走委托') + 900);
  has(seg, "closest('th[data-gsort]')", '委托没认 th[data-gsort]');
  has(seg, 'gradeSortBy(eid, th.getAttribute(\'data-gsort\'))', '委托没把点击转成排序');
  notHas(html, '<th onclick="gradeSortBy(', '科目 th 不许写成内联 onclick（引号会撑破属性）');
});

t('⑪·二 表格里还有「回到总分排名」的快捷入口', function () {
  seed();
  S.sortBy(101, '数学');
  const out = renderInto();
  has(out, "onclick=\"gradeSortBy(101,'total')\"", '单科视图下缺「回到总分」入口：');
});

/* ==================== 七、样式 ==================== */
t('⑫ 样式：高亮走 --tone-rgb（硬编码在换肤/暗色下必串色）', function () {
  const css = html.slice(html.indexOf('.grade-table th.gs-sort{'), html.indexOf('.gs-sort-hint{'));
  ok(css.length > 100, '样式段切片失败');
  has(css, 'rgba(var(--tone-rgb)', '高亮底色/描边没走 --tone-rgb：');
  eq(countOf(css, /#[0-9A-Fa-f]{3,6}/g), 0, '样式段里有硬编码颜色：');
  has(css, '.grade-table td.gs-col{', '缺列高亮规则');
});

t('⑫·二 触摸端 hover 守卫写在选中态之前（否则点一下表头会闪）', function () {
  const iGuard = html.indexOf('@media(hover:none){.grade-table th.gs-sort:hover');
  const iOn = html.indexOf('.grade-table th.gs-sort.on{');
  ok(iGuard > 0, '缺 hover 守卫');
  ok(iOn > 0, '缺选中态规则');
  ok(iGuard < iOn, '守卫必须写在选中态之前（同特异度靠源序，否则触摸端选中态被夺色）');
});

t('⑫·三 表头可点得有提示：cursor 与 title 都在', function () {
  const css = html.slice(html.indexOf('.grade-table th.gs-sort{'), html.indexOf('.grade-table td.gs-col{'));
  has(css, 'cursor:pointer', '可点的表头没有手型光标');
  seed();
  has(renderInto(), 'title="点击按该科排名，再点一次回到总分"', '科目表头缺点击提示');
});

console.log('');
console.log('  ' + VER + ' 成绩表按单科排名：' + pass + ' 通过 / ' + fail + ' 失败');
if (fail) process.exit(1);
