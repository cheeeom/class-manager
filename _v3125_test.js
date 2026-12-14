/* v3.12.5 回归测试：纪律处分
 * 设计定稿：2026-11-25 调研 + 2026-12-11 老板拍板（五档含开除 / 期满转待办 /
 *          学生端只做网页版 / 事由按条勾选可见 / 升格必须用户手动确认）
 * 本套件钉的契约：
 * ① 五档常量、顺序、开除无考察期
 * ② 日历月加法末日截断（1-31 + 1 月 = 2-28/29，不是 3-1）
 * ③ 状态是**派生**的：expired 绝不写进 status（时间函数写进数据 = 跨设备立刻不一致）
 * ④ 升格判定 |扣分| >= 阈值（含等于）；期满后不算；hitOpIds 去重；开除不可自动升格
 * ⑤ 行为限制五开关 + 开除学籍不参与限制
 * ⑥ schema 五字段 / 独立版本戳 / 墓碑 / 整表取新
 * ⑦ 导出项存在但默认不勾
 * 用法：node _v3125_test.js
 */
const fs = require('fs');
const html = fs.readFileSync(__dirname + '/index.html', 'utf8').replace(/\r\n/g, '\n');
const portal = fs.readFileSync(__dirname + '/portal/index.html', 'utf8').replace(/\r\n/g, '\n');
let pass = 0, fail = 0;
function t(name, fn){
  try{ fn(); pass++; console.log('  ✅ ' + name); }
  catch(e){ fail++; console.log('  ❌ ' + name + ' — ' + e.message); }
}
function eq(a, b, what){ if(a !== b) throw new Error((what || '') + '期望 ' + JSON.stringify(b) + '，实际 ' + JSON.stringify(a)); }
function ok(c, what){ if(!c) throw new Error(what || '断言失败'); }
function has(s, sub, what){ if(s.indexOf(sub) < 0) throw new Error((what || '') + '缺少 "' + sub.slice(0, 70) + '"'); }

function grabFn(name){
  const sig = 'function ' + name + '(';
  const i = html.indexOf(sig);
  if(i < 0) throw new Error('找不到函数 ' + name);
  const lines = html.slice(i).split('\n');
  let d = 0, began = false, out = [];
  for(const ln of lines){
    for(const ch of ln){ if(ch === '{'){ d++; began = true; } else if(ch === '}') d--; }
    out.push(ln);
    if(began && d === 0) break;
  }
  return out.join('\n');
}
function grabVar(name){
  const i = html.indexOf('var ' + name + ' =');
  if(i < 0) throw new Error('找不到变量 ' + name);
  const j = html.indexOf('];', i);
  return html.slice(i, j + 2);
}

/* ---------- 沙箱：规则引擎（纯函数段，整段抽出） ---------- */
const SRC = [
  grabVar('DS_LEVELS'),
  grabFn('defaultDisciplineSetting'),
  grabFn('dsLevelOf'), grabFn('dsRank'), grabFn('dsLevelName'), grabFn('dsNextLevel'), grabFn('dsCanEscalateTo'),
  grabFn('ds2'), grabFn('dsDayOf'), grabFn('dsAddMonths'), grabFn('dsTermEndOf'),
  grabFn('dsStateOf'), grabFn('dsActiveListOf'), grabFn('dsWorstOf'), grabFn('dsRestricted'),
  grabFn('dsRemainDays'), grabFn('dsEscalateHit'), grabFn('dsStats'),
  /* v3.12.6 事由助手（dsSemesterStartDay 内的 gradeTermStartTs 走 typeof 守卫，沙箱里缺失即不按学期筛） */
  grabFn('dsSemesterStartDay'), grabFn('dsSevereOpsOf'), grabFn('dsHitLine'), grabFn('dsEscalatedOpIds'),
  'return { DS_LEVELS, defaultDisciplineSetting, dsLevelOf, dsRank, dsLevelName, dsNextLevel, dsCanEscalateTo,',
  '         ds2, dsDayOf, dsAddMonths, dsTermEndOf, dsStateOf, dsActiveListOf, dsWorstOf,',
  '         dsRestricted, dsRemainDays, dsEscalateHit, dsStats };'
].join('\n');

