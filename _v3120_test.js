// [版本无关化 v1] 当版版本号从 sw.js 的 CACHE_NAME 反推；跟版时本文件无需改动。
/* 回归：v3.12.0 学习小组（座次页第二视图）
   设计取舍（每一句都对应一条断言，改实现前先读它）：
   1. **独立结构性表 + 独立版本戳 groupsAt**。绝不挂进 state.seating 借 seatingAt ——
      挪一个座位就换戳，会把老师刚调好的组判成旧数据；v3.10.5 的血案是「版本戳不许借别人的」。
   2. **一人只归一组**：换组 / 移出 / 导入 / 合并后，旧组里不许留残影（normGroups 统一去重）。
   3. **按座位分组读的是座次表本身**（行优先＝从前往后、每排从左到右），不是另存一份顺序，
      否则两处会漂移；未入座学生按学号排在后面。
   4. **每组人数走 state.groups.size**，不写死 4；改人数只影响下一次生成，不动已有分组。
   5. 触屏优先：点名字选中 → 再点另一个名字＝互换；不依赖拖拽（触屏拖拽在座次页已经很难用）。
   运行：node _v3120_test.js */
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
    else if (ch === '}') { depth--; if (began && depth === 0) return out; }
  }
  throw new Error('函数未闭合 ' + name);
}
const schemaSrc = html.slice(html.indexOf('const STATE_SCHEMA = ['), html.indexOf('// 云端 data.json 同步字段白名单'));
const loadSrc = braceFn('loadData');
const engSrc = html.slice(html.indexOf('function msStudents('), html.indexOf('/* MERGE_ENGINE_END */'));

/* ---------------- ① 数据与同步：独立表 + 独立戳 ---------------- */
console.log('\n【① 独立结构性表 + 独立版本戳】');

t('state.groups 与 state.groupsAt 都在 STATE_SCHEMA 且必须上云（cfs:1）', () => {
  has(schemaSrc, "{ key:'groups', def:function(){ return defaultGroups(); }, cfs:1, ms:'groups' }", 'groups 未按 ms:groups 注册');
  has(schemaSrc, "{ key:'groupsAt', def:0, cfs:1, ms:'tsNewer' }", 'groupsAt 未按 tsNewer 注册');
});

t('groupsAt 是独立戳：绝不借用 seatingAt / dutyAt（v3.10.5 血案）', () => {
  const stamp = braceFn('stampStructural');
  has(stamp, 'state.groupsAt = bump(state.groupsAt)', '没有 groups 自己的打戳分支');
  notHas(stamp, 'fp.groups !== _structFp.groups){ state.seatingAt', '不许把 groups 的变化记到 seatingAt 上');
  const fp = braceFn('structFpOf');
  has(fp, 'groups: JSON.stringify(state.groups || {})', '内容指纹里没有 groups ⇒ 改了组也不会换戳');
});

t('loadData 读回 groups + groupsAt，老数据戳兜 0（绝不补 now）', () => {
  has(loadSrc, 'state.groupsAt = d.groupsAt || 0', 'groupsAt 未从本地盘读回');
  has(loadSrc, 'state.groups = normGroups(d.groups)', 'groups 未做形状归一');
  notHas(loadSrc, 'state.groupsAt = Date.now()', '禁止用 now 兜底（会造成谁后打开谁赢）');
});

t('合并走整表取新，且 0/0 以云端为准（与 v3.10.6 改判一致）', () => {
  const MS = new Function('DEFAULT_COMMITTEE', engSrc + '\nreturn { msGroups: msGroups };')({});
  const rg = { size: 4, list: [{ name: '第 1 组', color: '#A63A2B', members: [1, 2] }] };
  let m = {};
  MS.msGroups(m, { groupsAt: 100, groups: { list: [] } }, { groupsAt: 200, groups: rg });
  eq(m.groups, rg, '远端戳更新时必须采用远端');
  m = {};
  MS.msGroups(m, { groupsAt: 300, groups: { list: [] } }, { groupsAt: 200, groups: rg });
  ok(!m.groups, '本地更新时不该被远端覆盖');
  m = {};
  MS.msGroups(m, { groupsAt: 0, groups: { list: [] } }, { groupsAt: 0, groups: rg });
  eq(m.groups, rg, '0/0 必须以云端为准（否则这台设备永远看不到别人分的组）');
  has(html, 'groups:msGroups,', 'MERGE_ST 未注册 groups 策略');
});

/* ---------------- ② 分组算法行为级 ---------------- */
console.log('\n【② 分组算法（行为级，沙箱里跑真代码）】');

