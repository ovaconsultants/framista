const normalize = (value) =>
  value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();
const hindi = /\p{Script=Devanagari}/u;
const hindiLabel = /(^| )(hi|hin|hindi|bollywood)( |$)/;
export function musicMatch(item, query) {
  const text = normalize(
    [
      item.name,
      item.title,
      item.artist,
      item.album,
      item.genre,
      item.mood,
      item.keywords,
      item.language,
      item.folder,
    ].join(" "),
  );
  const index =
    hindiLabel.test(text) || hindi.test(text)
      ? text + " hindi हिंदी हिन्दी"
      : text;
  const words = normalize(query).split(" ");
  return words.every(
    (w) =>
      index.includes(w) ||
      (words.length > 1 && ["songs", "song", "गाने", "गीत"].includes(w)),
  );
}

export async function songTags(file) {
  try {
    const { parseBlob } = await import("music-metadata");
    const { common } = await parseBlob(file, {
      skipCovers: true,
      duration: false,
    });
    return {
      title: common.title,
      artist: common.artist || common.albumartist,
      album: common.album,
      language: common.language,
      keywords: [
        common.genre,
        common.artists,
        common.composer,
        common.albumartist,
      ]
        .flat()
        .join(" "),
    };
  } catch {
    // Untagged audio is still searchable by filename and folder.
    return {};
  }
}
