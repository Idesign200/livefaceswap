interface FrameMetricMessage {
  type: 'frame-metric';
  latencyMs: number;
  timestamp: number;
  targetFps: number;
  qualityMode: 'performance' | 'balanced' | 'high';
}

interface ResetMessage {
  type: 'reset';
}

type WorkerInMessage = FrameMetricMessage | ResetMessage;

const frameTimestamps: number[] = [];
const latencyHistory: number[] = [];
let droppedFrames = 0;

self.onmessage = (event: MessageEvent<WorkerInMessage>) => {
  const msg = event.data;

  if (msg.type === 'reset') {
    frameTimestamps.length = 0;
    latencyHistory.length = 0;
    droppedFrames = 0;
    return;
  }

  if (msg.type === 'frame-metric') {
    const now = msg.timestamp;
    frameTimestamps.push(now);
    while (frameTimestamps.length > 0 && now - frameTimestamps[0] > 1000) {
      frameTimestamps.shift();
    }

    latencyHistory.push(msg.latencyMs);
    if (latencyHistory.length > 60) {
      latencyHistory.shift();
    }

    const budgetMs = 1000 / Math.max(15, msg.targetFps);
    if (msg.latencyMs > budgetMs * 1.35) {
      droppedFrames += 1;
    }

    const sorted = [...latencyHistory].sort((a, b) => a - b);
    const p95Index = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
    const p95LatencyMs = sorted[p95Index] || msg.latencyMs;

    // Adaptive Apple Silicon / thermal scaling recommendation
    let recommendedScale = 1.0;
    if (msg.qualityMode === 'performance') {
      recommendedScale = p95LatencyMs > 24 ? 0.75 : 0.85;
    } else if (msg.qualityMode === 'balanced') {
      recommendedScale = p95LatencyMs > 30 ? 0.8 : 1.0;
    } else {
      recommendedScale = p95LatencyMs > 38 ? 0.85 : 1.0;
    }

    self.postMessage({
      type: 'telemetry-update',
      fps: frameTimestamps.length,
      latencyMs: Number(msg.latencyMs.toFixed(1)),
      p95LatencyMs: Number(p95LatencyMs.toFixed(1)),
      recommendedScale,
      droppedFrames,
    });
  }
};