function makeSandbox(st, ops, today){
  const liveOps = ops => (ops || []).filter(o => !(o && o.state === 'revoked'));
  const todayStr = () => today;
  return new Function('state', 'liveOps', 'todayStr', SRC)(st, liveOps, todayStr);
}

const TODAY = '2026-12-11';
function baseState(extra){
  return Object.assign({
    students: [{ id: 1, name: '张三' }, { id: 2, name: '李四' }],
    operations: [],
    disciplines: [],
    disciplineSetting: null
  }, extra || {});
}
const S0 = makeSandbox(baseState(), [], TODAY);

console.log('=== ① 五档与考察期 ===');
t('五档顺序与名称：警告 / 严重警告 / 记过 / 留校察看 / 开除学籍', () => {
  eq(S0.DS_LEVELS.map(l => l.key).join(','), 'warn,serious,demerit,probation,expel');
  eq(S0.DS_LEVELS.map(l => l.name).join(','), '警告,严重警告,记过,留校察看,开除学籍');
});
t('没有「记大过」档（2026-12-11 明确去掉，11-25 方案里的 major 作废）', () => {
  ok(!S0.DS_LEVELS.some(l => l.key === 'major' || l.name === '记大过'), '不该存在记大过');
});
t('开除学籍无考察期（months=0）；其余四级按设置取默认 2/3/6/12', () => {
  eq(S0.DS_LEVELS.find(l => l.key === 'expel').months, 0);
  eq(S0.dsTermEndOf('expel', '2026-12-11'), '');
  eq(S0.dsTermEndOf('warn', '2026-12-11'), '2027-02-11');
  eq(S0.dsTermEndOf('serious', '2026-12-11'), '2027-03-11');
  eq(S0.dsTermEndOf('demerit', '2026-12-11'), '2027-06-11');
  eq(S0.dsTermEndOf('probation', '2026-12-11'), '2027-12-11');
});
t('下一级链：警告→严重警告→记过→留校察看→开除；开除无下一级', () => {
  eq(S0.dsNextLevel('warn'), 'serious');
  eq(S0.dsNextLevel('serious'), 'demerit');
  eq(S0.dsNextLevel('demerit'), 'probation');
  eq(S0.dsNextLevel('probation'), 'expel');
  eq(S0.dsNextLevel('expel'), null);
});

console.log('\n=== ② 日历月加法（末日截断） ===');
t('1-31 加 1 个月 = 2-28（平年），不是 3-1', () => {
  eq(S0.dsAddMonths('2027-01-31', 1), '2027-02-28');
  eq(S0.dsAddMonths('2028-01-31', 1), '2028-02-29');   // 闰年
});
t('8-31 加 1 个月 = 9-30；12-15 加 3 个月跨年 = 次年 3-15', () => {
  eq(S0.dsAddMonths('2026-08-31', 1), '2026-09-30');
  eq(S0.dsAddMonths('2026-12-15', 3), '2027-03-15');
});
t('非法输入返回空串（不抛异常）', () => {
  eq(S0.dsAddMonths('', 2), '');
  eq(S0.dsAddMonths('2026/12/11', 2), '');
});

