// _v3156_test.js — v3.15.6：成绩管理「订正分数」改成右上角开关
// ① 默认关闭（分数锁定），点右上角按钮才可点分科成绩订正，再点关闭不能订正
// ② 开启/关闭会同步按钮态（btn-gs-on / aria-pressed）与成绩页 gs-edit-on
// ③ 关闭时如果正停在输入框：按 Esc 取消还原，不把无效红框留在页面上
// ④ CSS 默认不可点（cursor:default、无 hover），只有 .gs-edit-on 下才手型 + hover
// 版本无关：不写死当版版本号。
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8').replace(/\r\n/g, '\n');

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log('  ✅', name); }
  catch (e) { fail++; console.log('  ❌', name, '—', e.message); }
}
function has(a, b, msg) { if (String(a).indexOf(b) < 0) throw new Error((msg || '') + `缺少 ${JSON.stringify(b)}`); }
function notHas(a, b, msg) { if (String(a).indexOf(b) >= 0) throw new Error((msg || '') + `不应出现 ${JSON.stringify(b)}`); }
function ok(v, msg) { if (!v) throw new Error(msg || '断言失败'); }

function grab(name) {
  const sig = 'function ' + name + '(';
  const i = html.indexOf(sig);
  if (i < 0) throw new Error('找不到函数 ' + name);
  const j = html.indexOf('\n}', i);
  if (j < 0) throw new Error('切不出函数 ' + name);
  return html.slice(i, j + 2);
}

/* ------- 沙箱：开关切换与 UI 同步 ------- */
function mkClassList() {
  const set = {};
  return {
    toggle(k, on) { if (on) set[k] = 1; else delete set[k]; },
    contains(k) { return !!set[k]; }
  };
}
const page = { classList: mkClassList() };
const btn = { classList: mkClassList(), attrs: {}, title: '', setAttribute(k, v) { this.attrs[k] = String(v); } };
const txt = { textContent: '订正分数' };
const doc = {
  getElementById(id) { return id === 'page-grades' ? page : id === 'gsEditToggle' ? btn : id === 'gsEditToggleTxt' ? txt : null; },
  querySelector() { return null; }
};
const S = {};
const ctx = [
  'var _gsEditOn = false;',
  grab('gsToggleEdit'),
  grab('gsSyncEditMode'),
  'S.toggle = gsToggleEdit; S.sync = gsSyncEditMode; S.get = function(){ return _gsEditOn; };'
].join('\n');
new Function('S', 'document', 'showToast', ctx)(S, doc, function () {});

console.log('\n【1】开关默认关闭 → 打开 → 关闭');
t('默认 _gsEditOn = false（刷新回锁定，不进 state）', () => {
  has(html, 'var _gsEditOn = false;', '缺默认关闭的内存开关');
  ok(S.get() === false, '初始应为关闭');
  ok(/var _gsEditOn = false;/.test(html), '必须是内存变量，不能塞进 state');
  notHas(html, 'state._gsEditOn', '开关不许进 state（换设备不该带过去）');
});
t('点一下开启：状态 true，按钮变主色 + aria-pressed=true + 文案带「开」', () => {
  S.toggle();
  ok(S.get() === true, '应变为开启');
  ok(page.classList.contains('gs-edit-on'), '成绩页应带 gs-edit-on');
  ok(btn.classList.contains('btn-gs-on'), '按钮应带 btn-gs-on');
  ok(btn.attrs['aria-pressed'] === 'true', 'aria-pressed 应为 true');
  has(txt.textContent, '订正分数 · 开', '开启文案不对');
});
t('再点一下关闭：状态 false，页面与按钮态全部撤回', () => {
  S.toggle();
  ok(S.get() === false, '应回到关闭');
  ok(!page.classList.contains('gs-edit-on'), 'gs-edit-on 应移除');
  ok(!btn.classList.contains('btn-gs-on'), 'btn-gs-on 应移除');
  ok(btn.attrs['aria-pressed'] === 'false', 'aria-pressed 应为 false');
  ok(txt.textContent === '订正分数', '关闭后文案应恢复');
});

console.log('\n【2】关闭后不能订正（入口第一行就拦）');
t('关闭开关时若还停在输入框：先回车提交有效值，无效值再按 Esc 撤回（不丢有效改动）', () => {
  const tg = grab('gsToggleEdit');
  const iEnter = tg.indexOf("key:'Enter'");
  const iEsc = tg.indexOf("key:'Escape'");
  ok(iEnter > 0 && iEsc > 0, '缺关闭时的输入框收尾');
  ok(iEnter < iEsc, '应先 Enter 提交，再对无效值 Escape 撤回');
});
t('gsBeginEdit 首行 if(!_gsEditOn) return;（且在 null 守卫之前）', () => {
  const begin = grab('gsBeginEdit');
  const iGate = begin.indexOf('if(!_gsEditOn) return;');
  const iNull = begin.indexOf("if(!el || el.querySelector('input')) return;");
  ok(iGate > 0, 'gsBeginEdit 缺订正模式闸');
  ok(iNull > 0 && iGate < iNull, '闸必须在最前面：关掉后连 el 判空都不该走到');
});