const iMod = html.indexOf('/* ==================== 学习小组（v3.12.0）');
const jMod = html.indexOf('function renderDuty(){', iMod);
ok(iMod > 0 && jMod > iMod, '没切到学习小组模块');
const modSrc = html.slice(iMod, jMod);
function sandbox(st) {
  const pre = 'function defaultGroups(){ return { size:4, list:[] }; }\n';
  const tail = '\nreturn { gpGroupSizes:gpGroupSizes, normGroups:normGroups, groupsGenerate:groupsGenerate,'
    + ' groupsPickStudent:groupsPickStudent, groupsMoveOut:groupsMoveOut, gpOrderBySeat:gpOrderBySeat,'
    + ' groupsState:groupsState, GP_MIN:GP_MIN, GP_MAX:GP_MAX };';
  // document 桩：模块里的 groupsRender 是真的（不是桩），它会去 getElementById；
  // 一律返回 null ⇒ 渲染直接早退，正好只测数据层。少这个桩的报错是 "document is not defined"。
  const doc = { getElementById: () => null, querySelectorAll: () => [] };
  const fn = new Function('state', 'bySid', 'showToast', 'confirm', 'saveData', 'escapeHtml', 'cmPrompt', 'document',
    pre + modSrc + tail);
  return {
    api: fn(st, (l) => (l || []).slice().sort((a, b) => String(a.sid).localeCompare(String(b.sid))),
      () => {}, () => true, () => {}, (s) => String(s == null ? '' : s), () => {}, doc),
    state: st
  };
}
function mkState(n, size) {
  const students = [];
  for (let i = 1; i <= n; i++) students.push({ id: i, name: 'S' + i, sid: String(100 + i) });
  return { students, seating: { cols: 3, rows: 3, seats: [], closed: [] }, groups: { size: size || 4, list: [] } };
}

t('人数均分：13 人 / 每组 4 ⇒ 4 组（4,3,3,3），不出现只剩 1 人的尾巴', () => {
  const { api } = sandbox(mkState(0));
  eq(JSON.stringify(api.gpGroupSizes(13, 4)), JSON.stringify([4, 3, 3, 3]), '13/4 分配');
  eq(JSON.stringify(api.gpGroupSizes(10, 4)), JSON.stringify([4, 3, 3]), '10/4 分配');
  eq(JSON.stringify(api.gpGroupSizes(3, 4)), JSON.stringify([3]), '不足一组也不许切碎');
  eq(JSON.stringify(api.gpGroupSizes(0, 4)), JSON.stringify([]), '空班返回空');
});

t('按学号分组：组数正确、一人只出现一次', () => {
  const { api, state } = sandbox(mkState(9));
  api.groupsGenerate('sid');
  eq(state.groups.list.length, 3, '9 人 / 4 ⇒ 3 组');
  const all = [].concat.apply([], state.groups.list.map(g => g.members));
  eq(all.length, 9, '总人数对不上');
  eq(new Set(all.map(String)).size, 9, '有人被重复分进两组');
});

t('按座位分组：行优先顺序（前排先、每排从左到右），未入座学生按学号接在后面', () => {
  const { api, state } = sandbox(mkState(5, 10));
  // 故意乱序给出：第 2 排在前、行内也从右向左
  state.seating.seats = [
    { row: 1, col: 2, studentId: 5 }, { row: 1, col: 0, studentId: 4 },
    { row: 0, col: 1, studentId: 2 }, { row: 0, col: 0, studentId: 1 }
  ];
  api.groupsGenerate('seat');   // 未入座的 3 号按学号接在第 5 位
  eq(JSON.stringify(state.groups.list[0].members), JSON.stringify([1, 2, 4, 5, 3]), '座位顺序不对');
});

t('每组人数走 state.groups.size，不是写死 4', () => {
  const { api, state } = sandbox(mkState(12, 6));
  api.groupsGenerate('sid');
  eq(state.groups.list.length, 2, '12 人 / 每组 6 ⇒ 2 组');
  state.groups.size = 3;
  api.groupsGenerate('sid');
  eq(state.groups.list.length, 4, '改人数后必须按新人数分');
  notHas(braceFn('gpGroupSizes'), 'DUTY_GROUP_SIZE', '不许借值日的常量');
});

t('随机分组用 Fisher-Yates，不用 sort(random)（分布有偏）', () => {
  notHas(braceFn('groupsGenerate'), 'Math.random() - 0.5', '禁止 sort(() => Math.random()-0.5)');
  has(braceFn('groupsGenerate'), 'Math.floor(Math.random() * (i + 1))', '没看到 Fisher-Yates 的取下标写法');
});

/* ---------------- ③ 交互语义 ---------------- */
console.log('\n【③ 交互：点名字互换 / 点「＋」加人 / 移出】');

t('两人互换小组：双方各归其位，且一人只归一组', () => {
  const { api, state } = sandbox(mkState(8));
  api.groupsGenerate('sid');                       // 两组：[1,2,3,4] [5,6,7,8]
  api.groupsPickStudent(1);                        // 选中 1 号
  api.groupsPickStudent(5);                        // 点 5 号 ⇒ 互换
  // 组内顺序无所谓（互换是「追加到目标组末尾」），只比集合 —— 别把实现细节写进断言
  const key = (g) => g.members.map(String).sort().join(',');
  eq(key(state.groups.list[0]), '2,3,4,5', '第一组没换成 5 号');
  eq(key(state.groups.list[1]), '1,6,7,8', '第二组没换成 1 号');
  const all = [].concat.apply([], state.groups.list.map(g => g.members));
  eq(new Set(all.map(String)).size, all.length, '互换后出现重复成员');
});