console.log('\n=== ③ 状态是派生的（expired 不写进 status） ===');
const D = (o) => Object.assign({
  id: 1, studentId: 1, studentName: '张三', level: 'warn', at: '2026-12-11',
  termStart: '2026-12-11', termEnd: '2027-02-11', status: 'active',
  reason: '旷课一节', evidence: '', guardianAt: '', approvalNo: '',
  reasonVisible: true, hitOpIds: [], escalatedFrom: null, escalatedTo: null,
  releasedAt: '', releaseKind: '', releaseNote: '', revokedAt: '', revokeNote: '',
  createdAt: 0, updatedAt: 0
}, o || {});
t('考察期内 → active；过了 termEnd → 派生 expired（status 字段仍是 active）', () => {
  const d = D();
  eq(S0.dsStateOf(d, '2026-12-20'), 'active');
  eq(S0.dsStateOf(d, '2027-02-12'), 'expired');
  eq(d.status, 'active', 'status 字段不许被改写：');
});
t('开除学籍永远 active（无考察期，不转待办）', () => {
  const d = D({ level: 'expel', termEnd: '', at: '2020-01-01' });
  eq(S0.dsStateOf(d, '2030-01-01'), 'active');
});
t('released / revoked / escalated 是终态，不受日期影响', () => {
  eq(S0.dsStateOf(D({ status: 'released' }), '2030-01-01'), 'released');
  eq(S0.dsStateOf(D({ status: 'revoked' }), '2030-01-01'), 'revoked');
  eq(S0.dsStateOf(D({ status: 'escalated' }), '2030-01-01'), 'escalated');
});
t('只剩剩余天数计算：期满为负 / 开除为 null', () => {
  eq(S0.dsRemainDays(D(), '2026-12-11'), 62);
  eq(S0.dsRemainDays(D(), '2027-03-01'), -18);
  eq(S0.dsRemainDays(D({ level: 'expel', termEnd: '' }), '2026-12-11'), null);
});

console.log('\n=== ④ 升格判定 ===');
const OP = (id, amount, day, sid) => ({ id, studentId: sid || 1, amount, reason: '违禁品烟酒手机', time: Date.parse(day + 'T10:00:00') });
t('单次扣 10 分（含等于）→ 命中；扣 9 分不命中（边界必须是 >=，否则 −10 那档永远不触发）', () => {
  const st = baseState({ disciplines: [D()], operations: [OP(1, -10, '2026-12-20')] });
  const S = makeSandbox(st, [], TODAY);
  const hit = S.dsEscalateHit(st.disciplines[0]);
  ok(hit, '扣 10 分应命中');
  eq(hit.next, 'serious');
  const st2 = baseState({ disciplines: [D()], operations: [OP(1, -9, '2026-12-20')] });
  const S2 = makeSandbox(st2, [], TODAY);
  eq(S2.dsEscalateHit(st2.disciplines[0]), null, '扣 9 分不该命中：');
});
t('处分生效**之前**的扣分不算（考察期从 termStart 起）', () => {
  const st = baseState({ disciplines: [D()], operations: [OP(1, -20, '2026-12-01')] });
  const S = makeSandbox(st, [], TODAY);
  eq(S.dsEscalateHit(st.disciplines[0]), null);
});
t('考察期满之后的扣分不算升级依据', () => {
  const st = baseState({ disciplines: [D()], operations: [OP(1, -20, '2027-03-01')] });
  const S = makeSandbox(st, [], TODAY);
  eq(S.dsEscalateHit(st.disciplines[0]), null);
});
t('加分流不参与（只看 amount < 0）', () => {
  const st = baseState({ disciplines: [D()], operations: [OP(1, 15, '2026-12-20')] });
  const S = makeSandbox(st, [], TODAY);
  eq(S.dsEscalateHit(st.disciplines[0]), null);
});
t('hitOpIds 已消化的流水不重复触发（否则每次打开面板都弹一次建议）', () => {
  const st = baseState({ disciplines: [D({ hitOpIds: [1] })], operations: [OP(1, -10, '2026-12-20')] });
  const S = makeSandbox(st, [], TODAY);
  eq(S.dsEscalateHit(st.disciplines[0]), null);
});
t('已撤销的扣分流水不算（liveOps 过滤）', () => {
  const op = OP(1, -10, '2026-12-20'); op.state = 'revoked';
  const st = baseState({ disciplines: [D()], operations: [op] });
  const S = makeSandbox(st, [], TODAY);
  eq(S.dsEscalateHit(st.disciplines[0]), null);
});
t('累计口径默认关闭；打开后累计达阈值也命中', () => {
  const ops = [OP(1, -5, '2026-12-15'), OP(2, -5, '2026-12-18'), OP(3, -5, '2026-12-20')];
  const st = baseState({ disciplines: [D()], operations: ops });
  const S = makeSandbox(st, [], TODAY);
  eq(S.dsEscalateHit(st.disciplines[0]), null, '默认关闭时不该命中：');
  const st2 = baseState({ disciplines: [D()], operations: ops,
    disciplineSetting: Object.assign(S.defaultDisciplineSetting(), { cumulativeOn: true, cumulativeThreshold: 15 }) });
  const S2 = makeSandbox(st2, [], TODAY);
  const hit = S2.dsEscalateHit(st2.disciplines[0]);
  ok(hit && hit.kind === 'cumulative', '累计 15 分应命中');
});
t('开除学籍不再检测升格（已是最高档）', () => {
  const st = baseState({ disciplines: [D({ level: 'expel', termEnd: '' })], operations: [OP(1, -50, '2026-12-20')] });
  const S = makeSandbox(st, [], TODAY);
  eq(S.dsEscalateHit(st.disciplines[0]), null);
});
t('开除学籍不可自动升格进入（dsCanEscalateTo 恒假）', () => {
  eq(S0.dsCanEscalateTo('expel'), false);
  eq(S0.dsCanEscalateTo('probation'), true);
});

