/* v2.19.0 回归测试：STATE_SCHEMA 表驱动结构性根治——
 * 旧痛点：新增一个云同步字段要改 5 处（state 默认 / loadData / saveData / CLOUD_SYNC_FIELDS / smartMergeData），
 * 漏一处就出「删除后复活 / 字段不传播 / 默认值缺失崩溃」类 P0（v2.18.3 处分、v2.18.12 荣誉、v2.18.15 学生）。
 * 本套件护栏：
 * ① schema 元完整性：45 键无重复 / CFS 派生与 v2.18.15 手写白名单逐键一致 / tomb 集合 / ms 策略全覆盖
 * ② buildDefaultState 行为：45 键、惰性工厂求值、Set/嵌套结构就位、两次构建不共享引用
 * ③ saveData 行为级：快照键集合 = CFS（58 键，v3.12.1 起含 wipeAt），sv 兜底生效
 * ④ 新引擎行为回归：学生/荣誉墓碑复活、catDeleted 三方仲裁、creditBank、nextId 取大
 * 用法：node _v21200_test.js
 */
const fs = require('fs');
const html = fs.readFileSync(__dirname + '/index.html', 'utf8').replace(/\r\n/g, '\n');
let pass = 0, fail = 0;
function t(name, fn){
  try{ fn(); pass++; console.log('  ✅ ' + name); }
  catch(e){ fail++; console.log('  ❌ ' + name + ' — ' + e.message); }
}
function has(s, sub, what){ if(s.indexOf(sub) < 0) throw new Error((what || '') + '缺少 "' + sub.slice(0, 60) + '"'); }
function eq(a, b, what){ if(a !== b) throw new Error((what || '') + '期望 ' + JSON.stringify(b) + '，实际 ' + JSON.stringify(a)); }
function ok(c, what){ if(!c) throw new Error(what || '断言失败'); }
function extractFn(name){
  const s = html.indexOf('function ' + name);
  if(s < 0) throw new Error('未找到函数 ' + name);
  const lines = html.slice(s).split('\n');
  let depth = 0, began = false, out = [];
  for(const ln of lines){
    for(const ch of ln){ if(ch === '{'){ depth++; began = true; } else if(ch === '}') depth--; }
    out.push(ln);
    if(began && depth === 0) break;
  }
  return eval('(' + out.join('\n') + ')');
}

// ---- 沙箱：schema + 合并引擎 + 默认值工厂依赖（全部抽取自 index.html 真实实现）----
const ssStart = html.indexOf('const STATE_SCHEMA');
const STATE_SCHEMA = eval('(' + html.slice(ssStart, html.indexOf('\n];', ssStart) + 3).replace('const STATE_SCHEMA = ', '').replace(/;\s*$/, '') + ')');
eval(html.slice(html.indexOf('function msStudents'), html.indexOf('/* MERGE_ENGINE_END')));
const mergeTsMap = extractFn('mergeTsMap');
const cloneCatDeleted = extractFn('cloneCatDeleted');
const catTombReviveFilter = extractFn('catTombReviveFilter');
const applyCatTombstones = extractFn('applyCatTombstones');
const flattenReasonCatalog = extractFn('flattenReasonCatalog');
const cloneReasonCatalog = extractFn('cloneReasonCatalog');
const mergeReasonCatalog = extractFn('mergeReasonCatalog');
const cbMergeBanks = extractFn('cbMergeBanks');
const cbNormalizeShape = extractFn('cbNormalizeShape');   // cbMergeBanks 内部依赖
const sortOpsNewestFirst = extractFn('sortOpsNewestFirst');
const smartMergeData = extractFn('smartMergeData');
const cbDefaultBank = extractFn('cbDefaultBank');
const defaultSeating = extractFn('defaultSeating');
const defaultDisciplineSetting = extractFn('defaultDisciplineSetting');   // v3.12.5 处分制度参数默认值（STATE_SCHEMA 的 def 依赖它）
const defaultDuty = extractFn('defaultDuty');
const defaultGroups = extractFn('defaultGroups');   // v3.12.0 学习小组
const defaultReasonCatalog = extractFn('defaultReasonCatalog');
const defaultReasons = eval('(' + html.match(/const defaultReasons = (\[[\s\S]*?\]);\n/)[1] + ')');
const REASON_CATALOG = eval('(' + html.match(/const REASON_CATALOG = (\{[\s\S]*?\n\});\n/)[1] + ')');
function builtinNotices(){ return [{ id: 'stub', title: 'stub' }]; }   // 沙箱桩（真实实现在 UI 层）
const DEFAULT_COMMITTEE = { banzhang: null, fubanzhang: null, jilv: null, xuexi: null, tiyu: null, shenghuo: null, wenyi: null, xinli: null };
var state = { catDeletedAt: {}, catRevived: {} };   // smartMergeData 的 msCatTomb 会读 state.catDeletedAt/catRevived 兜底

