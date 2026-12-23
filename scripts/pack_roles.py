"""Build independent offline kits from explicit allowlists, never from a workspace glob."""
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
import argparse
import json
import hashlib
import re

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
VERSION = "0.2.0"
ROLE_VERSIONS = {"office": "0.3.0"}
BIN = "48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e"
NODE = "v24.24.0"
FEATURED = json.loads((ROOT / 'docs/quicknet/featured.json').read_text(encoding='utf-8'))
SAMPLE = "docs/quicknet/" + str(FEATURED["round"]) + "/"
VERIFIER = ["tools/verify/" + name + ".mjs" for name in "verify reader control quicknet order".split()]
WITNESS = ["tools/witness/" + name + ".mjs" for name in "start service signer review".split()] + ["tools/common/history.mjs"]
OFFICE = ["ceremony/" + name + ".mjs" for name in "db chain vault http office services board registry policy network".split()]
FOUNDATION = ["server/proof-core.mjs", "server/parser.mjs"]
ART = ["src/static/fern.jpg", "src/static/mark.png", "src/static/LUCIDE-LICENSE.txt", "ceremony/web/site.css"]
NAMES = {"witness": "独立见证台", "office": "登记与公告服务", "verify": "离线复核台"}
sha = lambda data: hashlib.sha256(data).hexdigest()


def txt(data):
    return data.replace('\r\n', '\n').replace('\n', '\r\n').encode("utf-8-sig")


def read(paths):
    return {name: (ROOT / name).read_bytes() for name in paths}


def deps(*, jose=False, drand=False):
    listed = []
    for package in ("@noble/curves", "@noble/hashes"):
        base = ROOT / "node_modules" / package
        # Include the exact CJS tree covered by the verification manifest.
        for folder in (base, base / "abstract"):
            for path in folder.glob("*"):
                if path.is_file() and (path.name in {"package.json", "LICENSE"} or path.suffix == ".js"):
                    listed.append(path.relative_to(ROOT).as_posix())
    if jose:
        listed.extend(["node_modules/jose/LICENSE.md", "node_modules/jose/package.json"])
        listed.extend(p.relative_to(ROOT).as_posix() for p in (ROOT / "node_modules/jose/dist/webapi").rglob("*.js"))
    if drand:
        listed.extend("node_modules/drand-client/" + f for f in (
            "package.json", "build/esm/index.mjs", "build/LICENSE-APACHE", "build/LICENSE-MIT"))
        listed.extend("node_modules/" + f for f in ("drand-client/node_modules/buffer/LICENSE",
                "@kevincharm/noble-bn254-drand/LICENSE", "base64-js/LICENSE", "ieee754/LICENSE"))
    return read(sorted(listed))


def launcher(program, portable, pause=False):
    binary = r'"%~dp0runtime\node.exe"' if portable else "node"
    return ("\n".join(["@echo off", "setlocal", 'cd /d "%~dp0"', 'set "NODE_OPTIONS="', 'set "NODE_PATH="',
            binary + ' -e "process.exit(Number(process.versions.node.split(\x27.\x27)[0])>=24?0:1)" >nul 2>&1',
            "if errorlevel 1 (", "  echo Node.js 24 or later is required.", "  pause", "  exit /b 1", ")",
            binary + " " + program, "pause" if pause else "if errorlevel 1 pause", ""])).encode("ascii")


