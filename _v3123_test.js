// [版本无关化 v1] 当版版本号从 sw.js 的 CACHE_NAME 反推；跟版时本文件无需改动。
/* 回归：v3.12.3 学生档案导出（可选内容项 / PNG 或 Excel / 单个或批量）
   ── 需求（老板原话）──
   「班主任工作台网页版中的学生档案 要支持学生档案到导出功能 比如学生的学分 德育流水 学业成绩 成长记录
    学生荣誉等 要可选择导出哪一项或是全部导出 可以导出成 png 图片或者 excel 文件 可以单一导出学生的也可以批量导出」
   ── 本文件管什么 ──
   ① 入口契约：两个按钮 + 弹窗 + 5 个内容项 + 班委模式拦截；
   ② 取数口径：德育/学业/成长/荣誉四条取数函数的**顺序与过滤**（导出是给人从头读的，顺序错了不报错但很难看）；
   ③ Excel：工作表拆分、科目并集列，以及**真的把 xlsx 字节解回来核一遍**（zip 的 CRC 也逐条对）；
   ④ PNG：用「假 ctx」把排版空跑一遍，钉住「不抛异常 + 高度随内容变化 + DPR 放大」。
   ⚠️ 为什么不用 jsdom / canvas：本项目全部回归都是零依赖纯 Node，这里沿用「vm 沙箱 + 假宿主」。
      假 ctx 的 measureText 按「字符数 × 7px」估宽 —— 只验断行逻辑，不验字宽像素。
   运行：node _v3123_test.js */
const fs = require('fs');
const vm = require('vm');
const zlib = require('zlib');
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

/* ---- 按「函数名(签名)」花括号配对抽函数源码（支持传完整签名做锚点） ---- */
function grab(sig) {
  const s = html.indexOf('function ' + sig);
  if (s < 0) throw new Error('未找到函数 ' + sig);
  const lines = html.slice(s).split('\n');
  let depth = 0, began = false, out = [];
  for (const ln of lines) {
    for (const ch of ln) { if (ch === '{') { depth++; began = true; } else if (ch === '}') depth--; }
    out.push(ln);
    if (began && depth === 0) break;
  }
  return out.join('\n');
}
/* ---- 抽出整个导出模块（从模块注释头到 Work Logs 分隔线） ---- */
const MOD_HEAD = '/* ==================== v3.12.3 学生档案导出';
const MOD_END = '/* ==================== Work Logs ====================';
const mStart = html.indexOf(MOD_HEAD);
const mEnd = html.indexOf(MOD_END, mStart);
ok(mStart > 0, '找不到导出模块注释头');
ok(mEnd > mStart, '找不到模块尾分隔线');
const modSrc = html.slice(mStart, mEnd);

/* ---- 依赖函数：一律抽**产品里的真身**，不在这里复写一份 ---- */
const DEPS = [
  'liveOps(ops)', 'sidCmp(a, b)', 'bySid(list)', 'pad2(v)',
  'hasAnySubjectScore(exam, sc)', 'examRankOf(exam, stuId)', 'scoreExamsOfStudent(stuId, range)',
  'examDateTs(exam)', 'filterExamsByRange(exams, range)', 'defaultFullOf(subj)', 'examMaxOf(exam)',
  'gradeTermStartTs()', 'gradeYearStartTs()', 'studentHonorsOf(s)', 'pfSemesterStartTs()'
].map(grab).join('\n\n');

