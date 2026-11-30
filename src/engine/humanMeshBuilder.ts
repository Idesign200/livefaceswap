import { NormalizedLandmark } from '@mediapipe/tasks-vision';
import { Point2D } from './faceMeshTopology';

export interface ArticulatedMeshData {
  livePositionsNDC: Float32Array;
  refUVs: Float32Array;
  vertexAlphas: Float32Array;
  indices: Uint16Array;
}

export interface BodyBuildResult {
  mesh: ArticulatedMeshData;
  visibleBodyZones: string[];
}

function addSubdividedQuad(
  refPts: [Point2D, Point2D, Point2D, Point2D],
  livePts: [Point2D, Point2D, Point2D, Point2D],
  rows: number,
  cols: number,
  edgeFeather: boolean,
  positionsOut: number[],
  uvsOut: number[],
  alphasOut: number[],
  indicesOut: number[]
): void {
  const baseVertex = positionsOut.length / 2;

  for (let r = 0; r <= rows; r++) {
    const v = r / rows;
    for (let c = 0; c <= cols; c++) {
      const u = c / cols;

      const rTopX = refPts[0].x + (refPts[1].x - refPts[0].x) * u;
      const rTopY = refPts[0].y + (refPts[1].y - refPts[0].y) * u;
      const rBotX = refPts[3].x + (refPts[2].x - refPts[3].x) * u;
      const rBotY = refPts[3].y + (refPts[2].y - refPts[3].y) * u;
      const refX = Math.min(0.998, Math.max(0.002, rTopX + (rBotX - rTopX) * v));
      const refY = Math.min(0.998, Math.max(0.002, rTopY + (rBotY - rTopY) * v));

      const lTopX = livePts[0].x + (livePts[1].x - livePts[0].x) * u;
      const lTopY = livePts[0].y + (livePts[1].y - livePts[0].y) * u;
      const lBotX = livePts[3].x + (livePts[2].x - livePts[3].x) * u;
      const lBotY = livePts[3].y + (livePts[2].y - livePts[3].y) * u;
      const liveX = lTopX + (lBotX - lTopX) * v;
      const liveY = lTopY + (lBotY - lTopY) * v;

      positionsOut.push(liveX * 2.0 - 1.0, 1.0 - liveY * 2.0);
      uvsOut.push(refX, refY);

      let alpha = 1.0;
      if (edgeFeather) {
        const edgeU = Math.min(u, 1 - u) * 2.0;
        const edgeV = Math.min(v, 1 - v) * 2.0;
        const border = Math.min(edgeU, edgeV);
        alpha = Math.min(1.0, Math.max(0.0, border * 2.8));
      }
      alphasOut.push(alpha);
    }
  }

  const stride = cols + 1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i0 = baseVertex + r * stride + c;
      const i1 = i0 + 1;
      const i2 = i0 + stride;
      const i3 = i2 + 1;
      indicesOut.push(i0, i1, i2, i1, i3, i2);
    }
  }
}

function buildLimbQuad(
  a: Point2D,
  b: Point2D,
  halfWidthStart: number,
  halfWidthEnd: number,
  aspectRatio: number,
  extendStart = 0.08,
  extendEnd = 0.1
): [Point2D, Point2D, Point2D, Point2D] {
  const dx = (b.x - a.x) * aspectRatio;
  const dy = b.y - a.y;
  const len = Math.max(1e-4, Math.hypot(dx, dy));
  const ux = dx / len;
  const uy = dy / len;
  // Normal in isotropic metric space, converted back to normalized UV space
  const nx = -uy / Math.max(0.2, aspectRatio);
  const ny = ux;

  const segDx = b.x - a.x;
  const segDy = b.y - a.y;
  const sx = a.x - segDx * extendStart;
  const sy = a.y - segDy * extendStart;
  const ex = b.x + segDx * extendEnd;
  const ey = b.y + segDy * extendEnd;

  return [
    { x: sx + nx * halfWidthStart, y: sy + ny * halfWidthStart },
    { x: sx - nx * halfWidthStart, y: sy - ny * halfWidthStart },
    { x: ex - nx * halfWidthEnd, y: ey - ny * halfWidthEnd },
    { x: ex + nx * halfWidthEnd, y: ey + ny * halfWidthEnd },
  ];
}

