"""Fetch the photo of each sampled single-image post by HTTP range from the
split posts_image archive on Google Drive.

usage: python3 -I fetch_images.py [--berd-dir D]

Reads sample/manifest.tsv, looks up <user>-<postid>.jpg in
index/image-index.tsv and writes sample-images/<category>/<user>-<postid>.jpg.
A post with several photos has no file under its own name, so it is left out.
Files already present are skipped, so a rerun resumes.
"""
import argparse
import collections
import concurrent.futures
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import berd_common  # noqa: E402


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--berd-dir", default=berd_common.default_berd_dir())
    args = ap.parse_args(argv)
    berd = args.berd_dir
    out_dir = os.path.join(berd, "sample-images")
    ids, part_size = berd_common.load_parts(berd, "images")

    wanted = {}
    with open(os.path.join(berd, "sample", "manifest.tsv"), encoding="utf-8") as f:
        for line in f:
            cat, _user, _followers, name = line.rstrip("\n").split("\t")
            wanted[name.rsplit(".", 1)[0]] = cat

    jobs = []
    with open(os.path.join(berd, "index", "image-index.tsv"), encoding="utf-8") as f:
        for line in f:
            name = line.split("\t", 1)[0]
            stem = name.rsplit("/", 1)[-1].rsplit(".", 1)[0]
            if stem in wanted:
                _, disk, off, csize, _usize, method = line.rstrip("\n").split("\t")
                jobs.append((wanted[stem], name, int(disk), int(off), int(csize), int(method)))
    print(f"{len(jobs)} of {len(wanted)} sampled posts have an image under the post's own name")

    def fetch(job):
        cat, name, disk, off, csize, method = job
        dest_dir = os.path.join(out_dir, cat)
        dest = os.path.join(dest_dir, os.path.basename(name))
        if os.path.exists(dest):
            return "have"
        if berd_common.is_split(ids, part_size, name, disk, off, csize):
            return "split"
        raw = berd_common.fetch_member(ids, part_size, name, disk, off, csize, method, max_time=90)
        if raw is None:
            return "fail"
        if raw[:2] != b"\xff\xd8":
            return "notjpeg"
        os.makedirs(dest_dir, exist_ok=True)
        with open(dest, "wb") as o:
            o.write(raw)
        return "ok"

    counts = collections.Counter()
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        for i, status in enumerate(pool.map(fetch, jobs), 1):
            counts[status] += 1
            if i % 200 == 0:
                print(f"  {i}/{len(jobs)} {dict(counts)}", flush=True)
    print(dict(counts))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
