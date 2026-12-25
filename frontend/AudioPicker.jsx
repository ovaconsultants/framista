import Jamendo from "./Jamendo";
import freepd from "./stock/freepd.json";
import { musicMatch, songTags } from "./search.mjs";
import React, { useEffect, useRef, useState } from "react";
import { Library, Upload, Plus, Trash2 } from "lucide-react";

const catalog = Object.entries(
  import.meta.glob("./music/*.{mp3,wav,MP3,WAV}", {
    eager: true,
    query: "?url",
    import: "default",
  }),
).map(([path, url]) => ({ id: path, name: path.split("/").pop(), url }));

function libraryTransaction(operation) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("framista-audio", 1);
    open.onupgradeneeded = () =>
      open.result.createObjectStore("tracks", { keyPath: "id" });
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction("tracks", operation ? "readwrite" : "readonly");
      const store = tx.objectStore("tracks");
      tx.onabort = () => reject(tx.error);
      try {
        operation?.(store);
        const all = store.getAll();
        tx.oncomplete = () => resolve(all.result);
      } catch (error) {
        tx.abort();
        reject(error);
      } finally {
        db.close();
      }
    };
  });
}

const archive = "https://archive.org/download/abook-music-freepd-cc0/";
let recent;
async function loadSong(item, signal) {
  if (item.file) return item.file;
  if (recent?.id === item.id) return recent.file;
  const response = await fetch(item.url, {
    signal,
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  if (!response.ok) throw Error();
  const blob = await response.blob();
  if (!blob.size || blob.size > 1024 ** 3) throw Error();
  if (item.online) {
    if (blob.size !== item.size) throw Error();
    const digest = await crypto.subtle.digest(
      "SHA-1",
      await blob.arrayBuffer(),
    );
    if (
      Array.from(new Uint8Array(digest), (x) =>
        x.toString(16).padStart(2, "0"),
      ).join("") !== item.sha1
    )
      throw Error();
  }
  const file = new File([blob], item.name, { type: blob.type });
  if (item.online) recent = { id: item.id, file };
  return file;
}

function Listen({ item, onPlay, onError }) {
  const player = useRef(null);
  const [waiting, setWaiting] = useState(item.online);
  useEffect(() => {
    const element = player.current;
    const controller = new AbortController();
    let url;
    function play(src) {
      setWaiting(false);
      element.src = src;
      element.play().catch((error) => {
        if (error.name !== "AbortError" && error.name !== "NotAllowedError")
          onError();
      });
    }
    if (item.online) {
      const signal = AbortSignal.any([
        controller.signal,
        AbortSignal.timeout(45000),
      ]);
      loadSong(item, signal)
        .then((file) => {
          if (!controller.signal.aborted)
            play((url = URL.createObjectURL(file)));
        })
        .catch(() => {
          if (!controller.signal.aborted) onError();
        });
    } else play(item.url || (url = URL.createObjectURL(item.file)));
    return () => {
      controller.abort();
      element.pause();
      if (url) URL.revokeObjectURL(url);
    };
  }, [item.id]);
  return (
    <>
      {" "}
      {waiting && <small role="status">Loading online preview...</small>}
      <audio
        controls
        preload="metadata"
        ref={player}
        onPlay={onPlay}
        onError={onError}
        aria-label={"Preview " + item.title}
      />
    </>
  );
}

import { readDuration } from "./MusicTimeline";
import { stamp } from "./Timeline";

const stock = import.meta.glob("./stock/*.mp3", {
  eager: true,
  query: "?url",
  import: "default",
});
const freeMusic = freepd.map((track) => {
  const online = track.name.startsWith("fpd-");
  return {
    ...track,
    id: track.sha1,
    online,
    cc0: true,
    url: online ? archive + track.name : stock["./stock/" + track.name],
    keywords: "FreePD " + (track.keywords || ""),
  };
});

const songs = [
  [0, "Aria", "Reflective", "Aria", 299.54],
  [1, "Variation 1", "Bright", "Dance", 115.51],
  [4, "Variation 4", "Playful", "Dance", 68.62],
  [5, "Variation 5", "Energetic", "Toccata", 94.24],
  [13, "Variation 13", "Reflective", "Aria", 254.48],
].map(([n, title, mood, genre, duration]) => ({
  id: "bach" + n,
  url: stock["./stock/bach-" + n + ".mp3"],
  name: "bach-" + n + ".mp3",
  title,
  artist: "Kimiko Ishizaka",
  genre,
  mood,
  duration,
  keywords: "Bach Goldberg variations piano classical baroque instrumental",
  cc0: true,
}));

export default function AudioPicker({
  children,
  choose,
  stop,
  playing,
  busy,
  replace,
  cancel,
  lastFile,
}) {
  const [library, show] = useState("library");
  const [tracks, setTracks] = useState([]);
  const [filter, search] = useState("");
  const [genre, g] = useState(""),
    [mood, m] = useState(""),
    [length, l] = useState("");
  const [preview, listen] = useState(null);
  const [message, report] = useState("");
  const [pending, setPending] = useState(false);
  const input = useRef(null);
  const folder = useRef(null);
  const [tags, setTags] = useState({});
  async function refresh(operation) {
    setPending(true);
    report("");
    try {
      setTracks(await libraryTransaction(operation));
    } catch {
      report(
        "Browser storage unavailable. You can still use included music or upload files.",
      );
    } finally {
      setPending(false);
    }
  }
  useEffect(() => {
    refresh();
  }, []);
  useEffect(() => {
    if (busy || playing) listen(null);
  }, [busy, playing]);
  useEffect(() => {
    if (replace) {
      show("library");
      document.querySelector(".picker")?.scrollIntoView({ block: "center" });
    }
  }, [replace]);
  const [indexing, setIndexing] = useState(false);
  const [durations, setDurations] = useState({});
  useEffect(() => {
    let active = true;
    setIndexing(true);
    (async () => {
      for (const t of [...catalog, ...tracks]) {
        if (!active) return;
        if (t.file) {
          const info = await songTags(t.file);
          if (!active) return;
          setTags((old) => ({ ...old, [t.id]: info }));
        }
        try {
          const d = await readDuration(t.file || t.url);
          if (active) setDurations((old) => ({ ...old, [t.id]: d }));
        } catch {
          if (active) setDurations((old) => ({ ...old, [t.id]: -1 }));
        }
      }
      if (active) setIndexing(false);
    })();
    return () => {
      active = false;
    };
  }, [tracks]);
  function add(files) {
    if (!files.length) return;
    if (
      files.some(
        (f) => !(/\.(mp3|wav)$/i.test(f.name) && f.size && f.size <= 1024 ** 3),
      )
    ) {
      report("Choose nonempty MP3 or WAV files up to 1 GiB each.");
      return;
    }
    show("library");
    listen(null);
    search("");
    g("");
    m("");
    l("");
    refresh((store) =>
      files.forEach((file) =>
        store.put({
          id: [file.name, file.size, file.lastModified].join(":"),
          file,
          name: file.name,
          folder: file.webkitRelativePath || "",
        }),
      ),
    );
  }
  async function useTrack(item) {
    listen(null);
    setPending(true);
    report("");
    try {
      const file = await loadSong(item, AbortSignal.timeout(45000));
      await choose(file, item.title, item.artist);
    } catch {
      report(
        "Track unavailable. Check your connection or try a bundled track.",
      );
    } finally {
      setPending(false);
    }
  }
  const all = [
    ...[...catalog, ...tracks].map((t) => ({
      ...t,
      ...tags[t.id],
      title: tags[t.id]?.title || t.name,
      artist: tags[t.id]?.artist || (t.file ? "My library" : "Shared library"),
      genre: "Local",
      mood: "Untagged",
      duration: durations[t.id],
    })),
    ...freeMusic.slice(0, 2),
    ...songs,
    ...freeMusic.slice(2),
  ];
  const items = all.filter(
    (t) =>
      musicMatch(t, filter) &&
      (!genre || t.genre === genre) &&
      (!mood || t.mood === mood) &&
      (!length ||
        (t.duration > 0 &&
          (length === "short" ? t.duration < 120 : t.duration >= 120))),
  );
  function select(label, values, value, set) {
    return (
      <select
        aria-label={label}
        value={value}
        onChange={(e) => {
          listen(null);
          set(e.target.value);
        }}
      >
        <option value="">All {label.toLowerCase()}</option>
        {[...new Set(values)].map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
    );
  }
  return (
    <div className="picker">
      {replace && (
        <div className="replaceNotice">
          Choose a replacement <button onClick={cancel}>Cancel</button>
        </div>
      )}
      <div className="sources">
        <button
          aria-pressed={library === "library"}
          onClick={() => show("library")}
        >
          <Library size={16} />
          Music Library
        </button>
        <button
          aria-pressed={library === "upload"}
          onClick={() => {
            listen(null);
            show("upload");
          }}
        >
          <Upload size={16} />
          Upload
        </button>
        <button
          aria-pressed={library === "jamendo"}
          onClick={() => {
            listen(null);
            stop();
            show("jamendo");
          }}
        >
          Jamendo
        </button>
      </div>
      {library === "jamendo" ? (
        <Jamendo choose={choose} initial={filter} />
      ) : library === "upload" ? (
        <>
          {children}
          {lastFile && (
            <button disabled={pending} onClick={() => add([lastFile])}>
              Save to library
            </button>
          )}
        </>
      ) : (
        <>
          <input
            type="search"
            aria-label="Search music"
            placeholder="Search your music library"
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                items.length === 1 &&
                !pending &&
                items[0].duration !== -1
              )
                useTrack(items[0]);
            }}
            value={filter}
            onChange={(e) => {
              search(e.target.value);
              listen(null);
            }}
          />
          <div className="songTools">
            <button disabled={pending} onClick={() => input.current.click()}>
              <Plus size={16} />
              Add songs
            </button>
            <button disabled={pending} onClick={() => folder.current.click()}>
              Add folder
            </button>
            <input
              hidden
              type="file"
              aria-label="Import music folder"
              ref={folder}
              webkitdirectory=""
              multiple
              onChange={(e) => {
                const songs = [...e.target.files].filter((f) =>
                  /\.(mp3|wav)$/i.test(f.name),
                );
                e.target.value = "";
                if (!songs.length)
                  report("No MP3 or WAV files in that folder.");
                else add(songs);
              }}
            />
          </div>
          <details className="songFilters">
            <summary>
              Filters {genre || mood || length ? "(active)" : ""}
            </summary>
            <div className="filters">
              {select(
                "Genres",
                all.map((t) => t.genre),
                genre,
                g,
              )}
              {select(
                "Moods",
                all.map((t) => t.mood),
                mood,
                m,
              )}
              <select
                aria-label="Duration"
                value={length}
                onChange={(e) => {
                  listen(null);
                  l(e.target.value);
                }}
              >
                <option value="">Duration</option>
                <option value="short">Under 2 min</option>
                <option value="long">2 min +</option>
              </select>
            </div>
          </details>
          {pending && <p role="status">Loading music…</p>}
          {message && <p role="alert">{message}</p>}
          <small className="catalogCount">
            {items.length} results / {items.filter((t) => !t.online).length}{" "}
            local
          </small>
          <div className="trackList">
            {items.map((item) => (
              <div key={item.id} className="trackRow">
                <strong>
                  {item.title}
                  {item.online && <span className="onlineTag">Online</span>}
                </strong>
                {item.genre === "Bollywood style" && (
                  <small>Bollywood-style background music</small>
                )}
                <small>
                  {item.artist} ·{" "}
                  {item.duration === -1
                    ? "Unavailable"
                    : item.duration
                      ? stamp(item.duration).split(".")[0]
                      : "Loading…"}{" "}
                  {item.cc0 && " · " + item.mood + " · " + item.genre}
                </small>
                <div>
                  <button
                    disabled={item.duration === -1}
                    onClick={() => {
                      stop();
                      listen(preview === item.id ? null : item.id);
                    }}
                  >
                    {preview === item.id ? "Close preview" : "Preview"}
                  </button>
                  <button
                    disabled={pending || item.duration === -1}
                    onClick={() => useTrack(item)}
                  >
                    {replace ? "Replace track" : "Add to video"}
                  </button>
                  {item.file && (
                    <button
                      aria-label={"Delete " + item.name}
                      onClick={() => {
                        if (
                          confirm("Remove this file from your saved library?")
                        ) {
                          listen(null);
                          refresh((store) => store.delete(item.id));
                        }
                      }}
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
                {preview === item.id && (
                  <Listen
                    item={item}
                    onPlay={stop}
                    onError={() => {
                      listen(null);
                      report("Preview unavailable. Choose another track.");
                    }}
                  />
                )}
              </div>
            ))}
            {!items.length && !pending && (
              <div className="noSongs">
                {indexing ? (
                  <span role="status">Searching your library...</span>
                ) : genre || mood || length ? (
                  <>
                    No matches with these filters.
                    <button
                      onClick={() => {
                        g("");
                        m("");
                        l("");
                      }}
                    >
                      Clear filters
                    </button>
                  </>
                ) : (
                  <>
                    <span role="status">
                      No results for <bdi>{filter.trim()}</bdi> in your library.
                    </span>
                    <label className="pickSong">
                      <Upload size={16} /> Choose a song from your device
                      <input
                        type="file"
                        accept=".mp3,.wav"
                        aria-label="Choose a song from your device"
                        onChange={(e) => {
                          const file = e.target.files[0];
                          e.target.value = "";
                          if (!file) return;
                          if (
                            !/\.(mp3|wav)$/i.test(file.name) ||
                            !file.size ||
                            file.size > 1024 ** 3
                          ) {
                            report("Choose an MP3 or WAV up to 1 GiB.");
                            return;
                          }
                          report("");
                          search("");
                          choose(file);
                        }}
                      />
                    </label>
                  </>
                )}
              </div>
            )}
          </div>
          <input
            ref={input}
            type="file"
            hidden
            multiple
            accept=".mp3,.wav"
            aria-label="Add library files"
            onChange={(e) => {
              add([...e.target.files]);
              e.target.value = "";
            }}
          />
        </>
      )}
      <details className="songFilters songInfo">
        <summary>Music sources and permissions</summary>
        <small>
          <a
            href="https://archive.org/details/abook-music-freepd-cc0"
            target="_blank"
            rel="noreferrer"
          >
            FreePD
          </a>{" "}
          and{" "}
          <a
            href="https://opengoldbergvariations.org/"
            target="_blank"
            rel="noreferrer"
          >
            Open Goldberg
          </a>{" "}
          ·{" "}
          <a
            href="https://creativecommons.org/publicdomain/zero/1.0/"
            target="_blank"
            rel="noreferrer"
          >
            CC0
          </a>{" "}
          · Commercial use allowed, no credit required.
        </small>
        <small>
          Online tracks load from Internet Archive when selected. Personal
          tracks stay in this browser. Only use uploads and shared tracks you
          have permission to include in your video.
        </small>
      </details>
    </div>
  );
}
