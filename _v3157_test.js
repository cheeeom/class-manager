/* v3.15.7 回归：休学管理（学生管理页签「休学管理」）
   需求（老板 2026-12-17）：在预警中心旁新增「休学管理」，勾选学生、填写休学时间并记录；
   休学期间学生一切冻结——学号 / 学分 / 学分币冻结，不计入学生名单、不点名等等，直到复学操作才正常。
   本套件护栏：
   ① 页签与容器位置（预警中心之后）+ switchStudentTab 映射 + renderSuspTab 入口
   ② 数据链路：STATE_SCHEMA 四字段 / loadData 手写读取 / structFp 内容指纹 / MERGE_ST 注册
   ③ 纯函数行为：suspStateOf（active/overdue/returned 派生）、冻结集合、activeStudents、天数
   ④ 合并行为：suspensionsAt 整表取新 + 墓碑并集不复活
   ⑤ 契约动作：登记（校验日期 + 立即推送）/ 复学（status=returned + returnDate）/ 删除（墓碑）
   ⑥ 冻结覆盖面：名单 / 点名 / 首页统计 / 成绩 / 评语 / 银行 / 值日 / 座次 / 班委 / 档案 / 处分下拉 /
      预警扫描 / 月度结算 / 兑换 / 名单同步豁免 / 删学生连带清记录
   用法：node _v3157_test.js */
const fs = require('fs');
const html = fs.readFileSync(__dirname + '/index.html', 'utf8').replace(/\r\n/g, '\n');
let pass = 0, fail = 0;
function t(name, fn){
  try{ fn(); pass++; console.log('  ✅ ' + name); }
  catch(e){ fail++; console.log('  ❌ ' + name + ' — ' + e.message); }
}
function has(s, sub, what){ if(String(s).indexOf(sub) < 0) throw new Error((what || '') + ' 缺少 "' + String(sub).slice(0, 80) + '"'); }
function notHas(s, sub, what){ if(String(s).indexOf(sub) >= 0) throw new Error((what || '') + ' 不应包含 "' + String(sub).slice(0, 80) + '"'); }
function eq(a, b, what){ if(a !== b) throw new Error((what || '') + ' 期望 ' + JSON.stringify(b) + '，实际 ' + JSON.stringify(a)); }
function ok(c, what){ if(!c) throw new Error(what || '断言失败'); }
function fnSrc(name){
  const s = html.indexOf('\nfunction ' + name);
  if(s < 0) throw new Error('未找到函数 ' + name);
  const lines = html.slice(s + 1).split('\n');
  let depth = 0, began = false, out = [];
  for(const ln of lines){
    for(const ch of ln){ if(ch === '{'){ depth++; began = true; } else if(ch === '}') depth--; }
    out.push(ln);
    if(began && depth === 0) break;
  }
  return out.join('\n');
}

console.log('\n=== ① 页签与结构 ===');
t('学生管理页签栏：预警中心之后新增「休学管理」+ tab-susp 容器', () => {
  const s = html.indexOf('id="studentTabs"');
  const e = html.indexOf('<div id="tab-list">', s);
  ok(s > 0 && e > s, '找不到 studentTabs 区段');
  const tabs = html.slice(s, e);
  const iAlert = tabs.indexOf('data-tab="alerts"');
  const iSusp = tabs.indexOf('data-tab="susp"');
  const iInd = tabs.indexOf('tab-indicator');
  ok(iAlert > 0 && iSusp > iAlert, '休学管理页签必须在预警中心之后');
  ok(iSusp < iInd, '页签必须在 tab-indicator 之前');
  has(tabs, '休学管理', '页签文案');
  has(tabs, '<use href="#i-ban"/>', '页签图标');
  has(html, '<div id="tab-susp" style="display:none"></div>', '页签容器');
});
t('switchStudentTab：map 含 susp → tab-susp，切到 susp 调 renderSuspTab', () => {
  const src = fnSrc('switchStudentTab');
  has(src, "susp: 'tab-susp'", '页签映射');
  has(src, "if(t === 'susp') renderSuspTab();", '切页签渲染入口');
});
t('renderSuspTab 结构：登记卡（搜索/全选/日期/事由）+ 休学中列表 + 已复学归档', () => {
  const src = fnSrc('renderSuspTab');
  has(src, '登记休学', '登记卡标题');
  has(src, 'suspSearchInput', '搜索框');
  has(src, 'suspPickList', '候选列表');
  has(src, 'id="suspStart"', '开始日期输入');
  has(src, 'id="suspEnd"', '预计复学日期输入');
  has(src, 'id="suspReason"', '事由输入');
  has(src, 'confirmSuspend()', '登记按钮');
  has(src, '休学中（', '休学中列表头');
  has(src, '已复学归档', '已复学归档');
  has(src, 'toggleSuspArchive()', '归档折叠开关');
  has(fnSrc('suspRecCardHtml'), 'resumeSusp(', '复学按钮');
  has(fnSrc('suspRecCardHtml'), 'deleteSusp(', '删除按钮');
});

