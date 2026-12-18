# Site copies of scanned archive cases (PDF): pages rendered at 150 dpi, JPEG quality 60
# (chosen on 2026-12-17 after a trial: ~10x smaller, handwriting and faint typewriting still readable).
# A page that is one JPEG scanned at less than that (photos of pages taken at 96 ppi, say) keeps its own
# image untouched: rendering it at 150 would only make it bigger and softer.
# Originals are not touched. Run from site/:
#   py -I scripts/compress-pdf.py <case.pdf or folder> <output folder> [--dpi 150] [--quality 60] [--force]
# Needs Python with Pillow and poppler (pdftoppm, pdfimages, pdfinfo) on PATH.
# The output keeps the file name; put it into data/media/docs/ and attach it to a source in family.ged:
#   0 @S1@ SOUR / 1 TITL … / 1 OBJE / 2 FILE docs/<name>.pdf / 3 FORM pdf
import argparse
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image

# A page: its JPEG and its size in points.
Page = tuple[Path, float, float]


def poppler(*args: str) -> str:
    return subprocess.run(args, check=True, capture_output=True, text=True, encoding='utf-8', errors='replace').stdout


def page_info(pdf: Path) -> dict[int, tuple[float, float, int]]:
    """Page number -> (width pt, height pt, rotation)."""
    pages: dict[int, list] = {}
    for m in re.finditer(r'^Page\s+(\d+) (size|rot):\s+(\S+)(?: x (\S+))?', poppler('pdfinfo', '-f', '1', '-l', '1000000', str(pdf)), re.M):
        page = pages.setdefault(int(m[1]), [0.0, 0.0, 0])
        if m[2] == 'size':
            page[0], page[1] = float(m[3]), float(m[4])
        else:
            page[2] = int(float(m[3]))
    return {n: (w, h, r) for n, (w, h, r) in pages.items()}


def low_res_jpeg_pages(pdf: Path, dpi: int) -> set[int]:
    """Pages that are a single plain JPEG (RGB or grey, not rotated) scanned at less than dpi."""
    images: dict[int, list[list[str]]] = {}
    for line in poppler('pdfimages', '-list', str(pdf)).splitlines()[2:]:
        cols = line.split()
        if len(cols) >= 14 and cols[0].isdigit():
            images.setdefault(int(cols[0]), []).append(cols)
    keep = set()
    for page, imgs in images.items():
        if len(imgs) != 1:
            continue
        c = imgs[0]  # page num type width height color comp bpc enc interp object ID x-ppi y-ppi size ratio
        if c[2] == 'image' and c[5] in ('rgb', 'gray') and c[7] == '8' and c[8] == 'jpeg' and max(int(c[12]), int(c[13])) < dpi:
            keep.add(page)
    return keep


def render(pdf: Path, tmp: Path, dpi: int, quality: int) -> list[Page]:
    """Every page as a JPEG: rendered at dpi, or its own image when it is already below that."""
    info = page_info(pdf)
    keep = low_res_jpeg_pages(pdf, dpi)
    pages: list[Page] = []
    for n in sorted(info):
        w, h, rot = info[n]
        if n in keep and rot % 360 == 0:
            poppler('pdfimages', '-j', '-f', str(n), '-l', str(n), str(pdf), str(tmp / f'k{n}'))
            found = list(tmp.glob(f'k{n}-*.jpg'))
            if len(found) == 1:
                pages.append((found[0], w, h))
                continue
        base = tmp / f'p{n}'
        poppler('pdftoppm', '-r', str(dpi), '-jpeg', '-jpegopt', f'quality={quality},optimize=y',
                '-f', str(n), '-l', str(n), '-singlefile', str(pdf), str(base))
        jpg = base.with_suffix('.jpg')
        with Image.open(jpg) as im:
            pw, ph = im.size
        # pdftoppm keeps the page's real size (and turns rotated pages upright).
        pages.append((jpg, pw * 72 / dpi, ph * 72 / dpi))
    return pages


