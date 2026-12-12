# -*- coding: utf-8 -*-
"""v3.12.6 -> v3.14.0 跟版：只改「活的」版本位，历史注释一律不动。

教训（记忆库 2026-12-01）：绝不能加裸 `vX -> vX+1` 规则。
`/* v3.12.6 事由助手...` 这类是历史注释，改了就把「这功能哪版加的」抹掉了；
而 A-0 守卫还要求「带版本号的注释不许当代码锚点」。所以这里逐条精确匹配，改完断言残留数。
"""
import pathlib

OLD, NEW = '3.12.6', '3.14.0'
ROOT = pathlib.Path(__file__).parent

def load(name):
    return (ROOT / name).read_bytes().decode('utf-8')

def save(name, s):
    (ROOT / name).write_bytes(s.encode('utf-8'))

index = load('index.html')
sw = load('sw.js')
manifest = load('manifest.json')
nl = '\r\n' if '\r\n' in index else '\n'

def sub(s, old, new, expect, what):
    n = s.count(old)
    assert n == expect, '{}: 期望 {} 处，实际 {} 处 —— 停下来查清楚再改'.format(what, expect, n)
    return s.replace(old, new)

# ---------- 1. 速览内容整块替换（先做：它要吃掉旧内容里的版本号） ----------
start_tag = '<div id="settingsReleaseNotes"'
i = index.index(start_tag)
j = index.index('</div>', i) + len('</div>')
old_block = index[i:j]
assert OLD in old_block, '速览旧块里没有待替换的版本号，边界切错了'

lines = [
    start_tag + ' style="display:none;margin-top:8px;font-size:12.5px;color:var(--text-secondary);line-height:1.9">',
    ' · 🖋 <b>评语字数环（v{n}）</b>：写评语时字数不再是干巴巴一行字，改成圆环——<b>去空白按字符数算，和「满 30 字算写完」同一个口径</b>，环满转绿写「已达标」，没满就直说还差几个字。原来只把数字标个黄，老师还得自己数。<br>'.format(n=NEW),
    ' · 🚦 <b>学号先校验再收（v{n}）</b>：新增学生手填学号时，下划线随输入填充、合法画勾、非法摇头：空格、怪符号、<b>与现有学生重号</b>都当场拦下并说清被谁占用——原来这里是照单全收，两个人的码会互相顶掉。<br>'.format(n=NEW),
    ' · 🏷 <b>删标签能后悔（v{n}）</b>：学生详情里移除标签不再「一删就没」，原地留一个等宽空位，点一下撤销、按原位置放回去，6 秒不动就自动落定。连同本版的表头三态勾选、右下角回顶、撤销处分滑动确认，都是照老师日常动作补的。<br>'.format(n=NEW),
    '</div>',
]
new_block = nl.join(lines)
index = index[:i] + new_block + index[j:]

# ---------- 2. 速览标题（旧块已换掉，此刻全文只剩标题这一处） ----------
index = sub(index, '📝 近版更新速览（v{}）'.format(OLD), '📝 近版更新速览（v{}）'.format(NEW), 1, '速览标题')

# ---------- 3. 版本显示位 ----------
index = sub(index, 'login-version">v{}<'.format(OLD), 'login-version">v{}<'.format(NEW), 1, '登录页版本')
index = sub(index, 'sidebar-footer">v{} ·'.format(OLD), 'sidebar-footer">v{} ·'.format(NEW), 1, '侧栏版本')
index = sub(index, '🏷️ v{}<'.format(OLD), '🏷️ v{}<'.format(NEW), 1, '关于页徽章')
index = sub(index, '?v={}'.format(OLD), '?v={}'.format(NEW), 2, 'index 资源版本')

# ---------- 4. sw.js ----------
sw = sub(sw, "'class-manager-v{}'".format(OLD), "'class-manager-v{}'".format(NEW), 1, 'CACHE_NAME')
sw = sub(sw, '?v={}'.format(OLD), '?v={}'.format(NEW), 3, 'sw 预缓存版本')

# ---------- 5. manifest ----------
manifest = sub(manifest, '?v={}'.format(OLD), '?v={}'.format(NEW), 3, 'manifest 图标版本')

# ---------- 6. cmgx.js 首行头注释（第六处同源） ----------
# 踩过的坑：只改 sw/index/manifest 三处，全量回归里 10 套一起红，
# 报的全是「cmgx 头注释未跟版」。这处最容易被忘，因为它是 js 文件而不是配置。
cmgx = load('cmgx.js')
cmgx = sub(cmgx, '增强引擎（v{}）'.format(OLD), '增强引擎（v{}）'.format(NEW), 1, 'cmgx 头注释')

# ---------- 自查：残留只能是历史注释 ----------
left = [ln for ln in index.split('\n') if OLD in ln]
bad = [ln for ln in left if ln.strip()[:3] not in ('//', '/*', '*') and not ln.strip().startswith('/*')]
assert not bad, '还有非注释行残留旧版本号：\n' + '\n'.join(x.strip()[:90] for x in bad)
assert OLD not in sw and OLD not in manifest, 'sw/manifest 仍有旧版本号'
assert OLD not in cmgx, 'cmgx.js 仍有旧版本号'

save('index.html', index)
save('sw.js', sw)
save('manifest.json', manifest)
save('cmgx.js', cmgx)
print('跟版完成 → v{}'.format(NEW))
print('index.html 残留旧版本号：{} 处（全部为历史注释）'.format(len(left)))
for ln in left:
    print('   ' + ln.strip()[:80])
