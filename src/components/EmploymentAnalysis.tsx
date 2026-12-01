import { useMemo, useState } from 'react';
import { Activity, CalendarDays, Info } from 'lucide-react';
import {
  METRICS,
  buildYoYInterpretation,
  compareYearOnYear,
  countMissingMetricValues,
  findMissingMonths,
  formatEmploymentValue,
  getContiguousMetricSegments,
  getMonthBounds,
  getYearCoverageNote,
  monthIndex,
  summarizePeriod,
  type Metric,
  type Observation,
  type ObservationFilter,
  type PeriodMetricSummary,
} from '@/lib/employment-data';

type EmploymentAnalysisProps = {
  observations: Observation[];
  periodObservations: Observation[];
  selectedMonth: string;
  onSelectedMonthChange: (month: string) => void;
  filter: ObservationFilter;
  sourceName: string;
  basis: string;
  excludedLate2026Count: number;
};

const metricLabels: Record<Metric, string> = {
  employmentRate: '고용률',
  unemploymentRate: '실업률',
  employedCount: '취업자 수',
};

const metricUnits: Record<Metric, string> = {
  employmentRate: '%',
  unemploymentRate: '%',
  employedCount: '천 명',
};

const metricColors: Record<Metric, string> = {
  employmentRate: '#2869ab',
  unemploymentRate: '#168d98',
  employedCount: '#b8792d',
};

function formatDifference(value: number | null, metric: Metric) {
  if (value === null || !Number.isFinite(value)) return '비교 데이터 없음';
  const formatted = new Intl.NumberFormat('ko-KR', {
    maximumFractionDigits: 2,
    signDisplay: 'exceptZero',
  }).format(value);
  return metric === 'employedCount' ? `${formatted}천 명` : `${formatted}%p`;
}



function monthLabel(month: string) {
  return month ? `${month.slice(0, 4)}년 ${Number(month.slice(5, 7))}월` : '—';
}

function formatRate(value: number | null) {
  return value === null || !Number.isFinite(value)
    ? '—'
    : `${new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 }).format(value)}%`;
}

function summaryValue(point: PeriodMetricSummary['first'], metric: Metric) {
  return point ? formatEmploymentValue(point.value, metric) : '비교 데이터 없음';
}

