// [版本无关化 v1] 当版版本号从 sw.js 的 CACHE_NAME 反推；跟版时本文件无需改动。
/* v3.10.3 回归：今日请假名单弹窗右侧的「请假类别」彩色标签
   ── 起因（老板原话）──
   「首页点击请假卡片弹出来的这个请假名单右侧加上请假类别 用颜色区分好三种类型 事假 病假和公假」
   ── 本测试钉住的契约 ──
   ① 三类别各有一组语义色令牌 --lv-{sick,personal,official}-{fg,bg}，:root 与 html.dark 都有
   ② 令牌不挂 --success/--primary/--warning：那几个随皮肤换，换到「主色是绿」的肤就会
      让公假和事假撞成同一色相，这次要的正是「一眼分开」
   ③ .lv-badge 四个变体齐全（sick / personal / official / none），none 走弱化灰
   ④ 类别文字只认 LEAVE_TYPES 单一真相源，不在弹窗里另写一份中文映射
   ⑤ 早期记录没有 l.type ⇒ 落 none「未分类」，不硬猜成病假
   ⑥ 行布局走 .lv-row 类而不是内联：姓名 / 日期 / 已超时三处必须 nowrap + flex:0 0 auto，
      否则 390 宽会把姓名挤成竖排两行、把「已超时」竖成三行（实测过）
   ⑦ 卡片 padding 收在 .lv-card 里，窄屏媒体查询才盖得住（内联样式压不住媒体查询）
   ⑧ 原因文字 max-width + ellipsis，长事由不能把右侧标签顶出去

   运行：node _v3103_test.js */
const fs = require('fs');
const html = fs.readFileSync('index.html', 'utf8').replace(/\r\n/g, '\n');

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log('  ✅', name); }
  catch (e) { fail++; console.log('  ❌', name, '— ' + e.message); }
}
function ok(v, msg) { if (!v) throw new Error(msg || '断言失败'); }
function has(a, b, msg) { if (String(a).indexOf(b) < 0) throw new Error((msg || '') + '缺少 ' + JSON.stringify(b)); }
function notHas(a, b, msg) { if (String(a).indexOf(b) >= 0) throw new Error((msg || '') + '不应出现 ' + JSON.stringify(b)); }

// 只取弹窗那个函数体做代码断言，别拿全文匹配（全文里有请假管理页的另一套渲染）
function leaveListFn() {
  const i = html.indexOf('function showTodayLeaveList(');
  ok(i > 0, '找不到 showTodayLeaveList');
  const j = html.indexOf('\nfunction renderDashboard(', i);
  ok(j > i, '找不到函数结束边界');
  return html.slice(i, j);
}
// 取主 <style> 块（第 2 个 <style> 起是运行时拼的导出页，不算数）
function styleBlock() {
  const i = html.indexOf('<style>');
  const j = html.indexOf('</style>', i);
  ok(i > 0 && j > i, '找不到主 style 块');
  return html.slice(i, j);
}
function rootBlock(sel) {
  const i = html.indexOf(sel + '{');
  ok(i >= 0, '找不到选择器 ' + sel);
  const j = html.indexOf('}', i);
  return html.slice(i, j);
}

console.log('\n【请假类别彩色标签】');

t('三类别语义色令牌齐全（fg + bg，:root）', () => {
  const root = rootBlock(':root');
  ['sick', 'personal', 'official'].forEach(k => {
    has(root, '--lv-' + k + '-fg:', '浅色前景缺 ' + k);
    has(root, '--lv-' + k + '-bg:', '浅色底缺 ' + k);
  });
});

t('暗色各有一份重定义，且值与浅色不同', () => {
  const root = rootBlock(':root');
  const dark = rootBlock('html.dark');
  ['sick', 'personal', 'official'].forEach(k => {
    const pick = s => (s.match(new RegExp('--lv-' + k + '-fg:([^;]+);')) || [])[1];
    const a = pick(root), b = pick(dark);
    ok(a && b, k + ' 暗色缺值');
    ok(a.trim().toLowerCase() !== b.trim().toLowerCase(), k + ' 暗色没换色，深底上会看不清');
  });
});

