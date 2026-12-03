// [版本无关化 v1] 当版版本号从 sw.js 的 CACHE_NAME 反推；跟版时本文件无需改动。
/* 回归：结构性数据（班委 / 自定义职位 / 座次 / 值日）必须能跨设备同步
   ── 起因（老板原话，2026-12-03）──
   「座次表模块也出现了这个问题，新选择的座位没有同步成功，平板上退化成为了未修改前的老座位，
     手机上也是。昨天晚上 8:30 左右拿平板的网页版修改座次表，今天早上发现全部退化了，
     8:40 发现退化又重新修改了，结果今天早上又出现这个问题。」
   ── 根因（本测试钉住的契约）──
   ① 四张表原先拿 exportedOpsCount 当版本戳，而它是 ms:'max0' —— 合并后所有设备被拉平成同值，
      rts>lts 恒假 ⇒ 远端永不采纳 ⇒ 谁改都只在自己那台机器上生效，换设备就是「退化」
   ② msCommittee 在「取新」之后又跑「本地有值就保本地」并整段覆盖 merged.committee，
      把取新变成死代码：本地非空岗位永不接受远端，本地清空也传不出去
   ③ 戳相等（老数据 0/0）必须保留本地：若补 now 会变成「谁后打开谁赢」，升级瞬间把数据随机对冲一遍
   ④ 打戳必须由「内容真的变了」驱动（内容指纹差分），不能靠在 30+ 个写入点手写 —— 漏一处整张表退回旧行为
   ⑤ loadData 期间（含其内部自愈落盘）绝不打戳：否则刚拉下来的云端旧内容会被标成「本机最新」，
      反过来锁死新数据

   运行：node _v3105_test.js */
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

console.log('\n【结构性数据同步：独立版本戳 + 整表取新】');

/* ---------------- ① schema 侧 ---------------- */
const schemaSrc = html.slice(html.indexOf('const STATE_SCHEMA = ['), html.indexOf('// 云端 data.json 同步字段白名单'));
const STAMP_KEYS = ['committeeAt', 'committeePosAt', 'seatingAt', 'dutyAt'];

t('四个版本戳字段都在 STATE_SCHEMA 且 cfs:1（必须上云，否则换设备戳就丢）', () => {
  STAMP_KEYS.forEach(k => {
    const re = new RegExp("\\{ key:'" + k + "', def:0, cfs:1, ms:'tsNewer' \\}");
    ok(re.test(schemaSrc), k + ' 未按 { def:0, cfs:1, ms:\'tsNewer\' } 注册');
  });
});

t('戳字段不落 nosv（要能被 saveData 写进本地盘）', () => {
  ok(!/key:'seatingAt'[^}]*nosv/.test(schemaSrc), 'seatingAt 不该带 nosv');
});

/* ---------------- ② 合并策略侧 ---------------- */
// 切片起点必须落在整行函数上：MERGE_ENGINE_BEGIN 这个标记本身在块注释内部，直接切会切出半个注释
const engSrc = html.slice(html.indexOf('function msStudents('), html.indexOf('/* MERGE_ENGINE_END */'));
const DEFAULT_COMMITTEE_OBJ = { banzhang: null, fubanzhang: null, jilv: null, xuexi: null, tiyu: null, shenghuo: null, wenyi: null, xinli: null };
function CM_JSON() { return JSON.stringify(DEFAULT_COMMITTEE_OBJ); }
const MERGE = new Function('DEFAULT_COMMITTEE', engSrc + '\nreturn { msCommittee:msCommittee, msSeating:msSeating, msDuty:msDuty, msCommitteePos:msCommitteePos };')(DEFAULT_COMMITTEE_OBJ);

function seatGrid(seat) { return (seat.seats || []).map(s => s.row + '-' + s.col + ':' + s.studentId).sort().join(','); }

t('座次：远端戳更新 → 立即采用远端（本次 bug 的主修点）', () => {
  const local = { seatingAt: 100, seating: { rows: 7, cols: 9, seats: [{ row: 0, col: 0, studentId: 1 }], closed: [] } };
  const remote = { seatingAt: 200, seating: { rows: 7, cols: 9, seats: [{ row: 0, col: 0, studentId: 2 }, { row: 0, col: 1, studentId: 3 }], closed: [] } };
  const merged = JSON.parse(JSON.stringify(local));
  MERGE.msSeating(merged, local, remote);
  eq(merged.seating.seats.length, 2, '云端新座位没被接受');
  eq(merged.seating.seats[0].studentId, 2, '座位内容应是远端版本');
});

