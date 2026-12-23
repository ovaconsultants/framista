# Framista

A local React and FastAPI video editor. Version 1 replaces **all** sound, including speech. It uses FFmpeg. No AI model runs in this version.

## Start on Windows (PowerShell)

Install Python 3.12, Node.js 22.12+ with npm, and FFmpeg with ffprobe, AAC and libx264. For example, on a fresh machine with Windows Package Manager run:

```powershell
winget install -e --id Python.Python.3.12
winget install -e --id OpenJS.NodeJS.LTS
winget install -e --id Gyan.FFmpeg
```

Reopen PowerShell and verify with `python --version`, `node -v`, `ffmpeg -version` and `ffprobe -version`. Open two terminals in the project root.

1. In terminal one, set up and run the API.

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn main:app --reload --host 127.0.0.1 --port 8000
```

2. In terminal two, start the web app.

```powershell
cd frontend
npm.cmd ci
npm.cmd run dev
```

3. Open http://localhost:5173 or the URL printed by Vite. Vite forwards /api to localhost port 8000. Interactive API docs are at http://127.0.0.1:8000/docs. Stop each process with Ctrl+C.

On macOS/Linux use `python3`, `.venv/bin/python` and `npm` in place of `python`, `.\.venv\Scripts\python.exe` and `npm.cmd`.

## Edit a clip

Choose or drag in an MP4 or MOV (up to 500 MiB) and MP3 or WAV (up to 100 MiB). The source previews play each file independently. Some MOV codecs only play after export. Set the level from 0 to 200% (100% is unchanged). Click **Replace audio**, play the exported preview and select **Download MP4**. Save before changing inputs or resetting. Short tracks get silence at the end. Long tracks are trimmed.

## Implementation

- frontend/src.jsx handles file selection, playback, volume and download. Run `npm run build` in frontend to produce dist. A deployed frontend needs a reverse proxy for /api.
- backend/main.py accepts multipart POST /api/replace with video, audio and volume (0–2, default 1). It checks extensions and sizes, isolates each request in a temporary directory and removes it after the response.
- backend/media.py probes media, maps only the video and replacement audio, and exports stereo AAC in MP4. It attempts stream copy for common 8-bit 4:2:0 H.264 sources and otherwise encodes H.264 for browser playback.
- For future AI features, add an audio processor in backend that takes a source path and writes a new track into the request folder. Pass that track into replace_audio. For slow models use a job queue and status endpoint.

Designed for trusted local use. Server size checks happen after multipart parsing. Before public deployment enforce body limits upstream, isolate media workers and limit concurrent jobs.

## Integration test

With FFmpeg and ffprobe on PATH, run in backend:

```powershell
.\.venv\Scripts\python.exe -m pip install httpx
.\.venv\Scripts\python.exe -m unittest -v
```

The test generates synthetic clips and checks both export paths, output codecs, duration, gain, silence padding and invalid requests.
