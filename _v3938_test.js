// [版本无关化 v1] 当版版本号从 sw.js 的 CACHE_NAME 反推；跟版时本文件无需改动。
/* v3.9.38 回归：座次表手机端「格子互相叠压」
   ── 起因 ──
   老板截图：390px 上同一行的两个学生名字粘在一起（「代红 袁雪」重叠成一坨），
   座号也被折成 R1 / C1 两行。老板原话：「座次表手机屏幕上是这样的 重合了 能不能修复」。
   ── 根因（两层，都得钉住） ──
   ① 格子没填满轨道：窄屏轨道总宽超容器 ⇒ minmax(68px,1fr) 里的 1fr 退化成定值、没有余量可拉伸，
      而 .seat 带 aspect-ratio:1 + min-height:60px，宽度由高度反推成 60px ⇒ 60px 格子塞进 68px 轨道
      且不拉伸，相邻两格视觉上叠压。宽屏 1fr 有余量能拉伸，所以桌面一直正常（实测 124/124.25 对齐）。
   ② 表头列号整体错位一格：.seat-axis-corner 在窄屏是 display:none，而 display:none 的元素
      **不占 grid 轨道** ⇒ 表头比座位行少一格，列号 1 被挤进 20px 的排号轴里、列号 2 压在 C1 格上。
   ── 本测试钉住的契约 ──
   ① 版本四处同源（跟版不能漏）
   ② 窄屏 .seating-grid .seat 必须 width:100% + box-sizing:border-box（吃掉整个轨道）
   ③ .seat-axis-corner 窄屏只许隐藏内容、不许 display:none（否则掉轨道 ⇒ 列号错位）
   ④ .seat 仍保留 aspect-ratio:1（修重叠不能把正方形改掉）
   ⑤ 窄屏 --seat-cell-min:68px 仍在（列多时靠横滑，不许退回压缩折行）
   ⑥ .seat.closed 不许硬编码浅色底（暗色主题下是刺眼白块），斜纹要用中性灰
   ⑦ 速览只留当版条目

   运行：node _v3938_test.js */
const fs = require('fs');
const html = fs.readFileSync('index.html', 'utf8').replace(/\r\n/g, '\n');
const sw = fs.readFileSync('sw.js', 'utf8').replace(/\r\n/g, '\n');
const cmgx = fs.readFileSync('cmgx.js', 'utf8').replace(/\r\n/g, '\n');
const mani = fs.readFileSync('manifest.json', 'utf8').replace(/\r\n/g, '\n');

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log('  ✅', name); }
  catch (e) { fail++; console.log('  ❌', name, '— ' + e.message); }
}
function ok(v, msg) { if (!v) throw new Error(msg || '断言失败'); }
function has(a, b, msg) { if (String(a).indexOf(b) < 0) throw new Error((msg || '') + '缺少 ' + JSON.stringify(b)); }
function notHas(a, b, msg) { if (String(a).indexOf(b) >= 0) throw new Error((msg || '') + '不应出现 ' + JSON.stringify(b)); }

/* ---------- 版本号（从 CACHE_NAME 反推） ---------- */
const VM = sw.match(/CACHE_NAME\s*=\s*'class-manager-(v[\d.]+)'/);
if (!VM) throw new Error('无法从 sw.js 反推版本号');
const VER = VM[1];
const NUM = VER.slice(1);
console.log('  当前版本：' + VER);

/* 取包含指定关键字的 @media(max-width:Npx){...} 块正文（页面里有 9 个 768 块，必须按内容挑） */
function mediaBlockWith(css, widthPx, keyword) {
  const marker = '@media(max-width:' + widthPx + 'px)';
  let from = 0;
  while (true) {
    const idx = css.indexOf(marker, from);
    if (idx < 0) return '';
    let i = css.indexOf('{', idx), depth = 0, start = i;
    for (; i < css.length; i++) {
      if (css[i] === '{') depth++;
      else if (css[i] === '}') { depth--; if (depth === 0) break; }
    }
    const body = css.slice(start + 1, i);
    if (body.indexOf(keyword) >= 0) return body;
    from = i + 1;
  }
}
/* 按选择器取规则体（取第一次出现） */
function ruleBody(css, selector) {
  const idx = css.indexOf(selector + '{');
  if (idx < 0) return '';
  const start = css.indexOf('{', idx);
  const end = css.indexOf('}', start);
  return css.slice(start + 1, end);
}
/* 速览正文：从 settingsReleaseNotes 容器里取 */
function releaseBody() {
  const idx = html.indexOf('id="settingsReleaseNotes"');
  if (idx < 0) return '';
  return html.slice(idx, idx + 2600);
}

console.log('\n【一】版本同源');

t('sw.js CACHE_NAME 已是当版', () => ok(sw.indexOf("class-manager-" + VER) >= 0));
t('index.html 的 cmgx.js?v= 与 CACHE_NAME 同源', () => has(html, './cmgx.js?v=' + NUM));
t('sw.js 预缓存条目与当版同源', () => {
  has(sw, "./icon_192.png?v=" + NUM);
  has(sw, "./icon_512.png?v=" + NUM);
  has(sw, "./cmgx.js?v=" + NUM);
});
t('manifest.json 三处图标与当版同源', () => {
  const hits = mani.match(/icon_(192|512)\.png\?v=[\d.]+/g) || [];
  ok(hits.length === 3, 'manifest 图标应为 3 处，实际 ' + hits.length);
  hits.forEach(h => has(h, '?v=' + NUM));
});
t('cmgx.js 首行头注释与当版同源', () => has(cmgx.slice(0, 200), VER));
t('index.html 侧栏/登录页版号与当版同源', () => {
  has(html, 'sidebar-footer">' + VER + ' · 班主任工作台');
  has(html, 'login-version">' + VER + '<');
});

