// [版本无关化 v1] 当版版本号从 sw.js 的 CACHE_NAME 反推；跟版时本文件无需改动。
/* v3.10.0 回归：加减分卡片选人「浮层不收起」+「已选被清空」
   ── 起因（老板原话）──
   「选择了一人后，现在还是持续出现候选人名，看不见选择上没有，必须点击其他地方关闭
     候选栏才能看见，然后继续选择。有时候会出现批量选择好人名后，点选原因时突然已选择的
     全部清空。」
   ── 根因（三处代码互相打架，实测证据见记忆库 2026-11-30 那篇）──
   ① keepOpen:true —— v2.14.0 为「连续点选」让下拉选完不收起。
   ② 同一个点击里隐藏 + 显示各跑一次：selectCreditStudent 里 hideCreditStudentList()，
      紧接着 onPick 又 filterCreditStudents()（内部 dd.style.display=''）⇒ 又竖起来。
   ③ 选中后清空输入框 ⇒ 重画时按空词渲染 ⇒ 从「3 行匹配」膨胀成「全班 20 行 / 200px 高」，
      整块盖住已选区、原因菜单、预览。
   ④ 为什么「点原因却清空已选」：下拉是 z-index:9999 的绝对定位浮层，且 mousedown 早于 blur
      ⇒ 手指落下那一刻已经在学生行上 toggle 取消了一次，onblur 的 200ms 延迟根本来不及拦。
      实测：连点 4 个大类，4 次全部命中学生行，已选人数在 3↔4 之间来回跳。
   ── 本测试钉住的契约 ──
   ① 组件层不再有 keepOpen 分支：选中后无条件收起（即使 onPick 内部重画也以收起收场）
   ② 组件层 hideOnEmpty：空查询不弹全班
   ③ 点组件外部立即收起（捕获阶段，不依赖 blur 的 200ms）
   ④ 学分 / 处分两个批量站点：都开 hideOnEmpty，onPick 只登记不重画
   ⑤ show*StudentList 不再强行 display=''（是否展开由查询词决定）
   ⑥ 下拉限高 160px；已选区「已选（N 人）」主色加粗
   ⑦ 请假（单选）不受影响：仍是选中即收起、无 hideOnEmpty
   ⑧ 版本四处同源；速览只留当版条目

   运行：node _v3100_test.js */
const fs = require('fs');
const html = fs.readFileSync('index.html', 'utf8').replace(/\r\n/g, '\n');
const sw = fs.readFileSync('sw.js', 'utf8').replace(/\r\n/g, '\n');
const mani = fs.readFileSync('manifest.json', 'utf8').replace(/\r\n/g, '\n');
const cmgx = fs.readFileSync('cmgx.js', 'utf8').replace(/\r\n/g, '\n');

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

/* 取函数体：从 `function name(` 到下一个顶格 `\nfunction ` */
function fnBody(name) {
  const i = html.indexOf('function ' + name + '(');
  if (i < 0) throw new Error('找不到函数 ' + name);
  const j = html.indexOf('\nfunction ', i + 10);
  return html.slice(i, j < 0 ? html.length : j);
}

console.log('\n=== ① 组件层：选中即收起 ===');
t('keepOpen 选项已彻底下线（注释里可以讲历史，代码里不许再有分支）', () => {
  notHas(html, 'if(!opts.keepOpen)', '组件里不应再有 keepOpen 分支');
  notHas(html, 'keepOpen: true', '调用点不应再传 keepOpen');
});
t('选中后无条件收起（即使 onPick 内部重画也以收起收场）', () => {
  const b = fnBody('studentSuggestDropdown');
  has(b, "dd.style.display = 'none';", '选中后必须收起');
  ok(!/if\(!opts\.keepOpen\)\s*dd\.style\.display/.test(b), '收起不能带条件');
  // 收起语句必须在 opts.onPick(s) 之后（先回调、再收起，才能压住回调里的重画）
  ok(b.indexOf('opts.onPick(s)') < b.lastIndexOf("dd.style.display = 'none';"),
    '收起必须写在 onPick 之后，否则回调里的重画会把浮层重新竖起');
});

console.log('\n=== ② 组件层：空查询不弹全班 ===');
t('组件认识 hideOnEmpty 且先于渲染返回', () => {
  const b = fnBody('studentSuggestDropdown');
  has(b, 'opts.hideOnEmpty', '组件需识别 hideOnEmpty');
  ok(b.indexOf('opts.hideOnEmpty') < b.indexOf('matchStudentsByName(opts.pool'),
    'hideOnEmpty 判断必须早于名单构建（空词才不会被渲染成全班）');
  has(b, "dd.innerHTML = ''", '收起时应清掉残留行，免得下次闪现旧名单');
});

console.log('\n=== ③ 点外部立即收起 ===');
t('存在 bindDropdownOutsideClose，且用捕获阶段', () => {
  has(html, 'function bindDropdownOutsideClose()', '缺函数');
  const b = fnBody('bindDropdownOutsideClose');
  has(b, "}, true);", '必须用捕获阶段（早于页面上的点击处理）');
  has(b, "closest('.search-select-dropdown')", '点浮层内部要放行，交给行自己的 handler');
  has(b, 'window._cmDdOutsideBound', '只绑一次，避免每个调用点重复注册');
});
t('组件入口会调用它', () => {
  has(fnBody('studentSuggestDropdown'), 'bindDropdownOutsideClose();');
});

