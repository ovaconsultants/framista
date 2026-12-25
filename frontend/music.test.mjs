import { test } from "node:test";
import assert from "node:assert/strict";
import { appendMix, syncPlayers, timing, split } from "./music.mjs";

const clip = {
  id: 1,
  file: new Blob(["sample"]),
  start: 4,
  end: 14,
  offset: 2,
  volume: 0.6,
  fadeIn: 1,
  fadeOut: 2,
};

test("preview follows the edited clock and fades at the video boundary", () => {
  assert.equal(timing(clip, 1, 8), null);
  assert.deepEqual(timing(clip, 2.5, 8), { at: 4.5, gain: 0.3 });
  assert.deepEqual(timing(clip, 7, 8), { at: 9, gain: 0.3 });
  assert.equal(timing(clip, 8, 8), null);
});

test("split shares its upload and resumes from the exact source position", () => {
  const clips = split(clip, 5, 2);
  assert.equal(timing(clips[0], 5, 12), null);
  assert.equal(timing(clips[1], 5, 12).at, 7);
  const body = new FormData();
  appendMix(body, clips, 0.25);
  assert.equal(body.getAll("music").length, 1);
  assert.deepEqual(
    JSON.parse(body.get("mix")).map((c) => c.offset),
    [2, 5],
  );
  assert.equal(body.get("original"), "0.25");
});

test("playback starts on cue and pauses and resynchronizes after seeking", () => {
  const audio = {
    paused: true,
    currentTime: 0,
    play() {
      this.paused = false;
      return Promise.resolve();
    },
    pause() {
      this.paused = true;
    },
  };
  const players = new Map([[1, { audio, gain: { gain: {} } }]]);
  const tick = (time, playing = true) =>
    syncPlayers(players, [clip], time, 12, playing, assert.fail);
  tick(0);
  assert.equal(audio.paused, true);
  tick(3);
  assert.equal(audio.currentTime, 5);
  assert.equal(audio.paused, false);
  tick(7, false);
  assert.equal(audio.paused, true);
  assert.equal(audio.currentTime, 9);
  tick(7);
  assert.equal(audio.paused, false);
  tick(12);
  assert.equal(audio.paused, true);
});