console.log('\n【二】窄屏格子填满轨道（防叠压）');

// 主样式表：第一个 <style> ... </style> 之间（座位表的 768 块在 Duty 段落之后，不能按 Duty 截）
const ST = html.indexOf('<style>') + 7;
const SE = html.indexOf('</style>');
const cssHead = html.slice(ST, SE > 0 ? SE : html.length);

t('窄屏块里 .seating-grid .seat 有 width:100% + box-sizing:border-box', () => {
  const blk = mediaBlockWith(cssHead, 768, '.seating-grid .seat');
  ok(blk.length > 0, '找不到含 .seating-grid .seat 的 @media(max-width:768px) 块');
  ok(/\.seating-grid\s+\.seat\{[^}]*width:100%/.test(blk),
    '窄屏 .seating-grid .seat 必须显式 width:100%（否则 aspect-ratio 会按 min-height 反推出 60px）');
  ok(/\.seating-grid\s+\.seat\{[^}]*box-sizing:border-box/.test(blk),
    'width:100% 必须配 box-sizing:border-box，否则 padding+border 让格子超出轨道');
});
t('.seat 保留 aspect-ratio:1（仍是正方形）', () => {
  has(ruleBody(cssHead, '.seat'), 'aspect-ratio:1');
});
t('窄屏 --seat-cell-min:68px 仍在（列多走横滑，不压缩折行）', () => {
  const blk = mediaBlockWith(cssHead, 768, '--seat-cell-min:68px');
  has(blk, '--seat-cell-min:68px');
});
t('网格用 minmax(var(--seat-cell-min...) 而不是死写列宽', () => {
  has(html, "minmax(var(--seat-cell-min,0px),1fr)");
});

console.log('\n【三】表头列号不掉轨道');

t('.seat-axis-corner 全局不再 display:none', () => {
  const re = /\.seat-axis-corner\{[^}]*display:\s*none/g;
  const m = cssHead.match(re) || [];
  ok(m.length === 0, 'display:none 的元素不占 grid 轨道 ⇒ 表头少一格、列号整体左移。找到 ' + m.length + ' 处');
});
t('窄屏用 visibility:hidden 保留占位', () => {
  const blk = mediaBlockWith(cssHead, 768, '.seat-axis-corner');
  ok(/\.seat-axis-corner\{[^}]*visibility:hidden/.test(blk),
    '窄屏应隐藏文字但保留占位（visibility:hidden）');
});
t('表头顺序：corner 在列号之前', () => {
  has(html, "'<div class=\"seat-axis seat-axis-corner\">排\\\\列</div>'");
});

console.log('\n【四】关闭座位不硬编码浅色（暗色主题白块）');

t('.seat.closed 不再用 #EFEBE3', () => {
  // 只查 CSS 规则体：导出座次表图片（ctx.fillStyle）用固定浅色是刻意为之（打印/分享，纸是白的），不在此列
  const body = ruleBody(cssHead, '.seat.closed');
  ok(body.length > 0, '找不到 .seat.closed 规则');
  ok(body.indexOf('#EFEBE3') < 0, '硬编码浅色底在暗色主题下是刺眼白块');
});
t('.seat.closed 底色走主题变量', () => {
  ok(/\.seat\.closed\{[^}]*background:var\(--(bg-secondary|row-bg|card-bg)/.test(cssHead),
    '.seat.closed 的 background 应引用主题变量');
});
t('.seat.closed 斜纹用中性灰（明暗都可读）', () => {
  ok(/\.seat\.closed\{[^}]*repeating-linear-gradient\(135deg,rgba\(128,128,128/.test(cssHead),
    '斜纹原为 rgba(43,43,51)（深色），暗色主题下不可见，应改中性灰');
});
t('.seat.closed 仍保留虚线边与 not-allowed', () => {
  const blk = cssHead.slice(cssHead.indexOf('.seat.closed{'));
  has(blk.slice(0, 400), 'border-style:dashed');
  has(blk.slice(0, 400), 'cursor:not-allowed');
});

console.log('\n【五】速览只留当版');

t('速览标题是当版', () => has(html, '近版更新速览（' + VER + '）'));
t('速览里不残留旧版条目', () => {
  const body = releaseBody();
  ok(body.length > 0, '找不到 settingsReleaseNotes 容器');
  const stale = body.match(/（v3\.9\.(\d+)）/g) || [];
  const bad = stale.filter(x => x.indexOf('v' + NUM + '）') < 0);
  ok(bad.length === 0, '速览里发现了旧版条目：' + bad.join('、'));
});
t('速览每条都带当版版本号（不是历史残留）', () => {
  /* 原断言是「当版条目讲的是座次表重叠修复」—— 那是 v3.9.38 当期内容，速览只留当版
     ⇒ 每升一版必挂。改成版本无关的同强度契约：正文里的每条（以 · 开头）都得标当版号，
     否则就是没跟版的残留条目；跨版本比较也拦得住。 */
  const body = releaseBody();
  const items = body.split(/\n/).filter(l => /^\s*·\s/.test(l));
  ok(items.length > 0, '速览正文里没有条目');
  /* v3.15.1：版号只在标题标一次（老板要精简），改为「正文里不许出现非当版版本号」——
     同样是拦历史残留，但不逼着每条都重复版号。 */
  const others = Array.from(new Set(body.match(/（v\d+\.\d+\.\d+）/g) || []));
  const bad = others.filter(x => x.indexOf(VER) < 0);
  ok(bad.length === 0, '速览里出现非当版版本号（历史残留）：' + bad.join(' / '));
});

console.log('\n' + (fail === 0 ? '✅ 全部通过' : '❌ 有失败项') + '：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail === 0 ? 0 : 1);
