/* 回归测试：三个交互增强（字数环 / 学号校验 / 移除标签留位）
 * 文件名带版本只是为了排序，正文一律不写当版号 —— ⑥ 那条自查会当场抓。
 *
 * 来源说明：交互**做法**借鉴 DawnUI（PolyForm Noncommercial 1.0）的公开演示，
 * 代码全部独立重写，未引用其任何源码。版权只保护具体表达、不保护交互想法，
 * 所以这里只钉「我们自己的行为契约」，不钉任何人的实现细节。
 *
 * 本套件钉的契约：
 * ① 字数环口径必须与 CMT_MIN 同源：**去空白字符数，不按 CJK 算双字**
 *    （评语「算写完 30 字」一直这么算，环换了口径 doneN 与左栏状态点当场失真）
 * ② 学号校验只拦明显非法 + 重号，且**提交链路真的会拦**，不是画条下划线就算
 * ③ 移除标签删了能撤销、按原下标插回、已存在不重复插、超时收敛
 * ④ 红线：填充用 transform 不用 width、reduced-motion / print 有兜底
 * ⑤ 版本无关：当版号从 sw.js 的 CACHE_NAME 反推，本文件不写死任何版本号
 *
 * 用法：node _v3140_test.js
 */
const fs = require('fs');
const html = fs.readFileSync(__dirname + '/index.html', 'utf8').replace(/\r\n/g, '\n');
const sw = fs.readFileSync(__dirname + '/sw.js', 'utf8').replace(/\r\n/g, '\n');

let pass = 0, fail = 0;
function t(name, fn){
  try{ fn(); pass++; console.log('  ✅ ' + name); }
  catch(e){ fail++; console.log('  ❌ ' + name + ' — ' + e.message); }
}
function eq(a, b, what){ if(a !== b) throw new Error((what || '') + ' 期望 ' + JSON.stringify(b) + '，实际 ' + JSON.stringify(a)); }
function ok(c, what){ if(!c) throw new Error(what || '断言失败'); }
function has(s, sub, what){ if(String(s).indexOf(sub) < 0) throw new Error((what || '') + '缺少 "' + String(sub).slice(0, 70) + '"'); }
function notHas(s, sub, what){ if(String(s).indexOf(sub) >= 0) throw new Error((what || '') + '不该出现 "' + String(sub).slice(0, 70) + '"'); }

/* 按花括号配平抽函数源码（与 _v3125 同一套手法） */
function grabFn(name){
  const sig = 'function ' + name + '(';
  const i = html.indexOf(sig);
  if(i < 0) throw new Error('找不到函数 ' + name);
  const lines = html.slice(i).split('\n');
  let d = 0, began = false, out = [];
  for(const ln of lines){
    for(const ch of ln){ if(ch === '{'){ d++; began = true; } else if(ch === '}'){ d--; } }
    out.push(ln);
    if(began && d === 0) break;
  }
  return out.join('\n');
}
function grabAssign(re, name){
  const m = re.exec(html);
  if(!m) throw new Error('找不到 ' + name);
  return m[0];
}

const VER = (function(){
  const m = /CACHE_NAME\s*=\s*'class-manager-(v[\d.]+)'/.exec(sw);
  return m ? m[1] : '';
})();
if(!VER) throw new Error('[版本无关化] 未能从 sw.js 反推版本号');

/* ---------- ① 字数环 ---------- */
console.log('\n=== ① 评语字数环（' + VER + '） ===');

const CMT_MIN = Number((/var CMT_MIN = (\d+);/.exec(html) || [])[1]);
const CR_R = Number((/var CR_C = 2 \* Math\.PI \* (\d+);/.exec(html) || [])[1]);
const SRC_RING = [
  grabAssign(/var CMT_MIN = \d+;[^\n]*/, 'CMT_MIN'),
  grabAssign(/var CR_C = 2 \* Math\.PI \* \d+;/, 'CR_C'),
  grabFn('cmtCountText'),
  grabFn('cmtRingHtml'),
  grabFn('cmtHintText'),
  'return { cmtCountText, cmtRingHtml, cmtHintText };'
].join('\n');
const RING = new Function('escapeAttr', SRC_RING)(
  s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;')
);

t('①-1 门槛仍是 CMT_MIN，且按去空白字符算（不是 CJK 双字）', () => {
  eq(CMT_MIN, 30, 'CMT_MIN');
  has(html, "function cmtDoneOf(id){ return cmtTextOf(id).replace(/\\s/g, '').length >= CMT_MIN; }",
      '「算写完」的口径');
  has(grabFn('cmtUpdateCount'), "replace(/\\s/g, '').length", '环的计数口径');
  // 反向守卫：绝不能出现「CJK 算两字符」那套
  notHas(grabFn('cmtUpdateCount'), 'charCodeAt', '环里混进了 CJK 双字判断');
});

