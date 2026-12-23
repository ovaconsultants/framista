import React, { useEffect, useRef } from "react";
import {
  Scissors,
  Play,
  Pause,
  Undo2,
  Redo2,
  Crop,
  Fullscreen,
} from "lucide-react";

export function stamp(t) {
  const n = Math.round(t * 100);
  return (
    Math.floor(n / 6000) + ":" + ((n % 6000) / 100).toFixed(2).padStart(5, "0")
  );
}

function Range({ title, duration, pair, min = 0, max = duration, update }) {
  const pct = (t) => (100 * t) / duration + "%";
  const gap = Math.min(0.05, max - min, pair[1] - pair[0]);
  function set(i, value) {
    const next = [...pair];
    next[i] = i
      ? Math.min(max, Math.max(pair[0] + gap, value))
      : Math.max(min, Math.min(pair[1] - gap, value));
    update(next, next[i]);
  }
  return (
    <div className="rangeRow">
      <div className="line">
        <strong>{title}</strong>
        <span>
          {stamp(pair[0])} – {stamp(pair[1])}
        </span>
      </div>
      <div className="rail">
        <i style={{ left: pct(pair[0]), right: pct(duration - pair[1]) }} />
        {pair.map((v, i) => (
          <input
            key={i}
            type="range"
            min={0}
            max={duration}
            step="any"
            aria-label={title + (i ? " end" : " start")}
            aria-valuetext={stamp(v)}
            value={v}
            onChange={(e) => set(i, +e.target.value)}
          />
        ))}
      </div>
      <div className="line">
        {pair.map((v, i) => (
          <label key={i}>
            {i ? "End" : "Start"}
            <input
              type="number"
              min={min}
              max={max}
              step="0.01"
              key={v}
              aria-label={title + (i ? " end seconds" : " start seconds")}
              defaultValue={+v.toFixed(3)}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.target.blur();
              }}
              onBlur={(e) => {
                if (e.target.value && +e.target.value !== +v.toFixed(3))
                  set(i, +e.target.value);
                e.target.value = +v.toFixed(3);
              }}
            />
            s
          </label>
        ))}
      </div>
    </div>
  );
}

import { editClips, lengthOf, sourceAt } from "./clips.mjs";

function Filmstrip({ src, clips, total }) {
  const canvas = useRef(null);
  const key = JSON.stringify(clips);
  useEffect(() => {
    const ctx = canvas.current.getContext("2d");
    const video = document.createElement("video");
    video.muted = true;
    video.preload = "metadata";
    const segments = JSON.parse(key);
    let i = 0;
    ctx.clearRect(0, 0, 1280, 90);
    function next() {
      video.currentTime = sourceAt(segments, (total * (i + 0.5)) / 10);
    }
    video.onloadedmetadata = next;
    video.onseeked = () => {
      const scale = Math.max(128 / video.videoWidth, 90 / video.videoHeight);
      const w = 128 / scale,
        h = 90 / scale;
      ctx.drawImage(
        video,
        (video.videoWidth - w) / 2,
        (video.videoHeight - h) / 2,
        w,
        h,
        i * 128,
        0,
        128,
        90,
      );
      if (++i < 10) next();
    };
    video.src = src;
    return () => {
      video.onseeked = video.onloadedmetadata = null;
      video.removeAttribute("src");
      video.load();
    };
  }, [src, key, total]);
  return <canvas ref={canvas} width="1280" height="90" aria-hidden="true" />;
}

