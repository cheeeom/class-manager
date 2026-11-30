// [版本无关化 v1] 当版版本号从 sw.js 的 CACHE_NAME 反推；跟版时本文件无需改动。
/* v3.9.37 回归：数据分析手机端布局 + 顺手修的几处窄屏显示
   ── 起因 ──
   数据分析三个页签（学分/成绩/请假）的指标卡与图表用的是 cmgx.js 注入的固定网格：
   .cmGx-kpis 5 列 / .cmGx-kpis.cols6 6 列 / .cmGx-grid2 2 列，且**一条媒体查询都没有**。
   390px 手机上实测：六张指标卡各 51px（「平均学分」竖排成四行）、ECharts 容器只剩 143px
   （柱状图仅一根柱、轴标签糊成一团）。老板原话：「网页端正常 手机屏幕上就有点错乱不美观 图表也有问题」。
   ── 本测试钉住的契约 ──
   ① 版本四处同源（跟版不能漏）
   ② 三套网格三档断点：≤1024 三列、≤640 两列、≤640 图表单列
   ③ 断点块必须排在基线之后（同特异度靠源序，提前写会被 .cols6 反压）
   ④ 触摸端 hover 守卫存在且排在 .cmGx-card:hover 之后（否则点一下卡片浮起来不回落）
   ⑤ cmGxAdapt 收口在 cmGxChart 入口（markLine 标注挪左端 / grid 收窄 / 类目字号）
   ⑥ 各科均分轴 max 不再是字面 100（满分 150 的卷子均分 110 会被撑出轴外、标签被切）
   ⑦ 本周进退步榜的数值 label 必须 show:true（原来只在 item 里写 label 没开 show，宽屏窄屏都不显示）
   ⑧ 雷达图窄屏缩半径、趋势图窄屏去轴名并隐掉右轴 100 刻度
   ⑨ 成绩表包 .table-wrap（768 块给了 min-width:500px，无滚动容器 ⇒ 手机右侧列被裁）
   ⑩ 待办快捷栏 / 通知分类条不再被压扁
   ⑪ 速览只留当版条目

   运行：node _v3937_test.js */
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
function eq(a, b, msg) { if (a !== b) throw new Error((msg || '') + '期望 ' + JSON.stringify(b) + '，实际 ' + JSON.stringify(a)); }
function ok(v, msg) { if (!v) throw new Error(msg || '断言失败'); }
function has(a, b, msg) { if (String(a).indexOf(b) < 0) throw new Error((msg || '') + '缺少 ' + JSON.stringify(b)); }
function notHas(a, b, msg) { if (String(a).indexOf(b) >= 0) throw new Error((msg || '') + '不应出现 ' + JSON.stringify(b)); }

/* ---------- 版本号（从 CACHE_NAME 反推） ---------- */
const VM = sw.match(/CACHE_NAME\s*=\s*'class-manager-(v[\d.]+)'/);
if (!VM) throw new Error('无法从 sw.js 反推版本号');
const VER = VM[1];
const NUM = VER.slice(1);
console.log('  当前版本：' + VER);

/* ---------- cmgx 样式串（注入的 <style> 文本，JS 里以 \n 字面量分隔） ---------- */
const cssM = cmgx.match(/s\.textContent\s*=\s*"([\s\S]*?)";/);
if (!cssM) throw new Error('找不到 cmgx 注入的样式串');
const CSS = cssM[1].replace(/\\n/g, '\n');

console.log('\n① 版本同源');
t('index 的 cmgx.js?v= 与 CACHE_NAME 同源', () => {
  has(html, './cmgx.js?v=' + NUM, 'index <script src>');
});
t('apple-touch-icon 与 CACHE_NAME 同源', () => {
  has(html, 'href="./icon_192.png?v=' + NUM + '"');
});
t('manifest 三处图标与 CACHE_NAME 同源', () => {
  eq(mani.split('?v=' + NUM).length - 1, 3, 'manifest 图标数量');
  notHas(mani, '?v=' + (parseFloat(NUM) - 0.01).toFixed(2));
});
t('sw 预缓存的 cmgx 与 CACHE_NAME 同源', () => {
  has(sw, "'./cmgx.js?v=" + NUM + "'");
});
t('cmgx.js 首行头注释跟当版', () => {
  has(cmgx.slice(0, 200), '（' + VER + '）');
});

