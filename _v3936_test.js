// [版本无关化 v1] 当版版本号从 sw.js 的 CACHE_NAME 反推；跟版时本文件无需改动。
/* v3.9.36 回归：成绩就地订正
   ── 起因 ──
   录错一个分数只能重导整张表（还要守表头格式、重选考试），成本远高于错误本身。
   ── 做了什么 ──
   分数格子就地变输入框 → 校验 → 直接写 exam.scores → saveData → 重画。
   ── 本测试钉住的契约 ──
   ① 版本四处同源（跟版不能漏）
   ② 格子带 data-exam/data-sid/data-subj 与 .gs-edit 类
   ③ gsParseScore：正常/带单位/空=缺考/负数/超满分/非数字/小数
   ④ gsWriteScore：写入 + editCount + lastEditAt + saveData 只调一次
   ⑤ 同值不计数（不算订正）
   ⑥ 清空 = 删键，绝不写 0（写 0 会被当真分，拉低均分与及格率）
   ⑦ 改分后排名与卡片留痕即时重算
   ⑧ 老考试无 maxScores → 上限 100，超 100 拒绝
   ⑨ 重画必须还原 .content 的 scrollTop（成绩页滚动容器不是 window）

   运行：node _v3936_test.js */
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
let curDoc = { getElementById: function () { return null; }, querySelector: function () { return null; } };
const docProxy = {
  getElementById: function (id) { return curDoc.getElementById(id); },
  querySelector: function (sel) { return curDoc.querySelector ? curDoc.querySelector(sel) : null; }
};
let saveCount = 0;
const state = { students: [], exams: [], semester: { name: '2026 秋', startAt: 0 } };
const S = {};

const ctx = [
  'var _gradeRange = "all";',
  'var _gradeCollapsed = {};',
  'var _gsEditOn = false;',   // v3.15.6 订正模式开关（默认关，renderGrades 的 title 依赖）
  'var _gradeSortKey = {};',   // v3.12.4 renderGrades 新增依赖：点表头排序的内存态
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
  'function dsMiniBadgeOf(){ return ""; }',   // v3.12.5 处分徽章：本套件不测徽章，等价桩（正主在 _v3125_test.js）           // v3.12.4 排序末键
  grab('gradeSortKeyOf'),
  grab('gradeSortVal'),
  grab('gradeSortBy'),
  grab('gsFmtEditAt'),
  grab('gsParseScore'),
  grab('gsWriteScore'),
  grab('renderGrades'),
  'S.parse = gsParseScore; S.write = gsWriteScore; S.fmt = gsFmtEditAt;',
  'S.setEditOn = function(v){ _gsEditOn = !!v; };',   // v3.15.6 订正模式开关
  'S.setRange = function(v){ _gradeRange = v; };',
  'S.resetCollapsed = function(){ _gradeCollapsed = {}; };',
  'S.render = renderGrades;'
].join('\n');
new Function('S', 'state', 'document', 'saveData', 'pfSemesterStartTs', ctx)(
  S, state, docProxy,
  function () { saveCount++; },
  function () { return new Date(new Date().getFullYear(), 8, 1).getTime(); }
);

function makeDoc() {
  const box = { innerHTML: '', scrollTop: 0 };
  return {
    box: box,
    doc: {
      getElementById: function (id) { return id === 'examList' ? box : null; },
      querySelector: function () { return null; }
    }
  };
}
function renderInto() { const d = makeDoc(); curDoc = d.doc; S.render(); return d.box.innerHTML; }

function seed() {
  /* 张三 190 / 王五 180 / 李四 175 —— 初始名次：1 张三、2 王五、3 李四 */
  state.students = [
    { id: 1, name: '张三' }, { id: 2, name: '李四' }, { id: 3, name: '王五' }
  ];
  state.exams = [{
    id: 101, name: '期中考试', date: '2026-11-10',
    subjects: ['语文', '数学'], maxScores: { 语文: 150, 数学: 150 },
    scores: {
      1: { 语文: 100, 数学: 90 },
      2: { 语文: 80, 数学: 95 },
      3: { 语文: 120, 数学: 60 }
    }
  }];
  state.semester = { name: '2026 秋', startAt: new Date(2026, 8, 1).getTime() };
  S.setRange('all');
  S.resetCollapsed();
  saveCount = 0;
}

/* ==================== 一、版本同源 ==================== */

t('① 版本四处同源（CACHE_NAME / cmgx 引用 / manifest / cmgx 头注释）', function () {
  has(sw, 'class-manager-' + VER, 'sw CACHE_NAME 不符');
  has(html, './cmgx.js?v=' + NUM, 'index 里 cmgx 引用未跟版');
  has(cmgx, '（' + VER + '）', 'cmgx 头注释未跟版');
  ok(mani.indexOf('?v=' + NUM) >= 0, 'manifest 未跟版');
});