console.log('\n=== ⑤ 行为限制 ===');
t('五个开关默认值：兑换/荣誉/定档冻结，发币/座次不冻结', () => {
  const s = S0.defaultDisciplineSetting();
  eq(s.freezeExchange, true); eq(s.freezeHonor, true); eq(s.freezeRewardTier, true);
  eq(s.freezeCoin, false); eq(s.freezeSeating, false);
});
t('生效中 → 受限；期满待办结 → 不再受限（老板定的「期满限制自动停止」）', () => {
  const st = baseState({ disciplines: [D()] });
  const S = makeSandbox(st, [], '2026-12-20');
  eq(S.dsRestricted(1, 'exchange'), true);
  const S2 = makeSandbox(st, [], '2027-02-12');
  eq(S2.dsRestricted(1, 'exchange'), false, '期满后不该再受限：');
});
t('开除学籍不参与限制判定（人已离校，限制没有意义）', () => {
  const st = baseState({ disciplines: [D({ level: 'expel', termEnd: '' })] });
  const S = makeSandbox(st, [], TODAY);
  eq(S.dsRestricted(1, 'exchange'), false);
});
t('开关关掉后立刻放行（设置是即时的，不是写死在记录里）', () => {
  const st = baseState({ disciplines: [D()],
    disciplineSetting: Object.assign(S0.defaultDisciplineSetting(), { freezeExchange: false }) });
  const S = makeSandbox(st, [], TODAY);
  eq(S.dsRestricted(1, 'exchange'), false);
});
t('无处分的学生不受任何限制', () => {
  const st = baseState();
  const S = makeSandbox(st, [], TODAY);
  eq(S.dsRestricted(2, 'exchange'), false);
});

console.log('\n=== ⑥ 页面契约 ===');
t('侧边栏 / 移动抽屉 / pageTitles / navigateTo 四处入口齐全', () => {
  has(html, 'data-page="discipline"', '侧边栏入口');
  has(html, "navigateTo('discipline')", '移动抽屉入口');
  has(html, "discipline:'纪律处分'", 'pageTitles');
  has(html, "if(page==='discipline') renderDiscipline();", 'navigateTo 分发');
  has(html, 'id="page-discipline"', '页面容器');
});
t('两个弹窗存在：新增编辑 / 通用文本确认', () => {
  has(html, 'id="dsEditModal"', '编辑弹窗');
  has(html, 'id="dsEditBody"', '编辑弹窗内容区');
  has(html, 'id="dsTextModal"', '文本确认弹窗');
  has(html, 'id="dsTextInput"', '文本输入框');
});
t('开除学籍必须填审批文号（源码层拦截，绕过 UI 也拦得住）', () => {
  has(html, "if(level === 'expel' && !approvalNo){", '文号必填守卫');
  has(html, '确认对「', '二次确认文案');
});
t('重大操作全部走用户确认：升格 / 解除 / 撤销 / 删除 都有 confirm 或专用弹窗', () => {
  has(html, 'if(!confirm(msg)) return;', '升格确认');
  has(html, "if(kind === 'expire')", '期满办结分支');
  has(html, 'function dsRevoke(id)', '撤销入口');
  has(html, '这是硬删除', '删除警告文案');
});
t('开除学籍永远不给一键升格（只提示走审批）+ 到期上限由 autoMaxLevel 卡住', () => {
  has(html, "if(!hit.canAuto){", '到顶分支');
  has(html, '开除学籍属重大处分，系统不自动执行', '提示文案');
  has(html, 'dsCanEscalateTo', '上限判定');
});
t('同一学生已有生效处分时，新增第二条会先提醒「应该走升格」', () => {
  has(html, '已有生效中的处分', '重复处分提示');
});

