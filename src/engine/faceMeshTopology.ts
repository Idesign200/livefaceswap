export interface Point2D {
  x: number;
  y: number;
}

// MediaPipe FaceMesh 468 outer oval silhouette landmarks (ordered clockwise)
export const FACE_OVAL_INDICES = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288,
  397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136,
  172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
];

// Second inner ring just inside the face oval for smooth multi-stop feathering
export const INNER_RING_INDICES = [
  151, 337, 299, 333, 298, 301, 368, 264, 447, 366, 401, 435,
  367, 364, 394, 395, 369, 396, 175, 171, 140, 170, 169, 135,
  138, 215, 177, 137, 227, 34, 139, 71, 68, 104, 69, 108,
];

// Inner lip opening polygon (excludes mouth cavity so live teeth/speech remain natural)
export const INNER_MOUTH_INDICES = [
  78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308,
  324, 318, 402, 317, 14, 87, 178, 88, 95,
];

// Left & right eye inner aperture polygons
export const LEFT_EYE_INDICES = [
  33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7,
];

export const RIGHT_EYE_INDICES = [
  362, 398, 384, 385, 386, 387, 388, 466, 263, 249, 390, 373, 374, 380, 381, 382,
];

// Cheek & forehead points used for skin luminance/chrominance sampling
export const SKIN_SAMPLE_INDICES = [
  151, 108, 337, 118, 119, 100, 47, 126, 209,
  347, 348, 329, 277, 355, 429, 50, 280, 195, 5, 4,
];

export const NOSE_BRIDGE_INDEX = 168;

function pointInPolygon(pt: Point2D, poly: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

interface Triangle {
  a: number;
  b: number;
  c: number;
}

function circumcircleContains(
  p: Point2D,
  a: Point2D,
  b: Point2D,
  c: Point2D
): boolean {
  const ax = a.x - p.x;
  const ay = a.y - p.y;
  const bx = b.x - p.x;
  const by = b.y - p.y;
  const cx = c.x - p.x;
  const cy = c.y - p.y;

  const det =
    (ax * ax + ay * ay) * (bx * cy - cx * by) -
    (bx * bx + by * by) * (ax * cy - cx * ay) +
    (cx * cx + cy * cy) * (ax * by - bx * ay);

  const orient = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  return orient > 0 ? det > 0 : det < 0;
}

/**
 * Computes a clean Delaunay triangulation over the first 468 MediaPipe face landmarks,
 * clipped strictly to the face oval and excluding inner mouth cavity triangles so speech
 * and mouth openings reveal the live speaker's teeth naturally.
 */
export function buildFaceMeshIndices(landmarks: Point2D[]): Uint16Array {
  const count = Math.min(468, landmarks.length);
  if (count < 468) return new Uint16Array(0);

  // Build super-triangle bounding all points
  const pts: Point2D[] = landmarks.slice(0, 468);
  const superA: Point2D = { x: -10, y: -10 };
  const superB: Point2D = { x: 10, y: -10 };
  const superC: Point2D = { x: 0, y: 10 };
  const allPts = [...pts, superA, superB, superC];
  const sA = 468;
  const sB = 469;
  const sC = 470;

  let triangles: Triangle[] = [{ a: sA, b: sB, c: sC }];

  for (let i = 0; i < 468; i++) {
    const p = allPts[i];
    const badTriangles: Triangle[] = [];

    for (let t = 0; t < triangles.length; t++) {
      const tri = triangles[t];
      if (circumcircleContains(p, allPts[tri.a], allPts[tri.b], allPts[tri.c])) {
        badTriangles.push(tri);
      }
    }

    const polygonEdges: Array<[number, number]> = [];
    for (let b = 0; b < badTriangles.length; b++) {
      const tri = badTriangles[b];
      const edges: Array<[number, number]> = [
        [tri.a, tri.b],
        [tri.b, tri.c],
        [tri.c, tri.a],
      ];
      for (const [e0, e1] of edges) {
        let shared = false;
        for (let b2 = 0; b2 < badTriangles.length; b2++) {
          if (b === b2) continue;
          const other = badTriangles[b2];
          if (
            (other.a === e0 || other.b === e0 || other.c === e0) &&
            (other.a === e1 || other.b === e1 || other.c === e1)
          ) {
            shared = true;
            break;
          }
        }
        if (!shared) {
          polygonEdges.push([e0, e1]);
        }
      }
    }

    triangles = triangles.filter((tri) => !badTriangles.includes(tri));
    for (const [e0, e1] of polygonEdges) {
      triangles.push({ a: e0, b: e1, c: i });
    }
  }

  const faceOvalPoly = FACE_OVAL_INDICES.map((idx) => pts[idx]);
  const innerMouthPoly = INNER_MOUTH_INDICES.map((idx) => pts[idx]);

  const validIndices: number[] = [];
  for (const tri of triangles) {
    if (tri.a >= 468 || tri.b >= 468 || tri.c >= 468) continue;

    const centroid: Point2D = {
      x: (pts[tri.a].x + pts[tri.b].x + pts[tri.c].x) / 3,
      y: (pts[tri.a].y + pts[tri.b].y + pts[tri.c].y) / 3,
    };

    if (!pointInPolygon(centroid, faceOvalPoly)) continue;
    if (pointInPolygon(centroid, innerMouthPoly)) continue;

    validIndices.push(tri.a, tri.b, tri.c);
  }

  return new Uint16Array(validIndices);
}

/**
 * Generates smooth per-vertex alpha feathering weights (0.0 at outer oval,
 * 0.68 on inner boundary ring, 0.25 at eye apertures for live iris preservation,
 * and 1.0 across cheeks/forehead/nose/lips).
 */
export function buildVertexFeatherWeights(): Float32Array {
  const weights = new Float32Array(468);
  weights.fill(1.0);

  for (const idx of INNER_RING_INDICES) {
    if (idx < 468) weights[idx] = 0.68;
  }

  for (const idx of FACE_OVAL_INDICES) {
    if (idx < 468) weights[idx] = 0.0;
  }

  // Softly blend around inner eye edges so live pupil & eyelid crease stays expressive
  for (const idx of LEFT_EYE_INDICES) {
    if (idx < 468) weights[idx] = 0.55;
  }
  for (const idx of RIGHT_EYE_INDICES) {
    if (idx < 468) weights[idx] = 0.55;
  }

  // Soft transition along inner lip rim
  for (const idx of INNER_MOUTH_INDICES) {
    if (idx < 468) weights[idx] = 0.45;
  }

  return weights;
}
