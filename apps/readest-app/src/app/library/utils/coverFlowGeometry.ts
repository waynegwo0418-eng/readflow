export interface CoverFlowTransform {
  x: number;
  depth: number;
  rotationY: number;
  scale: number;
  alpha: number;
  zIndex: number;
}

export const COVER_FLOW_EDGE_LIMIT = 0.35;
export const COVER_FLOW_VISIBILITY_THRESHOLD = 0.001;
export const COVER_FLOW_MAX_FLING_VELOCITY = 40;

/**
 * Computes 3D perspective transform for an item at signed `distance = index - position`.
 * Ported 1:1 from Lumi_Books `CoverFlowGeometry.kt`.
 */
export function computeCoverFlowTransform(
  distance: number,
  coverWidth: number,
): CoverFlowTransform {
  const safeWidth = Math.max(40, coverWidth);
  const centerGap = safeWidth * 0.62;
  const stackDistance = safeWidth * 0.12;
  const camera = safeWidth * 6;

  const a = Math.abs(distance);
  const focus = 1 - Math.exp(-a * a * 2.5);
  const side = Math.max(0, a - 1);

  const rotationY =
    -Math.sign(distance) *
    Math.min(62, (50 * Math.tanh(a * 1.5)) / Math.tanh(1.5) + 7 * (1 - Math.exp(-side * side)));

  const depth =
    safeWidth * ((0.383 * focus) / (1 - Math.exp(-2.5)) + (0.35 * side * side) / (1 + side));

  const scale = camera / (camera + depth);
  const tanh16 = Math.tanh(1.6);
  const tanhD = Math.tanh(distance * 1.6);
  const x =
    (centerGap * tanhD) / tanh16 +
    stackDistance * distance * (1 - Math.exp(-a * a)) * 0.8 -
    ((stackDistance * tanhD) / tanh16) * (1 - Math.exp(-1)) * 0.8;

  const alpha = Math.min(1, Math.max(0, 4.5 - a));
  const zIndex = Math.round(1000 - a * 100);

  return {
    x,
    depth,
    rotationY: Object.is(rotationY, -0) ? 0 : rotationY,
    scale,
    alpha,
    zIndex,
  };
}

/**
 * Inclusive index range [start, end] of covers visible around `position`.
 */
export function coverFlowVisibleRange(position: number, count: number): [number, number] | null {
  if (count <= 0) return null;
  const start = Math.max(0, Math.floor(position - 4.5));
  const end = Math.min(count - 1, Math.ceil(position + 4.5));
  return start <= end ? [start, end] : null;
}

/**
 * Clamps drag position with rubber-band resistance beyond list bounds.
 */
export function coverFlowResist(position: number, count: number): number {
  if (count <= 0) return 0;
  if (position < 0) {
    return -COVER_FLOW_EDGE_LIMIT * Math.tanh(-position / COVER_FLOW_EDGE_LIMIT);
  }
  const maxIndex = count - 1;
  if (position > maxIndex) {
    return (
      maxIndex + COVER_FLOW_EDGE_LIMIT * Math.tanh((position - maxIndex) / COVER_FLOW_EDGE_LIMIT)
    );
  }
  return position;
}

/**
 * Computes velocity-assisted discrete landing index when a pointer/wheel gesture ends.
 */
export function coverFlowReleaseTarget(
  position: number,
  velocityItemsPerSec: number,
  count: number,
  motionEnabled = true,
): number {
  if (count <= 0) return 0;
  const clamped = Math.max(0, Math.min(count - 1, position));
  if (!motionEnabled) {
    return Math.round(clamped);
  }
  const clampedVel = Math.max(
    -COVER_FLOW_MAX_FLING_VELOCITY,
    Math.min(COVER_FLOW_MAX_FLING_VELOCITY, velocityItemsPerSec),
  );
  const projected = clamped + clampedVel * 0.16;
  return Math.max(0, Math.min(count - 1, Math.round(projected)));
}