t('座次：本地戳更新 → 保留本地（不能被云端旧值回灌）', () => {
  const local = { seatingAt: 300, seating: { rows: 7, cols: 9, seats: [{ row: 1, col: 1, studentId: 9 }], closed: ['6-0'] } };
  const remote = { seatingAt: 200, seating: { rows: 5, cols: 8, seats: [], closed: [] } };
  const merged = JSON.parse(JSON.stringify(local));
  MERGE.msSeating(merged, local, remote);
  eq(seatGrid(merged.seating), '1-1:9', '本地刚改的座位被云端旧值覆盖了');
  eq(merged.seating.closed.length, 1, '关闭座位也是 seating 的一部分，必须一起保住');
});

t('座次：两侧都是 0（老数据没戳）→ v3.10.6 起以云端为准', () => {
  // v3.10.5 当初选「留本地」，上线首日就被打回：云端座位是对的、两端戳都是 0，平板永远显示旧座位，
  // 连「从云端恢复」都拉不动这张表。0/0 只说明这台设备没在带戳版本下改过，本地只是更早的快照。
  const local = { seatingAt: 0, seating: { rows: 7, cols: 9, seats: [{ row: 2, col: 2, studentId: 5 }], closed: [] } };
  const remote = { seatingAt: 0, seating: { rows: 7, cols: 9, seats: [{ row: 3, col: 3, studentId: 6 }], closed: [] } };
  const merged = JSON.parse(JSON.stringify(local));
  MERGE.msSeating(merged, local, remote);
  eq(seatGrid(merged.seating), '3-3:6', '0/0 应取云端（留本地会让这台设备永远看不到别人的改动）');
});

t('座次：两侧都是 0 且云端这张表是空的 → 留本地（不能把本地座位「采纳」成空）', () => {
  const local = { seatingAt: 0, seating: { rows: 7, cols: 9, seats: [{ row: 2, col: 2, studentId: 5 }], closed: [] } };
  const remote = { seatingAt: 0 };
  const merged = JSON.parse(JSON.stringify(local));
  MERGE.msSeating(merged, local, remote);
  eq(seatGrid(merged.seating), '2-2:5', '云端缺失这张表不等于「排空了」');
});

t('座次：远端戳更新且座位被清空 → 空座位也要采纳（清空得传播）', () => {
  const local = { seatingAt: 100, seating: { rows: 7, cols: 9, seats: [{ row: 0, col: 0, studentId: 1 }], closed: [] } };
  const remote = { seatingAt: 400, seating: { rows: 7, cols: 9, seats: [], closed: [] } };
  const merged = JSON.parse(JSON.stringify(local));
  MERGE.msSeating(merged, local, remote);
  eq(merged.seating.seats.length, 0, '云端「清空座位」应生效');
});

t('班委：远端戳更新 → 整表取新，本地在任的岗位也要被顶掉（免职能传播）', () => {
  const local = { committeeAt: 100, committee: { banzhang: 1, tuanzhi: 2 } };
  const remote = { committeeAt: 200, committee: { banzhang: 3, tuanzhi: null } };
  const merged = { committee: Object.assign({}, JSON.parse(CM_JSON()), local.committee) };
  MERGE.msCommittee(merged, local, remote);
  eq(merged.committee.banzhang, 3, '班长应以远端为准');
  eq(merged.committee.tuanzhi, null, '远端免职必须能落下来（旧实现本地有值就保本地，永远传不出去）');
});

t('班委：本地戳更新 → 保留本地，不被云端旧台账覆盖', () => {
  const local = { committeeAt: 500, committee: { banzhang: 7 } };
  const remote = { committeeAt: 200, committee: { banzhang: 3 } };
  const merged = { committee: Object.assign({}, JSON.parse(CM_JSON()), local.committee) };
  MERGE.msCommittee(merged, local, remote);
  eq(merged.committee.banzhang, 7);
});