console.log('\n② 三套网格的断点');
t('存在 ≤640 断点块', () => { has(CSS, '@media(max-width:640px)'); });
t('≤640：指标卡两列（cols6 一起收）', () => {
  const st = CSS.indexOf('@media(max-width:640px)');
  const blk = CSS.slice(st, CSS.indexOf('@media(max-width:380px)', st));
  has(blk, '.cmGx-kpis,.cmGx-kpis.cols6{grid-template-columns:repeat(2,minmax(0,1fr))');
});
t('≤640：图表单列', () => {
  // 640 块里有多条规则共用一对花括号，边界要取到下一个 @media，不能取第一个 '}'
  const st = CSS.indexOf('@media(max-width:640px)');
  const blk = CSS.slice(st, CSS.indexOf('@media(max-width:380px)', st));
  has(blk, '.cmGx-grid2{grid-template-columns:1fr}');
});
t('≤1024：指标卡三列', () => {
  const blk = CSS.slice(CSS.indexOf('@media(max-width:1024px)'));
  has(blk.slice(0, blk.indexOf('@media', 20)), 'repeat(3,minmax(0,1fr))');
});
t('基线仍是 5 列 / cols6 六列（桌面不许被改坏）', () => {
  has(CSS, '.cmGx-kpis{display:grid;grid-template-columns:repeat(5,minmax(0,1fr))');
  has(CSS, '.cmGx-kpis.cols6{grid-template-columns:repeat(6,minmax(0,1fr))}');
});

console.log('\n③ 断点源序（同特异度靠源序）');
t('640 断点排在基线 .cmGx-kpis.cols6 之后', () => {
  const base = CSS.indexOf('.cmGx-kpis.cols6{grid-template-columns');
  const mq = CSS.indexOf('@media(max-width:640px)');
  ok(base > 0 && mq > base, '断点块必须写在基线之后，实测 base=' + base + ' mq=' + mq);
});
t('1024 断点排在基线之后', () => {
  ok(CSS.indexOf('@media(max-width:1024px)') > CSS.indexOf('.cmGx-grid2{display:grid'));
});

console.log('\n④ 触摸端 hover 守卫');
t('存在 @media(hover:none) 守卫', () => { has(CSS, '@media(hover:none){.cmGx-card:hover{transform:none'); });
t('守卫排在 .cmGx-card:hover 之后', () => {
  const hover = CSS.indexOf('.cmGx-card:hover{transform:translateY(-2px)');
  const guard = CSS.indexOf('@media(hover:none){.cmGx-card:hover{transform:none');
  ok(hover > 0 && guard > hover, 'hover=' + hover + ' guard=' + guard);
});

console.log('\n⑤ cmGxAdapt 收口');
t('存在 cmGxNarrow 且阈值 640', () => {
  has(cmgx, 'function cmGxNarrow() { return ((window.innerWidth || 999) <= 640); }');
});
t('cmGxChart 入口调用 cmGxAdapt', () => {
  const fn = cmgx.slice(cmgx.indexOf('function cmGxChart('), cmgx.indexOf('function cmGxChart(') + 400);
  has(fn, 'option = cmGxAdapt(option);');
});
t('markLine 的 insideEndTop 挪到 insideStartTop', () => {
  has(cmgx, "m.label.position = 'insideStartTop';");
  has(cmgx, "m.label.position !== 'insideEndTop'");
});
t('只改 insideEndTop，不碰 xAxis 那条 end', () => {
  notHas(cmgx, "m.label.position === 'end'");
});

