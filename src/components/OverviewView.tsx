import React from 'react';
import {
  Camera,
  Cpu,
  Film,
  Play,
  ShieldCheck,
  Sparkles,
  Upload,
  Users,
} from 'lucide-react';
import { DeviceOptimizationProfile } from '../lib/deviceProfile';
import {
  BackendCapabilities,
  FaceReferenceItem,
  FramingType,
  StudioMode,
  StudioSettings,
  StudioView,
  TelemetrySnapshot,
  UsageStats,
  VideoRecordingItem,
} from '../types/studio';
import { STUDIO_HERO_BACKDROP_URL } from '../lib/sampleAssets';

interface OverviewViewProps {
  faces: FaceReferenceItem[];
  selectedFaceId: string;
  recordings: VideoRecordingItem[];
  cameraActive: boolean;
  swapActive: boolean;
  aiModelReady: boolean;
  telemetry: TelemetrySnapshot;
  settings: StudioSettings;
  usageStats: UsageStats;
  backendCapabilities: BackendCapabilities | null;
  deviceProfile: DeviceOptimizationProfile;
  onSelectFace: (faceId: string) => void;
  onNavigate: (view: StudioView) => void;
  onQuickStartSwap: (mode?: StudioMode) => void;
  onOpenUpload: () => void;
}

const FRAMING_SHORT: Record<FramingType, string> = {
  face: 'Face Only',
  'half-body': 'Half Body',
  'full-body': 'Full Body',
};

