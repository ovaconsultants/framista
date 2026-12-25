import React, { useState, useEffect, useRef } from "react";
import { Range, stamp } from "./Timeline";
import { split } from "./music.mjs";
import { Scissors, Trash2, RefreshCw } from "lucide-react";

let serial = 0;
export const newId = () => ++serial;

export function readDuration(file) {
  return new Promise((resolve, reject) => {
    const el = new Audio();
    const src = typeof file === "string" ? file : URL.createObjectURL(file);
    const timeout = setTimeout(() => finish(false), 15000);
    function finish(ok) {
      clearTimeout(timeout);
      const d = el.duration;
      el.onloadedmetadata = el.onerror = null;
      el.removeAttribute("src");
      el.load();
      if (typeof file !== "string") URL.revokeObjectURL(src);
      if (ok && Number.isFinite(d) && d > 0 && d <= 86400) resolve(d);
      else
        reject(
          Error(
            "Unable to read this audio file. Choose a playable MP3 or WAV up to 24 hours.",
          ),
        );
    }
    el.preload = "metadata";
    el.onloadedmetadata = () => finish(true);
    el.onerror = () => finish(false);
    el.src = src;
  });
}

export function usePlayers(tracks) {
  const players = useRef(new Map());
  const context = useRef(null);
  useEffect(() => {
    const map = players.current;
    for (const [id, p] of map) {
      if (tracks.some((c) => c.id === id && c.file === p.file)) continue;
      p.audio.pause();
      p.source?.disconnect();
      p.gain?.disconnect();
      URL.revokeObjectURL(p.audio.src);
      map.delete(id);
    }
    for (const c of tracks)
      if (!map.has(c.id)) {
        const audio = new Audio(URL.createObjectURL(c.file));
        audio.preload = "auto";
        map.set(c.id, { audio, file: c.file });
      }
  }, [tracks]);
  useEffect(
    () => () => {
      for (const p of players.current.values()) {
        p.audio.pause();
        URL.revokeObjectURL(p.audio.src);
      }
      context.current?.close();
    },
    [],
  );
  function activate() {
    if (!players.current.size) return;
    const ctx = (context.current ??= new AudioContext());
    ctx.resume();
    for (const p of players.current.values()) {
      if (p.gain) continue;
      p.source = ctx.createMediaElementSource(p.audio);
      p.gain = ctx.createGain();
      p.source.connect(p.gain).connect(ctx.destination);
    }
  }
  return {
    players,
    activate,
    pause: () => players.current.forEach((p) => p.audio.pause()),
  };
}

// A split creates a new clip but keeps the same File. Share its waveform.
const waves = new WeakMap();
function waveform(file) {
  if (!waves.has(file)) {
    const data = new FormData();
    data.append("audio", file);
    const result = fetch("/api/waveform", { method: "POST", body: data })
      .then((response) => {
        if (!response.ok) throw Error();
        return response.blob();
      })
      .catch((error) => {
        waves.delete(file);
        throw error;
      });
    waves.set(file, result);
  }
  return waves.get(file);
}
export function Wave({ file, style }) {
  const [image, set] = useState(null);
  useEffect(() => {
    let active = true,
      url;
    waveform(file)
      .then((blob) => {
        if (active) set((url = URL.createObjectURL(blob)));
      })
      .catch(() => {
        if (active) set(false);
      });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [file]);
  return image ? (
    <img src={image} style={style} draggable={false} alt="Audio waveform" />
  ) : (
    <small>
      {image === null ? "Loading waveform…" : "Waveform unavailable"}
    </small>
  );
}

function Seconds({ label, value, max, onChange }) {
  return (
    <label>
      {label}
      <input
        key={value}
        type="number"
        min="0"
        max={max}
        step="0.01"
        defaultValue={+value.toFixed(3)}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.target.blur();
        }}
        onBlur={(e) => {
          const n = e.target.valueAsNumber;
          if (Number.isFinite(n)) onChange(Math.max(0, Math.min(max, n)));
          e.target.value = +value.toFixed(3);
        }}
      />
    </label>
  );
}

