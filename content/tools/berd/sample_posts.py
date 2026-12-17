"""Draw a seeded, stratified sample of post metadata files and fetch each one
by HTTP range from the split posts_info archive on Google Drive.

usage: python3 -I sample_posts.py [--berd-dir D] [--seed 20261203]
                                  [--per-category 150] [--category name=N]...

One post per account, N accounts per category. Reads index/index.tsv,
influencers.txt and parts.json from the data folder. Writes
sample/<category>/<user>-<postid>.info and sample/manifest.tsv (category,
user, followers, file name). Files already present are skipped, so a rerun
resumes. The manifest is rewritten on every run.

The random calls keep a fixed order. First comes one reservoir pass over the
index, then one shuffle per category in sorted category order. The sample
size only sets how much of each shuffled list is kept, so a larger draw keeps
the accounts of a smaller one at the head of each category.
"""
import argparse
import collections
import concurrent.futures
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import berd_common  # noqa: E402

# Category spellings in influencers.txt that differ from the nine categories.
SPELLING = {"fasion": "fashion", "fashion 0.5": "fashion"}


def parse_args(argv):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--berd-dir", default=berd_common.default_berd_dir())
    ap.add_argument("--seed", type=int, default=20261203)
    ap.add_argument("--per-category", type=int, default=150)
    ap.add_argument("--category", action="append", default=[], metavar="NAME=N",
                    help="sample size for one category, repeatable")
    args = ap.parse_args(argv)
    sizes = {}
    for spec in args.category:
        name, sep, n = spec.partition("=")
        if not sep or not n.isdigit():
            ap.error(f"--category expects name=N, got {spec!r}")
        sizes[name.strip().lower()] = int(n)
    args.sizes = sizes
    return args


def load_categories(path):
    category = {}
    with open(path, encoding="utf-8", errors="replace") as f:
        for line in f:
            c = line.rstrip("\n").split("\t")
            if len(c) == 5 and c[2].isdigit():
                cat = c[1].strip().lower()
                cat = SPELLING.get(cat, cat)
                category[c[0]] = (cat, int(c[2]))
    return category


def main(argv):
    args = parse_args(argv)
    berd = args.berd_dir
    out_dir = os.path.join(berd, "sample")
    ids, part_size = berd_common.load_parts(berd, "metadata")
    category = load_categories(os.path.join(berd, "influencers.txt"))

    rng = random.Random(args.seed)
    seen = collections.Counter()
    pick = {}  # username -> one uniformly chosen index row (reservoir of size one)
    total = 0
    with open(os.path.join(berd, "index", "index.tsv"), encoding="utf-8") as f:
        for line in f:
            name = line.split("\t", 1)[0]
            user = name.rsplit("/", 1)[-1].rsplit("-", 1)[0]
            if user not in category:
                continue
            total += 1
            seen[user] += 1
            if rng.randrange(seen[user]) == 0:
                pick[user] = line
    print(f"{total} posts from {len(pick)} listed influencers in the index")

    by_cat = collections.defaultdict(list)
    for user in sorted(pick):
        by_cat[category[user][0]].append(user)
    unknown = sorted(set(args.sizes) - set(by_cat))
    if unknown:
        print(f"unknown categories: {', '.join(unknown)}", file=sys.stderr)
        return 2

    chosen = []
    for cat in sorted(by_cat):
        users = by_cat[cat]
        rng.shuffle(users)
        n = args.sizes.get(cat, args.per_category)
        print(f"  {cat}: {len(users)} influencers, sampling {min(n, len(users))}")
        for user in users[:n]:
            name, disk, off, csize, _usize, method = pick[user].rstrip("\n").split("\t")
            chosen.append((cat, user, name, int(disk), int(off), int(csize), int(method)))

    os.makedirs(out_dir, exist_ok=True)
    with open(os.path.join(out_dir, "manifest.tsv"), "w", encoding="utf-8") as m:
        for cat, user, name, *_ in chosen:
            m.write(f"{cat}\t{user}\t{category[user][1]}\t{os.path.basename(name)}\n")

    def fetch(job):
        cat, _user, name, disk, off, csize, method = job
        dest_dir = os.path.join(out_dir, cat)
        dest = os.path.join(dest_dir, os.path.basename(name))
        if os.path.exists(dest):
            return "have"
        if berd_common.is_split(ids, part_size, name, disk, off, csize):
            return "split"
        raw = berd_common.fetch_member(ids, part_size, name, disk, off, csize, method, max_time=60)
        if raw is None:
            return "fail"
        os.makedirs(dest_dir, exist_ok=True)
        with open(dest, "wb") as o:
            o.write(raw)
        return "ok"

    counts = collections.Counter()
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        for i, status in enumerate(pool.map(fetch, chosen), 1):
            counts[status] += 1
            if i % 200 == 0:
                print(f"  {i}/{len(chosen)} {dict(counts)}", flush=True)
    print(dict(counts))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
