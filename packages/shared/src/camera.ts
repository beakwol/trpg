import type { CameraCurvePoint } from './types.js';

/** 커브 미설정 시 기본 고정 각도 (45도 뷰) */
export const DEFAULT_CAMERA_ANGLE = 45;
export const MIN_CAMERA_ANGLE = 5;
export const MAX_CAMERA_ANGLE = 85;
export const MAX_CURVE_POINTS = 12;

/**
 * GM이 보낸 카메라 각도 구간표 정제:
 * 확대율 0~100%, 각도 5~85도로 클램프, 확대율 오름차순 정렬, 중복 확대율은 마지막 값 우선.
 */
export function sanitizeCameraCurve(input: unknown): CameraCurvePoint[] | null {
  if (!Array.isArray(input)) return null;
  const pts = input
    .slice(0, MAX_CURVE_POINTS)
    .map((p) => ({
      zoom: Number((p as { zoom?: unknown })?.zoom),
      angle: Number((p as { angle?: unknown })?.angle),
    }))
    .filter((p) => Number.isFinite(p.zoom) && Number.isFinite(p.angle))
    .map((p) => ({
      zoom: Math.max(0, Math.min(100, p.zoom)),
      angle: Math.max(MIN_CAMERA_ANGLE, Math.min(MAX_CAMERA_ANGLE, p.angle)),
    }))
    .sort((a, b) => a.zoom - b.zoom);

  const dedup: CameraCurvePoint[] = [];
  for (const p of pts) {
    if (dedup.length && Math.abs(dedup[dedup.length - 1].zoom - p.zoom) < 1e-6) dedup[dedup.length - 1] = p;
    else dedup.push(p);
  }
  return dedup.length ? dedup : null;
}

/**
 * 현재 확대율(0~100%)에 대한 카메라 각도.
 * 구간표를 Fritsch–Carlson 단조 3차(cubic hermite) 보간 — 설정한 값 사이를
 * 출렁임(오버슈트) 없이 곡률을 갖고 점진적으로 통과한다. (사용자 요구: 구간 세분/곡률화)
 * 구간 범위 밖 확대율은 양 끝 값으로 클램프.
 */
export function angleForZoom(points: CameraCurvePoint[] | null | undefined, zoomPct: number): number {
  if (!points || points.length === 0) return DEFAULT_CAMERA_ANGLE;
  const sorted = [...points].sort((a, b) => a.zoom - b.zoom);
  if (sorted.length === 1) return sorted[0].angle;

  const n = sorted.length;
  const xs = sorted.map((p) => p.zoom);
  const ys = sorted.map((p) => p.angle);
  const z = Math.max(xs[0], Math.min(xs[n - 1], zoomPct));

  const h: number[] = [];
  const m: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    h.push(Math.max(xs[i + 1] - xs[i], 1e-6));
    m.push((ys[i + 1] - ys[i]) / h[i]);
  }

  // 접선(단조 보장): 끝점은 인접 기울기, 내부는 평균 후 Fritsch–Carlson 제한
  const t: number[] = new Array(n).fill(0);
  t[0] = m[0];
  t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) {
      t[i] = 0;
      t[i + 1] = 0;
      continue;
    }
    const a = t[i] / m[i];
    const b = t[i + 1] / m[i];
    const s = a * a + b * b;
    if (s > 9) {
      const tau = 3 / Math.sqrt(s);
      t[i] = tau * a * m[i];
      t[i + 1] = tau * b * m[i];
    }
  }

  let i = 0;
  while (i < n - 2 && z > xs[i + 1]) i++;
  const dx = h[i];
  const u = (z - xs[i]) / dx;
  const u2 = u * u;
  const u3 = u2 * u;
  const h00 = 2 * u3 - 3 * u2 + 1;
  const h10 = u3 - 2 * u2 + u;
  const h01 = -2 * u3 + 3 * u2;
  const h11 = u3 - u2;
  return h00 * ys[i] + h10 * dx * t[i] + h01 * ys[i + 1] + h11 * dx * t[i + 1];
}
