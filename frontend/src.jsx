import { lengthOf, sourceAt, exportRanges } from "./clips.mjs";
import Timeline from "./Timeline";
import React, { useRef, useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  Clapperboard,
  Film,
  Music2,
  Volume2,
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
  const [video, V] = useState(null),
    [audio, A] = useState(null),
    [volume, G] = useState(100);
  const [result, R] = useState(null),
    [busy, B] = useState(false),
    [error, E] = useState("");
  const preview = useUrl(result || video),
    sound = useUrl(audio);
  const [edit, setEdit] = useState({});
  const [playing, setPlaying] = useState(false);
  const player = useRef(null),
    track = useRef(null),
    frame = useRef(null);
  const mixer = useRef(null);
  const [position, setPosition] = useState(0);
  const clips = edit.clips || (edit.video ? [edit.video] : []);
  const total = lengthOf(clips);
  function seek(time, next = clips) {
    stop();
    setPosition(time);
    if (player.current && next.length)
      player.current.currentTime = sourceAt(next, time);
  }
  function stop() {
    cancelAnimationFrame(frame.current?.id);
    frame.current = null;
    player.current?.pause();
    track.current?.pause();
    if (player.current) player.current.muted = false;
    setPlaying(false);
  }
  function metadata(kind, duration) {
    if (!Number.isFinite(duration) || duration <= 0) return;
    const key = kind === "video" ? "vd" : "ad";
    setEdit((old) =>
      old[key] ? old : { ...old, [key]: duration, [kind]: [0, duration] },
    );
  }
  function update(patch, time, isAudio = false) {
    stop();
    setEdit((old) => ({ ...old, ...patch }));
    if (time == null) return;
    if (isAudio) {
      if (track.current) track.current.currentTime = time;
    } else seek(time, patch.clips || clips);
  }
  function previewEdits(range) {
    if (playing && !range) return stop();
    if (!clips.length || busy || (audio && !edit.audio)) return;
    stop();
    E("");
    const v = player.current,
      a = track.current;
    const [start, end] = range || [
      position >= total - 0.001 ? 0 : position,
      total,
    ];
    const [from, to] = edit.audio || [0, 0];
    const spans = clips.map(([left, right], i) => ({
      left,
      right,
      offset: lengthOf(clips.slice(0, i)),
    }));
    let index = spans.findLastIndex((span) => span.offset <= start);
    v.currentTime = sourceAt(clips, start);
    v.muted = !!a;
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
        a?.pause();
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
        a?.pause();
        v.currentTime = spans[++index].left;
        schedule();
        return;
      }
      setPosition(time);
      if (a) {
        const target = from + time;
        if (target >= to || v.readyState < 3) a.pause();
        else {
          if (Math.abs(a.currentTime - target) > 0.055) a.currentTime = target;
          if (a.paused && !a.ended) a.play().catch(failed);
        }
      }
      schedule();
    }
    schedule();
    v.play().catch(failed);
    if (a && from + start < to) {
      if (!mixer.current) {
        const context = new AudioContext();
        const gain = context.createGain();
        gain.connect(context.destination);
        mixer.current = { context, gain };
      }
      const mix = mixer.current;
      if (mix.element !== a) {
        mix.source?.disconnect();
        mix.element = a;
        mix.source = mix.context.createMediaElementSource(a);
        mix.source.connect(mix.gain);
      }
      mix.context.resume();
      mix.gain.gain.value = volume / 100;
      a.currentTime = from + start;
      a.play().catch((e) => {
        if (e.name !== "AbortError") failed();
      });
    }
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
    if (set === A) setEdit((old) => ({ ...old, ad: null, audio: null }));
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
    if (audio) body.append("audio", audio);
    if (clips.length) {
      const { start, end, cuts } = exportRanges(clips);
      body.append("start", start);
      if (end !== edit.vd) body.append("end", end);
      body.append("cuts", JSON.stringify(cuts));
    }
    if (audio && edit.audio) {
      body.append("audio_start", edit.audio[0]);
      if (edit.audio[1] !== edit.ad) body.append("audio_end", edit.audio[1]);
    }
    body.append("volume", volume / 100);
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
            <h1>Trim & replace audio</h1>
            <p>Cut your video and choose its soundtrack.</p>
          </div>
          <button
            disabled={busy}
            onClick={() => {
              setPosition(0);
              setEdit({});
              V(null);
              A(null);
              change(G, 100);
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
                  onClick={() => !result && edit.video && previewEdits()}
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
            <div className="note">
              <Info size={17} />
              {result
                ? "Preview the finished MP4 here before downloading."
                : video
                  ? "Drag the handles, then apply Trim or Cut before exporting."
                  : "Upload a video to preview it here."}
            </div>
            {result ? (
              <button onClick={() => change(R, null)}>Back to editing</button>
            ) : (
              (edit.video || edit.audio) && (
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
                  canPreview={edit.video && (!audio || edit.audio)}
                />
              )
            )}
          </section>
          <fieldset disabled={busy}>
            <h2>
              <AudioLines />
              Audio replacement
            </h2>
            <Upload
              kind="video"
              file={video}
              change={(v) => change(V, v)}
              error={E}
            />
            <Upload
              kind="audio"
              file={audio}
              change={(a) => change(A, a)}
              error={E}
            />
            {sound && (
              <audio
                ref={track}
                onLoadedMetadata={(e) => metadata("audio", e.target.duration)}
                aria-label="Replacement track"
                controls={!playing}
                src={sound}
              />
            )}
            {audio && (
              <>
                <div className="volume">
                  <label htmlFor="gain">
                    <Volume2 size={18} />
                    Audio volume
                  </label>
                  <output>{volume}%</output>
                </div>
                <input
                  id="gain"
                  type="range"
                  min="0"
                  max="200"
                  value={volume}
                  style={{ "--gain": volume / 2 + "%" }}
                  onChange={(e) => change(G, +e.target.value)}
                />
                <div className="ticks">
                  <span>0%</span>
                  <span>100%</span>
                  <span>200%</span>
                </div>
                <p className="warning">
                  This replaces all original audio, including dialogue.
                </p>
              </>
            )}
            {!audio && (
              <p className="warning">
                Leave audio empty to keep the original sound.
              </p>
            )}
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
            Upload a video. Add a replacement track only if you want to change
            the sound.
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
