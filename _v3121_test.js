// [版本无关化 v1] 当版版本号从 sw.js 的 CACHE_NAME 反推；跟版时本文件无需改动。
/* 回归：v3.12.1 「云端已重置 → 本机清空对齐」每次启动都弹一次
   ── 症状 ──
   老板反馈：网页版每次重启都右上角弹「云端已重置，本机数据已清空对齐」，清不掉。
   ── 根因 ──
   wipeAt 在 STATE_SCHEMA 里标了 nosv:1（只上云不落本地盘），而 applyCloudData 的
   对齐判断比的是 **本地快照** localData.wipeAt。快照里永远没有这个字段 ⇒ 本机水位恒为 0
   ⇒ 云端那个历史重置戳永远"比本机新" ⇒ 每次启动都重放一次对齐分支。
   ── 危害（不止是弹窗）──
   对齐分支是**直接拿云端负载覆盖本机快照，绕过 smartMergeData**，所以每次启动都会把
   本机尚未推上云端的改动整条丢掉。
   ── 修法 ──
   ① wipeAt 落本地盘（去 nosv）——它是「本机已对齐到哪个重置戳」的水位线，落盘才幂等；
   ② 对齐分支只在「本机确实还有东西可清」时提示，本机已空则静默（新设备首次打开不吓人）。
   运行：node _v3121_test.js */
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

/* STATE_SCHEMA 取值：与 _v21200 同一抽取口径（工厂函数体不执行，只为读字段标记） */
const ssStart = html.indexOf('const STATE_SCHEMA');
const STATE_SCHEMA = eval('(' + html.slice(ssStart, html.indexOf('\n];', ssStart) + 3).replace('const STATE_SCHEMA = ', '').replace(/;\s*$/, '') + ')');

console.log('\n【甲、契约：wipeAt 是本地水位线，必须落盘】');

t('wipeAt 不再标 nosv（否则每次启动水位归零，对齐分支无限重放）', () => {
  const w = STATE_SCHEMA.find(f => f.key === 'wipeAt');
  ok(w, 'schema 里找不到 wipeAt');
  eq(w.cfs, 1, 'wipeAt 仍要上云（传播链路不变）');
  ok(!w.nosv, 'wipeAt 不得再标 nosv —— 它必须进本地快照');
});

t('saveData 遍历守卫仍在（nosv 机制保留，只是当前无人使用）', () => {
  has(braceFn('saveData'), 'if(!f.cfs || f.nosv) return;', 'saveData 表驱动守卫被删了');
  eq(STATE_SCHEMA.filter(f => f.nosv).length, 0, 'nosv 应为空集');
});

t('对齐分支的提示加了「本机有东西可清」的门（否则新设备首次打开也弹）', () => {
  const src = braceFn('applyCloudData');
  has(src, 'var hadLocal =', '没算 hadLocal');
  has(src, 'if(hadLocal) showToast(', '提示没有按 hadLocal 收口');
});

console.log('\n【乙、applyCloudData 行为级：对齐只能发生一次】');

/* 沙箱：只切 applyCloudData，smartMergeData 用桩（本题不测合并策略，只测「走没走合并」） */
const applySrc = braceFn('applyCloudData');
function makeCtx(store) {
  const rec = { toasts: [], loads: 0 };
  const state = {};
  const localStorage = {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; }
  };
  const fn = new Function(
    'localStorage', 'STORE_KEY', 'loadData', 'renderWaterDuty', 'renderScheduleImage',
    'renderClassBrand', 'renderAll', 'showToast', 'dbg', 'state', 'smartMergeData', 'lastSyncTime',
    applySrc + '\nreturn applyCloudData;'
  );
  const apply = fn(
    localStorage, 'ck', () => { rec.loads++; const raw = store['ck']; if (raw) Object.assign(state, JSON.parse(raw)); },
    () => {}, () => {}, () => {}, () => {},
    (msg) => { rec.toasts.push(msg); },
    () => {},
    state,
    (l, r) => { const m = Object.assign({}, l); m.__merged = true; m.students = (r.students || []).length ? r.students : (l.students || []); return m; },
    null
  );
  return { apply, rec, state, store };
}

t('本机水位 = 云端戳 → 走正常合并，绝不弹「已清空对齐」', () => {
  const store = { ck: JSON.stringify({ students: [{ id: 1 }], wipeAt: 500 }) };
  const { apply, rec } = makeCtx(store);
  apply({ students: [{ id: 2 }], wipeAt: 500 });
  eq(rec.toasts.length, 0, '不该提示重置');
  ok(JSON.parse(store.ck).__merged, '应走 smartMerge 分支');
});

t('本机水位落后 → 对齐一次，且提示（本机确实有东西被清）', () => {
  const store = { ck: JSON.stringify({ students: [{ id: 1 }], operations: [{ id: 1 }], wipeAt: 0 }) };
  const { apply, rec } = makeCtx(store);
  apply({ students: [], wipeAt: 500 });
  eq(rec.toasts.length, 1, '应提示一次');
  has(rec.toasts[0], '云端已重置');
  eq(JSON.parse(store.ck).wipeAt, 500, '对齐后水位必须写进本地快照');
});

t('★ 关键：对齐后水位已落盘 → 下一次启动不再重放（老板报的那个弹窗）', () => {
  const store = { ck: JSON.stringify({ students: [{ id: 1 }], wipeAt: 0 }) };
  const first = makeCtx(store);
  first.apply({ students: [], wipeAt: 500 });          // 第一次启动：对齐 + 提示
  eq(first.rec.toasts.length, 1, '首次应提示');
  eq(JSON.parse(store.ck).wipeAt, 500, '对齐后水位必须落盘');

  // 重启前本机又加了点东西（还没推上云）——这段必须活着，不能被对齐分支再清一次
  const snap = JSON.parse(store.ck); snap.students = [{ id: 7 }];
  store.ck = JSON.stringify(snap);

  const second = makeCtx(store);                        // 模拟重启：快照 = 上次对齐后的快照
  second.apply({ students: [{ id: 2 }], wipeAt: 500 });
  eq(second.rec.toasts.length, 0, '重启后不得再提示');
  ok(JSON.parse(store.ck).__merged, '第二次应走合并分支，而不是覆盖快照');
  eq(JSON.parse(store.ck).wipeAt, 500, '水位保持不变');
});

t('本机本来就是空的（新设备首次打开）→ 静默对齐，不吓人', () => {
  const store = {};                                     // 没有任何本地快照
  const { apply, rec } = makeCtx(store);
  apply({ students: [], wipeAt: 500 });
  eq(rec.toasts.length, 0, '空本机不该弹「已清空对齐」');
  eq(JSON.parse(store.ck).wipeAt, 500, '水位仍要落下，供下次启动比较');
});

t('对齐分支仍先于合并（防止旧设备脏数据被并回云端复活）', () => {
  const src = braceFn('applyCloudData');
  const alignAt = src.indexOf('remoteData.wipeAt');
  const mergeAt = src.indexOf('smartMergeData(localData, remoteData)');
  ok(alignAt > 0 && mergeAt > 0, '两处锚点都要在');
  ok(alignAt < mergeAt, 'wipeAt 对齐必须在 smartMerge 之前');
});

console.log('\n' + (fail === 0 ? '✅ PASS' : '❌ FAIL') + ' — ' + pass + ' passed, ' + fail + ' failed\n');
process.exit(fail === 0 ? 0 : 1);