t('班委：制度 8 岗空键始终补齐（老数据只有 5 岗也不炸）', () => {
  const local = { committeeAt: 0, committee: { banzhang: 1 } };
  const remote = { committeeAt: 0, committee: {} };
  const merged = { committee: {} };
  MERGE.msCommittee(merged, local, remote);
  eq(Object.keys(merged.committee).length, 8, '8 个制度岗必须齐全');
  eq(merged.committee.banzhang, 1, '已有任命要保留');
});

t('自定义职位：远端戳更新 + 空数组 → 接受空（删光是真实状态）', () => {
  const local = { committeePosAt: 100, committeePos: [{ key: 'pos1', title: '劳动委员' }] };
  const remote = { committeePosAt: 200, committeePos: [] };
  const merged = JSON.parse(JSON.stringify(local));
  MERGE.msCommitteePos(merged, local, remote);
  eq(merged.committeePos.length, 0, '远端删光职位时必须生效');
});

t('自定义职位：本地戳更新 → 保留本地新建卡片', () => {
  const local = { committeePosAt: 900, committeePos: [{ key: 'pos1', title: '劳动委员' }, { key: 'pos2', title: '团支部副书记' }] };
  const remote = { committeePosAt: 800, committeePos: [] };
  const merged = JSON.parse(JSON.stringify(local));
  MERGE.msCommitteePos(merged, local, remote);
  eq(merged.committeePos.length, 2, '本地新建的两张卡不能被云端空数组抹掉');
});

t('值日：同样按 dutyAt 整表取新', () => {
  const local = { dutyAt: 100, duty: { round: 1 } };
  const remote = { dutyAt: 200, duty: { round: 5 } };
  const merged = JSON.parse(JSON.stringify(local));
  MERGE.msDuty(merged, local, remote);
  eq(merged.duty.round, 5);
  const m2 = JSON.parse(JSON.stringify(remote));
  MERGE.msDuty(m2, { dutyAt: 200, duty: { round: 5 } }, { dutyAt: 100, duty: { round: 1 } });
  eq(m2.duty.round, 5, '本地更新时保留本地');
});

t('四个合并策略都不再拿 exportedOpsCount 当戳（旧病灶不得回潮）', () => {
  ['msCommittee', 'msSeating', 'msDuty', 'msCommitteePos'].forEach(fn => {
    notHas(braceFn(fn), 'exportedOpsCount', fn + ' 仍在用导出计数当版本戳');
  });
});

t('msCommittee 的「本地优先」只准留在 0/0 升级兼容分支里', () => {
  const src = braceFn('msCommittee');
  has(src, 'if(r>l) base = remoteData.committee', '远端更新必须整表取新');
  has(src, 'else if(l>r) base = localData.committee', '本地更新必须整表保留');
  const beforeElse = src.slice(0, src.indexOf('else{'));
  notHas(beforeElse, 'localData.committee[k]', '本地优先段必须只在 0/0 分支：旧代码是无条件执行，把取新变成死代码');
});

t('班委：0/0 升级兼容 —— 远端补空位（本机空的岗位能拿到远端任命）', () => {
  const local = { committeeAt: 0, committee: { banzhang: 1, fubanzhang: null, xuexi: null, shenghuo: null, tiyu: null } };
  const remote = { committeeAt: 0, committee: { banzhang: null, fubanzhang: null, xuexi: 1, shenghuo: null, tiyu: null } };
  const merged = { committee: {} };
  MERGE.msCommittee(merged, local, remote);
  eq(Object.keys(merged.committee).length, 8, '8 键齐全');
  eq(merged.committee.banzhang, 1, '本地任命保留');
  eq(merged.committee.xuexi, 1, '远端补位');
  eq(merged.committee.jilv, null, '新岗补 null');
});

/* ---------------- ③ 打戳侧 ---------------- */
const fpSrc = html.slice(html.indexOf('var _structFp = null;'), html.indexOf('function saveData(){'));

t('打戳走内容指纹差分（不在 30+ 写入点手写）', () => {
  has(fpSrc, 'function structFpOf()');
  has(fpSrc, 'function stampStructural()');
  has(fpSrc, 'function snapshotStructFp()');
  has(braceFn('saveData'), 'stampStructural()', 'saveData 必须调打戳');
});

