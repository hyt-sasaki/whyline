# PR の「自動の検査のほかに確かめたこと」

追加確認 3 件の結果　通った 3 件、通らなかった 0 件、未検証 0 件（対象 `60beb21b1c8ca51c1fbe56425c8c9e0616edbf88`）。
この 3 件とは別に、`mise run check` のうち main の必須チェックとの照合と APM によるスキルの再取得は HTTP 403 で確認できなかった。

## 既存ファイルの保存と欠落の復元

`ledger/` に自作の `orders.cue` を置き、雛形の 4 ファイルをそれぞれ残すか欠かすかで 16 通りを試した。
読み取り専用にした空ファイル、バイナリ、改行の異なるファイルを含め、内容、モード、inode、更新時刻は変わらなかった。
`ledger/` がない場合も、`mise.toml` と `mise.lock` の有無を組み合わせた 4 通りで `ledger/project.cue` と `ledger/paths.cue` が戻った。

```text
変更前 48a141d
missing mise.lock + ledger/paths.cue: exit=2 stderr='すでにあるため上書きしません: mise.toml' added=[]
16 subsets: 16 rejected, unchanged
ledger absent: 3 rejected, 1 created

変更後 60beb21
missing mise.lock + ledger/paths.cue: exit=0 stderr='' added=['ledger/paths.cue', 'mise.lock']
16 subsets: 16 restored exactly, 16 repeat runs unchanged
ledger absent: 4 created with existing files preserved
```

`mise run sandbox --keep` で配布版を入れた別のリポジトリでは、`ledger/project.cue` にコメントを足して `src/main.ts` を作り、`mise.lock` と `ledger/paths.cue` を退避した。
`./node_modules/.bin/whyline init` で戻った 2 ファイルは退避したものとバイト単位で一致し、前後の `mise run check` はいずれも終了コード 0 だった。

```text
mise run check 0 ['{"rules":9,"violations":0}', '{"rules":0,"violations":0}']
whyline init 0 '' ''
restored exactly: mise.lock, ledger/paths.cue; preserved: mise.toml, ledger/project.cue, src/main.ts
mise run check 0 ['{"rules":9,"violations":0}', '{"rules":0,"violations":0}']
```

## 衝突したときに何も作らないこと

`ledger` には通常ファイルを、`mise.toml`、`mise.lock`、`ledger/project.cue`、`ledger/paths.cue` にはディレクトリを置いた。さらに、5 か所それぞれで 5 種類のリンク（外部ファイル、外部ディレクトリ、存在しない項目、自分自身、リポジトリ内の `src/` を指すもの）、FIFO、Unix ソケットを個別に試した。
変更前は `mise.toml` と `mise.lock` のリンク切れと循環の計 4 通りで `ledger/` が新たにできた。
変更後は 5 か所 × 8 種類の 40 通りすべてで終了コード 2 を返し、リンク先を含む実行前後の状態は一致した。

```text
変更前 48a141d
ledger directory link exit=2 stderr='すでにあるため上書きしません: ledger' added=[]
ledger/paths.cue wrong type exit=2 stderr='すでにあるため上書きしません: ledger' added=[]
collisions: 40 rejected, 36 unchanged, changes=[('mise.toml', 'broken link'), ('mise.toml', 'loop'), ('mise.lock', 'broken link'), ('mise.lock', 'loop')]

変更後 60beb21
ledger directory link exit=2 stderr='ディレクトリではありません: ledger' added=[]
mise.toml broken link exit=2 stderr='通常のファイルではありません: mise.toml' added=[]
ledger/paths.cue wrong type exit=2 stderr='通常のファイルではありません: ledger/paths.cue' added=[]
collisions: 40 rejected, 40 unchanged, changes=[]
```

## 引数が違うときに何も書かないこと

空の Git リポジトリと一部のファイルがあるリポジトリで、配布版の `whyline init` に次の 8 通りの引数を渡した。

```text
["unknown"], [""], ["--help"], ["unknown", "extra"]
["area", "orders"], ["--"], ["--base", "HEAD"], ["--adopt"]

変更前 48a141d
wrong arguments: 16 rejected, stderr='Usage: whyline init', unchanged
変更後 60beb21
wrong arguments: 16 rejected, stderr='Usage: whyline init', unchanged
```

