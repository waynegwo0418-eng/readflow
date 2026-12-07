/**
 * Home pull-to-resume math constants and helpers.
 * Adapted 1:1 from Lumi_Books `HomePullToResume.kt`.
 */
export const PULL_TO_RESUME_DAMPING = 0.4;
export const PULL_TO_RESUME_THRESHOLD_PX = 96;
export const PULL_TO_RESUME_MAX_OFFSET_PX = 148;

export function applyPullToResumeDamping(rawDeltaY: number): number {
  if (rawDeltaY <= 0) return 0;
  return Math.min(PULL_TO_RESUME_MAX_OFFSET_PX, rawDeltaY * PULL_TO_RESUME_DAMPING);
}

export function computePullToResumeProgress(offsetPx: number): number {
  if (offsetPx <= 0) return 0;
  return Math.min(1, offsetPx / PULL_TO_RESUME_THRESHOLD_PX);
}

export function shouldOpenRecentBookOnRelease(
  offsetPx: number,
  thresholdPx = PULL_TO_RESUME_THRESHOLD_PX,
): boolean {
  return offsetPx >= thresholdPx;
}