console.log('\n=== ⑦ 数据层 ===');
t('schema 五字段齐备且全部 cfs:1（少一个就换设备丢数据）', () => {
  const keys = ['disciplines','disciplinesAt','nextDisciplineId','disciplineDeleted','disciplineSetting'];
  keys.forEach(k => {
    has(html, "key:'" + k + "'", 'schema 缺 ' + k);
  });
  eq((html.match(/key:'disciplines'/g) || []).length, 1);
});
t('disciplinesAt 是独立版本戳，走内容指纹差分（不许借别人的戳）', () => {
  has(html, "disciplines: JSON.stringify(state.disciplines || [])", '指纹');
  has(html, 'if(fp.disciplines !== _structFp.disciplines){ state.disciplinesAt = bump(state.disciplinesAt);', '打戳');
});
t('整表取新 + 墓碑过滤（在地上删掉的记录不会被云端旧副本并集回来）', () => {
  has(html, 'function msDisciplines(', '合并策略');
  has(html, 'merged.disciplineDeleted = mergeTsMap(', '墓碑并集');
  has(html, 'merged.disciplines = pick.filter(function(d){ return d && !del[d.id]; });', '墓碑过滤');
  has(html, 'disciplines:msDisciplines,', 'MERGE_ST 注册');
  has(html, 'disciplineSet:msDisciplineSetting,', '设置策略注册');
});
t('loadData 逐字段读取（漏读 = 刷新即静默清空，v3.7.5 血案）', () => {
  has(html, 'state.disciplines = Array.isArray(d.disciplines) ? d.disciplines : [];', '读 disciplines');
  has(html, 'state.disciplineSetting = Object.assign(defaultDisciplineSetting()', '读设置');
  has(html, 'state.disciplineDeleted = (d.disciplineDeleted && typeof d.disciplineDeleted', '读墓碑');
});