/* v2.27.0：schema 新增 { key:'schedule', sv:normSchedule }，而 saveData 遍历时会调 f.sv(v)。
   这里从 index.html 里**原样切出**产品实现注册到全局，而不是写个 stub ——
   stub 只会测到 stub 自己（曾经有过「用假实现把测试喂绿」的教训）。
   ⚠️ 锚点用**标记词**、不带版本号：写 'vX.Y.Z 课程表数据模型' 的话，
   下次发版 OLDV 变成这个版本号时，它会被跟版脚本的 A-0 ③ 判成「版本锚点、静默失效」而中止。 */
(function registerNormSchedule(){
  const k = html.indexOf('课程表数据模型');
  const i = html.lastIndexOf('/*', k);
  const k2 = html.indexOf('STATE_SCHEMA：状态字段注册表', k);
  if(k < 0 || i < 0 || k2 < 0) throw new Error('找不到课表数据模型段（schema 的 sv 依赖 normSchedule）');
  /* 🔴 终点退到那个注释行的**行首**：停在词上会留一截未闭合的块注释起始符，
     块注释不嵌套 ⇒ 它一路吞到下一个注释结束符（单独切片时就地 SyntaxError）。
     ⚠️ 本段说明**刻意不写那两个定界符的原样字面** —— 写了就会把这段注释自己提前关掉，
     后面的中文立刻被当成 JS 解析（v2.27.0 真的栽过一次，排查了一圈才找到）。 */
  const j = html.lastIndexOf('\n', html.lastIndexOf('/*', k2)) + 1;
  const seg = html.slice(i, j);
  if((seg.split('/*').length - 1) !== (seg.split('*/').length - 1)) throw new Error('课表数据模型段切片注释不配平');
  /* ⚠️ 三个都要注册：sv 用 normSchedule，而 msSchedule 内部要调 scheduleHasContent。
     漏一个的症状是「本套其他用例全绿，只有碰到 smartMergeData 的那几条一起报 xxx is not defined」*/
  const f = new Function(seg + '; return { defaultSchedule: defaultSchedule, normSchedule: normSchedule,'
      + ' scheduleHasContent: scheduleHasContent };');
  const m = f();
  global.defaultSchedule = m.defaultSchedule;
  global.normSchedule = m.normSchedule;
  global.scheduleHasContent = m.scheduleHasContent;
})();

console.log('=== 语法检查 ===');
t('index.html 主 <script> 块可被完整编译（无语法错误）', () => {
  [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].forEach(m => new Function(m[1]));
});

