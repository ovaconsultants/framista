export function timing(clip, time, total) {
  const elapsed = time - clip.offset;
  const length = Math.min(clip.end - clip.start, total - clip.offset);
  if (elapsed < 0 || elapsed >= length) return null;
  const fade = (t, d) => (d ? Math.min(1, t / Math.min(d, length)) : 1);
  return {
    at: clip.start + elapsed,
    gain:
      clip.volume *
      fade(elapsed, clip.fadeIn) *
      fade(length - elapsed, clip.fadeOut),
  };
}

export function split(clip, time, id) {
  const point = clip.start + time - clip.offset;
  return [
    { ...clip, end: point, fadeOut: 0 },
    { ...clip, id, start: point, offset: time, fadeIn: 0 },
  ];
}

export function appendMix(body, tracks, original) {
  const files = [...new Set(tracks.map((c) => c.file))];
  files.forEach((f) => body.append("music", f));
  body.append(
    "mix",
    JSON.stringify(
      tracks.map(({ file, offset, start, end, volume, fadeIn, fadeOut }) => ({
        source: files.indexOf(file),
        offset,
        start,
        end,
        volume,
        fadeIn,
        fadeOut,
      })),
    ),
  );
  body.append("original", original);
}

export function syncPlayers(players, tracks, time, total, playing, fail) {
  for (const clip of tracks) {
    const player = players.get(clip.id);
    if (!player) continue;
    const { audio, gain } = player;
    const state = timing(clip, time, total);
    if (!state || !playing) audio.pause();
    if (!state) continue;
    if (!playing || Math.abs(audio.currentTime - state.at) > 0.065)
      audio.currentTime = state.at;
    if (playing) {
      gain.gain.value = state.gain;
      if (audio.paused && !audio.ended)
        audio.play().catch((e) => {
          if (e.name !== "AbortError") fail(e);
        });
    }
  }
}
