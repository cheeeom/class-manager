// v3.16.0 回归：休学冻结补漏（学分公示页 / 竖版公示图 / 学分周报不含休学生）
const fs = require('fs');
const html = fs.readFileSync(__dirname + '/index.html', 'utf8').replace(/\r\n/g, '\n');

let pass = 0, fail = 0;
function ok(cond, msg){
  if(cond){ pass++; console.log('  ✓ ' + msg); }
  else { fail++; console.log('  ✗ ' + msg); }
}
function has(s, sub, msg){ ok(s.indexOf(sub) >= 0, msg); }
function notHas(s, sub, msg){ ok(s.indexOf(sub) < 0, msg); }
function grab(name){
  const re = new RegExp('function ' + name + '\\([^\\n]*\\)\\{[\\s\\S]*?\\n\\}');
  const m = html.match(re);
  if(!m) throw new Error('抽取函数失败: ' + name);
  return m[0];
}

console.log('=== 公示入口统一走 pubActiveStudents ===');
has(html, 'function pubActiveStudents(){', '新增公示在册名单收口函数');
has(grab('pubActiveStudents'), "typeof activeStudents === 'function'", '降级兼容且优先走 activeStudents');

['exportPublicityPoster', 'exportWeeklyReport', 'renderPublicity'].forEach(function(fn){
  const src = grab(fn);
  has(src, 'pubActiveStudents()', fn + ' 已走在册名单');
  notHas(src, 'state.students', fn + ' 不再直接读 state.students');
});
has(grab('renderPublicity'), "drawPubTrend('pubTrendChart', studs, state.operations)", '公示趋势图传入在册名单');
has(grab('renderPublicity'), "drawPubDist('pubDistChart', studs)", '公示分布图传入在册名单');
has(grab('exportPublicityPoster'), 'computePublicityData(studs, state.operations, pubRange)', '竖版公示图统计在册名单');
has(grab('exportWeeklyReport'), "computePublicityData(studs, state.operations, 'week')", '学分周报统计在册名单');
has(html, "onclick=\"exportPublicityPoster('portrait')\"", '竖版公示图入口保留');
has(html, 'exportWeeklyReport()', '学分周报入口保留');

console.log('=== 真实函数行为：休学生不进公示统计 ===');
const state = {
  students: [
    { id: 1, sid: '01', name: '张三', credit: 95 },
    { id: 2, sid: '02', name: '李四（休学）', credit: 88 },
    { id: 3, sid: '03', name: '王五', credit: 92 }
  ],
  operations: [
    { studentId: 1, amount: 5, time: Date.now() - 60000 },
    { studentId: 2, amount: 30, time: Date.now() - 60000 },
    { studentId: 3, amount: 2, time: Date.now() - 60000 }
  ],
  suspensions: [{ studentId: 2, status: 'active', startDate: '2026-12-01' }]
};
let suspStateOf = function(r){ return r.status === 'returned' ? 'returned' : 'active'; };
const loadPubSetting = function(){ return null; };
const pubActiveStudents = eval('(' + grab('pubActiveStudents') + ')');
const activeStudents = eval('(' + grab('activeStudents') + ')');
const suspendedIdsSet = eval('(' + grab('suspendedIdsSet') + ')');
const computePublicityData = eval('(' + grab('computePublicityData') + ')');
const rangeStartOf = eval('(' + grab('rangeStartOf') + ')');
const pubCredit = function(s){ var n = Number(s.credit); return isNaN(n) ? 0 : n; };

const studs = pubActiveStudents();
ok(studs.length === 2, '休学生被剔出在册名单（3 → 2）');
ok(studs.map(function(s){ return s.name; }).join(',') === '张三,王五', '在册名单只剩未休学学生');

const data = computePublicityData(studs, state.operations, 'today');
ok(data.all.length === 2, '公示全量名单不含休学生');
ok(data.all.every(function(r){ return r.id !== 2; }), '公示 all 中无休学生 id');
ok(data.count === 2, '公示统计人数不含休学生（3 → 2）');
ok(data.top.every(function(r){ return r.id !== 2; }), '公示 top 榜不含休学生');
ok(data.addPts === 7, '休学生流水不计入公示总加分（5 + 2 = 7）');
ok(data.prog.every(function(r){ return r.id !== 2; }), '进步榜不含休学生');
ok(data.zero.every(function(x){ return x.row.id !== 2; }), '零变动名单不含休学生');
ok(data.warn.every(function(r){ return r.id !== 2; }), '预警名单不含休学生');
ok(data.maxSingle.name !== '李四（休学）', '单笔最高不含休学生');

suspStateOf = function(){ return 'returned'; };
const resumed = pubActiveStudents();
ok(resumed.length === 3, '复学后名单原样恢复（3 人）');
ok(resumed.some(function(s){ return s.id === 2 && s.credit === 88; }), '复学后学分原样回来');

console.log('结果：' + pass + ' 通过，' + fail + ' 失败');
process.exit(fail ? 1 : 0);
