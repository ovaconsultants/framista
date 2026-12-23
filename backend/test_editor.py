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
