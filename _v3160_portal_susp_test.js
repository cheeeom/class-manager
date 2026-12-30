// v3.16.0 回归：学生端休学冻结 + 其余公示/导出入口收口
const fs = require('fs');
const html = fs.readFileSync(__dirname + '/index.html', 'utf8').replace(/\r\n/g, '\n');
const portal = fs.readFileSync(__dirname + '/portal/index.html', 'utf8').replace(/\r\n/g, '\n');

let pass = 0, fail = 0;
function ok(cond, msg){
  if(cond){ pass++; console.log('  ✓ ' + msg); }
  else { fail++; console.log('  ✗ ' + msg); }
}
function has(s, sub, msg){ ok(s.indexOf(sub) >= 0, msg); }
function notHas(s, sub, msg){ ok(s.indexOf(sub) < 0, msg); }
function grab(src, name){
  const re = new RegExp('function ' + name + '\\([^\\n]*\\)\\{[\\s\\S]*?\\n\\}');
  const m = src.match(re);
  if(!m) throw new Error('抽取函数失败: ' + name);
  return m[0];
}

console.log('=== 发布包 buildPortalPayload：休学生标记 frozen 且不计排名 ===');
const bpp = grab(html, 'buildPortalPayload');
has(bpp, 'suspendedIdsSet()', '发布包读取休学冻结名单');
has(bpp, 'out[sid].frozen = true', '只给休学生写 frozen 标记');
has(bpp, '.filter(function(s){ return !suspSet[s.id]; })', '排名与班均统计剔出休学生');

/* 构造真实函数 + 最小依赖沙箱执行 buildPortalPayload */
const state = {
  students: [
    { id: 1, sid: '2601', name: '张三', credit: 95 },
    { id: 2, sid: '2602', name: '李四（休学）', credit: 150 },
    { id: 3, sid: '2603', name: '王五', credit: 90 }
  ],
  operations: [], suspensions: [{ studentId: 2, status: 'active', startDate: '2026-12-01' }],
  exams: [], honors: [], disciplines: [], leaves: [], comments: {}
};
let suspToday = function(){ return '2026-12-30'; };
let suspStateOf = eval('(' + grab(html, 'suspStateOf') + ')');
let suspendedIdsSet = eval('(' + grab(html, 'suspendedIdsSet') + ')');
let activeStudents = eval('(' + grab(html, 'activeStudents') + ')');
let portalMaskName = function(n){ return n; };
let portalLevelText = function(){ return '常规'; };
let portalWeekStartTs = function(){ return 0; };
let pfMonthStartTs = function(){ return 0; };
let pfSemesterStartTs = function(){ return 0; };
let liveOps = function(a){ return a; };
let cbCoinsOf = function(){ return 0; };
let cbStoreItems = function(){ return [{ key: 'k1', icon: '', name: '本子', cat: '文具', cost: 1, limit: 1 }]; };
let cbMonthKey = function(){ return '2026-12'; };
let cbStoreUsedCount = function(){ return 0; };
let examMaxOf = function(){ return {}; };
let portalGradesOpt = function(){ return false; };
let portalProfileOf = function(){ return {}; };
const PORTAL_OPS_CAP = 200;
const buildPortalPayload = eval('(' + bpp + ')');

let out = buildPortalPayload(state);
ok(out['2602'].frozen === true, '休学生发布包带 frozen=true');
ok(out['2602'].rank === 0, '休学生不占名次（rank=0）');
ok(out['2602'].total === 2, '发布包总人数按在册人数 2 计算');
ok(out['2601'].frozen === undefined && out['2603'].frozen === undefined, '在册学生不带 frozen 字段');
ok(out['2601'].rank === 1 && out['2603'].rank === 2, '在册学生按学分正常排名（95 > 90）');
ok(out['2602'].name === '李四（休学）' && typeof out['2602'].credit === 'number', '休学生仍可查看自己的数据');

state.suspensions[0].status = 'returned';
out = buildPortalPayload(state);
ok(out['2602'].frozen === undefined, '复学后 frozen 标记消失（自动解冻）');
ok(out['2602'].rank === 1 && out['2602'].total === 3, '复学后排名与总人数恢复（150 分第 1 名）');

console.log('=== 学生端 portal/index.html：只读横幅与操作冻结 ===');
has(portal, '.frozen-banner{', '新增「休学中」只读横幅样式');
has(portal, 'function isFrozen(){ return !!(_data && _data.frozen); }', '冻结判定读取发布包 frozen 标记');
has(portal, 'function frozenBlock(){', '统一拦截函数存在');
has(portal, '休学中：当前仅可查看，兑换等操作已冻结，复学后自动恢复。', '冻结提示文案');
['addToCart', 'chgQty', 'openCart', 'clearCart', 'makeQr'].forEach(function(fn){
  const m = portal.match(new RegExp('window\\.' + fn + ' = function\\([^\\n]*\\)\\{[\\s\\S]*?\\n  \\};'));
  ok(!!m && m[0].indexOf('frozenBlock()') >= 0, fn + ' 开头有冻结守卫');
});
has(grab(portal, 'renderResult'), 'frozen-banner', 'renderResult 各视图顶部常驻冻结横幅');
has(grab(portal, 'renderResult'), 'CART = {};', '冻结时清空残留清单');
has(grab(portal, 'renderCartBar'), 'isFrozen()', '冻结时隐藏购物车浮条');
has(grab(portal, 'renderCartWarn'), 'isFrozen()', '冻结时禁用生成兑换码按钮');
has(grab(portal, 'renderShop'), 'isFrozen()', '冻结时商店按钮改「休学中」并禁用');
has(portal, '仅可查看，暂不能进行任何操作', '横幅明确只读语义');
has(portal, '复学后自动恢复', '横幅明确解冻条件');

console.log('=== 其余公示/导出入口收口 ===');
const guarded = [
  'openProfileExport', 'downloadGradeTemplate', 'exportExamGrades', 'reportCardPrintHtml',
  'getRank', 'renderAnalytics', 'renderProgressList', 'renderGradeAnalyticsDetail',
  'examRankOf', 'examAutoAnalysis', 'renderDashExam', 'renderCreditAudit', 'renderWaterDuty',
  'commentStudentData'
];
guarded.forEach(function(fn){
  const src = grab(html, fn);
  has(src, "typeof activeStudents === 'function'", fn + ' 走在册名单守卫');
});
has(grab(html, 'renderDorm'), 'activeStudents()', '寝室统计走在册名单');
has(grab(html, 'exportData'), 'localStorage.getItem(STORE_KEY)', 'exportData 刻意全量导出本地存储（含休学记录，保证备份可恢复）');

console.log('结果：' + pass + ' 通过，' + fail + ' 失败');
process.exit(fail ? 1 : 0);
