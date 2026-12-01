import { parseMonth, readMetricValue } from './statistics-import.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildYoYInterpretation,
  compareYearOnYear,
  countMissingMetricValues,
  createEmploymentCsv,
  findMissingMonths,
  filterObservations,
  formatEmploymentValue,
  getAnalysisObservations,
  getContiguousMetricSegments,
  getExcludedLate2026Count,
  getMetricSeries,
  getMonthBounds,
  getYearCoverageNote,
  summarizePeriod,
  type Observation,
} from './employment-data.ts';

// Explicitly virtual fixtures. These values are for tests only and are never loaded by the app.
const virtualOriginalValueFixture: Observation[] = [
  {
    month: '2021-01',
    employmentRate: null,
    unemploymentRate: null,
    employedCount: null,
  },
  {
    month: '2022-01',
    employmentRate: null,
    unemploymentRate: null,
    employedCount: null,
  },
  {
    month: '2023-01',
    employmentRate: null,
    unemploymentRate: null,
    employedCount: null,
  },
  {
    month: '2024-01',
    employmentRate: null,
    unemploymentRate: null,
    employedCount: null,
  },
  {
    month: '2025-01',
    employmentRate: null,
    unemploymentRate: null,
    employedCount: null,
  },
  {
    month: '2026-09',
    employmentRate: null,
    unemploymentRate: null,
    employedCount: null,
  },
  {
    month: '2026-10',
    employmentRate: null,
    unemploymentRate: null,
    employedCount: 3325,
  },
];

const virtualAnalysisFixture: Observation[] = [
  {
    month: '2025-10',
    employmentRate: 60,
    unemploymentRate: 8,
    employedCount: 3300,
  },
  {
    month: '2026-08',
    employmentRate: 59,
    unemploymentRate: 7,
    employedCount: 3200,
  },
  {
    month: '2026-10',
    employmentRate: 58.3,
    unemploymentRate: 9.2,
    employedCount: 3325,
  },
  {
    month: '2026-11',
    employmentRate: 58.1,
    unemploymentRate: 9.3,
    employedCount: 3330,
  },
];

test('가상 테스트 데이터: 천 명 단위로 표시하고 원본 숫자는 바꾸지 않는다', () => {
  const sourceValue = virtualOriginalValueFixture.find((row) => row.month === '2026-10')!.employedCount;
  assert.equal(formatEmploymentValue(sourceValue, 'employedCount'), '3,325천 명');
  assert.equal(sourceValue, 3325);
});

test('가상 테스트 데이터: 연도 필터는 선택한 해의 월만 포함한다', () => {
  for (const year of ['2021', '2022', '2023', '2024', '2025', '2026']) {
    const yearRows = filterObservations(virtualOriginalValueFixture, { year });
    assert.ok(yearRows.length > 0);
    assert.ok(yearRows.every((row) => row.month.startsWith(year)));
  }
  assert.deepEqual(
    filterObservations(virtualOriginalValueFixture, { year: '2026' }).map((row) => row.month),
    ['2026-09', '2026-10'],
  );
  assert.deepEqual(
    filterObservations(virtualOriginalValueFixture, { year: '2021' }).map((row) => row.month),
    ['2021-01'],
  );
});

test('가상 테스트 데이터: 시작 월과 종료 월은 양 끝을 포함해 필터링한다', () => {
  assert.deepEqual(
    filterObservations(virtualOriginalValueFixture, {
      fromMonth: '2026-10',
      toMonth: '2026-10',
    }).map((row) => row.month),
    ['2026-10'],
  );
});

test('가상 테스트 데이터: 그래프 지표 선택은 해당 지표 행만 반환한다', () => {
  assert.deepEqual(
    getMetricSeries(virtualOriginalValueFixture, 'employedCount').map((row) => [
      row.month,
      row.employedCount,
    ]),
    [['2026-10', 3325]],
  );
  assert.deepEqual(getMetricSeries(virtualOriginalValueFixture, 'employmentRate'), []);
});

