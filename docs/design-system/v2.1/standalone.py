"""Bundle OneEarth standalone offline workbench, typography, icons, and full EarthNano snapshot.
Usage:
  python3 standalone.py [--snapshot-dir path/to/dataearth] [--out path.html]

Reads ONLY self-contained design-system assets under preview/ (zero external prototype HTML dependency).
Default entry matches preview/app.html: opens directly on the Landing DataEarth globe;
explicit query parameters (?task=1414, ?de=alaska, ?study=..., ?view=questions, etc.) route directly.
"""
from pathlib import Path
import argparse, base64, json, re

folder = Path(__file__).resolve().parent
root = folder / 'preview'
DEFAULT_SNAPSHOT_DIR = root / 'dataearth'


def uri(p: Path) -> str:
    mime = {'.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2'}[p.suffix]
    return 'data:' + mime + ';base64,' + base64.b64encode(p.read_bytes()).decode()


def inline_css(p: Path) -> str:
    s = p.read_text(encoding='utf-8')
    s = re.sub(r'@import\s+"([^"]+)";', lambda m: inline_css(p.parent / m[1]), s)
    return re.sub(r'url\((Fonts/[^)]+)\)', lambda m: 'url(' + uri(p.parent / m[1]) + ')', s)


def load_blobs_tags(snapshot_dir: Path) -> str:
    blobs_js = snapshot_dir / 'earthnano-blobs.js'
    if not blobs_js.exists():
        raise FileNotFoundError(f'Missing independent EarthNano snapshot asset: {blobs_js}')
    txt = blobs_js.read_text(encoding='utf-8')
    i0 = txt.find('{')
    i1 = txt.rfind('}')
    if i0 < 0 or i1 <= i0:
        raise ValueError(f'Malformed earthnano-blobs.js: {blobs_js}')
    blobs = json.loads(txt[i0:i1 + 1])
    tags = []
    for bid in ['qmeta', 'full', 'catalog', 'meta', 'extra']:
        if not isinstance(blobs.get(bid), str) or not blobs[bid]:
            raise ValueError(f'Missing blob "{bid}" in {blobs_js}')
        tags.append(f'<script id="blob-{bid}" type="application/octet-stream">{blobs[bid]}</script>')
    return '\n'.join(tags)


def build(snapshot_dir: Path, out_path: Path):
    blob_tags = load_blobs_tags(snapshot_dir)
    tier1_path = snapshot_dir / 'earthnano-tier1.js'
    if not tier1_path.exists():
        raise FileNotFoundError(f'Missing independent EarthNano tier1 asset: {tier1_path}')

    def inline_js(m):
        rel = m[1]
        if rel == 'dataearth/earthnano-blobs.js':
            return blob_tags
        p = tier1_path if rel == 'dataearth/earthnano-tier1.js' else (root / rel)
        s = p.read_text(encoding='utf-8')
        return '<script>' + re.sub('</script', lambda _: '<\\/script', s, flags=re.I) + '</script>'

    html = (root / 'app.html').read_text(encoding='utf-8')
    html = re.sub('<link rel="stylesheet" href="([^"]+)">', lambda m: '<style>' + inline_css(root / m[1]) + '</style>', html)
    html = re.sub(r'<script src="([^"]+)"></script>', inline_js, html)
    for f in ['assets/light-transparent.svg', 'assets/OneEarth.ico']:
        html = html.replace(f, uri(root / f))
    html = html.replace(
        'href="index.html" target="_top" id="appManualLink" title="设计系统手册"',
        'href="?" id="appManualLink" title="返回数据地球首屏"'
    )
    assert '<script src=' not in html and '@import "' not in html
    out_path.write_text(html, encoding='utf-8')
    print(f'Built {out_path} ({out_path.stat().st_size / (1024 * 1024):.2f} MB) mode=full-snapshot (default entry=landing globe)')


def main():
    ap = argparse.ArgumentParser(description='Bundle OneEarth standalone offline HTML with independent full EarthNano snapshot')
    ap.add_argument('--snapshot-dir', default=str(DEFAULT_SNAPSHOT_DIR),
                    help='Directory containing earthnano-tier1.js and earthnano-blobs.js')
    ap.add_argument('--out', default=None, help='Override output HTML path')
    args = ap.parse_args()
    out = Path(args.out) if args.out else (folder / 'OneEarth-V2.1.html')
    build(Path(args.snapshot_dir), out)


if __name__ == '__main__':
    main()