function Editor({
  edit,
  clips,
  position,
  update,
  toggle,
  playing,
  canPreview,
  seek,
  src,
  busy,
}) {
  const total = lengthOf(clips);
  const selection = edit.selection || [0, total];
  const [start, end] = selection;
  const full = start === 0 && end === total;
  const pct = (t) => (100 * t) / total + "%";
  const { past = [], future = [] } = edit;
  const snapshot = { clips, selection, position };
  const drag = useRef(null);
  const cut = editClips(clips, selection, "cut");
  const gap = Math.min(0.05, total);
  function mark(i, value) {
    const next = [start, end];
    next[i] = i
      ? Math.min(total, Math.max(start + gap, value))
      : Math.max(0, Math.min(end - gap, value));
    update({ selection: next }, next[i]);
  }
  function apply(action) {
    const next = action === "trim" ? editClips(clips, selection, action) : cut;
    const t = action === "trim" ? 0 : Math.min(start, lengthOf(next));
    update(
      { clips: next, selection: null, past: [...past, snapshot], future: [] },
      t,
    );
  }
  function restore(undo) {
    const next = (undo ? past : future).at(-1);
    if (!next) return;
    update(
      {
        clips: next.clips,
        selection: next.selection,
        past: undo ? past.slice(0, -1) : [...past, snapshot],
        future: undo ? [...future, snapshot] : future.slice(0, -1),
      },
      next.position,
    );
  }
  function pointer(e) {
    const rect = e.currentTarget.getBoundingClientRect();
    const t =
      total * Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    if (drag.current === "seek") seek(t);
    else mark(drag.current, t);
  }
  useEffect(() => {
    function keyboard(event) {
      if (
        busy ||
        event.target.closest("input,textarea,dialog,[contenteditable]") ||
        document.querySelector("dialog[open]")
      )
        return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        restore(!event.shiftKey);
      } else if (event.code === "Space" && !event.target.closest("button,a")) {
        event.preventDefault();
        if (!event.repeat && canPreview) toggle();
      }
    }
    document.addEventListener("keydown", keyboard);
    return () => document.removeEventListener("keydown", keyboard);
  });
  return (
    <>
      <div className="transport">
        <button
          className="roundPlay"
          disabled={!canPreview}
          aria-label={playing ? "Pause" : "Play"}
          onClick={() => toggle()}
        >
          {playing ? (
            <Pause size={16} />
          ) : (
            <Play size={16} fill="currentColor" />
          )}
        </button>
        <output>
          {stamp(position)} <span>/ {stamp(total)}</span>
        </output>
        <button
          aria-label="Undo"
          title="Undo"
          disabled={!past.length}
          onClick={() => restore(true)}
        >
          <Undo2 size={18} />
        </button>
        <button
          aria-label="Redo"
          title="Redo"
          disabled={!future.length}
          onClick={() => restore(false)}
        >
          <Redo2 size={18} />
        </button>
        <button
          aria-label="Full screen"
          onClick={(e) =>
            e.currentTarget.closest("section").requestFullscreen?.()
          }
        >
          <Fullscreen size={18} />
        </button>
      </div>
      <div className="ruler">
        {[0, 0.25, 0.5, 0.75, 1].map((x) => (
          <span key={x}>{stamp(x * total)}</span>
        ))}
      </div>
      <div
        className="film"
        style={{ "--in": pct(start), "--out": pct(total - end) }}
        role="slider"
        tabIndex={0}
        aria-label="Playhead"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={position}
        onKeyDown={(e) => {
          if (!busy && ["ArrowLeft", "ArrowRight"].includes(e.key)) {
            e.preventDefault();
            seek(
              Math.min(
                total,
                Math.max(0, position + (e.key === "ArrowLeft" ? -0.05 : 0.05)),
              ),
            );
          }
        }}
        onPointerDown={(e) => {
          if (busy || !e.isPrimary || e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current =
            e.target.dataset.edge === undefined
              ? "seek"
              : Number(e.target.dataset.edge);
          if (drag.current === "seek") pointer(e);
        }}
        onPointerMove={(e) => {
          if (drag.current !== null && e.isPrimary && !busy) pointer(e);
        }}
        onLostPointerCapture={() => (drag.current = null)}
      >
        <Filmstrip src={src} clips={clips} total={total} />
        {clips.slice(1).map((c, i) => (
          <i
            className="join"
            key={c[0]}
            style={{ left: pct(lengthOf(clips.slice(0, i + 1))) }}
          />
        ))}
        <div
          className="window"
          style={{ left: pct(start), right: pct(total - end) }}
        />
        {selection.map((t, i) => (
          <i
            className={"grip edge" + i}
            key={i}
            data-edge={i}
            style={{ left: pct(t) }}
          />
        ))}
        <i className="needle" style={{ left: pct(position) }} />
      </div>
      <div className="bounds">
        {selection.map((t, i) => (
          <div key={i}>
            <button onClick={() => mark(i, position)} title="Set to playhead">
              {i ? "Set end" : "Set start"}
            </button>
            <input
              type="number"
              key={t}
              aria-label={i ? "End seconds" : "Start seconds"}
              min={0}
              max={total}
              step=".001"
              defaultValue={+t.toFixed(3)}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.target.blur();
              }}
              onBlur={(e) => {
                if (e.target.value && +e.target.value !== +t.toFixed(3))
                  mark(i, +e.target.value);
                e.target.value = +t.toFixed(3);
              }}
            />{" "}
            s
          </div>
        ))}
      </div>
      <div className="editActions">
        <button disabled={!canPreview} onClick={() => toggle([start, end])}>
          <Play size={14} />
          Preview selection
        </button>
        <button disabled={full} onClick={() => apply("trim")}>
          <Crop size={16} />
          Trim
        </button>
        <button
          disabled={full || cut.length > 33 || lengthOf(cut) < 0.05}
          onClick={() => apply("cut")}
        >
          <Scissors size={16} />
          Cut
        </button>
      </div>
      <div className="line">
        <span>
          {stamp(end - start)} selected · {clips.length}{" "}
          {clips.length === 1 ? "clip" : "clips"}
        </span>
        <button disabled={full} onClick={() => update({ selection: null })}>
          Select all
        </button>
      </div>
      {cut.length > 33 && <small>Up to 32 internal cuts per export.</small>}
    </>
  );
}

export default function Timeline(props) {
  const { edit, update, busy } = props;
  return (
    <fieldset className="timeline" disabled={busy}>
      {edit.video && <Editor {...props} />}
      {edit.audio && (
        <Range
          title="Replacement audio"
          duration={edit.ad}
          pair={edit.audio}
          update={(pair, t) => update({ audio: pair }, t, true)}
        />
      )}
    </fieldset>
  );
}
