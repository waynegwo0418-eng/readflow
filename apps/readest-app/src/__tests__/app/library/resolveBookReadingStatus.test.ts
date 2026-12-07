import { describe, expect, it } from 'vitest';
import { resolveBookReadingStatus } from '@/app/library/utils/libraryUtils';

describe('resolveBookReadingStatus', () => {
  it('honors explicit unread status even when progress exists', () => {
    expect(resolveBookReadingStatus({ readingStatus: 'unread', progress: [25, 100] })).toBe(
      'unread',
    );
  });

  it('honors explicit finished, reading, and abandoned overrides', () => {
    expect(resolveBookReadingStatus({ readingStatus: 'finished', progress: [10, 100] })).toBe(
      'finished',
    );
    expect(resolveBookReadingStatus({ readingStatus: 'reading', progress: [100, 100] })).toBe(
      'reading',
    );
    expect(resolveBookReadingStatus({ readingStatus: 'abandoned', progress: [30, 100] })).toBe(
      'abandoned',
    );
  });

  it('derives reading/finished/unread from progress when explicit status is absent', () => {
    expect(resolveBookReadingStatus({ progress: [100, 100] })).toBe('finished');
    expect(resolveBookReadingStatus({ progress: [15, 100] })).toBe('reading');
    expect(resolveBookReadingStatus({ progress: [0, 100] })).toBe('unread');
    expect(resolveBookReadingStatus({})).toBe('unread');
  });
});
