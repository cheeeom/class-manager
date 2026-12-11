// [版本无关化 v1] 当版版本号从 sw.js 的 CACHE_NAME 反推；跟版时本文件无需改动。
/* v3.10.1 回归：荣誉墙「个人获奖」由手打姓名改为搜索点选多选
   ── 起因（老板原话）──
   「班主任工作台中荣誉墙登记中 如果选择个人获奖 需要逐个打字输入学生姓名
     可以改成点击选择或者搜索学生点击选择吗 参考加减分的候选框」
   ── 改造口径 ──
   交互抄加减分那套（studentSuggestDropdown）：点输入框列全班 → 点一下选中 → 再点取消，
   也支持打姓名/学号筛选；选中的人以标签形式列在下方，点标签可直接移除。
   零命中不是死路：把输入的那个词当姓名直接加进去（转走的学生、外班同学不在名单里）。
   ── 数据模型刻意不动 ──
   h.persons 仍是「姓名字符串数组」。荣誉可能颁给已转走/外班的人，这些人不在
   state.students 里，改存 id 会当场丢名字；存姓名则历史记录、证书导出（按姓名出证）、
   云同步合并全部零改动。

   ── 本测试钉住的契约 ──
   ① 输入框换成搜索框 + 浮层 + 已选标签区；旧的手打单输入框彻底下线
   ② 组件层新增 opts.emptyHtml(q)，老的三处调用（加减分/劳动整改/请假）行为不变
   ③ 点选语义 = toggle（选中再点取消），同名按姓名去重
   ④ 手动添加支持「张三、李四」一次粘一串（原手打习惯不丢）
   ⑤ 编辑老记录能把 persons 回填成标签（存的是姓名，不要求能在名单里查到）
   ⑥ saveHonor 取已点选集合；「个人」空选被拦；「集体」不写 persons

   运行：node _v3101_test.js */
const fs = require('fs');
const html = fs.readFileSync('index.html', 'utf8').replace(/\r\n/g, '\n');
const sw = fs.readFileSync('sw.js', 'utf8').replace(/\r\n/g, '\n');

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log('  ✅', name); }
  catch (e) { fail++; console.log('  ❌', name, '— ' + e.message); }
}
function ok(v, msg) { if (!v) throw new Error(msg || '断言失败'); }
function has(a, b, msg) { if (String(a).indexOf(b) < 0) throw new Error((msg || '') + '缺少 ' + JSON.stringify(b)); }
function notHas(a, b, msg) { if (String(a).indexOf(b) >= 0) throw new Error((msg || '') + '不应出现 ' + JSON.stringify(b)); }

const VM = sw.match(/CACHE_NAME\s*=\s*'class-manager-(v[\d.]+)'/);
if (!VM) throw new Error('无法从 sw.js 反推版本号');
const VER = VM[1];

/* 取函数体：从 `function name(` 到下一个顶格 `\nfunction ` */
function fnBody(name) {
  const i = html.indexOf('function ' + name + '(');
  if (i < 0) throw new Error('找不到函数 ' + name);
  const j = html.indexOf('\nfunction ', i + 10);
  return html.slice(i, j < 0 ? html.length : j);
}

/* matchStudentsByName 同样从源码抽，别复制一份——否则测的筛选口径和用的可能不是同一份 */
const matchStudentsByName = new Function(fnBody('matchStudentsByName') + '\nreturn matchStudentsByName;')();

/* ---------- 沙箱：把荣誉墙那段真实源码抽出来执行（不复制粘贴，避免测的和用的不是同一份） ---------- */
function mkSandbox(students) {
  const els = {};
  function mkEl(id) {
    return { id, value: '', innerHTML: '', style: { display: '' }, focus() {}, select() {} };
  }
  const doc = { getElementById(id) { return els[id] || (els[id] = mkEl(id)); } };
  const start = html.indexOf('var _honorPersonNames');
  const end = html.indexOf('function openHonorAdd(');
  if (start < 0 || end < 0 || end < start) throw new Error('切不出荣誉墙选人源码块');
  const block = html.slice(start, end);

  const src = block + '\n' + fnBody('saveHonor') + '\n' + `
    return {
      get names(){ return _honorPersonNames; },
      resetHonorPersons, renderHonorPersonChips, removeHonorPerson,
      addHonorPersonByName, toggleHonorPersonByName, addHonorPersonManual,
      onHonorPersonKeydown, saveHonor
    };`;

  const state = { students: students, honors: [], nextHonorId: 1 };
  const f = new Function(
    'document', 'escapeHtml', 'showToast', 'state', 'bySid',
    'matchStudentsByName', 'studentSuggestDropdown', 'saveData',
    'closeModal', 'renderHonors', 'todayStr', 'toasts', 'dsRestrictedHonorAny', 'confirm', src
  );
  const toasts = [];
  const api = f(
    doc,
    s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])),
    (m, k) => { toasts.push([m, k]); },
    state,
    arr => arr.slice(),
    matchStudentsByName,
    () => {},                            /* 下拉组件：此处只测登记逻辑，不测渲染 */
    () => {}, () => {}, () => {}, () => '2026-12-01',
    toasts,
    () => [],                           /* v3.12.5 dsRestrictedHonorAny：本套件不测处分，等价桩 */
    () => true                          /* v3.12.5 confirm：saveHonor 新增处分期软提示，宿主要给全局（Node 没有） */
  );
  api._doc = doc; api._state = state; api._toasts = toasts; api._els = els;
  return api;
}

