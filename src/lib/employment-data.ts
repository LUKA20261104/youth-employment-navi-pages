export type Metric = 'employmentRate' | 'unemploymentRate' | 'employedCount';

export type Observation = {
  month: string;
  employmentRate: number | null;
  unemploymentRate: number | null;
  employedCount: number | null;
};

export type ObservationFilter = {
  year?: string;
  fromMonth?: string;
  toMonth?: string;
};

export type MetricPoint = { month: string; value: number };

export type YoYComparison = {
  metric: Metric;
  currentMonth: string;
  previousMonth: string;
  currentValue: number | null;
  previousValue: number | null;
  difference: number | null;
  percentChange: number | null;
  status:
    | 'ready'
    | 'current-missing'
    | 'current-value-missing'
    | 'previous-missing'
    | 'previous-value-missing'
    | 'zero-baseline';
};

export type PeriodMetricSummary = {
  metric: Metric;
  first: MetricPoint | null;
  last: MetricPoint | null;
  minimum: MetricPoint | null;
  maximum: MetricPoint | null;
  average: number | null;
  difference: number | null;
  percentChange: number | null;
  sampleCount: number;
  missingCount: number;
};

export const METRICS: Metric[] = [
  'employmentRate',
  'unemploymentRate',
  'employedCount',
];

export function formatEmploymentValue(value: number | null, metric: Metric) {
  if (value === null || !Number.isFinite(value)) return '—';
  const formatted = new Intl.NumberFormat('ko-KR', {
    maximumFractionDigits: metric === 'employedCount' ? 10 : 2,
  }).format(value);
  return metric === 'employedCount' ? `${formatted}천 명` : `${formatted}%`;
}

export function filterObservations(
  observations: Observation[],
  { year = 'all', fromMonth = '', toMonth = '' }: ObservationFilter,
) {
  return observations.filter(
    (observation) =>
      (year === 'all' || observation.month.startsWith(year)) &&
      (!fromMonth || observation.month >= fromMonth) &&
      (!toMonth || observation.month <= toMonth),
  );
}

export function getMetricSeries(observations: Observation[], metric: Metric) {
  return observations.filter((observation) => observation[metric] !== null);
}

export function monthIndex(month: string) {
  const [year, monthNumber] = month.split('-').map(Number);
  return year * 12 + monthNumber;
}

export function getContiguousMetricSegments(
  observations: Observation[],
  metric: Metric,
) {
  const sorted = [...observations].sort((a, b) =>
    a.month.localeCompare(b.month),
  );
  const segments: MetricPoint[][] = [];
  let segment: MetricPoint[] = [];
  let previousIndex: number | null = null;

  for (const observation of sorted) {
    const value = observation[metric];
    const index = monthIndex(observation.month);
    if (value === null || !Number.isFinite(value)) {
      if (segment.length) segments.push(segment);
      segment = [];
      previousIndex = null;
      continue;
    }
    if (previousIndex !== null && index - previousIndex > 1) {
      if (segment.length) segments.push(segment);
      segment = [];
    }
    segment.push({ month: observation.month, value });
    previousIndex = index;
  }

  if (segment.length) segments.push(segment);
  return segments;
}

function previousYearMonth(month: string) {
  const [year, monthNumber] = month.split('-');
  return `${Number(year) - 1}-${monthNumber}`;
}

