import clsx from 'clsx';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import tinycolor from 'tinycolor2';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CaretLeft, CaretRight } from '@/components/icons';
import SegmentedControl from '@/components/SegmentedControl';
import { useTranslation } from '@/hooks/useTranslation';
import { useSettingsStore } from '@/store/settingsStore';
import { resolveThemePalette, useThemeStore } from '@/store/themeStore';
import {
  formatSecondsAsMinutes,
  getAllTimeReadingBars,
  getReadingBars,
  shiftPeriod,
  toDateKey,
  type ReadingRange,
} from '@/services/statistics/readingStats';
import { formatDuration } from '@/utils/duration';
import { getLocale } from '@/utils/misc';

const NICE_Y_STEPS = [15, 20, 30, 60, 120, 180, 300, 600, 1200, 2400] as const;

function computeNiceYAxis(targetMinutes: number): { max: number; ticks: number[] } {
  const safeTarget = Math.max(30, targetMinutes);
  let chosenStep: number = NICE_Y_STEPS[NICE_Y_STEPS.length - 1]!;
  for (const step of NICE_Y_STEPS) {
    const count = Math.ceil(safeTarget / step);
    if (count >= 2 && count <= 5) {
      chosenStep = step;
      break;
    }
  }
  const steps = Math.max(2, Math.ceil(safeTarget / chosenStep));
  const max = steps * chosenStep;
  const ticks = Array.from({ length: steps + 1 }, (_, i) => i * chosenStep);
  return { max, ticks };
}

interface ReadingTimeChartProps {
  daily: Map<string, number>;
  controlledRange?: ReadingRange | 'all';
  controlledPeriod?: Date;
  hideControls?: boolean;
  dailyGoalMinutes?: number;
}

interface ChartDatum {
  key: string;
  label: string;
  fullLabel: string;
  minutes: number;
  seconds: number;
  isFuture: boolean;
}