const STU = [
  { id: 1, name: '张三', sid: 1 },
  { id: 2, name: '李四', sid: 2 },
  { id: 3, name: '王五', sid: 3 }
];

console.log('\n=== ① 结构：搜索框 + 浮层 + 已选标签区 ===');

t('三项 DOM 齐备', () => {
  ['honorPersonInput', 'honorPersonDropdown', 'honorPersonChips'].forEach(id => {
    has(html, 'id="' + id + '"', '缺 ' + id + '：');
  });
});
t('浮层复用公共组件类 search-select-dropdown', () => {
  const i = html.indexOf('id="honorPersonDropdown"');
  has(html.slice(i, i + 80), 'search-select-dropdown');
});
t('旧的手打单输入框已下线（id="honorPersons" 与 split 解析都没了）', () => {
  notHas(html, 'id="honorPersons"', '旧输入框残留：');
  notHas(html, "getElementById('honorPersons')", '旧取值残留：');
  notHas(html, "document.getElementById('honorPersons').value.split", '旧解析残留：');
});
t('容器 honorPersonsWrap 保留（显隐切换仍按类型）', () => {
  has(html, 'id="honorPersonsWrap"');
});
t('交互绑定齐全：input / focus / blur / keydown', () => {
  const i = html.indexOf('id="honorPersonInput"');
  const seg = html.slice(i, i + 600);
  ['oninput="filterHonorStudents()"', 'onfocus="showHonorStudentList()"', 'onkeydown="onHonorPersonKeydown(event)"'].forEach(a => has(seg, a, '绑定点缺 ' + a + '：'));
  has(seg, 'onblur="setTimeout(hideHonorStudentList,200)"');
});

console.log('\n=== ② 组件层：emptyHtml 自定义空态，老调用不受影响 ===');
t('组件认 opts.emptyHtml(q)', () => {
  const b = fnBody('studentSuggestDropdown');
  has(b, 'opts.emptyHtml');
  has(b, 'opts.emptyHtml(q)');
});
t('缺省仍是「无匹配学生」文案（加减分/劳动整改/请假三处零改动）', () => {
  const b = fnBody('studentSuggestDropdown');
  has(b, '无匹配学生');
  ok(!/emptyHtml:/.test(b.replace(/opts\.emptyHtml/g, '')), '组件内不应塞死某个站点的空态');
});
t('三处老调用没有传 emptyHtml', () => {
  ['filterCreditStudents', 'filterPunishStudents', 'filterLeaveStudents'].forEach(n => {
    notHas(fnBody(n), 'emptyHtml', n + ' 不应传 emptyHtml：');
  });
});

console.log('\n=== ③ 点选语义：toggle + 按姓名去重 ===');
t('点一下加入、再点取消', () => {
  const s = mkSandbox(STU);
  s.resetHonorPersons([]);
  s.toggleHonorPersonByName('张三');
  ok(s.names.length === 1 && s.names[0] === '张三', '首次点选应加入');
  s.toggleHonorPersonByName('张三');
  ok(s.names.length === 0, '再点应取消');
});
t('多人累积顺序 = 点选顺序', () => {
  const s = mkSandbox(STU);
  s.resetHonorPersons([]);
  s.toggleHonorPersonByName('李四');
  s.toggleHonorPersonByName('张三');
  ok(s.names.join(',') === '李四,张三', '实际 ' + s.names.join(','));
});
t('addHonorPersonByName 对同名去重', () => {
  const s = mkSandbox(STU);
  s.resetHonorPersons([]);
  s.addHonorPersonByName('张三');
  s.addHonorPersonByName('张三');
  ok(s.names.length === 1, '同名不应重复登记');
});
t('addHonorPersonByName 忽略空串 / 纯空白', () => {
  const s = mkSandbox(STU);
  s.resetHonorPersons([]);
  s.addHonorPersonByName('');
  s.addHonorPersonByName('   ');
  s.addHonorPersonByName(null);
  ok(s.names.length === 0, '空输入不应进名单');
});
t('点标签移除按序号，越界不炸', () => {
  const s = mkSandbox(STU);
  s.resetHonorPersons(['张三', '李四', '王五']);
  s.removeHonorPerson(1);
  ok(s.names.join(',') === '张三,王五', '实际 ' + s.names.join(','));
  s.removeHonorPerson(-1);
  s.removeHonorPerson(99);
  ok(s.names.length === 2, '越界应静默');
});