console.log('\n=== ⑧ 展示与导出 ===');
t('学生档案有处分折叠区，且标题带徽章', () => {
  has(html, '<svg class="ic"><use href="#i-shield"/></svg> 处分记录（', '档案分区');
  has(html, 'id="pfDsBody"', '折叠体');
  has(html, '${dsMiniBadgeOf(s.id)}', '档案标题徽章');
});
t('徽章出现在学生管理表格与成绩表（老师侧），公示页不出现', () => {
  has(html, '<td style="cursor:pointer" onclick="openDetailPanel(${s.id})">${escapeHtml(s.name)}${dsMiniBadgeOf(s.id)}', '学生表格徽章');
  has(html, '">${r.stu.name}</span>${dsMiniBadgeOf(r.stu.id)}</td>', '成绩表徽章');
  const pubSeg = html.slice(html.indexOf('function renderPublicity'), html.indexOf('function renderPublicity') + 6000);
  ok(pubSeg.indexOf('dsMiniBadgeOf') < 0 && pubSeg.indexOf('ds-chip') < 0, '公示页不得出现处分标记（公开处刑）');
});
t('导出加「处分记录」项，且**默认不勾**', () => {
  has(html, "{ key:'discipline', name:'处分记录' }", '导出项');
  has(html, 'discipline:false', '默认不勾');
});
t('导出表格不带扣分流水明细（与书面处分文件同口径）', () => {
  has(html, "'学号','姓名','处分级别','决定日期','考察期起','考察期止','状态','事由','依据','告知家长','审批文号','解除/撤销说明'", '表头');
});
t('设置页有处分制度卡，六项参数 + 六个开关', () => {
  has(html, 'id="dsSettingBody"', '设置卡容器');
  has(html, "dssSel('dsSingleThr'", '单次阈值（v3.12.6 起由 dssSel 工厂生成 id）');
  has(html, "dssSel('dsCumThr'", '累计阈值（v3.12.6 起由 dssSel 工厂生成 id）');
  has(html, "dssSel('dsEarlyDays'", '提前解除天数（dssSel 工厂生成）');
  has(html, 'id="dsAutoMax"', '升格上限');
  /* v3.12.6 重排后：累计开关是内联 <input id="dsCumOn">，其余五个由 dssSw() 工厂生成。
     两种写法都要认（同一张卡，别让工厂化把守卫蒙住）。 */
  has(html, 'id="dsCumOn"', '开关 CumOn');
  ['FreezeExchange','FreezeHonor','FreezeRewardTier','FreezeCoin','FreezeSeating'].forEach(k => {
    has(html, "dssSw('ds" + k + "'", '开关 ' + k);
  });
});
t('设置保存的 id→字段映射是显式的（CumOn 硬转小写会变 cumOn，静默丢设置）', () => {
  has(html, "CumOn:'cumulativeOn'", '显式映射');
});
t('冻结接入三个真实动作：兑换 / 月度定档 / 荣誉提示', () => {
  has(html, "dsRestricted(s.id, 'exchange')", '兑换拦截');
  has(html, "dsRestricted(s.id, 'rewardTier')", '定档拦截');
  has(html, 'dsRestrictedHonorAny(persons)', '荣誉提示');
});

console.log('\n=== ⑨ 学生端字段（只做网页版，桌面版入口已下线） ===');
t('portal 下发字段按条控制事由可见性', () => {
  const pay = grabFn('buildPortalPayload');
  has(pay, 'disc: (function(){', 'payload 带 disc 字段');
  has(pay, 'if(String(d.studentId) !== String(s.id)) return false;', '只发本人的');
  has(pay, 'if(String(d.status || \'\') === \'revoked\') return false;', '撤销记录不外发');
  has(pay, 'if(d.reasonVisible) row.why = String(d.reason || \'\');', '事由按条开关');
  has(pay, 'st: (typeof dsStateOf === \'function\') ? dsStateOf(d) :', '下发派生态而非写入态');
});
t('内部信息不下发：依据 / 审批文号 / 扣分流水不进学生端', () => {
  /* 先剥注释再查：注释里点名这些字段是「解释为什么不发」，不能算命中 */
  const pay = grabFn('buildPortalPayload')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  ok(pay.indexOf('approvalNo') < 0, '审批文号不得下发');
  ok(pay.indexOf('evidence') < 0, '处分依据不得下发');
  ok(pay.indexOf('hitOpIds') < 0, '升格消耗的扣分 id 不得下发');
});
t('学生端「我的」页有处分卡片，红点进页即消', () => {
  has(portal, 'function dsxRowHtml(', '行渲染');
  has(portal, 'var dl = dsxList();', '我的页挂载');
  has(portal, 'dsxRenderDot();', '红点渲染');
  has(portal, "if(_view === 'me') dsxMarkSeen(); else dsxRenderDot();", '进页标记已读');
  has(portal, '事由未公开', '未勾可见时的兜底文案');
  has(portal, '一切以学校书面处分文件为准', '免责声明');
});
t('学生端五档配色走令牌，暗色另配一套（不许硬编码单色）', () => {
  ['warn', 'serious', 'demerit', 'probation', 'expel'].forEach(k => {
    has(portal, '--dsx-' + k + '-bg', '亮色令牌 ' + k);
  });
  const dark = portal.slice(portal.indexOf('prefers-color-scheme: dark'));
  has(dark.slice(0, 1200), '--dsx-expel-fg', '暗色覆盖');
  has(portal, '.dsx-chip.dsx-expel{background:var(--dsx-expel-bg);color:var(--dsx-expel-fg)}', '胶囊用令牌');
});

