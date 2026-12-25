import SoundPicker from "./SoundPicker";
import {
  MusicTimeline,
  usePlayers,
  newId,
  readDuration,
} from "./MusicTimeline";
import { syncPlayers, appendMix } from "./music.mjs";
import AudioPicker from "./AudioPicker";
import { lengthOf, sourceAt, exportRanges } from "./clips.mjs";
import Timeline from "./Timeline";
import React, { useRef, useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  Clapperboard,
  Film,
  Music2,
  RotateCcw,
  CircleHelp,
  X,
  Download,
  ArrowRight,
  MonitorPlay,
  Plus,
  Info,
  LoaderCircle,
  AudioLines,
  Play,
} from "lucide-react";
import "./style.css";

function useUrl(file) {
  const [url, set] = useState("");
  useEffect(() => {
    const next = file ? URL.createObjectURL(file) : "";
    set(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url;
}

function Upload({ kind, file, change, error }) {
  const video = kind === "video";
  const types = video ? [".mp4", ".mov"] : [".mp3", ".wav"];
  const limit = video ? 5120 : 1024;
  const Icon = video ? Film : Music2;
  function choose(f) {
    if (!f) return;
    if (
      !types.some((t) => f.name.toLowerCase().endsWith(t)) ||
      !f.size ||
      f.size > limit * 1024 ** 2
    )
      return error(
        "Choose a nonempty " +
          types.join(" or ") +
          " file up to " +
          limit +
          " MiB.",
      );
    change(f);
  }
  return (
    <div
      className={"drop " + kind}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (!document.getElementById(kind).disabled)
          choose(e.dataTransfer.files[0]);
      }}
    >
      <label>
        <input
          type="file"
          id={kind}
          accept={types.join(",")}
          onChange={(e) => {
            choose(e.target.files[0]);
            e.target.value = "";
          }}
        />
        <span className="tile">
          <Icon size={22} />
        </span>
        <span className="name">
          <strong>{file?.name || "Upload " + kind}</strong>
          <small>
            {file
              ? (file.size / 1024 ** 2).toFixed(2) + " MiB · Click to change"
              : (video ? "MP4, MOV" : "MP3, WAV") +
                " · Up to " +
                limit +
                " MiB"}
          </small>
        </span>
        {!file && <Plus size={19} />}
      </label>
      {file && (
        <button aria-label={"Remove " + kind} onClick={() => change(null)}>
          <X size={18} />
        </button>
      )}
    </div>
  );
}

function App() {
  const [video, V] = useState(null);
  const [tracks, setTracks] = useState([]);
  const [original, setOriginal] = useState(1);
  const [replace, setReplace] = useState(null);
  const [loading, setLoading] = useState(false);
  const [lastFile, remember] = useState(null);
  const [draft, setDraft] = useState(null);
  const withSong = (clip) =>
    replace
      ? tracks.map((c) => (c.id === replace ? clip : c))
      : [...tracks, clip];
  const audible = draft ? withSong(draft.clip) : tracks;
  const originalLevel = draft?.original ?? original;
  const { players, activate, pause } = usePlayers(audible);
  function editSong(next) {
    seek(next.clip.offset);
    setDraft(next);
  }
  function playSong() {
    if (playing) return stop();
    const { offset, start, end } = draft.clip;
    const until = offset + (end - start);
    const resume = position >= offset && position < until - 0.01;
    previewEdits([resume ? position : offset, until]);
  }
  function finishSong(save) {
    seek(save ? draft.clip.offset : draft.previous);
    if (save) {
      setTracks(audible);
      setOriginal(draft.original);
      setReplace(null);
    }
    setDraft(null);
  }
  async function addMusic(file, title, artist) {
    if (!file) return;
    stop();
    setLoading(true);
    E("");
    try {
      const duration = await readDuration(file);
      const old = tracks.find((c) => c.id === replace);
      const clip = {
        id: newId(),
        file,
        title: title || file.name,
        artist,
        duration,
        start: 0,
        end: duration,
        offset: old?.offset || 0,
        volume: old?.volume ?? 1,
        fadeIn: 0,
        fadeOut: 0,
      };
      const next = old
        ? tracks.map((c) => (c === old ? clip : c))
        : [...tracks, clip];
      if (next.length > 24 || new Set(next.map((c) => c.file)).size > 12)
        throw Error("Use up to 12 audio sources and 24 clips.");
      if (total > 0 && !result) {
        if (clip.offset >= total) clip.offset = 0;
        clip.end = Math.min(duration, total - clip.offset);
        editSong({
          clip,
          previous: position,
          original: tracks.length ? original : 0,
        });
        if (!title) remember(file);
        return;
      }
      if (!tracks.length) setOriginal(0);
      change(setTracks, next);
      setReplace(null);
      if (!title) remember(file);
    } catch (e) {
      E(e.message);
    } finally {
      setLoading(false);
    }
  }
  function editTracks(next) {
    if (!next.length) setOriginal(1);
    if (!next.some((c) => c.id === replace)) setReplace(null);
    change(setTracks, next);
  }
  const [compression, setCompression] = useState("off");
  const [result, R] = useState(null),
    [busy, B] = useState(false),
    [error, E] = useState("");
  const preview = useUrl(result || video);
  const [edit, setEdit] = useState({});
  const [playing, setPlaying] = useState(false);
  const player = useRef(null),
    frame = useRef(null);

  const [position, setPosition] = useState(0);
  const clips = edit.clips || (edit.video ? [edit.video] : []);
  const total = lengthOf(clips);
  function seek(time, next = clips) {
    stop();
    setPosition(time);
    syncPlayers(players.current, audible, time, lengthOf(next), false);
    if (player.current && next.length)
      player.current.currentTime = sourceAt(next, time);
  }
  function stop() {
    cancelAnimationFrame(frame.current?.id);
    frame.current = null;
    player.current?.pause();
    pause();
    if (player.current) {
      player.current.muted = false;
      player.current.volume = 1;
    }
    setPlaying(false);
  }
  function metadata(kind, duration) {
    if (!Number.isFinite(duration) || duration <= 0) return;
    const key = kind === "video" ? "vd" : "ad";
    setEdit((old) =>
      old[key] ? old : { ...old, [key]: duration, [kind]: [0, duration] },
    );
  }
  function update(patch, time) {
    stop();
    setEdit((old) => ({ ...old, ...patch }));
    if (time != null) seek(time, patch.clips || clips);
  }
  function previewEdits(range) {
    if (playing && !range) return stop();
    if (!clips.length || busy || loading) return;
    stop();
    E("");
    const v = player.current;
    activate();
    v.volume = originalLevel;
    const [start, end] = range || [
      position >= total - 0.001 ? 0 : position,
      total,
    ];

    const spans = clips.map(([left, right], i) => ({
      left,
      right,
      offset: lengthOf(clips.slice(0, i)),
    }));
    let index = spans.findLastIndex((span) => span.offset <= start);
    v.currentTime = sourceAt(clips, start);
    v.muted = originalLevel === 0;
    setPosition(start);
    setPlaying(true);
    const session = () => frame.current?.tick === tick;
    function failed(e) {
      if (session() && e.name !== "AbortError") {
        stop();
        E("Preview unavailable. Check the source files or try exporting.");
      }
    }
    function schedule() {
      frame.current = { tick, id: requestAnimationFrame(tick) };
    }
    function tick() {
      if (!session()) return;
      const { left, right, offset } = spans[index];
      const time = offset + Math.max(0, v.currentTime - left);
      if (v.seeking) {
        pause();
        schedule();
        return;
      }
      if (
        time >= end ||
        v.ended ||
        (v.currentTime >= right && index === spans.length - 1)
      ) {
        seek(end);
        return;
      }
      if (v.currentTime >= right) {
        pause();
        v.currentTime = spans[++index].left;
        schedule();
        return;
      }
      setPosition(time);
      syncPlayers(
        players.current,
        audible,
        time,
        total,
        v.readyState >= 3,
        failed,
      );
      schedule();
    }
    schedule();
    v.play().catch(failed);
    syncPlayers(players.current, audible, start, total, true, failed);
  }
  function change(set, value) {
    stop();
    if (set === V || set === R) setPosition(0);
    if (set === V)
      setEdit((old) => ({
        ...old,
        vd: null,
        video: null,
        clips: null,
        selection: null,
        past: [],
        future: [],
      }));

    set(value);
    R(null);
    E("");
  }
  async function processVideo() {
    stop();
    B(true);
    E("");
    const body = new FormData();
    body.append("video", video);
    appendMix(body, tracks, original);
    if (clips.length) {
      const { start, end, cuts } = exportRanges(clips);
      body.append("start", start);
      if (end !== edit.vd) body.append("end", end);
      body.append("cuts", JSON.stringify(cuts));
    }
    body.append("compression", compression);

    try {
      const response = await fetch("/api/replace", { method: "POST", body });
      if (
        !response.ok ||
        !response.headers.get("content-type")?.includes("video/mp4")
      ) {
        const detail = (await response.json().catch(() => ({}))).detail;
        throw Error(
          typeof detail === "string"
            ? detail
            : "Export failed. Check the files and FastAPI server.",
        );
      }
      R(await response.blob());
    } catch (e) {
      E(
        e instanceof TypeError
          ? "Cannot reach the editor server. Check that FastAPI is running."
          : e.message,
      );
    } finally {
      B(false);
    }
  }
  return (
    <>
      <header>
        <nav>
          <b>
            <span className="logo">
              <Clapperboard size={23} />
            </span>
            Framista
          </b>
          <button onClick={() => document.querySelector("dialog").showModal()}>
            <CircleHelp size={17} />
            How it works
          </button>
        </nav>
      </header>
      <main>
        <div className="intro">
          <div>
            <h1>Video editor</h1>
            <p>Cut your video and choose its soundtrack.</p>
          </div>
          <button
            disabled={busy || loading}
            onClick={() => {
              setPosition(0);
              setEdit({});
              V(null);
              setDraft(null);
              setTracks([]);
              setOriginal(1);
              setReplace(null);
              remember(null);
              setCompression("off");
              change(R, null);
            }}
          >
            <RotateCcw size={16} />
            Reset
          </button>
        </div>
        <div className="grid">
          <section>
            <h2>
              <MonitorPlay />
              Video preview{" "}
              <small className="badge">
                {result
                  ? "Exported"
                  : edit.clips
                    ? "Edited"
                    : video
                      ? "Original"
                      : "No video"}
              </small>
            </h2>
            <div className="screen">
              {preview ? (
                <video
                  key={preview}
                  ref={player}
                  onLoadedMetadata={(e) =>
                    !result && metadata("video", e.target.duration)
                  }
                  controls={!!result || !edit.video}
                  onClick={() =>
                    !result &&
                    edit.video &&
                    (draft ? playSong() : previewEdits())
                  }
                  playsInline
                  src={preview}
                  onError={() =>
                    E(
                      "Preview unavailable in this browser. " +
                        (result
                          ? "Download the MP4 to play locally."
                          : "You can still try exporting."),
                    )
                  }
                />
              ) : (
                <button
                  className="empty"
                  aria-label="Choose a video to preview"
                  onClick={() => document.getElementById("video").click()}
                >
                  <span>
                    <Play fill="white" size={27} />
                  </span>
                </button>
              )}
            </div>
            {draft ? (
              <SoundPicker
                draft={draft}
                total={total}
                position={position}
                playing={playing}
                play={playSong}
                update={editSong}
                finish={finishSong}
              />
            ) : (
              <>
                <div className="note">
                  <Info size={17} />
                  {result
                    ? "Preview the finished MP4 here before downloading."
                    : video
                      ? "Drag the handles, then apply Trim or Cut before exporting."
                      : "Upload a video to preview it here."}
                </div>
                {result ? (
                  <button onClick={() => change(R, null)}>
                    Back to editing
                  </button>
                ) : (
                  edit.video && (
                    <Timeline
                      edit={edit}
                      busy={busy}
                      update={update}
                      playing={playing}
                      toggle={previewEdits}
                      clips={clips}
                      position={position}
                      seek={seek}
                      src={preview}
                      canPreview={!loading}
                    />
                  )
                )}
                {!result && (video || tracks.length > 0) && (
                  <MusicTimeline
                    tracks={tracks}
                    set={editTracks}
                    position={position}
                    total={total}
                    busy={busy || loading}
                    original={original}
                    setOriginal={(v) => change(setOriginal, v)}
                    replace={(id) => {
                      stop();
                      setReplace(id);
                    }}
                  />
                )}
              </>
            )}
          </section>
          <fieldset disabled={busy || loading || !!draft}>
            <h2>
              <AudioLines />
              Media & music
            </h2>
            <Upload
              kind="video"
              file={video}
              change={(v) => change(V, v)}
              error={E}
            />
            <AudioPicker
              choose={addMusic}
              playing={playing}
              stop={stop}
              busy={busy}
              replace={replace}
              cancel={() => setReplace(null)}
              lastFile={lastFile}
            >
              <Upload kind="audio" file={null} change={addMusic} error={E} />
            </AudioPicker>
            {loading && <p role="status">Reading audio...</p>}
            {tracks.length > 0 && (
              <p className="warning">
                {tracks.length} music {tracks.length === 1 ? "clip" : "clips"} |
                Original audio{" "}
                {original ? Math.round(original * 100) + "%" : "muted"}
              </p>
            )}
            <div className="compression">
              <label htmlFor="compression">Video compression</label>
              <select
                id="compression"
                value={compression}
                onChange={(e) => change(setCompression, e.target.value)}
              >
                <option value="off">Off (original resolution)</option>
                <option value="balanced">Balanced (up to 1080p)</option>
                <option value="small">Small file (up to 720p)</option>
              </select>
              {result ? (
                <p role="status">
                  {(video.size / 1024 ** 2).toFixed(2)} MiB uploaded /{" "}
                  {(result.size / 1024 ** 2).toFixed(2)} MiB exported
                  <br />
                  {result.size === video.size
                    ? "Same file size"
                    : Math.abs(100 * (1 - result.size / video.size)).toFixed(
                        1,
                      ) +
                      "% " +
                      (result.size < video.size ? "smaller" : "larger") +
                      " than the uploaded video"}
                </p>
              ) : (
                <p>
                  {compression === "off"
                    ? "Choose Balanced or Small file to reduce export size."
                    : "Re-encodes video and audio. Some detail may be lost. Savings depend on the source."}
                </p>
              )}
            </div>
            {error && <p role="alert">{error}</p>}
            {result ? (
              <a className="primary" href={preview} download="framista.mp4">
                <Download size={18} />
                Download MP4
              </a>
            ) : (
              <button
                className="primary"
                disabled={!video || busy}
                onClick={processVideo}
              >
                {busy ? (
                  <>
                    <LoaderCircle className="spin" />
                    Processing…
                  </>
                ) : (
                  <>
                    Export MP4 <ArrowRight size={18} />
                  </>
                )}
              </button>
            )}
          </fieldset>
        </div>
      </main>
      <dialog>
        <form method="dialog">
          <button aria-label="Close">
            <X />
          </button>
        </form>
        <h2>How it works</h2>
        <ol>
          <li>
            Upload a video. To replace its sound, upload audio or open Library,
            preview a track and select Add to video. Slide the waveform to
            select a section, preview it with your video, then choose Done. The
            first song mutes the original audio. Restore it from the mixer.
          </li>
          <li>
            Click the filmstrip to seek. Drag the handles or enter seconds and
            preview the selection. Trim keeps the selection. Cut removes it.
            Undo and Redo restore previous edits.
          </li>
          <li>
            Set the volume. 100% keeps the track’s level. Boosting can cause
            distortion.
          </li>
          <li>
            Choose Export MP4. Short tracks end in silence and longer tracks are
            trimmed. Replacement audio plays continuously across cuts.
          </li>
          <li>
            Play the result and download your MP4 before resetting or changing
            settings.
          </li>
        </ol>
      </dialog>
    </>
  );
}
createRoot(document.getElementById("root")).render(<App />);
