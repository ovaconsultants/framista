# Framista

A local React and FastAPI video editor for trimming clips, removing sections and replacing audio with FFmpeg.

## Start on Windows (PowerShell)

Install Python 3.12, Node.js 22.12+ with npm, and FFmpeg with ffprobe, AAC and libx264. For example, on a fresh machine with Windows Package Manager run:

```powershell
winget install -e --id Python.Python.3.12
winget install -e --id OpenJS.NodeJS.LTS
winget install -e --id Gyan.FFmpeg
```

Reopen PowerShell and run the one-time setup from the project root.

```powershell
npm ci
npm --prefix frontend ci
python -m venv backend\.venv
.\backend\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
```

To start both servers, run this command from the project root.

```powershell
npm start
```

Open http://localhost:5173 or the URL printed by Vite. Vite forwards /api to http://127.0.0.1:8000. Interactive API docs are at http://127.0.0.1:8000/docs. Press Ctrl+C to stop both servers.

## Edit a clip

1. Choose an MP4 or MOV up to 5 GiB. Leave audio empty to keep the original sound, or add an MP3 or WAV up to 1 GiB to replace all original sound, including speech.
2. Click or scrub the filmstrip to seek. Pause and use **Set start** and **Set end**, drag the purple handles, or type times in seconds. **Preview selection** plays just the highlighted range.
3. **Trim** keeps the selection. **Cut** removes it and joins the remaining clips. Repeat on the updated timeline (up to 32 internal cuts). Use **Undo** and **Redo** or Ctrl+Z and Ctrl+Shift+Z. Only applied video edits are exported.
4. Choose the replacement audio range and volume if needed. Play the timeline to hear the edit. Replacement music plays continuously across cuts. Short tracks end in silence and long tracks are trimmed. Timeline controls require browser-readable metadata. Some MOV codecs only play after export.
5. Select **Export MP4**, review the result, then **Download MP4** or go **Back to editing**. Save before changing settings or resetting.

## Implementation

- frontend/src.jsx handles file selection, playback, volume and download. Run `npm run build` in frontend to produce dist. A deployed frontend needs a reverse proxy for /api.
- backend/main.py accepts multipart POST /api/replace with video, audio and volume (0–2, default 1). It checks extensions and sizes, isolates each request in a temporary directory and removes it after the response.
- backend/media.py probes media, maps only the video and optional replacement audio, and exports stereo AAC in MP4. It attempts stream copy for untrimmed common 8-bit 4:2:0 H.264 sources and otherwise encodes H.264 for browser playback.
- For future AI features, add an audio processor in backend that takes a source path and writes a new track into the request folder. Pass that track into replace_audio. For slow models use a job queue and status endpoint.

Designed for trusted local use. Server size checks happen after multipart parsing. Before public deployment enforce body limits upstream, isolate media workers and limit concurrent jobs.

## Timeline tests

Run `node --test frontend/clips.test.mjs` from the project root.

## Integration test

With FFmpeg and ffprobe on PATH, run in backend:

```powershell
.\.venv\Scripts\python.exe -m pip install httpx
.\.venv\Scripts\python.exe -m unittest -v
```

The test generates synthetic clips and checks both export paths, output codecs, duration, gain, silence padding and invalid requests.
