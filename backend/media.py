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


def interval(start, end, duration):
    if end is None:
        end = duration
    if not (0 <= start < min(end, duration) and end <= duration + 0.1):
        raise InvalidMedia("Select a valid range within the file.")
    return start, min(end, duration)


def parse_cuts(raw, start, end):
    try:
        pairs = json.loads(raw)
        if not isinstance(pairs, list) or len(pairs) > 32:
            raise ValueError
        last = start
        for pair in pairs:
            if not isinstance(pair, list) or len(pair) != 2:
                raise ValueError
            a, b = pair
            if any(type(x) not in (int, float) for x in pair) or not last <= a < b <= end:
                raise ValueError
            last = b
        return pairs
    except (ValueError, TypeError, RecursionError) as exc:
        raise InvalidMedia("Use up to 32 ordered, non-overlapping cuts inside the trim.") from exc


def replace_audio(video: Path, audio: Path | None, volume: float, output: Path,
                  start=0, end=None, cuts="[]", audio_start=0, audio_end=None):
    stream, duration = probe(video, "video")
    start, end = interval(start, end, duration)
    removed = parse_cuts(cuts, start, end)
    length = end - start - sum(b - a for a, b in removed)
    if length <= 0.001:
        raise InvalidMedia("Keep part of the video.")
    edited = bool(start or end < duration or removed)
    inputs = ["ffmpeg", "-nostdin", "-v", "error", "-y"]
    for path in ([video, audio] if audio else [video]):
        inputs.extend(["-protocol_whitelist", "file", "-i", path])

    # Use source timestamps for both tracks, closing each gap on the output clock.
    keep = f"gte(t,{start:.9f})*lt(t,{end:.9f})"
    clock = "PTS"
    for a, b in removed:
        keep += f"*not(gte(t,{a:.9f})*lt(t,{b:.9f}))"
        clock += f"-gte(T,{b:.9f})*{b-a:.9f}/TB"
    vf = f"select='{keep}',setpts='{clock}',setpts=PTS-STARTPTS," if edited else ""
    if audio:
        _, seconds = probe(audio, "audio")
        a, b = interval(audio_start, audio_end, seconds)
        af = f"atrim=start={a:.9f}:end={b:.9f},asetpts=PTS-STARTPTS,volume={volume},apad"
    else:
        af = f"aselect='{keep}',asetpts=N/SR/TB" if edited else "anull"
    inputs.extend(["-map", f"0:{stream['index']}", "-map", "1:a:0" if audio else "0:a:0?",
                   "-map_metadata", "-1", "-map_chapters", "-1", "-af", af,
                   "-c:a", "aac", "-ac", "2", "-ar", "48000", "-b:a", "192k",
                   "-t", str(length), "-movflags", "+faststart"])
    if not edited and stream.get("codec_name") == "h264" and stream.get("pix_fmt") in {"yuv420p", "yuvj420p"}:
        try:
            run(*inputs, "-c:v", "copy", output)
            return "copy"
        except subprocess.CalledProcessError:
            pass
    run(*inputs, "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
        "-vf", vf + "pad=ceil(iw/2)*2:ceil(ih/2)*2", "-pix_fmt", "yuv420p", output)
    return "encode"