test('가상 테스트 데이터: CSV는 선택 기간만 내보내고 취업자 수 단위를 명시한다', () => {
  const selectedPeriod = filterObservations(virtualOriginalValueFixture, {
    fromMonth: '2026-10',
    toMonth: '2026-10',
  });
  const csv = createEmploymentCsv(selectedPeriod);

  assert.match(csv, /15~29세 고용률\(%\),15~29세 실업률\(%\),15~29세 취업자 수\(천 명\)/);
  assert.match(csv, /2026-10,,,3325/);
  assert.doesNotMatch(csv, /2021-01|2026-09/);
});

test('가상 테스트 데이터: 2026년 자료는 마지막 포함 월과 미확정 상태를 표시한다', () => {
  assert.equal(
    getYearCoverageNote(virtualOriginalValueFixture),
    '2026년 10월까지의 월별 자료입니다. 연간 확정 통계가 아닙니다.',
  );
});

test('가상 테스트 데이터: 전년 동월은 변화폭을 %p로, 취업자 수는 천 명과 증감률로 계산한다', () => {
  const comparisons = compareYearOnYear(virtualAnalysisFixture, '2026-10');
  assert.ok(Math.abs((comparisons.employmentRate.difference ?? 0) + 1.7) < 1e-9);
  assert.ok(Math.abs((comparisons.unemploymentRate.difference ?? 0) - 1.2) < 1e-9);
  assert.equal(comparisons.employedCount.difference, 25);
  assert.equal(
    comparisons.employedCount.percentChange,
    (25 / 3300) * 100,
  );
  assert.match(buildYoYInterpretation(comparisons.employmentRate), /1\.7%p 하락했습니다/);
  assert.match(buildYoYInterpretation(comparisons.unemploymentRate), /1\.2%p 상승했습니다/);
  assert.match(buildYoYInterpretation(comparisons.employedCount), /25천 명 증가했습니다/);
});

test('가상 테스트 데이터: 전년 월이 없으면 비교 데이터 없음으로 처리한다', () => {
  const comparisons = compareYearOnYear(virtualAnalysisFixture, '2026-08');
  assert.equal(comparisons.employmentRate.status, 'previous-missing');
  assert.equal(buildYoYInterpretation(comparisons.employmentRate), '비교 데이터 없음');
});

test('가상 테스트 데이터: 기간 통계는 월별 평균·최댓값·최솟값과 첫 달·마지막 달을 구분한다', () => {
  const period = getAnalysisObservations(virtualAnalysisFixture).filter(
    (row) => row.month >= '2026-08' && row.month <= '2026-10',
  );
  const summary = summarizePeriod(period, 'employmentRate');
  assert.equal(summary.first?.month, '2026-08');
  assert.equal(summary.last?.month, '2026-10');
  assert.equal(summary.minimum?.value, 58.3);
  assert.equal(summary.maximum?.value, 59);
  assert.equal(summary.average, 58.65);
  assert.ok(Math.abs((summary.difference ?? 0) + 0.7) < 1e-9);
  assert.equal(summary.sampleCount, 2);

  const countSummary = summarizePeriod(period, 'employedCount');
  assert.equal(countSummary.difference, 125);
  assert.equal(countSummary.average, 3262.5);
  assert.ok(Math.abs((countSummary.percentChange ?? 0) - (125 / 3200) * 100) < 1e-9);
});

test('가상 테스트 데이터: 비어 있는 월은 계산에서 제외하고 안내할 수 있다', () => {
  const period = getAnalysisObservations(virtualAnalysisFixture).filter(
    (row) => row.month >= '2026-08' && row.month <= '2026-10',
  );
  const bounds = getMonthBounds(period, {
    year: '2026',
    fromMonth: '2026-08',
    toMonth: '2026-10',
  });
  assert.deepEqual(bounds, { startMonth: '2026-08', endMonth: '2026-10' });
  assert.deepEqual(
    findMissingMonths(period, bounds!.startMonth, bounds!.endMonth),
    ['2026-09'],
  );
  assert.deepEqual(countMissingMetricValues(period), {
    employmentRate: 0,
    unemploymentRate: 0,
    employedCount: 0,
  });
});