/* ---- 假宿主 ---- */
const TODAY = '2026-12-11';
function fakeCtx() {
  const nop = function () {};
  const ctx = {
    font: '10px x', fillStyle: '', textAlign: 'left', textBaseline: 'alphabetic',
    measureText: function (str) { return { width: String(str == null ? '' : str).length * 7 }; }
  };
  ['setTransform', 'fillRect', 'fillText', 'strokeText', 'save', 'restore', 'beginPath', 'closePath',
   'moveTo', 'lineTo', 'quadraticCurveTo', 'arc', 'fill', 'stroke', 'clip', 'rect', 'clearRect',
   'translate', 'scale'].forEach(function (k) { ctx[k] = nop; });
  return ctx;
}
function fakeCanvas() {
  return { width: 0, height: 0, getContext: function () { return fakeCtx(); }, toBlob: function () {} };
}
const sandbox = {
  state: null,
  TextEncoder: TextEncoder,
  setTimeout: function () {},
  Promise: Promise,
  document: { createElement: function () { return fakeCanvas(); }, getElementById: function () { return null; } },
  window: {},
  URL: { createObjectURL: function () { return 'blob:x'; }, revokeObjectURL: function () {} },
  FileReader: function () {},
  showToast: function () {},
  escapeHtml: function (s) { return String(s == null ? '' : s); },
  todayStr: function () { return TODAY; },
  dormNoOf: function (s) { return (s && s.tags || []).filter(function (x) { return /^\d+栋/.test(x); })[0] || ''; },
  dormGenderOf: function () { return ''; }
};
vm.createContext(sandbox);
vm.runInContext(DEPS + '\n\n' + modSrc, sandbox);
const M = (n) => sandbox[n];

/* ---- 造数据：两名学生 / 三条流水 / 两场考试 / 两条荣誉 / 两条成长记录 ---- */
const TERM_START = new Date(2026, 8, 1).getTime();
function buildState() {
  return {
    className: '高一(1)班',
    semester: { startAt: TERM_START },
    students: [
      {
        id: 1, name: '张三', sid: '01', credit: 120, tags: ['7栋214'],
        profile: {
          gender: '男', guardian: '张父', phone: '13800000000', birth: '2010-01-01',
          address: '广元市利州区', notes: '近视，坐前排',
          timeline: [
            { id: 12, date: '2026-11-01', type: 'praise', content: '运动会带头收器材' },
            { id: 11, date: '2026-09-10', type: 'talk', content: '开学谈心：目标定在年级前 50' }
          ]
        }
      },
      {
        id: 2, name: '李四', sid: '02', credit: 88, tags: [],
        profile: { gender: '女', guardian: '', phone: '', birth: '', address: '', notes: '', timeline: [] }
      }
    ],
    operations: [
      { id: 103, studentId: 1, amount: 5, reason: '课堂发言', time: new Date(2026, 10, 20, 9, 30).getTime(), by: 'cm', byName: '学习委员' },
      { id: 101, studentId: 1, amount: 3, reason: '值日认真', time: new Date(2026, 8, 12, 7, 40).getTime() },
      { id: 102, studentId: 1, amount: -2, reason: '迟到', time: new Date(2026, 9, 8, 8, 5).getTime() },
      { id: 104, studentId: 1, amount: 10, reason: '已被撤销的加分', time: new Date(2026, 10, 21).getTime(), state: 'revoked' },
      { id: 105, studentId: 1, amount: 50, reason: '上学期的老加分', time: new Date(2026, 5, 1).getTime() },
      { id: 106, studentId: 2, amount: 4, reason: 'active 课代表', time: new Date(2026, 10, 1).getTime() }
    ],
    exams: [
      { id: 21, name: '十月月考', date: '2026-10-15', subjects: ['语文', '数学'], maxScores: { 语文: 150, 数学: 150 },
        scores: { 1: { 语文: 120, 数学: 140 }, 2: { 语文: 100, 数学: 90 } } },
      { id: 22, name: '期中考试', date: '2026-11-20', subjects: ['语文', '数学', '英语'],
        scores: { 1: { 语文: 118, 数学: 132, 英语: 96 }, 2: { 语文: 108, 数学: '', 英语: 88 } } },
      { id: 23, name: '上学期的期末', date: '2026-06-20', subjects: ['语文'], scores: { 1: { 语文: 100 } } }
    ],
    honors: [
      { id: 31, title: '三好学生', date: '2026-11-05', scope: '个人', level: '校级', persons: ['张三'], desc: '' },
      { id: 32, title: '优秀班集体', date: '2026-10-01', scope: '集体', level: '市级', persons: [], desc: '' },
      { id: 33, title: '数学竞赛一等奖', date: '2026-09-20', scope: '个人', level: '省级', persons: ['张三'], desc: '年级唯一' }
    ]
  };
}
sandbox.state = buildState();
const stu1 = sandbox.state.students[0], stu2 = sandbox.state.students[1];

