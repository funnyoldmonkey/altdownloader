#!/usr/bin/env python3
"""AltDownloader Native Messaging Companion Host for yt-dlp & ffmpeg.

Built by Jall Fiel (MIT License).
Communicates with the AltDownloader Chrome Extension over Chrome Native Messaging
4-byte little-endian length-prefixed UTF-8 JSON framing.
"""

import json
import os
import re
import shutil
import struct
import subprocess
import sys
import threading
from pathlib import Path
from urllib.parse import urlparse

if os.name == "nt":
    import msvcrt

    msvcrt.setmode(sys.stdin.fileno(), os.O_BINARY)
    msvcrt.setmode(sys.stdout.fileno(), os.O_BINARY)

COMPANION_DIR = Path(__file__).resolve().parent
LOCAL_BIN_DIR = COMPANION_DIR / "bin"
WRITE_LOCK = threading.Lock()
ACTIVE_PROCS_LOCK = threading.Lock()
ACTIVE_PROCS = {}


def send_message(payload: dict) -> None:
    """Write a single length-prefixed JSON message to stdout safely."""
    encoded = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    header = struct.pack("<I", len(encoded))
    with WRITE_LOCK:
        sys.stdout.buffer.write(header)
        sys.stdout.buffer.write(encoded)
        sys.stdout.buffer.flush()


def read_message():
    """Read a single length-prefixed JSON message from stdin. Returns None on EOF."""
    raw_len = sys.stdin.buffer.read(4)
    if not raw_len or len(raw_len) < 4:
        return None
    msg_len = struct.unpack("<I", raw_len)[0]
    if msg_len == 0 or msg_len > 10 * 1024 * 1024:
        return None
    raw_body = b""
    while len(raw_body) < msg_len:
        chunk = sys.stdin.buffer.read(msg_len - len(raw_body))
        if not chunk:
            return None
        raw_body += chunk
    return json.loads(raw_body.decode("utf-8"))


def get_downloads_dir() -> Path:
    """Resolve the user's actual Downloads folder on Windows, macOS, and Linux."""
    if os.name == "nt":
        try:
            import winreg

            key_path = r"Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders"
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, key_path) as key:
                val, _ = winreg.QueryValueEx(key, "{374DE290-123F-4565-9164-39C4925E467B}")
                expanded = Path(os.path.expandvars(val))
                expanded.mkdir(parents=True, exist_ok=True)
                return expanded
        except OSError:
            pass
    dl = Path.home() / "Downloads"
    dl.mkdir(parents=True, exist_ok=True)
    return dl


def find_ytdlp_command():
    """Find yt-dlp executable or Python module."""
    exe_names = ["yt-dlp.exe", "yt-dlp"] if os.name == "nt" else ["yt-dlp"]
    for name in exe_names:
        local_candidate = LOCAL_BIN_DIR / name
        if local_candidate.is_file():
            return [str(local_candidate)]
        found = shutil.which(name)
        if found:
            return [found]

    if os.name == "nt":
        local_app = os.environ.get("LOCALAPPDATA", "")
        if local_app:
            winget_link = Path(local_app) / "Microsoft" / "WinGet" / "Links" / "yt-dlp.exe"
            if winget_link.is_file():
                return [str(winget_link)]

    # Fallback: python -m yt_dlp
    try:
        subprocess.run(
            [sys.executable, "-m", "yt_dlp", "--version"],
            capture_output=True,
            text=True,
            timeout=5,
            check=True,
        )
        return [sys.executable, "-m", "yt_dlp"]
    except Exception:
        return None


def find_ffmpeg_path():
    """Find ffmpeg executable if installed."""
    exe_names = ["ffmpeg.exe", "ffmpeg"] if os.name == "nt" else ["ffmpeg"]
    for name in exe_names:
        local_candidate = LOCAL_BIN_DIR / name
        if local_candidate.is_file():
            return str(local_candidate)
        found = shutil.which(name)
        if found:
            return found

    if os.name == "nt":
        local_app = os.environ.get("LOCALAPPDATA", "")
        candidates = [Path(r"C:\ffmpeg\bin\ffmpeg.exe")]
        if local_app:
            candidates.append(Path(local_app) / "Microsoft" / "WinGet" / "Links" / "ffmpeg.exe")
            winget_pkgs = Path(local_app) / "Microsoft" / "WinGet" / "Packages"
            if winget_pkgs.is_dir():
                for pkg in winget_pkgs.glob("*FFmpeg*"):
                    for match in pkg.rglob("ffmpeg.exe"):
                        candidates.append(match)
                        break
        for candidate in candidates:
            if candidate.is_file():
                return str(candidate)
    return None


