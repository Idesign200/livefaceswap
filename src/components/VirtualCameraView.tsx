import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Cast,
  CheckCircle2,
  ExternalLink,
  HelpCircle,
  Maximize2,
  PictureInPicture2,
} from 'lucide-react';
import { DeviceOptimizationProfile } from '../lib/deviceProfile';
import { StudioSettings } from '../types/studio';

interface VirtualCameraViewProps {
  cameraActive: boolean;
  swapActive: boolean;
  processedStream: MediaStream | null;
  masterCanvas: HTMLCanvasElement | null;
  settings: StudioSettings;
  deviceProfile: DeviceOptimizationProfile;
  onStartCamera: () => void;
  onStartSwap: () => void;
}

export const VirtualCameraView: React.FC<VirtualCameraViewProps> = ({
  cameraActive,
  swapActive,
  processedStream,
  masterCanvas,
  settings,
  deviceProfile,
  onStartCamera,
  onStartSwap,
}) => {
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const programFeedContainerRef = useRef<HTMLDivElement | null>(null);
  const [pipActive, setPipActive] = useState(false);
  const [pipError, setPipError] = useState<string | null>(null);

  const streamTrackCount = processedStream?.getVideoTracks().length || 0;
  const isOutputLive = Boolean(cameraActive && streamTrackCount > 0);

  useEffect(() => {
    const videoEl = previewVideoRef.current;
    if (!videoEl) return;
    if (processedStream && cameraActive) {
      videoEl.srcObject = processedStream;
      void videoEl.play().catch(() => {});
    } else {
      videoEl.srcObject = null;
    }
  }, [processedStream, cameraActive, masterCanvas]);

  const handleTogglePiP = async () => {
    setPipError(null);
    const videoEl = previewVideoRef.current;
    if (!videoEl || !isOutputLive) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
        setPipActive(false);
      } else if (document.pictureInPictureEnabled) {
        await videoEl.requestPictureInPicture();
        setPipActive(true);
      } else {
        setPipError('Picture-in-Picture is not supported in this browser.');
      }
    } catch (err) {
      setPipError(
        err instanceof Error
          ? err.message
          : 'Could not open floating Picture-in-Picture feed.'
      );
    }
  };

  const handleFullscreenProgramFeed = async () => {
    if (!programFeedContainerRef.current) return;
    if (!document.fullscreenElement) {
      await programFeedContainerRef.current.requestFullscreen();
    } else {
      await document.exitFullscreen();
    }
  };

  return (
    <div className="p-4 sm:p-6 max-w-[1440px] mx-auto space-y-5 sm:space-y-6">
      {/* Honest Cross-Platform Virtual Camera Hardware Notice */}
      <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 flex items-start gap-3">
        <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
        <div className="space-y-1.5 text-xs leading-relaxed">
          <div className="font-semibold text-zinc-900 dark:text-white">
            {deviceProfile.supportsVirtualCameraWorkflow
              ? `Browser Virtual Camera Support on ${deviceProfile.deviceLabel}`
              : `Mobile Browser Platform Limitation (${deviceProfile.deviceLabel})`}
          </div>
          {deviceProfile.supportsVirtualCameraWorkflow ? (
            <p className="text-zinc-700 dark:text-zinc-300">
              Web browsers on Windows 10/11 and macOS cannot register a system-wide virtual webcam driver directly. To use FaceStudio AI inside Zoom, Google Meet, Microsoft Teams, or Discord, capture the browser program feed below with <strong>OBS Studio&apos;s Virtual Camera</strong>.
            </p>
          ) : (
            <p className="text-zinc-700 dark:text-zinc-300">
              <strong>iOS and mobile browsers cannot expose a custom virtual camera</strong> to third-party mobile apps such as FaceTime, WhatsApp, Zoom, or Google Meet due to OS camera sandboxing. You can run live face/full-body replacement, preview fullscreen, and record clips directly on {deviceProfile.deviceLabel}, or open this account on Windows or Mac with OBS Studio for live video calls.
            </p>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Processed Program Feed Preview */}
        <section className="lg:col-span-7 rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#131620] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-display font-semibold text-zinc-900 dark:text-white">
                Processed Program Stream Output
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Real-time MediaStream captured from the transformed WebGL2 canvas
              </p>
            </div>
            <div className="text-xs font-mono">
              {isOutputLive ? (
                <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Browser Stream Ready ({settings.resolution})
                </span>
              ) : (
                <span className="text-zinc-500">Stream Inactive</span>
              )}
            </div>
          </div>

          <div
            ref={programFeedContainerRef}
            className="aspect-video rounded-xl overflow-hidden bg-[#090A0F] border border-zinc-200 dark:border-white/10 flex items-center justify-center relative"
          >
            {isOutputLive ? (
              <video
                ref={previewVideoRef}
                autoPlay
                muted
                playsInline
                className="w-full h-full object-contain"
              />
            ) : (
              <div className="text-center p-6 space-y-3 max-w-sm">
                <Cast className="w-7 h-7 text-zinc-500 mx-auto" />
                <p className="text-xs text-zinc-400">
                  Start your webcam and face swap to publish a live processed video stream for OBS Studio capture.
                </p>
                <div className="flex items-center justify-center gap-2">
                  {!cameraActive && (
                    <button
                      type="button"
                      onClick={onStartCamera}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-violet-600 hover:bg-violet-500 text-white"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      Start Camera
                    </button>
                  )}
                  {cameraActive && !swapActive && (
                    <button
                      type="button"
                      onClick={onStartSwap}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white"
                    >
                      Start Face Swap
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {pipError && (
            <p className="text-xs text-rose-500">{pipError}</p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!isOutputLive}
                onClick={() => void handleFullscreenProgramFeed()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 text-white disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                Clean Fullscreen Output (For OBS)
              </button>
              <button
                type="button"
                disabled={!isOutputLive}
                onClick={() => void handleTogglePiP()}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium border border-zinc-300 dark:border-white/15 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-white/[0.06] disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <PictureInPicture2 className="w-3.5 h-3.5" />
                {pipActive ? 'Close Floating Feed' : 'Floating Picture-in-Picture'}
              </button>
            </div>
          </div>

          <div className="pt-3 border-t border-zinc-200 dark:border-white/[0.06] grid grid-cols-3 gap-4 text-xs">
            <div>
              <div className="text-zinc-500">System Virtual Cam</div>
              <div className="font-medium text-zinc-900 dark:text-white mt-0.5">
                Via OBS Studio
              </div>
            </div>
            <div>
              <div className="text-zinc-500">Video Tracks</div>
              <div className="font-mono text-zinc-900 dark:text-white mt-0.5">
                {streamTrackCount} active
              </div>
            </div>
            <div>
              <div className="text-zinc-500">Face Swap Pipeline</div>
              <div className="font-medium text-zinc-900 dark:text-white mt-0.5">
                {swapActive ? 'Swapping Live' : cameraActive ? 'Pass-Through' : 'Off'}
              </div>
            </div>
          </div>
        </section>

        {/* OBS Studio & Video Call Setup Instructions */}
        <section className="lg:col-span-5 rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#131620] p-5 space-y-5">
          <div>
            <h3 className="text-sm font-display font-semibold text-zinc-900 dark:text-white">
              OBS Studio & Video Call Workflow
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
              Compatible with Zoom, Google Meet, Microsoft Teams, Discord, and OBS Studio on Windows 10/11 &amp; macOS.
            </p>
          </div>

          <ol className="space-y-3 text-xs text-zinc-700 dark:text-zinc-300 leading-relaxed">
            <li className="flex gap-3">
              <span className="font-mono font-semibold text-violet-500 shrink-0">01.</span>
              <span>
                Start your webcam and human/face replacement in <strong>Live Face Swap</strong>, then open <strong>Floating Picture-in-Picture</strong> or <strong>Clean Fullscreen Output</strong> on the left.
              </span>
            </li>
            <li className="flex gap-3">
              <span className="font-mono font-semibold text-violet-500 shrink-0">02.</span>
              <span>
                In <strong>OBS Studio</strong> (Windows or Mac), add a <strong>Window Capture</strong> or <strong>macOS Screen Capture</strong> source targeting the Chrome or Edge FaceStudio AI window and crop to the video frame.
              </span>
            </li>
            <li className="flex gap-3">
              <span className="font-mono font-semibold text-violet-500 shrink-0">03.</span>
              <span>
                Click <strong>Start Virtual Camera</strong> in OBS Studio&apos;s Controls dock.
              </span>
            </li>
            <li className="flex gap-3">
              <span className="font-mono font-semibold text-violet-500 shrink-0">04.</span>
              <span>
                In <strong>Zoom</strong>, <strong>Google Meet</strong>, or <strong>Microsoft Teams</strong>, open Video Settings and choose <strong>OBS Virtual Camera</strong> as your camera input.
              </span>
            </li>
          </ol>

          <div className="pt-4 border-t border-zinc-200 dark:border-white/[0.06] space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-900 dark:text-white">
              <HelpCircle className="w-3.5 h-3.5 text-blue-500" />
              Platform Notes &amp; Troubleshooting
            </div>
            <ul className="text-xs text-zinc-600 dark:text-zinc-400 space-y-1.5 list-disc pl-4">
              <li>
                <strong>Windows 10/11:</strong> Use Chrome or Edge with Window Capture in OBS; disable browser hardware acceleration only if OBS Window Capture appears black.
              </li>
              <li>
                <strong>macOS:</strong> Enable Screen Recording permission for OBS in System Settings → Privacy &amp; Security.
              </li>
              <li>
                <strong>iPhone / iPad:</strong> Safari &amp; Chrome on iOS support live capture and recording directly in the browser, but Apple iOS restricts third-party virtual camera drivers from browsers.
              </li>
            </ul>
            <a
              href="https://obsproject.com/kb/virtual-camera-guide"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs text-violet-600 dark:text-violet-400 hover:underline pt-1"
            >
              OBS Virtual Camera Official Guide
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </section>
      </div>
    </div>
  );
};
