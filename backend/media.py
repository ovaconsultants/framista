import json
import math
import os
import subprocess
from pathlib import Path


class InvalidMedia(ValueError):
    pass


def run(*args):
    timeout = 7200 if args[0] == "ffmpeg" else 600
    return subprocess.run(args, capture_output=True, timeout=timeout, check=True)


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
        stream["has_audio"] = any(s.get("codec_type") == "audio" for s in info["streams"])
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


def mix_audio(inputs, paths, clips, length, original_filter, original):
    durations = []
    for path in paths:
        durations.append(probe(path, "audio")[1])
        inputs.extend(["-protocol_whitelist", "file", "-i", path])
    chains = []
    stereo = "aformat=sample_rates=48000:channel_layouts=stereo"
    if original:
        chains.append(f"[0:a:0]{original_filter},{stereo},volume={original}")
    for clip in clips:
        start, end = interval(clip.start, clip.end, durations[clip.source])
        duration = min(end - start, length - clip.offset)
        if duration <= 0:
            continue
        delay = round(clip.offset * 1000)
        chain = (f"[{clip.source+1}:a:0]atrim=start={start:.9f}:duration={duration:.9f},"
                 f"asetpts=PTS-STARTPTS,{stereo},volume={clip.volume}")
        if clip.fadeIn:
            chain += f",afade=t=in:d={min(duration, clip.fadeIn):.9f}"
        if clip.fadeOut:
            fade = min(duration, clip.fadeOut)
            chain += f",afade=t=out:st={duration-fade:.9f}:d={fade:.9f}"
        chains.append(chain + f",adelay={delay}|{delay}")
    if not chains:
        chains.append("anullsrc=r=48000:cl=stereo")
    # Keep every input alive through the end. Compensate for amix averaging,
    # including on older FFmpeg versions without the normalize option.
    graph = []
    for i, chain in enumerate(chains):
        graph.append(f"{chain},apad,atrim=duration={length:.9f}[m{i}]")
    count = len(chains)
    labels = "".join(f"[m{i}]" for i in range(count))
    graph.append(f"{labels}amix=inputs={count}:duration=longest,volume={count}[mixed]")
    return ["-filter_complex", ";".join(graph), "-map", "[mixed]"]


def replace_audio(video: Path, audio: Path | None, volume: float, output: Path,
                  start=0, end=None, cuts="[]", audio_start=0, audio_end=None, compression="off",
                  music=(), clips=(), original=1):
    stream, duration = probe(video, "video")
    start, end = interval(start, end, duration)
    removed = parse_cuts(cuts, start, end)
    length = end - start - sum(b - a for a, b in removed)
    if length <= 0.001:
        raise InvalidMedia("Keep part of the video.")
    edited = bool(start or end < duration or removed)
    inputs = ["ffmpeg", "-nostdin", "-v", "error", "-y"]
    # Input seeking skips the leading footage and bounds decoding at the trim end.
    if edited:
        inputs.extend(["-ss", str(start), "-t", str(end - start)])
    inputs.extend(["-protocol_whitelist", "file", "-i", video])
    if audio:
        inputs.extend(["-protocol_whitelist", "file", "-i", audio])

    # Input seeking makes the trim start time zero for both original tracks.
    keep = "1"
    clock = "PTS"
    for a, b in removed:
        a, b = a - start, b - start
        keep += f"*not(gte(t,{a:.9f})*lt(t,{b:.9f}))"
        clock += f"-gte(T,{b:.9f})*{b-a:.9f}/TB"
    vf = f"select='{keep}',setpts='{clock}',setpts=PTS-STARTPTS," if edited else ""
    if audio:
        _, seconds = probe(audio, "audio")
        a, b = interval(audio_start, audio_end, seconds)
        af = f"atrim=start={a:.9f}:end={b:.9f},asetpts=PTS-STARTPTS,volume={volume},apad"
    else:
        # Select millisecond audio blocks so codec packet sizes cannot accumulate
        # tens of milliseconds of drift at every join.
        af = (f"aresample=48000,asetnsamples=n=48:p=0,aselect='{keep}',asetpts=N/SR/TB"
              if removed else "anull")
    # Limit the long edge for both portrait and landscape. Never upscale.
    max_edge, quality, audio_rate = {
        "off": (None, "20", "192k"),
        "balanced": (1920, "25", "128k"),
        "small": (1280, "30", "96k"),
    }[compression]
    if max_edge:
        vf += (f"scale=w='if(gte(iw,ih),min(iw,{max_edge}),-2)':"
               f"h='if(gte(iw,ih),-2,min(ih,{max_edge}))',")
    if music:
        audio_args = mix_audio(inputs, music, clips, length, af,
                               original if stream.get("has_audio") else 0)
    else:
        if not audio and original != 1:
            af += f",volume={original}"
        audio_args = ["-map", "1:a:0" if audio else "0:a:0?", "-af", af]
    inputs.extend(["-map", f"0:{stream['index']}", *audio_args, "-map_metadata", "-1", "-map_chapters", "-1",
                   "-c:a", "aac", "-ac", "2", "-ar", "48000", "-b:a", audio_rate,
                   "-t", str(length), "-movflags", "+faststart"])
    if not max_edge and not edited and stream.get("codec_name") == "h264" and stream.get("pix_fmt") in {"yuv420p", "yuvj420p"}:
        try:
            run(*inputs, "-c:v", "copy", output)
            return "copy"
        except subprocess.CalledProcessError:
            pass
    inputs.extend(["-vf", vf + "pad=ceil(iw/2)*2:ceil(ih/2)*2", "-preset", "veryfast"])
    if os.name == "nt" and stream.get("width", 0) * stream.get("height", 0) >= 1280 * 720:
        try:
            run(*inputs, "-c:v", "h264_qsv", "-global_quality", quality,
                "-pix_fmt", "nv12", output)
            return "qsv"
        except subprocess.CalledProcessError:
            # FFmpeg builds, GPU drivers and supported frame sizes vary.
            pass
    run(*inputs, "-c:v", "libx264", "-crf", quality, "-pix_fmt", "yuv420p", output)
    return "encode"