console.log('\n=== ② 数据链路 ===');
const ssStart = html.indexOf('const STATE_SCHEMA');
const STATE_SCHEMA = eval('(' + html.slice(ssStart, html.indexOf('\n];', ssStart) + 3).replace('const STATE_SCHEMA = ', '').replace(/;\s*$/, '') + ')');
t('STATE_SCHEMA：休学四字段 cfs:1 且 ms 策略齐备', () => {
  const keys = STATE_SCHEMA.map(f => f.key);
  ['suspensions', 'suspensionsAt', 'nextSuspensionId', 'suspensionDeleted'].forEach(k => {
    ok(keys.includes(k), '缺字段 ' + k);
  });
  const by = k => STATE_SCHEMA.find(f => f.key === k);
  eq(by('suspensions').cfs, 1, 'suspensions cfs');
  eq(by('suspensions').ms, 'suspensions', 'suspensions ms');
  eq(by('suspensionsAt').ms, 'tsNewer', 'suspensionsAt ms');
  eq(by('nextSuspensionId').ms, 'max1', 'nextSuspensionId ms');
  eq(by('suspensionDeleted').tomb, 1, 'suspensionDeleted tomb');
  eq(by('suspensionDeleted').ms, 'tsmap', 'suspensionDeleted ms');
  has(html, 'suspensions:msSuspensions,', 'MERGE_ST 注册');
});
t('loadData 手写读取四字段（漏读 = 刷新即冻结状态丢失）', () => {
  const src = fnSrc('loadData');
  has(src, 'state.suspensions = Array.isArray(d.suspensions) ? d.suspensions : [];', 'suspensions');
  has(src, 'state.suspensionsAt = Number(d.suspensionsAt) || 0;', 'suspensionsAt');
  has(src, 'state.nextSuspensionId = d.nextSuspensionId || 1;', 'nextSuspensionId');
  has(src, 'state.suspensionDeleted = (d.suspensionDeleted && typeof d.suspensionDeleted === \'object\') ? d.suspensionDeleted : {};', 'suspensionDeleted');
  has(src, '!state.suspensionDeleted[x.id]', '墓碑自愈过滤');
});
t('结构性内容指纹：structFpOf 与 stampStructural 都纳管 suspensions', () => {
  has(fnSrc('structFpOf'), 'suspensions: JSON.stringify(state.suspensions || [])', 'structFpOf');
  has(fnSrc('stampStructural'), 'state.suspensionsAt = bump(state.suspensionsAt)', 'stampStructural');
});

console.log('\n=== ③ 纯函数行为（抽取真实实现） ===');
function makeApi(){
  const src = ['suspToday', 'suspStateOf', 'suspActiveOf', 'isStudentSuspended', 'suspendedIdsSet',
    'suspendedCount', 'activeStudents', 'suspDayNum', 'suspDaysBetween'].map(fnSrc).join('\n');
  return new Function('state', 'localDateStr', src + '\nreturn { suspStateOf, suspActiveOf, isStudentSuspended, suspendedIdsSet, suspendedCount, activeStudents, suspDaysBetween };');
}
t('suspStateOf 派生态：active / overdue（到期未复学仍冻结）/ returned', () => {
  const api = makeApi()({ students: [], suspensions: [] }, () => '2026-12-17');
  eq(api.suspStateOf({ status: 'active', startDate: '2026-12-01', endDate: '2027-06-30' }), 'active', '未到期');
  eq(api.suspStateOf({ status: 'active', startDate: '2026-12-01', endDate: '2026-12-10' }), 'overdue', '已过预计复学日');
  eq(api.suspStateOf({ status: 'returned', startDate: '2026-09-01', returnDate: '2026-09-29' }), 'returned', '已复学');
  eq(api.suspStateOf({ status: 'active', startDate: '2026-12-01' }), 'active', '未填预计复学日');
});
t('冻结集合：active / overdue 都算休学中；returned 不算；activeStudents 排除休学生', () => {
  const st = {
    students: [{ id: 1, name: '甲' }, { id: 2, name: '乙' }, { id: 3, name: '丙' }, { id: 4, name: '丁' }],
    suspensions: [
      { id: 1, studentId: 1, startDate: '2026-12-01', endDate: '2027-06-30', status: 'active' },
      { id: 2, studentId: 2, startDate: '2026-12-01', endDate: '2026-12-10', status: 'active' },
      { id: 3, studentId: 3, startDate: '2026-09-01', endDate: '2026-09-30', status: 'returned', returnDate: '2026-09-29' }
    ]
  };
  const api = makeApi()(st, () => '2026-12-17');
  eq(api.isStudentSuspended(1), true, '正常休学中');
  eq(api.isStudentSuspended(2), true, '逾期未复学仍冻结');
  eq(api.isStudentSuspended(3), false, '已复学解冻');
  eq(api.isStudentSuspended(4), false, '从无休学记录');
  eq(Object.keys(api.suspendedIdsSet()).sort().join(','), '1,2', '冻结集合');
  eq(api.suspendedCount(), 2, '休学中人数');
  eq(api.activeStudents().map(s => s.id).join(','), '3,4', '在册名单');
  eq(api.suspDaysBetween('2026-12-17', '2027-01-17'), 31, '天数（本地日口径）');
});
t('登记 → 冻结 → 复学 全链路（内存模拟）', () => {
  const st = { students: [{ id: 1, name: '甲' }, { id: 2, name: '乙' }], suspensions: [] };
  const api = makeApi()(st, () => '2026-12-17');
  st.suspensions.push({ id: 1, studentId: 1, startDate: '2026-12-17', endDate: '', status: 'active', returnDate: '' });
  eq(api.activeStudents().map(s => s.id).join(','), '2', '登记后移出名单');
  // 复学动作（与 resumeSusp 同字段）
  st.suspensions[0].status = 'returned';
  st.suspensions[0].returnDate = '2026-12-17';
  eq(api.activeStudents().map(s => s.id).join(','), '1,2', '复学后回到名单');
  eq(st.students.length, 2, '学号/学分记录原样保留（休学不是退学）');
});