def get_tool_version(cmd_prefix, flag="--version") -> str:
    try:
        res = subprocess.run(
            cmd_prefix + [flag],
            capture_output=True,
            text=True,
            timeout=6,
            check=True,
        )
        first_line = (res.stdout or res.stderr or "").strip().splitlines()[0]
        return first_line.strip()
    except Exception:
        return ""


def validate_url(url: str) -> str:
    """Validate that url is strictly http(s) and safe to pass after '--'."""
    if not isinstance(url, str):
        raise ValueError("URL must be a string")
    cleaned = url.strip()
    if not cleaned or any(ch in cleaned for ch in ("\r", "\n", "\0")):
        raise ValueError("Invalid URL characters")
    if cleaned.startswith("-"):
        raise ValueError("Invalid URL prefix")
    parsed = urlparse(cleaned)
    if parsed.scheme.lower() not in ("http", "https") or not parsed.netloc:
        raise ValueError("Only http:// and https:// URLs are supported")
    return cleaned


def sanitize_output_stem(raw_name: str) -> str:
    if not raw_name:
        return ""
    cleaned = re.sub(r'[<>:"/\\|?*\x00-\x1f]+', "_", raw_name).strip(" .")
    return cleaned[:120]


def build_ytdlp_download_args(
    ytdlp_cmd: list,
    url: str,
    downloads_dir: Path,
    media_type: str = "video",
    target_format: str = "mp4",
    quality: str = "best",
    audio_bitrate: str = "192",
    filename: str = "",
    ffmpeg_path: str = None,
) -> list:
    """Build safe yt-dlp CLI arguments saving directly into downloads_dir."""
    media_type = (media_type or "video").lower()
    fmt = (target_format or "mp4").lower()
    quality = str(quality or "best").lower()
    bitrate = str(audio_bitrate or "192")
    if not bitrate.isdigit():
        bitrate = "192"

    stem = sanitize_output_stem(filename)
    out_template = f"{stem}.%(ext)s" if stem else "%(title).120B.%(ext)s"

    args = list(ytdlp_cmd) + [
        "--newline",
        "--no-playlist",
        "--no-warnings",
        "--windows-filenames",
        "--progress-template",
        "download:ALTDL_PROG|%(progress._percent_str)s|%(progress._speed_str)s|%(progress._eta_str)s|%(progress.filename)s",
        "--print",
        "after_move:ALTDL_DONE|%(filepath)s",
        "-P",
        str(downloads_dir),
        "-o",
        out_template,
    ]

    if ffmpeg_path:
        args.extend(["--ffmpeg-location", str(Path(ffmpeg_path).parent)])

    if media_type == "audio":
        allowed_audio = {"mp3", "m4a", "wav", "ogg", "opus", "flac", "original"}
        if fmt not in allowed_audio:
            fmt = "mp3"
        if ffmpeg_path and fmt != "original":
            yt_audio_fmt = "vorbis" if fmt == "ogg" else fmt
            args.extend(["-f", "bestaudio/best", "-x", "--audio-format", yt_audio_fmt, "--audio-quality", f"{bitrate}K"])
        else:
            args.extend(["-f", "bestaudio/best"])
    else:
        allowed_video = {"mp4", "webm", "mkv", "original"}
        if fmt not in allowed_video:
            fmt = "mp4"

        height_cap = f"[height<={quality}]" if quality.isdigit() else ""

        if ffmpeg_path:
            if fmt == "mp4":
                selector = (
                    f"bestvideo{height_cap}[ext=mp4]+bestaudio[ext=m4a]/"
                    f"bestvideo{height_cap}+bestaudio/best{height_cap}/best"
                )
                args.extend(["-f", selector, "--merge-output-format", "mp4"])
            elif fmt == "webm":
                selector = (
                    f"bestvideo{height_cap}[ext=webm]+bestaudio[ext=webm]/"
                    f"bestvideo{height_cap}+bestaudio/best{height_cap}/best"
                )
                args.extend(["-f", selector, "--merge-output-format", "webm"])
            elif fmt == "mkv":
                selector = f"bestvideo{height_cap}+bestaudio/best{height_cap}/best"
                args.extend(["-f", selector, "--merge-output-format", "mkv"])
            else:
                selector = f"bestvideo{height_cap}+bestaudio/best{height_cap}/best"
                args.extend(["-f", selector])
        else:
            # Without ffmpeg, pick single-file progressive format when available
            if fmt in ("mp4", "webm"):
                selector = f"best{height_cap}[ext={fmt}]/best{height_cap}/best"
            else:
                selector = f"best{height_cap}/best"
            args.extend(["-f", selector])

    args.extend(["--", url])
    return args