t('发布成功必须写 discAt 水位（不写 = 未发布提醒永远亮着）', () => {
  has(html, 'discAt: nowAt,', '发布时记录水位');
  has(html, 'Number(pub.discAt) || 0', '计数时读水位');
});

t('列表排序：期满待办必须排最前（权重表 expired=0，`|| 9` 会把它甩到最后）', () => {
  has(html, 'var oa = (order[sa] == null) ? 9 : order[sa];', '权重取值只用 == null 兜底');
  ok(html.indexOf('order[dsStateOf(a, today)] || 9') < 0, '旧的 || 写法已清除');
  has(html, 'var order = { expired:0, active:1, released:2, revoked:3, escalated:4 };', '权重表');
});

console.log('\n=== ⑩ 事由助手：自动列举本学期严重违纪（v3.12.6） ===');
/* 换一个能注入 gradeTermStartTs 的沙箱：dsSemesterStartDay 用 typeof 守卫，
   沙箱里没这个符号时它返回空串（= 不按学期筛），有就按学期筛。 */
const SRC2 = (function(){
  /* 只改结尾那一处 return {，前面函数体里的 return { kind:... } 不能动 */
  const k = SRC.lastIndexOf('return {');
  return SRC.slice(0, k) + 'return { dsSemesterStartDay, dsSevereOpsOf, dsHitLine, dsEscalatedOpIds,' + SRC.slice(k + 'return {'.length);
})();
function makeSandbox2(st, gts){
  const liveOps = ops => (ops || []).filter(o => !(o && o.state === 'revoked'));
  const todayStr = () => TODAY;
  return new Function('state', 'liveOps', 'todayStr', 'gradeTermStartTs', SRC2)(st, liveOps, todayStr, () => gts);
}
const SOP = (id, sid, amount, day, reason, extra) => Object.assign({
  id, studentId: sid, studentName: '张三', amount, reason,
  time: new Date(day + 'T09:00:00').getTime()
}, extra || {});
const SOPS = [
  SOP(1, 1, -10, '2026-11-20', '违禁品烟酒手机'),          // 严重，本学期
  SOP(2, 1, -9,  '2026-11-25', '课堂顶撞教师'),            // 差一分，不列
  SOP(3, 1, -3,  '2026-12-01', '迟到'),                    // 非严重
  SOP(4, 1,  5,  '2026-12-02', '主动帮同学补习'),          // 加分不是违纪
  SOP(5, 1, -12, '2026-12-05', '翻越校园围墙', { state:'revoked' }),  // 已撤销不列
  SOP(6, 1, -15, '2026-06-10', '考试作弊'),                // 上学期，学期起点后不列
  SOP(7, 2, -20, '2026-12-06', '打架'),                    // 别人家的
  SOP(8, 1, -10, '2026-12-08', '无故旷课半天')             // 严重，本学期，最晚
];

const SEM = new Date('2026-09-01T00:00:00').getTime();
t('只列单次扣分 ≥ 阈值（含等于），非严重 / 加分 / 已撤销 / 别人 一律不列', () => {
  const S = makeSandbox2(Object.assign(baseState(), { operations: SOPS }), SEM);
  const list = S.dsSevereOpsOf(1);
  eq(list.map(x => x.id).join(','), '1,8', '命中集合');
  ok(!list.some(x => x.id === 2), '差一分不算严重违纪');
  ok(!list.some(x => x.id === 4), '加分不是违纪');
  ok(!list.some(x => x.id === 5), '已撤销的不算');
  ok(!list.some(x => x.id === 7), '别的学生的流水不能混进来');
});

t('按本学期筛：学期起点之前的旧账不列（起点 2026-09-01 时 id=6 被排除）', () => {
  const S = makeSandbox2(Object.assign(baseState(), { operations: SOPS }), SEM);
  const list = S.dsSevereOpsOf(1);
  eq(list.map(x => x.id).join(','), '1,8', '本学期严重违纪');
  ok(!list.some(x => x.id === 6), '上学期的作弊不该出现在本学期处分事由里');
});