function Lane({
  clip: c,
  index,
  total,
  position,
  change,
  remove,
  replace,
  divide,
  canSplit,
  busy,
}) {
  const drag = useRef(null);
  const length = c.end - c.start;
  const span = total || Math.max(c.offset + length, c.duration);
  const visible = Math.min(length, span - c.offset);
  const pct = (n) => (100 * n) / span + "%";
  return (
    <article className="lane">
      <div className="line">
        <strong>
          {index + 1}. {c.title}
        </strong>
        <span>
          {stamp(c.offset)} · {stamp(Math.max(0, visible))}
        </span>
      </div>
      <div className="songRail">
        {visible > 0 ? (
          <div
            className="songBlock"
            title="Drag to move audio"
            style={{ left: pct(c.offset), width: pct(visible) }}
            onPointerDown={(e) => {
              if (busy) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              drag.current = {
                x: e.clientX,
                offset: c.offset,
                width: e.currentTarget.parentElement.clientWidth,
              };
            }}
            onPointerMove={(e) => {
              const d = drag.current;
              if (!d || busy) return;
              change({
                offset: Math.max(
                  0,
                  Math.min(
                    span - 0.05,
                    d.offset + ((e.clientX - d.x) * span) / d.width,
                  ),
                ),
              });
            }}
            onLostPointerCapture={() => (drag.current = null)}
          >
            <Wave
              file={c.file}
              style={{
                width: (100 * c.duration) / visible + "%",
                left: (-100 * c.start) / visible + "%",
              }}
            />
          </div>
        ) : (
          <small>Outside video. Reduce the start time.</small>
        )}
        <i style={{ left: pct(position) }} />
      </div>
      <div className="line">
        <button
          disabled={
            !canSplit ||
            position - c.offset < 0.05 ||
            c.offset + length - position < 0.05 ||
            position >= span
          }
          onClick={divide}
        >
          <Scissors size={14} />
          Split at playhead
        </button>
        <button onClick={replace}>
          <RefreshCw size={14} />
          Replace
        </button>
        <button onClick={remove}>
          <Trash2 size={14} />
          Remove
        </button>
      </div>
      <details open={index === 0}>
        <summary>Trim, timing & volume</summary>
        <Range
          title={"Source " + (index + 1)}
          duration={c.duration}
          pair={[c.start, c.end]}
          update={([start, end]) => change({ start, end })}
        />
        <div className="seconds">
          <Seconds
            label="Start on video (s)"
            value={c.offset}
            max={Math.max(0, span - 0.05)}
            onChange={(offset) => change({ offset })}
          />
          <Seconds
            label="Fade in (s)"
            value={c.fadeIn}
            max={length}
            onChange={(fadeIn) => change({ fadeIn })}
          />
          <Seconds
            label="Fade out (s)"
            value={c.fadeOut}
            max={length}
            onChange={(fadeOut) => change({ fadeOut })}
          />
        </div>
        <Level
          label={"Track " + (index + 1) + " volume"}
          value={c.volume}
          max={200}
          change={(volume) => change({ volume })}
        />
      </details>
    </article>
  );
}

function Level({ label, value, max = 100, change }) {
  const percent = Math.round(value * 100);
  return (
    <div className="level">
      <div className="line">
        {label}
        <output>{percent}%</output>
      </div>
      <input
        aria-label={label}
        type="range"
        min="0"
        max={max}
        value={percent}
        style={{ "--gain": (percent / max) * 100 + "%" }}
        onChange={(e) => change(+e.target.value / 100)}
      />
    </div>
  );
}

export function MusicTimeline({
  tracks,
  set,
  original,
  setOriginal,
  position,
  total,
  busy,
  replace,
}) {
  return (
    <fieldset className="timeline soundtrack" disabled={busy}>
      <div className="line">
        <strong>Audio mixer</strong>
        <button onClick={() => setOriginal(original ? 0 : 1)}>
          {original ? "Mute original" : "Restore original"}
        </button>
      </div>
      <Level label="Original audio" value={original} change={setOriginal} />
      {tracks.length > 0 && (
        <small>
          Drag a waveform to move it. Pause the video to split at the playhead.
        </small>
      )}
      {tracks.map((clip, index) => (
        <Lane
          key={clip.id}
          {...{ clip, index, total, position, busy }}
          canSplit={tracks.length < 24}
          change={(patch) =>
            set(tracks.map((c) => (c === clip ? { ...c, ...patch } : c)))
          }
          divide={() =>
            set(
              tracks.flatMap((c) =>
                c === clip ? split(c, position, newId()) : c,
              ),
            )
          }
          remove={() => set(tracks.filter((c) => c !== clip))}
          replace={() => replace(clip.id)}
        />
      ))}
    </fieldset>
  );
}