def handle_ping(msg: dict) -> None:
    ytdlp_cmd = find_ytdlp_command()
    ffmpeg_path = find_ffmpeg_path()
    downloads_dir = get_downloads_dir()

    ytdlp_ver = get_tool_version(ytdlp_cmd) if ytdlp_cmd else ""
    ffmpeg_ver = ""
    if ffmpeg_path:
        raw_ff = get_tool_version([ffmpeg_path], "-version")
        m = re.search(r"ffmpeg version\s+([^\s]+)", raw_ff)
        ffmpeg_ver = m.group(1) if m else "installed"

    send_message(
        {
            "ok": True,
            "requestId": msg.get("requestId"),
            "ytdlp": {"available": bool(ytdlp_cmd), "version": ytdlp_ver},
            "ffmpeg": {"available": bool(ffmpeg_path), "version": ffmpeg_ver},
            "downloadsDir": str(downloads_dir),
        }
    )


def handle_probe(msg: dict) -> None:
    req_id = msg.get("requestId")
    try:
        url = validate_url(msg.get("url", ""))
    except ValueError as err:
        send_message({"ok": False, "requestId": req_id, "error": str(err)})
        return

    ytdlp_cmd = find_ytdlp_command()
    if not ytdlp_cmd:
        send_message({"ok": False, "requestId": req_id, "error": "yt-dlp is not installed"})
        return

    try:
        res = subprocess.run(
            ytdlp_cmd + ["--dump-single-json", "--no-playlist", "--no-warnings", "--", url],
            capture_output=True,
            text=True,
            timeout=25,
        )
        if res.returncode != 0:
            err_line = (res.stderr or "Probe failed").strip().splitlines()[-1]
            send_message({"ok": False, "requestId": req_id, "error": err_line})
            return

        info = json.loads(res.stdout)
        heights = sorted(
            {
                int(f["height"])
                for f in (info.get("formats") or [])
                if isinstance(f.get("height"), int) and f["height"] >= 144
            },
            reverse=True,
        )
        send_message(
            {
                "ok": True,
                "requestId": req_id,
                "title": info.get("title") or "",
                "uploader": info.get("uploader") or info.get("channel") or "",
                "duration": info.get("duration") or 0,
                "thumbnail": info.get("thumbnail") or "",
                "ext": info.get("ext") or "mp4",
                "heights": heights,
            }
        )
    except subprocess.TimeoutExpired:
        send_message({"ok": False, "requestId": req_id, "error": "Probe timed out"})
    except Exception as err:
        send_message({"ok": False, "requestId": req_id, "error": str(err)})