空の文字列を含む全 16 通りでファイルもディレクトリも変わらず、[既存の引数検査](https://github.com/hyt-sasaki/whyline/blob/60beb21/src/tools/init.ts#L9-L12) のままで通った。

## 配布版で再現する手順

Linux で下の「検証用コード matrix.py を開く」を展開し、Python コードをリポジトリの外に `matrix.py` として保存する。次のシェルコマンドはキットのルートから実行する。

```bash
# mise run setup のあと、検証用コードのパスを実際の保存先に合わせる
mise exec -- bash -s -- /path/to/matrix.py <<'SH'
set -eu
work=$(mktemp -d)
for version in before after; do
  if [ "$version" = before ]; then ref=48a141d; else ref=60beb21; fi
  dir="$work/$version"
  mkdir -p "$dir/src-kit"
  git archive "$ref" package.json tsconfig.json src rules ledger/schema.cue | tar -x -C "$dir/src-kit"
  ln -s "$PWD/node_modules" "$dir/src-kit/node_modules"
  (cd "$dir/src-kit" && npm pack --silent --pack-destination "$dir")
  npm install --prefix "$dir" --no-save --no-package-lock --no-audit --no-fund "$dir/whyline-kit-0.0.0.tgz"
  python3 "$1" "$dir" "$version"
done
SH
```

<details><summary>検証用コード matrix.py を開く</summary>

```python
from pathlib import Path
from tempfile import TemporaryDirectory
from subprocess import run
import os, socket, stat, sys

kit = Path(sys.argv[1]).resolve() / "node_modules"
exe = kit / ".bin/whyline"
assert exe.resolve() == kit / "@whyline/kit/dist/main.js"
paths = ("mise.toml", "mise.lock", "ledger/project.cue", "ledger/paths.cue")
templates = {p: (kit / "@whyline/kit/src/template" / Path(p).name).read_bytes() for p in paths}
before = sys.argv[2] == "before"

def snapshot(root):
    def state(p):
        s = p.lstat()
        data = p.read_bytes() if stat.S_ISREG(s.st_mode) else os.readlink(p) if stat.S_ISLNK(s.st_mode) else None
        return (s.st_mode, s.st_ino, s.st_mtime_ns, s.st_ctime_ns, data)
    return {p.relative_to(root).as_posix():state(p) for p in [root,*root.rglob("*")]}

def sample(base, extras=True):
    root = Path(base)/"repo"
    root.mkdir()
    run(["git","init","-q","-b","main"], cwd=root, check=True)
    if extras:
        (root/"src").mkdir()
        (root/"src/main.ts").write_bytes(b"\0keep\r\n")
        (root/"README.md").write_text("keep\n")
    return root

def test(root, *args):
    p = run([exe, "init", *args], cwd=root, text=True, capture_output=True, timeout=20)
    assert p.stdout == "", p.stdout
    return p.returncode, p.stderr.strip()

for mask in range(16):
    with TemporaryDirectory() as base:
        root = sample(base)
        (root/"ledger").mkdir()
        (root/"ledger/orders.cue").write_text("package orders\n")
        missing = {p for i,p in enumerate(paths) if mask & (1 << i)}
        for path,data in zip(paths, [b"", b"\x00\x81\xff", b"package custom\r\n", b"// keep paths\n"]):
            if path not in missing:
                (root/path).write_bytes(data)
                (root/path).chmod(0o444)
        os.link(root/"src/main.ts", root/"ledger/link.cue")
        prior = snapshot(root)
        rc, err = test(root)
        current = snapshot(root)
        if before:
            assert rc == 2 and err and prior == current
        else:
            assert (rc,err) == (0,""), (mask, rc, err)
            assert current.keys() == prior.keys() | missing
            assert all(current[p] == prior[p] for p in prior if p not in {".","ledger"})
            assert all(current[p][-1] == templates[p] for p in missing)
            assert test(root) == (0,"") and current == snapshot(root)
        if mask == 10: print(f"missing mise.lock + ledger/paths.cue: exit={rc} stderr={err!r} added={sorted(current.keys()-prior.keys())}")
print("16 subsets:", "16 rejected, unchanged" if before else "16 restored exactly, 16 repeat runs unchanged")

for mask in range(4):
    with TemporaryDirectory() as base:
        root = sample(base)
        for i,p in enumerate(paths[:2]):
            if not (mask & (1 << i)): (root/p).write_bytes(b"mine")
        prior = snapshot(root)
        rc, err = test(root)
        current = snapshot(root)
        if before and mask != 3:
            assert rc == 2 and err and prior == current
        else:
            assert (rc,err) == (0,"")
            assert current.keys() == prior.keys() | {"ledger", *paths}
            assert all(prior[p] == current[p] for p in prior if p != ".")
            assert all(current[p][-1] == templates[p] for p in paths if p not in prior)
print("ledger absent:", "3 rejected, 1 created" if before else "4 created with existing files preserved")

for partial in (False, True):
    with TemporaryDirectory() as base:
        root = sample(base,partial)
        if partial:
            (root/"ledger").mkdir()
            (root/"ledger/project.cue").write_text("mine")
        prior = snapshot(root)
        for args in [("unknown",), ("",), ("--help",), ("unknown","extra"), ("area","orders"), ("--",), ("--base","HEAD"), ("--adopt",)]:
            assert test(root,*args) == (2,"Usage: whyline init")
            assert snapshot(root) == prior
print("wrong arguments: 16 rejected, stderr='Usage: whyline init', unchanged")

changed = []
for path in ["ledger", *paths]:
    for kind in ("wrong type","file link","directory link","broken link","loop","in-tree link","fifo","socket"):
        with TemporaryDirectory() as base, socket.socket(socket.AF_UNIX) as sock:
            outer = Path(base)
            root = sample(base)
            (outer/"external").mkdir()
            (outer/"external/data").write_text("outside")
            dest = root/path
            dest.parent.mkdir(exist_ok=True)
            if kind == "wrong type":
                if path == "ledger": dest.write_text("mine")
                else:
                    dest.mkdir()
                    (dest/"keep").write_text("child")
            elif kind == "file link": dest.symlink_to(outer/"external/data")
            elif kind == "directory link": dest.symlink_to(outer/"external")
            elif kind == "broken link": dest.symlink_to(outer/"absent")
            elif kind == "loop": dest.symlink_to(dest.name)
            elif kind == "in-tree link": dest.symlink_to(os.path.relpath(root/"src", dest.parent))
            elif kind == "fifo": os.mkfifo(dest)
            elif kind == "socket": sock.bind(str(dest))
            prior = snapshot(outer)
            rc, err = test(root)
            current = snapshot(outer)
            assert rc == 2 and err, (path,kind,rc,err)
            if prior != current: changed.append((path,kind))
            if not before: assert path in err and prior == current, (path, kind, err)
            if (path,kind) in {("ledger","directory link"), ("mise.toml","broken link"), ("ledger/paths.cue","wrong type")}:
                print(path,kind,f"exit={rc} stderr={err!r} added={sorted(current.keys()-prior.keys())}")
print(f"collisions: 40 rejected, {40-len(changed)} unchanged, changes={changed}")
```

</details>