console.log('=== ① Schema 元完整性 ===');
t('STATE_SCHEMA 51 键、无重复、顺序与旧 state 字面量一致（抽样锚点）', () => {
  eq(STATE_SCHEMA.length, 69, '字段数');            // v3.10.5 +4（结构性数据版本戳）/ v3.12.0 +2（groups / groupsAt 学习小组）/ v3.12.5 +5（纪律处分五字段）/ v3.15.7 +4（休学四字段）
  const keys = STATE_SCHEMA.map(f => f.key);
  eq(new Set(keys).size, 69, '无重复');
  const idx = k => keys.indexOf(k);
  if(!(idx('selectedStudents') < idx('nextId'))) throw new Error('selectedStudents 应在 nextId 前（旧字面量顺序）');
  if(!(idx('creditBank') < idx('semester') && idx('semester') < idx('punishments'))) throw new Error('creditBank < semester < punishments（v3.5.0 学期字段插在 creditBank 后）');
  if(!(idx('studentDeleted') < idx('customDorms'))) throw new Error('studentDeleted 应在 customDorms 前');
  if(!(idx('wipeAt') < idx('schemaVer'))) throw new Error('wipeAt 应在 schemaVer 前');
});
t('CLOUD_SYNC_FIELDS 派生 = v2.18.15 手写白名单逐键一致（唯一事实源护栏）', () => {
  const OLD = ['className','classNameFull','students','operations','reasons','reasonScores','reasonCatalog','catDeleted','catDeletedAt','catRevived','nextId','nextOpId','nextSid',
    'lastExport','lastImport','committee','seating','committeePos','duty','exportedOpsCount','classMotto',
    'leaves','nextLeaveId','leaveDeleted','exams','examDeleted','nextExamId','todos','nextTodoId',
    'workLogs','nextWorkLogId','honors','nextHonorId','honorDeleted','customDorms','notices','creditBank','semester','semesterHistory',
    'studentDeleted','pwdDeviceLock',
    'punishments','nextPunishId',
    'scheduleImage','schedule','classAvatar','wipeAt','schemaVer',
    'portalCodes','portalPublish',
    'comments','commentSnippets',
    'committeeAt','committeePosAt','seatingAt','dutyAt','groups','groupsAt',
    'disciplines','disciplinesAt','nextDisciplineId','disciplineDeleted','disciplineSetting','suspensions','suspensionsAt','nextSuspensionId','suspensionDeleted'];   // v3.9.12 学期评语助手 / v3.10.5 结构性数据版本戳（+4）/ v3.12.0 学习小组（+2）/ v3.12.5 纪律处分（+5）
  const DERIVED = STATE_SCHEMA.filter(f => f.cfs).map(f => f.key);
  const onlyOld = OLD.filter(k => !DERIVED.includes(k));
  const onlyNew = DERIVED.filter(k => !OLD.includes(k));
  if(onlyOld.length || onlyNew.length) throw new Error('CFS 漂移！仅旧有:' + onlyOld + ' 仅新有:' + onlyNew);
  eq(DERIVED.length, 67, 'CFS 数量');   // v3.10.5 +4（结构性数据版本戳）/ v3.12.0 +2（学习小组）/ v3.12.5 +5（纪律处分）
});
t('tomb 墓碑集合恰为 7 个历史墓碑字段；wipeAt 已落本地盘（v3.12.1 取消 nosv）', () => {
  eq(STATE_SCHEMA.filter(f => f.tomb).map(f => f.key).sort().join(','),
     'catDeleted,catDeletedAt,catRevived,disciplineDeleted,examDeleted,honorDeleted,leaveDeleted,studentDeleted,suspensionDeleted', 'tomb 集合');   // v3.12.5 +disciplineDeleted / v3.15.7 +suspensionDeleted
  const w = STATE_SCHEMA.find(f => f.key === 'wipeAt');
  eq(w.cfs, 1, 'wipeAt cfs');
  /* v3.12.1：wipeAt 不再 nosv。它是「本机已对齐到哪个重置戳」的水位线，不落盘 ⇒ 每次启动归零
     ⇒ 云端历史重置戳永远比本机新 ⇒ 每次重启都重放一次清空对齐（弹窗 + 丢掉未推送改动）。 */
  if(w.nosv) throw new Error('wipeAt 不得再标 nosv（否则对齐分支每次启动重放）');
  eq(STATE_SCHEMA.filter(f => f.nosv).length, 0, 'nosv 机制保留但当前无字段使用');
});
t('每个 cfs 字段有 def；每个 ms 名都在 MERGE_ST 表中注册', () => {
  STATE_SCHEMA.forEach(f => {
    if(f.cfs && f.def === undefined) throw new Error(f.key + ' 缺 def');
    if(f.ms && !MERGE_ST[f.ms]) throw new Error(f.key + ' 的 ms="' + f.ms + '" 未注册到 MERGE_ST');
  });
  eq(Object.keys(MERGE_ST).length, 36, '策略数');   // v3.12.5 +disciplines / +disciplineSet / v3.15.7 +suspensions
});
t('saveData 落盘清单 = CFS（v3.12.1 起含 wipeAt）', () => {
  const expect = STATE_SCHEMA.filter(f => f.cfs && !f.nosv).map(f => f.key);
  eq(expect.length, 67, '落盘键数');   // v3.12.1 +1（wipeAt 落盘，与 CFS 等数）/ v3.12.5 +5（纪律处分）
  has(html, 'if(!f.cfs || f.nosv) return;', 'saveData 遍历守卫');
  has(html, 'localStorage.setItem(STORE_KEY, JSON.stringify(_snap)); }', 'saveData 快照写盘');
});
t('新字段链路护栏：加字段只改 schema 一处即可进默认值/白名单/落盘/合并/导入墓碑', () => {
  const extra = { key:'__demoField', def:function(){ return { a: 1 }; }, cfs:1, ms:'tsmap', sv:function(v){ return v || {}; } };
  const sc = STATE_SCHEMA.concat([extra]);
  if(!sc.filter(f => f.cfs).map(f => f.key).includes('__demoField')) throw new Error('CFS 派生未含新字段');
  if(!sc.filter(f => f.cfs && !f.nosv).map(f => f.key).includes('__demoField')) throw new Error('落盘清单未含新字段');
  if(!MERGE_ST[extra.ms]) throw new Error('ms 策略未注册');
});

