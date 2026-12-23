export const lengthOf = (clips) =>
  clips.reduce((sum, [a, b]) => sum + (b - a), 0);

// Clips always use original-file seconds. The player shows a contiguous edit clock.
export function sourceAt(clips, time) {
  for (const [a, b] of clips) {
    if (time < b - a) return a + Math.max(0, time);
    time -= b - a;
  }
  return clips.at(-1)[1];
}

export function sliceClips(clips, start, end) {
  const result = [];
  let offset = 0;
  for (const [a, b] of clips) {
    const next = offset + (b - a);
    const left = start <= offset ? a : a + (start - offset);
    const right = end >= next ? b : a + (end - offset);
    if (right - left > 1e-7) result.push([left, right]);
    offset = next;
  }
  return result;
}

export function editClips(clips, [start, end], action) {
  if (action === "trim") return sliceClips(clips, start, end);
  return [...sliceClips(clips, 0, start), ...sliceClips(clips, end, Infinity)];
}

export function exportRanges(clips) {
  return {
    start: clips[0][0],
    end: clips.at(-1)[1],
    cuts: clips.slice(1).map(([a], i) => [clips[i][1], a]),
  };
}
