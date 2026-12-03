// [版本无关化 v1] 当版版本号从 sw.js 的 CACHE_NAME 反推；跟版时本文件无需改动。
/* 回归：v3.10.6 两处修正
   ── 甲、0/0 兜底改判（同步）──
   v3.10.5 的合并规则在「两端戳都是 0」时保留本地。2026-12-03 上线首日实测：
   云端座位是新的、两端戳都是 0，平板永远显示自己的旧座位，连「从云端恢复」都拉不动这张表；
   班委同理（平板一直显示旧团支书）。根因是把「无戳」当成「本地是权威」——
   其实无戳只说明这台设备没在带戳的版本下改过这张表，本地内容只是更早的快照，
   云端才是最后一次成功推送的快照。故 0/0 一律改为「以云端为准」，云端这张表为空才退回本地。
   ── 乙、「清空数据」只清本机（2026-12-03 事故）──
   事故链：只想清手机 → 本机清空 → 顺手写 wipeAt → 强推空云端 → 其他设备拉到更大的 wipeAt
   → 自动「对齐清空」⇒ 三台连云端一起空。现在拆成两个入口：
   clearData()（仅本机，不写 wipeAt、不推云端）/ clearDataAllDevices()（彻底重置，手打确认词）。
   运行：node _v3106_test.js */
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

/* 合并引擎沙箱：切片起点落在整行函数上（MERGE_ENGINE_BEGIN 标记在块注释里，直接切会切出半个注释） */
const engSrc = html.slice(html.indexOf('function msStudents('), html.indexOf('/* MERGE_ENGINE_END */'));
const DEFAULT_COMMITTEE_OBJ = { banzhang: null, fubanzhang: null, jilv: null, xuexi: null, tiyu: null, shenghuo: null, wenyi: null, xinli: null };
const MERGE = new Function('DEFAULT_COMMITTEE', engSrc +
  '\nreturn { msCommittee:msCommittee, msSeating:msSeating, msDuty:msDuty, msCommitteePos:msCommitteePos };')(DEFAULT_COMMITTEE_OBJ);

const seatGrid = s => (s.seats || []).map(x => x.row + '-' + x.col + ':' + x.studentId).sort().join(',');

console.log('\n【甲、0/0（两端都没戳）一律以云端为准】');

t('座次 0/0 → 取云端（本次故障主修点：平板座位永不更新）', () => {
  const local = { seatingAt: 0, seating: { rows: 7, cols: 9, seats: [{ row: 2, col: 2, studentId: 5 }], closed: [] } };
  const remote = { seatingAt: 0, seating: { rows: 7, cols: 9, seats: [{ row: 3, col: 3, studentId: 6 }], closed: ['6-0'] } };
  const merged = JSON.parse(JSON.stringify(local));
  MERGE.msSeating(merged, local, remote);
  eq(seatGrid(merged.seating), '3-3:6', '0/0 必须收敛到云端');
  eq(merged.seating.closed.length, 1, '关闭座位属于 seating，一起采纳');
});

t('座次 0/0 且云端无这张表 → 留本地（缺失 ≠ 排空）', () => {
  const local = { seatingAt: 0, seating: { rows: 7, cols: 9, seats: [{ row: 0, col: 0, studentId: 1 }], closed: [] } };
  const remote = { seatingAt: 0, seating: { rows: 7, cols: 9, seats: [], closed: [] } };
  const merged = JSON.parse(JSON.stringify(local));
  MERGE.msSeating(merged, local, remote);
  eq(seatGrid(merged.seating), '0-0:1', '云端排空是「带戳版本」才有的语义，老数据不该被抹');
});

t('座次 戳不等时行为不变（远端新取远端 / 本地新保本地）', () => {
  const l1 = { seatingAt: 100, seating: { rows: 7, cols: 9, seats: [{ row: 0, col: 0, studentId: 1 }], closed: [] } };
  const r1 = { seatingAt: 200, seating: { rows: 7, cols: 9, seats: [{ row: 0, col: 0, studentId: 2 }], closed: [] } };
  const m1 = JSON.parse(JSON.stringify(l1)); MERGE.msSeating(m1, l1, r1);
  eq(seatGrid(m1.seating), '0-0:2', '远端新应取远端');
  const m2 = JSON.parse(JSON.stringify(l1)); MERGE.msSeating(m2, r1, l1);
  eq(seatGrid(m2.seating), '0-0:1', '本地新应保本地');
});

t('班委 0/0 → 以云端为基底，本地只补「云端空着的岗位」', () => {
  const local = { committeeAt: 0, committee: { banzhang: 1, xuexi: null } };   // 本地旧：班长 1
  const remote = { committeeAt: 0, committee: { banzhang: 9, jilv: 8 } };      // 云端新：班长 9
  const merged = { committee: {} };
  MERGE.msCommittee(merged, local, remote);
  eq(merged.committee.banzhang, 9, '0/0 时班委也必须以云端为准（平板旧团支书就是被"本地优先"顶住的）');
  eq(merged.committee.jilv, 8, '云端在任岗位必须拿到');
  eq(Object.keys(merged.committee).length, 8, '制度 8 岗空键仍要补齐');
});

