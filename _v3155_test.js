// _v3155_test.js — v3.15.5：纪律处分制度 · 考察期 / 升格判定 的下拉框统一等宽
// ① .dss-sel 固定宽度（不再 min-width 随内容伸缩） ② 移动端同步收窄
// ③ 宽窄不再因「2 个月 / 12 个月」字多字少而变 ④ 四档处分行与升格页共用同一 class
// 版本无关：本文件不写死当版版本号。
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8').replace(/\r\n/g, '\n');

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log('  ✅', name); }
  catch (e) { fail++; console.log('  ❌', name, '—', e.message); }
}
function has(a, b, msg) { if (a.indexOf(b) < 0) throw new Error((msg || '') + `缺少 ${JSON.stringify(b)}`); }
function notHas(a, b, msg) { if (a.indexOf(b) >= 0) throw new Error((msg || '') + `不应出现 ${JSON.stringify(b)}`); }
function ok(v, msg) { if (!v) throw new Error(msg || '断言失败'); }

/* 找到 .dss-sel 的桌面端与 640px 媒体查询规则 */
const dssBase = (html.match(/\.dss-sel\{[^}]*\}/) || [])[0] || '';
const mq640 = (html.match(/@media\(max-width:640px\)\{[^\n]*?\.dss-sel\{[^}]*\}?[^\n]*\}/) || [])[0] || '';
const dssMq = (mq640.match(/\.dss-sel\{[^}]*\}/) || [])[0] || '';

console.log('\n【1】桌面端：固定宽度');
t('.dss-sel 写了固定 width（不再让内容撑）', () => {
  has(dssBase, 'width:132px', '缺固定宽 132px');
});
t('.dss-sel 带 flex:0 0 132px（在 .dss-row 的 flex 容器里不被压缩）', () => {
  has(dssBase, 'flex:0 0 132px', '缺 flex 不伸缩声明');
});
t('不再用 min-width 让宽度随「2 个月 / 12 个月」文字长短浮动', () => {
  notHas(dssBase, 'min-width:130px', '旧 min-width 还在');
  notHas(dssBase, 'min-width:', '.dss-sel 仍有 min-width，宽度会随内容变化');
});

console.log('\n【2】移动端：同比例收窄');
t('640px 媒体查询里 .dss-sel 也写固定宽度', () => {
  ok(dssMq, '未找到 640px 里的 .dss-sel 规则');
  has(dssMq, 'width:112px', '移动端缺固定宽 112px');
  has(dssMq, 'flex-basis:112px', '移动端缺 flex-basis 112px');
  notHas(dssMq, 'min-width:', '移动端仍是 min-width');
});

console.log('\n【3】结构：考察期四档与升格页共用同一 class');
t('考察期四档行全部由 dssSel 生成且带 dss-sel', () => {
  has(html, "return '<select id=\"' + id + '\" class=\"dss-sel\">'", 'dssSel 工厂没生成统一 class');
});
t('考察期行使用 .dss-row + .dss-row-label（右侧靠同一套 flex 对齐）', () => {
  has(html, "return '<div class=\"dss-row\"><span class=\"dss-row-label\">' + L.name + '</span>' +", '考察期行结构变了');
});
t('「可升格到」的手写 select 也带 dss-sel（同一把尺子）', () => {
  has(html, '<select id="dsAutoMax" class="dss-sel">', '可升格到下拉未共用 .dss-sel');
});

console.log('\n' + '='.repeat(56));
console.log('通过 ' + pass + ' 项，失败 ' + fail + ' 项');
if (fail) console.log('\n失败项见上');
process.exit(fail ? 1 : 0);