function EmploymentAnalysis({
  observations,
  periodObservations,
  selectedMonth,
  onSelectedMonthChange,
  filter,
  sourceName,
  basis,
  excludedLate2026Count,
}: EmploymentAnalysisProps) {
  const months = useMemo(
    () => [...new Set(observations.map((row) => row.month))].sort(),
    [observations],
  );
  const comparisonMonth =
    months.includes(selectedMonth) ? selectedMonth : (months.at(-1) ?? '');
  const comparisons = useMemo(
    () => (comparisonMonth ? compareYearOnYear(observations, comparisonMonth) : null),
    [observations, comparisonMonth],
  );
  const bounds = getMonthBounds(observations, filter);
  const missingMonths = bounds
    ? findMissingMonths(periodObservations, bounds.startMonth, bounds.endMonth)
    : [];
  const missingValues = countMissingMetricValues(periodObservations);
  const has2026 = observations.some((row) => row.month.startsWith('2026-'));
  const coverageNote = has2026 ? getYearCoverageNote(observations) : '';
  const summaryByMetric = useMemo(
    () =>
      Object.fromEntries(
        METRICS.map((metric) => [
          metric,
          summarizePeriod(periodObservations, metric),
        ]),
      ) as Record<Metric, PeriodMetricSummary>,
    [periodObservations],
  );
  const [activeMetric, setActiveMetric] = useState<Metric>('employmentRate');
  const activeSummary = summaryByMetric[activeMetric];
  const segments = getContiguousMetricSegments(periodObservations, activeMetric);
  const numericValues = segments.flatMap((segment) => segment.map((point) => point.value));
  const minimum = numericValues.length ? Math.min(...numericValues) : null;
  const maximum = numericValues.length ? Math.max(...numericValues) : null;
  const chartMonths = [...new Set(periodObservations.map((row) => row.month))].sort();
  const firstChartMonth = chartMonths[0] ?? '';
  const lastChartMonth = chartMonths.at(-1) ?? '';
  const xPosition = (month: string) => {
    if (!firstChartMonth || !lastChartMonth || firstChartMonth === lastChartMonth) return 364;
    return 66 + ((monthIndex(month) - monthIndex(firstChartMonth)) /
      (monthIndex(lastChartMonth) - monthIndex(firstChartMonth))) * 596;
  };
  const range = minimum !== null && maximum !== null ? maximum - minimum : 0;
  const padding = range > 0 ? range * 0.14 : Math.max(Math.abs(maximum ?? 0) * 0.08, 1);
  const chartMin = minimum === null ? 0 : Math.max(0, minimum - padding);
  const chartMax = maximum === null ? 1 : Math.min(activeMetric === 'employedCount' ? Infinity : 100, maximum + padding);
  const yPosition = (value: number) =>
    188 - ((value - chartMin) / (chartMax - chartMin)) * 150;
  const averageY = activeSummary.average === null ? null : yPosition(activeSummary.average);
  const tickMonths = chartMonths.length <= 4
    ? chartMonths
    : [...new Set([chartMonths[0], chartMonths[Math.floor((chartMonths.length - 1) / 2)], chartMonths.at(-1)!])];

  return (
    <section className="employment-analysis" aria-labelledby="employment-analysis-title" data-testid="section-employment-analysis">
      <div className="ea-heading">
        <div>
          <div className="ea-kicker"><span /> 03 <b>EMPLOYMENT ANALYSIS</b></div>
          <h2 id="employment-analysis-title" data-testid="title-employment-analysis">청년 고용시장 분석 <span>15~29세</span></h2>
          <p>실제 월별 관측값을 비교합니다. 결과는 선택한 자료와 범위에 한정됩니다.</p>
        </div>
        <div className="ea-month-control">
          <label htmlFor="ea-comparison-month"><CalendarDays size={15} /> 비교 월</label>
          <select
            id="ea-comparison-month"
            value={comparisonMonth}
            onChange={(event) => onSelectedMonthChange(event.target.value)}
            disabled={!months.length}
            data-testid="select-analysis-month"
          >
            {months.length ? months.map((month) => (
              <option value={month} key={month}>{monthLabel(month)}</option>
            )) : <option value="">비교 데이터 없음</option>}
          </select>
        </div>
      </div>

      <div className="ea-analysis-context" data-testid="analysis-context">
        <span><b>비교 월</b><strong data-testid="analysis-comparison-month">{comparisonMonth ? monthLabel(comparisonMonth) : '비교 데이터 없음'}</strong></span>
        <span><b>출처</b><strong data-testid="analysis-source">{sourceName.trim() || '미기재'}</strong></span>
        <span><b>통계 기준</b><strong data-testid="analysis-basis">{basis.trim() || '미기재'}</strong></span>
      </div>

      <div className="ea-yoy-panel">
        <div className="ea-panel-heading">
          <div><span className="ea-panel-index">01</span><div><h3>전년 동월 비교</h3><p>선택 월과 전년도 같은 월의 관측값</p></div></div>
          <span className="ea-comparison-label">{comparisonMonth ? `${monthLabel(comparisonMonth)} ↔ ${monthLabel(`${Number(comparisonMonth.slice(0, 4)) - 1}${comparisonMonth.slice(4)}`)}` : '비교 데이터 없음'}</span>
        </div>
        <div className="ea-yoy-grid">
          {METRICS.map((metric) => {
            const comparison = comparisons?.[metric];
            const numericReady = comparison?.difference !== null && comparison?.difference !== undefined;
            const interpretation = comparison ? buildYoYInterpretation(comparison) : '비교 데이터 없음';
            return (
              <article className="ea-yoy-card" key={metric} data-testid={`card-yoy-${metric}`}>
                <div className="ea-metric-name"><i style={{ backgroundColor: metricColors[metric] }} />{metricLabels[metric]}</div>
                <div className="ea-result-label">수치 결과</div>
                {numericReady && comparison ? (
                  <div className="ea-numeric-result" data-testid={`value-yoy-difference-${metric}`}>
                    <strong>{formatDifference(comparison.difference, metric)}</strong>
                    <span>
                      <span data-testid={`value-yoy-previous-${metric}`}>{comparison.previousMonth} {formatEmploymentValue(comparison.previousValue, metric)}</span>
                      <span className="ea-arrow" aria-hidden="true"> → </span>
                      <span data-testid={`value-yoy-current-${metric}`}>{comparison.currentMonth} {formatEmploymentValue(comparison.currentValue, metric)}</span>
                    </span>
                    {metric === 'employedCount' && (
                      <small data-testid="value-yoy-percent-change">
                        증감률 {comparison.percentChange === null
                          ? '계산할 수 없음'
                          : `${new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2, signDisplay: 'exceptZero' }).format(comparison.percentChange)}%`}
                      </small>
                    )}
                  </div>
                ) : (
                  <div className="ea-no-data" data-testid={`value-yoy-difference-${metric}`}>비교 데이터 없음</div>
                )}
                <div className="ea-interpretation-label">해석</div>
                <p className="ea-interpretation" data-testid={`text-yoy-interpretation-${metric}`}>{interpretation}</p>
                <small className="ea-unit-note" data-testid={`note-yoy-unit-${metric}`}>
                  {metric === 'employedCount' ? '증감 단위: 천 명 · 증감률 단위: %' : '차이 단위: %p'}
                </small>
              </article>
            );
          })}
        </div>
      </div>

      <div className="ea-period-panel">
        <div className="ea-panel-heading ea-period-heading">
          <div><span className="ea-panel-index">02</span><div><h3>기간 추이와 요약</h3><p>월별 값과 기간 평균은 분리해 표시합니다.</p></div></div>
          <label className="ea-metric-select" htmlFor="ea-trend-metric">추이 지표
            <select id="ea-trend-metric" value={activeMetric} onChange={(event) => setActiveMetric(event.target.value as Metric)} data-testid="select-analysis-metric">
              {METRICS.map((metric) => <option key={metric} value={metric}>{metricLabels[metric]}</option>)}
            </select>
          </label>
        </div>

        <div className="ea-chart-layout">
          <div className="ea-chart-card">
            <div className="ea-chart-title">
              <div><b>{metricLabels[activeMetric]} 월별 추이</b><span data-testid="text-trend-range">{firstChartMonth && lastChartMonth ? `${firstChartMonth} — ${lastChartMonth}` : '비교 데이터 없음'}</span></div>
              <small data-testid="text-trend-unit">단위 · {metricUnits[activeMetric]}</small>
            </div>
            {numericValues.length ? (
              <>
                <div className="ea-svg-wrap">
                  <svg viewBox="0 0 680 222" role="img" aria-label={`${metricLabels[activeMetric]} 월별 추이, 단위 ${metricUnits[activeMetric]}`} data-testid="chart-period-trend">
                    {[38, 88, 138, 188].map((y, index) => (
                      <g key={y}>
                        <line x1="66" x2="662" y1={y} y2={y} className="ea-grid-line" />
                        <text x="4" y={y + 4} className="ea-axis-label">
                          {new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 1 }).format(chartMax - ((y - 38) / 150) * (chartMax - chartMin))}
                        </text>
                        <title>{`눈금 ${index + 1}`}</title>
                      </g>
                    ))}
                    {averageY !== null && (
                      <g data-testid="line-period-average">
                        <line x1="66" x2="662" y1={averageY} y2={averageY} className="ea-average-line" />
                        <text x="662" y={averageY - 6} textAnchor="end" className="ea-average-label">기간 평균</text>
                      </g>
                    )}
                    {segments.map((segment, segmentIndex) => (
                      <g key={`segment-${segmentIndex}`}>
                        {segment.length > 1 && (
                          <polyline
                            points={segment.map((point) => `${xPosition(point.month)},${yPosition(point.value)}`).join(' ')}
                            className="ea-trend-line"
                            style={{ stroke: metricColors[activeMetric] }}
                            data-testid={`line-trend-segment-${segmentIndex}`}
                          />
                        )}
                        {segment.map((point) => (
                          <circle
                            key={point.month}
                            cx={xPosition(point.month)}
                            cy={yPosition(point.value)}
                            r="4"
                            className="ea-trend-dot"
                            style={{ stroke: metricColors[activeMetric] }}
                            data-testid={`point-trend-${point.month}`}
                          >
                            <title>{`${point.month}: ${formatEmploymentValue(point.value, activeMetric)}`}</title>
                          </circle>
                        ))}
                      </g>
                    ))}
                    {tickMonths.map((month) => (
                      <text key={month} x={xPosition(month)} y="211" textAnchor="middle" className="ea-month-tick">{month}</text>
                    ))}
                  </svg>
                </div>
                <div className="ea-chart-legend">
                  <span><i style={{ backgroundColor: metricColors[activeMetric] }} />월별 관측값</span>
                  <span><i className="ea-average-swatch" />기간 평균 <b data-testid="value-period-average-chart">{formatEmploymentValue(activeSummary.average, activeMetric)}</b></span>
                </div>
              </>
            ) : (
              <div className="ea-chart-empty" data-testid="status-trend-no-data"><Activity size={18} /> 비교 데이터 없음</div>
            )}
          </div>

          <aside className="ea-summary-card" aria-label="선택 기간 통계 요약">
            <div className="ea-summary-eyebrow"><span /> PERIOD SUMMARY</div>
            <h4>{metricLabels[activeMetric]} 요약</h4>
            <p className="ea-summary-average-label">기간 평균 <span>별도 집계</span></p>
            <strong className="ea-summary-average" data-testid="value-period-average">{formatEmploymentValue(activeSummary.average, activeMetric)}</strong>
            <div className="ea-summary-stats">
              <div><span>첫 관측값</span><b data-testid="value-period-first">{summaryValue(activeSummary.first, activeMetric)}</b><small>{activeSummary.first?.month ?? '—'}</small></div>
              <div><span>마지막 관측값</span><b data-testid="value-period-last">{summaryValue(activeSummary.last, activeMetric)}</b><small>{activeSummary.last?.month ?? '—'}</small></div>
              <div><span>최솟값</span><b data-testid="value-period-minimum">{summaryValue(activeSummary.minimum, activeMetric)}</b><small>{activeSummary.minimum?.month ?? '—'}</small></div>
              <div><span>최댓값</span><b data-testid="value-period-maximum">{summaryValue(activeSummary.maximum, activeMetric)}</b><small>{activeSummary.maximum?.month ?? '—'}</small></div>
            </div>
            <div className="ea-period-difference">
              <span>첫 값 대비 마지막 값</span>
              <b data-testid="value-period-difference">{formatDifference(activeSummary.difference, activeMetric)}</b>
              {activeMetric === 'employedCount' && <small data-testid="value-period-percent-change">
                증감률 {activeSummary.percentChange === null ? '계산할 수 없음' : `${new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2, signDisplay: 'exceptZero' }).format(activeSummary.percentChange)}%`}
              </small>}
            </div>
            <div className="ea-observation-counts" data-testid="status-period-counts">
              <span>유효 월별 값 <b data-testid="value-period-sample-count">{activeSummary.sampleCount}개월</b></span>
              <span>관측 행 중 결측 <b data-testid="value-period-null-count">{activeSummary.missingCount}개월</b></span>
            </div>
          </aside>
        </div>

        <div className="ea-monthly-values">
          <div className="ea-monthly-header">
            <div><h4>월별 관측값</h4><p>원자료에 있는 월별 값만 표시하며, 결측값은 0으로 대체하지 않습니다.</p></div>
            <span data-testid="text-monthly-value-count">{activeSummary.sampleCount}개 유효값</span>
          </div>
          {periodObservations.length ? (
            <div className="ea-table-scroll">
              <table data-testid="table-monthly-values">
                <thead><tr><th scope="col">월</th><th scope="col">{metricLabels[activeMetric]} · {metricUnits[activeMetric]}</th><th scope="col">자료 상태</th></tr></thead>
                <tbody>
                  {[...periodObservations].sort((a, b) => a.month.localeCompare(b.month)).map((row) => (
                    <tr key={row.month} data-testid={`row-monthly-value-${row.month}`}>
                      <th scope="row">{row.month}</th>
                      <td data-testid={`value-monthly-${row.month}`}>{formatEmploymentValue(row[activeMetric], activeMetric)}</td>
                      <td>{row[activeMetric] === null ? <span className="ea-missing-tag" data-testid={`status-monthly-missing-${row.month}`}>값 없음</span> : '관측값'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="ea-monthly-empty" data-testid="status-monthly-no-data">선택한 기간에 표시할 월별 자료가 없습니다.</div>
          )}
        </div>
      </div>

      <div className="ea-data-note" data-testid="note-analysis-data-quality">
        <div className="ea-note-icon"><Info size={16} /></div>
        <div className="ea-note-copy">
          <b>자료 범위와 결측 안내</b>
          <p data-testid="text-data-only-summary">
            선택 기간에서 {metricLabels[activeMetric]} 유효 관측값 {activeSummary.sampleCount}개월을 집계했습니다.
            {missingMonths.length > 0 ? ` 자료 행이 없는 월 ${missingMonths.length}개월과` : ' 자료 행이 없는 월은 없으며,'}
            {' '}관측 행 안의 해당 지표 결측 {missingValues[activeMetric]}건은 평균·추이 계산에서 제외했습니다.
          </p>
          <p className="ea-note-meta" data-testid="text-analysis-data-source">
            출처: {sourceName.trim() || '미기재'} · 기준: {basis.trim() || '미기재'} · 기간: {bounds ? `${bounds.startMonth} — ${bounds.endMonth}` : '비교 데이터 없음'}
          </p>
          {coverageNote && <p className="ea-coverage-note" data-testid="note-analysis-2026-coverage">
            {coverageNote} 연간 합계나 확정치로 해석하지 않습니다.
          </p>}
          {excludedLate2026Count > 0 && (
            <p className="ea-excluded-note" data-testid="note-excluded-late-2026">
              2026년 11~12월의 자료 {excludedLate2026Count}건은 분석에서 제외했습니다.
            </p>
          )}
        </div>
      </div>
      <div className="ea-method-note" data-testid="note-analysis-units">
        고용률·실업률의 차이는 %p, 취업자 수와 증감은 천 명 단위입니다. 취업자 수의 증감률은 %로 표시합니다.
      </div>
    </section>
  );
}

export default EmploymentAnalysis;
