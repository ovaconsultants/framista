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

## Audio library

Open **Music Library** to browse 49 public-domain music tracks. Search by title, artist or keyword, then filter by genre, mood and duration. Press **Preview** to listen and **Add to video** to open the song selector when a video is loaded. Drag the waveform to choose the song start, select a duration or fit the video, adjust music and original levels, and preview the mix. **Done** places the excerpt at the beginning of the edited video. **Cancel** leaves the mix unchanged. If you add audio first, the entire song is added directly to the mixer. Seven tracks are bundled, including two Bollywood-style backing tracks. The other 42 are marked Online. Selecting or previewing one fetches its MP3 from Internet Archive and checks the archive checksum in the browser. Use localhost or HTTPS for online tracks. No API keys or manual downloads are needed. See [recording sources and CC0 terms](frontend/stock/CREDITS.md).

Use **Upload** for a single MP3 or WAV (up to 1 GiB per file). **Save to library** keeps a copy for later projects. **Add songs** imports multiple files. **Add folder** imports MP3 and WAV files from a chosen folder. Search saved tracks by title, artist, album, folder or filename. Hindi searches use language tags, Devanagari text and Hindi or Bollywood labels. Press Enter on a single result to choose it. Search covers the local catalog only. Personal tracks are stored in this browser for the current site address. Clearing site data removes them. To supply additional shared tracks, put files you may redistribute in `frontend/music/` before building. They are accessible to everyone using that build. The CC0 review covers the curated recordings only.

### Mixing

- Adding the first track mutes the video sound. Restore it or adjust its level in **Audio mixer**. Overlapping loud tracks can clip, so reduce levels as needed.
- Drag each waveform to position the clip on the edited video clock. In **Trim, timing & volume**, adjust the source range, video start, fades in seconds, and volume. Click the filmstrip and use **Split at playhead** to make independent clips. Replace keeps the clip's position and volume.
- Up to 12 music inputs and 24 clips can be mixed. Music stays at its edited timeline position when you cut video. Export stops at the video endpoint and applies fade-out to the audible portion. Video undo and redo affect video edits only.
- Waveforms are generated on the local FastAPI server. The browser sends selected audio for waveform processing and again for final export.

## Edit a clip

1. Choose an MP4 or MOV up to 5 GiB. Leave audio empty to keep the original sound, or add an MP3 or WAV up to 1 GiB to replace all original sound, including speech.
2. Click or scrub the filmstrip to seek. Pause and use **Set start** and **Set end**, drag the purple handles, or type times in seconds. **Preview selection** plays just the highlighted range.
3. **Trim** keeps the selection. **Cut** removes it and joins the remaining clips. Repeat on the updated timeline (up to 32 internal cuts). Use **Undo** and **Redo** or Ctrl+Z and Ctrl+Shift+Z. Only applied video edits are exported.
4. Choose the replacement audio range and volume if needed. Play the timeline to hear the edit. Replacement music plays continuously across cuts. Short tracks end in silence and long tracks are trimmed. Timeline controls require browser-readable metadata. Some MOV codecs only play after export.
5. Optionally choose **Video compression**. Balanced limits the long edge to 1920 pixels and Small file to 1280 pixels. Both lower audio bitrate and preserve aspect ratio. Leave compression off for the original resolution. You can compress a video without editing it.
6. Select **Export MP4**, review the result, then **Download MP4** or go **Back to editing**. Save before changing settings or resetting.

## Implementation

- frontend/src.jsx handles file selection, playback, volume and download. Run `npm run build` in frontend to produce dist. A deployed frontend needs a reverse proxy for /api.
- backend/main.py accepts multipart POST /api/replace with video, audio and volume (0–2, default 1). It checks extensions and sizes, isolates each request in a temporary directory and removes it after the response.
- backend/media.py probes media, mixes original and added audio with FFmpeg, and exports stereo AAC in MP4. It attempts stream copy for untrimmed common 8-bit 4:2:0 H.264 sources and otherwise encodes H.264 for browser playback.
- For future AI features, add an audio processor in backend that takes a source path and writes a new track into the request folder. Pass that track into replace_audio. For slow models use a job queue and status endpoint.

Designed for trusted local use. Server size checks happen after multipart parsing. Before public deployment enforce body limits upstream, isolate media workers and limit concurrent jobs.

## Timeline tests

Run `node --test frontend/clips.test.mjs frontend/music.test.mjs` from the project root.

## Integration test

With FFmpeg and ffprobe on PATH, run in backend:

```powershell
.\.venv\Scripts\python.exe -m pip install httpx
.\.venv\Scripts\python.exe -m unittest -v
```

The test generates synthetic clips and checks both export paths, output codecs, duration, gain, silence padding and invalid requests.

## Optional Jamendo search

Register this application with [Jamendo](https://devportal.jamendo.com/) and review [API terms](https://devportal.jamendo.com/api_terms_of_use). Free API access is for noncommercial use. Contact Jamendo for commercial use. Open `backend/config.ini` (copy `backend/config.example.ini` if missing). Paste your ID after the equals sign without quotes.

```ini
[jamendo]
client_id = your-registered-client-id
```

Save the file and run `npm start` from the project root, or reopen the Jamendo tab if the app is already running. Git ignores the local config. An existing `JAMENDO_CLIENT_ID` environment variable takes precedence.

The Jamendo tab sends an explicit search through FastAPI. It displays titles, artists, durations, license links when available, and Jamendo track pages. It does not import provider audio. To preview or edit an authorized local file, select **Use my copy**. Check synchronization and attribution requirements for your specific project. The app cannot verify your rights to an uploaded recording.