t('语义色不跟皮肤主色走（刻意不挂 success/primary/warning）', () => {
  const root = rootBlock(':root');
  ['sick', 'personal', 'official'].forEach(k => {
    notHas(root, '--lv-' + k + '-fg:var(', k + ' 不该引用随肤变化的令牌');
    notHas(root, '--lv-' + k + '-bg:var(', k + ' 同上');
  });
});

t('.lv-badge 四个变体齐全', () => {
  const css = styleBlock();
  ['sick', 'personal', 'official', 'none'].forEach(k => {
    has(css, '.lv-badge.' + k + '{', '缺变体 ' + k);
  });
});

t('badge 不会被长事由挤没（flex:0 0 auto + nowrap）', () => {
  const css = styleBlock();
  const i = css.indexOf('.lv-badge{');
  ok(i >= 0, '找不到 .lv-badge 基类');
  const rule = css.slice(i, css.indexOf('}', i));
  has(rule, 'flex:0 0 auto');
  has(rule, 'white-space:nowrap');
});

t('类别文字只认 LEAVE_TYPES，不另写一份中文映射', () => {
  const fn = leaveListFn();
  has(fn, 'LEAVE_TYPES[lvKey]');
  ok(!/病假'|事假'|公假'/.test(fn.replace(/\/\/[^\n]*/g, '')), '弹窗里不该再硬写一份「病假/事假/公假」字面');
});

t('无 type 的老记录落「未分类」，不硬猜成病假', () => {
  const fn = leaveListFn();
  has(fn, "l.type === 'sick' || l.type === 'personal' || l.type === 'official'", '三值白名单缺失');
  has(fn, "'未分类'");
  has(fn, 'lv-badge ' + "' + (lvKey || 'none')", 'none 兜底丢了');
});

t('每行都输出 .lv-badge，且按类型给 class', () => {
  const fn = leaveListFn();
  has(fn, 'class="lv-row"');
  has(fn, 'lvBadge');
  has(fn, 'class="lv-spacer"');
});

t('行布局走类而非内联（媒体查询才盖得住）', () => {
  const fn = leaveListFn();
  has(fn, 'class="lv-card"');
  notHas(fn, 'padding:20px 24px', '卡片 padding 又塞回内联了');
  notHas(fn, 'display:flex;align-items:center;gap:8px;padding:8px 0;border-bottom', '行样式又塞回内联了');
});

t('姓名 / 日期 / 已超时 三处 nowrap + 不缩（防窄屏竖排）', () => {
  const css = styleBlock();
  ['.lv-name{', '.lv-date{', '.lv-expired{'].forEach(sel => {
    const i = css.indexOf(sel);
    ok(i >= 0, '缺 ' + sel);
    const rule = css.slice(i, css.indexOf('}', i));
    has(rule, 'white-space:nowrap', sel + ' 缺 nowrap');
    has(rule, 'flex:0 0 auto', sel + ' 缺 flex:0 0 auto');
  });
});

t('原因可截断，不能顶出右侧标签', () => {
  const css = styleBlock();
  const i = css.indexOf('.lv-reason{');
  ok(i >= 0, '缺 .lv-reason');
  const rule = css.slice(i, css.indexOf('}', i));
  has(rule, 'text-overflow:ellipsis');
  has(rule, 'min-width:0');
  has(rule, 'max-width:140px');
});

t('窄屏媒体查询在（收 padding / gap / 日期字号）', () => {
  const css = styleBlock();
  const i = css.indexOf('@media (max-width:520px){');
  ok(i >= 0, '缺窄屏断点');
  const blk = css.slice(i, css.indexOf('}\n}', i) + 2);
  has(blk, '.lv-card{padding:16px 14px}');
  has(blk, '.lv-row{gap:6px}');
});

t('「已超时」改用 --danger，不再裸写 #B42318', () => {
  const fn = leaveListFn();
  has(fn, 'class="lv-expired"');
  notHas(fn, '#B42318', '弹窗里不该再留裸 hex');
});

t('弹窗入口仍是 stat-card 那一个，没换 id', () => {
  has(html, 'onclick="showTodayLeaveList()"');
  has(html, "modal.id = 'leaveListModal'");
});

console.log('\n' + (fail === 0 ? '✅ PASS' : '❌ FAIL') + ' — ' + pass + ' passed, ' + fail + ' failed\n');
process.exit(fail === 0 ? 0 : 1);