console.log('\n【3】按钮在成绩管理右上角（page-grades 的 toolbar 里，examList 之前）');
t('存在 #gsEditToggle 开关按钮，点击调 gsToggleEdit()', () => {
  const iPage = html.indexOf('<div class="page" id="page-grades">');
  const iList = html.indexOf('<div id="examList"></div>', iPage);
  const iBtn = html.indexOf('id="gsEditToggle"', iPage);
  ok(iPage > 0 && iList > iPage && iBtn > 0, '按钮不在成绩管理页里');
  ok(iBtn < iList, '按钮应位于 examList 之前（工具栏右上角）');
  const seg = html.slice(html.lastIndexOf('<button', iBtn), html.indexOf('</button>', iBtn) + 9);
  has(seg, 'onclick="gsToggleEdit()"', '按钮未绑定切换函数');
  has(seg, 'aria-pressed="false"', '初始 aria-pressed 应为 false');
  has(seg, 'id="gsEditToggleTxt"', '缺可更新的文案节点');
  has(seg, '<use href="#i-pen"/>', '缺图标');
  ok(html.split('id="gsEditToggle"').length - 1 === 1, 'id=gsEditToggle 重复');
});

console.log('\n【4】CSS：默认锁住，.gs-edit-on 下才可点');
t('.gs-edit 默认 cursor:default 且不再裸写 :hover', () => {
  has(html, '.gs-edit{display:inline-block;min-width:36px;padding:3px 8px;border-radius:7px;cursor:default;', '默认样式未锁定');
  ok(html.indexOf('\n.gs-edit:hover{') < 0, '仍有未限定的 .gs-edit:hover 规则');
});
t('只有 .gs-edit-on 下才恢复 cursor:text 与 hover 高亮', () => {
  has(html, '.gs-edit-on .gs-edit{cursor:text}', '缺开启后的手型规则');
  has(html, '.gs-edit-on .gs-edit:hover{background:var(--row-bg);border-color:var(--border)}', '缺开启后的 hover 规则');
});
t('触摸端守卫也挂在 .gs-edit-on 下（关闭时无浅底暗示）', () => {
  has(html, '@media(hover:none){\n  .gs-edit-on .gs-edit{background:var(--row-bg)}', '触摸端规则未限定在开启态');
  has(html, '.gs-edit-on .gs-edit:hover{background:var(--row-bg);border-color:transparent}', '触摸端 hover 兜底未限定');
});
t('开关开启态按钮样式 .btn-gs-on 存在', () => {
  has(html, '.btn.btn-gs-on{background:var(--primary);color:#fff;border-color:var(--primary)}', '缺开启态按钮底色');
});

console.log('\n【5】格子提示随开关变化（锁定说明 / 可点订正）');
t('renderGrades 的 title 读 _gsEditOn：关闭给锁定提示、开启给点击订正', () => {
  has(html, "title=\"${_gsEditOn ? '点击订正分数' : '订正分数已锁定，点右上角「订正分数」开启'}\"", 'title 未随开关切换');
});

console.log('\n【6】自动重算总分与排名（提交后走既有重画链）');
t('gsWriteScore 写分数后经 saveData + gsScheduleRerender → renderGrades 重算 total/排名', () => {
  has(html, 'exam.scores[sid] = sc;', 'gsWriteScore 没写回分数');
  has(html, 'exam.editCount = (Number(exam.editCount) || 0) + 1;', '未记订正次数');
  const begin = grab('gsBeginEdit');
  has(begin, 'gsScheduleRerender(350)', '提交后未触发重画（排名/总分不会自动更新）');
  const rg = grab('renderGrades');
  has(rg, 'const total = exam.subjects.reduce((sum,subj) => sum + (sc[subj]||0), 0);', '总分未按当前分数重算');
  has(rg, 'gradeSortVal(b, sortKey) - gradeSortVal(a, sortKey)', '排名未按当前成绩重排');
});

console.log('\n' + '='.repeat(56));
console.log('通过 ' + pass + ' 项，失败 ' + fail + ' 项');
if (fail) console.log('\n失败项见上');
process.exit(fail ? 1 : 0);
