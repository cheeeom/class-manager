// [版本无关化 v1] 当版版本号从 sw.js 的 CACHE_NAME 反推；跟版时本文件无需改动。
const V = (function () {
  try {
    var m = /CACHE_NAME\s*=\s*'class-manager-(v[\d.]+)'/.exec(require('fs').readFileSync(require('path').join(__dirname, 'sw.js'), 'utf8'));
    return m ? m[1] : '';
  } catch (e) { return ''; }
})();
if (!V) throw new Error('[版本无关化] 未能从 sw.js 反推版本号（CACHE_NAME 缺失或路径不对）');
const VR = V.replace(/\./g, '\\.');
/* v2.18.13 回归测试：云同步推送失败「报错人话化 + 退避重试」。
   运行：node _v2191_test.js */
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
const friendlyPushError = extractFn('friendlyPushError');

console.log('=== 语法检查 ===');
t('index.html 主 <script> 块可被完整编译', () => {
  [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].forEach(m => new Function(m[1]));
});

console.log('\n=== friendlyPushError 报错人话化 ===');
t('GET SHA 401 → 提示重新配置 Token', () => {
  eq(friendlyPushError('GET SHA failed: 401'), 'GitHub Token 已失效或权限不足，请到设置页重新配置 Token');
});
t('GET SHA 403 → 提示重新配置 Token', () => {
  eq(friendlyPushError('GET SHA failed: 403'), 'GitHub Token 已失效或权限不足，请到设置页重新配置 Token');
});
t('PUT 422 → 并发更新，自动重试', () => {
  eq(friendlyPushError('PUT failed: 422 validation'), '云端数据有并发更新，将自动重试');
});
t('网络类错误 → 自动重试', () => {
  eq(friendlyPushError('Failed to fetch'), '网络连接失败，将自动重试');
  eq(friendlyPushError('NetworkError'), '网络连接失败，将自动重试');
});
t('口令相关错误原样保留（已人话）', () => {
  const m = '云端数据无法解密（口令与其他设备不一致？），已阻止推送以免覆盖';
  eq(friendlyPushError(m), m);
});
t('未知错误原样返回', () => {
  eq(friendlyPushError('some unknown error'), 'some unknown error');
});

console.log('\n=== 退避重试逻辑源码护栏 ===');
t('退避重试分支存在', () => {
  has(html, '退避重试第', '退避重试日志');
  has(html, '_pushRetryCount++', '重试计数自增');
  has(html, 'Math.min(30000, 3000 * Math.pow(2, _pushRetryCount - 1))', '指数退避延迟');
});
t('可恢复/不可恢复分类', () => {
  has(html, 'var recoverable = /网络|并发|重试/.test(msg) && !/口令|Token|加密/.test(msg)', '分类逻辑');
  has(html, 'PUSH_MAX_RETRY = 4', '重试上限');
});
t('成功时清零重试计数', () => {
  has(html, '_pushRetryCount = 0;\n        dbg', '成功回调清零');
});
t('friendlyPushError 被 catch 调用', () => {
  has(html, "var msg = friendlyPushError(e.message || '')", 'catch 里转译错误');
});
t('旧「裸报错」已移除', () => {
  const bad = html.indexOf("showToast('云端同步失败: ' + e.message.substring(0,80)");
  eq(bad, -1, '不得残留旧的裸 e.message 报错');
});

console.log('\n=== 版本 ===');
t('版本标记统一 v2.18.13', () => {
  has(html, '<div class="login-version">' + V + '</div>', '登录页');
  has(html, '<div class="sidebar-footer">' + V + ' · 班主任工作台</div>', '侧栏');
  has(html, '<svg class="ic"><use href="#i-tag"/></svg> ' + V + '</span>', '设置徽标');
  has(fs.readFileSync('sw.js', 'utf8').replace(/\r\n/g, '\n'), "CACHE_NAME = 'class-manager-" + V + "'", 'SW');
});
t('近版更新速览含新条', () => {
  // v2.20.0 维护约定（index.html「settingsAbout」上方注释）：更新速览【只保留最新一版、整体替换、不做追加】，
  // 断言历史文案（如 v2.19.1 的「云同步推送失败自动重试」）必然随换版过期。
  // 改为验证设计意图本身：容器在 + 标题跟着 CACHE_NAME 同版本号（自动跟版，不会再次过期）。
  const ver = (fs.readFileSync('sw.js', 'utf8').replace(/\r\n/g, '\n').match(/CACHE_NAME = 'class-manager-(v[0-9.]+)'/) || [])[1] || '';
  has(html, 'id="settingsReleaseNotes"', 'notes 容器缺失');
  has(html, '近版更新速览（' + ver + '）', 'notes 未跟版：速览标题应含与 CACHE_NAME 相同的版本号');
});

console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
process.exit(fail ? 1 : 0);