console.log('=== ② buildDefaultState 行为 ===');
t('buildDefaultState 51 键全就位；惰性工厂求值；Set / 嵌套结构 / 墓碑空 map 就位', () => {
  const bs = html.indexOf('function buildDefaultState()');
  const code = html.slice(bs, html.indexOf('\n}', bs) + 2);
  const build = eval('(' + code + ')');
  const st = build();
  eq(Object.keys(st).length, 69, 'state 键数');   // v3.12.5 +5（纪律处分）/ v3.15.7 +4（休学）;
  eq(st.semester.name === '' && st.semester.startAt === 0, true, 'semester 默认值');
  eq(Array.isArray(st.semesterHistory), true, 'semesterHistory 默认值');
  eq(st.selectedStudents instanceof Set, true, 'selectedStudents 为 Set');
  eq(st.notices.templates.length > 0, true, 'notices.templates 求值（工厂被调用）');
  eq(st.notices.draft, '', 'notices.draft');
  eq(Array.isArray(st.creditBank.ledger), true, 'creditBank 工厂求值');
  eq(st.reasonCatalog && typeof st.reasonCatalog === 'object' && Object.keys(st.reasonCatalog).length > 0, true, 'reasonCatalog 工厂求值');
  eq(st.catDeleted.dirs.length, 0, 'catDeleted 空墓碑');
  eq(Object.keys(st.honorDeleted).length === 0 && Object.keys(st.studentDeleted).length === 0 && Object.keys(st.leaveDeleted).length === 0 && st.pwdDeviceLock.enabled === false, true, '墓碑空 map + 设备锁默认关');
  eq(st.className, '高一（1）班', 'className');
  eq(st.schemaVer, 2, 'schemaVer');
  const st2 = build();
  st.students.push({ id: 'X' });
  eq(st2.students.length, 0, '两次构建不共享数组引用');
});

