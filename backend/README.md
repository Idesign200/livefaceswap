# FaceStudio AI — real Wan2.2 video inference

This folder adds a FastAPI job service that calls the **official Wan-Video/Wan2.2 repository** and the Wan2.2-Animate-14B preprocessing/generation commands. It does not claim the model is installed or running: `/health` and `/api/wan/capabilities` inspect the local runtime and checkpoint paths, and jobs fail with explicit diagnostics when unavailable.

## Model and feasibility

- Code and model license: the Wan2.2 repository states Apache-2.0 for its models. Check the current model card and the license of every preprocessing dependency/checkpoint before deployment or commercial use.
- The 14B Animate model is a batch video generation pipeline, not a low-latency live-webcam model. The official README documents preprocessing via `wan/modules/animate/preprocess/preprocess_data.py`, then `generate.py --task animate-14B`; replacement uses `--replace_flag --use_relighting_lora`. This service calls those documented interfaces.
- The official repo says PyTorch >=2.4.0. Its README lists 80GB VRAM for single-GPU 14B T2V/S2V examples and multi-GPU inference for larger configurations. It does not publish an Animate-specific minimum VRAM guarantee in the cited usage section. Plan for a compatible high-memory NVIDIA GPU and test the exact checkpoint/preprocessor stack. The service requires CUDA by default and deliberately refuses expensive CPU/MPS attempts unless `WAN_ALLOW_NON_CUDA=true` is set.
- Diffusers documents `WanAnimatePipeline` replacement inputs (reference image, pose video, face video, background video, mask video), plus animation mode. A native Diffusers path is available in the upstream project, but this adapter follows the official repository preprocessing and CLI flow so it does not invent preprocessed control videos.
- Motion Mirror could not be verified as an authoritative open-source model/repository with documented inference and license. It is not offered as an engine choice; substituting an unverified project would be misleading.
- Wan replacement has segmentation/mask-guided generation; it is not guaranteed pixel-identical background preservation, accurate fingers, or zero temporal artifacts. The result remains within the input frame dimensions/crop, but evaluate outputs before production.

## Install

1. Install FFmpeg and a PyTorch build compatible with your GPU/CUDA runtime.
2. Clone `https://github.com/Wan-Video/Wan2.2.git`, follow its current README and install its requirements in a dedicated environment (`torch >= 2.4.0`).
3. Download the Wan2.2-Animate-14B weights and required `process_checkpoint` assets according to the official model instructions. Point `WAN_CHECKPOINT_DIR` at the checkpoint directory containing `process_checkpoint`.
4. Install this API's dependencies in the same Python environment as Wan:

   ```bash
   python -m pip install -r backend/requirements.txt
   cp backend/.env.example backend/.env
   # Edit WAN_REPO_DIR, WAN_CHECKPOINT_DIR and FACESTUDIO_CORS_ORIGINS
   set -a; source backend/.env; set +a
   uvicorn main:app --app-dir backend --host 0.0.0.0 --port 8000
   ```

Health checks:

- `GET http://localhost:8000/health`
- `GET http://localhost:8000/api/wan/capabilities`

The API process and model environment should be isolated from the public internet or protected behind an authenticated reverse proxy before deployment. Jobs are held in process memory; use one API worker per GPU. Outputs live in `FACESTUDIO_DATA_DIR/outputs` and need an explicit retention policy. Uploaded media may contain sensitive biometric data.

## UI

Open `/wan-studio.html` from the existing Vite/Express app. Set the API URL to the FastAPI origin (for example `http://localhost:8000`) and allow that exact origin in `FACESTUDIO_CORS_ORIGINS`. The panel supports video uploads or real webcam recording, a reference image, actual queued status polling, and an output link only after a real MP4 exists. Webcam permission is requested only after pressing **Start camera**.

Wan is not real-time. For live previews, the existing browser MediaPipe/WebGL engine is a distinct lightweight landmark/mesh renderer and should not be presented as Wan generation. Use the batch panel for actual Wan-generated clips.

## API

`POST /api/wan/jobs` multipart form fields `video`, `reference`, and `mode` (`replace` or `animate`) returns HTTP 202 and a job ID. Poll `GET /api/wan/jobs/{id}`. Download the generated MP4 from the returned `output_url` only when status is `succeeded`. The stage and failures come from the actual preprocessing/generation process; there is no simulated completion state.

For debugging only, the last lines of upstream output are attached to a failed job. Avoid returning verbose logs from an internet-facing deployment.
