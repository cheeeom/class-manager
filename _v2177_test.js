// [版本无关化 v1] 当版版本号从 sw.js 的 CACHE_NAME 反推；跟版时本文件无需改动。
const V = (function () {
  try {
    var m = /CACHE_NAME\s*=\s*'class-manager-(v[\d.]+)'/.exec(require('fs').readFileSync(require('path').join(__dirname, 'sw.js'), 'utf8'));
    return m ? m[1] : '';
  } catch (e) { return ''; }
})();
if (!V) throw new Error('[版本无关化] 未能从 sw.js 反推版本号（CACHE_NAME 缺失或路径不对）');
const VR = V.replace(/\./g, '\\.');
/* v2.17.19/20 回归测试：档案详情新版式 + 拼音排序 + 寝室→性别补写 + 德育记录本学期/折叠
   + 荣誉墙类型筛选 + 证书导出；v2.17.30 证书去红章/去班主任署名/日期右对齐空两格/班级全称落款。
   运行：node _v2177_test.js */
const fs = require('fs');
const html = fs.readFileSync('index.html', 'utf8').replace(/\r\n/g, '\n');

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log('  ✅', name); }
  catch (e) { fail++; console.log('  ❌', name, '—', e.message); }
}
function eq(a, b, msg) { if (a !== b) throw new Error((msg || '') + `期望 ${JSON.stringify(b)}，实际 ${JSON.stringify(a)}`); }
function has(a, b, msg) { if (a.indexOf(b) < 0) throw new Error((msg || '') + `缺少 ${JSON.stringify(b)}`); }

function extractFn(name) {
  const lines = html.split('\n');
  const start = lines.findIndex(l => l.indexOf('function ' + name + '(') >= 0);
  if (start < 0) throw new Error('未找到函数 ' + name);
  let depth = 0, buf = [], began = false;
  for (let i = start; i < lines.length; i++) {
    const ln = lines[i];
    for (const ch of ln) { if (ch === '{') { depth++; began = true; } else if (ch === '}') depth--; }
    buf.push(ln);
    if (began && depth === 0) break;
  }
  return eval('(' + buf.join('\n') + ')');
}
// 模块级绑定：eval 出来的函数闭包在 test 模块顶端，统一提供 _pyCollator / DORM_GENDER_RULES / dormNoOf
var _pyCollator = (typeof Intl !== 'undefined' && Intl.Collator)
  ? new Intl.Collator('zh-Hans-CN', { sensitivity: 'variant', numeric: true })
  : null;
var dormNoOf = extractFn('dormNoOf');
var normalizeDormTag = extractFn('normalizeDormTag');
var isDormTag = extractFn('isDormTag');
// v2.17.30 注入 const 常量依赖（DORM_RE 是 const，eval 抽函数没法闭包到）
const _dormReMatch = html.match(/const DORM_RE = (\/[\s\S]*?\/);/);
var DORM_RE = _dormReMatch ? eval(_dormReMatch[1]) : null;
  var studentGender = extractFn('studentGender');
  const dormGenderConsensusOf = extractFn('dormGenderConsensusOf');
const fillStudentGenderFromDorm = extractFn('fillStudentGenderFromDorm');
const pinyinNameCmp = extractFn('pinyinNameCmp');
const sortStudentsByPinyin = extractFn('sortStudentsByPinyin');
const names = ['王小明','陈晨','赵敏','李雷','孙悦','张伟'];
var state = { className: '26级幼保2班', classNameFull: '' };   // certClassName 依赖

console.log('=== 语法检查 ===');
t('index.html 主 <script> 块可被完整编译', () => {
  [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].forEach(m => new Function(m[1]));
});

console.log('\n=== v2.18.13 版本三处同步 ===');
t('登录页 / 侧栏 / SW CACHE_NAME = v2.18.13', () => {
  if (!new RegExp('login-version">' + VR + '<').test(html)) throw new Error('登录页版本号未更新');
  if (!new RegExp('sidebar-footer">' + VR + ' ·').test(html)) throw new Error('侧栏版本号未更新');
  if (!fs.readFileSync('sw.js', 'utf8').replace(/\r\n/g, '\n').includes('class-manager-' + V + '')) throw new Error('SW CACHE_NAME 未更新');
});