t('阈值跟随设置：singleThreshold 改成 5，-9 的课堂顶撞也要列出来', () => {
  const st = Object.assign(baseState(), {
    operations: SOPS,
    disciplineSetting: { singleThreshold: 5, cumulativeOn: true, cumulativeThreshold: 15 }
  });
  const S = makeSandbox2(st, SEM);
  const list = S.dsSevereOpsOf(1);
  ok(list.some(x => x.id === 2), '阈值 5 时 -9 算严重');
  ok(!list.some(x => x.id === 3), '阈值 5 时 -3 仍不算');
  eq(list.length, 3, '命中 1 / 2 / 8 三条');
});

t('学期起点未知（0）时不按学期筛：宁可多列让人删，不能悄悄滤掉真违纪', () => {
  const S = makeSandbox2(Object.assign(baseState(), { operations: SOPS }), 0);
  ok(S.dsSemesterStartDay() === '', '无开学日期时起点为空串');
  eq(S.dsSevereOpsOf(1).map(x => x.id).join(','), '6,1,8', '三条全列');
});

t('时间正序：老师从上往下点，事由读起来就是时间线', () => {
  const S = makeSandbox2(Object.assign(baseState(), { operations: SOPS }), SEM);
  const days = S.dsSevereOpsOf(1).map(x => x.day);
  eq(days.join(','), '2026-11-20,2026-12-08');
  ok(days[0] <= days[days.length - 1], '升序');
});

t('写进事由的文字不带分值（处分决定书不写扣几分）', () => {
  const S = makeSandbox2(baseState(), 0);
  const line = S.dsHitLine({ day: '2026-12-08', why: '无故旷课半天', amount: 10 });
  eq(line, '2026-12-08 无故旷课半天。');
  ok(line.indexOf('10') < 0 && line.indexOf('分') < 0, '不得出现分值');
});

t('没有日期也不崩：退化成「事由。」，不留空日期前缀', () => {
  const S = makeSandbox2(baseState(), 0);
  eq(S.dsHitLine({ day: '', why: '翻越围墙', amount: 12 }), '翻越围墙。');
});

t('已被升格消化过的流水能查出来（同一违纪别罚两次）', () => {
  const st = Object.assign(baseState(), {
    disciplines: [
      { id: 1, studentId: 1, hitOpIds: [1] },
      { id: 2, studentId: 1, hitOpIds: [] },
      { id: 3, studentId: 2, hitOpIds: [8, 99] }
    ]
  });
  const S = makeSandbox2(st, 0);
  const used = S.dsEscalatedOpIds();
  ok(used[1] && used[8] && used[99], '三个都记在案');
  ok(!used[2], '没用过的不打标');
});

t('弹窗里真的有这块：容器 + 换学生即刷新 + 点一条/全填 两个入口', () => {
  has(html, '<div id="dsHitWrap"></div>', '事由助手容器');
  has(html, '<select id="dsSid" onchange="dsRenderHitPanel()">', '换学生即重算');
  has(html, 'onclick="dsFillHit(\' + i + \')"', '逐条写入');
  has(html, 'onclick="dsFillAllHits()"', '一键全填');
  has(html, 'dsRenderHitPanel();', '打开弹窗时先渲染一次');
});

t('事由助手只读不写：不产生任何 saveData / 流水写入', () => {
  ['dsRenderHitPanel', 'dsFillHit', 'dsFillAllHits'].forEach(fn => {
    const src = grabFn(fn);
    ok(src.indexOf('saveData') < 0, fn + ' 不许落盘');
    ok(src.indexOf('applyCreditDelta') < 0, fn + ' 不许写流水');
    ok(src.indexOf('.push(') < 0, fn + ' 不许改 state 数组');
  });
});

console.log('\n----------------------------------------');
/* 收尾口径必须与 _runall.js 的正则 `通过 (\d+) 项，失败 (\d+) 项` 对齐，
   否则 runner 只能靠退出码判断，逐条数字读不到。 */
console.log((fail === 0 ? '✅ ' : '❌ ') + 'v3.12.5 纪律处分：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
process.exit(fail ? 1 : 0);