def write_pdf(jpegs: list[Page], out: Path) -> None:
    """A plain PDF with one JPEG per page, stored as is (no second compression).

    Small objects (catalog, page tree, pages) come first and the images after them, so a viewer that reads
    the file in parts gets the whole structure and the first page with its first requests.
    """
    n = len(jpegs)
    page_ids = [3 + i for i in range(n)]
    content_ids = [3 + n + 2 * i for i in range(n)]
    image_ids = [4 + n + 2 * i for i in range(n)]
    bodies: dict[int, bytes] = {
        1: b'<< /Type /Catalog /Pages 2 0 R >>',
        2: b'<< /Type /Pages /Kids [' + b' '.join(f'{i} 0 R'.encode() for i in page_ids) + b'] /Count ' + str(n).encode() + b' >>',
    }
    for k, (path, pw, ph) in enumerate(jpegs):
        data = path.read_bytes()
        with Image.open(path) as im:
            w, h = im.size
            space = {'L': '/DeviceGray', 'RGB': '/DeviceRGB', 'CMYK': '/DeviceCMYK'}[im.mode]
        bodies[page_ids[k]] = (
            f'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {pw:.2f} {ph:.2f}] '
            f'/Resources << /XObject << /Im0 {image_ids[k]} 0 R >> >> /Contents {content_ids[k]} 0 R >>'
        ).encode()
        draw = f'q {pw:.2f} 0 0 {ph:.2f} 0 0 cm /Im0 Do Q'.encode()
        bodies[content_ids[k]] = b'<< /Length ' + str(len(draw)).encode() + b' >>\nstream\n' + draw + b'\nendstream'
        decode = ' /Decode [1 0 1 0 1 0 1 0]' if space == '/DeviceCMYK' else ''
        bodies[image_ids[k]] = (
            f'<< /Type /XObject /Subtype /Image /Width {w} /Height {h} /ColorSpace {space} /BitsPerComponent 8'
            f' /Filter /DCTDecode{decode} /Length {len(data)} >>\nstream\n'
        ).encode() + data + b'\nendstream'
    info_id = 3 + 3 * n
    bodies[info_id] = b'<< /Producer (rodovid compress-pdf) >>'

    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_name(out.name + '.tmp')
    with tmp.open('wb') as f:
        f.write(b'%PDF-1.4\n%\xe2\xe3\xcf\xd3\n')
        offsets = {}
        for i in sorted(bodies):
            offsets[i] = f.tell()
            f.write(f'{i} 0 obj\n'.encode() + bodies[i] + b'\nendobj\n')
        xref = f.tell()
        size = max(bodies) + 1
        f.write(f'xref\n0 {size}\n0000000000 65535 f \n'.encode())
        for i in range(1, size):
            f.write(f'{offsets[i]:010d} 00000 n \n'.encode())
        f.write(f'trailer\n<< /Size {size} /Root 1 0 R /Info {info_id} 0 R >>\nstartxref\n{xref}\n%%EOF\n'.encode())
    tmp.replace(out)


def compress(pdf: Path, out: Path, dpi: int, quality: int) -> tuple[int, int]:
    with tempfile.TemporaryDirectory(prefix='rodovid-pdf-') as t:
        pages = render(pdf, Path(t), dpi, quality)
        if not pages:
            raise RuntimeError('no pages')
        write_pdf(pages, out)
    before, after = pdf.stat().st_size, out.stat().st_size
    # Already small (or born-digital) file: the copy would only be bigger, so keep the original bytes.
    if after >= before:
        shutil.copyfile(pdf, out)
        after = before
    return before, after


def main() -> int:
    # Case names are Cyrillic; a Windows console or pipe may not be UTF-8.
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding='utf-8', errors='replace')
    ap = argparse.ArgumentParser(description='Smaller copies of scanned PDF cases for the site.')
    ap.add_argument('source', type=Path, help='a PDF file or a folder with PDF files (not recursive)')
    ap.add_argument('out', type=Path, help='output folder')
    ap.add_argument('--dpi', type=int, default=150)
    ap.add_argument('--quality', type=int, default=60)
    ap.add_argument('--force', action='store_true', help='redo files that already exist in the output folder')
    a = ap.parse_args()
    if not all(shutil.which(tool) for tool in ('pdftoppm', 'pdfimages', 'pdfinfo')):
        print('poppler not found: install poppler (winget install oschwartz10612.Poppler).', file=sys.stderr)
        return 1
    files = sorted(p for p in a.source.iterdir() if p.suffix.lower() == '.pdf') if a.source.is_dir() else [a.source]
    if not files:
        print(f'No PDF files in {a.source}', file=sys.stderr)
        return 1
    total_before = total_after = 0
    failed = 0
    for pdf in files:
        out = a.out / pdf.name
        if out.exists() and not a.force:
            print(f'skip (exists): {out.name}')
            continue
        try:
            before, after = compress(pdf, out, a.dpi, a.quality)
        except Exception as e:  # one broken file should not stop the rest
            failed += 1
            print(f'FAILED {pdf.name}: {e}', file=sys.stderr)
            continue
        total_before += before
        total_after += after
        print(f'{pdf.name}: {before / 1e6:.1f} MB -> {after / 1e6:.1f} MB')
    if total_before:
        print(f'total: {total_before / 1e6:.1f} MB -> {total_after / 1e6:.1f} MB')
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