console.log('\n=== 排序函数与档案名单（v3.9.20 起按学号） ===');
t('Intl.Collator zh 拼接 + sortStudentsByPinyin 已就位', () => {
  has(html, "new Intl.Collator('zh-Hans-CN'", '缺拼音 collator');
  has(html, 'function sortStudentsByPinyin(', '缺排序函数');
});
t('renderProfileList 走 bySid（默认排序统一到学号）', () => {
  if (!/function renderProfileList\(\)[\s\S]*?bySid\(state\.students/.test(html)) throw new Error('未接入 bySid');
  if (/function renderProfileList\(\)[\s\S]*?sortStudentsByPinyin\(state\.students/.test(html)) throw new Error('档案名单仍在用拼音排序');
});
t('拼音排序：陈晨<李雷<孙悦<王小明<张伟<赵敏（按 zh 字典序）', () => {
  const sorted = sortStudentsByPinyin(names.map(n => ({ name: n, sid: '' }))).map(x => x.name);
  eq(JSON.stringify(sorted), JSON.stringify(['陈晨','李雷','孙悦','王小明','张伟','赵敏']));
});

  t('dormGenderConsensusOf：以住定性——成员性别推导男寝/女寝，混住不推断', () => {
    var students = [
      { id: 1, tags: ['7栋-214室'], profile: { gender: '男' } },
      { id: 2, tags: ['6栋-801室'], profile: { gender: '女' } },
      { id: 3, tags: ['6栋-801室'] },
      { id: 4, tags: ['6栋-809室'] },
      { id: 5, tags: ['6栋-810室'], profile: { gender: '男' } },
      { id: 6, tags: ['6栋-810室'], profile: { gender: '女' } }
    ];
    eq(dormGenderConsensusOf('7栋-214室', students), '男');
    eq(dormGenderConsensusOf('6栋-801室', students), '女');   // 有空性别成员不挡共识
    eq(dormGenderConsensusOf('6栋-809室', students), '');      // 无可依成员
    eq(dormGenderConsensusOf('6栋-810室', students), '');      // 男女混住 → 不推断
    eq(dormGenderConsensusOf('7栋-215室', students), '');      // 无人住
    eq(dormGenderConsensusOf('', students), '');
  });
  t('dormGenderConsensusOf：excludeId 排除本人', () => {
    var students = [{ id: 1, tags: ['7栋-300室'], profile: { gender: '女' } }];
    eq(dormGenderConsensusOf('7栋-300室', students), '女');
    eq(dormGenderConsensusOf('7栋-300室', students, 1), '');   // 排除自己后无依据
  });
  t('fillStudentGenderFromDorm：性别为空 → 按同寝共识补写；已填不覆盖；无依据不填', () => {
    state.students = [   // 复用模块级 state（extractFn 出的函数闭包引用它）
      { id: 1, tags: ['6栋-802室'] },
      { id: 2, tags: ['6栋-802室'], profile: { gender: '女', timeline: [] } }
    ];
    var s1 = state.students[0];
    eq(fillStudentGenderFromDorm(s1), true);
    eq(s1.profile.gender, '女');
    var s2 = { id: 2, tags: ['6栋-802室'], profile: { gender: '男', timeline: [] } };
    eq(fillStudentGenderFromDorm(s2), false);
    eq(s2.profile.gender, '男');
    var s3 = { id: 3, tags: ['6栋-999室'], profile: { gender: '' } };
    eq(fillStudentGenderFromDorm(s3), false);
    eq(s3.profile.gender, '');
    var s4 = { id: 4, tags: [] };
    eq(fillStudentGenderFromDorm(s4), false);
  });

t('renderProfiles 启动时调 fillAllDormGenders 全校兜底', () => {
  if (!/function renderProfiles\(\)\{[\s\S]*?fillAllDormGenders\(\)/.test(html)) throw new Error('未挂载全校补写');
});

console.log('\n=== 档案详情新版式 ===');
t('新版 CSS 类齐：.pf-summary/.pf-credit/.pf-chip/.pf-notes/.pf-section/.deyu-scroll 等', () => {
  ['.pf-summary{', '.pf-avatar{', '.pf-name{', '.pf-credit{', '.pf-chip.male', '.pf-chip.female',
   '.pf-notes{', '.pf-section{', '.pf-section-head{', '.deyu-scroll{', '.deyu-row{',
   '.pf-honor-row{', '.pf-empty{'].forEach(m => has(html, m, '缺样式 ' + m));
});
t('renderProfileDetail 头部概要 + 备注卡 + 三段折叠卡结构', () => {
  const fn = html.match(/function renderProfileDetail\([\s\S]*?\n\}/)[0];
  if (!fn.includes('pf-summary')) throw new Error('缺头部概要');
  if (!fn.includes('pf-credit')) throw new Error('缺学分大字号');
  if (!fn.includes('pf-chip')) throw new Error('缺性别芯片');
  if (!fn.includes('pf-notes')) throw new Error('缺备注卡');
  if (!fn.includes('<svg class="ic"><use href="#i-chart-bars"/></svg> 德育记录')) throw new Error('缺德育卡');
  if (!fn.includes('<svg class="ic"><use href="#i-sprout"/></svg> 成长记录')) throw new Error('缺成长记录卡');
  if (!fn.includes('<svg class="ic"><use href="#i-award"/></svg> 学生荣誉')) throw new Error('缺学生荣誉卡');
  if (!fn.includes('exportHonorCert(')) throw new Error('学生荣誉卡未接证书导出');
  if (!html.includes('function pfSemesterStartTs')) throw new Error('德育卡未启用学期过滤');
});
t('德育记录可折叠 + 滚动容器限高', () => {
  if (!html.includes('max-height:250px;overflow-y:auto')) throw new Error('缺滚动限高');
  has(html, 'function pfSectionToggle(', '缺折叠切换函数');
});

console.log('\n=== 荣誉墙类型筛选 + 证书导出 ===');
t('_honorScope 默认「全部」 + setHonorScope 函数 + 等级 first chip 文案「不限」', () => {
  if (!/var _honorScope = '全部';/.test(html)) throw new Error('缺默认类型筛选变量');
  if (!html.includes('function setHonorScope(')) throw new Error('缺 setHonorScope');
  if (!/l==='全部'\?'不限'/.test(html)) throw new Error('缺「不限」等级文案');
});
t('renderHonors 列表过滤包含类型（_honorScope）', () => {
  const fn = html.match(/function renderHonors\(\)\{[\s\S]*?\n\}/)[0];
  if (!fn.includes('_honorScope')) throw new Error('renderHonors 未按类型筛选');
});
t('每张荣誉卡含「<svg class="ic"><use href="#i-chart-doc"/></svg> 证书」按钮（点导出证书图片）', () => {
  if (!html.includes('exportHonorCert(${h.id})')) throw new Error('缺证书按钮');
});
t('证书画布生成函数 + 导出函数就位', () => {
  ['function drawHonorCertCanvas(', 'function exportHonorCert(', 'function honorCertEntity('].forEach(m => has(html, m, '缺' + m));
});

console.log('\n=== v2.17.30 证书导出：去红章 / 去班主任署名 / 日期右对齐空两格 / 班级全称落款 ===');
t('红章「班主任荣誉专用章」整块移除（不再出现专用章/红章描画）', () => {
  if (html.indexOf('班主任荣誉专用章') >= 0) throw new Error('仍残留红章文案');
  if (html.indexOf('专用章') >= 0) throw new Error('仍残留「专用章」');
  if (html.indexOf('班主任\", 1180') >= 0) throw new Error('仍残留红章内文字');
  const fn = html.match(/function drawHonorCertCanvas\([\s\S]*?\n\}/)[0];
  if (fn.indexOf('arc(') >= 0) throw new Error('证书内仍有圆形描画（红章圆）');
});
t('证书内已无「班主任：」署名行', () => {
  const fn = html.match(/function drawHonorCertCanvas\([\s\S]*?\n\}/)[0];
  if (fn.indexOf('班主任') >= 0) throw new Error('证书内仍出现班主任字样');
});
t('班级全称落款：certClassName 取 classNameFull，留空回退 className', () => {
  if (!html.includes('function certClassName(')) throw new Error('缺 certClassName');
  const certClassName = extractFn('certClassName');
  const oldFull = state.classNameFull, oldName = state.className;
  state.classNameFull = '2026级幼儿保育2班'; state.className = '26级幼保2班';
  eq(certClassName(), '2026级幼儿保育2班', '有全称取全称');
  state.classNameFull = '';
  eq(certClassName(), '26级幼保2班', '无全称回退班级名称');
  state.classNameFull = oldFull; state.className = oldName;
});
t('证书绘制用 certClassName（顶部抬头 + 底部落款两处）', () => {
  const fn = html.match(/function drawHonorCertCanvas\([\s\S]*?\n\}/)[0];
  const cnt = fn.split('certClassName()').length - 1;
  if (cnt < 2) throw new Error('证书应至少两处用班级全称，实际 ' + cnt + ' 处');
  if (fn.indexOf('state.className') >= 0) throw new Error('证书内仍直读 state.className（不走全称）');
});
t('v2.17.30 落款居中布局：班级全称在上（H/2, H-150）+ 日期在下（H/2, H-100），两者对齐', () => {
  const fn = html.match(/function drawHonorCertCanvas\([\s\S]*?\n\}/)[0];
  if (!/ctx\.fillText\(certClassName\(\), W \/ 2, H - 150\)/.test(fn)) throw new Error('班级全称未居中绘制');
  if (!/ctx\.fillText\(dtx, W \/ 2, H - 100\)/.test(fn)) throw new Error('日期未居中绘制');
  // 不应再出现 v2.17.20 的右对齐版（dtx + 全角空格×2）
  if (/dtx \+ '　　'/.test(fn)) throw new Error('仍残留 v2.17.20 右对齐+全角空格');
});
t('honorCertEntity 集体荣誉主语也用班级全称', () => {
  const fn = html.match(/function honorCertEntity\([\s\S]*?\n\}/)[0];
  if (fn.indexOf('certClassName()') < 0) throw new Error('集体主语未走 certClassName');
});
t('classNameFull 数据链路五处齐：默认 / 本地读 / saveData 手写 / 云白名单 / 云合并', () => {
  if (!/\{ key:'classNameFull', def:''/.test(html)) throw new Error('state 默认缺 classNameFull（schema）');
  if (!/state\.classNameFull = d\.classNameFull/.test(html)) throw new Error('loadData 未读 classNameFull');
  if (!/if\(!f\.cfs \|\| f\.nosv\) return;/.test(html)) throw new Error('saveData 未遍历 schema 落盘 classNameFull');
  if (!/\{ key:'classNameFull', def:'', cfs:1/.test(html)) throw new Error('云白名单缺 classNameFull（schema cfs）');
  if (!/\{ key:'classNameFull', def:'', cfs:1, ms:'scalarFill' \}/.test(html)) throw new Error('smartMergeData 未合并 classNameFull（schema ms=scalarFill）');
});
t('设置页有班级全称输入框 + 保存函数 + 渲染回填 + 状态提示', () => {
  if (!html.includes('id="classNameFullInput"')) throw new Error('设置页缺全称输入框');
  if (!html.includes('function saveClassNameFull(')) throw new Error('缺 saveClassNameFull');
  if (!/renderSettings\(\)\{[\s\S]*?classNameFullInput/.test(html)) throw new Error('renderSettings 未回填全称');
  if (!html.includes('id="classNameFullStatus"')) throw new Error('缺状态提示 id');
});
t('v2.17.30 saveClassName 自动镜像：保存班级名称时若 classNameFull 空则同步', () => {
  const fn = html.match(/function saveClassName\(\)\{[\s\S]*?\n\}/)[0];
  if (!/if\(!state\.classNameFull\)\{[\s\S]*?state\.classNameFull = name/.test(fn)) throw new Error('saveClassName 未做自动镜像');
});
t('v2.17.30 exportHonorCert 全称为空时温柔提示一次（不重复打扰）', () => {
  if (!/__cmFullNameToastShown/.test(html)) throw new Error('导出函数未加一次性提示开关');
  if (!/班级全称未设置|班级全称为空/.test(html)) throw new Error('缺全称为空引导文案');
});

console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
process.exit(fail ? 1 : 0);