t('①-2 几何常量与 CSS 的 stroke-dasharray 对得上', () => {
  eq(CR_R, 12, '半径');
  const C = 2 * Math.PI * CR_R;
  /* 只在环的那条规则里找：全文还有别的 dasharray（回顶部圆环等），全文匹配必误判 */
  const rule = /\.cmt-ring \.cr-fg\{[\s\S]*?\}/.exec(html);
  ok(rule, '找不到 .cmt-ring .cr-fg 规则');
  const m = /stroke-dasharray:\s*([\d.]+)/.exec(rule[0]);
  ok(m, '环规则里找不到 stroke-dasharray');
  ok(Math.abs(Number(m[1]) - C) < 0.05, 'CSS dasharray ' + m[1] + ' 与 2πr=' + C.toFixed(2) + ' 不一致');
});

t('①-3 环随字数填充：0 / 不足 / 达标三态', () => {
  const c = 2 * Math.PI * CR_R;
  const h0 = RING.cmtRingHtml(0);
  has(h0, '<b>0</b>', '空态数字');
  ok(h0.indexOf('cmt-ring ok') < 0 && h0.indexOf('cmt-ring warn') < 0, '0 字不该带状态类');
  has(h0, 'stroke-dashoffset:' + c.toFixed(2), '0 字应为空环');

  const h12 = RING.cmtRingHtml(12);
  has(h12, 'cmt-ring warn', '不足门槛应标黄');
  has(h12, '<b>12</b>', '数字');
  has(h12, 'stroke-dashoffset:' + (c * (1 - 12 / CMT_MIN)).toFixed(2), '12 字的填充比例');

  const h30 = RING.cmtRingHtml(30);
  has(h30, 'cmt-ring ok', '达标应转绿');
  has(h30, 'stroke-dashoffset:0.00', '达标应满环');

  const h99 = RING.cmtRingHtml(99);
  has(h99, '<b>99</b>', '超出后仍显示真实字数');
  eq(h99.indexOf('stroke-dashoffset:0.00') >= 0, true, '超出后不越界（封顶满环）');
});

t('①-4 提示文案：还差多少 / 已达标', () => {
  eq(RING.cmtHintText(0), '', '没写字不提示');
  eq(RING.cmtHintText(12), '还差 18 字', '不足时给差额');
  eq(RING.cmtHintText(29), '还差 1 字', '差一个');
  eq(RING.cmtHintText(30), '已达标', '刚好');
  eq(RING.cmtHintText(56), '已达标', '超出');
});

t('①-5 更新函数同步环、数字、状态类与提示', () => {
  const f = grabFn('cmtUpdateCount');
  has(f, "querySelector('.cr-fg')", '取弧');
  has(f, "querySelector('b')", '取数字');
  has(f, 'strokeDashoffset', '写偏移');
  has(f, 'commentRingHint', '同步提示');
  has(f, "cc.className = 'cmt-ring'", '同步状态类');
});

/* ---------- ② 学号校验 ---------- */
console.log('\n=== ② 学号校验（新增学生） ===');

const SID = new Function('state', grabFn('sidCheck') + '\nreturn sidCheck;')({
  students: [
    { id: 1, name: '张明远', sid: '2026001' },
    { id: 2, name: '李思彤', sid: 'A001' }
  ]
});

t('②-1 空学号 = 不填（自动生成），不算错', () => {
  eq(SID('').state, 'empty', '空串');
  eq(SID('   ').state, 'empty', '纯空格');
  eq(SID(null).state, 'empty', 'null');
  eq(SID(undefined).state, 'empty', 'undefined');
});

t('②-2 合法学号放行（多种头都认）', () => {
  eq(SID('2026002').state, 'ok', '纯数字');
  eq(SID('A002').state, 'ok', '字母头');
  eq(SID('S0002').state, 'ok', '另一字母头');
  eq(SID('2026-002').state, 'ok', '带连字符');
  eq(SID('2026_002').state, 'ok', '带下划线');
  eq(SID('  2026003  ').state, 'ok', '两端空格自动 trim，不拦');
});

t('②-3 非法字符当场拦下并说清原因', () => {
  eq(SID('2026 001').state, 'bad', '中间空格');
  ok(SID('2026 001').msg.indexOf('空格') >= 0, '原因要说空格');
  eq(SID('2026#01').state, 'bad', '井号');
  eq(SID('张三').state, 'bad', '中文');
  ok(SID('张三').msg.indexOf('字母、数字') >= 0, '原因要说清允许什么');
});