test('가상 테스트 데이터: 2026년 11월 이후는 분석에서 제외하고 월간 그래프 선도 끊는다', () => {
  const included = getAnalysisObservations(virtualAnalysisFixture);
  assert.deepEqual(included.map((row) => row.month), ['2025-10', '2026-08', '2026-10']);
  assert.deepEqual(
    filterObservations(included, { year: '2026' }).map((row) => row.month),
    ['2026-08', '2026-10'],
  );
  assert.equal(getExcludedLate2026Count(virtualAnalysisFixture), 1);
  assert.deepEqual(
    getContiguousMetricSegments(included, 'employmentRate').map((segment) =>
      segment.map((point) => point.month),
    ),
    [['2025-10'], ['2026-08'], ['2026-10']],
  );
});

test('가상 테스트 데이터: 취업자 수 전년 기준이 0이면 변화 인원은 계산하고 증감률은 제외한다', () => {
  const fixture: Observation[] = [
    { month: '2025-10', employmentRate: null, unemploymentRate: null, employedCount: 0 },
    { month: '2026-10', employmentRate: null, unemploymentRate: null, employedCount: 25 },
  ];
  const comparison = compareYearOnYear(fixture, '2026-10').employedCount;
  assert.equal(comparison.difference, 25);
  assert.equal(comparison.percentChange, null);
  assert.equal(comparison.status, 'zero-baseline');
  assert.match(buildYoYInterpretation(comparison), /증감률은 계산하지 않았습니다/);
});

test('가상 테스트 데이터: 결측 지표는 0으로 대체하지 않고 평균에서 제외한다', () => {
  const fixture: Observation[] = [
    { month: '2026-08', employmentRate: null, unemploymentRate: 7, employedCount: null },
    { month: '2026-09', employmentRate: 59, unemploymentRate: null, employedCount: 3200 },
    { month: '2026-10', employmentRate: 58.3, unemploymentRate: 9.2, employedCount: 3325 },
  ];
  const summary = summarizePeriod(fixture, 'employmentRate');
  assert.equal(summary.sampleCount, 2);
  assert.equal(summary.missingCount, 1);
  assert.equal(summary.average, (59 + 58.3) / 2);
  assert.notEqual(summary.average, (0 + 59 + 58.3) / 3);
});

test('KOSIS 월 표시에서 두 자릿수 월을 유지하고 유효하지 않은 월과 연간값을 제외한다', () => {
  for (const input of ['2025. 11', '2025년 11월', '202511', '2025-11-01', new Date(2025, 10, 1)]) {
    assert.equal(parseMonth(input), '2025-11');
  }
  for (const input of ['2025. 13', '2025년', '2025. 4/4', '2025년 연간', '2025-00']) {
    assert.equal(parseMonth(input), null);
  }
});

test('국가데이터처 2025년 11월 고용동향의 15~29세 공개 수치로 단위와 전년 동월 계산을 검산한다', () => {
  const rows = [
    { month: '2024-11', employmentRate: readMetricValue(.455, 'employmentRate', 'thousands', true), unemploymentRate: 5.5, employedCount: 3668 },
    { month: '2025-11', employmentRate: readMetricValue('44.3%', 'employmentRate', 'thousands', false), unemploymentRate: 5.5, employedCount: readMetricValue('3,491,000 명', 'employedCount', 'people', false) },
  ];
  const comparisons = compareYearOnYear(rows, '2025-11');
  assert.equal(comparisons.employmentRate.difference?.toFixed(1), '-1.2');
  assert.equal(comparisons.unemploymentRate.difference, 0);
  assert.equal(comparisons.employedCount.difference, -177);
  assert.equal(comparisons.employedCount.percentChange?.toFixed(2), '-4.83');
  assert.match(createEmploymentCsv(rows), /2025-11,44\.3,5\.5,3491/);
  assert.equal(readMetricValue('349.1 만 명', 'employedCount', 'tenThousands', false), 3491);
  assert.equal(readMetricValue('–', 'employedCount', 'thousands', false), null);
  assert.throws(() => readMetricValue('3491명', 'employedCount', 'thousands', false));
  assert.throws(() => readMetricValue('2025년 수정', 'employmentRate', 'thousands', false));
});