export function compareYearOnYear(
  observations: Observation[],
  currentMonth: string,
): Record<Metric, YoYComparison> {
  const previousMonth = previousYearMonth(currentMonth);
  const current = observations.find((row) => row.month === currentMonth);
  const previous = observations.find((row) => row.month === previousMonth);

  return Object.fromEntries(
    METRICS.map((metric) => {
      const currentValue = current?.[metric] ?? null;
      const previousValue = previous?.[metric] ?? null;
      let status: YoYComparison['status'] = 'ready';
      let difference: number | null = null;
      let percentChange: number | null = null;

      if (!current) status = 'current-missing';
      else if (currentValue === null) status = 'current-value-missing';
      else if (!previous) status = 'previous-missing';
      else if (previousValue === null) status = 'previous-value-missing';
      else {
        difference = currentValue - previousValue;
        if (metric === 'employedCount') {
          if (previousValue === 0) status = 'zero-baseline';
          else percentChange = (difference / previousValue) * 100;
        }
      }

      return [
        metric,
        {
          metric,
          currentMonth,
          previousMonth,
          currentValue,
          previousValue,
          difference,
          percentChange,
          status,
        },
      ];
    }),
  ) as Record<Metric, YoYComparison>;
}

export function summarizePeriod(
  observations: Observation[],
  metric: Metric,
): PeriodMetricSummary {
  const points = getMetricSeries(observations, metric)
    .filter((row) => Number.isFinite(row[metric]))
    .map((row) => ({ month: row.month, value: row[metric] as number }))
    .sort((a, b) => a.month.localeCompare(b.month));
  const first = points[0] ?? null;
  const last = points.at(-1) ?? null;
  const minimum = points.reduce<MetricPoint | null>(
    (best, point) => (!best || point.value < best.value ? point : best),
    null,
  );
  const maximum = points.reduce<MetricPoint | null>(
    (best, point) => (!best || point.value > best.value ? point : best),
    null,
  );
  const difference =
    first && last ? last.value - first.value : null;

  return {
    metric,
    first,
    last,
    minimum,
    maximum,
    average: points.length
      ? points.reduce((sum, point) => sum + point.value, 0) / points.length
      : null,
    difference,
    percentChange:
      metric === 'employedCount' &&
      difference !== null &&
      first?.value !== 0
        ? (difference / first!.value) * 100
        : null,
    sampleCount: points.length,
    missingCount: observations.length - points.length,
  };
}

export function isMonthInAnalysisWindow(month: string) {
  return !month.startsWith('2026-') || month <= '2026-10';
}

export function getAnalysisObservations(observations: Observation[]) {
  return observations.filter((row) => isMonthInAnalysisWindow(row.month));
}

export function getExcludedLate2026Count(observations: Observation[]) {
  return observations.filter(
    (row) => row.month.startsWith('2026-') && row.month > '2026-10',
  ).length;
}

export function getMonthBounds(
  observations: Observation[],
  filter: ObservationFilter,
) {
  const sortedMonths = observations
    .map((row) => row.month)
    .sort((a, b) => a.localeCompare(b));
  let startMonth =
    filter.fromMonth ||
    (filter.year && filter.year !== 'all'
      ? `${filter.year}-01`
      : sortedMonths[0] || '');
  let endMonth =
    filter.toMonth ||
    (filter.year && filter.year !== 'all'
      ? filter.year === '2026'
        ? '2026-10'
        : `${filter.year}-12`
      : sortedMonths.at(-1) || '');

  if (filter.year && filter.year !== 'all') {
    const yearStart = `${filter.year}-01`;
    const yearEnd =
      filter.year === '2026' ? '2026-10' : `${filter.year}-12`;
    if (startMonth < yearStart) startMonth = yearStart;
    if (endMonth > yearEnd) endMonth = yearEnd;
  }
  if (startMonth.startsWith('2026-') && endMonth.startsWith('2026-') && endMonth > '2026-10') {
    endMonth = '2026-10';
  }
  if (!startMonth || !endMonth || startMonth > endMonth) return null;
  return { startMonth, endMonth };
}

export function findMissingMonths(
  observations: Observation[],
  startMonth: string,
  endMonth: string,
) {
  if (!startMonth || !endMonth || startMonth > endMonth) return [];
  const observed = new Set(observations.map((row) => row.month));
  const missing: string[] = [];
  let [year, month] = startMonth.split('-').map(Number);
  const [endYear, endMonthNumber] = endMonth.split('-').map(Number);

  while (
    year < endYear ||
    (year === endYear && month <= endMonthNumber)
  ) {
    const key = `${year}-${String(month).padStart(2, '0')}`;
    if (!observed.has(key)) missing.push(key);
    month += 1;
    if (month > 12) {
      year += 1;
      month = 1;
    }
  }

  return missing;
}

