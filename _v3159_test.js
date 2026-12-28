// v3.15.9 回归：同步配置二维码迁移 + Token/口令折叠 + 误导性提示修正
const fs = require('fs');
const html = fs.readFileSync(__dirname + '/index.html', 'utf8').replace(/\r\n/g, '\n');

let pass = 0, fail = 0;
function ok(cond, msg){
  if(cond){ pass++; console.log('  ✓ ' + msg); }
  else { fail++; console.log('  ✗ ' + msg); }
}
function has(s, sub, msg){ ok(s.indexOf(sub) >= 0, msg); }

console.log('=== 结构与布局 ===');
const iMig = html.indexOf('class="sh-migrate"');
const iAdv = html.indexOf('id="syncAdvanced"');
const iHub = html.indexOf('id="syncHubCard"');
ok(iHub > 0 && iMig > iHub && iAdv > iMig, '一键迁移置顶、高级折叠在其后');
has(html, 'onclick="cmSyncQrShow()"', '生成同步二维码按钮');
has(html, 'onclick="cmSyncImportShow()"', '扫码 / 传图导入按钮');
has(html, '<details class="sh-adv" id="syncAdvanced">', 'Token/口令折叠容器');
['ghTokenStatus', 'syncPwdStatus', 'localModeBtn', 'localModeStatus'].forEach(function(id){
  has(html, 'id="' + id + '"', '保留既有节点 ' + id);
});
['cmSyncToggleSecret(\'token\')', 'cmSyncToggleSecret(\'pwd\')', 'cmSyncCopySecret(\'token\')', 'cmSyncCopySecret(\'pwd\')',
 'configGHToken()', 'configSyncPwd()', 'resetCloudPwd()'].forEach(function(fn){
  has(html, fn, '折叠区动作 ' + fn);
});
has(html, 'id="cmSyncQrModal"', '生成二维码弹窗');
has(html, 'id="cmSyncImportModal"', '导入弹窗');
has(html, 'id="cmSyncQrFile"', '选图入口（无摄像头电脑主力）');
has(html, 'id="cmSyncDrop"', '拖入 / Ctrl+V 粘贴区');
has(html, 'id="cmSyncText"', '配置串粘贴入口');
const iMigratePanel = html.indexOf('data-sh-panel="migrate"');
const migSeg = html.slice(iMigratePanel, html.indexOf('</div>', iMigratePanel + 4000));
has(migSeg, '5 分钟内有效', '换机指南写明短时效');
has(migSeg, 'Ctrl+V 粘贴', '换机指南写明电脑贴图通道');
has(migSeg, '只拉不推', '换机指南写明不会覆盖云端');
ok((html.match(/method: *'PUT'/g) || []).length === 3, '未新增任何云端 PUT 写入口');

console.log('=== 误导性提示修正 ===');
ok(html.indexOf('本机双击 file:// 打开时不支持 fetch') < 0, '旧的误导性 file:// 断言文案已清除');
has(html, '请检查网络或代理，并确认地址栏为 https / localhost', '新提示覆盖网络/代理与协议两类原因');
has(html, 'file:// 直接打开不支持 fetch', '新提示仍保留 file:// 边界说明');

console.log('=== 编解码纯函数（真实实现抽取）===');
const s = html.indexOf('var CM_SYNC_TTL');
const e = html.indexOf('function cmSyncCopyToClipboard', s);
if(s < 0 || e < 0){ console.error('抽取失败'); process.exit(1); }
const pure = new Function('TextEncoder', 'TextDecoder', 'btoa', 'atob', 'Date',
  html.slice(s, e) + '; return { enc: cmSyncEncodePayload, dec: cmSyncDecodePayload, TTL: CM_SYNC_TTL };'
)(TextEncoder, TextDecoder, btoa, atob, Date);