console.log('\n⑥ 各科均分轴上限');
t('xAxis max 是函数而非字面 100', () => {
  const blk = cmgx.slice(cmgx.indexOf("cmGxChart('cmGxSubj'"), cmgx.indexOf("cmGxChart('cmGxSubj'") + 500);
  has(blk, 'max: function (v)');
  notHas(blk, 'cmGxAxisY({ max: 100 })');
});
t('各科均分 grid 右侧留白 ≥ 40（给条尾数值）', () => {
  const blk = cmgx.slice(cmgx.indexOf("cmGxChart('cmGxSubj'"), cmgx.indexOf("cmGxChart('cmGxSubj'") + 500);
  has(blk, 'right: 42');
});

console.log('\n⑦ 进退步榜数值 label');
t('label 显式 show:true', () => {
  const blk = cmgx.slice(cmgx.indexOf("cmGxChart('cmGxCdMovers'"), cmgx.indexOf("cmGxChart('cmGxCdMovers'") + 1600);
  has(blk, 'label: { show: true, position:');
});
t('负值走 insideLeft（不走 left，避免顶到姓名列）', () => {
  const blk = cmgx.slice(cmgx.indexOf("cmGxChart('cmGxCdMovers'"), cmgx.indexOf("cmGxChart('cmGxCdMovers'") + 1600);
  has(blk, "position: c.net >= 0 ? 'right' : 'insideLeft'");
});

console.log('\n⑧ 雷达 / 趋势窄屏');
t('雷达窄屏缩半径到 42%', () => { has(cmgx, "radius: cmGxNarrow() ? '42%' : '62%'"); });
t('趋势图窄屏去轴名', () => { has(cmgx, "name: cmGxNarrow() ? '' : '分'"); });
t('趋势图窄屏隐掉右轴 100 刻度', () => {
  has(cmgx, "(cmGxNarrow() && v === 100) ? '' : v");
});
t('趋势图两条百分比线窄屏不显示数值', () => {
  eq(cmgx.split('label: { show: !cmGxNarrow() }').length - 1, 2, '及格率/优秀率两处');
});

console.log('\n⑨ 成绩表横滑');
t('grade-table 被 .table-wrap 包裹', () => {
  has(html, '<div class="table-wrap"><table class="grade-table">');
});
t('768 块的 min-width:500px 保留（横滑才有意义）', () => {
  has(html, '.grade-table{min-width:500px;font-size:12px}');
});

console.log('\n⑩ 待办快捷栏 / 通知分类条');
t('#todoQuickBar 有窄屏两行规则', () => {
  has(html, '#todoQuickBar{flex-wrap:wrap}');
  has(html, '#todoQuickBar #todoQuickInput{flex:1 1 100%;min-width:0}');
});
t('通知分类按钮不收缩不折行', () => {
  has(html, '#noticeCats .btn{flex-shrink:0;white-space:nowrap}');
});
t('通知模板分类标签 nowrap', () => {
  has(html, 'border-radius:10px;white-space:nowrap;display:inline-block');
});

console.log('\n⑪ 速览只留当版');
t('速览标题跟当版', () => { has(html, '近版更新速览（' + VER + '）'); });
t('速览正文不含上一版条目', () => {
  const blk = html.slice(html.indexOf('id="settingsReleaseNotes"'), html.indexOf('id="settingsReleaseNotes"') + 1600);
  /* 版本无关化：原正则写死 v3\.9\.\d+ —— 升到 v3.10.0 就一个都匹配不到，白过。
     改成任意 x.y.z 形态（强度更高：连跨大版本号的旧条目也拦得住）。 */
  const vers = [...new Set((blk.match(/（v\d+\.\d+\.\d+）/g) || []))];
  eq(JSON.stringify(vers), JSON.stringify(['（' + VER + '）']), '速览版本集合');
});

console.log('\n────────────────────────────');
console.log('  结果：' + pass + ' 通过 / ' + fail + ' 失败');
if (fail) process.exit(1);
