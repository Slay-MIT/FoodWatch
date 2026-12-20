"""Download and extract Food-101 into data/, then delete the archive to save ~5 GB.

Food-101 (ETH Zurich): 101 dishes x 1,000 photos = 101,000 images.
Official split: 750 train / 250 test per class (meta/train.txt, meta/test.txt).
"""
import sys
import tarfile
import time
import urllib.request
from pathlib import Path

URL = "https://data.vision.ee.ethz.ch/cvl/food-101.tar.gz"
EXPECTED_BYTES = 4_996_278_331  # from the server's Content-Length

root = Path(__file__).resolve().parent.parent / "data"
archive = root / "food-101.tar.gz"
target = root / "food-101"


def download() -> None:
    if archive.exists() and archive.stat().st_size == EXPECTED_BYTES:
        print("archive already downloaded")
        return
    root.mkdir(parents=True, exist_ok=True)
    t0, last = time.time(), 0.0
    with urllib.request.urlopen(URL) as r, open(archive, "wb") as f:
        done = 0
        while chunk := r.read(8 << 20):
            f.write(chunk)
            done += len(chunk)
            if time.time() - last > 30:
                last = time.time()
                rate = done / (last - t0) / 1e6
                print(f"  {done/1e9:.2f}/{EXPECTED_BYTES/1e9:.2f} GB  {rate:.1f} MB/s", flush=True)
    if archive.stat().st_size != EXPECTED_BYTES:
        sys.exit(f"size mismatch: got {archive.stat().st_size}, expected {EXPECTED_BYTES}")
    print(f"downloaded in {(time.time()-t0)/60:.1f} min", flush=True)


def extract() -> None:
    if (target / "meta" / "test.txt").exists():
        print("already extracted")
        return
    print("extracting...", flush=True)
    with tarfile.open(archive, "r:gz") as tar:
        tar.extractall(root, filter="data")  # 'data' filter blocks path traversal
    print("extracted", flush=True)


if __name__ == "__main__":
    download()
    extract()
    n = sum(1 for _ in (target / "images").rglob("*.jpg"))
    print(f"images on disk: {n}")
    if n == 101_000:
        archive.unlink()
        print("archive deleted")
    else:
        print("image count unexpected; keeping archive")