def bundle(entries, name, folder, portable=False, version=VERSION):
    DIST.mkdir(exist_ok=True)
    if portable:
        for f in ("node.exe", "LICENSE", "README.md"):
            entries["runtime/" + f] = (ROOT / ".local/runtime" / f).read_bytes()
        assert sha(entries["runtime/node.exe"]) == BIN, "Run scripts/portable-runtime.ps1 to verify the signed Windows runtime"
        entries["runtime/SOURCE.txt"] = ("https://nodejs.org/dist/" + NODE + "/node-" + NODE +
            "-win-x64.zip\nwin-x64/node.exe SHA256 " + BIN + "\n").encode()
    names = set()
    for key, data in entries.items():
        assert key.casefold() not in names and ".." not in key and not key.startswith("/")
        names.add(key.casefold())
        assert not re.search(r'(^|/)(\.local|mp-weixin|vault\.json|card\.json|private[^/]*|\.env)(/|$)|\.(db|sqlite|pem|key|pfx|log)\b', key), key
        if key.endswith('.cmd'):
            entries[key] = data.replace(b'\r\n', b'\n').replace(b'\n', b'\r\n')
        if key.startswith('runtime/'):
            continue
        assert not re.search(rb'wx[0-9a-f]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----\s+[A-Za-z0-9+/]{30}|"d":"[a-zA-Z0-9_-]{43}"|"credential":"[0-9a-f]{64}"', data), key
    entries['SHA256SUMS.txt'] = ''.join(f"{sha(entries[x])}  {x}\n" for x in sorted(entries)).encode()
    path = DIST / ("签序-" + name + ("-Win64" if portable else "") + "-" + version + ".zip")
    with ZipFile(path, "w") as z:
        for key, data in sorted(entries.items()):
            info = ZipInfo(folder + "/" + key, (2026, 12, 22, 0, 0, 0))
            info.external_attr = 0o100644 << 16
            z.writestr(info, data, compress_type=ZIP_DEFLATED, compresslevel=6)
    with ZipFile(path) as z:
        assert z.testzip() is None
        assert len(z.namelist()) == len(entries)
    digest = sha(path.read_bytes())
    path.with_suffix(".zip.sha256").write_text(f"{digest}  {path.name}\n", encoding="utf8")
    print(path.name, len(entries), path.stat().st_size, digest)
    return path


def assemble(role, portable=False):
    paths = VERIFIER.copy()
    if role == "witness":
        paths += WITNESS + FOUNDATION + ART + ["ceremony/" + s + ".mjs" for s in ("vault", "chain", "db", "http")]
        paths += ["ceremony/web/witness.html", "ceremony/web/witness.js"]
    elif role == "office":
        paths += OFFICE + FOUNDATION + ART + ["server/proof-verify.mjs", "server/allocation.mjs",
              "domain/allocation.mjs", "ceremony/web/index.html", "ceremony/web/site.js"]
        paths += ["ceremony/prepare.mjs", "docs/分权部署.md"]
    elif role == "verify":
        paths += ["docs/quicknet/featured.json", "tools/common/history.mjs", "tools/observer/evidence.mjs"]
        paths += [SAMPLE + name + ".json" for name in "bundle trust receipt beacon reveal draw changes projection supplements".split()]
        paths += ["tools/observer/" + name for name in ["start.mjs", "index.html", "page.js", "page.css"]]
        paths += ["src/static/mark.png", "src/static/fern.jpg", "ceremony/web/site.css"]
    entries = read(paths)
    entries.update(deps(jose=role != "verify", drand=role == "office"))
    guide = (ROOT / "tools" / "guides" / (role + ".md")).read_text(encoding='utf8')
    if portable:
        guide = "Windows x64 便携版，自带已校验的 Node.js " + NODE + "。解压后双击启动，命令行中的 node 可写为 .\\runtime\\node.exe。\n\n" + guide
    entries["先读我.txt"] = txt(guide)
    if role == "witness":
        entries["启动见证台.cmd"] = launcher(r"tools\witness\start.mjs --open", portable)
        entries["正式场专用见证台.cmd"] = launcher(r"tools\witness\start.mjs --live --open", portable)
    elif role == "office":
        entries["管理命令说明.cmd"] = launcher(r"ceremony\office.mjs --help", portable, True)
    elif role == "verify":
        entries["启动离线复核台.cmd"] = launcher(r"tools\observer\start.mjs --open", portable)
        entries["复算公开样本.cmd"] = launcher(r"tools\verify\verify.mjs --bundle " + SAMPLE + "bundle.json --trace QX-017", portable, True)
    return bundle(entries, NAMES[role], "Qianxu-" + role, portable, ROLE_VERSIONS.get(role, VERSION))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("role", choices=[*NAMES, "all"], default="all", nargs="?")
    parser.add_argument("--portable", action="store_true")
    args = parser.parse_args()
    for role in (NAMES if args.role == "all" else [args.role]):
        assemble(role)
        if args.portable:
            assemble(role, True)
