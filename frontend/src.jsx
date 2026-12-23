import React, { useState, useEffect } from "react";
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
  const limit = video ? 500 : 100;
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
  function change(set, value) {
    set(value);
    R(null);
    E("");
  }
  async function processVideo() {
    B(true);
    E("");
    const body = new FormData();
    body.append("video", video);
    body.append("audio", audio);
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
            <h1>Replace audio</h1>
            <p>Give your video a new soundtrack.</p>
          </div>
          <button
            disabled={busy}
            onClick={() => {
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
                {result ? "Exported" : video ? "Original" : "No video"}
              </small>
            </h2>
            <div className="screen">
              {preview ? (
                <video
                  key={preview}
                  controls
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
                  ? "This preview plays the original audio until you export."
                  : "Upload a video to preview it here."}
            </div>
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
                aria-label="Original replacement track"
                controls
                src={sound}
              />
            )}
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
            {error && <p role="alert">{error}</p>}
            {result ? (
              <a className="primary" href={preview} download="framista.mp4">
                <Download size={18} />
                Download MP4
              </a>
            ) : (
              <button
                className="primary"
                disabled={!video || !audio || busy}
                onClick={processVideo}
              >
                {busy ? (
                  <>
                    <LoaderCircle className="spin" />
                    Processing…
                  </>
                ) : (
                  <>
                    Replace audio <ArrowRight size={18} />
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
            Click or drop a video and a replacement track into the upload boxes.
          </li>
          <li>
            Set the volume. 100% keeps the track’s level. Boosting can cause
            distortion.
          </li>
          <li>
            Choose Replace audio. Short tracks end in silence and longer tracks
            are trimmed. All original sound is removed.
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