console.log('\n=== ④ 云合并行为 ===');
const msSuspensions = new Function('mergeTsMap', fnSrc('mergeTsMap') + '\n' + fnSrc('msSuspensions') + '\nreturn msSuspensions;')(fnSrc('mergeTsMap') ? new Function('return ' + fnSrc('mergeTsMap'))() : null);
t('整表取新：suspensionsAt 较新者胜（复学结果必须能传到其他设备）', () => {
  const m1 = {};
  msSuspensions(m1, { suspensions: [{ id: 1, status: 'active' }], suspensionsAt: 100, suspensionDeleted: {} },
                    { suspensions: [{ id: 1, status: 'returned', returnDate: '2026-12-20' }], suspensionsAt: 200, suspensionDeleted: {} });
  eq(m1.suspensions[0].status, 'returned', '云端更新胜');
  const m2 = {};
  msSuspensions(m2, { suspensions: [{ id: 1, status: 'returned' }], suspensionsAt: 300, suspensionDeleted: {} },
                    { suspensions: [{ id: 1, status: 'active' }], suspensionsAt: 200, suspensionDeleted: {} });
  eq(m2.suspensions[0].status, 'returned', '本机更新胜');
});
t('墓碑：并集取大 + 过滤已删记录（云端旧副本不复活）', () => {
  /* smartMergeData 里 merged = 本地深拷贝，所以 merged 起点自带本地墓碑 */
  const m = { suspensionDeleted: { 1: 50 } };
  msSuspensions(m, { suspensions: [{ id: 1 }, { id: 2 }], suspensionsAt: 300, suspensionDeleted: { 1: 50 } },
                    { suspensions: [{ id: 1 }, { id: 3 }], suspensionsAt: 100, suspensionDeleted: { 2: 900 } });
  eq(m.suspensionDeleted[1], 50, '墓碑 1');
  eq(m.suspensionDeleted[2], 900, '墓碑并集');
  eq(m.suspensions.length, 0, '被墓碑命中的记录一律剔除');
});

console.log('\n=== ⑤ 契约动作 ===');
t('confirmSuspend：日期校验 + cmConfirm 确认 + 写记录 + 立即推送', () => {
  const src = fnSrc('confirmSuspend');
  has(src, '请先勾选要休学的学生', '未选拦截');
  has(src, '请填写休学开始日期', '缺开始日期拦截');
  has(src, '预计复学日期不能早于休学开始日期', '日期顺序校验');
  has(src, 'cmConfirm(', '应用内确认框');
  has(src, 'startDate: start, endDate: end, reason: reason, status: \'active\', returnDate: \'\'', '记录字段');
  has(src, 'id: state.nextSuspensionId++', '自增 id');
  has(src, 'withImmediatePush(function(){ saveData(); })', '登记后立即推送');
  has(src, 'renderAll();', '登记后刷新');
});
t('resumeSusp：确认 → status=returned + returnDate=今日 + 立即推送', () => {
  const src = fnSrc('resumeSusp');
  has(src, 'cmConfirm(', '应用内确认框');
  has(src, "r.status = 'returned';", '写复学状态');
  has(src, 'r.returnDate = today;', '写复学日期');
  has(src, 'withImmediatePush(function(){ saveData(); })', '复学后立即推送');
});
t('deleteSusp：墓碑 + 移除记录 + 正在休学中的强提醒', () => {
  const src = fnSrc('deleteSusp');
  has(src, 'state.suspensionDeleted[r.id] = Date.now();', '墓碑');
  has(src, 'state.suspensions = (state.suspensions || []).filter', '移除记录');
  has(src, '立即解除冻结', '在休提醒');
  has(src, 'withImmediatePush(function(){ saveData(); })', '立即推送');
});

