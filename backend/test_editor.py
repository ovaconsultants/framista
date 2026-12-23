import array
import json
import math
import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient
from main import app
from media import run


class EditorTest(unittest.TestCase):
    def test_export(self):
        with tempfile.TemporaryDirectory() as folder, TestClient(app) as client:
            for ext, codec, track, length, mode in [
                ("mp4", "libx264", "wav", 1, "copy"),
                ("mov", "mpeg4", "mp3", 3, "encode"),
            ]:
                video = Path(folder, "source." + ext)
                audio = Path(folder, "track." + track)
                run("ffmpeg", "-f", "lavfi", "-i", "color=blue:s=160x120:d=2",
                    "-f", "lavfi", "-i", "sine=880:d=2", "-c:v", codec, video)
                run("ffmpeg", "-f", "lavfi", "-i", f"sine=440:d={length}", audio)
                files = {"video": (video.name, video.read_bytes()),
                         "audio": (audio.name, audio.read_bytes())}
                levels = []
                for gain in (1, 0.5):
                    response = client.post("/api/replace", files=files, data={"volume": gain})
                    self.assertEqual(response.status_code, 200, response.content[:200])
                    self.assertEqual(response.headers["x-video-mode"], mode)
                    out = Path(folder, "export.mp4")
                    out.write_bytes(response.content)
                    streams = json.loads(run("ffprobe", "-v", "error", "-show_streams",
                                             "-of", "json", out).stdout)["streams"]
                    self.assertEqual([s["codec_name"] for s in streams], ["h264", "aac"])
                    for stream in streams:
                        self.assertAlmostEqual(float(stream["duration"]), 2, delta=0.06)
                    samples = array.array("h", run("ffmpeg", "-i", out, "-ac", "1",
                                                    "-ar", "8000", "-f", "s16le", "-").stdout)
                    levels.append(math.sqrt(sum(x*x for x in samples[:8000])))
                    if length == 1:
                        self.assertLess(max(map(abs, samples[10000:])), 10)
                self.assertAlmostEqual(levels[1]/levels[0], 0.5, delta=0.03)
                self.assertEqual(client.post("/api/replace", files=files,
                                             data={"volume": -1}).status_code, 422)
                for name in ("bad.mp3", "bad.txt"):
                    files["audio"] = (name, b"invalid")
                    self.assertEqual(client.post("/api/replace", files=files).status_code, 422)

    def test_timeline(self):
        with tempfile.TemporaryDirectory() as folder, TestClient(app) as client:
            video = Path(folder, "clip.mp4")
            audio = Path(folder, "track.wav")
            out = Path(folder, "out.mp4")
            run("ffmpeg", "-f", "lavfi", "-i", "testsrc2=s=160x120:d=3",
                "-f", "lavfi", "-i", "sine=440:d=3", "-c:v", "libx264", video)
            run("ffmpeg", "-f", "lavfi", "-i", "sine=880:d=2", audio)
            files = {"video": (video.name, video.read_bytes())}
            data = {"start": 0.4, "end": 2.8, "cuts": "[[0.8,1.2],[1.6,2.2]]"}
            for mode in ("original", "replacement", "silent"):
                if mode == "replacement":
                    files["audio"] = (audio.name, audio.read_bytes())
                    data.update(audio_start=1.2, audio_end=1.8)
                if mode == "silent":
                    silent = Path(folder, "silent.mp4")
                    run("ffmpeg", "-i", video, "-an", "-c:v", "copy", silent)
                    files = {"video": (silent.name, silent.read_bytes())}
                response = client.post("/api/replace", files=files, data=data)
                self.assertEqual(response.status_code, 200, response.content[:200])
                out.write_bytes(response.content)
                streams = json.loads(run("ffprobe", "-v", "error", "-show_streams",
                                         "-of", "json", out).stdout)["streams"]
                self.assertEqual(len(streams), 1 if mode == "silent" else 2)
                for stream in streams:
                    self.assertAlmostEqual(float(stream["duration"]), 1.4, delta=0.07)
                if mode == "replacement":
                    samples = array.array("h", run("ffmpeg", "-i", out, "-ac", "1",
                                                    "-ar", "8000", "-f", "s16le", "-").stdout)
                    self.assertGreater(max(samples[:4000]), 100)
                    self.assertLess(max(map(abs, samples[6000:])), 10)
            for cuts in ("bad", "[[0,1]]", "[[1,2],[1.5,2.5]]", "[[0.4,2.8]]"):
                data["cuts"] = cuts
                self.assertEqual(client.post("/api/replace", files=files, data=data).status_code, 422)
