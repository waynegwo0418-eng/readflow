import type { ReadingSpeed, ReadingSpeedSample } from '@/types/statistics';

/** Minimum reading in a day for it to count toward a streak. */
const MIN_STREAK_SECONDS = 60;

export type ReadingRange = 'week' | 'month' | 'year';

export interface ReadingBar {
  /** Local day, month, or year this bar covers. */
  date: Date;
  seconds: number;
  label?: string;
}

/** Consistent minute rounding shared across Home, Stats, Chart, Heatmap, and Journal. */
export const formatSecondsAsMinutes = (seconds: number): number => {
  if (!Number.isFinite(seconds) || seconds <= 0) return 0;
  return Math.max(1, Math.round(seconds / 60));
};

/** 'YYYY-MM-DD' for a local date. */
export const toDateKey = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

const addDays = (date: Date, days: number) => {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
};

/** Split intervals at local midnight and sum counts and time by language and unit. */
export const getDailyReadingSpeeds = (
  samples: ReadingSpeedSample[],
  startMs: number,
  endMs: number,
): Map<string, ReadingSpeed[]> => {
  const days = new Map<string, Map<string, ReadingSpeed>>();
  for (const sample of samples) {
    const end = Math.min(endMs, sample.startTimeMs + sample.durationMs);
    let start = Math.max(startMs, sample.startTimeMs);
    while (start < end) {
      const date = new Date(start);
      const key = toDateKey(date);
      const midnight = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime();
      const until = Math.min(end, midnight);
      const durationMs = until - start;
      const speeds = days.get(key) ?? new Map<string, ReadingSpeed>();
      const speedKey = `${sample.lang ?? ''}:${sample.unit}`;
      const entry = speeds.get(speedKey) ?? {
        unit: sample.unit,
        ...(sample.lang ? { lang: sample.lang } : {}),
        count: 0,
        durationMs: 0,
      };
      entry.count += (sample.count * durationMs) / sample.durationMs;
      entry.durationMs += durationMs;
      speeds.set(speedKey, entry);
      days.set(key, speeds);
      start = until;
    }
  }
  return new Map([...days].map(([key, units]) => [key, [...units.values()]]));
};

/** Folds quarter-hour totals into seconds read on each local day. */
export const getDailySeconds = (
  quarters: { quarter: number; seconds: number }[],
): Map<string, number> => {
  const daily = new Map<string, number>();
  for (const { quarter, seconds } of quarters) {
    const key = toDateKey(new Date(quarter * 900 * 1000));
    daily.set(key, (daily.get(key) ?? 0) + seconds);
  }
  return daily;
};

export type BookReading = {
  bookMd5: string;
  title: string;
  authors: string;
  seconds: number;
};

export type BookQuarterHourDuration = BookReading & { quarter: number };

/** Keep book identity while folding the same quarter-hour buckets as the charts. */
export const getDailyBookReadings = (
  quarters: BookQuarterHourDuration[],
): Map<string, BookReading[]> => {
  const days = new Map<string, Map<string, BookReading>>();
  for (const { quarter, ...reading } of quarters) {
    if (reading.seconds <= 0) continue;
    const key = toDateKey(new Date(quarter * 900 * 1000));
    const books = days.get(key) ?? new Map<string, BookReading>();
    const previous = books.get(reading.bookMd5);
    books.set(reading.bookMd5, {
      ...reading,
      seconds: (previous?.seconds ?? 0) + reading.seconds,
    });
    days.set(key, books);
  }
  return new Map(
    [...days].map(([key, books]) => [
      key,
      [...books.values()].sort(
        (a, b) => b.seconds - a.seconds || a.bookMd5.localeCompare(b.bookMd5),
      ),
    ]),
  );
};

/** Monday-first month matching the unified Home/Stats/Calendar week start; dates stay local. */
export const getCalendarDays = (month: Date): (Date | null)[] => {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const offset = (first.getDay() + 6) % 7;
  const length = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  return Array.from({ length: Math.ceil((offset + length) / 7) * 7 }, (_, index) =>
    index < offset || index >= offset + length
      ? null
      : new Date(month.getFullYear(), month.getMonth(), index - offset + 1),
  );
};

/** The current streak runs to today, or to yesterday until today counts. */
export const getStreaks = (daily: Map<string, number>, today = new Date()) => {
  const isReadingDay = (date: Date) => (daily.get(toDateKey(date)) ?? 0) >= MIN_STREAK_SECONDS;
  let current = 0;
  for (let day = isReadingDay(today) ? today : addDays(today, -1); isReadingDay(day); ) {
    current++;
    day = addDays(day, -1);
  }

  let longest = 0;
  let run = 0;
  let previous = '';
  const days = [...daily.keys()].filter((key) => daily.get(key)! >= MIN_STREAK_SECONDS).sort();
  for (const key of days) {
    run = previous && toDateKey(addDays(new Date(`${previous}T00:00:00`), 1)) === key ? run + 1 : 1;
    longest = Math.max(longest, run);
    previous = key;
  }
  return { current, longest };
};

