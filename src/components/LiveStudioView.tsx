import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Camera,
  CameraOff,
  Eye,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Square,
  SwitchCamera,
  Trash2,
  Upload,
  Video,
} from 'lucide-react';
import { DeviceOptimizationProfile } from '../lib/deviceProfile';
import {
  BackendCapabilities,
  EngineMode,
  FaceReferenceItem,
  FramingType,
  PreviewCompareMode,
  ProcessingQuality,
  ResolutionPreset,
  StudioMode,
  StudioSettings,
  TelemetrySnapshot,
} from '../types/studio';

interface LiveStudioViewProps {
  faces: FaceReferenceItem[];
  selectedFace: FaceReferenceItem | null;
  cameraDevices: MediaDeviceInfo[];
  cameraActive: boolean;
  cameraError: string | null;
  swapActive: boolean;
  swapPaused: boolean;
  aiModelReady: boolean;
  aiModelError: string | null;
  settings: StudioSettings;
  compareMode: PreviewCompareMode;
  telemetry: TelemetrySnapshot;
  backendCapabilities: BackendCapabilities | null;
  deviceProfile: DeviceOptimizationProfile;
  recordingActive: boolean;
  recordingPaused: boolean;
  recordingElapsedMs: number;
  masterCanvas: HTMLCanvasElement | null;
  overlayCanvas: HTMLCanvasElement | null;
  onSelectFace: (faceId: string) => void;
  onDeleteFace: (faceId: string) => void;
  onOpenUpload: () => void;
  onStartCamera: () => void;
  onStopCamera: () => void;
  onFlipCamera: () => void;
  onStartSwap: () => void;
  onPauseSwap: () => void;
  onResumeSwap: () => void;
  onStopSwap: () => void;
  onSetCompareMode: (mode: PreviewCompareMode) => void;
  onUpdateSettings: (patch: Partial<StudioSettings>) => void;
  onResetBackgroundPlate: () => void;
  onStartRecording: () => void;
  onStopRecording: () => void;
}

const FRAMING_LABEL: Record<FramingType, string> = {
  face: 'Face Only',
  'half-body': 'Half Body',
  'full-body': 'Full Body',
};

