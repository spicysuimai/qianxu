"""Validate the distributed kits and prepare a verified, non-overwriting local preview."""
import argparse
from pathlib import Path
import re
from zipfile import ZipFile
from pack_product import DIST, VERSION, verify, sha
from pack_roles import BIN, ROLE_VERSIONS, VERSION as TOOLS_VERSION

PREVIEW = DIST / f'签序-双屏试用-Win64-{VERSION}.zip'
PREVIEW_TARGET = DIST / f'签序-本机试用-{VERSION}'
PRODUCT = DIST / f'签序-双模式小程序-{VERSION}.zip'
GALLERY = DIST / f'签序-双模式截图-{VERSION}.zip'
KITS = (PREVIEW, PRODUCT, GALLERY,
        DIST / f"签序-登记与公告服务-Win64-{ROLE_VERSIONS['office']}.zip",
        DIST / f'签序-独立见证台-Win64-{TOOLS_VERSION}.zip',
        DIST / f'签序-离线复核台-Win64-{TOOLS_VERSION}.zip')
def validate(archive):
    if not __debug__:
        raise RuntimeError('Run without -O')
    verify(archive)
    with ZipFile(archive) as z:
        assert z.testzip() is None
        prefix = z.namelist()[0].split('/')[0] + '/'
        names = set()
        for file in z.infolist():
            path = file.filename
            assert file.external_attr >> 28 != 10
            assert not re.search(r'\\|:|^/|(?:^|/)\.{1,2}(?:/|$)|//|[. ](/|$)', path), path
            assert path.startswith(prefix) and not file.is_dir()
            key = path[len(prefix):]
            names.add(key)
            assert not re.search(r'(?i)(^|/)(?:\.local|\.git|\.env.*|vault\.json|project.private.config.json|\.npmrc|secrets?\.json)(/|$)|\.(?:db|sqlite|pem|key|pfx|log)$', key), key
            if key == 'runtime/node.exe':
                assert sha(z.read(path)) == BIN
            if key.endswith(('package-lock.json', 'package.json')):
                assert not re.search(rb'(?i)https?://[^/\s"]+@|_authToken|file:[a-z]:[\\/]',z.read(path)),key
        sums = {name: val for val, name in
                (line.split('  ', 1) for line in z.read(prefix + 'SHA256SUMS.txt').decode().splitlines())}
        assert set(sums) | {'SHA256SUMS.txt'} == names
        if archive == PREVIEW:
            assert prefix == 'Qianxu-Preview/'
            assert not any(n.startswith('node_modules/') for n in names)
            assert {'启动双屏试用.cmd','scripts/product-preview.mjs','preview-app/index.html','runtime/node.exe'} <= names
        if archive == GALLERY:
            assert len([k for k in names if k.endswith('.png')]) == 13
        if archive == PRODUCT:
            import json
            assert len(json.loads(z.read(prefix + 'wechat-unbound/app.json'))['pages']) == 6
            assert {'package-lock.json','docs/双模式/接入验收单.md','docs/quicknet/35045074/bundle.json'} <= names
            assert not any(n.startswith('node_modules/') for n in names)
    return len(names),sha(archive.read_bytes())

def prepare_preview():
    """Create only once. Subsequent calls verify the entire tree without replacing files."""
    validate(PREVIEW)
    target = PREVIEW_TARGET
    assert target.parent.resolve() == DIST.resolve() and target.resolve().parent == DIST.resolve()
    assert not target.is_symlink()
    app = target / 'Qianxu-Preview'
    with ZipFile(PREVIEW) as z:
        if not target.exists():
            target.mkdir()
            for name in z.namelist():
                dest = target / name
                assert dest.resolve().is_relative_to(target.resolve())
                dest.parent.mkdir(parents=True, exist_ok=True)
                with dest.open('xb') as out:
                    out.write(z.read(name))
        for name in z.namelist():
            dest = target / name
            assert dest.is_file() and dest.resolve().is_relative_to(target.resolve()),name
            assert sha(dest.read_bytes()) == sha(z.read(name)),name
    return app

if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--prepare',action='store_true')
    args = ap.parse_args()
    for path in KITS:
        qty, digest = validate(path)
        print(path.name, qty, path.stat().st_size, digest, flush=True)
    if args.prepare:
        print('Local launcher',prepare_preview() / '启动双屏试用.cmd')