t('②-4 学号撞车要指名道姓', () => {
  const r = SID('2026001');
  eq(r.state, 'bad', '重号');
  ok(r.msg.indexOf('张明远') >= 0, '要说出被谁占用');
  eq(SID('A001').state, 'bad', '字母头重号同样拦');
});

t('②-5 提交链路真的会拦（不是只画下划线）', () => {
  const f = grabFn('confirmAddStudent');
  has(f, 'sidValidate(sidInput, true)', '提交前要校验，且带 shake');
  has(f, "chk.state === 'bad'", '要判非法');
  has(f, 'showToast(chk.msg', '要把原因说出来');
  has(f, 'return;', '要真的中断，别校验完照样入库');
  // 反向守卫：不能再出现「照单全收」的旧写法
  notHas(f, "const sid = document.getElementById('addStudentId').value.trim() || genSid();",
         '旧的裸取值写法还在');
});

t('②-6 打开弹窗复位状态（否则上次的红线会留到这一次）', () => {
  has(grabFn('openAddStudentModal'), 'sidReset()', '弹窗复位');
  const r = grabFn('sidReset');
  has(r, "'sid-field'", '清状态类');
  has(r, "'sid-hint'", '清提示');
});

/* ---------- ③ 移除标签留位 ---------- */
console.log('\n=== ③ 移除标签：删了能撤销 ===');

t('③-1 不再走「删掉就整块重画」的老路', () => {
  const f = grabFn('removeStudentTag');
  has(f, 'tagSeatOpen', '要留空位');
  notHas(f, 's.tags = s.tags.filter((_,i)=>i!==tagIdx)', '旧的直接删除写法还在');
  /* 重画只许出现在「拿不到节点」的兜底分支里 —— 主路径重画会把空位一起刷掉 */
  has(f, 'else openDetailPanel(id);', '缺的正是拿不到节点时的兜底重画');
  ok(f.indexOf('tagSeatOpen') < f.indexOf('else openDetailPanel(id);'),
     '主路径必须先走留位，重画只作兜底');
});

t('③-2 连续删两个 ✕ 不会删错标签（按被点节点重算下标）', () => {
  const f = grabFn('removeStudentTag');
  has(f, 'Array.prototype.indexOf.call(nodes, el)', '要按 DOM 节点重算下标');
  has(f, '.stag:not(.stag-void)', '数节点时要把空位排除掉');
  has(f, 'window.event', '要能拿到触发事件源');
});

t('③-3 空位按原标签实测宽高固定，指针下的东西不跑位', () => {
  const f = grabFn('tagSeatOpen');
  has(f, 'el.offsetWidth', '量宽');
  has(f, 'el.offsetHeight', '量高');
  has(f, 'el.style.width = w', '固定宽');
  has(f, 'el.style.height = h', '固定高');
  has(f, 'stag-void', '空位样式类');
  has(f, 'setTimeout(tagSeatDrop, 6000)', '6 秒后自动收敛');
  has(f, 'tagSeatUndo', '点了要能撤销');
  has(f, "'Enter'", '键盘可达');
  has(f, 'role', '要给无障碍角色');
});

t('③-4 撤销按原下标插回（布局与删除前一致）', () => {
  const code = 'var _tagSeat = null;\n' + grabFn('tagSeatUndo') +
    '\nreturn { undo: tagSeatUndo, set: function(s){ _tagSeat = s; }, peek: function(){ return _tagSeat; } };';
  const st = { students: [{ id: 7, name: '王小雨', tags: ['班长', '走读'] }] };
  let saved = 0, painted = 0, opened = 0, toasted = '';
  const api = new Function('state', 'saveData', 'renderTable', 'openDetailPanel', 'showToast', code)(
    st, () => saved++, () => painted++, () => opened++, m => { toasted = m; }
  );
  api.set({ id: 7, tag: '住校', idx: 1, el: null, timer: null });
  api.undo();
  eq(JSON.stringify(st.students[0].tags), JSON.stringify(['班长', '住校', '走读']), '插回原下标');
  eq(saved, 1, '要落盘');
  eq(painted, 1, '要刷表格');
  eq(opened, 1, '要重画详情');
  ok(toasted.indexOf('住校') >= 0, '要说明撤销了哪个');
  eq(api.peek(), null, '用完要把空位状态清掉');
});

