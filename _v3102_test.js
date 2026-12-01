// [版本无关化 v1] 当版版本号从 sw.js 的 CACHE_NAME 反推；跟版时本文件无需改动。
/* v3.10.2 回归：评语助手与学期报告评语彻底打通
   ── 起因（老板原话）──
   「评语助手那里 点击学生左侧选择框没有同步打勾 其次右侧点击评语候选 没有任何反应
     学期报告那里学生的评语栏也没有同步更新 而是空白框 需要选填
     这个逻辑和评语助手功能需要打通并彻底优化一下」
   ── 三个症状的真实成因 ──
   ① 左栏根本不是一个复选框，是 ⬜/✅/✏️ 三个 emoji 在表达「写没写」。
      选中行底色变成 primary 后，⬜ 在深底上就是一块白方块 —— 用户以为点坏了。
   ② 候选区把 72+8 条素材全铺在编辑框上方，编辑框被挤到看不见的地方；
      点一下素材，内容进了编辑框，但用户在视野里找不到任何变化，体感就是「没反应」。
      另外 data-text 错用了 escapeAttr（那个函数会删掉所有中文标点），
      真插进去的是一串没有标点的连体字。
   ③ 学期报告面板读的是 c.t，而评语助手存的是 c.text —— 永远读到 undefined，所以是空白框。
      更糟：生成报告时写 {t, at} 整条覆盖，把评语助手的 {text, semester, updatedAt} 冲掉；
      而且只写 localStorage、不写 state、不 saveData，两边根本是两套数据。

   ── 本测试钉住的契约 ──
   ① 左栏行首是 CSS 圆点 .cmt-dot，选中行白底对勾；状态点靠 class（done/draft）表达写没写
   ② 编辑框在候选之上（.cmt-editor 排在 .cmt-pool 之前），素材区自己滚动
   ③ 评语正文进 data-text 必须走 escapeHtml，不许再走 escapeAttr
   ④ cmtTextOf 同时认 text 与 t；cmtWrite 只写 {text, semester, updatedAt}
   ⑤ cmgx.js 不再出现 c.t 读取、不再写 {t, at}、生成报告走 cmReportCmtSet（含 saveData）
   ⑥ 切学生 / 切页签 / 改选学生都会先落库，草稿不会白写
   ⑦ 素材库那条「单元素数组」脏数据会被 cmtRepairSnippets 自动修好

   运行：node _v3102_test.js */
const fs = require('fs');
const html = fs.readFileSync('index.html', 'utf8').replace(/\r\n/g, '\n');
const sw = fs.readFileSync('sw.js', 'utf8').replace(/\r\n/g, '\n');
const gx = fs.readFileSync('cmgx.js', 'utf8').replace(/\r\n/g, '\n');

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log('  ✅', name); }
  catch (e) { fail++; console.log('  ❌', name, '— ' + e.message); }
}
function ok(v, msg) { if (!v) throw new Error(msg || '断言失败'); }
function has(a, b, msg) { if (String(a).indexOf(b) < 0) throw new Error((msg || '') + '缺少 ' + JSON.stringify(b)); }
function notHas(a, b, msg) { if (String(a).indexOf(b) >= 0) throw new Error((msg || '') + '不应出现 ' + JSON.stringify(b)); }

const VM = sw.match(/CACHE_NAME\s*=\s*'class-manager-(v[\d.]+)'/);
if (!VM) throw new Error('无法从 sw.js 反推版本号');
const VER = VM[1];

function fnBody(name) {
  const i = html.indexOf('function ' + name + '(');
  if (i < 0) throw new Error('找不到函数 ' + name);
  const j = html.indexOf('\nfunction ', i + 10);
  return html.slice(i, j < 0 ? html.length : j);
}