console.log('=== ③ saveData 行为级（快照键集合 + sv 兜底） ===');
const store = {};
global.localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
global.STORE_KEY = 'classManagerData';
global.showToast = () => {};
global.cbScanAlerts = () => 0;
global.cbExpireCoupons = () => 0;
global.autoPushToCloud = () => {};
global.portalAutoPubMarkDirty = () => {};   /* v4.0 自动跟发挂钩（行为不属于本套件） */
global.stampStructural = () => {};          /* v3.10.5 结构性数据打戳挂进 saveData；戳的行为契约由 _v3105 专测 */
const saveData = eval('(' + (function(){
  const s = html.indexOf('function saveData');
  const lines = html.slice(s).split('\n');
  let depth = 0, began = false, out = [];
  for(const ln of lines){
    for(const ch of ln){ if(ch === '{'){ depth++; began = true; } else if(ch === '}') depth--; }
    out.push(ln);
    if(began && depth === 0) break;
  }
  return out.join('\n');
})() + ')');
t('saveData 落盘快照键 = CFS（63 键，含 wipeAt），sv 兜底（null → {} / [] / 0）', () => {
  state = {
    className: '测试班', classNameFull: '', students: [{ id: 1 }], operations: [], reasons: ['其他'],
    reasonScores: null, reasonCatalog: null, catDeleted: null, catDeletedAt: null, catRevived: null,
    nextId: 3, nextOpId: 1, nextSid: 1, lastExport: null, lastImport: null, scheduleImage: null,
    committee: { banzhang: '张三' }, seating: { cols: 8, rows: 5, seats: [] }, duty: { schedule: [] },
    exportedOpsCount: 0, classAvatar: null, classMotto: '格言', leaves: [], nextLeaveId: 1,
    exams: [], examDeleted: {}, nextExamId: 1, todos: [], nextTodoId: 1, workLogs: [], nextWorkLogId: 1,
    honors: [], nextHonorId: 1, honorDeleted: null, studentDeleted: null, customDorms: null,
    notices: { templates: [], history: [], draft: '', updatedAt: 0 }, creditBank: cbDefaultBank(),
    punishments: [], nextPunishId: 1, wipeAt: 999, schemaVer: null,
    committeeAt: 0, committeePosAt: 0, seatingAt: 0, dutyAt: 0,   // v3.10.5 结构性数据版本戳（真实 state 由 buildDefaultState 保底，这里必须显式给，否则 JSON.stringify 会吞掉 undefined 键）
    groups: { size: 4, list: [] }, groupsAt: 0,   // v3.12.0 学习小组
    /* v3.12.5 纪律处分：与 groupsAt 同理必须显式给 —— 无 sv 的 undefined 会被 JSON.stringify 吞键 */
    disciplines: [], disciplinesAt: 0, nextDisciplineId: 1, disciplineDeleted: {},
    disciplineSetting: defaultDisciplineSetting(),
    /* v3.15.7 休学四字段：同纪律处分必须显式给，否则 JSON.stringify 吞掉 undefined 键 */
    suspensions: [], suspensionsAt: 0, nextSuspensionId: 1, suspensionDeleted: {}
  };
  store['classManagerData'] = null;
  saveData();
  const saved = JSON.parse(store['classManagerData']);
  const expectKeys = STATE_SCHEMA.filter(f => f.cfs && !f.nosv).map(f => f.key);
  eq(Object.keys(saved).length, 67, '快照键数');
  expectKeys.forEach(k => { if(!(k in saved)) throw new Error('快照缺键: ' + k); });
  /* v3.12.1：wipeAt 必须进本地快照（水位线），否则每次启动都重放「云端已重置→本机清空对齐」 */
  if(!('wipeAt' in saved)) throw new Error('wipeAt 必须进本地快照（对齐水位线）');
  eq(saved.wipeAt, 999, 'wipeAt 落盘值');
  eq(saved.reasonScores && Object.keys(saved.reasonScores).length, 0, 'reasonScores sv 兜底（null → {}）');
  eq(saved.reasonCatalog && Object.keys(saved.reasonCatalog).length, 0, 'reasonCatalog sv 兜底');
  eq(saved.catDeleted && Array.isArray(saved.catDeleted.dirs), true, 'catDeleted sv 兜底');
  eq(saved.customDorms.length, 0, 'customDorms sv 兜底');
  eq(saved.schemaVer, 0, 'schemaVer sv 兜底（null → 0）');
  /* v2.27.0：state.schedule 未定义时 sv 必须给出**可用**形状（12 节 + 空格表），
     否则老用户升级后第一次落盘会写进 undefined，读回来 normSchedule 再兜一次，但云端会拿到 null */
  ok(saved.schedule && Array.isArray(saved.schedule.periods) && saved.schedule.cells,
     'schedule sv 兜底成合法形状');
  eq(saved.schedule.periods.length, 12, 'schedule sv 兜底出 12 节');
  eq(Object.keys(saved.schedule.cells).length, 0, 'schedule sv 兜底出空格表');
  eq(saved.students.length, 1, 'students 原样落盘');
  eq(saved.committee.banzhang, '张三', 'committee 原样落盘');
  state = { catDeletedAt: {}, catRevived: {} };   // 还原，防影响后续用例
});