/* ==================== 甲、入口与 UI 契约 ==================== */
console.log('\n【甲、入口与 UI 契约】');

t('档案页有「导出档案」批量入口 + 档案详情有「导出」单人入口，且都挂 teacher-only（班委不给导家长电话/住址）', () => {
  const many = html.match(/<button[^>]*class="[^"]*teacher-only[^"]*"[^>]*onclick="openProfileExport\('many'\)"/);
  ok(many, '批量入口按钮缺失或没挂 teacher-only');
  const one = html.match(/<button class="btn btn-outline btn-sm teacher-only"[^>]*onclick="openProfileExport\('one'\)"/);
  ok(one, '单人入口按钮缺失或没挂 teacher-only');
});

t('导出弹窗与选项容器齐（pfExportModal / pfxBody / pfxRun）', () => {
  has(html, '<div class="modal-overlay" id="pfExportModal"', '缺弹窗');
  has(html, 'id="pfxBody"', '缺选项容器');
  has(html, 'onclick="pfxRun()"', '缺开始导出按钮');
});

t('六个内容项 keys 与文案齐（基本信息/德育记录/学业成绩/成长记录/学生荣誉/处分记录）', () => {
  const keys = M('PFX_ITEMS').map(function (it) { return it.key + ':' + it.name; });
  eq(keys.join('|'), 'basic:基本信息|ops:德育记录|scores:学业成绩|growth:成长记录|honors:学生荣誉|discipline:处分记录');   // v3.12.5 +处分记录（默认不勾）
});

t('班委模式在 pfxRun 里二次拦截（按钮隐藏是 CSS，控制台仍可直接调）', () => {
  const body = grab('pfxRun()');
  has(body, "window.__cmRole === 'committee'", '缺角色判断');
  has(body, 'return;', '缺提前返回');
});

t('导出模块不含 console.log（全站日志必须收敛到 dbg）', () => {
  notHas(modSrc, 'console.log(', '导出模块里出现了 console.log');
});

/* ==================== 乙、取数口径 ==================== */
console.log('\n【乙、取数口径：过滤与顺序】');

t('德育：只算本人、默认排除已撤销、按时间升序（老师是从头往尾读的）', () => {
  const ops = M('pfxOpsOf')(stu1, 'all');
  eq(ops.map(function (o) { return o.id; }).join(','), '105,101,102,103', '顺序或成员不对');
});

t('德育：本学期口径按 pfSemesterStartTs 截断（上学期的老流水不出现在本学期导出里）', () => {
  const ops = M('pfxOpsOf')(stu1, 'term');
  eq(ops.map(function (o) { return o.id; }).join(','), '101,102,103');
});

t('德育：别人的流水绝不出现在这名学生的导出里', () => {
  const ops = M('pfxOpsOf')(stu2, 'all');
  eq(ops.length, 1);
  eq(ops[0].id, 106);
});

t('学业：按日期旧→新（与屏幕上新压上相反，导出表要顺读）', () => {
  const ex = M('pfxScoresOf')(stu1, 'all');
  eq(ex.map(function (e) { return e.name; }).join(','), '上学期的期末,十月月考,期中考试');
});

t('学业：总分与班级名次复用 examRankOf；缺考科目记 null 而不是 0', () => {
  const ex = M('pfxScoresOf')(stu2, 'all');
  const mid = ex.filter(function (e) { return e.name === '期中考试'; })[0];
  const math = mid.subjects.filter(function (sj) { return sj.subj === '数学'; })[0];
  eq(math.val, null, '空串必须落成 null（否则导出会印成 0 分）');
  ok(mid.total > 0, '总分不该为 0');
  eq(mid.rank, 2, '李四期中应排第 2');
  eq(mid.count, 2);
});

