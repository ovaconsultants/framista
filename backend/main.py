from typing import Literal
import shutil
import subprocess
import tempfile
from pathlib import Path

from fastapi import FastAPI, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, Field, TypeAdapter, ValidationError

from jamendo import router as jamendo_router
from media import InvalidMedia, replace_audio, probe, run

app = FastAPI(title="Framista")
app.include_router(jamendo_router)


class Export(FileResponse):
    async def __call__(self, scope, receive, send):
        try:
            await super().__call__(scope, receive, send)
        finally:
            shutil.rmtree(Path(self.path).parent, ignore_errors=True)


def save(upload, folder, kind, extensions, limit):
    suffix = Path(upload.filename or "").suffix.lower()
    if suffix not in extensions:
        raise HTTPException(422, f"Choose a {kind} file ending in {' or '.join(extensions)}.")
    path = folder / (kind + suffix)
    with path.open("wb") as target:
        while chunk := upload.file.read(1024 * 1024):
            if target.tell() + len(chunk) > limit * 1024**2:
                raise HTTPException(413, f"The {kind} limit is {limit} MiB.")
            target.write(chunk)
        if not target.tell():
            raise HTTPException(422, f"The {kind} file is empty.")
    return path


class MusicClip(BaseModel):
    source: int = Field(ge=0, lt=12)
    offset: float = Field(ge=0, le=86400)
    start: float = Field(ge=0, le=86400)
    end: float = Field(gt=0, le=86400)
    volume: float = Field(ge=0, le=2)
    fadeIn: float = Field(ge=0, le=86400)
    fadeOut: float = Field(ge=0, le=86400)


@app.post("/api/waveform")
def waveform(audio: UploadFile):
    with tempfile.TemporaryDirectory(prefix="framista-wave-") as folder:
        try:
            path = save(audio, Path(folder), "audio", (".mp3", ".wav"), 1024)
            _, duration = probe(path, "audio")
            if duration > 86400:
                raise InvalidMedia("Track exceeds 24 hours.")
            image = run("ffmpeg", "-nostdin", "-v", "error", "-protocol_whitelist", "file",
                        "-i", path, "-filter_complex",
                        "[0:a:0]aresample=4000,showwavespic=s=1600x80:colors=0x6351d9",
                        "-frames:v", "1", "-c:v", "png", "-f", "image2pipe", "-")
            return Response(image.stdout, media_type="image/png")
        except (InvalidMedia, subprocess.SubprocessError, OSError) as exc:
            raise HTTPException(422, "Cannot generate this waveform.") from exc


@app.post("/api/replace", response_class=FileResponse)
def replace(video: UploadFile, audio: UploadFile | None = None,
            volume: float = Form(1, ge=0, le=2), start: float = Form(0),
            end: float | None = Form(None), cuts: str = Form("[]"),
            audio_start: float = Form(0), audio_end: float | None = Form(None),
            music: list[UploadFile] | None = None, mix: str = Form("[]", max_length=16384),
            original: float = Form(1, ge=0, le=1),
            compression: Literal["off", "balanced", "small"] = Form("off")):
    folder = Path(tempfile.mkdtemp(prefix="framista-"))
    try:
        try:
            clips = TypeAdapter(list[MusicClip]).validate_json(mix)
        except ValidationError as exc:
            raise HTTPException(422, "Invalid music settings.") from exc
        music = music or []
        if (len(clips) > 24 or len(music) > 12 or (audio and music)
                or {clip.source for clip in clips} != set(range(len(music)))):
            raise HTTPException(422, "Invalid music sources or too many clips.")
        sources = [save(file, folder, f"music{i}", (".mp3", ".wav"), 1024)
                   for i, file in enumerate(music)]
        source = save(video, folder, "video", (".mp4", ".mov"), 5120)
        track = save(audio, folder, "audio", (".mp3", ".wav"), 1024) if audio else None
        output = folder / "framista.mp4"
        mode = replace_audio(source, track, volume, output, start, end, cuts, audio_start, audio_end,
                             compression=compression, music=sources, clips=clips, original=original)
        return Export(output, media_type="video/mp4", filename=output.name,
                      headers={"X-Video-Mode": mode})
    except Exception as exc:
        shutil.rmtree(folder, ignore_errors=True)
        if isinstance(exc, InvalidMedia):
            raise HTTPException(422, str(exc)) from exc
        if isinstance(exc, FileNotFoundError):
            raise HTTPException(503, "Install FFmpeg and ffprobe on the server.") from exc
        if isinstance(exc, subprocess.TimeoutExpired):
            raise HTTPException(504, "Processing timed out. Try a shorter clip.") from exc
        if isinstance(exc, subprocess.CalledProcessError):
            raise HTTPException(422, "Export failed. Try another video or audio file.") from exc
        if isinstance(exc, OSError):
            raise HTTPException(500, "Could not save the export. Check available disk space.") from exc
        raise