t('班委 0/0 → 云端某岗为空、本地有值 → 本地补位（v2.9.0 补空位诉求不破）', () => {
  const local = { committeeAt: 0, committee: { xuexi: 7 } };
  const remote = { committeeAt: 0, committee: { banzhang: null, xuexi: null } };
  const merged = { committee: {} };
  MERGE.msCommittee(merged, local, remote);
  eq(merged.committee.xuexi, 7, '云端该岗为空时用本地补，不能把本地任命丢掉');
});

t('自定义职位 0/0 → 取云端非空；云端空数组则留本地', () => {
  const local = { committeePosAt: 0, committeePos: [{ key: 'a', title: '劳动委员' }] };
  const remote = { committeePosAt: 0, committeePos: [{ key: 'b', title: '团支部副书记' }, { key: 'c', title: '学习委员' }] };
  const m1 = JSON.parse(JSON.stringify(local)); MERGE.msCommitteePos(m1, local, remote);
  eq(m1.committeePos.length, 2, '0/0 应取云端（手机把云端写成 [] 那次就是靠这个救回来的）');
  const m2 = JSON.parse(JSON.stringify(local)); MERGE.msCommitteePos(m2, local, { committeePosAt: 0, committeePos: [] });
  eq(m2.committeePos.length, 1, '云端空数组在老数据语境下更像"没有"，别抹掉本地新建的卡');
});

t('值日 0/0 → 取云端；云端为空对象则留本地', () => {
  const local = { dutyAt: 0, duty: { round: 1 } };
  const remote = { dutyAt: 0, duty: { round: 6 } };
  const m1 = JSON.parse(JSON.stringify(local)); MERGE.msDuty(m1, local, remote);
  eq(m1.duty.round, 6);
  const m2 = JSON.parse(JSON.stringify(local)); MERGE.msDuty(m2, local, { dutyAt: 0, duty: {} });
  eq(m2.duty.round, 1);
});

t('四个策略都在 0/0 分支显式处理（不能靠"什么都不做"退化成保留本地）', () => {
  ['msSeating', 'msDuty', 'msCommitteePos', 'msCommittee'].forEach(fn => {
    const src = braceFn(fn);
    ok(/l\s*[=>]=?\s*r|else\s*\{|l>r/.test(src), fn + ' 缺少 0/0 分支处理');
  });
  has(html, 'structNoStampNote', '0/0 的判定理由必须写成注释（后人改之前先读到为什么）');
});

console.log('\n【乙、「清空数据」只清本机】');

const clearSrc = braceFn('clearData');
const clearAllSrc = braceFn('clearDataAllDevices');
const resetSrc = braceFn('resetLocalState');

t('clearData 只清本机：不写 wipeAt、不强推云端', () => {
  has(clearSrc, 'resetLocalState();');
  notHas(clearSrc, 'state.wipeAt', '仅清本机不得伪造重置戳（那是"广播让所有设备一起清空"的开关）');
  notHas(clearSrc, 'pushWipeToCloud', '仅清本机不得强推空云端（2026-12-03 三台连云端被清的根因）');
});

t('clearDataAllDevices 保留完整重置能力：wipeAt + 强推 + 手打确认词', () => {
  has(clearAllSrc, 'resetLocalState();');
  has(clearAllSrc, 'state.wipeAt = Date.now()');
  has(clearAllSrc, 'pushWipeToCloud();');
  has(clearAllSrc, "!== '清空云端'", '危险入口必须有打字确认');
  has(clearAllSrc, '导出数据', '确认文案要提示先备份');
});

t('resetLocalState 保留 wipeAt（仅清本机不能顺手把重置戳清了）', () => {
  has(resetSrc, 'wipeAt:1', 'KEEP_ON_WIPE 必须含 wipeAt:1');
  has(resetSrc, 'buildDefaultState()', '表驱动重置');
  has(resetSrc, 'state.honorDeleted = {}');
  has(resetSrc, 'state.studentDeleted = {}');
});

t('清空后能自动从云端恢复：本机为空时 applyCloudData 走整份载入分支', () => {
  const apply = braceFn('applyCloudData');
  has(apply, 'if(localCount === 0){');
  has(apply, 'localStorage.setItem(STORE_KEY, JSON.stringify(remoteData));');
});

t('设置页三个危险入口都在（恢复云端 / 仅清本机 / 彻底重置）', () => {
  has(html, 'onclick="restoreFromCloud()"');
  has(html, 'onclick="clearData()"');
  has(html, 'onclick="clearDataAllDevices()"');
  has(html, '清空本机数据');
  notHas(html, '「清空数据」清空本机全部数据，并同步清空云端', '旧文案必须换掉（会误导成清所有设备）');
});

t('wipeAt 接收侧逻辑保留（历史云端上的重置戳仍要能对齐）', () => {
  has(braceFn('checkPushSafety'), 'wipeAt');
  has(braceFn('applyCloudData'), 'remoteData.wipeAt');
});

console.log('\n' + (fail === 0 ? '✅ PASS' : '❌ FAIL') + ' — ' + pass + ' passed, ' + fail + ' failed\n');
process.exit(fail === 0 ? 0 : 1);
