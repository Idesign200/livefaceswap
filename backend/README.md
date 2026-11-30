# FaceStudio AI — real Wan2.2 batch inference

The existing React/MediaPipe studio remains in `src/`. The real GPU batch worker is in `backend/`; it calls the official Wan-Video/Wan2.2 CLI only. Open `/wan-studio.html` for a separate real-render interface.

## What is and is not implemented

- **Implemented:** FastAPI upload API, in-memory queue, subprocess/preprocessing/generation adapter, actual job status, output MP4 download, health/capability checks, a same-origin Node proxy, and a browser camera/upload UI.
- **Implemented on-device:** real MediaPipe face/pose/hands/segmentation, measured browser rendering FPS/latency, recording and 1:1 framing in the existing studio.
- **Not claimed as real:** live Wan2.2 inference. Wan2.2-Animate-14B is a batch video pipeline, not a low-latency webcam model.
- **Motion Mirror:** no authoritative repository/license/interface was verified, so no unverified backend is advertised or called.

## GPU service setup

1. Install FFmpeg and NVIDIA driver/CUDA/PyTorch compatible with the official Wan checkout.
2. Clone https://github.com/Wan-Video/Wan2.2 into a GPU host.
3. Download Wan2.2-Animate-14B and its `process_checkpoint` assets according to the model card and legal terms.
4. Create `backend/.env` from `backend/.env.example` and set absolute or working-directory-safe paths.
5. Install and start only on the GPU host:

```bash
python -m pip install -r backend/requirements.txt
set -a
. backend/.env
set +a
uvicorn main:app --app-dir backend --host 0.0.0.0 --port 8000
```

The adapter uses:

```text
python <WAN_REPO_DIR>/wan/modules/animate/preprocess/preprocess_data.py
python <WAN_REPO_DIR>/generate.py --task animate-14B ...
```

It refuses to launch the 14B worker on CPU/CUDA-unavailable hosts unless `WAN_ALLOW_NON_CUDA=true` is explicitly set for a supported test environment.

## Frontend/server setup

Set `WAN_API_URL` on the Node server to the FastAPI origin. Production example:

```text
WAN_API_URL=https://wan-worker.example.com
```

Then run:

```bash
npm install
npm run build
npm start
```

Or in development:

```bash
npm run dev
```

Open `/wan-studio.html`. Its API control defaults to the same origin and uses `/api/wan/*` on the Node server, which proxies to `WAN_API_URL`. You may also open it with `?api=https://wan-worker.example.com` for a direct HTTP cross-origin setup, provided CORS is configured exactly.

No paid API key is used. FastAPI and browser media are public only if intentionally deployed and protected; the output/job maps are process-local and reset when the worker restarts.
