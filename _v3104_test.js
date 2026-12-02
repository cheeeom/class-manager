// [版本无关化 v1] 当版版本号从 sw.js 的 CACHE_NAME 反推；跟版时本文件无需改动。
/* 回归：默认班委卡片也能删除（老师自己决定要哪些班委）
   ── 起因（老板原话）──
   「默认班委模块中 默认班委卡片要能像自定义班委卡片一样有删除按钮。让用户自行决定需要哪些班委。」
   ── 本测试钉住的契约 ──
   ① 卡片上的「✕ 删除」不再按 cfg.builtin 条件渲染 —— 8 个默认岗一视同仁
   ② 删默认岗**只写墓碑**（state.committeePos 同 key 盖 hidden:true），绝不从 committeeConfig 里真删：
      COMMITTEE_POSITION_TAGS / DEFAULT_COMMITTEE / CM_COLLAB_KEYS 全以常设 key 为基准，
      掏掉一项会连带断掉学生岗位标签体系与班委入口
   ③ 删除时必须同时清 state.committee[key]，否则墓碑一恢复就冒出幽灵任命
   ④ 恢复必须是「翻旗子 hidden:false」而不是删条目：常设岗删条目等于没删（常量还在），
      自定义岗删条目就永远找不回来 —— 两种岗只有翻旗子这一条路对得上
   ⑤ 恢复入口不占卡片位，只在网格末尾出一条汇总提示（老板要的是「真的看不见它」）
   ⑥ 删到「班长/副班长/纪律委员」时 confirm 必须警告：那三个是可进班委协作的岗位

   运行：node _v3104_test.js */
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

function braceFn(name) {
  const i = html.indexOf('function ' + name + '(');
  if (i < 0) throw new Error('未找到函数 ' + name);
  let depth = 0, began = false, out = '';
  for (let k = i; k < html.length; k++) {
    const ch = html[k];
    out += ch;
    if (ch === '{') { depth++; began = true; }
    else if (ch === '}') { depth--; if (began && depth === 0) break; }
  }
  return out;
}
// 抽 committeeConfig 数组字面量
function cfgArrSrc() {
  const i = html.indexOf('const committeeConfig = [');
  const j = html.indexOf('];', i);
  return html.slice(i, j + 2);
}

console.log('\n【班委：默认卡片可删 + 可恢复】');

const renderSrc = braceFn('renderCommittee');
const delSrc = braceFn('deleteCommitteePos');
const hiddenSrc = braceFn('committeeHiddenPositions');
const restoreSrc = braceFn('restoreCommitteePos');
const panelSrc = braceFn('openCommitteeRestorePanel');

