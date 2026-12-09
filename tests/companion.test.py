import json
import os
import struct
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "companion"))

import altdownloader_host as host  # noqa: E402


class CompanionHostTests(unittest.TestCase):
    def test_validate_url_blocks_flags_and_bad_schemes(self):
        self.assertEqual(host.validate_url("https://www.youtube.com/watch?v=123"), "https://www.youtube.com/watch?v=123")
        with self.assertRaises(ValueError):
            host.validate_url("--exec=calc")
        with self.assertRaises(ValueError):
            host.validate_url("file:///C:/Windows/System32/cmd.exe")
        with self.assertRaises(ValueError):
            host.validate_url("https://example.com\n--evil")

    def test_build_ytdlp_args_video_and_audio(self):
        dl_dir = Path(tempfile.gettempdir())
        args_mp4 = host.build_ytdlp_download_args(
            ytdlp_cmd=["yt-dlp"],
            url="https://www.youtube.com/watch?v=abc",
            downloads_dir=dl_dir,
            media_type="video",
            target_format="mp4",
            quality="1080",
            ffmpeg_path="C:\\ffmpeg\\bin\\ffmpeg.exe",
        )
        self.assertIn("--merge-output-format", args_mp4)
        self.assertIn("mp4", args_mp4)
        self.assertIn("--windows-filenames", args_mp4)
        self.assertEqual(args_mp4[-2], "--")
        self.assertEqual(args_mp4[-1], "https://www.youtube.com/watch?v=abc")

        args_mp3 = host.build_ytdlp_download_args(
            ytdlp_cmd=["yt-dlp"],
            url="https://www.youtube.com/watch?v=abc",
            downloads_dir=dl_dir,
            media_type="audio",
            target_format="mp3",
            audio_bitrate="320",
            ffmpeg_path="C:\\ffmpeg\\bin\\ffmpeg.exe",
        )
        self.assertIn("-x", args_mp3)
        self.assertIn("--audio-format", args_mp3)
        self.assertIn("mp3", args_mp3)
        self.assertIn("320K", args_mp3)

    def test_downloads_dir_exists(self):
        dl = host.get_downloads_dir()
        self.assertTrue(dl.exists())
        self.assertTrue(dl.is_dir())

    def test_native_messaging_stdio_framing_roundtrip(self):
        host_py = str(ROOT / "companion" / "altdownloader_host.py")
        proc = subprocess.Popen(
            [sys.executable, "-u", host_py],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        try:
            def rpc(payload):
                raw = json.dumps(payload).encode("utf-8")
                proc.stdin.write(struct.pack("<I", len(raw)) + raw)
                proc.stdin.flush()
                hdr = proc.stdout.read(4)
                self.assertEqual(len(hdr), 4, f"Expected 4-byte header, got {hdr!r}")
                length = struct.unpack("<I", hdr)[0]
                body = proc.stdout.read(length)
                return json.loads(body.decode("utf-8"))

            ping_res = rpc({"action": "ping", "requestId": "t1"})
            self.assertTrue(ping_res["ok"])
            self.assertEqual(ping_res["requestId"], "t1")
            self.assertIn("downloadsDir", ping_res)

            bad_probe = rpc({"action": "probe", "url": "javascript:alert(1)", "requestId": "t2"})
            self.assertFalse(bad_probe["ok"])
            self.assertEqual(bad_probe["requestId"], "t2")

            cancel_res = rpc({"action": "cancel", "downloadId": "missing", "requestId": "t3"})
            self.assertTrue(cancel_res["ok"])
            self.assertFalse(cancel_res["cancelled"])

            proc.stdin.close()
            proc.wait(timeout=5)
            self.assertEqual(proc.returncode, 0)
        finally:
            for stream in (proc.stdin, proc.stdout, proc.stderr):
                try:
                    if stream and not stream.closed:
                        stream.close()
                except Exception:
                    pass
            if proc.poll() is None:
                proc.terminate()
                proc.wait(timeout=3)


if __name__ == "__main__":
    unittest.main()