console.log('\n=== ④ 手动添加：原手打能力不丢 ===');
t('顿号分隔一次加多人', () => {
  const s = mkSandbox(STU);
  s.resetHonorPersons([]);
  s._doc.getElementById('honorPersonInput').value = '赵六、钱七';
  s.addHonorPersonManual();
  ok(s.names.join(',') === '赵六,钱七', '实际 ' + s.names.join(','));
  ok(s._doc.getElementById('honorPersonInput').value === '', '加完应清空输入框');
});
t('逗号 / 空格 / 全角逗号都认', () => {
  const s = mkSandbox(STU);
  s.resetHonorPersons([]);
  s._doc.getElementById('honorPersonInput').value = 'A,B C，D';
  s.addHonorPersonManual();
  ok(s.names.length === 4, '应拆成 4 人，实际 ' + s.names.join(','));
});
t('外班学生不与名单冲突：就是一段普通文本', () => {
  const s = mkSandbox(STU);
  s.resetHonorPersons([]);
  s._doc.getElementById('honorPersonInput').value = '外班·陈同学';
  s.addHonorPersonManual();
  ok(s.names[0] === '外班·陈同学', '应原样保存');
});
t('回车：唯一命中直接选上并清空输入', () => {
  const s = mkSandbox(STU);
  s.resetHonorPersons([]);
  s._doc.getElementById('honorPersonInput').value = '张';
  let prevented = false;
  s.onHonorPersonKeydown({ key: 'Enter', preventDefault() { prevented = true; } });
  ok(prevented, '回车必须 preventDefault（别提交表单）');
  ok(s.names.join(',') === '张三', '唯一命中应选上，实际 ' + s.names.join(','));
  ok(s._doc.getElementById('honorPersonInput').value === '', '选完应清空');
});
t('回车：零命中当姓名收下（转走的学生也能登记）', () => {
  const s = mkSandbox(STU);
  s.resetHonorPersons([]);
  s._doc.getElementById('honorPersonInput').value = '周八';
  s.onHonorPersonKeydown({ key: 'Enter', preventDefault() {} });
  ok(s.names.join(',') === '周八', '零命中应作为姓名添加，实际 ' + s.names.join(','));
});
t('回车：多人命中不擅自替老师选', () => {
  const s = mkSandbox([{ id: 1, name: '张伟', sid: 1 }, { id: 2, name: '张敏', sid: 2 }]);
  s.resetHonorPersons([]);
  s._doc.getElementById('honorPersonInput').value = '张';
  s.onHonorPersonKeydown({ key: 'Enter', preventDefault() {} });
  ok(s.names.length === 0, '多人命中不应自动选中任何一个');
  ok(s._toasts.some(x => /匹配 2 人/.test(x[0])), '应提示让老师点选');
});
t('非回车键不干扰', () => {
  const s = mkSandbox(STU);
  s.resetHonorPersons([]);
  s._doc.getElementById('honorPersonInput').value = '张';
  s.onHonorPersonKeydown({ key: 'a', preventDefault() { throw new Error('不该 preventDefault'); } });
  ok(s.names.length === 0);
});

console.log('\n=== ⑤ 回填：老记录照样显示成可移除标签 ===');
t('reset 用历史 persons 回填（含名单里查不到的姓名）', () => {
  const s = mkSandbox(STU);
  s.resetHonorPersons(['张三', '已转走的同学']);
  ok(s.names.length === 2, '应全部回填');
  ok(s.names[1] === '已转走的同学', '查不到的学生姓名必须保留');
});
t('reset 清空输入框，避免上一次的搜索词残留', () => {
  const s = mkSandbox(STU);
  s._doc.getElementById('honorPersonInput').value = '残留';
  s.resetHonorPersons([]);
  ok(s._doc.getElementById('honorPersonInput').value === '');
});
t('标签区空态有引导文案', () => {
  const s = mkSandbox(STU);
  s.resetHonorPersons([]);
  has(s._doc.getElementById('honorPersonChips').innerHTML, '还没选人');
});
t('有选中时显示「已选 N 人」且每个名字可点移除', () => {
  const s = mkSandbox(STU);
  s.resetHonorPersons(['张三', '李四']);
  const h = s._doc.getElementById('honorPersonChips').innerHTML;
  has(h, '已选 2 人');
  has(h, 'onclick="removeHonorPerson(0)"');
  has(h, 'onclick="removeHonorPerson(1)"');
});