const now = Date.now();
const token = 'ghp_' + 'A'.repeat(36);
const pwd = 'Abc123456。';
const payload = pure.enc(token, pwd, now);
ok(payload.indexOf('CM1|') === 0, '配置串带固定前缀 CM1|');
ok(payload.indexOf(pwd) < 0 && payload.indexOf(token) < 0, '配置串为 base64url 编码，不裸露明文');
const dec = pure.dec(payload);
ok(dec && dec.t === token && dec.p === pwd && dec.ts === now, '编解码往返一致（含全角句号口令）');
ok(pure.dec('X1|' + payload.slice(4)) === null, '非法前缀被拒');
ok(pure.dec(pure.enc(token, pwd, now - pure.TTL - 1000)) === null, '过期（>5 分钟）被拒');
ok(pure.dec(pure.enc(token, pwd, now + 61000)) === null, '未来时间戳（>60 秒）被拒');
ok(pure.dec('CM1|!!!not-base64!!!') === null, '损坏的编码被拒');
ok(pure.dec(pure.enc('', pwd, now)) === null, '空 Token 被拒');
ok(pure.dec(pure.enc(token, '', now)).p === '', '空口令可解码（向后兼容）');
ok(pure.dec(pure.enc(token, pwd, 0)) === null, '零/缺失时间戳被拒');

console.log('=== 导入解析与写入行为 ===');
const store = {};
global.localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; }
};
const dom = {
  cmSyncImportInfo: { innerHTML: '', textContent: '' },
  cmSyncImportErr: { style: { display: 'none' }, textContent: '' },
  cmSyncText: { value: '' }
};
global.document = {
  getElementById: id => dom[id] || null,
  addEventListener: () => {},
  activeElement: null
};
global.escapeHtml = x => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;');
global.showToast = () => {};
global.updateCloudSyncUI = () => {};
global.pullFromCloud = () => { global.__pulled = true; };
let fetchCalls = [];
global.fetch = (url, opt) => {
  fetchCalls.push({ url: url, opt: opt });
  return Promise.resolve({ ok: true, status: 200 });
};
global.setGHToken = t => { store['gh_sync_token'] = t; };
global.setSyncPwd = p => { store['cm_sync_pwd'] = p; };
global.getGHToken = () => store['gh_sync_token'] || '';
global.getSyncPwd = () => store['cm_sync_pwd'] || '';
global.hasGHToken = () => !!store['gh_sync_token'];
global.hasSyncPwd = () => !!store['cm_sync_pwd'];
global.GH_OWNER = 'cheeeom';
global.GH_REPO = 'class-manager-data';
global.openModal = () => {};
global.closeModal = () => {};
global.cmSyncImportCameraStop = () => {};

const fnSrc = html.slice(s, html.indexOf('(function cmSyncBindDropPaste', s));
const m = new Function('TextEncoder', 'TextDecoder', 'btoa', 'atob', 'Date',
  fnSrc + '; return { parse: cmSyncParseText, apply: cmSyncImportApply, getPending: function(){ return _cmSyncPending; }, setPending: function(v){ _cmSyncPending = v; } };'
)(TextEncoder, TextDecoder, btoa, atob, Date);

ok(m.parse(payload) === true, '解析合法配置串成功');
ok(dom.cmSyncImportInfo.innerHTML.indexOf(token.slice(-4)) >= 0, '预览只显示 Token 尾 4 位');
ok(dom.cmSyncImportInfo.innerHTML.indexOf(token) < 0 && dom.cmSyncImportInfo.innerHTML.indexOf(pwd) < 0, '预览不泄露 Token 与口令明文');
ok(m.parse('CM1|bad') === false && m.getPending() === null, '非法配置串清空待确认态');

store['gh_sync_token'] = 'old_token';
store['cm_sync_pwd'] = 'old_pwd';
m.setPending(dec);
dom.cmSyncText.value = '';
m.apply();
Promise.resolve().then(function(){}).then(function(){
  ok(store['gh_sync_token'] === token, '确认导入覆盖本机 Token');
  ok(store['cm_sync_pwd'] === pwd, '确认导入覆盖本机同步口令');
  ok(global.__pulled === true, '导入后只触发从云端拉取');
  ok(fetchCalls.length === 1 && fetchCalls[0].opt.method === 'GET', '导入只发一次 GET 验证，不推送（无 PUT）');

  console.log('结果：' + pass + ' 通过，' + fail + ' 失败');
  process.exit(fail ? 1 : 0);
});