t('③-5 已被别处加回来的标签不重复插第二遍', () => {
  const code = 'var _tagSeat = null;\n' + grabFn('tagSeatUndo') +
    '\nreturn { undo: tagSeatUndo, set: function(s){ _tagSeat = s; } };';
  const st = { students: [{ id: 7, name: '王小雨', tags: ['班长', '住校'] }] };
  const api = new Function('state', 'saveData', 'renderTable', 'openDetailPanel', 'showToast', code)(
    st, () => {}, () => {}, () => {}, () => {}
  );
  api.set({ id: 7, tag: '住校', idx: 1, el: null, timer: null });
  api.undo();
  eq(st.students[0].tags.length, 2, '不该变成两个「住校」');
});

t('③-6 下标越界时夹取，不抛错', () => {
  const code = 'var _tagSeat = null;\n' + grabFn('tagSeatUndo') +
    '\nreturn { undo: tagSeatUndo, set: function(s){ _tagSeat = s; } };';
  const st = { students: [{ id: 7, name: '王小雨', tags: ['班长'] }] };
  const api = new Function('state', 'saveData', 'renderTable', 'openDetailPanel', 'showToast', code)(
    st, () => {}, () => {}, () => {}, () => {}
  );
  api.set({ id: 7, tag: '走读', idx: 99, el: null, timer: null });
  api.undo();
  eq(JSON.stringify(st.students[0].tags), JSON.stringify(['班长', '走读']), '越界下标夹到末尾');
});

t('③-7 超时收敛后，标签区空了要补「暂无标签」', () => {
  const f = grabFn('tagSeatDrop');
  has(f, 'removeChild', '要收掉空位');
  has(f, 'clearTimeout', '要清定时器');
  has(f, '暂无标签', '空了要补占位文案');
  has(f, 'querySelector(\'.stag\')', '要判断是否真的空了');
});

/* ---------- ④ 红线 ---------- */
console.log('\n=== ④ 红线与兜底 ===');

t('④-1 下划线填充用 transform，不动 width（layout 属性）', () => {
  const m = /\.sid-field::after\{[\s\S]*?\}/.exec(html);
  ok(m, '找不到 .sid-field::after');
  has(m[0], 'transform:scaleX(0)', '初始缩到 0');
  has(m[0], 'transform-origin:left center', '从左往右填');
  ok(!/transition:[^;}]*\bwidth\b/.test(m[0]), '不能过渡 width');
  has(html, '.sid-field.ok::after,.sid-field.bad::after{transform:scaleX(1)}', '填充到位');
});

t('④-2 摇头只用 transform', () => {
  const m = /@keyframes sidShake\{[^}]*\}/.exec(html);
  ok(m, '找不到 sidShake');
  ok(!/\b(left|top|margin|width|height)\s*:/.test(m[0].replace(/translateX/g, '')),
     '缓动里不许出现 layout 属性');
});

t('④-3 reduced-motion 有兜底（环 / 下划线 / 摇头）', () => {
  const seg = html.slice(html.indexOf('@media (prefers-reduced-motion:reduce){\n  .sid-field.shake'));
  has(seg.slice(0, 220), '.sid-field .sid-mark', '下划线过渡要关');
  has(html, '@media (prefers-reduced-motion:reduce){ .cmt-ring .cr-fg{transition:none} }', '环过渡要关');
});

t('④-4 打印时不该出现空位与环', () => {
  has(html, '@media print{ .tag-display .stag-void{display:none} }', '打印隐藏空位');
  has(html, '@media print{ .cmt-ring{display:none} }', '打印隐藏环');
});

t('④-5 颜色走令牌，本版新增的裸 hex 都带豁免', () => {
  ['--primary', '--success', '--danger', '--border'].forEach(v => {
    has(html, 'var(' + v + ')', '令牌 ' + v);
  });
  /* 全套裸 hex 守卫由 _v3300 负责（它会跳过 :root / html.dark 这些合法产地），
     这里只钉本版新增的三处：值后面必须紧跟豁免注释，不能留成 `#C05621;` */
  ok(html.indexOf('#C05621;') < 0, '出现未豁免的 #C05621;');
  ok((html.match(/#C05621\/\*肤免\*\//g) || []).length >= 3, '三处裸 hex 的豁免注释不齐');
});

/* ---------- ⑤ 版本无关自查 ---------- */
console.log('\n=== ⑤ 版本无关自查 ===');

t('⑤-1 本套件不含写死的当版号', () => {
  const self = fs.readFileSync(__filename, 'utf8')
    .replace(/v\\d\+\\\.\\d\+\\\.\\d\+/g, '')
    .replace(/版本无关/g, '');
  ok(self.indexOf(VER) < 0, '本文件里出现了当版号 ' + VER + '，升版时会变成定时炸弹');
});

console.log('\n结果：' + pass + ' 项通过，' + fail + ' 项失败');
console.log('通过 ' + pass + ' 项，失败 ' + fail + ' 项');
process.exit(fail ? 1 : 0);
