# -*- coding: utf-8 -*-
"""v3.15.9 -> v3.16.0 跟版：只改活动版本位与速览，历史注释一律不动。
版本断言已版本无关化（从 sw.js CACHE_NAME 反推），无需改测试文件。"""
import pathlib

OLD, NEW = '3.15.9', '3.16.0'
ROOT = pathlib.Path(__file__).parent

def load(name):
    return (ROOT / name).read_bytes().decode('utf-8')

def save(name, s):
    (ROOT / name).write_bytes(s.encode('utf-8'))

index = load('index.html')
sw = load('sw.js')
manifest = load('manifest.json')
cmgx = load('cmgx.js')
nl = '\r\n' if '\r\n' in index else '\n'

def sub(s, old, new, expect, what):
    n = s.count(old)
    assert n == expect, '{}: 期望 {} 处，实际 {} 处'.format(what, expect, n)
    return s.replace(old, new)

# 1. 速览正文整块替换（先做：吃掉旧块里的版本号）
start_tag = '<div id="settingsReleaseNotes"'
i = index.index(start_tag)
j = index.index('</div>', i) + len('</div>')
assert OLD in index[i:j], '速览旧块里没有待替换的版本号'
lines = [
    start_tag + ' style="margin-top:8px;font-size:12.5px;color:var(--text-secondary);line-height:1.85">',
    ' · <b>休学冻结补漏（v{n}）</b>：公示页/公示图/周报、成绩与档案导出、统计榜单统一只含在册学生；学生端显示「休学中」且仅可查看，复学后自动恢复。<br>'.format(n=NEW),
    ' · <b>公示图与学分周报同步冻结</b>：竖版公示图与发家长群的学分周报同样剔除休学生，复学后原样恢复。<br>',
    '</div>',
]
index = index[:i] + nl.join(lines) + index[j:]

# 2. 速览标题 + 可见版本位 + 资源参数
index = sub(index, '近版更新速览（v{}）'.format(OLD), '近版更新速览（v{}）'.format(NEW), 1, '速览标题')
index = sub(index, 'login-version">v{}<'.format(OLD), 'login-version">v{}<'.format(NEW), 1, '登录页版本')
index = sub(index, 'sidebar-footer">v{} ·'.format(OLD), 'sidebar-footer">v{} ·'.format(NEW), 1, '侧栏版本')
index = sub(index, 'href="#i-tag"/></svg> v{}<'.format(OLD), 'href="#i-tag"/></svg> v{}<'.format(NEW), 1, '关于页徽标')
index = sub(index, '?v={}'.format(OLD), '?v={}'.format(NEW), 2, 'index 资源版本')

# 3. sw / manifest / cmgx
sw = sub(sw, "'class-manager-v{}'".format(OLD), "'class-manager-v{}'".format(NEW), 1, 'CACHE_NAME')
sw = sub(sw, '?v={}'.format(OLD), '?v={}'.format(NEW), 3, 'sw 预缓存版本')
manifest = sub(manifest, '?v={}'.format(OLD), '?v={}'.format(NEW), 3, 'manifest 图标版本')
cmgx = sub(cmgx, '增强引擎（v{}）'.format(OLD), '增强引擎（v{}）'.format(NEW), 1, 'cmgx 头注释')

# 4. 自查：index 残留只能是注释
left = [ln for ln in index.split('\n') if OLD in ln]
bad = [ln for ln in left if not ln.strip().startswith(('//', '/*', '*', '<!--'))]
assert not bad, '还有非注释行残留旧版本号：\n' + '\n'.join(x.strip()[:90] for x in bad)
assert OLD not in sw and OLD not in manifest and OLD not in cmgx, 'sw/manifest/cmgx 仍有旧版本号'

save('index.html', index)
save('sw.js', sw)
save('manifest.json', manifest)
save('cmgx.js', cmgx)
print('跟版完成 → v{}'.format(NEW))
print('index.html 残留旧版本号 {} 处（全部为注释）'.format(len(left)))