t('「＋」设为接收组后点未分组学生即加入；已在别组的人会被摘出来（不断链）', () => {
  const { api, state } = sandbox(mkState(6));
  state.groups.list = [
    { name: '第 1 组', color: '#A63A2B', members: [1, 2] },
    { name: '第 2 组', color: '#3857e0', members: [3] }
  ];                                               // 4/5/6 未分组
  api.groupsPickStudent(5);                        // 先落到「按点选」分支：只选中
  api.groupsPickStudent(3);                        // 再点 3 号 ⇒ 互换：5 进第 2 组、3 落未分组
  eq(state.groups.list[1].members.map(String).join(','), '5', '互换失败（未分组 ↔ 已分组）');
});

t('移出小组：从所有组里摘掉，不留残影', () => {
  const { api, state } = sandbox(mkState(4));
  api.groupsGenerate('sid');
  api.groupsPickStudent(2);
  api.groupsMoveOut();
  const all = [].concat.apply([], state.groups.list.map(g => g.members));
  ok(all.map(String).indexOf('2') < 0, '移出后仍在某个组里');
});

t('normGroups：一人只归一组 + 组名/颜色补齐 + 人数夹在合法区间', () => {
  const { api } = sandbox(mkState(0));
  const g = api.normGroups({
    size: 99,
    list: [{ members: [1, 2] }, { members: [2, 3] }, null, { name: '追梦组', members: [4] }]
  });
  eq(g.size, 4, '非法 size 必须回落到 4');
  eq(g.list.length, 3, 'null 组要被丢弃');
  const all = [].concat.apply([], g.list.map(x => x.members));
  eq(new Set(all.map(String)).size, all.length, '同一个学生被塞进了两个组');
  eq(g.list[2].name, '追梦组', '已有组名被覆盖');
  ok(/^#[0-9A-Fa-f]{6}$/.test(g.list[0].color), '组色没补齐成 hex');
});

/* ---------------- ④ 页面接线 ---------------- */
console.log('\n【④ 页面接线（视图切换 / 不新增侧栏项）】');

t('座次页里有视图切换与两个 pane', () => {
  has(html, 'id="seatingViewSwitch"', '缺视图切换条');
  has(html, 'id="seatViewPane"', '缺座次 pane');
  has(html, 'id="groupsViewPane"', '缺小组 pane');
  has(html, "seatingView('group')", '小组视图没有入口');
  has(html, 'id="groupsWrap"', '缺小组渲染容器');
  has(html, 'id="groupsPool"', '缺未分组区');
});

t('不新增侧栏项：学习小组没有自己的 nav-item', () => {
  notHas(html, 'data-page="groups"', '又多开了一个主 tab（侧栏已经有十几个）');
});

t('关键函数齐备，且进座次页就渲染小组（不靠切视图触发）', () => {
  ['groupsGenerate', 'groupsEditSize', 'groupsClear', 'groupsRename', 'groupsCycleColor',
   'groupsPickStudent', 'groupsMoveOut', 'groupsRender', 'seatingView', 'normGroups', 'gpGroupSizes']
    .forEach(n => has(html, 'function ' + n + '(', '缺函数 ' + n));
  has(html, "if(page==='seating'){syncInlineSeatInputs();renderSeating();groupsRender();}", '进座次页没渲染小组');
});

t('覆盖已有分组前必须确认；清空也要确认（防误触）', () => {
  has(braceFn('groupsGenerate'), 'confirm(', '重新分组没有二次确认');
  has(braceFn('groupsClear'), 'confirm(', '清空小组没有二次确认');
});

t('学生姓名 / 组名一律走 escapeHtml 再进 HTML（名单是外部数据）', () => {
  const r = braceFn('groupsRender');
  has(r, 'escapeHtml(nameOf[sid]', '组员姓名没转义');
  has(r, 'escapeHtml(g.name)', '组名没转义');
});

t('组卡的点击不靠拖拽：chip 用 data-sid + groupsPickChip 派发（避免 onclick 里拼引号）', () => {
  has(braceFn('groupsRender'), "data-sid=", 'chip 上没有 data-sid');
  has(braceFn('groupsRender'), 'onclick="groupsPickChip(this)"', 'chip 点击没走统一派发');
  has(braceFn('groupsPickChip'), 'getAttribute(\'data-sid\')', '派发时没读 data-sid');
});

console.log('\n' + (fail === 0 ? '✅ PASS' : '❌ FAIL') + ' — ' + pass + ' passed, ' + fail + ' failed\n');
process.exit(fail === 0 ? 0 : 1);
