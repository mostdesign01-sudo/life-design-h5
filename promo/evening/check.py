"""Validate delivery formats and decode every video plus its stereo soundtrack."""

import json, subprocess, sys
from pathlib import Path


def check(folder):
    for name, seconds in [("Planet-30s", 30), ("Planet-10s", 10), ("Planet-Quiet", 30)]:
        path = folder / (name + ".mp4")
        streams = json.loads(
            subprocess.check_output(
                ["ffprobe", "-v", "error", "-of", "json", "-show_streams", str(path)]
            )
        )["streams"]
        (v,) = [s for s in streams if s["codec_type"] == "video"]
        (a,) = [s for s in streams if s["codec_type"] == "audio"]
        assert (v["codec_name"], v["width"], v["height"], v["r_frame_rate"], v["pix_fmt"]) == (
            "h264",
            1080,
            1920,
            "24/1",
            "yuv420p",
        ), v
        assert int(v["nb_frames"]) == 24 * seconds and v["color_space"] == "bt709", v
        assert (a["codec_name"], a["sample_rate"], a["channels"]) == ("aac", "48000", 2), a
        assert all(abs(float(s["duration"]) - seconds) < 0.022 for s in [v, a]), name
        with path.open("rb") as fp:
            prefix = fp.read(1024 * 256)
        assert 0 < prefix.find(b"moov") < prefix.find(b"mdat"), name
        subprocess.run(
            [
                "ffmpeg",
                "-nostdin",
                "-v",
                "error",
                "-xerror",
                "-threads",
                "3",
                "-i",
                str(path),
                "-map",
                "0:v:0",
                "-map",
                "0:a:0",
                "-f",
                "null",
                "-",
            ],
            check=True,
        )
        print(name, v["nb_frames"], "frames,", a["duration"], "seconds, decoded")


if __name__ == "__main__":
    check(Path(sys.argv[1]))