function lerpPoint(a: Point2D, b: Point2D, t: number): Point2D {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
  };
}

function clipSegmentTToFrame(start: Point2D, end: Point2D): number {
  let tMax = 1.0;
  const dx = end.x - start.x;
  const dy = end.y - start.y;

  if (dy > 1e-4 && end.y > 1.02) {
    tMax = Math.min(tMax, (1.02 - start.y) / dy);
  } else if (dy < -1e-4 && end.y < -0.02) {
    tMax = Math.min(tMax, (-0.02 - start.y) / dy);
  }
  if (dx > 1e-4 && end.x > 1.02) {
    tMax = Math.min(tMax, (1.02 - start.x) / dx);
  } else if (dx < -1e-4 && end.x < -0.02) {
    tMax = Math.min(tMax, (-0.02 - start.x) / dx);
  }
  return Math.max(0.08, Math.min(1.0, tMax));
}

export function hasVisibleLandmark(
  lm: NormalizedLandmark | undefined,
  minVis = 0.35
): boolean {
  if (!lm) return false;
  if (typeof lm.visibility === 'number' && lm.visibility < minVis) return false;
  return lm.x > 0.01 && lm.x < 0.99 && lm.y > 0.01 && lm.y < 0.985;
}

function estimateRefHipFallback(
  lShoulder: Point2D,
  rShoulder: Point2D,
  aspect: number
): { lHip: Point2D; rHip: Point2D } {
  const dxMetric = (rShoulder.x - lShoulder.x) * aspect;
  const dyMetric = rShoulder.y - lShoulder.y;
  const shoulderW = Math.max(0.05, Math.hypot(dxMetric, dyMetric));
  const midX = (lShoulder.x + rShoulder.x) * 0.5;
  const midY = (lShoulder.y + rShoulder.y) * 0.5;
  const torsoH = shoulderW * 1.45;
  const hipMidY = midY + torsoH;
  const dx = rShoulder.x - lShoulder.x;
  const dy = rShoulder.y - lShoulder.y;

  return {
    lHip: { x: midX - dx * 0.42, y: hipMidY - dy * 0.3 },
    rHip: { x: midX + dx * 0.42, y: hipMidY + dy * 0.3 },
  };
}

/**
 * Builds an articulated mesh strictly matching the original webcam framing:
 * - Only replaces anatomical regions actually visible inside the camera frame.
 * - Never generates legs, feet, hips, or forearms outside camera bounds.
 * - Crops torso/upper-arm projections cleanly at the natural webcam edge.
 */
