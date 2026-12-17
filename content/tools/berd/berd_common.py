"""Shared helpers for the Instagram Influencer Dataset scripts.

The Drive file ids of the archive parts live in $BERD_DIR/parts.json, outside
the repo. Never copy them into the repo or print them.
"""
import json
import os
import struct
import subprocess
import zlib

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".."))

# Slack for the local header's extra field, which can differ from the central one.
HEADER_SLACK = 512


def default_berd_dir():
    """$BERD_DIR if set, else ../misinfo-shorts-data/berd beside the repo."""
    env = os.environ.get("BERD_DIR")
    if env:
        return os.path.abspath(env)
    return os.path.abspath(os.path.join(REPO_ROOT, "..", "misinfo-shorts-data", "berd"))


def load_parts(berd_dir, kind):
    """Return (ids, part_size) for kind 'metadata' or 'images'.

    The ids are in disk order and the last one is the final `.zip` part.
    """
    with open(os.path.join(berd_dir, "parts.json"), encoding="utf-8") as f:
        entry = json.load(f)[kind]
    return list(entry["ids"]), int(entry["partSize"])


def _last_byte(name, offset, csize):
    return offset + 30 + len(name.encode()) + HEADER_SLACK + csize


def is_split(ids, part_size, name, disk, offset, csize):
    """True when a member may run past the end of its part (the last part has no limit)."""
    return _last_byte(name, offset, csize) >= part_size and disk < len(ids) - 1


def fetch_member(ids, part_size, name, disk, offset, csize, method, max_time=90):
    """Fetch one archive member with a single range request and return its bytes.

    Returns None for a member cut by a part boundary, a failed request, a
    missing local header or data that does not inflate.
    """
    if is_split(ids, part_size, name, disk, offset, csize):
        return None
    url = f"https://drive.usercontent.google.com/download?id={ids[disk]}&export=download&confirm=t"
    r = subprocess.run(
        ["curl", "-sS", "-L", "-A", "Mozilla/5.0", "--retry", "3", "--max-time", str(max_time),
         "-r", f"{offset}-{_last_byte(name, offset, csize)}", url],
        capture_output=True,
    )
    b = r.stdout
    if r.returncode != 0 or len(b) < 30 or b[:4] != b"PK\x03\x04":
        return None
    nlen, xlen = struct.unpack_from("<HH", b, 26)
    data = b[30 + nlen + xlen:30 + nlen + xlen + csize]
    if len(data) != csize:
        return None
    if method == 0:
        return data
    if method != 8:
        return None
    try:
        return zlib.decompress(data, -15)
    except zlib.error:
        return None
