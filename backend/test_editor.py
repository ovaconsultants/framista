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

    def test_compression(self):
        with tempfile.TemporaryDirectory() as folder, TestClient(app) as client:
            source = Path(folder, "source.mp4")
            run("ffmpeg", "-f", "lavfi", "-i", "testsrc2=s=1600x900:d=2",
                "-f", "lavfi", "-i", "anullsrc", "-t", "2", "-c:a", "aac",
                "-c:v", "libx264", "-preset", "ultrafast", "-crf", "14", source)
            files = {"video": (source.name, source.read_bytes())}
            for preset, width in [("balanced", 1600), ("small", 1280)]:
                response = client.post("/api/replace", files=files, data={"compression": preset})
                self.assertEqual(response.status_code, 200, response.content[:150])
                self.assertLess(len(response.content), source.stat().st_size)
                output = Path(folder, "output.mp4")
                output.write_bytes(response.content)
                streams = json.loads(run("ffprobe", "-v", "error", "-show_streams",
                                         "-of", "json", output).stdout)["streams"]
                self.assertEqual((streams[0]["width"], streams[0]["height"]), (width, width*9//16))
                self.assertEqual(streams[1]["codec_name"], "aac")
                for stream in streams:
                    self.assertAlmostEqual(float(stream["duration"]), 2, delta=0.06)
            self.assertEqual(client.post("/api/replace", files=files,
                                         data={"compression": "unknown"}).status_code, 422)

    def test_music_mixer(self):
        with tempfile.TemporaryDirectory() as folder, TestClient(app) as client:
            video = Path(folder, "source.mp4")
            track = Path(folder, "source.wav")
            output = Path(folder, "mix.mp4")
            run("ffmpeg", "-f", "lavfi", "-i", "color=blue:s=160x120:d=5",
                "-f", "lavfi", "-i", "sine=330:d=5", "-c:v", "libx264", video)
            run("ffmpeg", "-f", "lavfi", "-i", "sine=880:d=4", track)
            files = [("video", (video.name, video.read_bytes())),
                     ("music", (track.name, track.read_bytes()))]
            clip = dict(source=0, offset=0.5, start=1, end=3, volume=0.5, fadeIn=0.5, fadeOut=0.5)
            clips = [clip, dict(clip, offset=3, start=0, end=4, volume=1, fadeIn=0, fadeOut=0)]
            data = {"cuts": "[[1,2]]", "original": 0, "mix": json.dumps(clips)}
            response = client.post("/api/replace", files=files, data=data)
            self.assertEqual(response.status_code, 200, response.content[:150])
            output.write_bytes(response.content)

            def samples():
                return array.array("h", run("ffmpeg", "-i", output, "-ac", "1",
                                             "-ar", "8000", "-f", "s16le", "-").stdout)

            audio = samples()
            self.assertAlmostEqual(len(audio)/8000, 4, delta=0.06)

            def level(t):
                return max(map(abs, audio[int(t*8000):int((t+0.05)*8000)]))

            self.assertLess(level(0.2), 10)
            self.assertLess(level(0.55), level(1.2)*0.3)
            self.assertLess(level(2.4), level(1.2)*0.3)
            self.assertLess(level(2.7), 10)
            self.assertGreater(level(3.3), 500)
            self.assertAlmostEqual(level(1.2)/level(3.3), 0.5, delta=0.07)
            data["original"] = 0.3
            data["mix"] = json.dumps(clips+[dict(clip, source=1)])
            response = client.post("/api/replace", files=files+[files[1]], data=data)
            self.assertEqual(response.status_code, 200, response.content[:150])
            output.write_bytes(response.content)
            audio = samples()
            self.assertGreater(level(0.2), 100)
            self.assertGreater(level(1.2), level(0.2))
            data["mix"] = json.dumps([dict(clip, source=7)])
            self.assertEqual(client.post("/api/replace", files=files, data=data).status_code, 422)
            wave = client.post("/api/waveform", files={"audio":files[1][1]})
            self.assertTrue(wave.content.startswith(b"\x89PNG"))
