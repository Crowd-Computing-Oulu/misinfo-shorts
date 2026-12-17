"""Turn the central directory of a split zip archive into a TSV index.

The Instagram Influencer Dataset comes as two split zip archives on Google
Drive. Each archive ends in a central directory that lists every member with
its part number (disk) and byte offset. We never download an archive whole.

How the central directory file was obtained:

1. Fetch the last 64 KiB of the archive's last part (the `.zip` file) with one
   HTTP range request, and save it as a tail file.
2. Run `parse_index.py --locate <tail.bin>`. It finds the end of central
   directory record (zip64 aware) and prints the part number, the offset and
   the size of the central directory.
3. Fetch those bytes with one more range request on that part, and save them
   as the central directory file. If the range runs past the end of the part,
   fetch the rest from the start of the next part and append it.

usage:
  python3 -I parse_index.py --locate <tail.bin>
  python3 -I parse_index.py <central-directory.bin> <out.tsv>

The TSV has one row per file member, with the columns name, disk,
local_header_offset, compressed_size, uncompressed_size and method. Folder
entries are skipped.
"""
import json
import mmap
import struct
import sys

EOCD32 = b"PK\x05\x06"
EOCD64 = b"PK\x06\x06"
CENTRAL = b"PK\x01\x02"


def find_central_directory(tail):
    """Locate the central directory from the tail bytes of an archive.

    Returns a dict with keys disk (the part the directory starts on, 0-based),
    offset (within that part), size (bytes) and entries (total members).
    """
    i = tail.rfind(EOCD32)
    if i < 0 or i + 22 > len(tail):
        raise ValueError("no end of central directory record in the tail")
    (_, _, cd_disk, _, n_total, cd_size, cd_off, _) = struct.unpack_from("<IHHHHIIH", tail, i)
    saturated = cd_disk == 0xFFFF or n_total == 0xFFFF or cd_size == 0xFFFFFFFF or cd_off == 0xFFFFFFFF
    k = tail.rfind(EOCD64, 0, i)
    if k >= 0 and k + 56 <= len(tail):
        (_, _, _, _, _, cd_disk, _, n_total, cd_size, cd_off) = struct.unpack_from("<IQHHIIQQQQ", tail, k)
    elif saturated:
        raise ValueError("zip64 values needed, but no zip64 end record in the tail")
    return {"disk": cd_disk, "offset": cd_off, "size": cd_size, "entries": n_total}


def parse_central_directory(buf):
    """Yield (name, disk, offset, csize, usize, method) for each file member."""
    p, end = 0, len(buf)
    while p + 46 <= end:
        if buf[p:p + 4] != CENTRAL:
            print(f"stopped at {p} of {end}: no central header signature", file=sys.stderr)
            return
        (method,) = struct.unpack_from("<H", buf, p + 10)
        csize, usize, nlen, xlen, clen, disk = struct.unpack_from("<IIHHHH", buf, p + 20)
        (off,) = struct.unpack_from("<I", buf, p + 42)
        name = bytes(buf[p + 46:p + 46 + nlen]).decode("utf-8", "replace")
        # The zip64 extra field holds only the values that overflowed, in this order.
        x, xend = p + 46 + nlen, p + 46 + nlen + xlen
        while x + 4 <= xend:
            hid, hsz = struct.unpack_from("<HH", buf, x)
            if hid == 1:
                q = x + 4
                if usize == 0xFFFFFFFF:
                    (usize,) = struct.unpack_from("<Q", buf, q)
                    q += 8
                if csize == 0xFFFFFFFF:
                    (csize,) = struct.unpack_from("<Q", buf, q)
                    q += 8
                if off == 0xFFFFFFFF:
                    (off,) = struct.unpack_from("<Q", buf, q)
                    q += 8
                if disk == 0xFFFF:
                    (disk,) = struct.unpack_from("<I", buf, q)
            x += 4 + hsz
        if not name.endswith("/"):
            yield (name, disk, off, csize, usize, method)
        p += 46 + nlen + xlen + clen


def main(argv):
    if len(argv) == 2 and argv[0] == "--locate":
        with open(argv[1], "rb") as f:
            print(json.dumps(find_central_directory(f.read())))
        return 0
    if len(argv) != 2:
        print(__doc__, file=sys.stderr)
        return 2
    src, out = argv
    n = 0
    with open(src, "rb") as f, open(out, "w", encoding="utf-8") as o:
        buf = mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ)
        for name, disk, off, csize, usize, method in parse_central_directory(buf):
            o.write(f"{name}\t{disk}\t{off}\t{csize}\t{usize}\t{method}\n")
            n += 1
    print(f"{n} file entries written")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