/** Start of the calendar week (Monday-first, unified across Home & Stats), month or year. */
export const shiftPeriod = (range: ReadingRange, date: Date, delta: number): Date => {
  const year = date.getFullYear();
  if (range === 'year') return new Date(year + delta, 0, 1);
  if (range === 'month') return new Date(year, date.getMonth() + delta, 1);
  const offsetToMonday = (date.getDay() + 6) % 7;
  return new Date(year, date.getMonth(), date.getDate() - offsetToMonday + 7 * delta);
};

/** Bars for each day of the calendar week or month holding `date`, or for each month of its year. */
export const getReadingBars = (
  daily: Map<string, number>,
  range: ReadingRange,
  date = new Date(),
): ReadingBar[] => {
  const start = shiftPeriod(range, date, 0);
  if (range === 'year') {
    return Array.from({ length: 12 }, (_, i) => {
      const month = new Date(start.getFullYear(), i, 1);
      const prefix = toDateKey(month).slice(0, 8);
      let seconds = 0;
      for (const [key, value] of daily) {
        if (key.startsWith(prefix)) seconds += value;
      }
      return { date: month, seconds };
    });
  }
  const end = shiftPeriod(range, start, 1);
  const bars: ReadingBar[] = [];
  for (let day = start; day < end; day = addDays(day, 1)) {
    bars.push({ date: day, seconds: daily.get(toDateKey(day)) ?? 0 });
  }
  return bars;
};

/**
 * Genuine lifetime trend bars for the "All Time" scope:
 * aggregates by month when span <= 24 months, or by year when span > 24 months.
 */
export const getAllTimeReadingBars = (
  daily: Map<string, number>,
  today = new Date(),
): { bars: ReadingBar[]; granularity: 'month' | 'year' } => {
  const todayKey = toDateKey(today);
  const positiveKeys = [...daily.entries()]
    .filter(([key, sec]) => sec > 0 && key <= todayKey && /^\d{4}-\d{2}-\d{2}$/.test(key))
    .map(([key]) => key)
    .sort();

  if (positiveKeys.length === 0) {
    const start = new Date(today.getFullYear(), today.getMonth() - 5, 1);
    const bars: ReadingBar[] = [];
    for (let i = 0; i < 6; i++) {
      bars.push({
        date: new Date(start.getFullYear(), start.getMonth() + i, 1),
        seconds: 0,
      });
    }
    return { bars, granularity: 'month' };
  }

  const firstKey = positiveKeys[0]!;
  const startYear = Number(firstKey.slice(0, 4));
  const startMonth = Number(firstKey.slice(5, 7)) - 1;
  const endYear = today.getFullYear();
  const endMonth = today.getMonth();
  const totalMonths = (endYear - startYear) * 12 + (endMonth - startMonth) + 1;

  if (totalMonths > 24) {
    const byYear = new Map<number, number>();
    for (const [key, sec] of daily) {
      if (sec <= 0 || key > todayKey || !/^\d{4}-/.test(key)) continue;
      const y = Number(key.slice(0, 4));
      byYear.set(y, (byYear.get(y) ?? 0) + sec);
    }
    const bars: ReadingBar[] = [];
    for (let y = startYear; y <= endYear; y++) {
      bars.push({
        date: new Date(y, 0, 1),
        seconds: byYear.get(y) ?? 0,
        label: String(y),
      });
    }
    return { bars, granularity: 'year' };
  }

  const byMonth = new Map<string, number>();
  for (const [key, sec] of daily) {
    if (sec <= 0 || key > todayKey || !/^\d{4}-\d{2}-/.test(key)) continue;
    const prefix = key.slice(0, 7);
    byMonth.set(prefix, (byMonth.get(prefix) ?? 0) + sec);
  }
  const bars: ReadingBar[] = [];
  const count = Math.max(6, totalMonths);
  const firstMonthDate = new Date(endYear, endMonth - count + 1, 1);
  for (let i = 0; i < count; i++) {
    const d = new Date(firstMonthDate.getFullYear(), firstMonthDate.getMonth() + i, 1);
    const prefix = toDateKey(d).slice(0, 7);
    bars.push({ date: d, seconds: byMonth.get(prefix) ?? 0 });
  }
  return { bars, granularity: 'month' };
};