t('学业：本学期口径剔除上学期考试', () => {
  const ex = M('pfxScoresOf')(stu1, 'term');
  eq(ex.length, 2);
  eq(ex.map(function (e) { return e.name; }).join(','), '十月月考,期中考试');
});

t('成长记录：按日期升序（屏幕是新的在上，导出反过来）', () => {
  const tl = M('pfxGrowthOf')(stu1);
  eq(tl.map(function (t) { return t.id; }).join(','), '11,12');
});

t('成长记录取数是只读的：没档案的学生不会被导出顺手塞一个空 profile', () => {
  const s = { id: 9, name: '王五', sid: '09', credit: 0 };
  eq(M('pfxGrowthOf')(s).length, 0);
  ok(!s.profile, '导出竟然给 state 里塞了 profile —— 只读契约被破坏');
});

t('荣誉：只取「个人 + persons 含本人」，集体的不混进个人档案', () => {
  const hs = M('pfxHonorsOf')(stu1);
  eq(hs.map(function (h) { return h.id; }).join(','), '33,31', '顺序（日期升序）或成员不对');
});

t('性别派生：档案性别优先，空则按寝室共识', () => {
  eq(M('pfxGenderOf')(stu1), '男');
  eq(M('pfxGenderOf')({ id: 3, name: 'x', profile: { gender: '' }, tags: ['7栋214'] }), '', '寝室无共识时应留空');
});

/* ==================== 丙、Excel 工作表 ==================== */
console.log('\n【丙、Excel 工作表拆分】');

function dataOf(stu, items, range) { return M('pfxDataOf')(stu, items, range || 'term'); }

t('只勾基本信息 → 恰好 1 个工作表，11 列表头', () => {
  const sh = M('pfxSheets')([dataOf(stu1, ['basic'])], ['basic']);
  eq(sh.length, 1);
  eq(sh[0].name, '基本信息');
  eq(sh[0].rows[0].length, 11);
  eq(sh[0].rows[1][0], '01', '学号列');
  eq(sh[0].rows[1][1], '张三');
  eq(sh[0].rows[1][5], 120, '当前学分必须是数字（走数值单元格，别当文本）');
});

t('五项全选 → 5 个工作表，名字与顺序固定', () => {
  const all = ['basic', 'ops', 'scores', 'growth', 'honors'];
  const sh = M('pfxSheets')([dataOf(stu1, all)], all);
  eq(sh.map(function (x) { return x.name; }).join(','), '基本信息,德育记录,学业成绩,成长记录,学生荣誉');
});

t('批量：两名学生各自的行都进同一张表（不是只导第一个）', () => {
  const all = ['basic', 'ops', 'scores', 'growth', 'honors'];
  const sh = M('pfxSheets')([dataOf(stu1, all), dataOf(stu2, all)], all);
  const basic = sh[0], ops = sh[1], score = sh[2];
  eq(basic.rows.length, 3, '表头 + 2 人');
  eq(ops.rows.length, 1 + M('pfxOpsOf')(stu1, 'term').length + M('pfxOpsOf')(stu2, 'term').length);
  ok(score.rows.length > 1);
});

t('学业表：科目取全班并集做列，缺考留空字符串而不是 0', () => {
  const sh = M('pfxSheets')([dataOf(stu1, ['scores'])], ['scores']);
  const rows = sh[0].rows;
  eq(rows[0].slice(0, 4).join('|'), '学号|姓名|考试|日期');
  ok(rows[0].indexOf('英语') >= 0, '英语列缺失（并集口径）');
  const midRow = rows.filter(function (r) { return r[2] === '期中考试'; })[0];
  const iEn = rows[0].indexOf('英语'), iMa = rows[0].indexOf('数学');
  eq(midRow[iEn], 96);
  eq(midRow[iMa], 132);
  const liRow = rows.filter(function (r) { return r[2] === '期中考试' && r[1] === '李四'; })[0] || null;
  ok(liRow === null, '只导张三时不该出现李四的行');
});

