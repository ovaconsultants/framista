import test from "node:test";
import assert from "node:assert/strict";
import { musicMatch } from "./search.mjs";

test("Hindi search uses tags, folders and Devanagari even with numbered files", () => {
  const track = { name: "01.mp3", title: "नीला आसमान", artist: "Example Singer", album: "New Film" };
  for (const term of ["Hindi songs", "हिंदी", "नीला", "singer NEW film", "01"]) {
    assert.ok(musicMatch(track, term));
  }
  assert.ok(musicMatch({ folder: "Hindi Songs/01.wav" }, "हिन्दी"));
  assert.ok(musicMatch({ language: "hin" }, "Hindi"));
  assert.equal(musicMatch({ title: "Variation 1" }, "Hindi songs"), false);
});