def run_download_worker(msg: dict) -> None:
    download_id = msg.get("downloadId")
    url = msg["validatedUrl"]
    ytdlp_cmd = msg["ytdlpCmd"]
    ffmpeg_path = find_ffmpeg_path()
    downloads_dir = get_downloads_dir()

    args = build_ytdlp_download_args(
        ytdlp_cmd=ytdlp_cmd,
        url=url,
        downloads_dir=downloads_dir,
        media_type=msg.get("mediaType", "video"),
        target_format=msg.get("format", "mp4"),
        quality=msg.get("quality", "best"),
        audio_bitrate=msg.get("audioBitrate", "192"),
        filename=msg.get("filename", ""),
        ffmpeg_path=ffmpeg_path,
    )

    creationflags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
    proc = subprocess.Popen(
        args,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        encoding="utf-8",
        errors="replace",
        creationflags=creationflags,
    )

    with ACTIVE_PROCS_LOCK:
        ACTIVE_PROCS[download_id] = proc

    final_path = ""
    last_error = ""

    try:
        for line in proc.stdout:
            line = line.strip()
            if not line:
                continue
            if line.startswith("ALTDL_PROG|"):
                parts = line.split("|", 4)
                pct_raw = parts[1].replace("%", "").strip() if len(parts) > 1 else "0"
                try:
                    pct = max(0, min(100, int(round(float(pct_raw)))))
                except ValueError:
                    pct = 0
                speed = parts[2].strip() if len(parts) > 2 else ""
                eta = parts[3].strip() if len(parts) > 3 else ""
                fname = Path(parts[4].strip()).name if len(parts) > 4 and parts[4].strip() else ""
                send_message(
                    {
                        "type": "progress",
                        "downloadId": download_id,
                        "status": "in_progress",
                        "percent": pct,
                        "speed": "" if speed == "N/A" else speed,
                        "eta": "" if eta == "N/A" else eta,
                        "filename": fname,
                    }
                )
            elif line.startswith("ALTDL_DONE|"):
                final_path = line.split("|", 1)[1].strip()
            elif "ERROR:" in line:
                last_error = line

        code = proc.wait()
        with ACTIVE_PROCS_LOCK:
            was_cancelled = download_id not in ACTIVE_PROCS
            ACTIVE_PROCS.pop(download_id, None)

        if was_cancelled:
            send_message({"type": "progress", "downloadId": download_id, "status": "cancelled", "percent": 0})
        elif code == 0:
            send_message(
                {
                    "type": "progress",
                    "downloadId": download_id,
                    "status": "complete",
                    "percent": 100,
                    "filePath": final_path,
                    "filename": Path(final_path).name if final_path else msg.get("filename", "Media Download"),
                }
            )
        else:
            send_message(
                {
                    "type": "progress",
                    "downloadId": download_id,
                    "status": "error",
                    "percent": 0,
                    "error": last_error or f"yt-dlp exited with code {code}",
                }
            )
    except Exception as err:
        with ACTIVE_PROCS_LOCK:
            ACTIVE_PROCS.pop(download_id, None)
        send_message(
            {
                "type": "progress",
                "downloadId": download_id,
                "status": "error",
                "percent": 0,
                "error": str(err),
            }
        )


def handle_download(msg: dict) -> None:
    req_id = msg.get("requestId")
    download_id = msg.get("downloadId")
    if not download_id:
        send_message({"ok": False, "requestId": req_id, "error": "Missing downloadId"})
        return

    try:
        url = validate_url(msg.get("url", ""))
    except ValueError as err:
        send_message({"ok": False, "requestId": req_id, "error": str(err)})
        return

    ytdlp_cmd = find_ytdlp_command()
    if not ytdlp_cmd:
        send_message({"ok": False, "requestId": req_id, "error": "yt-dlp is not installed"})
        return

    msg_copy = dict(msg)
    msg_copy["validatedUrl"] = url
    msg_copy["ytdlpCmd"] = ytdlp_cmd
    t = threading.Thread(target=run_download_worker, args=(msg_copy,), daemon=True)
    t.start()
    send_message({"ok": True, "requestId": req_id, "downloadId": download_id})


def handle_cancel(msg: dict) -> None:
    req_id = msg.get("requestId")
    download_id = msg.get("downloadId")
    cancelled = False
    with ACTIVE_PROCS_LOCK:
        proc = ACTIVE_PROCS.pop(download_id, None)
    if proc:
        try:
            proc.terminate()
            cancelled = True
        except Exception:
            pass
    send_message({"ok": True, "requestId": req_id, "cancelled": cancelled})


def main() -> None:
    while True:
        msg = read_message()
        if msg is None:
            break
        if not isinstance(msg, dict):
            continue
        action = msg.get("action")
        if action == "ping":
            handle_ping(msg)
        elif action == "probe":
            handle_probe(msg)
        elif action == "download":
            handle_download(msg)
        elif action == "cancel":
            handle_cancel(msg)
        else:
            send_message({"ok": False, "requestId": msg.get("requestId"), "error": f"Unknown action: {action}"})


if __name__ == "__main__":
    main()