t('记录范围 term 生效：本学期导出里没有上学期那场考试', () => {
  const sh = M('pfxSheets')([dataOf(stu1, ['scores'], 'term')], ['scores']);
  const names = sh[0].rows.slice(1).map(function (r) { return r[2]; });
  notHas(names.join(','), '上学期的期末');
});

/* ==================== 丁、XLSX 字节：解回来核 ==================== */
console.log('\n【丁、XLSX 字节（zip + CRC + 各部件）】');

const ALL = ['basic', 'ops', 'scores', 'growth', 'honors'];
const xlsxBytes = M('xlsxBuildBytes')(M('pfxSheets')([dataOf(stu1, ALL), dataOf(stu2, ALL)], ALL));

/* 极简 STORE zip 读取（只认 method=0，够本项目自测用） */
function unzipStore(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let eocd = -1;
  for (let i = u8.length - 22; i >= 0; i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('EOCD 缺失，不是合法 zip');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = {};
  for (let k = 0; k < count; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('中央目录签名错');
    const method = dv.getUint16(p + 10, true);
    const crc = dv.getUint32(p + 16, true);
    const csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true);
    const elen = dv.getUint16(p + 30, true);
    const clen = dv.getUint16(p + 32, true);
    const lho = dv.getUint32(p + 42, true);
    const name = Buffer.from(u8.slice(p + 46, p + 46 + nlen)).toString('utf8');
    const dataStart = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true);
    const data = u8.slice(dataStart, dataStart + csize);
    out[name] = { method: method, crc: crc, data: data };
    p += 46 + nlen + elen + clen;
  }
  return out;
}
const z = unzipStore(xlsxBytes);

t('zip 合法：EOCD 在、每个条目 method=0（STORE）且 CRC32 与内容一致', () => {
  ok(Object.keys(z).length >= 5, '条目太少');
  Object.keys(z).forEach(function (name) {
    eq(z[name].method, 0, name + ' 应为 STORE');
    eq(zlib.crc32(z[name].data), z[name].crc, name + ' 的 CRC 不符 —— Excel 打开会报损坏');
  });
});

t('xlsx 部件齐：[Content_Types] / _rels / workbook / workbook.rels / styles / 5 张表', () => {
  ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml',
   'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet5.xml'].forEach(function (k) {
    ok(z[k], '缺部件 ' + k);
  });
});

const rd = (k) => Buffer.from(z[k].data).toString('utf8');

t('content-types 的 sheet override 数量 = 表数量，且主部件类型是 sheet.main', () => {
  const ct = rd('[Content_Types].xml');
  eq((ct.match(/worksheet\+xml/g) || []).length, 5);
  has(ct, 'spreadsheetml.sheet.main+xml');
});

t('workbook.xml 里 5 个 sheet 名与顺序正确，且 r:id 连续', () => {
  const wb = rd('xl/workbook.xml');
  eq((wb.match(/<sheet /g) || []).length, 5);
  ['基本信息', '德育记录', '学业成绩', '成长记录', '学生荣誉'].forEach(function (nm) { has(wb, 'name="' + nm + '"'); });
  has(wb, 'r:id="rId5"');
});