/* ==================== 二、格子结构 ==================== */
t('② 分数格子带 .gs-edit 与三个 data-* 锚点（v3.15.6：默认锁定，开开关才可订正）', function () {
  seed();
  S.setEditOn(false);
  let out = renderInto();
  has(out, 'class="gs-edit"', '格子缺 gs-edit 类');
  has(out, 'data-exam="101"', '格子缺 data-exam');
  has(out, 'data-sid="1"', '格子缺 data-sid');
  has(out, 'data-subj="语文"', '格子缺 data-subj');
  has(out, '订正分数已锁定', '关闭态格子应提示先开右上角开关');
  S.setEditOn(true);
  out = renderInto();
  has(out, 'title="点击订正分数"', '开启后格子缺可编辑提示');
  notHas(out, '订正分数已锁定', '开启后不应还写锁定提示');
  S.setEditOn(false);
});

t('③ 缺考占位仍走 .gs-empty，视觉不被当成有分数', function () {
  seed();
  delete state.exams[0].scores[2]['语文'];
  const out = renderInto();
  has(out, '<span class="gs-empty">—</span>', '缺考占位类名不对');
});

/* ==================== 三、解析（纯函数） ==================== */
t('④ 正常数字与带单位数字都能解析', function () {
  const a = S.parse('85', 100);
  ok(a.ok && a.value === 85 && !a.empty, '纯数字解析失败');
  const b = S.parse('85分', 100);
  ok(b.ok && b.value === 85, '带「分」字应容忍');
  const c = S.parse('88.5', 100);
  ok(c.ok && c.value === 88.5, '小数应保留');
});

t('⑤ 空串 = 缺考（empty 标记，不是 0）', function () {
  const r = S.parse('   ', 100);
  ok(r.ok && r.empty === true, '空输入应判缺考');
  eq(r.value, null, '缺考的 value 应为 null：');
});

t('⑥ 负数、非数字、超满分一律拒绝并给理由', function () {
  ok(!S.parse('-1', 100).ok, '负数应拒绝');
  ok(!S.parse('优秀', 100).ok, '非数字应拒绝');
  const over = S.parse('101', 100);
  ok(!over.ok, '超满分应拒绝');
  has(over.msg, '100', '超满分提示应带出满分值');
  ok(!S.parse('151', 150).ok, '150 满分制下 151 应拒绝');
  ok(S.parse('150', 150).ok, '正好满分应放行');
});

/* ==================== 四、写数据 ==================== */
t('⑦ 改分写入 + editCount/lastEditAt 留痕 + saveData 只调一次', function () {
  seed();
  const exam = state.exams[0];
  const r = S.write(exam, 1, '语文', S.parse('120', 150));
  ok(r.changed, '改分应生效');
  eq(exam.scores[1]['语文'], 120, '分数没写进去：');
  eq(exam.editCount, 1, '订正次数应为 1：');
  ok(exam.lastEditAt > 0, '缺 lastEditAt 时间戳');
  eq(saveCount, 1, 'saveData 调用次数：');
});

t('⑧ 同值不算订正（不计数、不落盘）', function () {
  seed();
  const exam = state.exams[0];
  const r = S.write(exam, 1, '语文', S.parse('100', 150));
  ok(!r.changed, '同值应判为未变');
  eq(exam.editCount, undefined, '同值不该累计订正次数：');
  eq(saveCount, 0, '同值不该调 saveData：');
});

t('⑨ 清空 = 删键，绝不写 0', function () {
  seed();
  const exam = state.exams[0];
  const r = S.write(exam, 1, '语文', S.parse('', 150));
  ok(r.changed, '清空应算变更');
  ok(!Object.prototype.hasOwnProperty.call(exam.scores[1], '语文'), '清空后键应被删掉，不能留 0');
  notHas(JSON.stringify(exam.scores[1]), '"语文":0', '不许把缺考写成 0 分');
});

t('⑩ 原本就缺考再清空：不算变更（避免空点也计数）', function () {
  seed();
  const exam = state.exams[0];
  delete exam.scores[2]['语文'];
  const r = S.write(exam, 2, '语文', S.parse('', 150));
  ok(!r.changed, '本来就缺考，再清空应无变更');
  eq(saveCount, 0, '无变更不该落盘：');
});

/* ==================== 五、改分后的显示 ==================== */
t('⑪ 降分后排名重算：张三从第 1 掉到第 3', function () {
  seed();
  const exam = state.exams[0];
  const out0 = renderInto();
  ok(out0.indexOf('张三') < out0.indexOf('王五'), '初始张三应在王五之前');
  S.write(exam, 1, '语文', S.parse('50', 150));   // 总分 190 → 140
  const out = renderInto();
  ok(out.indexOf('张三') > out.indexOf('王五'), '降分后张三应排到王五之后');
  ok(out.indexOf('张三') > out.indexOf('李四'), '降分后张三应排到最后');
});

t('⑫ 卡片 header 显示订正留痕，未订正时不显示', function () {
  seed();
  let out = renderInto();
  notHas(out, '已订正', '没订正过不该出现留痕');
  S.write(state.exams[0], 2, '数学', S.parse('60', 150));
  out = renderInto();
  has(out, '已订正 1 次', '卡片缺订正次数');
  has(out, '最后', '卡片缺最后订正时间');
});