export function countMissingMetricValues(observations: Observation[]) {
  return Object.fromEntries(
    METRICS.map((metric) => [
      metric,
      observations.filter(
        (row) => row[metric] === null || !Number.isFinite(row[metric]),
      ).length,
    ]),
  ) as Record<Metric, number>;
}

function formatDifference(value: number, metric: Metric) {
  const absoluteValue = new Intl.NumberFormat('ko-KR', {
    maximumFractionDigits: 2,
  }).format(Math.abs(value));
  if (value === 0) return metric === 'employedCount' ? '증감 없음' : '변화 없음';
  if (metric === 'employedCount') {
    return `${absoluteValue}천 명 ${value > 0 ? '증가' : '감소'}`;
  }
  return `${absoluteValue}%p ${value > 0 ? '상승' : '하락'}`;
}

export function buildYoYInterpretation(comparison: YoYComparison) {
  if (comparison.status !== 'ready' && comparison.status !== 'zero-baseline') {
    return '비교 데이터 없음';
  }
  if (comparison.difference === null) return '비교 데이터 없음';

  const [, monthNumber] = comparison.currentMonth.split('-');
  const monthLabel = `${comparison.currentMonth.slice(0, 4)}년 ${Number(monthNumber)}월`;
  const metricLabel =
    comparison.metric === 'employmentRate'
      ? '고용률'
      : comparison.metric === 'unemploymentRate'
        ? '실업률'
        : '취업자 수';
  if (comparison.difference === 0) {
    const baseMessage = `${monthLabel} 15~29세 ${metricLabel}은 전년 동월과 같습니다.`;
    return comparison.status === 'zero-baseline'
      ? `${baseMessage} 전년도 기준값이 0이어서 증감률은 계산하지 않았습니다.`
      : baseMessage;
  }
  if (comparison.metric !== 'employedCount') {
    return `${monthLabel} 15~29세 ${metricLabel}은 전년 동월 대비 ${formatDifference(comparison.difference, comparison.metric)}했습니다.`;
  }

  const changeText =
    comparison.percentChange === null
      ? '전년도 기준값이 0이어서 증감률은 계산하지 않았습니다.'
      : `증감률은 ${new Intl.NumberFormat('ko-KR', {
          maximumFractionDigits: 2,
          signDisplay: 'always',
        }).format(comparison.percentChange)}%입니다.`;
  return `${monthLabel} 15~29세 취업자 수는 전년 동월 대비 ${formatDifference(comparison.difference, comparison.metric)}했습니다. ${changeText}`;
}

export function getYearCoverageNote(observations: Observation[], year = '2026') {
  const latestMonth = observations
    .map((observation) => observation.month)
    .filter((month) => month.startsWith(`${year}-`))
    .sort()
    .at(-1);

  if (!latestMonth) return '';
  const monthNumber = Number(latestMonth.slice(5, 7));
  return `${year}년 ${monthNumber}월까지의 월별 자료입니다. 연간 확정 통계가 아닙니다.`;
}

export function createEmploymentCsv(observations: Observation[]) {
  const headers = [
    '월',
    '15~29세 고용률(%)',
    '15~29세 실업률(%)',
    '15~29세 취업자 수(천 명)',
  ] as const;

  const rows = observations.map((observation) =>
    [
      observation.month,
      observation.employmentRate,
      observation.unemploymentRate,
      observation.employedCount,
    ]
      .map((value) => (value === null ? '' : String(value)))
      .join(','),
  );

  return `\uFEFF${[headers.join(','), ...rows].join('\n')}`;
}
