import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Download,
  Film,
  Mic,
  Pause,
  Play,
  Square,
  Trash2,
  Video,
} from 'lucide-react';
import { getRecordingBlob } from '../lib/recordingStore';
import {
  ResolutionPreset,
  StudioSettings,
  VideoRecordingItem,
} from '../types/studio';

interface RecordingStudioViewProps {
  cameraActive: boolean;
  swapActive: boolean;
  recordingActive: boolean;
  recordingPaused: boolean;
  recordingElapsedMs: number;
  recordings: VideoRecordingItem[];
  micDevices: MediaDeviceInfo[];
  settings: StudioSettings;
  supportedMimeTypes: string[];
  selectedFormatMime: string;
  masterCanvas: HTMLCanvasElement | null;
  onSelectFormatMime: (mime: string) => void;
  onUpdateSettings: (patch: Partial<StudioSettings>) => void;
  onStartCamera: () => void;
  onStartRecording: () => void;
  onPauseRecording: () => void;
  onResumeRecording: () => void;
  onStopRecording: () => void;
  onDeleteRecording: (id: string) => Promise<void>;
}

export const RecordingStudioView: React.FC<RecordingStudioViewProps> = ({
  cameraActive,
  swapActive,
  recordingActive,
  recordingPaused,
  recordingElapsedMs,
  recordings,
  micDevices,
  settings,
  supportedMimeTypes,
  selectedFormatMime,
  masterCanvas,
  onSelectFormatMime,
  onUpdateSettings,
  onStartCamera,
  onStartRecording,
  onPauseRecording,
  onResumeRecording,
  onStopRecording,
  onDeleteRecording,
}) => {
  const monitorCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [previewRecording, setPreviewRecording] = useState<VideoRecordingItem | null>(
    null
  );
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    let rafId = 0;
    const drawLoop = () => {
      const target = monitorCanvasRef.current;
      if (target && masterCanvas && masterCanvas.width > 0 && cameraActive) {
        if (target.width !== masterCanvas.width || target.height !== masterCanvas.height) {
          target.width = masterCanvas.width;
          target.height = masterCanvas.height;
        }
        const ctx = target.getContext('2d');
        if (ctx) ctx.drawImage(masterCanvas, 0, 0);
      }
      rafId = requestAnimationFrame(drawLoop);
    };
    rafId = requestAnimationFrame(drawLoop);
    return () => cancelAnimationFrame(rafId);
  }, [masterCanvas, cameraActive]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleLoadPreview = async (rec: VideoRecordingItem) => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    const localRec = await getRecordingBlob(rec.id);
    if (!localRec) {
      setPreviewRecording(rec);
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(localRec.blob);
    setPreviewRecording(rec);
    setPreviewUrl(url);
  };

  const handleDownload = async (rec: VideoRecordingItem) => {
    const localRec = await getRecordingBlob(rec.id);
    if (!localRec) return;
    const url = URL.createObjectURL(localRec.blob);
    const a = document.createElement('a');
    const ext = localRec.mimeType.includes('mp4') ? 'mp4' : 'webm';
    a.href = url;
    a.download = `${rec.title.replace(/[^a-zA-Z0-9_-]/g, '_')}.${ext}`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const formatTimer = (ms: number) => {
    const totalTenths = Math.floor(ms / 100);
    const tenths = totalTenths % 10;
    const totalSec = Math.floor(totalTenths / 10);
    const min = String(Math.floor(totalSec / 60)).padStart(2, '0');
    const sec = String(totalSec % 60).padStart(2, '0');
    return `${min}:${sec}.${tenths}`;
  };

  const formatBytes = (bytes: number) => {
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  return (
    <div className="p-4 sm:p-6 max-w-[1440px] mx-auto space-y-5 sm:space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Live Capture Deck */}
        <section className="lg:col-span-8 rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#131620] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-display font-semibold text-zinc-900 dark:text-white">
                Transformed Stream Capture
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Records the AI-swapped WebGL output canvas synchronized with your selected microphone
              </p>
            </div>
            <div className="text-sm font-mono font-semibold text-zinc-900 dark:text-white px-3 py-1.5 rounded-lg bg-zinc-100 dark:bg-[#0D0F16] border border-zinc-200 dark:border-white/[0.08]">
              {formatTimer(recordingElapsedMs)}
            </div>
          </div>

          <div className="aspect-video rounded-xl overflow-hidden bg-[#090A0F] border border-zinc-200 dark:border-white/10 flex items-center justify-center relative">
            {cameraActive ? (
              <canvas
                ref={monitorCanvasRef}
                className="w-full h-full object-contain"
              />
            ) : (
              <div className="text-center space-y-3 p-6">
                <Camera className="w-7 h-7 text-zinc-500 mx-auto" />
                <p className="text-xs text-zinc-400">
                  Start your camera in Live Studio or click below to activate video capture.
                </p>
                <button
                  type="button"
                  onClick={onStartCamera}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-violet-600 hover:bg-violet-500 text-white"
                >
                  Start Camera
                </button>
              </div>
            )}

            {recordingActive && (
              <div className="absolute top-3 left-3 px-3 py-1.5 rounded-lg bg-black/75 border border-rose-500/40 text-xs font-mono text-white flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-rose-500" />
                {recordingPaused ? 'PAUSED' : 'RECORDING SWAPPED STREAM'}
              </div>
            )}

            {cameraActive && !swapActive && (
              <div className="absolute bottom-3 left-3 px-3 py-1.5 rounded-lg bg-amber-500/20 border border-amber-500/40 text-xs text-amber-200">
                Tip: Start Face Swap in Live Studio to record transformed faces rather than pass-through video.
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {!recordingActive ? (
              <button
                type="button"
                disabled={!cameraActive}
                onClick={onStartRecording}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                <Video className="w-3.5 h-3.5" />
                Start Recording
              </button>
            ) : (
              <>
                {recordingPaused ? (
                  <button
                    type="button"
                    onClick={onResumeRecording}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    Resume
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onPauseRecording}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium border border-zinc-300 dark:border-white/15 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-white/[0.06]"
                  >
                    <Pause className="w-3.5 h-3.5" />
                    Pause
                  </button>
                )}
                <button
                  type="button"
                  onClick={onStopRecording}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-zinc-900 dark:bg-white text-white dark:text-zinc-900"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  Stop & Save
                </button>
              </>
            )}
          </div>
        </section>

        {/* Capture Format & Audio Settings */}
        <section className="lg:col-span-4 rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#131620] p-5 space-y-4">
          <h3 className="text-sm font-display font-semibold text-zinc-900 dark:text-white">
            Capture Configuration
          </h3>

          <div className="space-y-1.5">
            <label
              htmlFor="rec-mic-select"
              className="flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              <Mic className="w-3.5 h-3.5 text-violet-500" />
              Microphone Input
            </label>
            <select
              id="rec-mic-select"
              value={settings.preferredMicId}
              onChange={(e) => onUpdateSettings({ preferredMicId: e.target.value })}
              className="w-full min-h-[42px] px-3 py-2 rounded-lg text-xs bg-zinc-50 dark:bg-[#0D0F16] border border-zinc-300 dark:border-white/15 text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500"
            >
              <option value="">Default Device Microphone</option>
              <option value="none">Video Only (Mute Audio)</option>
              {micDevices.map((m, idx) => (
                <option key={m.deviceId || idx} value={m.deviceId}>
                  {m.label || `Microphone ${idx + 1}`}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="rec-res-select"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              Capture Resolution
            </label>
            <select
              id="rec-res-select"
              value={settings.resolution}
              onChange={(e) =>
                onUpdateSettings({
                  resolution: e.target.value as ResolutionPreset,
                })
              }
              className="w-full px-3 py-2 rounded-lg text-xs bg-zinc-50 dark:bg-[#0D0F16] border border-zinc-300 dark:border-white/15 text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500"
            >
              <option value="480p">480p (Mobile / Low Thermal)</option>
              <option value="720p">720p HD</option>
              <option value="1080p">1080p Full HD</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="rec-format-select"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              Container &amp; Codec (Browser Supported)
            </label>
            <select
              id="rec-format-select"
              value={selectedFormatMime}
              onChange={(e) => onSelectFormatMime(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 rounded-lg text-xs bg-zinc-50 dark:bg-[#0D0F16] border border-zinc-300 dark:border-white/15 text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500"
            >
              {supportedMimeTypes.map((mime) => (
                <option key={mime} value={mime}>
                  {mime.includes('mp4') ? `MP4 (${mime})` : `WebM (${mime})`}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              MP4 (H.264) is selected automatically on Safari / iPhone 15 Plus; WebM VP9/VP8 is used on Chrome / Edge.
            </p>
          </div>
        </section>
      </div>

      {/* Preview Player & Saved Recordings List */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#131620] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-display font-semibold text-zinc-900 dark:text-white">
              Saved Clips ({recordings.length})
            </h3>
          </div>

          {recordings.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <Film className="w-6 h-6 text-zinc-400 mx-auto" />
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                No clips recorded yet. Start your camera and press Start Recording above.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-zinc-200 dark:divide-white/[0.06]">
              {recordings.map((rec) => (
                <div
                  key={rec.id}
                  className="py-3 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-zinc-900 dark:text-white truncate">
                      {rec.title}
                    </div>
                    <div className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono">
                      {rec.faceReferenceName} · {rec.resolution} ·{' '}
                      {(rec.durationMs / 1000).toFixed(1)}s · {formatBytes(rec.sizeBytes)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleLoadPreview(rec)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-zinc-100 dark:bg-white/[0.06] text-zinc-800 dark:text-zinc-200 hover:bg-violet-500/15"
                    >
                      <Play className="w-3 h-3" />
                      Preview
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDownload(rec)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-violet-600 hover:bg-violet-500 text-white"
                    >
                      <Download className="w-3 h-3" />
                      Download
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDeleteRecording(rec.id)}
                      className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-500 hover:bg-rose-500/10"
                      title="Delete recording"
                      aria-label={`Delete ${rec.title}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="lg:col-span-5 rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#131620] p-5 space-y-3">
          <h3 className="text-sm font-display font-semibold text-zinc-900 dark:text-white">
            Clip Playback Preview
          </h3>
          {previewUrl && previewRecording ? (
            <div className="space-y-2">
              <video
                src={previewUrl}
                controls
                playsInline
                className="w-full max-h-[55dvh] rounded-lg bg-[#090A0F] object-contain"
              />
              <div className="text-xs text-zinc-500 dark:text-zinc-400 font-mono">
                {previewRecording.title} · {previewRecording.mimeType}
              </div>
            </div>
          ) : (
            <div className="aspect-video rounded-lg bg-zinc-50 dark:bg-[#0D0F16] border border-dashed border-zinc-300 dark:border-white/10 flex items-center justify-center p-6 text-center text-xs text-zinc-500 dark:text-zinc-400">
              {previewRecording
                ? 'Video blob is stored on the original recording device only.'
                : 'Select Preview on any saved clip to play it back here.'}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
