from __future__ import annotations

import os
import shutil
import subprocess
import sys
import time
from pathlib import Path
from typing import Callable


class WorkerUnavailable(RuntimeError):
    """Raised when the real model runtime or its weights are not installed."""


class WanWorker:
    """Adapter for the official Wan2.2-Animate preprocessing + generation CLI."""

    def __init__(self) -> None:
        self.repo = Path(os.getenv("WAN_REPO_DIR", "../Wan2.2")).resolve()
        self.checkpoint = Path(os.getenv("WAN_CHECKPOINT_DIR", "../Wan2.2-Animate-14B")).resolve()
        self.python = os.getenv("WAN_PYTHON", sys.executable)

    def status(self) -> dict[str, object]:
        generate = self.repo / "generate.py"
        preprocess = self.repo / "wan/modules/animate/preprocess/preprocess_data.py"
        process_checkpoint = self.checkpoint / "process_checkpoint"
        configured = (
            generate.is_file()
            and preprocess.is_file()
            and self.checkpoint.is_dir()
            and process_checkpoint.is_dir()
        )
        cuda = False
        accelerator = "Not detected"
        ffmpeg_available = shutil.which("ffmpeg") is not None
        ffprobe_available = shutil.which("ffprobe") is not None
        try:
            probe = subprocess.run(
                [self.python, "-c", "import torch; print('cuda' if torch.cuda.is_available() else ('mps' if hasattr(torch.backends, 'mps') and torch.backends.mps.is_available() else 'cpu'))"],
                capture_output=True,
                text=True,
                timeout=15,
                check=False,
            )
            accelerator = probe.stdout.strip() or (probe.stderr.strip()[:200] if probe.stderr else "Unknown")
            cuda = accelerator == "cuda"
        except (OSError, subprocess.TimeoutExpired):
            accelerator = "Python/PyTorch unavailable"
        return {
            "model": "Wan-AI/Wan2.2-Animate-14B",
            "configured": configured,
            "accelerator": accelerator,
            "cuda_available": cuda,
            "checkpoint_present": self.checkpoint.is_dir(),
            "process_checkpoint_present": process_checkpoint.is_dir(),
            "wan_repository_present": generate.is_file() and preprocess.is_file(),
            "ffmpeg_available": ffmpeg_available,
            "ffprobe_available": ffprobe_available,
            "note": (
                "Official Wan repository and Animate preprocessing assets are present."
                if configured
                else "Wan2.2 is not configured. Set WAN_REPO_DIR to the official checkout and WAN_CHECKPOINT_DIR to the Animate-14B directory containing process_checkpoint."
            ),
        }

    def _run(self, args: list[str], stage: str, report: Callable[[str], None]) -> None:
        report(stage)
        try:
            process = subprocess.Popen(
                args,
                cwd=self.repo,
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                bufsize=1,
                env=os.environ.copy(),
            )
        except OSError as exc:
            raise WorkerUnavailable(f"Could not start Wan2.2 runtime: {exc}") from exc
        tail: list[str] = []
        assert process.stdout is not None
        for line in process.stdout:
            line = line.rstrip()
            if line:
                tail.append(line)
                if len(tail) > 30:
                    tail.pop(0)
        code = process.wait()
        if code:
            raise RuntimeError(f"Wan2.2 {stage} exited with code {code}. Last output: {' | '.join(tail[-12:])}")

    def run(self, video: Path, reference: Path, mode: str, output_dir: Path, report: Callable[[str], None]) -> Path:
        state = self.status()
        if not state["configured"]:
            raise WorkerUnavailable(str(state["note"]))
        if not state["cuda_available"] and os.getenv("WAN_ALLOW_NON_CUDA", "false").lower() != "true":
            raise WorkerUnavailable(
                f"PyTorch CUDA is unavailable (detected {state['accelerator']}). Wan2.2 Animate 14B needs a compatible high-memory GPU host. Set WAN_ALLOW_NON_CUDA=true only for an intentional test on a supported non-CUDA runtime."
            )
        if not state["ffmpeg_available"] or not state["ffprobe_available"]:
            raise WorkerUnavailable("FFmpeg and ffprobe are required for source media validation.")

        output_dir.mkdir(parents=True, exist_ok=True)
        normalized_video = output_dir / "source.mp4"
        report("Validating and normalizing source video")
        transcode = subprocess.run(
            [
                "ffmpeg", "-y", "-v", "error", "-i", str(video), "-map", "0:v:0",
                "-an", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
                str(normalized_video),
            ],
            capture_output=True,
            text=True,
            check=False,
        )
        if transcode.returncode:
            raise RuntimeError(f"Source video could not be decoded by FFmpeg: {transcode.stderr[-1200:]}")
        probe = subprocess.run(
            ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,avg_frame_rate", "-of", "default=nw=1", str(normalized_video)],
            capture_output=True,
            text=True,
            check=False,
        )
        if probe.returncode:
            raise RuntimeError("FFprobe could not validate the normalized source video.")

        processed = output_dir / "processed"
        processed.mkdir(parents=True, exist_ok=True)
        preprocess = [
            self.python,
            "wan/modules/animate/preprocess/preprocess_data.py",
            "--ckpt_path",
            str(self.checkpoint / "process_checkpoint"),
            "--video_path",
            str(normalized_video),
            "--refer_path",
            str(reference),
            "--save_path",
            str(processed),
            "--resolution_area",
            "1280",
            "720",
        ]
        if mode == "replace":
            preprocess.extend(["--iterations", "3", "--k", "7", "--w_len", "1", "--h_len", "1", "--replace_flag"])
        else:
            preprocess.extend(["--retarget_flag", "--use_flux"])
        self._run(preprocess, "Preprocessing video, pose, face and masks", report)

        generate = [
            self.python,
            "generate.py",
            "--task",
            "animate-14B",
            "--ckpt_dir",
            str(self.checkpoint),
            "--src_root_path",
            str(processed),
            "--refert_num",
            "1",
        ]
        if mode == "replace":
            generate.extend(["--replace_flag", "--use_relighting_lora"])

        started = time.time() - 2
        self._run(generate, "Running Wan2.2 Animate 14B inference", report)

        candidates: list[Path] = []
        search_roots = (output_dir, processed, self.repo)
        for root in search_roots:
            if not root.exists():
                continue
            for path in root.rglob("*.mp4"):
                try:
                    if path.is_file() and path.stat().st_mtime >= started:
                        candidates.append(path)
                except OSError:
                    continue
        if not candidates:
            raise RuntimeError("Wan2.2 exited successfully but no newly-created MP4 was found. Check upstream output paths and logs.")

        final = output_dir / "result.mp4"
        source = max(candidates, key=lambda p: p.stat().st_mtime)
        if source.resolve() != final.resolve():
            shutil.copy2(source, final)
        return final
