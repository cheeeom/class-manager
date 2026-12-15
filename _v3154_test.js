// _v3154_test.js — v3.15.4：启动画面中间图标换成当前朱砂 C 标，并参照教师试卷工作台做「一笔 C」描线动画
// ① 旧的「班」字不能残留 ② 图标与 _brand/mark.mjs 的 GEO 同源（cx262/r122/gap96/stroke76/rx120）
// ③ 描线 / 内纹 / 淡入三段动画都在，且减少动态效果时直接落终态
// 版本无关：本文件不写死版本号，跟版时无需改动。
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8').replace(/\r\n/g, '\n');
const i0 = html.indexOf('<div class="cm-splash"');
const i1 = html.indexOf('<svg xmlns="http://www.w3.org/2000/svg" style="display:none"');
if (i0 < 0 || i1 < 0 || i1 < i0) throw new Error('未找到启动画面区块');
const splash = html.slice(i0, i1);

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log('  ✅', name); }
  catch (e) { fail++; console.log('  ❌', name, '—', e.message); }
}
function eq(a, b, msg) { if (a !== b) throw new Error((msg || '') + `期望 ${JSON.stringify(b)}，实际 ${JSON.stringify(a)}`); }
function has(a, b, msg) { if (a.indexOf(b) < 0) throw new Error((msg || '') + `缺少 ${JSON.stringify(b)}`); }
function notHas(a, b, msg) { if (a.indexOf(b) >= 0) throw new Error((msg || '') + `不应出现 ${JSON.stringify(b)}`); }
function cnt(a, b) { return a.split(b).length - 1; }

console.log('\n【1】启动图标换成当前 C 标');
t('旧的「班」字已从启动图标里去掉', () => {
  notHas(splash, 'class="cm-splash-logo">班', '还在用「班」字当启动图标');
  has(splash, 'class="cm-splash-logo"', '启动图标容器丢了');
});
t('内嵌 SVG 用品牌朱砂渐变盘（不依赖外链图片）', () => {
  has(splash, '<div class="cm-splash-logo" aria-hidden="true"><svg viewBox="0 0 512 512">', '缺内嵌 SVG');
  has(splash, 'id="cmSplashPlate"', '缺渐变定义');
  has(splash, '<stop offset="0" stop-color="#B0432F"/>', '渐变起点色不对');
  has(splash, '<stop offset="1" stop-color="#6F251B"/>', '渐变终点色不对');
  has(splash, '<rect width="512" height="512" rx="120" fill="url(#cmSplashPlate)"/>', '盘面圆角应为品牌 GEO.rx=120');
});

console.log('\n【2】弧线几何源与 _brand/mark.mjs 同源');
const d = (splash.match(/<path class="cm-splash-c" d="([^"]+)"/) || [])[1];
t('存在可描线的 C 路径（pathLength=1）', () => {
  okPath();
  has(splash, 'pathLength="1"', 'pathLength 缺失，没法按帧测描线进度');
  has(splash, 'stroke-width="76"', '线宽应为品牌 GEO.stroke=76');
  has(splash, 'stroke-linecap="round"', '圆头收笔缺失');
});
function okPath() { if (!d) throw new Error('未找到 .cm-splash-c 的 d'); }
t('路径数值 = GEO(cx262/r122/gap96/cy256) 算出来的那条', () => {
  okPath();
  const g = { rx: 120, r: 122, gap: 96, cx: 262, cy: 256 };
  const half = (g.gap / 2) * Math.PI / 180;
  const x = (g.cx + g.r * Math.cos(half)).toFixed(1);
  const y1 = (g.cy - g.r * Math.sin(half)).toFixed(1);
  const y2 = (g.cy + g.r * Math.sin(half)).toFixed(1);
  eq(d, `M${x} ${y1} A${g.r} ${g.r} 0 1 0 ${x} ${y2}`);
});

console.log('\n【3】内纹与动画时间轴');
t('两道内纹存在且在 C 描完后浮现', () => {
  const g = (splash.match(/<g class="cm-splash-bars">([\s\S]*?)<\/g>/) || [])[1];
  if (!g) throw new Error('缺 .cm-splash-bars 内纹组');
  eq(cnt(g, '<rect '), 2, '内纹应是两道横条');
  has(html, '.cm-splash-bars{opacity:0;animation:cmSplashGlyph .26s ease .42s both}', '内纹应在 420ms 浮现（splash 只停 0.9s）');
});
t('C 弧有描线动画：dashoffset 1→0，520ms，120ms 起笔', () => {
  has(html, '.cm-splash-c{stroke-dasharray:1;stroke-dashoffset:1;', '初始隐藏描线缺失');
  has(html, 'animation:cmSplashDraw .52s cubic-bezier(.45,.05,.25,1) .12s both', '描线时间轴不对');
  has(html, '@keyframes cmSplashDraw{to{stroke-dashoffset:0}}', '收笔终态缺失');
});
t('图标盘淡入用参照稿的落位缓动，不再用旧的 .9 倍弹入', () => {
  has(html, 'animation:cmSplashIn .26s cubic-bezier(.2,.8,.3,1) both', '淡入时间轴不对');
  has(html, '@keyframes cmSplashIn{from{opacity:0;transform:scale(.92)}to{opacity:1;transform:none}}', '淡入关键帧不对');
});
t('减少动态效果时直接给终态（描线完成 / 内纹可见）', () => {
  /* 全站有 6 个 prefers-reduced-motion 块，取含 .cm-splash 的那一块，不能 indexOf/lastIndexOf */
  const all = []; let k = -1;
  while ((k = html.indexOf('@media (prefers-reduced-motion:reduce){', k + 1)) >= 0) all.push(k);
  const i = all.find(p => html.slice(p, p + 400).indexOf('.cm-splash,') >= 0);
  if (i == null) throw new Error('未找到 splash 的减少动态块');
  const m = html.slice(i, i + 400);
  has(m, '.cm-splash-c{stroke-dashoffset:0}', '减少动态时 C 仍是空的');
  has(m, '.cm-splash-bars{opacity:1}', '减少动态时内纹还是隐藏的');
});
t('启动画面仍在 body 最前、仍由 cmSplashDone 收场（动画不能改变显隐契约）', () => {
  has(html, 'id="cmSplash"', 'splash id 丢了');
  has(html, 'function cmSplashDone(');
  has(html, 'html.cm-splash-off .cm-splash,.cm-splash.gone{display:none}', '两级隐藏契约被破坏');
});

console.log('\n' + '='.repeat(56));
console.log('通过 ' + pass + ' 项，失败 ' + fail + ' 项');
if (fail) console.log('\n失败项见上');
process.exit(fail ? 1 : 0);