console.log('\n=== ⑥ 保存契约 ===');
t('saveHonor 取已点选集合，不再 split 输入框', () => {
  const b = fnBody('saveHonor');
  has(b, '_honorPersonNames.slice()');
  notHas(b, "getElementById('honorPersons')", '旧取值残留：');
});
t('个人荣誉写了 persons = 点选名单', () => {
  const s = mkSandbox(STU);
  s._doc.getElementById('honorId').value = '';
  s._doc.getElementById('honorTitle').value = '数学竞赛一等奖';
  s._doc.getElementById('honorDate').value = '2026-12-01';
  s._doc.getElementById('honorScope').value = '个人';
  s._doc.getElementById('honorLevel').value = '市级';
  s._doc.getElementById('honorDesc').value = '';
  s.resetHonorPersons(['张三']);
  s.saveHonor();
  const h = s._state.honors[0];
  ok(h && h.title === '数学竞赛一等奖', '应写入一条荣誉');
  ok(Array.isArray(h.persons) && h.persons.join(',') === '张三', 'persons 实际 ' + JSON.stringify(h.persons));
});
t('个人荣誉空选被拦（原来能手打留空，现在不让人白填）', () => {
  const s = mkSandbox(STU);
  s._doc.getElementById('honorId').value = '';
  s._doc.getElementById('honorTitle').value = '三好学生';
  s._doc.getElementById('honorDate').value = '2026-12-01';
  s._doc.getElementById('honorScope').value = '个人';
  s._doc.getElementById('honorLevel').value = '校级';
  s._doc.getElementById('honorDesc').value = '';
  s.resetHonorPersons([]);
  s.saveHonor();
  ok(s._state.honors.length === 0, '空选不该落库');
  ok(s._toasts.some(x => /请选择获奖学生/.test(x[0])), '应提示选人');
});
t('集体荣誉不写 persons（哪怕之前点选过又切回集体）', () => {
  const s = mkSandbox(STU);
  s._doc.getElementById('honorId').value = '';
  s._doc.getElementById('honorTitle').value = '文明班级';
  s._doc.getElementById('honorDate').value = '2026-12-01';
  s._doc.getElementById('honorScope').value = '集体';
  s._doc.getElementById('honorLevel').value = '校级';
  s._doc.getElementById('honorDesc').value = '';
  s.resetHonorPersons(['张三']);      // 模拟：先选个人又改成集体
  s.saveHonor();
  const h = s._state.honors[0];
  ok(Array.isArray(h.persons) && h.persons.length === 0, '集体荣誉 persons 应为空，实际 ' + JSON.stringify(h.persons));
});
t('编辑已有记录：改人可以覆盖 persons', () => {
  const s = mkSandbox(STU);
  s._state.honors.push({ id: 7, title: '旧名', date: '2026-11-01', scope: '个人', level: '校级', persons: ['李四'], desc: '' });
  s._state.nextHonorId = 8;
  s._doc.getElementById('honorId').value = '7';
  s._doc.getElementById('honorTitle').value = '新名';
  s._doc.getElementById('honorDate').value = '2026-12-01';
  s._doc.getElementById('honorScope').value = '个人';
  s._doc.getElementById('honorLevel').value = '市级';
  s._doc.getElementById('honorDesc').value = '';
  s.resetHonorPersons(['王五']);
  s.saveHonor();
  const h = s._state.honors.find(x => x.id === 7);
  ok(h.title === '新名' && h.persons.join(',') === '王五', '应就地更新，实际 ' + JSON.stringify(h.persons));
});
t('数据模型未变：persons 仍是姓名字符串数组（不是 id）', () => {
  const s = mkSandbox(STU);
  s.resetHonorPersons([]);
  s._doc.getElementById('honorId').value = '';
  s._doc.getElementById('honorTitle').value = 'X';
  s._doc.getElementById('honorDate').value = '2026-12-01';
  s._doc.getElementById('honorScope').value = '个人';
  s._doc.getElementById('honorLevel').value = '校级';
  s._doc.getElementById('honorDesc').value = '';
  s.toggleHonorPersonByName('张三');
  s.saveHonor();
  const p = s._state.honors[0].persons[0];
  ok(typeof p === 'string' && p === '张三', '必须是姓名，实际 ' + typeof p + ' ' + JSON.stringify(p));
});

console.log('\n=== ⑦ 版本同源（本文件不写死版本，跟版不用改） ===');
t('sw.js 的 CACHE_NAME 可解析：' + VER, () => { ok(/^v\d+\.\d+\.\d+$/.test(VER)); });
t('index.html 的 cmgx.js ?v= 与 CACHE_NAME 同版', () => {
  has(html, './cmgx.js?v=' + VER.slice(1), '版本错位：');
});

console.log('\n通过 ' + pass + ' 项，失败 ' + fail + ' 项');
process.exit(fail ? 1 : 0);