t('workbook.rels 有 5 张表 + 1 个 styles，且 rId 不撞', () => {
  const rels = rd('xl/_rels/workbook.xml.rels');
  eq((rels.match(/worksheet" /g) || []).length, 5);
  has(rels, 'Id="rId6" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles"');
});

t('sheet1（基本信息）含表头与中文值，学分走 <v> 数值单元格', () => {
  const x = rd('xl/worksheets/sheet1.xml');
  has(x, '<t xml:space="preserve">学号</t>');
  has(x, '张三');
  has(x, '<v>120</v>', '学分应写成数值单元格');
  has(x, 'state="frozen"', '表头行应冻结');
  has(x, 's="1"', '表头样式缺失');
});

t('XML 转义：带 & < > 的原因不会把表格搞坏', () => {
  sandbox.state.operations.push({ id: 200, studentId: 1, amount: 1, reason: 'A&B <值>', time: new Date(2026, 10, 2).getTime() });
  const u8 = M('xlsxBuildBytes')(M('pfxSheets')([dataOf(stu1, ['ops'])], ['ops']));
  const x = Buffer.from(unzipStore(u8)['xl/worksheets/sheet1.xml'].data).toString('utf8');
  has(x, 'A&amp;B &lt;值&gt;');
  notHas(x, 'A&B <值>');
});

/* ==================== 戊、PNG 排版（假 ctx 空跑） ==================== */
console.log('\n【戊、PNG 排版】');

t('断行：按像素宽切行，超出行数上限补省略号', () => {
  const c = fakeCtx();               // 1 字 = 7px ⇒ 70px ≈ 10 字
  const lines = M('pfxWrapLines')(c, '一二三四五六七八九十一二三四五六', 70, 0);
  ok(lines.length >= 2, '应断成多行');
  ok(lines.every(function (l) { return l.length <= 10; }), '单行超宽：' + JSON.stringify(lines));
  const cut = M('pfxWrapLines')(c, '一二三四五六七八九十一二三四五六', 70, 1);
  eq(cut.length, 1);
  ok(/…$/.test(cut[0]), '截断行应以省略号结尾');
});

t('排版空跑不抛异常，且返回正高度', () => {
  const d = dataOf(stu1, ALL);
  const h = M('pfxDrawPage')(fakeCtx(), d, ALL, 'term');
  ok(typeof h === 'number' && h > 600, '高度异常：' + h);
});

t('高度随内容增加（勾得越多图越长，不是写死的高度）', () => {
  const d = dataOf(stu1, ALL);
  const hBasic = M('pfxDrawPage')(fakeCtx(), d, ['basic'], 'all');
  const hAll = M('pfxDrawPage')(fakeCtx(), d, ALL, 'all');
  ok(hAll > hBasic + 300, '全选应明显更高：' + hBasic + ' vs ' + hAll);
});

t('全空数据也不崩（新生啥都没有是常态）', () => {
  const empty = { id: 99, name: '新生', sid: '', credit: 0, profile: {} };
  const h = M('pfxDrawPage')(fakeCtx(), dataOf(empty, ALL), ALL, 'term');
  ok(h > 0);
});

t('画布按 DPR 放大（1240×2=2480px 宽，A4 打印才不糊）；且高度由排版算出来', () => {
  const cv = M('pfxCanvasFor')(dataOf(stu1, ALL), ALL, 'term');
  eq(cv.width, M('PFX_W') * M('PFX_DPR'));
  ok(cv.height > 600 * M('PFX_DPR'), '画布高度未按 DPR 放大：' + cv.height);
  eq(cv.height % M('PFX_DPR'), 0);
});

t('文件名清洗：姓名里的 / : * 空格不会让下载失败', () => {
  eq(M('pfxSafeName')('张/三 :*'), '张_三___');   // 空格 / : / * 各落一个下划线
  eq(M('pfxSafeName')(''), '学生');
});

t('PNG 导出走统一出口 pngExport（桌面下载 / 触摸端长按保存两条路都在）', () => {
  has(grab('pfxExportPng(stu, items, range, baseName)'), 'pngExport(');
});

t('批量 PNG 打成 zip（多人多下载会被浏览器拦，单张长图会撞 canvas 上限）', () => {
  const body = grab('pfxExportPngZip(data, items, range, baseName)');
  has(body, 'zipStore(files)');
  has(body, 'application/zip');
});

console.log('\n通过 ' + pass + ' 项，失败 ' + fail + ' 项');
process.exit(fail ? 1 : 0);