t('卡片上的删除按钮不再受 builtin 限制', () => {
  const idx = renderSrc.indexOf('deleteCommitteePos(');
  ok(idx > 0, '渲染里找不到删除入口');
  const seg = renderSrc.slice(Math.max(0, idx - 70), idx);
  notHas(seg, 'builtin', '删除按钮前面不该再有 builtin 条件（那就是「默认岗不给删」）');
  const n = (renderSrc.match(/deleteCommitteePos\(/g) || []).length;
  eq(n, 1, '每张卡都有一个删除入口');
});

t('删除默认岗走墓碑，不从常量里真删', () => {
  ok(/hidden\s*:\s*true/.test(delSrc), '没有写 hidden:true 墓碑');
  ok(!/committeeConfig\s*\.\s*(splice|pop|shift)\s*\(/.test(delSrc), '竟从 committeeConfig 里真删');
  notHas(delSrc, '不能删除', '旧的「常设岗不能删」拒绝分支应已移除');
});

t('删除时同步解除在任记录（防幽灵任命）', () => {
  has(delSrc, 'state.committee[key] = null');
  has(delSrc, 'syncCommitteeTags()');
});

t('墓碑把 builtin 派生字段剔掉（别随云同步漂）', () => {
  has(delSrc, 'delete tomb.builtin');
});

t('恢复是翻旗子，不是删条目', () => {
  has(restoreSrc, 'hidden:false');
  notHas(restoreSrc, 'filter(c=>c.key!==key)', '恢复不该把条目过滤掉');
});

t('删到可进班委协作的三个岗会警告', () => {
  has(delSrc, 'CM_COLLAB_KEYS.indexOf(key) >= 0');
  has(delSrc, '班委协作');
});

t('恢复入口只在有被删岗位时出现，且不占卡片位', () => {
  has(renderSrc, 'committeeHiddenPositions()');
  has(renderSrc, 'cc-restore-bar');
  const css = html.slice(html.indexOf('.cc-restore-bar{'), html.indexOf('.cc-restore-row{'));
  has(css, 'grid-column:1/-1', '恢复条要横跨整行，否则会被 auto-fit 塞进 220px 格子里');
});

t('恢复面板存在，key 走 escapeAttr 进 onclick', () => {
  has(panelSrc, 'cmRestorePanel');
  has(panelSrc, 'restoreCommitteePos(');
  has(panelSrc, "escapeAttr(p.key)");
  notHas(panelSrc, "escapeHtml(p.key)", 'key 进 JS 字符串参数不该用 escapeHtml');
});

t('committeeHiddenPositions 能认出常设岗与协作岗', () => {
  has(hiddenSrc, 'committeeConfig.filter(b=>b.key===c.key)');
  has(hiddenSrc, "builtin: !!base");
  has(hiddenSrc, 'CM_COLLAB_KEYS.indexOf(c.key) >= 0');
});

// ---- 行为级：沙箱里真跑一遍「删→藏→恢复」 ----
const CFG = cfgArrSrc();
const COLLAB = "const CM_COLLAB_KEYS = ['banzhang','fubanzhang','jilv'];";

function sandbox(positions) {
  const st = { committeePos: positions, committee: {}, students: [] };
  const src = CFG + '\n' + COLLAB + '\n' + hiddenSrc + '\n' + restoreSrc + '\n'
    + 'return { committeeAllPositions: function(){'
    + '  var extra = state.committeePos || [];'
    + '  var bk = {}; committeeConfig.forEach(function(c){ bk[c.key] = 1; });'
    + '  var map = {}, order = [];'
    + '  committeeConfig.concat(extra).forEach(function(c){'
    + '    if(!c || !c.key) return; if(!map[c.key]) order.push(c.key);'
    + '    map[c.key] = Object.assign({}, map[c.key] || {}, c); });'
    + '  return order.map(function(k){ return bk[k] ? Object.assign({}, map[k], {builtin:true}) : map[k]; })'
    + '    .filter(function(c){ return !c.hidden; });'
    + '}, committeeHiddenPositions: committeeHiddenPositions, restoreCommitteePos: restoreCommitteePos };';
  return {
    st: st,
    api: new Function('state', 'syncCommitteeTags', 'saveData', 'renderCommittee', 'showToast', src)(st, function(){}, function(){}, function(){}, function(){})
  };
}

t('8 岗齐全时隐藏列表为空', () => {
  const sb = sandbox([]);
  eq(sb.api.committeeHiddenPositions().length, 0, '没有墓碑就不该有恢复条');
  eq(sb.api.committeeAllPositions().length, 8, '默认仍是 8 岗');
});

t('删掉体育委员 → 只剩 7 岗，且能列出墓碑', () => {
  const sb = sandbox([{ key: 'tiyu', title: '体育委员', tag: '体育委员', count: '1人', desc: '带操', color: 'orange', hidden: true }]);
  const keys = sb.api.committeeAllPositions().map(c => c.key);
  eq(keys.indexOf('tiyu'), -1, '被删的岗位不该再渲染');
  eq(keys.length, 7, '过滤后 7 岗');
  const hidden = sb.api.committeeHiddenPositions();
  eq(hidden.length, 1, '墓碑只该有一条');
  eq(hidden[0].title, '体育委员');
  eq(hidden[0].builtin, true, '要认出它是默认岗');
  eq(hidden[0].canCollab, false, '体育委员不是协作岗');
});

t('删掉纪律委员 → 标记为可进班委协作', () => {
  const sb = sandbox([{ key: 'jilv', title: '纪律委员', tag: '纪律委员', count: '1人', desc: '考勤', color: 'red', hidden: true }]);
  const hidden = sb.api.committeeHiddenPositions();
  eq(hidden[0].canCollab, true, '纪律委员必须标 canCollab');
});

t('恢复后回到 8 岗，条目变成 hidden:false 而不是消失', () => {
  const sb = sandbox([{ key: 'tiyu', title: '体育委员', tag: '体育委员', count: '1人', desc: '带操', color: 'orange', hidden: true }]);
  const ret = sb.api.restoreCommitteePos('tiyu');
  eq(ret, true, '恢复应返回 true');
  eq(sb.api.committeeAllPositions().length, 8, '恢复后回到 8 岗');
  const entry = (sb.st.committeePos || []).filter(c => c.key === 'tiyu')[0];
  ok(!!entry, '条目应仍在 state.committeePos 里');
  eq(entry.hidden, false, '墓碑应被翻成 hidden:false');
  eq(sb.api.committeeHiddenPositions().length, 0, '恢复后隐藏列表清空');
});

t('恢复一个不存在的 key 返回 false，不改数据', () => {
  const sb = sandbox([{ key: 'tiyu', hidden: true }]);
  const before = JSON.stringify(sb.st.committeePos);
  eq(sb.api.restoreCommitteePos('nope'), false);
  eq(JSON.stringify(sb.st.committeePos), before, '数据不该被动过');
});

t('自定义岗删了也能恢复（墓碑里存着它的职位名）', () => {
  const sb = sandbox([{ key: 'pos1', title: '电教委员', tag: '电教委员', count: '1人', desc: '管电脑', color: 'teal', hidden: true }]);
  const hidden = sb.api.committeeHiddenPositions();
  eq(hidden[0].title, '电教委员');
  eq(hidden[0].builtin, false, '自定义岗不该被当成默认岗');
  sb.api.restoreCommitteePos('pos1');
  const all = sb.api.committeeAllPositions();
  eq(all.length, 9, '恢复后 8 + 1');
  eq(all[8].title, '电教委员', '自定义岗排在常设岗之后');
});

t('committeeConfig 常量始终 8 条（删岗位不动常量）', () => {
  const m = CFG.match(/key:'/g) || [];
  eq(m.length, 8, '常量条数被改了');
});

console.log('\n' + (fail === 0 ? '✅ PASS' : '❌ FAIL') + ' — ' + pass + ' passed, ' + fail + ' failed\n');
process.exit(fail === 0 ? 0 : 1);
