import React from "react";
import { Scissors, X, Plus } from "lucide-react";

export function stamp(t) {
  const n = Math.round(t * 100);
  return (
    Math.floor(n / 6000) + ":" + ((n % 6000) / 100).toFixed(2).padStart(5, "0")
  );
}

function Range({
  title,
  duration,
  pair,
  min = 0,
  max = duration,
  update,
  remove,
  marks = [],
}) {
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
    <div className={"rangeRow " + (remove ? "cut" : "")}>
      <div className="line">
        <strong>{title}</strong>
        <span>
          {stamp(pair[0])} – {stamp(pair[1])}
        </span>
        {remove && (
          <button aria-label={"Undo " + title} onClick={remove}>
            <X size={16} />
          </button>
        )}
      </div>
      <div className="rail">
        <i style={{ left: pct(pair[0]), right: pct(duration - pair[1]) }} />
        {marks.map(([a, b]) => (
          <i
            key={a}
            className="removed"
            style={{ left: pct(a), width: pct(b - a) }}
          />
        ))}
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

export default function Timeline({
  edit,
  update,
  busy,
  playing,
  toggle,
  canPreview,
}) {
  const { video, audio, cuts, vd, ad } = edit;
  const gaps = video
    ? [video[0], ...cuts.map((c) => c[1])].map((a, i) => [
        a,
        cuts[i]?.[0] ?? video[1],
      ])
    : [];
  const length = ([a, b]) => b - a;
  const longest = [...gaps].sort((a, b) => length(b) - length(a))[0];
  function add() {
    const [a, b] = longest,
      d = (b - a) / 3;
    update(
      { cuts: [...cuts, [a + d, b - d]].sort((x, y) => x[0] - y[0]) },
      a + d,
    );
  }
  return (
    <fieldset className="timeline" disabled={busy}>
      <div className="line">
        <h2>
          <Scissors size={19} />
          Timeline
        </h2>
        {video && (
          <strong>{stamp(gaps.reduce((s, g) => s + length(g), 0))} kept</strong>
        )}
      </div>
      {video && (
        <>
          <Range
            title="Video trim"
            duration={vd}
            pair={video}
            marks={cuts}
            update={(pair, t) => {
              if (cuts.length) {
                pair[0] = Math.min(pair[0], cuts[0][0]);
                pair[1] = Math.max(pair[1], cuts.at(-1)[1]);
                if (
                  pair[1] - pair[0] - cuts.reduce((s, c) => s + length(c), 0) <
                  0.05
                )
                  return;
              }
              update({ video: pair }, t);
            }}
          />
          {cuts.map((pair, i) => (
            <Range
              key={i}
              title={"Cut " + (i + 1)}
              duration={vd}
              pair={pair}
              min={gaps[i][0]}
              max={gaps[i + 1][1]}
              remove={() => update({ cuts: cuts.filter((_, j) => j !== i) })}
              update={(value, t) => {
                const next = cuts.map((c, j) => (i === j ? value : c));
                if (
                  length(video) - next.reduce((s, c) => s + length(c), 0) >=
                  0.05
                )
                  update({ cuts: next }, t);
              }}
            />
          ))}
          <button
            disabled={cuts.length >= 32 || length(longest) < 0.15}
            onClick={add}
          >
            <Plus size={16} />
            Add cut
          </button>
          {cuts.length > 0 && (
            <small>Red sections are removed. Use × to undo a cut.</small>
          )}
        </>
      )}
      {audio && (
        <Range
          title="Replacement audio"
          duration={ad}
          pair={audio}
          update={(pair, t) => update({ audio: pair }, t, true)}
        />
      )}
      <div className="line actions">
        <button disabled={!canPreview} onClick={toggle}>
          {playing ? "Stop preview" : "Preview edits"}
        </button>
        <button
          onClick={() =>
            update({
              video: vd ? [0, vd] : null,
              audio: ad ? [0, ad] : null,
              cuts: [],
            })
          }
        >
          Reset timeline
        </button>
      </div>
    </fieldset>
  );
}