console.log('\n=== ④ 学分批量 ===');
t('credit：hideOnEmpty + onPick 只登记不重画', () => {
  const b = fnBody('filterCreditStudents');
  has(b, 'hideOnEmpty: true', '空输入必须不弹全班');
  has(b, 'onPick: function(s){ selectCreditStudent(String(s.id), s.name); }', 'onPick 应只登记选中');
  ok(!/onPick[\s\S]*?filterCreditStudents\(\);/.test(b), 'onPick 不得重画下拉');
});
t('credit：showCreditStudentList 不再强行展开', () => {
  const b = fnBody('showCreditStudentList');
  ok(!/dd\.style\.display\s*=\s*''/.test(b), '是否展开应由查询词决定（空词=不展开）');
  has(b, 'filterCreditStudents();', '仍要走统一渲染入口');
});

console.log('\n=== ⑤ 处分批量（同口径） ===');
t('punish：hideOnEmpty + onPick 只登记不重画', () => {
  const b = fnBody('filterPunishStudents');
  has(b, 'hideOnEmpty: true', '空输入必须不弹全班');
  has(b, "inp.value = punishPreviewText()", '有选中必显名（铁律保留）');
  ok(!/onPick[\s\S]*?\n\s*filterPunishStudents\(\)/.test(b), 'onPick 不得重画下拉');
});
t('punish：showPunishStudentList 不再强行展开', () => {
  const b = fnBody('showPunishStudentList');
  ok(!/dd\.style\.display\s*=\s*''/.test(b), '是否展开应由查询词决定');
  has(b, 'filterPunishStudents();');
});

console.log('\n=== ⑥ 视觉：限高 + 已选主色 ===');
t('下拉限高 160px', () => {
  has(html, '.search-select-dropdown{position:absolute;top:100%;left:0;right:0;max-height:160px;', '限高应改为 160px');
  notHas(html, 'max-height:200px;overflow-y:auto;background:var(--card-bg) !important', '旧的 200px 限高应已改掉');
});
t('「已选（N 人）」主色加粗', () => {
  has(html, '.credit-sel-head>span:first-child{color:var(--primary);font-weight:700;font-size:13px}', '标题行未改主色加粗');
  has(html, '.credit-sel-head b{color:var(--primary);font-size:15px;font-weight:800}', '计数未改主色加粗');
});
t('处分 chips 的「已选 N 人」同口径主色加粗', () => {
  has(html, 'align-self:center">已选 \' + _punishSelectedIds.length + \' 人</span>', '计数仍在');
  has(html, 'font-weight:700;color:var(--primary);align-self:center', '处分计数未改主色加粗');
});

console.log('\n=== ⑦ 请假（单选）不受影响 ===');
t('leave 仍不带 hideOnEmpty（单选场景保留空词列全班）', () => {
  const b = fnBody('filterLeaveStudents');
  notHas(b, 'hideOnEmpty', '请假是单选，改动不涉及它');
  has(b, 'onPick: function(s){ selectLeaveStudent(s.id, s.name); }', '请假选中即收起保持原样');
});

console.log('\n=== ⑧ 版本同源 + 速览 ===');
t('四处版本一致（CACHE_NAME / 登录页 / 侧栏 / manifest）', () => {
  has(html, '<div class="login-version">' + VER + '</div>', '登录页版号');
  has(html, '<div class="sidebar-footer">' + VER + ' · 班主任工作台</div>', '侧栏版号');
  has(mani, '?v=' + VER.slice(1), 'manifest 图标版本');
  has(cmgx, '（' + VER + '）', 'cmgx 头注释');
});
t('速览标题是当版', () => has(html, '近版更新速览（' + VER + '）'));
t('速览只留当版条目（无 v3.9.x 旧条目）', () => {
  const i = html.indexOf('近版更新速览（' + VER + '）');
  ok(i > 0, '找不到速览区块');
  const body = html.slice(i, html.indexOf('</div>', html.indexOf('</div>', i) + 6) + 6);
  const stale = (body.match(/（v3\.9\.\d+）/g) || []);
  ok(stale.length === 0, '速览里残留旧版条目：' + stale.join('、'));
});
/* v3.10.2 改为版本无关：这条原本断言「当版条目要讲选人优化」，等于把 v3.10.0 的
   当版内容写死进断言 —— 每换一版必红，正是「当版号进断言」的病根。
   速览块的完整契约（标题跟版 / 只留当版号 / 1-3 条 / 历史条目清理 / 默认收起）
   已由 _v3932 六条守卫全面接管；这里只守住「每条都是实质描述，不能只写标题糊弄」。 */
t('速览当版条目是实质描述（不是空壳标题）', () => {
  const i = html.indexOf('近版更新速览（' + VER + '）');
  ok(i > 0, '找不到速览区块');
  const seg = html.slice(i, i + 4000);
  /* v3.15.1：版号统一放在标题（每条都标一遍太啰嗦，老板要的是精简），
     这里守「1-3 条 + 每条是实质描述」，条目身上不再要求带当版号。 */
  const bodies = seg.split('<br>').map((x) => x.trim()).filter((x) => x.indexOf('· ') === 0);
  ok(bodies.length >= 1, '速览里没有条目');
  ok(bodies.length <= 3, '速览条目超过 3 条（老板只要当版，实际 ' + bodies.length + ' 条）');
  bodies.forEach((b) => {
    const txt = b.replace(/<[^>]+>/g, '').replace(/^·\s*/, '').trim();
    ok(txt.length >= 25, '有条目正文过短（' + txt.length + ' 字，像个空壳标题）：' + txt.slice(0, 20));
  });
});

console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
process.exit(fail ? 1 : 0);
