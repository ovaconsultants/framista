import React, { useEffect, useRef, useState } from "react";
import { stamp } from "./Timeline";

export default function Jamendo({ choose, initial }) {
  const [ready, status] = useState(null);
  const [query, set] = useState(initial);
  const [items, results] = useState(null);
  const [busy, loading] = useState(false);
  const [error, report] = useState("");
  const [selected, select] = useState(null);
  const request = useRef(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/jamendo/status", { signal: controller.signal })
      .then((r) => r.json())
      .then((data) => status(data.configured))
      .catch(() => {
        if (!controller.signal.aborted)
          report("Cannot reach the music service.");
      });
    return () => {
      controller.abort();
      request.current?.abort();
    };
  }, []);
  async function search(e) {
    e.preventDefault();
    if (!query.trim() || busy) return;
    const controller = (request.current = new AbortController());
    loading(true);
    report("");
    results(null);
    select(null);
    try {
      const r = await fetch(
        "/api/jamendo/search?q=" + encodeURIComponent(query.trim()),
        { signal: controller.signal, cache: "no-store" },
      );
      const data = await r.json();
      if (!r.ok || !Array.isArray(data)) throw Error();
      results(data);
    } catch {
      if (!controller.signal.aborted)
        report("Jamendo search failed. Try again or use Music Library.");
    } finally {
      loading(false);
    }
  }
  return (
    <div className="jamendo">
      {ready === false ? (
        <p className="warning">
          Jamendo search needs a{" "}
          <a
            href="https://devportal.jamendo.com/"
            target="_blank"
            rel="noreferrer"
          >
            registered client ID
          </a>
          . Set JAMENDO_CLIENT_ID on the server and restart. Music Library works
          without setup.
        </p>
      ) : ready ? (
        <>
          <form onSubmit={search}>
            <input
              type="search"
              aria-label="Search Jamendo"
              placeholder="Song, artist or genre"
              maxLength={120}
              value={query}
              disabled={busy}
              onChange={(e) => set(e.target.value)}
            />
            <button disabled={busy || !query.trim()}>
              {busy ? "Searching..." : "Search"}
            </button>
          </form>
          <small>
            Discover tracks on Jamendo. To edit, choose a local copy cleared for
            your video.
          </small>
          {items?.length === 0 && (
            <p className="warning">No matches on Jamendo.</p>
          )}
          <div className="trackList">
            {items?.map((t) => (
              <div className="trackRow" key={t.id}>
                <strong>{t.title}</strong>
                <small>
                  {t.artist} · {stamp(t.duration).split(".")[0]} · Jamendo
                </small>
                <div>
                  <a href={t.page} target="_blank" rel="noreferrer">
                    View track
                  </a>
                  {t.license ? (
                    <a href={t.license} target="_blank" rel="noreferrer">
                      License
                    </a>
                  ) : (
                    <small>License unknown</small>
                  )}
                  <button
                    onClick={() => select(selected === t.id ? null : t.id)}
                  >
                    Use my copy
                  </button>
                </div>
                {selected === t.id && (
                  <label className="pickSong">
                    I have video rights · Choose MP3 or WAV
                    <input
                      type="file"
                      accept=".mp3,.wav"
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
                        choose(file, t.title, t.artist);
                      }}
                    />
                  </label>
                )}
              </div>
            ))}
          </div>
        </>
      ) : (
        !error && <small>Checking Jamendo...</small>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
