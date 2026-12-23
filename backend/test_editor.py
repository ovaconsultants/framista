import array
import json
import math
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient
from main import app
from media import replace_audio, run


class EditorTest(unittest.TestCase):
    def test_hardware_fallback_and_input_seek(self):
        stream = {"index": 0, "width": 3840, "height": 2160}
        with patch("media.os") as platform, patch("media.probe", return_value=(stream, 90)), \
                patch("media.run", side_effect=[subprocess.CalledProcessError(1, "ffmpeg"), None]) as execute:
            platform.name = "nt"
            mode = replace_audio(Path("video.mp4"), None, 1, Path("out.mp4"),
                                 60, 80, "[[65,70]]")
        self.assertEqual(mode, "encode")
        hardware, cpu = [call.args for call in execute.call_args_list]
        self.assertIn("h264_qsv", hardware)
        self.assertIn("libx264", cpu)
        for command in (hardware, cpu):
            seek = command.index("-ss")
            self.assertLess(seek, command.index("-i"))
            self.assertEqual(command[seek+1:seek+4], ("60", "-t", "20"))
            self.assertIn("gte(t,5.000000000)", command[command.index("-vf")+1])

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

    def test_many_joins_keep_original_audio_in_sync(self):
        with tempfile.TemporaryDirectory() as folder:
            source = Path(folder, "source.mp4")
            output = Path(folder, "output.mp4")
            run("ffmpeg", "-f", "lavfi", "-i", "testsrc2=s=160x120:d=5",
                "-f", "lavfi", "-i", "sine=440:d=5:r=48000",
                "-c:v", "libx264", "-c:a", "aac", source)
            cuts = [[(i * 200 + 30) / 1000, (i * 200 + 103) / 1000] for i in range(20)]
            replace_audio(source, None, 1, output, cuts=json.dumps(cuts))
            streams = json.loads(run("ffprobe", "-v", "error", "-show_streams",
                                     "-of", "json", output).stdout)["streams"]
            video, audio = [float(s["duration"]) for s in streams]
            self.assertAlmostEqual(video, 3.54, delta=0.05)
            self.assertAlmostEqual(audio, video, delta=0.05)
