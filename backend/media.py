import json
import math
import subprocess
from pathlib import Path


class InvalidMedia(ValueError):
    pass


def run(*args):
    return subprocess.run(args, capture_output=True, timeout=600, check=True)


def probe(path: Path, kind: str):
    try:
        info = json.loads(run(
            "ffprobe", "-v", "error", "-protocol_whitelist", "file",
            "-show_format", "-show_streams", "-of", "json", path
        ).stdout)
        fmt = info["format"]
        container = fmt["format_name"].split(",")[0]
        expected = "mov" if kind == "video" else path.suffix[1:]
        if container != expected:
            raise InvalidMedia(f"Unexpected {kind} format. Check the file extension.")
        stream = next(s for s in info["streams"] if s["codec_type"] == kind
                      and not s.get("disposition", {}).get("attached_pic"))
        duration = float(stream.get("duration", fmt.get("duration")))
        if not math.isfinite(duration) or duration <= 0:
            raise ValueError
        return stream, duration
    except (subprocess.CalledProcessError, KeyError, TypeError, StopIteration, ValueError) as exc:
        raise InvalidMedia(f"Cannot read the {kind} file. Check its format and duration.") from exc


def replace_audio(video: Path, audio: Path, volume: float, output: Path):
    stream, duration = probe(video, "video")
    probe(audio, "audio")
    inputs = ["ffmpeg", "-nostdin", "-v", "error", "-y"]
    for path in (video, audio):
        inputs.extend(["-protocol_whitelist", "file", "-i", path])
    inputs.extend(["-map", f"0:{stream['index']}", "-map", "1:a:0", "-map_metadata", "-1",
                   "-map_chapters", "-1", "-af", f"volume={volume},apad",
                   "-c:a", "aac", "-ac", "2", "-ar", "48000", "-b:a", "192k",
                   "-t", str(duration), "-movflags", "+faststart"])
    if stream.get("codec_name") == "h264" and stream.get("pix_fmt") in {"yuv420p", "yuvj420p"}:
        try:
            run(*inputs, "-c:v", "copy", output)
            return "copy"
        except subprocess.CalledProcessError:
            pass
    run(*inputs, "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
        "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2", "-pix_fmt", "yuv420p", output)
    return "encode"
