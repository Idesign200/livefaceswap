from __future__ import annotations

import os
import shutil
import subprocess
import sys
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
        configured = generate.is_file() and preprocess.is_file() and self.checkpoint.is_dir()
        cuda = False
        accelerator = "Not detected"
        try:
            probe = subprocess.run(
                [self.python, "-c", "import torch; print('cuda' if torch.cuda.is_available() else ('mps' if hasattr(torch.backends, 'mps') and torch.backends.mps.is_available() else 'cpu'))"],
                capture_output=True, text=True, timeout=15, check=False,
            )
            accelerator = probe.stdout.strip() or "Unknown"
            cuda = accelerator == "cuda"
        except (OSError, subprocess.TimeoutExpired):
            accelerator = "Python/PyTorch unavailable"
        return {
            "model": "Wan-AI/Wan2.2-Animate-14B",
            "configured": configured,
            "accelerator": accelerator,
            "cuda_available": cuda,
            "checkpoint_present": self.checkpoint.is_dir(),
            "wan_repository_present": generate.is_file() and preprocess.is_file(),
            "note": "The 14B model is a batch video pipeline, not live webcam inference. No weights or GPU are bundled. On Apple Silicon use a compatible Diffusers/MPS setup; validate memory and model support before use." if configured else "Wan2.2 is not configured. Set WAN_REPO_DIR and WAN_CHECKPOINT_DIR to the official checkout and downloaded Animate-14B weights.",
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
                f"PyTorch CUDA is unavailable (detected {state['accelerator']}). Wan2.2 Animate 14B requires a compatible high-memory accelerator for practical inference. Configure a GPU host, or explicitly set WAN_ALLOW_NON_CUDA=true to attempt a potentially very slow/out-of-memory run."
            )
        output_dir.mkdir(parents=True, exist_ok=True)
        processed = output_dir / "processed"
        processed.mkdir(parents=True, exist_ok=True)
        preprocess = [
            self.python, "wan/modules/animate/preprocess/preprocess_data.py",
            "--ckpt_path", str(self.checkpoint / "process_checkpoint"),
            "--video_path", str(video), "--refer_path", str(reference),
            "--save_path", str(processed), "--resolution_area", "1280", "720",
        ]
        if mode == "replace":
            preprocess.extend(["--iterations", "3", "--k", "7", "--w_len", "1", "--h_len", "1", "--replace_flag"])
        else:
            preprocess.extend(["--retarget_flag", "--use_flux"])
        self._run(preprocess, "Preprocessing video, pose, face and masks", report)

        generate = [
            self.python, "generate.py", "--task", "animate-14B",
            "--ckpt_dir", str(self.checkpoint), "--src_root_path", str(processed), "--refert_num", "1",
        ]
        if mode == "replace":
            generate.extend(["--replace_flag", "--use_relighting_lora"])
        self._run(generate, "Running Wan2.2 Animate 14B inference", report)

        candidates = [p for p in output_dir.rglob("*.mp4") if p.is_file()]
        if not candidates:
            # The official CLI defaults its generated video into the source processing tree.
            candidates = [p for p in processed.rglob("*.mp4") if p.is_file()]
        if not candidates:
            raise RuntimeError("Wan2.2 exited successfully but no MP4 was found in the job output. Check the upstream CLI output configuration and logs.")
        final = output_dir / "result.mp4"
        source = max(candidates, key=lambda p: p.stat().st_mtime)
        if source.resolve() != final.resolve():
            shutil.copy2(source, final)
        return final
