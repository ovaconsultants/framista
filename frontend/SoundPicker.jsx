import React, { useEffect, useRef } from "react";
import { Check, Music2, Pause, Play } from "lucide-react";
import { Wave } from "./MusicTimeline";
import { stamp } from "./Timeline";

export default function SoundPicker({
  draft,
  total,
  playing,
  position,
  update,
  play,
  finish,
}) {
  const area = useRef(null);
  const { clip, original } = draft;
  const { title, start, end, duration, offset } = clip;
  const size = end - start;
  const maximum = Math.min(duration, total - offset);
  const limit = Math.max(0, duration - size);
  const progress = Math.max(0, Math.min(size, position - offset));
  useEffect(() => {
    area.current
      .closest("section")
      .querySelector(".screen")
      .scrollIntoView({ block: "start", behavior: "smooth" });
    area.current.querySelector("input").focus({ preventScroll: true });
  }, []);
  function adjust(t, len = size) {
    const from = Math.max(0, Math.min(t, duration - len));
    update({
      ...draft,
      clip: { ...clip, start: from, end: Math.min(duration, from + len) },
    });
  }
  return (
    <div
      className="soundPicker"
      ref={area}
      onKeyDown={(e) => {
        if (e.key === "Escape") finish(false);
      }}
    >
      <div className="songHeader">
        <Music2 size={21} />
        <div>
          <strong>{title}</strong>
          <small>{clip.artist || "Your audio"}</small>
        </div>
        <button onClick={play}>
          {playing ? <Pause size={16} /> : <Play size={16} />}
          {playing ? "Pause" : "Preview"}
        </button>
      </div>
      <div className="snippetLengths">
        {[15, 30, 60]
          .filter((x) => x < maximum)
          .map((x) => (
            <button
              key={x}
              aria-pressed={Math.abs(size - x) < 0.001}
              onClick={() => adjust(start, x)}
            >
              {x}s
            </button>
          ))}
        <button
          aria-pressed={Math.abs(size - maximum) < 0.001}
          onClick={() => adjust(start, maximum)}
        >
          {maximum === duration ? "Full song" : "Fit video"}
        </button>
        <span>
          {stamp(start)} – {stamp(end)}
        </span>
      </div>
      <div className="excerpt">
        <Wave file={clip.file} style={{ width: "100%" }} />
        <div
          style={{
            left: (start / duration) * 100 + "%",
            width: (size / duration) * 100 + "%",
          }}
        />
        <i style={{ left: ((start + progress) / duration) * 100 + "%" }} />
        <input
          aria-label="Song start"
          type="range"
          min="0"
          max={limit}
          step="0.01"
          value={start}
          disabled={limit < 0.001}
          aria-valuetext={stamp(start)}
          onChange={(e) => adjust(+e.target.value)}
        />
      </div>
      <small>
        {limit > 0.001
          ? "Slide across the waveform to choose the part you want."
          : "The whole song fits. Choose a shorter length to move the selection."}
      </small>
      <div className="quickMix">
        <label>
          Music {Math.round(clip.volume * 100)}%
          <input
            type="range"
            min="0"
            max={Math.max(100, Math.round(clip.volume * 100))}
            value={Math.round(clip.volume * 100)}
            style={{ "--gain": clip.volume * 100 + "%" }}
            onChange={(e) =>
              update({
                ...draft,
                clip: { ...clip, volume: +e.target.value / 100 },
              })
            }
          />
        </label>
        <label>
          Original {Math.round(original * 100)}%
          <input
            type="range"
            min="0"
            max="100"
            value={Math.round(original * 100)}
            style={{ "--gain": original * 100 + "%" }}
            onChange={(e) =>
              update({ ...draft, original: +e.target.value / 100 })
            }
          />
        </label>
      </div>
      <div className="songFooter">
        <button onClick={() => finish(false)}>Cancel</button>
        <button onClick={() => finish(true)}>
          <Check size={17} />
          Done
        </button>
      </div>
    </div>
  );
}