export const LiveStudioView: React.FC<LiveStudioViewProps> = ({
  faces,
  selectedFace,
  cameraDevices,
  cameraActive,
  cameraError,
  swapActive,
  swapPaused,
  aiModelReady,
  aiModelError,
  settings,
  compareMode,
  telemetry,
  backendCapabilities,
  deviceProfile,
  recordingActive,
  recordingElapsedMs,
  masterCanvas,
  overlayCanvas,
  onSelectFace,
  onDeleteFace,
  onOpenUpload,
  onStartCamera,
  onStopCamera,
  onFlipCamera,
  onStartSwap,
  onPauseSwap,
  onResumeSwap,
  onStopSwap,
  onSetCompareMode,
  onUpdateSettings,
  onResetBackgroundPlate,
  onStartRecording,
  onStopRecording,
}) => {
  const displayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const firstFullBodySample = faces.find((f) => f.framingType === 'full-body') || null;
  const isFaceOnlyInFullMode =
    settings.studioMode === 'full-human' && selectedFace?.framingType === 'face';

  useEffect(() => {
    let rafId = 0;
    const renderLoop = () => {
      const target = displayCanvasRef.current;
      if (target && masterCanvas && masterCanvas.width > 0 && cameraActive) {
        if (target.width !== masterCanvas.width || target.height !== masterCanvas.height) {
          target.width = masterCanvas.width;
          target.height = masterCanvas.height;
        }
        const ctx = target.getContext('2d');
        if (ctx) {
          ctx.drawImage(masterCanvas, 0, 0);
          if (
            settings.showPoseOverlay &&
            settings.studioMode === 'full-human' &&
            swapActive &&
            !swapPaused &&
            overlayCanvas &&
            overlayCanvas.width > 0
          ) {
            ctx.drawImage(overlayCanvas, 0, 0, target.width, target.height);
          }
        }
      }
      rafId = requestAnimationFrame(renderLoop);
    };
    rafId = requestAnimationFrame(renderLoop);
    return () => cancelAnimationFrame(rafId);
  }, [
    masterCanvas,
    overlayCanvas,
    cameraActive,
    settings.showPoseOverlay,
    settings.studioMode,
    swapActive,
    swapPaused,
  ]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = async () => {
    if (!stageContainerRef.current) return;
    if (!document.fullscreenElement) {
      await stageContainerRef.current.requestFullscreen();
    } else {
      await document.exitFullscreen();
    }
  };

  const formatTimer = (ms: number) => {
    const totalSec = Math.floor(ms / 1000);
    const min = String(Math.floor(totalSec / 60)).padStart(2, '0');
    const sec = String(totalSec % 60).padStart(2, '0');
    return `${min}:${sec}`;
  };

  const neuralReachable = Boolean(backendCapabilities?.neuralBackend.reachable);

  const stageAspectClass = 'aspect-[4/3] sm:aspect-video w-full';

  return (
    <div className="h-full grid grid-cols-1 md:grid-cols-2 xl:flex xl:flex-row gap-4 p-3 sm:p-4 max-w-[1600px] mx-auto">
      {/* LEFT PANEL (Desktop) / Horizontal Subject Selector (Mobile & Tablet) */}
      <section className="order-2 xl:order-1 w-full xl:w-72 shrink-0 rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#131620] p-3.5 sm:p-4 flex flex-col gap-3 sm:gap-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-display font-semibold text-zinc-900 dark:text-white">
            Subject Reference
          </h2>
          <button
            type="button"
            onClick={onOpenUpload}
            className="inline-flex items-center gap-1.5 px-3 min-h-[38px] xl:min-h-0 xl:py-1.5 rounded-lg text-xs font-medium bg-violet-600 hover:bg-violet-500 text-white transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            Upload
          </button>
        </div>

        {selectedFace ? (
          <div className="hidden xl:block space-y-2 pb-3 border-b border-zinc-200 dark:border-white/[0.08]">
            <div className="aspect-[4/5] w-full rounded-lg overflow-hidden bg-[#090A0F] border border-zinc-200 dark:border-white/10">
              <img
                src={selectedFace.imageDataUrl}
                alt={selectedFace.name}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover object-top"
              />
            </div>
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-zinc-900 dark:text-white truncate">
                  {selectedFace.name}
                </div>
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                  {FRAMING_LABEL[selectedFace.framingType || 'face']} · {(selectedFace.angle || 'front').toUpperCase()} · Q{selectedFace.qualityScore}
                </div>
              </div>
              {!selectedFace.isBuiltInSample && (
                <button
                  type="button"
                  onClick={() => onDeleteFace(selectedFace.id)}
                  className="p-1.5 rounded text-zinc-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors shrink-0"
                  title="Remove reference"
                  aria-label="Remove reference"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="p-4 rounded-lg border border-dashed border-zinc-300 dark:border-white/15 text-center text-xs text-zinc-500 dark:text-zinc-400">
            Select or upload a reference subject to begin
          </div>
        )}

        {/* Mobile Horizontal Thumb Strip (< xl) */}
        <div className="xl:hidden flex items-center gap-2.5 overflow-x-auto pb-1">
          {faces.map((face) => {
            const isSelected = selectedFace?.id === face.id;
            return (
              <button
                key={face.id}
                type="button"
                onClick={() => onSelectFace(face.id)}
                className={`shrink-0 w-20 rounded-lg overflow-hidden border text-left transition-all ${
                  isSelected
                    ? 'border-violet-500 ring-2 ring-violet-500/40'
                    : 'border-zinc-200 dark:border-white/[0.08]'
                }`}
              >
                <div className="aspect-[4/5] bg-[#090A0F]">
                  <img
                    src={face.imageDataUrl}
                    alt={face.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover object-top"
                  />
                </div>
                <div className="px-1.5 py-1 bg-zinc-50 dark:bg-[#0D0F16] text-[10px] font-medium text-zinc-900 dark:text-white truncate">
                  {face.name.split('·')[0].trim()}
                </div>
              </button>
            );
          })}
        </div>

        {/* Desktop Vertical Saved References List (xl+) */}
        <div className="hidden xl:flex flex-1 min-h-0 flex-col gap-2">
          <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
            Saved References ({faces.length})
          </div>
          <div className="space-y-1.5 overflow-y-auto max-h-[320px] pr-1">
            {faces.map((face) => {
              const isSelected = selectedFace?.id === face.id;
              return (
                <div
                  key={face.id}
                  className={`flex items-center justify-between gap-2 p-2 rounded-lg border transition-colors ${
                    isSelected
                      ? 'border-violet-500 bg-violet-500/10'
                      : 'border-zinc-200 dark:border-white/[0.06] hover:border-zinc-300 dark:hover:border-white/15 bg-zinc-50 dark:bg-[#0D0F16]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectFace(face.id)}
                    className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                  >
                    <img
                      src={face.imageDataUrl}
                      alt={face.name}
                      referrerPolicy="no-referrer"
                      className="w-9 h-11 rounded-md object-cover object-top shrink-0 bg-[#090A0F]"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-zinc-900 dark:text-white truncate">
                        {face.name}
                      </div>
                      <div className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                        {FRAMING_LABEL[face.framingType || 'face']} · Q{face.qualityScore}
                      </div>
                    </div>
                  </button>
                  {!face.isBuiltInSample && (
                    <button
                      type="button"
                      onClick={() => onDeleteFace(face.id)}
                      className="p-1.5 rounded text-zinc-400 hover:text-rose-500 transition-colors shrink-0"
                      title="Delete reference"
                      aria-label={`Delete ${face.name}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* CENTRE PANEL: Live Camera & Full-Body Output Viewport (first on mobile/tablet) */}
      <section className="order-1 md:col-span-2 xl:order-2 xl:flex-1 min-w-0 rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#131620] p-3.5 sm:p-4 flex flex-col gap-3 sm:gap-3.5">
        {/* Top Mode & Compare Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {/* Mode Switcher: Mode B Full Human vs Mode A Face Swap */}
            <div className="flex items-center gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-[#0D0F16] border border-zinc-200 dark:border-white/[0.08]">
              {(
                [
                  { id: 'full-human', label: 'Mode B · Full Human' },
                  { id: 'face-swap', label: 'Mode A · Face Only' },
                ] as Array<{ id: StudioMode; label: string }>
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onUpdateSettings({ studioMode: m.id })}
                  className={`px-2.5 sm:px-3 min-h-[34px] rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    settings.studioMode === m.id
                      ? 'bg-gradient-to-r from-violet-600 to-blue-600 text-white shadow-sm'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {/* Compare Toggle */}
            <div className="flex items-center gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-[#0D0F16] border border-zinc-200 dark:border-white/[0.08]">
              {(
                [
                  { id: 'swapped', label: 'Output' },
                  { id: 'split', label: 'Split' },
                  { id: 'original', label: 'Original' },
                ] as const
              ).map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => onSetCompareMode(mode.id)}
                  className={`px-2.5 min-h-[34px] rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    compareMode === mode.id
                      ? 'bg-white dark:bg-white/15 text-zinc-900 dark:text-white shadow-sm'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                  }`}
                >
                  {mode.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-3 text-[11px] sm:text-xs font-mono text-zinc-600 dark:text-zinc-300 tabular-nums">
            <span>
              FPS:{' '}
              <strong className="text-zinc-900 dark:text-white">
                {cameraActive ? telemetry.fps : 0}
              </strong>
            </span>
            <span>
              Lat:{' '}
              <strong className="text-zinc-900 dark:text-white">
                {cameraActive ? `${telemetry.latencyMs.toFixed(1)}ms` : '0ms'}
              </strong>
            </span>
            <span className="hidden sm:inline">
              Track:{' '}
              <strong
                className={
                  swapActive && !swapPaused && (telemetry.faceDetected || telemetry.poseDetected)
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-zinc-500'
                }
              >
                {swapActive && !swapPaused
                  ? telemetry.poseDetected || telemetry.faceDetected
                    ? 'Locked'
                    : 'Searching'
                  : 'Idle'}
              </strong>
            </span>
          </div>
        </div>

        {/* Face-only in Mode B Advisory Banner */}
        {isFaceOnlyInFullMode && (
          <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-700 dark:text-amber-300 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-start gap-2 min-w-0 flex-1">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                <strong>Face-only reference selected:</strong> Shoulders, torso, arms, and clothing cannot be replaced from a face portrait alone. Select or upload a half-body or full-body photo for Mode B, or switch to Mode A.
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {firstFullBodySample && (
                <button
                  type="button"
                  onClick={() => onSelectFace(firstFullBodySample.id)}
                  className="px-2.5 py-1.5 rounded-md text-[11px] font-semibold bg-amber-500 text-black hover:bg-amber-400 transition-colors whitespace-nowrap"
                >
                  Use Full-Body Sample
                </button>
              )}
              <button
                type="button"
                onClick={onOpenUpload}
                className="px-2.5 py-1.5 rounded-md text-[11px] font-medium border border-amber-500/40 hover:bg-amber-500/15 transition-colors whitespace-nowrap"
              >
                Upload Full Body
              </button>
            </div>
          </div>
        )}

        {/* Main Full-Body / Live Viewport Stage */}
        <div className="w-full rounded-xl bg-[#090A0F] border border-zinc-200 dark:border-white/10 flex items-center justify-center overflow-hidden">
          <div
            ref={stageContainerRef}
            className={`relative flex items-center justify-center overflow-hidden bg-[#090A0F] ${stageAspectClass}`}
          >
            {cameraActive ? (
            <>
              <canvas
                ref={displayCanvasRef}
                className="w-full h-full object-contain"
              />
              {compareMode === 'split' && swapActive && (
                <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-white/70 flex flex-col justify-between py-3">
                  <span className="-translate-x-full pr-2 text-[11px] font-medium text-white/90 drop-shadow">
                    Original
                  </span>
                  <span className="pl-2 text-[11px] font-medium text-violet-300 drop-shadow">
                    {settings.studioMode === 'full-human' ? 'Replaced' : 'Swapped'}
                  </span>
                </div>
              )}
            </>
          ) : (
            <div className="p-5 sm:p-8 text-center max-w-md space-y-3 sm:space-y-4">
              <div className="w-11 h-11 rounded-xl bg-white/[0.05] border border-white/10 flex items-center justify-center mx-auto text-zinc-400">
                <Camera className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm sm:text-base font-display font-semibold text-white">
                  Camera is off by default
                </h3>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  Tap Start Camera to grant webcam permission. Step back briefly when starting Mode B so the clean background plate captures your room cleanly.
                </p>
              </div>
              <button
                type="button"
                onClick={onStartCamera}
                className="inline-flex items-center gap-2 px-4 min-h-[44px] rounded-lg text-xs font-semibold bg-violet-600 hover:bg-violet-500 text-white transition-colors"
              >
                <Camera className="w-4 h-4" />
                Start Camera
              </button>
            </div>
          )}

          {recordingActive && (
            <div className="absolute top-3 left-3 px-3 py-1.5 rounded-lg bg-black/75 border border-rose-500/40 text-xs font-mono text-white flex items-center gap-2 tabular-nums">
              <span className="w-2 h-2 rounded-full bg-rose-500" />
              REC {formatTimer(recordingElapsedMs)}
            </div>
          )}

            <button
              type="button"
              onClick={toggleFullscreen}
              className="absolute bottom-3 right-3 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg bg-black/70 border border-white/15 text-zinc-200 hover:text-white hover:bg-black/90 transition-colors"
              title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen Mode'}
              aria-label={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen Mode'}
            >
              {isFullscreen ? (
                <Minimize2 className="w-4 h-4" />
              ) : (
                <Maximize2 className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>

        {/* Error Banners */}
        {(cameraError || aiModelError) && (
          <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-500 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{cameraError || aiModelError}</span>
          </div>
        )}

        {/* Primary Transport Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            {!cameraActive ? (
              <button
                type="button"
                onClick={onStartCamera}
                className="inline-flex items-center gap-2 px-3.5 min-h-[44px] sm:min-h-[38px] rounded-lg text-xs font-semibold bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
              >
                <Camera className="w-3.5 h-3.5" />
                Start Camera
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onStopCamera}
                  className="inline-flex items-center gap-2 px-3.5 min-h-[44px] sm:min-h-[38px] rounded-lg text-xs font-medium border border-zinc-300 dark:border-white/15 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-white/[0.06] transition-colors whitespace-nowrap shrink-0"
                >
                  <CameraOff className="w-3.5 h-3.5" />
                  Stop Cam
                </button>
                {deviceProfile.supportsCameraFlip && (
                  <button
                    type="button"
                    onClick={onFlipCamera}
                    className="inline-flex items-center gap-1.5 px-3 min-h-[44px] sm:min-h-[38px] rounded-lg text-xs font-medium border border-zinc-300 dark:border-white/15 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-white/[0.06] transition-colors whitespace-nowrap shrink-0"
                    title="Switch Front / Rear Camera"
                  >
                    <SwitchCamera className="w-3.5 h-3.5" />
                    <span>{settings.cameraFacing === 'user' ? 'Rear' : 'Front'}</span>
                  </button>
                )}
              </>
            )}

            {!swapActive ? (
              <button
                type="button"
                disabled={!selectedFace || !aiModelReady}
                onClick={onStartSwap}
                className="inline-flex items-center gap-2 px-4 min-h-[44px] sm:min-h-[38px] rounded-lg text-xs font-semibold bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 text-white disabled:opacity-40 disabled:cursor-not-allowed transition-all whitespace-nowrap shrink-0"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                {aiModelReady
                  ? settings.studioMode === 'full-human'
                    ? 'Start Human Replacement'
                    : 'Start Face Swap'
                  : 'Loading AI...'}
              </button>
            ) : (
              <>
                {swapPaused ? (
                  <button
                    type="button"
                    onClick={onResumeSwap}
                    className="inline-flex items-center gap-1.5 px-3.5 min-h-[44px] sm:min-h-[38px] rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white transition-colors whitespace-nowrap shrink-0"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    Resume
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onPauseSwap}
                    className="inline-flex items-center gap-1.5 px-3.5 min-h-[44px] sm:min-h-[38px] rounded-lg text-xs font-medium border border-zinc-300 dark:border-white/15 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-white/[0.06] transition-colors whitespace-nowrap shrink-0"
                  >
                    <Pause className="w-3.5 h-3.5" />
                    Pause
                  </button>
                )}
                <button
                  type="button"
                  onClick={onStopSwap}
                  className="inline-flex items-center gap-1.5 px-3.5 min-h-[44px] sm:min-h-[38px] rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white transition-colors whitespace-nowrap shrink-0"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  Stop
                </button>
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            {settings.studioMode === 'full-human' && cameraActive && (
              <button
                type="button"
                onClick={onResetBackgroundPlate}
                className="inline-flex items-center gap-1.5 px-3 min-h-[44px] sm:min-h-[38px] rounded-lg text-xs font-medium border border-zinc-300 dark:border-white/15 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-white/[0.06] transition-colors whitespace-nowrap shrink-0"
                title="Re-capture clean room background plate"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Recalibrate BG</span>
              </button>
            )}

            {recordingActive ? (
              <button
                type="button"
                onClick={onStopRecording}
                className="inline-flex items-center gap-1.5 px-3.5 min-h-[44px] sm:min-h-[38px] rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white transition-colors whitespace-nowrap shrink-0"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                Stop Rec
              </button>
            ) : (
              <button
                type="button"
                disabled={!cameraActive}
                onClick={onStartRecording}
                className="inline-flex items-center gap-1.5 px-3.5 min-h-[44px] sm:min-h-[38px] rounded-lg text-xs font-medium border border-zinc-300 dark:border-white/15 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-white/[0.06] disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
              >
                <Video className="w-3.5 h-3.5 text-rose-500" />
                Record
              </button>
            )}
          </div>
        </div>

        {/* Live Holistic Visible-Region Tracking & Background Telemetry */}
        <div className="pt-2 border-t border-zinc-200 dark:border-white/[0.06] space-y-1.5 text-[11px] font-mono text-zinc-500 dark:text-zinc-400 tabular-nums">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="truncate">
              {settings.engineMode === 'remote-onnx'
                ? neuralReachable
                  ? 'GPU Neural Human Synthesis Connected'
                  : 'GPU Backend Unconfigured · On-Device 1:1 Camera-Matched Active'
                : telemetry.backendLabel}
            </span>
            <span>
              {telemetry.outputWidth}×{telemetry.outputHeight} · Match Cam 1:1 · Pose: {telemetry.poseKeypointCount}/33 · BG Kept: {telemetry.backgroundPreservedPct}%
            </span>
          </div>
          {settings.studioMode === 'full-human' && swapActive && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px]">
              <span>
                <strong className="text-emerald-600 dark:text-emerald-400">Visible Replaced:</strong>{' '}
                {telemetry.visibleBodyZones.length > 0
                  ? telemetry.visibleBodyZones.join(' · ')
                  : 'Searching'}
              </span>
              <span className="text-zinc-500 dark:text-zinc-400">
                Original crop, zoom &amp; room background preserved
              </span>
            </div>
          )}
        </div>
      </section>

      {/* RIGHT PANEL: AI Synthesis, Blending & Camera Controls */}
      <section className="order-3 w-full xl:w-80 shrink-0 rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#131620] p-4 space-y-4">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="w-4 h-4 text-violet-500" />
          <h2 className="text-sm font-display font-semibold text-zinc-900 dark:text-white">
            Synthesis &amp; Camera Controls
          </h2>
        </div>

        {/* AI Processing Quality */}
        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
            AI Processing Quality
          </label>
          <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-[#0D0F16] border border-zinc-200 dark:border-white/[0.08]">
            {(
              [
                { id: 'performance', label: 'Perf' },
                { id: 'balanced', label: 'Balanced' },
                { id: 'high', label: 'High' },
              ] as Array<{ id: ProcessingQuality; label: string }>
            ).map((q) => (
              <button
                key={q.id}
                type="button"
                onClick={() => onUpdateSettings({ processingQuality: q.id })}
                className={`min-h-[38px] rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  settings.processingQuality === q.id
                    ? 'bg-white dark:bg-violet-600 text-zinc-900 dark:text-white shadow-sm'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                }`}
              >
                {q.label}
              </button>
            ))}
          </div>
        </div>

        {/* Engine Adapter */}
        <div className="space-y-1.5">
          <label
            htmlFor="engine-mode-select"
            className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
          >
            AI Inference Pipeline
          </label>
          <select
            id="engine-mode-select"
            value={settings.engineMode}
            onChange={(e) =>
              onUpdateSettings({ engineMode: e.target.value as EngineMode })
            }
            className="w-full min-h-[42px] px-3 py-2 rounded-lg text-xs bg-zinc-50 dark:bg-[#0D0F16] border border-zinc-300 dark:border-white/15 text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500"
          >
            <option value="webgl-landmarks">On-Device Holistic + WebGL2 Skeletal</option>
            <option value="remote-onnx">
              Server GPU Neural Video {neuralReachable || settings.inferenceEndpoint ? '(Ready/Configured)' : '(Setup in Settings)'}
            </option>
          </select>
        </div>

        {/* Skeleton Tracking Overlay Switch */}
        <div className="flex items-center justify-between gap-2 py-1">
          <div className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300">
            <Eye className="w-3.5 h-3.5 text-violet-500" />
            <span>Pose &amp; Hand Skeleton Overlay</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.showPoseOverlay}
            onClick={() => onUpdateSettings({ showPoseOverlay: !settings.showPoseOverlay })}
            className={`px-2.5 min-h-[32px] rounded-md text-[11px] font-medium border transition-colors whitespace-nowrap ${
              settings.showPoseOverlay
                ? 'bg-violet-600 border-violet-500 text-white'
                : 'bg-zinc-100 dark:bg-[#0D0F16] border-zinc-300 dark:border-white/15 text-zinc-700 dark:text-zinc-300'
            }`}
          >
            {settings.showPoseOverlay ? 'On' : 'Off'}
          </button>
        </div>

        {/* Blending, Alignment, Lighting Sliders */}
        <div className="space-y-4 pt-2 border-t border-zinc-200 dark:border-white/[0.06]">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-zinc-700 dark:text-zinc-300">Subject Blending Strength</span>
              <span className="font-mono text-zinc-900 dark:text-white tabular-nums">
                {settings.blendingStrength}%
              </span>
            </div>
            <input
              type="range"
              min={15}
              max={100}
              value={settings.blendingStrength}
              onChange={(e) =>
                onUpdateSettings({ blendingStrength: Number(e.target.value) })
              }
              className="studio-slider w-full"
              aria-label="Subject blending strength"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-zinc-700 dark:text-zinc-300">Body &amp; Face Alignment Scale</span>
              <span className="font-mono text-zinc-900 dark:text-white tabular-nums">
                {settings.faceAlignment}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={settings.faceAlignment}
              onChange={(e) =>
                onUpdateSettings({ faceAlignment: Number(e.target.value) })
              }
              className="studio-slider w-full"
              aria-label="Body and face alignment scale"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-zinc-700 dark:text-zinc-300">Scene Lighting Match</span>
              <span className="font-mono text-zinc-900 dark:text-white tabular-nums">
                {settings.lightingAdaptation}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={settings.lightingAdaptation}
              onChange={(e) =>
                onUpdateSettings({ lightingAdaptation: Number(e.target.value) })
              }
              className="studio-slider w-full"
              aria-label="Scene lighting match"
            />
          </div>
        </div>

        {/* Camera Hardware Controls */}
        <div className="space-y-3 pt-2 border-t border-zinc-200 dark:border-white/[0.06]">
          <div className="space-y-1.5">
            <label
              htmlFor="studio-camera-select"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              Camera Device
            </label>
            <select
              id="studio-camera-select"
              value={settings.preferredCameraId}
              onChange={(e) =>
                onUpdateSettings({ preferredCameraId: e.target.value })
              }
              className="w-full min-h-[42px] px-3 py-2 rounded-lg text-xs bg-zinc-50 dark:bg-[#0D0F16] border border-zinc-300 dark:border-white/15 text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500"
            >
              <option value="">Default Device Camera</option>
              {cameraDevices.map((dev, idx) => (
                <option key={dev.deviceId || idx} value={dev.deviceId}>
                  {dev.label || `Camera ${idx + 1}`}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label
                htmlFor="studio-resolution-select"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                Resolution
              </label>
              <select
                id="studio-resolution-select"
                value={settings.resolution}
                onChange={(e) =>
                  onUpdateSettings({
                    resolution: e.target.value as ResolutionPreset,
                  })
                }
                className="w-full min-h-[42px] px-2.5 py-2 rounded-lg text-xs bg-zinc-50 dark:bg-[#0D0F16] border border-zinc-300 dark:border-white/15 text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500"
              >
                <option value="480p">480p</option>
                <option value="720p">720p HD</option>
                <option value="1080p">1080p FHD</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="studio-fps-select"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                Frame Rate
              </label>
              <select
                id="studio-fps-select"
                value={settings.frameRate}
                onChange={(e) =>
                  onUpdateSettings({ frameRate: Number(e.target.value) })
                }
                className="w-full min-h-[42px] px-2.5 py-2 rounded-lg text-xs bg-zinc-50 dark:bg-[#0D0F16] border border-zinc-300 dark:border-white/15 text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500"
              >
                <option value={24}>24 fps</option>
                <option value={30}>30 fps</option>
                <option value={60}>60 fps</option>
              </select>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
