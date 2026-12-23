import shutil
import subprocess
import tempfile
from pathlib import Path

from fastapi import FastAPI, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse

from media import InvalidMedia, replace_audio

app = FastAPI(title="Framista")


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


@app.post("/api/replace", response_class=FileResponse)
def replace(video: UploadFile, audio: UploadFile | None = None,
            volume: float = Form(1, ge=0, le=2), start: float = Form(0),
            end: float | None = Form(None), cuts: str = Form("[]"),
            audio_start: float = Form(0), audio_end: float | None = Form(None)):
    folder = Path(tempfile.mkdtemp(prefix="framista-"))
    try:
        source = save(video, folder, "video", (".mp4", ".mov"), 5120)
        track = save(audio, folder, "audio", (".mp3", ".wav"), 1024) if audio else None
        output = folder / "framista.mp4"
        mode = replace_audio(source, track, volume, output, start, end, cuts, audio_start, audio_end)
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