export function buildVisibleHumanMesh(
  refPose: NormalizedLandmark[],
  livePoseCam: Point2D[],
  livePoseRaw: NormalizedLandmark[],
  leftHandCenterCam: Point2D | null,
  rightHandCenterCam: Point2D | null,
  alignmentScale: number,
  videoAspect: number,
  refAspect: number
): BodyBuildResult | null {
  if (refPose.length < 25 || livePoseCam.length < 25) return null;

  const rLSh = refPose[11];
  const rRSh = refPose[12];
  const liveShVisible =
    hasVisibleLandmark(livePoseRaw[11], 0.24) &&
    hasVisibleLandmark(livePoseRaw[12], 0.24);

  if (!rLSh || !rRSh || !liveShVisible) return null;

  const lLSh = livePoseCam[11];
  const lRSh = livePoseCam[12];

  const positionsOut: number[] = [];
  const uvsOut: number[] = [];
  const alphasOut: number[] = [];
  const indicesOut: number[] = [];

  const visibleBodyZones: string[] = ['Head & Hair', 'Neck', 'Shoulders'];

  const refShoulderW = Math.max(
    0.05,
    Math.hypot((rRSh.x - rLSh.x) * refAspect, rRSh.y - rLSh.y)
  );
  const liveShoulderW =
    Math.max(
      0.04,
      Math.hypot((lRSh.x - lLSh.x) * videoAspect, lRSh.y - lLSh.y)
    ) * alignmentScale;

  const scale = liveShoulderW / refShoulderW;
  const refShoulderMid = { x: (rLSh.x + rRSh.x) * 0.5, y: (rLSh.y + rRSh.y) * 0.5 };
  const liveShoulderMid = { x: (lLSh.x + lRSh.x) * 0.5, y: (lLSh.y + lRSh.y) * 0.5 };

  const projectRefDeltaToLive = (refPt: Point2D, refOrigin: Point2D, liveOrigin: Point2D): Point2D => ({
    x: liveOrigin.x + (((refPt.x - refOrigin.x) * refAspect * scale) / Math.max(0.2, videoAspect)),
    y: liveOrigin.y + (refPt.y - refOrigin.y) * scale,
  });

  // 1. VISIBLE LEGS & FEET (ONLY if actually visible inside live webcam frame)
  const refHipsVisible =
    hasVisibleLandmark(refPose[23], 0.28) && hasVisibleLandmark(refPose[24], 0.28);
  const liveHipsVisible =
    hasVisibleLandmark(livePoseRaw[23], 0.3) && hasVisibleLandmark(livePoseRaw[24], 0.3);

  let anyVisibleLegs = false;
  let anyVisibleFeet = false;

  const addVisibleLegChain = (
    hipIdx: number,
    kneeIdx: number,
    ankleIdx: number,
    heelIdx: number,
    footIdx: number
  ) => {
    if (!hasVisibleLandmark(livePoseRaw[hipIdx], 0.3) || !hasVisibleLandmark(refPose[hipIdx], 0.28)) {
      return;
    }
    if (!hasVisibleLandmark(livePoseRaw[kneeIdx], 0.3) || !hasVisibleLandmark(refPose[kneeIdx], 0.25)) {
      return;
    }

    anyVisibleLegs = true;
    const rHip = refPose[hipIdx];
    const rKnee = refPose[kneeIdx];
    const lHip = livePoseCam[hipIdx];
    const lKnee = livePoseCam[kneeIdx];

    const thighWRef = refShoulderW * 0.29;
    const thighWLive = liveShoulderW * 0.29;

    addSubdividedQuad(
      buildLimbQuad(rHip, rKnee, thighWRef, thighWRef * 0.8, refAspect, 0.08, 0.1),
      buildLimbQuad(lHip, lKnee, thighWLive, thighWLive * 0.8, videoAspect, 0.08, 0.1),
      5,
      4,
      false,
      positionsOut,
      uvsOut,
      alphasOut,
      indicesOut
    );

    if (
      hasVisibleLandmark(livePoseRaw[ankleIdx], 0.28) &&
      hasVisibleLandmark(refPose[ankleIdx], 0.24)
    ) {
      const rAnkle = refPose[ankleIdx];
      const lAnkle = livePoseCam[ankleIdx];
      addSubdividedQuad(
        buildLimbQuad(rKnee, rAnkle, thighWRef * 0.8, thighWRef * 0.62, refAspect, 0.08, 0.12),
        buildLimbQuad(lKnee, lAnkle, thighWLive * 0.8, thighWLive * 0.62, videoAspect, 0.08, 0.12),
        5,
        4,
        false,
        positionsOut,
        uvsOut,
        alphasOut,
        indicesOut
      );

      if (
        hasVisibleLandmark(livePoseRaw[footIdx], 0.25) &&
        (hasVisibleLandmark(refPose[footIdx], 0.2) || hasVisibleLandmark(refPose[heelIdx], 0.2))
      ) {
        anyVisibleFeet = true;
        const rFootStart = hasVisibleLandmark(refPose[heelIdx], 0.2) ? refPose[heelIdx] : rAnkle;
        const rFootEnd = hasVisibleLandmark(refPose[footIdx], 0.2) ? refPose[footIdx] : rAnkle;
        const lFootStart = hasVisibleLandmark(livePoseRaw[heelIdx], 0.25)
          ? livePoseCam[heelIdx]
          : lAnkle;
        const lFootEnd = livePoseCam[footIdx];

        addSubdividedQuad(
          buildLimbQuad(rFootStart, rFootEnd, thighWRef * 0.56, thighWRef * 0.5, refAspect, 0.25, 0.35),
          buildLimbQuad(lFootStart, lFootEnd, thighWLive * 0.56, thighWLive * 0.5, videoAspect, 0.25, 0.35),
          3,
          3,
          false,
          positionsOut,
          uvsOut,
          alphasOut,
          indicesOut
        );
      }
    }
  };

  addVisibleLegChain(23, 25, 27, 29, 31);
  addVisibleLegChain(24, 26, 28, 30, 32);

  if (anyVisibleLegs) visibleBodyZones.push('Legs');
  if (anyVisibleFeet) visibleBodyZones.push('Feet');

  // 2. VISIBLE TORSO / CHEST (clipped cleanly to camera crop when hips are below frame)
  const refHipFull = refHipsVisible
    ? { lHip: refPose[23], rHip: refPose[24] }
    : estimateRefHipFallback(rLSh, rRSh, refAspect);

  let refTorsoBotL = refHipFull.lHip;
  let refTorsoBotR = refHipFull.rHip;
  let liveTorsoBotL: Point2D;
  let liveTorsoBotR: Point2D;

  if (liveHipsVisible) {
    liveTorsoBotL = livePoseCam[23];
    liveTorsoBotR = livePoseCam[24];
    visibleBodyZones.push('Torso & Waist');
  } else {
    // Chest-up / medium shot: keep natural shoulder-to-torso proportions, clipped strictly at webcam bottom edge
    const projLHip = projectRefDeltaToLive(refHipFull.lHip, refShoulderMid, liveShoulderMid);
    const projRHip = projectRefDeltaToLive(refHipFull.rHip, refShoulderMid, liveShoulderMid);
    const tCropL = clipSegmentTToFrame(lLSh, projLHip);
    const tCropR = clipSegmentTToFrame(lRSh, projRHip);
    const tCrop = Math.min(tCropL, tCropR);

    liveTorsoBotL = lerpPoint(lLSh, projLHip, tCrop);
    liveTorsoBotR = lerpPoint(lRSh, projRHip, tCrop);
    refTorsoBotL = lerpPoint(rLSh, refHipFull.lHip, tCrop);
    refTorsoBotR = lerpPoint(rRSh, refHipFull.rHip, tCrop);
    visibleBodyZones.push('Upper Torso');
  }

  const expandTorso = (
    lSh: Point2D,
    rSh: Point2D,
    lBot: Point2D,
    rBot: Point2D,
    shWMetric: number,
    aspect: number
  ): [Point2D, Point2D, Point2D, Point2D] => {
    const padX = (shWMetric * 0.34) / Math.max(0.2, aspect);
    const padTop = shWMetric * 0.22;
    const padBot = shWMetric * 0.14;
    const dirX = rSh.x >= lSh.x ? 1 : -1;
    return [
      { x: lSh.x - dirX * padX, y: lSh.y - padTop },
      { x: rSh.x + dirX * padX, y: rSh.y - padTop },
      { x: rBot.x + dirX * padX * 0.96, y: Math.min(1.03, rBot.y + padBot) },
      { x: lBot.x - dirX * padX * 0.96, y: Math.min(1.03, lBot.y + padBot) },
    ];
  };

  addSubdividedQuad(
    expandTorso(rLSh, rRSh, refTorsoBotL, refTorsoBotR, refShoulderW, refAspect),
    expandTorso(lLSh, lRSh, liveTorsoBotL, liveTorsoBotR, liveShoulderW, videoAspect),
    7,
    6,
    false,
    positionsOut,
    uvsOut,
    alphasOut,
    indicesOut
  );

  // 3. VISIBLE ARMS & HANDS (strictly within camera view, no out-of-frame limb synthesis)
  let anyVisibleArms = false;
  let anyVisibleHands = false;

  const addVisibleArmChain = (
    shIdx: number,
    elIdx: number,
    wrIdx: number,
    handCenterCam: Point2D | null
  ) => {
    const rSh = refPose[shIdx];
    const rEl = refPose[elIdx];
    const rWr = refPose[wrIdx];
    if (!rSh || !hasVisibleLandmark(rEl, 0.24)) return;

    const lSh = livePoseCam[shIdx];
    const liveElVisible = hasVisibleLandmark(livePoseRaw[elIdx], 0.25);
    const liveWrVisible = hasVisibleLandmark(livePoseRaw[wrIdx], 0.25);

    const armWRef = refShoulderW * 0.22;
    const armWLive = liveShoulderW * 0.22;

    if (liveElVisible) {
      anyVisibleArms = true;
      const lEl = livePoseCam[elIdx];
      addSubdividedQuad(
        buildLimbQuad(rSh, rEl, armWRef * 1.15, armWRef * 0.95, refAspect, 0.14, 0.12),
        buildLimbQuad(lSh, lEl, armWLive * 1.15, armWLive * 0.95, videoAspect, 0.14, 0.12),
        5,
        4,
        false,
        positionsOut,
        uvsOut,
        alphasOut,
        indicesOut
      );

      if (liveWrVisible && hasVisibleLandmark(rWr, 0.24)) {
        const lWr = livePoseCam[wrIdx];
        addSubdividedQuad(
          buildLimbQuad(rEl, rWr, armWRef * 0.95, armWRef * 0.78, refAspect, 0.1, 0.12),
          buildLimbQuad(lEl, lWr, armWLive * 0.95, armWLive * 0.78, videoAspect, 0.1, 0.12),
          5,
          4,
          false,
          positionsOut,
          uvsOut,
          alphasOut,
          indicesOut
        );

        if (
          handCenterCam &&
          handCenterCam.x > 0.01 &&
          handCenterCam.x < 0.99 &&
          handCenterCam.y > 0.01 &&
          handCenterCam.y < 0.99
        ) {
          anyVisibleHands = true;
          const rHandTip =
            refPose[shIdx === 11 ? 19 : 20] || {
              x: rWr.x + (rWr.x - rEl.x) * 0.32,
              y: rWr.y + (rWr.y - rEl.y) * 0.32,
            };
          addSubdividedQuad(
            buildLimbQuad(rWr, rHandTip, armWRef * 0.78, armWRef * 0.72, refAspect, 0.1, 0.42),
            buildLimbQuad(lWr, handCenterCam, armWLive * 0.78, armWLive * 0.72, videoAspect, 0.1, 0.42),
            3,
            3,
            false,
            positionsOut,
            uvsOut,
            alphasOut,
            indicesOut
          );
        }
      } else if (hasVisibleLandmark(rWr, 0.24) && livePoseCam[wrIdx]) {
        // Forearm starts in frame at visible elbow and exits frame border: clip cleanly to border
        const tClip = clipSegmentTToFrame(lEl, livePoseCam[wrIdx]);
        if (tClip > 0.15) {
          const lClipEnd = lerpPoint(lEl, livePoseCam[wrIdx], tClip);
          const rClipEnd = lerpPoint(rEl, rWr, tClip);
          addSubdividedQuad(
            buildLimbQuad(rEl, rClipEnd, armWRef * 0.95, armWRef * 0.82, refAspect, 0.1, 0.04),
            buildLimbQuad(lEl, lClipEnd, armWLive * 0.95, armWLive * 0.82, videoAspect, 0.1, 0.04),
            4,
            4,
            false,
            positionsOut,
            uvsOut,
            alphasOut,
            indicesOut
          );
        }
      }
    } else if (lSh.y < 0.95) {
      // Shoulder is visible while elbow is below/outside frame edge: render only visible sleeve down to frame edge
      const projEl = projectRefDeltaToLive(rEl, rSh, lSh);
      const tClip = clipSegmentTToFrame(lSh, projEl);
      if (tClip > 0.15) {
        anyVisibleArms = true;
        const lClipEnd = lerpPoint(lSh, projEl, tClip);
        const rClipEnd = lerpPoint(rSh, rEl, tClip);
        addSubdividedQuad(
          buildLimbQuad(rSh, rClipEnd, armWRef * 1.15, armWRef * 0.98, refAspect, 0.14, 0.04),
          buildLimbQuad(lSh, lClipEnd, armWLive * 1.15, armWLive * 0.98, videoAspect, 0.14, 0.04),
          4,
          4,
          false,
          positionsOut,
          uvsOut,
          alphasOut,
          indicesOut
        );
      }
    }
  };

  addVisibleArmChain(11, 13, 15, leftHandCenterCam);
  addVisibleArmChain(12, 14, 16, rightHandCenterCam);

  if (anyVisibleArms) visibleBodyZones.push('Arms');
  if (anyVisibleHands) visibleBodyZones.push('Hands');

  // 4. NECK & COLLAR BRIDGE
  const rNose = refPose[0];
  const lNose = livePoseCam[0];

  if (rNose && lNose) {
    addSubdividedQuad(
      buildLimbQuad(rNose, refShoulderMid, refShoulderW * 0.25, refShoulderW * 0.36, refAspect, 0.05, 0.2),
      buildLimbQuad(lNose, liveShoulderMid, liveShoulderW * 0.25, liveShoulderW * 0.36, videoAspect, 0.05, 0.2),
      3,
      3,
      false,
      positionsOut,
      uvsOut,
      alphasOut,
      indicesOut
    );
  }

  // 5. FULL HEAD, HAIRSTYLE & EARS HALO
  const buildHeadBox = (
    nose: Point2D,
    lEar: Point2D,
    rEar: Point2D,
    shWMetric: number,
    aspect: number
  ): [Point2D, Point2D, Point2D, Point2D] => {
    const earMidX = (lEar.x + rEar.x) * 0.5;
    const earMidY = (lEar.y + rEar.y) * 0.5;
    const cx = nose.x * 0.45 + earMidX * 0.55;
    const cy = nose.y * 0.45 + earMidY * 0.55;

    const dxMetric = (rEar.x - lEar.x) * aspect;
    const dyMetric = rEar.y - lEar.y;
    const earDist = Math.max(shWMetric * 0.38, Math.hypot(dxMetric, dyMetric));
    const uxMetric = earDist > 1e-4 ? dxMetric / Math.max(1e-4, Math.hypot(dxMetric, dyMetric)) : 1;
    const uyMetric = earDist > 1e-4 ? dyMetric / Math.max(1e-4, Math.hypot(dxMetric, dyMetric)) : 0;

    // Upward unit vector in metric space
    let vxMetric = uyMetric;
    let vyMetric = -uxMetric;
    if (vyMetric > 0) {
      vxMetric = -vxMetric;
      vyMetric = -vyMetric;
    }

    const halfW = earDist * 0.94;
    const topH = earDist * 1.22;
    const botH = earDist * 0.88;

    const toUV = (mx: number, my: number): Point2D => ({
      x: cx + mx / Math.max(0.2, aspect),
      y: cy + my,
    });

    return [
      toUV(-uxMetric * halfW + vxMetric * topH, -uyMetric * halfW + vyMetric * topH),
      toUV(uxMetric * halfW + vxMetric * topH, uyMetric * halfW + vyMetric * topH),
      toUV(uxMetric * halfW - vxMetric * botH, uyMetric * halfW - vyMetric * botH),
      toUV(-uxMetric * halfW - vxMetric * botH, -uyMetric * halfW - vyMetric * botH),
    ];
  };

  const rLEar = refPose[7] || rLSh;
  const rREar = refPose[8] || rRSh;
  const lLEar = livePoseCam[7] || livePoseCam[11];
  const lREar = livePoseCam[8] || livePoseCam[12];

  if (rNose && lNose) {
    addSubdividedQuad(
      buildHeadBox(rNose, rLEar, rREar, refShoulderW, refAspect),
      buildHeadBox(lNose, lLEar, lREar, liveShoulderW, videoAspect),
      6,
      6,
      false,
      positionsOut,
      uvsOut,
      alphasOut,
      indicesOut
    );
  }

  return {
    mesh: {
      livePositionsNDC: new Float32Array(positionsOut),
      refUVs: new Float32Array(uvsOut),
      vertexAlphas: new Float32Array(alphasOut),
      indices: new Uint16Array(indicesOut),
    },
    visibleBodyZones,
  };
}

