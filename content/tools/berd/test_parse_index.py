"""Tests for parse_index.py. Run as python3 -I content/tools/berd/test_parse_index.py"""
import io
import os
import struct
import sys
import unittest
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from parse_index import find_central_directory, parse_central_directory  # noqa: E402


def build_zip():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("info/a.info", "alpha " * 200, compress_type=zipfile.ZIP_DEFLATED)
        z.writestr("info/b.info", "beta " * 300, compress_type=zipfile.ZIP_DEFLATED)
        z.writestr(zipfile.ZipInfo("photos/"), b"")
        z.writestr("photos/c.jpg", b"\xff\xd8 not really a photo", compress_type=zipfile.ZIP_STORED)
    return buf.getvalue()


class FindCentralDirectory(unittest.TestCase):
    def test_plain_zip(self):
        data = build_zip()
        start = data.index(b"PK\x01\x02")
        end = data.index(b"PK\x05\x06")
        tail = data[-64:] if len(data) > 64 else data
        loc = find_central_directory(tail)
        self.assertEqual(loc, {"disk": 0, "offset": start, "size": end - start, "entries": 4})


class ParseCentralDirectory(unittest.TestCase):
    def test_members_and_folder_skipped(self):
        data = build_zip()
        loc = find_central_directory(data)
        cd = data[loc["offset"]:loc["offset"] + loc["size"]]
        rows = list(parse_central_directory(cd))
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            expected = [
                (i.filename, 0, i.header_offset, i.compress_size, i.file_size, i.compress_type)
                for i in z.infolist() if not i.filename.endswith("/")
            ]
        self.assertEqual(len(rows), 3)
        self.assertEqual(rows, expected)
        self.assertEqual([r[5] for r in rows], [8, 8, 0])

    def test_zip64_extra_field(self):
        name = b"image/x.jpg"
        usize, csize, off, disk = 5_000_000_000, 4_500_000_000, 7_000_000_000, 70_000
        extra = struct.pack("<HHQQQI", 1, 28, usize, csize, off, disk)
        header = struct.pack(
            "<IHHHHHHIIIHHHHHII",
            0x02014B50, 45, 45, 0, 8, 0, 0, 0,
            0xFFFFFFFF, 0xFFFFFFFF, len(name), len(extra), 0, 0xFFFF, 0, 0, 0xFFFFFFFF,
        )
        rows = list(parse_central_directory(header + name + extra))
        self.assertEqual(rows, [("image/x.jpg", disk, off, csize, usize, 8)])


if __name__ == "__main__":
    unittest.main()