function fpSandbox() {
  const st = {
    committee: { banzhang: null }, committeePos: [], seating: { rows: 7, cols: 9, seats: [], closed: [] }, duty: {},
    committeeAt: 0, committeePosAt: 0, seatingAt: 0, dutyAt: 0
  };
  const api = new Function('state', fpSrc + '\nreturn { stampStructural: stampStructural, snapshotStructFp: snapshotStructFp, setReady: function(v){ _structFp = v ? {} : null; }, ready: function(){ return _structFp; } };')(st);
  return { st: st, api: api };
}

t('内容变了 → 只给变的那张表打戳，别的表不动', () => {
  const sb = fpSandbox();
  sb.api.snapshotStructFp();
  sb.st.seating.seats.push({ row: 0, col: 0, studentId: 42 });
  sb.api.stampStructural();
  ok(sb.st.seatingAt > 0, '座位改了却没打戳');
  eq(sb.st.committeeAt, 0, '没改的班委不该被打戳');
  eq(sb.st.dutyAt, 0, '没改的值日不该被打戳');
});

t('内容没变 → 戳不动（防止每次 saveData 都刷成 now）', () => {
  const sb = fpSandbox();
  sb.api.snapshotStructFp();
  sb.api.stampStructural();
  eq(sb.st.seatingAt, 0, '无改动不该打戳');
});

t('同一毫秒连改两次 → 第二枚戳严格更大（单调递增）', () => {
  const sb = fpSandbox();
  sb.api.snapshotStructFp();
  sb.st.seating.seats.push({ row: 0, col: 0, studentId: 1 });
  sb.api.stampStructural();
  const t1 = sb.st.seatingAt;
  sb.st.seating.seats.push({ row: 0, col: 1, studentId: 2 });
  sb.api.stampStructural();
  ok(sb.st.seatingAt > t1, '第二枚戳必须更大，否则同毫秒的两次改分不出先后');
});

t('loadData 期（_structFp = null）→ 绝不打戳', () => {
  const sb = fpSandbox();
  sb.api.setReady(false);            // 模拟 loadData 开头
  sb.st.seating = { rows: 5, cols: 8, seats: [{ row: 9, col: 9, studentId: 1 }], closed: [] };
  sb.api.stampStructural();
  eq(sb.st.seatingAt, 0, '云端内容落盘不能被打成本机最新（否则反向锁死新数据）');
});

/* ---------------- ④ loadData 侧 ---------------- */
const loadSrc = braceFn('loadData');

t('loadData 开头清基线、末尾重建基线', () => {
  const iHead = loadSrc.indexOf('_structFp = null');
  const iStores = loadSrc.indexOf("localStorage.getItem(STORE_KEY)");
  ok(iHead > 0 && iHead < iStores, '清基线必须在读存储之前');
  const iTail = loadSrc.lastIndexOf('snapshotStructFp()');
  ok(iTail > loadSrc.lastIndexOf('catch(e)'), '基线快照必须在 try/catch 之后（自愈落盘之后）');
});

t('loadData 读四个戳，老数据兜 0（绝不补 now）', () => {
  STAMP_KEYS.forEach(k => {
    has(loadSrc, 'state.' + k + ' = d.' + k + ' || 0', k + ' 未从本地盘读回');
  });
  notHas(loadSrc, 'state.seatingAt = Date.now()', '禁止用 now 兜底（会造成谁后打开谁赢）');
});

t('loadData 内自愈触发的 saveData 不会误打戳（顺序契约）', () => {
  const iNull = loadSrc.indexOf('_structFp = null');
  const iSnap = loadSrc.lastIndexOf('snapshotStructFp()');
  ok(iNull < iSnap, '清基线与建基线的顺序反了');
  ok(loadSrc.indexOf('saveData()') > iNull, '自愈落盘都发生在清基线之后，打戳会被 _structFp=null 挡住');
});

console.log('\n' + (fail === 0 ? '✅ PASS' : '❌ FAIL') + ' — ' + pass + ' passed, ' + fail + ' failed\n');
process.exit(fail === 0 ? 0 : 1);
