import { ProcessingQuality, ResolutionPreset } from '../types/studio';

export type PlatformFamily = 'windows' | 'macos' | 'ios' | 'android' | 'other';
export type DeviceFormFactor = 'desktop' | 'tablet' | 'mobile';

export interface DeviceOptimizationProfile {
  platform: PlatformFamily;
  formFactor: DeviceFormFactor;
  deviceLabel: string;
  browserLabel: string;
  isIPhone15PlusClass: boolean;
  isTouchDevice: boolean;
  hasWebGPU: boolean;
  hasWebGL2: boolean;
  supportsCameraFlip: boolean;
  supportsVirtualCameraWorkflow: boolean;
  supportsPictureInPicture: boolean;
  recommendedResolution: ResolutionPreset;
  recommendedFrameRate: number;
  recommendedQuality: ProcessingQuality;
  thermalNote: string;
}

export function detectDeviceProfile(): DeviceOptimizationProfile {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') {
    return {
      platform: 'macos',
      formFactor: 'desktop',
      deviceLabel: 'Desktop Workstation',
      browserLabel: 'Chrome',
      isIPhone15PlusClass: false,
      isTouchDevice: false,
      hasWebGPU: false,
      hasWebGL2: true,
      supportsCameraFlip: false,
      supportsVirtualCameraWorkflow: true,
      supportsPictureInPicture: true,
      recommendedResolution: '720p',
      recommendedFrameRate: 30,
      recommendedQuality: 'balanced',
      thermalNote: 'Hardware WebGL2 acceleration enabled.',
    };
  }

  const ua = navigator.userAgent || '';
  const maxTouch = navigator.maxTouchPoints || 0;
  const sw = window.screen?.width || window.innerWidth;
  const sh = window.screen?.height || window.innerHeight;
  const minScreen = Math.min(sw, sh);
  const maxScreen = Math.max(sw, sh);
  const dpr = window.devicePixelRatio || 1;

  const isIPad =
    /iPad/i.test(ua) || (/Macintosh/i.test(ua) && maxTouch > 1);
  const isIPhone = /iPhone|iPod/i.test(ua);
  const isAndroid = /Android/i.test(ua);
  const isWindows = /Windows NT/i.test(ua);
  const isMacOS = /Macintosh|Mac OS X/i.test(ua) && maxTouch <= 1;

  let platform: PlatformFamily = 'other';
  if (isIPhone || isIPad) platform = 'ios';
  else if (isAndroid) platform = 'android';
  else if (isWindows) platform = 'windows';
  else if (isMacOS) platform = 'macos';

  let formFactor: DeviceFormFactor = 'desktop';
  if (isIPhone || (isAndroid && minScreen < 600)) {
    formFactor = 'mobile';
  } else if (isIPad || (isAndroid && minScreen >= 600) || (maxTouch > 1 && minScreen >= 600)) {
    formFactor = 'tablet';
  }

  // iPhone 15 Plus / Pro Max CSS logical viewport is ~430 x 932 @3x DPR (1290 x 2796 physical)
  const isIPhone15PlusClass =
    isIPhone && ((minScreen >= 414 && maxScreen >= 896) || (minScreen * dpr >= 1240));

  let browserLabel = 'Browser';
  if (/Edg\//i.test(ua)) browserLabel = 'Microsoft Edge';
  else if (/CriOS|Chrome/i.test(ua)) browserLabel = isIPhone || isIPad ? 'Chrome for iOS' : 'Google Chrome';
  else if (/Safari/i.test(ua)) browserLabel = platform === 'ios' || platform === 'macos' ? 'Safari' : 'WebKit';
  else if (/Firefox|FxiOS/i.test(ua)) browserLabel = 'Firefox';

  let deviceLabel = 'Desktop Computer';
  if (isIPhone15PlusClass) deviceLabel = 'iPhone 15 Plus / Large iPhone';
  else if (isIPhone) deviceLabel = 'iPhone';
  else if (isIPad) deviceLabel = 'iPad';
  else if (isAndroid && formFactor === 'mobile') deviceLabel = 'Android Smartphone';
  else if (isAndroid && formFactor === 'tablet') deviceLabel = 'Android Tablet';
  else if (isWindows) deviceLabel = 'Windows PC';
  else if (isMacOS) deviceLabel = 'Mac';

  let hasWebGL2 = false;
  try {
    const c = document.createElement('canvas');
    hasWebGL2 = Boolean(c.getContext('webgl2'));
  } catch {
    hasWebGL2 = false;
  }

  const hasWebGPU = 'gpu' in navigator;
  const isMobileOrTablet = formFactor !== 'desktop';
  const supportsPictureInPicture =
    typeof document !== 'undefined' && 'pictureInPictureEnabled' in document && Boolean(document.pictureInPictureEnabled);

  return {
    platform,
    formFactor,
    deviceLabel,
    browserLabel,
    isIPhone15PlusClass,
    isTouchDevice: maxTouch > 0 || isMobileOrTablet,
    hasWebGPU,
    hasWebGL2,
    supportsCameraFlip: isMobileOrTablet,
    supportsVirtualCameraWorkflow: platform === 'windows' || platform === 'macos',
    supportsPictureInPicture,
    recommendedResolution: formFactor === 'mobile' ? '480p' : '720p',
    recommendedFrameRate: formFactor === 'mobile' ? 24 : 30,
    recommendedQuality: formFactor === 'mobile' ? 'performance' : 'balanced',
    thermalNote:
      platform === 'ios'
        ? 'iOS battery & thermal profile active (480p capture @ 24 fps matching native camera framing). Connect an external GPU backend in Settings for cloud neural video synthesis.'
        : isMobileOrTablet
          ? 'Mobile thermal-balanced WebGL2 pipeline active with 1:1 native camera framing.'
          : hasWebGPU
            ? 'Desktop GPU pipeline ready (WebGPU + WebGL2 hardware acceleration available).'
            : 'Desktop WebGL2 GPU pipeline active.',
  };
}