/**
 * Fallback for tight close-ups where shoulders are outside the webcam frame:
 * Builds a complete Head, Hair, Ears, and visible upper-neck quad from the 468 face landmarks
 * so Mode B still replaces full head shape, hairstyle, ears, and neck instead of inner face only.
 */
export function buildCloseUpHeadMesh(
  refFaceUVs: Float32Array,
  liveFacePts: Point2D[],
  videoAspect: number,
  refAspect: number,
  alignmentScale: number
): BodyBuildResult | null {
  if (refFaceUVs.length < 468 * 2 || liveFacePts.length < 468) return null;

  const getRefPt = (idx: number): Point2D => ({
    x: refFaceUVs[idx * 2],
    y: refFaceUVs[idx * 2 + 1],
  });

  // Landmarks: 234 (right cheek/ear edge), 454 (left cheek/ear edge), 10 (forehead top), 152 (chin)
  const buildFromFace = (
    lSide: Point2D,
    rSide: Point2D,
    topPt: Point2D,
    botPt: Point2D,
    aspect: number,
    scaleMul: number
  ): [Point2D, Point2D, Point2D, Point2D] => {
    const cx = (lSide.x + rSide.x) * 0.5;
    const cy = (topPt.y + botPt.y) * 0.5;

    const dxMetric = (rSide.x - lSide.x) * aspect;
    const dyMetric = rSide.y - lSide.y;
    const faceW = Math.max(0.05, Math.hypot(dxMetric, dyMetric)) * scaleMul;
    const faceH = Math.max(
      0.06,
      Math.hypot((botPt.x - topPt.x) * aspect, botPt.y - topPt.y)
    ) * scaleMul;

    const ux = dxMetric / Math.max(1e-4, Math.hypot(dxMetric, dyMetric));
    const uy = dyMetric / Math.max(1e-4, Math.hypot(dxMetric, dyMetric));
    let vx = uy;
    let vy = -ux;
    if (vy > 0) {
      vx = -vx;
      vy = -vy;
    }

    const halfW = faceW * 0.92;
    const topH = faceH * 0.98;
    const botH = faceH * 0.88; // Includes visible upper neck/collar when in frame

    const toUV = (mx: number, my: number): Point2D => ({
      x: cx + mx / Math.max(0.2, aspect),
      y: cy + my,
    });

    return [
      toUV(-ux * halfW + vx * topH, -uy * halfW + vy * topH),
      toUV(ux * halfW + vx * topH, uy * halfW + vy * topH),
      toUV(ux * halfW - vx * botH, uy * halfW - vy * botH),
      toUV(-ux * halfW - vx * botH, -uy * halfW - vy * botH),
    ];
  };

  const refQuad = buildFromFace(
    getRefPt(234),
    getRefPt(454),
    getRefPt(10),
    getRefPt(152),
    refAspect,
    1.0
  );
  const liveQuad = buildFromFace(
    liveFacePts[234],
    liveFacePts[454],
    liveFacePts[10],
    liveFacePts[152],
    videoAspect,
    alignmentScale
  );

  const positionsOut: number[] = [];
  const uvsOut: number[] = [];
  const alphasOut: number[] = [];
  const indicesOut: number[] = [];

  addSubdividedQuad(
    refQuad,
    liveQuad,
    6,
    6,
    false,
    positionsOut,
    uvsOut,
    alphasOut,
    indicesOut
  );

  const visibleBodyZones = ['Face', 'Head & Hair', 'Ears'];
  if (liveFacePts[152].y < 0.86) {
    visibleBodyZones.push('Neck');
  }

  return {
    mesh: {
      livePositionsNDC: new Float32Array(positionsOut),
      refUVs: new Float32Array(uvsOut),
      vertexAlphas: new Float32Array(alphasOut),
      indices: new Uint16Array(indicesOut),
    },
    visibleBodyZones,
  };
}