t('⑬ 订正时间格式化成「月-日 时:分」', function () {
  const s = S.fmt(new Date(2026, 10, 29, 15, 7).getTime());
  eq(s, '11-29 15:07', '时间格式不符：');
  eq(S.fmt('乱七八糟'), '', '非法时间应返回空串：');
});

/* ==================== 六、老考试满分 ==================== */
t('⑭ 老考试无 maxScores：上限按 100，120 分被拒', function () {
  state.exams = [{ id: 201, name: '老月考', date: '2026-09-01', subjects: ['语文'], scores: { 1: { 语文: 90 } } }];
  state.students = [{ id: 1, name: '张三' }];
  S.setRange('all');
  const full = S.parse('120', 100);
  ok(!full.ok, '老考试（100 分制）录 120 应拒绝');
  const okv = S.parse('99', 100);
  ok(okv.ok, '99 应放行');
});

/* ==================== 七、滚动与手机 ==================== */
t('⑮ 重画必须还原 .content 的 scrollTop（不是 window）', function () {
  const src = grab('gsRerender');
  has(src, "querySelector('.content')", '没找对滚动容器');
  has(src, 'scrollTop', '没还原滚动位置');
  has(src, "querySelector('.gs-input')", '重画前没检查是否还在编辑（会冲掉正在输入的格子）');
});

t('⑯ 手机窄屏输入框 16px（防 iOS 聚焦缩放），且必须排在基线之后', function () {
  const iBase = html.indexOf('input.gs-input{width:66px');
  const iMq = html.indexOf('@media(max-width:560px){\n  input.gs-input{');
  ok(iBase > 0, '找不到 input.gs-input 基线规则（选择器必须带 input，否则被 768 块的 input[type=text] 压回 15px）');
  ok(iMq > iBase, '窄屏规则必须写在基线之后——同特异度靠源序，写进前面的 560 块会被基线反压回去');
  has(html.slice(iMq, iMq + 120), 'font-size:16px', '窄屏输入框字号必须 16px，否则 iOS 一聚焦就放大整页');
});

t('⑰ 触摸端 hover 守卫写在选中态之前（防 Blink 重算 hover 闪一下）', function () {
  const iGuard = html.indexOf('@media(hover:none){\n  .gs-edit-on .gs-edit{');
  const iBase = html.indexOf('.gs-edit-on .gs-edit:hover{background:var(--row-bg);border-color:var(--border)}');
  ok(iGuard > 0, '缺触摸端 hover 守卫');
  ok(iGuard > iBase, '守卫应写在基线 hover 之后、与选中态同源序');
});

t('⑱ 点格子入口挂在 gsBeginEdit，科目名走 data 不走内联参数', function () {
  has(html, 'function gsBeginEdit(el)', '缺就地编辑入口');
  has(html, 'data-subj="${escapeHtml(subj)}"', '科目名必须转义后进 data 属性，否则带引号的科目名会撑破标签');
  notHas(html, 'onclick="gsBeginEdit(this,\'', '不许把科目名塞进内联 onclick 参数');
  /* 🔴 踩过的坑：格子只写了 data-* 却没绑监听，用户点了完全没反应；测试直接调 gsBeginEdit 也照样「绿」。
     所以必须钉住「document 上有委托」这一条。 */
  has(html, "closest('.gs-edit')", '缺点击委托——格子只有 data 没有监听，用户点了不会进编辑');
  has(html, 'window.__gsClickBound', '委托没有幂等守卫，脚本重跑会重复绑定');
});

/* ==================== 收尾 ==================== */
t('⑲ 重画必须延迟且避开编辑态（否则「点另一个格子」的 click 会被吞）', function () {
  has(html, 'function gsScheduleRerender(delay)', '缺延迟重画调度器');
  const sch = grab('gsScheduleRerender');
  has(sch, "querySelector('.gs-input')", '调度器没避开编辑态');
  has(sch, 'gsRerender(true)', '调度器没有最终强制重画，排名/均分就永远不更新');
  const begin = grab('gsBeginEdit');
  has(begin, 'gsScheduleRerender(350)', '提交后没走调度器：短延时重画会让 mousedown/mouseup 落在不同节点上，浏览器不派发 click');
  notHas(begin, 'gsRerender()', '提交里不许同步重画整张表');
});

t('⑳ 提交后格子立刻显示新值，不是旧值', function () {
  const begin = grab('gsBeginEdit');
  has(begin, "el.innerHTML = parsed.empty ? '<span class=\"gs-empty\">—</span>' : String(parsed.value)",
    '提交后应立刻换上新值；直接把 orig（旧值）写回去，分数要等重画才对');
});

console.log('');
console.log('  ' + VER + ' 成绩就地订正：' + pass + ' 通过 / ' + fail + ' 失败');
if (fail) process.exit(1);