console.log('\n== 一、左栏「打勾」是这个界面自己的事 ==');
t('左栏行首是 .cmt-dot 圆点，不再用 ⬜/✅ emoji 表达选中', () => {
  const b = fnBody('cmtListHtml');
  has(b, 'cmt-dot');
  notHas(b, "'⬜'", '左栏');
  notHas(b, "'✅'", '左栏');
});
t('状态点用 done / draft 两个 class 区分写没写', () => {
  const b = fnBody('cmtListHtml');
  has(b, "'done'"); has(b, "'draft'");
});
t('草稿态用「…」而不是又一个对勾（否则和已写分不清）', () => {
  has(fnBody('cmtListHtml'), "dot === 'draft' ? '…'");
});
t('选中行的对勾靠 CSS 反白（.cmt-row.on .cmt-dot）', () => {
  has(html, '.cmt-row.on .cmt-dot{background:#fff;border-color:#fff/*肤免*/;color:var(--primary)}');
});
t('左栏有搜索框与全部/未写/已写三档筛选', () => {
  has(html, 'id="cmtSearch"');
  has(html, "['all','全部'],['todo','未写'],['done','已写']");
});

console.log('\n== 二、右侧候选点得动、也看得见 ==');
t('编辑框排在候选素材之前（.cmt-editor 先于 .cmt-pool 入 DOM）', () => {
  const b = fnBody('cmtMainHtml');
  const iEditor = b.indexOf('cmt-editor');
  const iPool = b.indexOf('cmtPoolHtml');
  ok(iEditor > 0, '找不到 cmt-editor');
  ok(iPool > iEditor, '素材区排在了编辑框前面，用户点完看不到变化');
});
t('素材区自带滚动，不再把编辑框顶出屏幕', () => {
  has(html, '.cmt-pool-list{max-height:250px;overflow-y:auto');
});
t('编辑框 sticky 置顶', () => {
  has(html, '.cmt-editor{position:sticky;top:0');
});
t('点素材追加到末尾并用「；」分隔', () => {
  const b = fnBody('commentAppendSnippet');
  has(b, "cur + sep + text");
  has(b, "/[；;。.!？!?，,、]$/");
});
t('插入后给编辑框闪一下边框（否则用户不知道点中了）', () => {
  has(fnBody('commentAppendSnippet'), "classList.add('flash')");
});
t('评语正文进 data-text 走 escapeHtml，不许走 escapeAttr', () => {
  const b = fnBody('cmtMainHtml') + fnBody('cmtPoolHtml');
  const uses = b.match(/data-text="' \+ ([A-Za-z]+)\(/g) || [];
  ok(uses.length >= 2, 'data-text 赋值点少于 2 处：' + uses.length);
  uses.forEach(u => {
    ok(u.indexOf('escapeAttr') < 0, '又用 escapeAttr 写 data-text 了：' + u);
  });
  notHas(fnBody('commentAppendSnippet'), 'escapeAttr', '追加函数');
});

console.log('\n== 三、数据口径统一（评语助手 / 学期报告 / 导出 同一份） ==');
t('cmtTextOf 同时认 text 与 t', () => {
  has(fnBody('cmtTextOf'), 'c.text || c.t');
});
t('cmtWrite 只写 {text, semester, updatedAt}', () => {
  const b = fnBody('cmtWrite');
  has(b, 'text: txt');
  has(b, 'semester:');
  has(b, 'updatedAt: Date.now()');
  ok(!/[{,]\s*t:\s*txt/.test(b), 'cmtWrite 里还在写 t 字段');
  has(b, 'saveData()');
});
t('空内容写入 = 删记录，不留空壳', () => {
  has(fnBody('cmtWrite'), 'delete state.comments[id]');
});
t('cmtSame 用字符串比较（云端回来的 id 可能是字符串）', () => {
  has(fnBody('cmtSame'), 'String(a) === String(b)');
});
t('导出三通道都改走 cmtTextOf', () => {
  const a = fnBody('renderCommentExport');
  const b = fnBody('commentExportPlain');
  const c = fnBody('commentExportCsv');
  [['导出页', a], ['TXT', b], ['CSV', c]].forEach(p => has(p[1], 'cmtTextOf', p[0] + ' '));
});

console.log('\n== 四、学期报告与评语助手打通（cmgx.js） ==');
t('读评语走 cmReportCmtGet（认 text 也认 t）', () => {
  has(gx, 'function cmReportCmtGet(');
  has(gx, 'c.text || c.t');
});
t('写评语走 cmReportCmtSet，且会 saveData', () => {
  const i = gx.indexOf('function cmReportCmtSet(');
  ok(i > 0, '找不到 cmReportCmtSet');
  const seg = gx.slice(i, i + 900);
  has(seg, 'text: t');
  has(seg, 'saveData');
  notHas(seg, 't: txt', 'cmReportCmtSet');
});
t('不再整条覆盖成 {t, at}', () => {
  notHas(gx, '{ t: cmtBox.value.trim(), at: Date.now() }');
  notHas(gx, 'cmts[');
});
t('生成报告前不再自行写 localStorage 台账', () => {
  notHas(gx, 'lsSet(CM_RPT_LS_CMT, JSON.stringify(cmts))');
});
t('选择学生的 id 比较按字符串（select.value 永远是字符串）', () => {
  const n = (gx.match(/String\(s\.id\) === String\(sel\.value\)/g) || []).length;
  ok(n >= 2, '个人报告与 PDF 两条分支都应归一化，实际 ' + n + ' 处');
  notHas(gx, 'Number(sel.value)');
});
t('切人落库用的是「正在编辑的 id」，不是当下的 sel.value', () => {
  has(gx, 'var cmtCurId = null;');
  const i = gx.indexOf('function cmtFlush()');
  ok(i > 0, '找不到 cmtFlush');
  const seg = gx.slice(i, i + 320);
  has(seg, 'cmReportCmtSet(cmtCurId, cur)');
  notHas(seg, 'cmReportCmtSet(sel.value', '切人落库');
});
t('边打字边自动保存（防抖）', () => {
  has(gx, 'cmtSaveT = setTimeout(');
  has(gx, '}, 600);');
});

console.log('\n== 五、切走不丢草稿 ==');
t('切学生前先落库，并把结果告诉用户', () => {
  const b = fnBody('commentSelectStudent');
  has(b, 'cmtFlushCurrent()');
  has(b, '自动存为草稿');
});
t('离开「写评语」页签前先落库', () => {
  const b = fnBody('commentSwitchTab');
  has(b, "if(tab !== 'write'");
  has(b, 'cmtFlushCurrent');
});
t('边写边存草稿，但全删空不自动删记录', () => {
  const b = fnBody('cmtAutoDraft');
  has(b, 'if(!txt) return');
  has(b, 'cmtSame(_cpSid, id)');
  has(b, 'cmtWrite(id, txt)');
});
t('编辑框 oninput 同时更新字数与草稿', () => {
  has(html, 'oninput="cmtUpdateCount();cmtAutoDraft()"');
});

console.log('\n== 六、素材库脏数据自愈 ==');
t('那条单元素数组（cat 塞整句、text 是 undefined）已修', () => {
  notHas(html, "'相信以你的能力，一定能在高考中取得理想成绩'.replace(/高考/g,'')");
  has(html, "['期望鼓励','相信以你的能力，一定能在今后取得理想成绩");
});
t('老库里已存在的脏条目会被就地修复', () => {
  has(html, 'function cmtRepairSnippets(');
  const b = fnBody('cmtRepairSnippets');
  has(b, 'if(sn && !sn.text)');
  has(b, "sn.cat = '期望鼓励'");
  has(html, 'cmtRepairSnippets(); return;');
});

console.log('\n== 七、结构完整性 ==');
t('新增函数都在全局作用域（inline onclick 能调到）', () => {
  ['cmtSame', 'cmtTextOf', 'cmtWrite', 'cmtListHtml', 'cmtMainHtml', 'cmtPoolHtml',
   'cmtUpdateCount', 'cmtOnSearch', 'cmtSetFilter', 'cmtPickCat', 'cmtFlushCurrent',
   'cmtStep', 'cmtClear', 'cmtAutoDraft', 'cmtRepairSnippets', 'renderCommentWrite'].forEach(n => {
    has(html, '\nfunction ' + n + '(', n + ' ');
  });
});
t('窄屏下左栏折到上方、名单横排', () => {
  has(html, '@media (max-width:820px){');
  has(html, '.cmt-shell{flex-direction:column}');
});
t('「保存并下一个」跳过已写满 30 字的', () => {
  const b = fnBody('commentSave');
  has(b, 'cmtDoneOf(studs[j].id)');
});
t('旧的 renderCommentWrite 单栏实现彻底下线（不再有手写 max-height:72vh 的左栏）', () => {
  notHas(html, 'max-height:72vh;border-right:1px solid var(--border);padding-right:12px');
});

console.log('\n────────────────────────');
console.log(`  ${pass} 通过 / ${fail} 失败   （当版 ${VER}）`);
console.log('────────────────────────\n');
if (fail) process.exit(1);
