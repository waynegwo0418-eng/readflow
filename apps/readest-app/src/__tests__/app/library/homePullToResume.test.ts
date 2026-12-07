import { describe, expect, it } from 'vitest';
import {
  PULL_TO_RESUME_DAMPING,
  PULL_TO_RESUME_MAX_OFFSET_PX,
  PULL_TO_RESUME_THRESHOLD_PX,
  applyPullToResumeDamping,
  computePullToResumeProgress,
  shouldOpenRecentBookOnRelease,
} from '@/app/library/utils/homePullToResume';

describe('homePullToResume', () => {
  it('returns 0 for negative or zero pull', () => {
    expect(applyPullToResumeDamping(-20)).toBe(0);
    expect(computePullToResumeProgress(0)).toBe(0);
    expect(shouldOpenRecentBookOnRelease(0)).toBe(false);
  });

  it('applies damping and caps at maximum overscroll', () => {
    expect(applyPullToResumeDamping(100)).toBeCloseTo(100 * PULL_TO_RESUME_DAMPING, 5);
    expect(applyPullToResumeDamping(1000)).toBe(PULL_TO_RESUME_MAX_OFFSET_PX);
  });

  it('opens recent book only when offset meets threshold', () => {
    expect(computePullToResumeProgress(PULL_TO_RESUME_THRESHOLD_PX / 2)).toBeCloseTo(0.5, 5);
    expect(shouldOpenRecentBookOnRelease(PULL_TO_RESUME_THRESHOLD_PX - 1)).toBe(false);
    expect(shouldOpenRecentBookOnRelease(PULL_TO_RESUME_THRESHOLD_PX)).toBe(true);
    expect(computePullToResumeProgress(PULL_TO_RESUME_THRESHOLD_PX * 1.5)).toBe(1);
  });
});