console.log('=== ④ 新引擎行为回归 ===');
t('★ 学生墓碑：云端旧副本不复活已删学生；墓碑时间戳取大传播', () => {
  const local = { students: [{ id: 1, name: '李四', updatedAt: 100 }], studentDeleted: { 2: 500 }, operations: [] };
  const remote = { students: [{ id: 1, name: '李四', updatedAt: 100 }, { id: 2, name: '王五', updatedAt: 300 }, { id: 3, name: '赵六', updatedAt: 900 }], studentDeleted: { 2: 400 } };
  const m = smartMergeData(JSON.parse(JSON.stringify(local)), remote);
  eq(m.students.length, 2, '学生数（已删 id=2 不复活）');
  eq(m.students.some(s => s.id === 2), false, '墓碑命中不复活');
  eq(m.studentDeleted[2], 500, '墓碑时间戳取大');
});
t('★ 荣誉墓碑：云端旧副本不复活已删荣誉', () => {
  const local = { students: [], operations: [], honors: [{ id: 'h1' }], honorDeleted: { h2: 100 } };
  const remote = { students: [], operations: [], honors: [{ id: 'h1' }, { id: 'h2' }, { id: 'h3' }], honorDeleted: {} };
  const m = smartMergeData(JSON.parse(JSON.stringify(local)), remote);
  eq(m.honors.length, 2, '荣誉数（h2 不复活）');
  eq(m.honors.some(h => h.id === 'h2'), false, '墓碑命中');
  eq(m.honors.some(h => h.id === 'h3'), true, '云端新荣誉保留');
});
t('★ catDeleted 三方并集 + revive 时间戳仲裁 + reasons 平铺重建', () => {
  const local = { students: [], operations: [], catDeleted: { dirs: [], groups: ['扣分|课堂纪律'], reasons: [] },
                  catDeletedAt: { '扣分|课堂纪律': 100 }, catRevived: {}, reasonCatalog: { '扣分': { '课堂纪律': ['迟到'] } }, reasonScores: {} };
  const remote = { students: [], operations: [], catDeleted: { dirs: [], groups: [], reasons: ['迟到'] },
                   catDeletedAt: { '扣分|课堂纪律': 100 }, catRevived: { '扣分|课堂纪律': 200 }, reasonCatalog: { '扣分': { '课堂纪律': ['迟到'] } }, reasonScores: {} };
  const m = smartMergeData(JSON.parse(JSON.stringify(local)), remote);
  if(m.catDeleted.groups.indexOf('扣分|课堂纪律') >= 0) throw new Error('revive 晚于删除 → 墓碑应作废');
  const m2 = smartMergeData(JSON.parse(JSON.stringify(local)), Object.assign({}, remote, { catRevived: {} }));
  eq(m2.catDeleted.groups.indexOf('扣分|课堂纪律') >= 0, true, '无 revive → 墓碑生效');
});
t('★ creditBank 任一侧存在才合并；nextId 系列取大；reasonScores 本地优先', () => {
  const bank = cbDefaultBank();
  bank.ledger.push({ id: 9, delta: 5, time: 1 });
  const m = smartMergeData(
    { students: [], operations: [], creditBank: bank, nextId: 5, reasonScores: { '迟到': -2 } },
    { students: [], operations: [], nextId: 7, nextSid: 4, reasonScores: { '迟到': -1, '旷课': -5 } });
  eq(m.creditBank.ledger.length, 1, 'cbMergeBanks 接入');
  eq(m.nextId, 7, 'nextId 取大');
  eq(m.nextSid, 4, 'nextSid 取大');
  eq(m.reasonScores['迟到'], -2, '本地优先');
  eq(m.reasonScores['旷课'], -5, '云端补缺');
});
t('合并不凭空造键：merged 键 ⊆ 本地键 ∪ 云端键 ∪ schema 键', () => {
  const local = { students: [], operations: [], className: 'A' };
  const remote = { students: [], operations: [], className: '' };
  const m = smartMergeData(JSON.parse(JSON.stringify(local)), remote);
  Object.keys(m).forEach(k => {
    if(!(k in local) && !(k in remote) && !STATE_SCHEMA.some(f => f.key === k)) throw new Error('合并凭空造出键: ' + k);
  });
});

console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
process.exit(fail ? 1 : 0);
