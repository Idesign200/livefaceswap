# FaceStudio AI GPU worker

The GPU host needs Docker with the NVIDIA Container Toolkit and an NVIDIA GPU.

## Run

```bash
mkdir -p ../Wan2.2-Animate-14B
# Download Wan-AI/Wan2.2-Animate-14B and process_checkpoint into ../Wan2.2-Animate-14B.
# Do not copy secret credentials into this repository.

cd backend
docker compose up --build -d
curl http://localhost:8000/health
```

The container contains the official Wan2.2 repository and dependencies. It mounts the Animate-14B checkpoint from `../Wan2.2-Animate-14B` at `/models/Wan2.2-Animate-14B`.

Set `WAN_CHECKPOINT_DIR=/models/Wan2.2-Animate-14B` automatically; `/opt/Wan2.2` is used as the repository checkout.

## Frontend

Run the Node server with:

```bash
WAN_API_URL=http://localhost:8000 npm start
```

Open `http://localhost:3000/wan-render.html`.

The status panel only reports ready after CUDA, FFmpeg, the Wan repository, and `process_checkpoint` are all detected. A successful status does not mean weights completed generation until an MP4 is produced.