console.log('\n=== ⑥ 冻结覆盖面（各触点必须过滤/阻断） ===');
t('学生名单 renderTable：排除休学生 + 计数提示休学人数', () => {
  const src = fnSrc('renderTable');
  has(src, 'suspendedIdsSet', '休学集合');
  has(src, '!__susp[s.id]', '名单过滤');
  has(src, '人休学中', '计数提示');
});
t('首页：统计卡/排行/分布/评语总数 与 今日实到都排除休学生', () => {
  const d = fnSrc('renderDashboard');
  has(d, 'activeStudents()', '首页统计');
  has(d, 'activeStudents().length', '评语总数分母');
  const pr = fnSrc('renderDashPresence');
  has(pr, 'activeStudents()', '今日实到');
  has(pr, 'suspendedCount', '休学人数副标题');
  has(pr, '休学 ', '副标题文案');
});
t('点名：点名墙顺序与抽人池排除休学生', () => {
  has(fnSrc('rcOrderedStudents'), 'activeStudents()', '点名墙');
  has(fnSrc('rcCandidates'), 'activeStudents()', '抽人池');
});
t('预警扫描 / 月度结算 / 兑换 / 结算预览：休学生不生成预警、不定档发币、不可花币', () => {
  has(fnSrc('cbScanAlerts'), 'isStudentSuspended(s.id)', '预警扫描');
  has(fnSrc('cbDoSettle'), 'isStudentSuspended(s.id)', '月度结算');
  has(fnSrc('cbDoSettleUI'), 'isStudentSuspended(s.id)', '结算预览');
  has(fnSrc('cbRedeemUI'), 'isStudentSuspended', '兑换门禁');
  has(fnSrc('renderBankPage'), 'activeStudents()', '银行统计名单');
  has(fnSrc('cbStoreSearchInput'), 'isStudentSuspended', '商店候选');
});
t('值日 / 座次 / 班委 / 档案 / 处分下拉 / 荣誉 / 成绩 / 评语都排除休学生', () => {
  has(fnSrc('dutyTeamPlan'), 'suspendedIdsSet', '值日分组');
  has(fnSrc('dutyNextFrom'), 'isStudentSuspended', '值日轮次队列');
  has(fnSrc('seatClick'), 'isStudentSuspended', '排座候选');
  has(fnSrc('autoSeat'), 'activeStudents', '自动排座');
  has(fnSrc('openCommitteeSelect'), 'isStudentSuspended', '班委任命候选');
  has(fnSrc('dutyMemClick'), 'isStudentSuspended', '值日换人候选');
  has(fnSrc('renderProfileList'), 'isStudentSuspended', '档案名单');
  has(fnSrc('dsOpenEdit'), 'isStudentSuspended', '处分下拉');
  has(fnSrc('renderGrades'), 'activeStudents()', '成绩排行');
  has(fnSrc('cmtListHtml'), 'activeStudents()', '评语名单');
  has(fnSrc('renderCommentWrite'), 'activeStudents()', '评语统计');
  has(html, "pool: bySid((typeof activeStudents === 'function') ? activeStudents() : (state.students || [])),", '荣誉个人候选');
});
t('名单同步豁免：休学生不会被当作「班级有而名单没有」误删', () => {
  const src = fnSrc('previewRosterSync');
  has(src, 'plan.removes = plan.removes.filter(function(r){ return !(typeof isStudentSuspended === \'function\' && isStudentSuspended(r.id)); });', '移除清单豁免');
});
t('删除学生：连带清掉 TA 的休学记录并记墓碑', () => {
  const src = fnSrc('deleteStudent');
  has(src, 'state.suspensionDeleted[r.id] = Date.now()', '记墓碑');
  has(src, 'state.suspensions = (state.suspensions || []).filter(function(r){ return r && r.studentId !== id; })', '清记录');
});

console.log('\n=== ⑦ 汇总 ===');
console.log('通过 ' + pass + ' 项，失败 ' + fail + ' 项');
process.exit(fail > 0 ? 1 : 0);