const ReadingTimeChart: React.FC<ReadingTimeChartProps> = ({
  daily,
  controlledRange,
  controlledPeriod,
  hideControls = false,
  dailyGoalMinutes = 0,
}) => {
  const _ = useTranslation();
  const { settings } = useSettingsStore();
  const { themeColor, isDarkMode } = useThemeStore();
  const isEink = !!settings.globalViewSettings?.isEink;
  const [internalRange, setRange] = useState<ReadingRange>('week');
  const [internalPeriod, setPeriod] = useState(() => new Date());
  const range = controlledRange ?? internalRange;
  const period = controlledPeriod ?? internalPeriod;
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const pointerDownRef = useRef(false);

  useEffect(() => {
    setSelectedIndex(null);
  }, [controlledRange, controlledPeriod]);

  const locale = getLocale();
  const todayKey = toDateKey(new Date());
  const today = useMemo(() => new Date(`${todayKey}T23:59:59`), [todayKey]);

  // Filter out future dates reported by ahead device clocks.
  const pastDaily = useMemo(
    () => new Map([...daily].filter(([key]) => key <= todayKey)),
    [daily, todayKey],
  );

  const { bars, granularity } = useMemo(() => {
    if (range === 'all') {
      return getAllTimeReadingBars(pastDaily, today);
    }
    return {
      bars: getReadingBars(pastDaily, range, period),
      granularity: range === 'year' ? ('year-months' as const) : ('day' as const),
    };
  }, [pastDaily, range, period, today]);

  const start = bars[0]?.date ?? today;
  const end = range === 'all' ? today : shiftPeriod(range, start, 1);
  const isCurrent = range === 'all' || end > today;
  const firstKey = useMemo(() => [...pastDaily.keys(), todayKey].sort()[0]!, [pastDaily, todayKey]);

  const total = useMemo(() => bars.reduce((sum, b) => sum + b.seconds, 0), [bars]);
  const lastIndex = useMemo(
    () => Math.max(0, bars.filter((bar) => bar.date <= today).length - 1),
    [bars, today],
  );
  const daysEnd = isCurrent
    ? new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1)
    : end;
  const days = Math.max(1, Math.round((daysEnd.getTime() - start.getTime()) / 86400000));

  const formatTime = (seconds: number) => formatDuration(formatSecondsAsMinutes(seconds), _);

  const formatBarFullLabel = (date: Date) => {
    if (granularity === 'year') return String(date.getFullYear());
    if (granularity === 'month' || granularity === 'year-months') {
      return date.toLocaleDateString(locale, { month: 'long', year: 'numeric' });
    }
    return date.toLocaleDateString(locale, { weekday: 'short', month: 'short', day: 'numeric' });
  };

  const chartData: ChartDatum[] = useMemo(
    () =>
      bars.map((item, idx) => {
        let label = '';
        if (granularity === 'year') {
          label = item.label || String(item.date.getFullYear());
        } else if (granularity === 'month') {
          label = item.date.toLocaleDateString(locale, { month: 'short' });
        } else if (granularity === 'year-months') {
          label = item.date.toLocaleDateString(locale, { month: 'narrow' });
        } else if (range === 'week') {
          label = item.date.toLocaleDateString(locale, { weekday: 'narrow' });
        } else {
          label =
            (idx % 5 === 0 && bars.length - 1 - idx >= 3) || idx === bars.length - 1
              ? String(item.date.getDate())
              : '';
        }
        return {
          key: toDateKey(item.date),
          label,
          fullLabel: formatBarFullLabel(item.date),
          minutes: formatSecondsAsMinutes(item.seconds),
          seconds: item.seconds,
          isFuture: range !== 'all' && item.date > today,
        };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bars, granularity, locale, range, today],
  );

  const showGoalLine = dailyGoalMinutes > 0 && (range === 'week' || range === 'month') && !isEink;
  const isZh = locale.toLowerCase().startsWith('zh');
  const yAxis = useMemo(() => {
    const dataMax = Math.max(0, ...chartData.map((d) => d.minutes));
    const target = showGoalLine ? Math.max(dataMax, dailyGoalMinutes) : dataMax;
    return computeNiceYAxis(target);
  }, [chartData, showGoalLine, dailyGoalMinutes]);
  const formatYAxisTick = (v: number) => {
    if (v === 0) return '0';
    if (yAxis.max <= 120 || v < 60) {
      return isZh ? `${v}分` : `${v}m`;
    }
    const h = v % 60 === 0 ? String(v / 60) : (v / 60).toFixed(1);
    return isZh ? `${h}时` : `${h}h`;
  };

  const periodLabel =
    range === 'all'
      ? _('All Time')
      : range === 'year'
        ? String(start.getFullYear())
        : range === 'month'
          ? start.toLocaleDateString(locale, { month: 'long', year: 'numeric' })
          : new Intl.DateTimeFormat(locale, {
              month: 'short',
              day: 'numeric',
            }).formatRange(start, bars[bars.length - 1]?.date ?? today);

  const [previousLabel, nextLabel] =
    range === 'all'
      ? ['', '']
      : {
          week: [_('Previous Week'), _('Next Week')],
          month: [_('Previous Month'), _('Next Month')],
          year: [_('Previous Year'), _('Next Year')],
        }[range];

  const changePeriod = (delta: number) => {
    if (range === 'all') return;
    setPeriod(shiftPeriod(range, start, delta));
    setSelectedIndex(null);
  };

  const activePalette = useMemo(
    () => resolveThemePalette(themeColor, isDarkMode),
    [themeColor, isDarkMode],
  );
  const selectedBar = selectedIndex !== null ? chartData[selectedIndex] : undefined;
  const barFill = isEink ? (isDarkMode ? '#FFFFFF' : '#000000') : 'var(--color-primary)';
  const gridStroke = isEink
    ? 'var(--color-base-content)'
    : tinycolor(activePalette['base-content'])
        .setAlpha(isDarkMode ? 0.1 : 0.08)
        .toRgbString();
  const axisTickColor = isEink
    ? activePalette['base-content']
    : tinycolor(activePalette['base-content'])
        .setAlpha(isDarkMode ? 0.62 : 0.56)
        .toRgbString();

  return (
    <div className='flex flex-col gap-3'>
      {!hideControls && range !== 'all' && (
        <>
          <SegmentedControl<ReadingRange>
            fullWidth
            ariaLabel={_('Time Range')}
            options={[
              { value: 'week', label: _('Week') },
              { value: 'month', label: _('Month') },
              { value: 'year', label: _('Year') },
            ]}
            value={range}
            onChange={(value) => {
              setRange(value);
              setPeriod(new Date());
              setSelectedIndex(null);
            }}
          />
          <div className='flex items-center justify-between'>
            <span className='text-sm font-medium tabular-nums'>{periodLabel}</span>
            <div className='flex items-center gap-1'>
              <button
                type='button'
                aria-label={previousLabel}
                disabled={toDateKey(start) <= firstKey}
                onClick={() => changePeriod(-1)}
                className='btn btn-ghost btn-circle touch-target text-base-content/80 h-9 min-h-9 w-9 p-0 disabled:bg-transparent disabled:text-base-content/35 disabled:opacity-100'
              >
                <CaretLeft size={18} className='rtl:-scale-x-100' />
              </button>
              <button
                type='button'
                aria-label={nextLabel}
                disabled={isCurrent}
                onClick={() => changePeriod(1)}
                className='btn btn-ghost btn-circle touch-target text-base-content/80 h-9 min-h-9 w-9 p-0 disabled:bg-transparent disabled:text-base-content/35 disabled:opacity-100'
              >
                <CaretRight size={18} className='rtl:-scale-x-100' />
              </button>
            </div>
          </div>
          <div role='status'>
            <div className='text-2xl font-bold tabular-nums'>
              {formatTime(selectedBar ? selectedBar.seconds : total)}
            </div>
            <div className='text-base-content/65 text-xs'>
              {selectedBar
                ? selectedBar.fullLabel
                : _('Daily average {{time}}', { time: formatTime(total / days) })}
            </div>
          </div>
        </>
      )}

      {hideControls && selectedBar && (
        <div role='status' className='text-base-content/75 text-xs font-medium tabular-nums'>
          {selectedBar.fullLabel} · {formatTime(selectedBar.seconds)}
        </div>
      )}

      <div
        role='group'
        tabIndex={0}
        aria-label={_('Reading Time')}
        onPointerDown={() => {
          pointerDownRef.current = true;
        }}
        onPointerUp={() => {
          pointerDownRef.current = false;
        }}
        onPointerCancel={() => {
          pointerDownRef.current = false;
        }}
        onFocus={() => {
          if (!pointerDownRef.current && selectedIndex === null) {
            setSelectedIndex(lastIndex);
          }
        }}
        onBlur={() => setSelectedIndex(null)}
        onKeyDownCapture={(e) => {
          if (e.key === 'ArrowLeft') {
            e.preventDefault();
            e.stopPropagation();
            setSelectedIndex((prev) => Math.max(0, (prev ?? lastIndex) - 1));
          } else if (e.key === 'ArrowRight') {
            e.preventDefault();
            e.stopPropagation();
            setSelectedIndex((prev) => Math.min(lastIndex, (prev ?? lastIndex) + 1));
          }
        }}
        className='relative h-48 w-full select-none outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/40 focus-visible:rounded-lg'
      >
        {total === 0 && (
          <div className='text-base-content/45 pointer-events-none absolute inset-0 z-10 flex items-center justify-center text-xs'>
            {_('No reading activity in this period')}
          </div>
        )}
        <ResponsiveContainer
          width='100%'
          height='100%'
          minWidth={0}
          minHeight={160}
          initialDimension={{ width: 340, height: 192 }}
        >
          <BarChart
            data={chartData}
            margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
            onClick={(state) => {
              const idx =
                typeof state?.activeTooltipIndex === 'number' ? state.activeTooltipIndex : null;
              if (idx !== null && idx <= lastIndex) {
                setSelectedIndex((prev) => (prev === idx ? null : idx));
              }
            }}
          >
            <CartesianGrid strokeDasharray='3 3' vertical={false} stroke={gridStroke} />
            <XAxis
              dataKey='label'
              axisLine={false}
              tickLine={false}
              tick={{ fill: axisTickColor, fontSize: 11 }}
              interval={0}
            />
            <YAxis
              width={42}
              domain={[0, yAxis.max]}
              ticks={yAxis.ticks}
              axisLine={false}
              tickLine={false}
              tick={{ fill: axisTickColor, fontSize: 11 }}
              tickFormatter={formatYAxisTick}
            />
            {showGoalLine && (
              <ReferenceLine
                y={dailyGoalMinutes}
                stroke='var(--color-primary)'
                strokeOpacity={0.72}
                strokeWidth={1.5}
                strokeDasharray='5 4'
              />
            )}
            <Tooltip
              cursor={{ fill: isDarkMode ? 'rgba(255,255,255,0.06)' : 'rgba(28,25,23,0.05)' }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const d = payload[0]?.payload as ChartDatum | undefined;
                if (!d || d.isFuture) return null;
                return (
                  <div className='bg-[var(--surface-elevated)] border border-[var(--border-subtle)] text-base-content rounded-xl px-3 py-2 text-xs shadow-lg'>
                    <p className='font-semibold'>{d.fullLabel}</p>
                    <p className='text-primary mt-0.5 font-bold tabular-nums'>
                      {formatTime(d.seconds)}
                    </p>
                  </div>
                );
              }}
            />
            <Bar
              dataKey='minutes'
              radius={[6, 6, 2, 2]}
              maxBarSize={28}
              isAnimationActive={!isEink}
              animationDuration={280}
            >
              {chartData.map((entry, idx) => (
                <Cell
                  key={entry.key}
                  fill={barFill}
                  fillOpacity={
                    entry.isFuture
                      ? 0.1
                      : selectedIndex === null
                        ? 0.85
                        : selectedIndex === idx
                          ? 1
                          : 0.35
                  }
                  className={clsx(!entry.isFuture && 'cursor-pointer')}
                />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      {showGoalLine && (
        <div className='text-base-content/55 flex items-center justify-end gap-1.5 text-xs'>
          <span
            aria-hidden='true'
            className='border-primary/60 inline-block w-4 border-t border-dashed'
          />
          <span>{_('Goal: {{count}} min', { count: dailyGoalMinutes })}</span>
        </div>
      )}
    </div>
  );
};

export default ReadingTimeChart;
