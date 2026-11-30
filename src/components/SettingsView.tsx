import React, { useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Moon,
  RotateCcw,
  Server,
  Shield,
  Smartphone,
  Sun,
  Trash2,
} from 'lucide-react';
import { DeviceOptimizationProfile } from '../lib/deviceProfile';
import {
  BackendCapabilities,
  CameraFacing,
  EngineMode,
  ProcessingQuality,
  ResolutionPreset,
  StudioMode,
  StudioSettings,
} from '../types/studio';

interface SettingsViewProps {
  settings: StudioSettings;
  cameraDevices: MediaDeviceInfo[];
  micDevices: MediaDeviceInfo[];
  backendCapabilities: BackendCapabilities | null;
  deviceProfile: DeviceOptimizationProfile;
  onUpdateSettings: (patch: Partial<StudioSettings>) => void;
  onRefreshCapabilities: () => Promise<void>;
  onResetBackgroundPlate: () => void;
  onClearSessionData: () => Promise<void>;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  cameraDevices,
  micDevices,
  backendCapabilities,
  deviceProfile,
  onUpdateSettings,
  onRefreshCapabilities,
  onResetBackgroundPlate,
  onClearSessionData,
}) => {
  const [endpointTestStatus, setEndpointTestStatus] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const [clearedConfirm, setClearedConfirm] = useState(false);

  const testEndpoint = async () => {
    const trimmed = settings.inferenceEndpoint.trim();
    if (!trimmed) {
      setEndpointTestStatus('Checking server-configured HUMAN_SYNTHESIS_BACKEND_URL...');
      await onRefreshCapabilities();
      return;
    }
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:') {
        setEndpointTestStatus('Use a public HTTPS URL for the external GPU synthesis worker.');
        return;
      }
      setEndpointTestStatus('Probing external GPU inference worker via /api/inference/human-replace...');
      const res = await fetch('/api/inference/human-replace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          endpointOverride: trimmed,
          frameDataUrl: 'data:image/jpeg;base64,',
        }),
      });
      const json = await res.json().catch(() => ({}));
      setEndpointTestStatus(
        json.message
          ? `Server proxy response (${res.status}): ${json.message}`
          : `Server proxy returned HTTP ${res.status}.`
      );
    } catch {
      setEndpointTestStatus(
        'Could not reach server inference proxy. Ensure your GPU worker is accessible over HTTPS.'
      );
    }
  };

  const handleClear = async () => {
    setClearing(true);
    await onClearSessionData();
    setClearing(false);
    setClearedConfirm(true);
    window.setTimeout(() => setClearedConfirm(false), 3000);
  };

  return (
    <div className="p-4 sm:p-6 max-w-4xl mx-auto space-y-5 sm:space-y-6">
      <div>
        <h2 className="text-xl font-display font-bold text-zinc-900 dark:text-white">
          Studio Settings
        </h2>
        <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
          Configure studio mode, device-optimized camera hardware, neural GPU backend, and privacy controls.
        </p>
      </div>

      {/* Detected Device & Hardware Acceleration Profile */}
      <section className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#131620] p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-blue-500" />
            <h3 className="text-sm font-display font-semibold text-zinc-900 dark:text-white">
              Detected Device &amp; Acceleration Profile
            </h3>
          </div>
          <span className="text-xs font-mono text-zinc-500 dark:text-zinc-400">
            {deviceProfile.deviceLabel} · {deviceProfile.browserLabel}
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div>
            <div className="text-zinc-500">WebGL2</div>
            <div className="font-mono text-zinc-900 dark:text-white mt-0.5">
              {deviceProfile.hasWebGL2 ? 'Available' : 'Unavailable'}
            </div>
          </div>
          <div>
            <div className="text-zinc-500">WebGPU</div>
            <div className="font-mono text-zinc-900 dark:text-white mt-0.5">
              {deviceProfile.hasWebGPU ? 'Available' : 'Fallback to WebGL2'}
            </div>
          </div>
          <div>
            <div className="text-zinc-500">Recommended Capture</div>
            <div className="font-mono text-zinc-900 dark:text-white mt-0.5">
              {deviceProfile.recommendedResolution} @ {deviceProfile.recommendedFrameRate}fps
            </div>
          </div>
          <div>
            <div className="text-zinc-500">Camera Framing Policy</div>
            <div className="font-mono text-emerald-600 dark:text-emerald-400 mt-0.5">
              1:1 Native Webcam Match
            </div>
          </div>
        </div>
        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
          {deviceProfile.thermalNote}
        </p>
      </section>

      {/* Studio Mode & Clean Background Plate */}
      <section className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#131620] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-display font-semibold text-zinc-900 dark:text-white">
              Default Replacement Mode
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              Choose between full-body human replacement (Mode B) or face-only swapping (Mode A).
            </p>
          </div>
          <button
            type="button"
            onClick={onResetBackgroundPlate}
            className="inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-lg text-xs font-medium border border-zinc-300 dark:border-white/15 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-white/[0.06] transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Clean Background Plate
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {(
            [
              {
                id: 'full-human',
                title: 'Mode B: Full Visible Human Replacement',
                desc: 'Replaces every visible region—face, hair, ears, neck, shoulders, torso, arms, hands, clothing, and visible legs—while keeping original camera framing and background.',
              },
              {
                id: 'face-swap',
                title: 'Mode A: Face Swap Only',
                desc: 'Replaces facial identity with 468-landmark mesh while preserving your real body and clothing.',
              },
            ] as Array<{ id: StudioMode; title: string; desc: string }>
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => onUpdateSettings({ studioMode: m.id })}
              className={`p-3.5 rounded-lg border text-left transition-colors ${
                settings.studioMode === m.id
                  ? 'border-violet-500 bg-violet-500/10'
                  : 'border-zinc-200 dark:border-white/[0.08] hover:border-zinc-300 dark:hover:border-white/20 bg-zinc-50 dark:bg-[#0D0F16]'
              }`}
            >
              <div className="text-xs font-semibold text-zinc-900 dark:text-white">
                {m.title}
              </div>
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
                {m.desc}
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Hardware & Video Output */}
      <section className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#131620] p-5 space-y-4">
        <h3 className="text-sm font-display font-semibold text-zinc-900 dark:text-white">
          Camera, Microphone &amp; Video Output
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label
              htmlFor="settings-camera"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              Camera Device
            </label>
            <select
              id="settings-camera"
              value={settings.preferredCameraId}
              onChange={(e) => onUpdateSettings({ preferredCameraId: e.target.value })}
              className="w-full min-h-[42px] px-3 py-2 rounded-lg text-xs bg-zinc-50 dark:bg-[#0D0F16] border border-zinc-300 dark:border-white/15 text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500"
            >
              <option value="">Default Device Camera</option>
              {cameraDevices.map((dev, i) => (
                <option key={dev.deviceId || i} value={dev.deviceId}>
                  {dev.label || `Camera ${i + 1}`}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="settings-mic"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              Microphone Device
            </label>
            <select
              id="settings-mic"
              value={settings.preferredMicId}
              onChange={(e) => onUpdateSettings({ preferredMicId: e.target.value })}
              className="w-full min-h-[42px] px-3 py-2 rounded-lg text-xs bg-zinc-50 dark:bg-[#0D0F16] border border-zinc-300 dark:border-white/15 text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500"
            >
              <option value="">Default Device Microphone</option>
              <option value="none">Disable Audio Recording</option>
              {micDevices.map((dev, i) => (
                <option key={dev.deviceId || i} value={dev.deviceId}>
                  {dev.label || `Microphone ${i + 1}`}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="settings-res"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              Resolution
            </label>
            <select
              id="settings-res"
              value={settings.resolution}
              onChange={(e) =>
                onUpdateSettings({ resolution: e.target.value as ResolutionPreset })
              }
              className="w-full min-h-[42px] px-3 py-2 rounded-lg text-xs bg-zinc-50 dark:bg-[#0D0F16] border border-zinc-300 dark:border-white/15 text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500"
            >
              <option value="480p">480p (Fastest · Low Thermal Load)</option>
              <option value="720p">720p HD (Recommended)</option>
              <option value="1080p">1080p Full HD (M2/M3/M4 Pro)</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="settings-fps"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              Target Frame Rate
            </label>
            <select
              id="settings-fps"
              value={settings.frameRate}
              onChange={(e) => onUpdateSettings({ frameRate: Number(e.target.value) })}
              className="w-full min-h-[42px] px-3 py-2 rounded-lg text-xs bg-zinc-50 dark:bg-[#0D0F16] border border-zinc-300 dark:border-white/15 text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500"
            >
              <option value={24}>24 fps (Mobile / Battery Saver)</option>
              <option value={30}>30 fps (Standard Video Calls)</option>
              <option value={60}>60 fps (High Motion)</option>
            </select>
          </div>

          {deviceProfile.supportsCameraFlip && (
            <div className="space-y-1.5">
              <label
                htmlFor="settings-facing"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                Mobile Camera Lens
              </label>
              <select
                id="settings-facing"
                value={settings.cameraFacing}
                onChange={(e) =>
                  onUpdateSettings({
                    cameraFacing: e.target.value as CameraFacing,
                    preferredCameraId: '',
                  })
                }
                className="w-full min-h-[42px] px-3 py-2 rounded-lg text-xs bg-zinc-50 dark:bg-[#0D0F16] border border-zinc-300 dark:border-white/15 text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500"
              >
                <option value="user">Front Selfie Camera</option>
                <option value="environment">Rear Wide Camera</option>
              </select>
            </div>
          )}
        </div>
      </section>

      {/* Holistic Engine & Server GPU Neural Video Synthesis */}
      <section className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#131620] p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Cpu className="w-4 h-4 text-violet-500" />
          <h3 className="text-sm font-display font-semibold text-zinc-900 dark:text-white">
            Holistic AI Performance &amp; GPU Neural Synthesis Backend
          </h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {(
            [
              {
                id: 'performance',
                title: 'Performance Mode',
                desc: 'Lower thermal output & maximum FPS on M1/mobile.',
              },
              {
                id: 'balanced',
                title: 'Balanced Mode',
                desc: '720p adaptive WebGL2 + temporal pose & mask smoothing.',
              },
              {
                id: 'high',
                title: 'High Quality Mode',
                desc: 'Full resolution skeletal mesh + precision landmark filtering.',
              },
            ] as Array<{ id: ProcessingQuality; title: string; desc: string }>
          ).map((mode) => (
            <button
              key={mode.id}
              type="button"
              onClick={() => onUpdateSettings({ processingQuality: mode.id })}
              className={`p-3.5 rounded-lg border text-left transition-colors ${
                settings.processingQuality === mode.id
                  ? 'border-violet-500 bg-violet-500/10'
                  : 'border-zinc-200 dark:border-white/[0.08] hover:border-zinc-300 dark:hover:border-white/20 bg-zinc-50 dark:bg-[#0D0F16]'
              }`}
            >
              <div className="text-xs font-semibold text-zinc-900 dark:text-white">
                {mode.title}
              </div>
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
                {mode.desc}
              </div>
            </button>
          ))}
        </div>

        {/* Backend Capabilities Status */}
        <div className="p-3.5 rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-zinc-50 dark:bg-[#0D0F16] space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-medium text-zinc-800 dark:text-zinc-200">
              On-Device Holistic Engine
            </span>
            <span className="font-mono text-emerald-600 dark:text-emerald-400">
              Face (478pt) · Pose (33pt) · Hands (42pt) · 6-Class Parsing
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-zinc-800 dark:text-zinc-200">
              Server GPU Neural Human Synthesis (`/api/inference/human-replace`)
            </span>
            <span
              className={`font-mono ${
                backendCapabilities?.neuralBackend.reachable
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              {backendCapabilities?.neuralBackend.reachable
                ? 'GPU Synthesis Online'
                : backendCapabilities?.neuralBackend.configured
                  ? 'Configured (Unreachable)'
                  : 'Unconfigured (On-Device 1:1 Cam Match Active)'}
            </span>
          </div>
          {backendCapabilities?.neuralBackend.note && (
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              {backendCapabilities.neuralBackend.note}
            </p>
          )}
        </div>

        <div className="pt-2 space-y-3">
          <div className="flex items-center gap-2 text-xs font-medium text-zinc-700 dark:text-zinc-300">
            <Server className="w-3.5 h-3.5 text-blue-500" />
            Optional External HTTPS GPU Worker Override (Diffusion / Pose-Guided Synthesis)
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              type="url"
              value={settings.inferenceEndpoint}
              onChange={(e) =>
                onUpdateSettings({
                  inferenceEndpoint: e.target.value,
                  engineMode: e.target.value.trim()
                    ? settings.engineMode
                    : ('webgl-landmarks' as EngineMode),
                })
              }
              placeholder="https://your-gpu-worker.example/human-replace"
              className="flex-1 min-w-[240px] min-h-[42px] px-3 py-2 rounded-lg text-xs bg-zinc-50 dark:bg-[#0D0F16] border border-zinc-300 dark:border-white/15 text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500"
            />
            <button
              type="button"
              onClick={() => void testEndpoint()}
              className="px-3.5 min-h-[42px] rounded-lg text-xs font-medium border border-zinc-300 dark:border-white/15 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-white/[0.06]"
            >
              Probe Backend
            </button>
          </div>
          {endpointTestStatus && (
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {endpointTestStatus}
            </p>
          )}
        </div>
      </section>

      {/* Appearance & Privacy */}
      <section className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#131620] p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            {settings.darkMode ? (
              <Moon className="w-4 h-4 text-violet-400" />
            ) : (
              <Sun className="w-4 h-4 text-amber-500" />
            )}
            <div>
              <div className="text-sm font-display font-semibold text-zinc-900 dark:text-white">
                Dark Studio Theme
              </div>
              <div className="text-xs text-zinc-500 dark:text-zinc-400">
                Cinematic low-glare workspace optimized for color grading and live monitoring
              </div>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={settings.darkMode}
            onClick={() => onUpdateSettings({ darkMode: !settings.darkMode })}
            className={`px-3.5 min-h-[38px] rounded-lg text-xs font-medium border transition-colors ${
              settings.darkMode
                ? 'bg-violet-600 border-violet-500 text-white'
                : 'bg-zinc-100 border-zinc-300 text-zinc-800'
            }`}
          >
            {settings.darkMode ? 'Dark Mode On' : 'Light Mode On'}
          </button>
        </div>

        <div className="pt-4 border-t border-zinc-200 dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-display font-semibold text-zinc-900 dark:text-white">
              <Shield className="w-4 h-4 text-emerald-500" />
              Privacy &amp; Session Cleanup
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Stops camera hardware, clears local video recordings from browser storage, and resets active subject buffers.
            </p>
          </div>
          <div className="flex items-center gap-3">
            {clearedConfirm && (
              <span className="inline-flex items-center gap-1 text-xs text-emerald-500">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Session data cleared
              </span>
            )}
            <button
              type="button"
              disabled={clearing}
              onClick={() => void handleClear()}
              className="inline-flex items-center gap-1.5 px-3.5 min-h-[42px] rounded-lg text-xs font-medium border border-rose-500/40 text-rose-500 hover:bg-rose-500/10 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {clearing ? 'Clearing...' : 'Clear Session Data'}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
};