export const OverviewView: React.FC<OverviewViewProps> = ({
  faces,
  selectedFaceId,
  recordings,
  cameraActive,
  swapActive,
  aiModelReady,
  telemetry,
  settings,
  usageStats,
  backendCapabilities,
  deviceProfile,
  onSelectFace,
  onNavigate,
  onQuickStartSwap,
  onOpenUpload,
}) => {
  const recentFaces = faces.slice(0, 4);
  const recentRecordings = recordings.slice(0, 4);
  const neuralReady = Boolean(backendCapabilities?.neuralBackend.reachable);

  return (
    <div className="p-4 sm:p-6 max-w-[1440px] mx-auto space-y-5 sm:space-y-6">
      {/* Primary Studio Launch Hero */}
      <div className="relative overflow-hidden rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#131620]">
        <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-7 p-5 sm:p-6 lg:p-8 flex flex-col justify-between space-y-5 sm:space-y-6">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                <span>Real-Time Human &amp; Face Studio</span>
                <span aria-hidden="true">·</span>
                <span>
                  {deviceProfile.deviceLabel} ({deviceProfile.browserLabel})
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {neuralReady
                    ? 'GPU Synthesis Online'
                    : deviceProfile.hasWebGPU
                      ? 'WebGPU + WebGL2 Ready'
                      : 'WebGL2 Engine Ready'}
                </span>
              </div>
              <h2 className="text-xl sm:text-2xl lg:text-3xl font-display font-bold text-zinc-900 dark:text-white tracking-tight text-balance">
                Replace your entire visible appearance live while matching your exact webcam framing
              </h2>
              <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300 max-w-xl leading-relaxed">
                Mode B replaces your visible face, hair, ears, neck, shoulders, torso, arms, hands, and clothing while preserving your exact webcam aspect ratio, zoom, crop, perspective, and room background across Windows, Mac, and iPhone 15 Plus.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onQuickStartSwap('full-human')}
                className="inline-flex items-center justify-center gap-2 px-5 min-h-[44px] rounded-lg text-sm font-semibold bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 text-white transition-all whitespace-nowrap shrink-0"
              >
                <Play className="w-4 h-4 fill-current" />
                Start Full Human Replacement
              </button>
              <button
                type="button"
                onClick={() => onQuickStartSwap('face-swap')}
                className="inline-flex items-center justify-center gap-2 px-4 min-h-[44px] rounded-lg text-sm font-medium border border-zinc-300 dark:border-white/15 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-white/[0.06] transition-colors whitespace-nowrap shrink-0"
              >
                Mode A: Face Only
              </button>
              <button
                type="button"
                onClick={onOpenUpload}
                className="inline-flex items-center justify-center gap-2 px-4 min-h-[44px] rounded-lg text-sm font-medium border border-zinc-300 dark:border-white/15 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-white/[0.06] transition-colors whitespace-nowrap shrink-0"
              >
                <Upload className="w-4 h-4" />
                Upload Subject
              </button>
            </div>
          </div>

          <div className="lg:col-span-5 relative min-h-[180px] sm:min-h-[220px] bg-[#090A0F]">
            <img
              src={STUDIO_HERO_BACKDROP_URL}
              alt="Cinema studio optical camera lens"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover opacity-85"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-white dark:from-[#131620] via-transparent to-transparent lg:w-20" />
            <div className="absolute bottom-4 right-4 left-4 lg:left-auto bg-black/75 backdrop-blur-md border border-white/10 rounded-lg px-3.5 py-2.5 text-xs text-zinc-200 flex items-center gap-4">
              <div>
                <div className="text-zinc-400">Active Mode</div>
                <div className="font-medium text-white">
                  {settings.studioMode === 'full-human'
                    ? 'Mode B: Full Human'
                    : 'Mode A: Face Swap'}
                </div>
              </div>
              <div className="h-6 w-px bg-white/15" />
              <div>
                <div className="text-zinc-400">Camera Framing</div>
                <div className="font-mono text-white tabular-nums">1:1 Native</div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Status & Usage Metrics Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="p-4 rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#131620] space-y-1.5">
          <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
            <span>Camera Status</span>
            <Camera className="w-4 h-4 text-zinc-400" />
          </div>
          <div className="text-lg font-display font-semibold text-zinc-900 dark:text-white">
            {cameraActive ? 'Live Feed Active' : 'Camera Off'}
          </div>
          <div className="text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
            {settings.resolution} · {settings.frameRate} fps target
          </div>
        </div>

        <div className="p-4 rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#131620] space-y-1.5">
          <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
            <span>Holistic AI Engine</span>
            <Cpu className="w-4 h-4 text-violet-500" />
          </div>
          <div className="text-lg font-display font-semibold text-zinc-900 dark:text-white tabular-nums">
            {swapActive
              ? `${telemetry.fps} fps`
              : aiModelReady
                ? '4 Models Ready'
                : 'Loading...'}
          </div>
          <div className="text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
            {swapActive
              ? `${telemetry.latencyMs.toFixed(1)} ms · ${telemetry.poseKeypointCount} pts`
              : `${settings.processingQuality} · WebGL2`}
          </div>
        </div>

        <div className="p-4 rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#131620] space-y-1.5">
          <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
            <span>Subject Library</span>
            <Users className="w-4 h-4 text-blue-500" />
          </div>
          <div className="text-lg font-display font-semibold font-mono text-zinc-900 dark:text-white tabular-nums">
            {faces.length}
          </div>
          <div className="text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
            {usageStats.totalSwapsStarted} sessions started
          </div>
        </div>

        <div className="p-4 rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#131620] space-y-1.5">
          <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
            <span>Recorded Output</span>
            <Film className="w-4 h-4 text-zinc-400" />
          </div>
          <div className="text-lg font-display font-semibold font-mono text-zinc-900 dark:text-white tabular-nums">
            {recordings.length} clips
          </div>
          <div className="text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
            {Math.round(usageStats.totalRecordingSeconds)}s captured
          </div>
        </div>
      </div>

      {/* Recent Subject References + Recent Recordings */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#131620] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-display font-semibold text-zinc-900 dark:text-white">
                Recent Subject &amp; Face References
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Select a full-body subject or face portrait to load into Live Studio
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('face-library')}
              className="text-xs font-medium text-violet-600 dark:text-violet-400 hover:underline whitespace-nowrap shrink-0"
            >
              Open Library
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {recentFaces.map((face) => {
              const selected = face.id === selectedFaceId;
              return (
                <button
                  key={face.id}
                  type="button"
                  onClick={() => {
                    onSelectFace(face.id);
                    onNavigate('live-studio');
                  }}
                  className={`group text-left rounded-lg overflow-hidden border transition-all ${
                    selected
                      ? 'border-violet-500 ring-1 ring-violet-500/40'
                      : 'border-zinc-200 dark:border-white/[0.08] hover:border-violet-500/50'
                  }`}
                >
                  <div className="aspect-[4/5] bg-[#090A0F] overflow-hidden">
                    <img
                      src={face.imageDataUrl}
                      alt={face.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover object-top group-hover:scale-[1.03] transition-transform duration-200"
                    />
                  </div>
                  <div className="p-2.5 bg-zinc-50 dark:bg-[#0D0F16]">
                    <div className="text-xs font-medium text-zinc-900 dark:text-white truncate">
                      {face.name}
                    </div>
                    <div className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono mt-0.5 tabular-nums">
                      Q{face.qualityScore} · {FRAMING_SHORT[face.framingType || 'face']}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        <section className="lg:col-span-5 rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#131620] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-display font-semibold text-zinc-900 dark:text-white">
                Recent Recordings
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Transformed video clips stored privately on your device
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('recording')}
              className="text-xs font-medium text-violet-600 dark:text-violet-400 hover:underline whitespace-nowrap shrink-0"
            >
              Recording Studio
            </button>
          </div>

          {recentRecordings.length === 0 ? (
            <div className="py-10 text-center space-y-3">
              <Sparkles className="w-6 h-6 text-zinc-400 mx-auto" />
              <div className="text-xs text-zinc-500 dark:text-zinc-400">
                No transformed recordings saved yet.
              </div>
              <button
                type="button"
                onClick={() => onNavigate('live-studio')}
                className="px-3.5 py-1.5 rounded-lg text-xs font-medium border border-zinc-300 dark:border-white/15 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-white/[0.06]"
              >
                Start First Recording
              </button>
            </div>
          ) : (
            <div className="divide-y divide-zinc-200 dark:divide-white/[0.06]">
              {recentRecordings.map((rec) => (
                <div
                  key={rec.id}
                  className="py-2.5 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-zinc-900 dark:text-white truncate">
                      {rec.title}
                    </div>
                    <div className="text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                      {rec.faceReferenceName} · {rec.resolution} ·{' '}
                      {(rec.durationMs / 1000).toFixed(1)}s
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('recording')}
                    className="px-2.5 py-1 rounded text-xs font-medium text-violet-600 dark:text-violet-400 hover:bg-violet-500/10 whitespace-nowrap shrink-0"
                  >
                    Open
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="pt-3 border-t border-zinc-200 dark:border-white/[0.06] flex items-center gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
            <ShieldCheck className="w-3.5 h-3.5 text-violet-500 shrink-0" />
            <span>
              Camera remains off by default. On-device frames never leave your browser unless an external GPU backend is explicitly enabled.
            </span>
          </div>
        </section>
      </div>
    </div>
  );
};
