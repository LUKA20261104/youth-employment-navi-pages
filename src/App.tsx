import { useMemo, useRef, useState } from 'react';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import type * as XLSX from 'xlsx';
import { cellText, detectCountUnit, parseMonth, readMetricValue, type CountUnit } from '@/lib/statistics-import';
import JobSearch from '@/components/JobSearch';
import EmploymentAnalysis from '@/components/EmploymentAnalysis';
import {
  createEmploymentCsv,
  getAnalysisObservations,
  getExcludedLate2026Count,
  filterObservations,
  formatEmploymentValue,
  getContiguousMetricSegments,
  monthIndex,
  getYearCoverageNote,
  type Metric,
  type Observation,
} from '@/lib/employment-data';
import {
  Activity, ArrowDownToLine, ArrowUpRight, BarChart3, CalendarDays, Check,
  ChevronDown, CircleAlert, FileSpreadsheet, FileUp, Info, Layers3, RefreshCw,
  SlidersHorizontal, Table2, X,
} from 'lucide-react';

type WorkbookState = {
  name: string;
  workbook: XLSX.WorkBook;
  sheets: Record<string, unknown[][]>;
  encodeCell: typeof XLSX.utils.encode_cell;
};
const metricLabels: Record<Metric, string> = { employmentRate: '고용률', unemploymentRate: '실업률', employedCount: '취업자 수' };
const metricUnits: Record<Metric, string> = { employmentRate: '%', unemploymentRate: '%', employedCount: '천 명' };
const metricColors: Record<Metric, string> = { employmentRate: '#2264b2', unemploymentRate: '#20a0aa', employedCount: '#d18a2e' };
const metricHints: Record<Metric, string> = { employmentRate: '15~29세 인구 중 취업자의 비율', unemploymentRate: '15~29세 경제활동인구 중 실업자의 비율', employedCount: '15~29세 취업자 수' };

const dateHeader = /(?:월|연월|시점|기간|일자|날짜|date|month)/i;
const ageRange = /(?:만\s*)?(\d{1,2})\s*[~～〜∼–—-]\s*(\d{1,2})\s*세/g;
const isYouth = (value: string) => /15\s*[~～〜∼–—-]\s*29\s*세/.test(value);
function metricFromText(text: string): Metric | null {
  if (/실업률|unemployment.?rate/i.test(text)) return 'unemploymentRate';
  if (/고용률|\bemployment.?rate/i.test(text)) return 'employmentRate';
  if (/(?:^|[^실미])취업자|취업 인구|employed.?count/i.test(text)) return 'employedCount';
  return null;
}
function detectHeader(data: unknown[][]) {
  let index = 0;
  let bestScore = 0;
  data.slice(0, 35).forEach((row, i) => {
    const distinctMetrics = new Set(row.map((value) => metricFromText(cellText(value))).filter(Boolean));
    const monthCount = row.filter((value) => parseMonth(value)).length;
    const classification = row.some((value) => /항목|연령|분류|단위|구분/.test(cellText(value)));
    const dates = row.some((value) => !parseMonth(value) && dateHeader.test(cellText(value)));
    const score = monthCount && classification ? 10 + Math.min(monthCount, 12)
      : distinctMetrics.size * 3 + Number(dates) * 3 + Number(monthCount > 0) * 2;
    if (score > bestScore) { index = i; bestScore = score; }
  });
  return { index, bestScore };
}
function chooseMetricIndices(rows: unknown[][], headerIndex: number, mode: 'long' | 'pivot'): Record<Metric, number | ''> {
  const result: Record<Metric, number | ''> = { employmentRate: '', unemploymentRate: '', employedCount: '' };
  const inspect = (text: string, i: number) => {
    const metric = metricFromText(text);
    if (!metric) return;
    const previous = result[metric];
    const current = previous === '' ? '' : mode === 'long' ? cellText(rows[headerIndex]?.[previous]) : rows[previous].map(cellText).join(' ');
    if (previous === '' || (isYouth(text) && !isYouth(current))) result[metric] = i;
  };
  if (mode === 'long') rows[headerIndex]?.forEach((value, i) => inspect(cellText(value), i));
  else rows.slice(headerIndex + 1).forEach((row, i) => inspect(row.map(cellText).join(' '), i + headerIndex + 1));
  return result;
}
function AppHome() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [workbook, setWorkbook] = useState<WorkbookState | null>(null);
  const [sheetName, setSheetName] = useState('');
  const [headerRow, setHeaderRow] = useState(0);
  const [mode, setMode] = useState<'long' | 'pivot'>('long');
  const [dateCol, setDateCol] = useState(0);
  const [metricCols, setMetricCols] = useState<Record<Metric, number | ''>>({ employmentRate: '', unemploymentRate: '', employedCount: '' });
  const [filterCol, setFilterCol] = useState<number | ''>('');
  const [filterValue, setFilterValue] = useState('');
  const [metricRows, setMetricRows] = useState<Record<Metric, number | ''>>({ employmentRate: '', unemploymentRate: '', employedCount: '' });
  const [observations, setObservations] = useState<Observation[]>([]);
  const [sourceName, setSourceName] = useState('');
  const [basis, setBasis] = useState('');
  const [appliedMetadata, setAppliedMetadata] = useState({ source: '', basis: '' });
  const [confirmedAge, setConfirmedAge] = useState(false);
  const [countUnit, setCountUnit] = useState<CountUnit | ''>('');
  const [selectedMetric, setSelectedMetric] = useState<Metric>('employmentRate');
  const [compareMetric, setCompareMetric] = useState<Metric | ''>('');
  const [year, setYear] = useState('all');
  const [fromMonth, setFromMonth] = useState('');
  const [toMonth, setToMonth] = useState('');
  const [selectedAnalysisMonth, setSelectedAnalysisMonth] = useState('');
  const [showMapping, setShowMapping] = useState(false);

  const rows = workbook?.sheets[sheetName] ?? [];
  const header = rows[headerRow] ?? [];
  const colOptions = header.map((item, i) => ({ value: i, label: cellText(item) || `열 ${i + 1}` }));
  const rowOptions = rows.map((r, i) => ({ value: i, label: `${i + 1}행 · ${r.map(cellText).filter(Boolean).slice(0, 4).join(' / ').slice(0, 56) || '빈 행'}` }));
  const selectedCountLabel = mode === 'long'
    ? cellText(header[metricCols.employedCount === '' ? -1 : metricCols.employedCount])
    : rows[metricRows.employedCount === '' ? -1 : metricRows.employedCount]?.map(cellText).join(' ') ?? '';
  const detectedUnit = detectCountUnit(selectedCountLabel);
  const selectedAgeText = [
    basis, filterValue,
    ...Object.values(mode === 'long' ? metricCols : metricRows).flatMap((i) =>
      i === '' ? [] : mode === 'long' ? [cellText(header[i])] : (rows[i] ?? []).map(cellText)),
  ].join(' ');
  const ageCohorts = [...selectedAgeText.matchAll(ageRange)].map((match) => `${match[1]}-${match[2]}`);
  const ageKnown = ageCohorts.includes('15-29');
  const incompatibleAge = ageCohorts.some((cohort) => cohort !== '15-29');
  const categoryValues = filterCol === '' ? [] : [...new Set(rows.slice(headerRow + 1).map(row => cellText(row[Number(filterCol)]).trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko'));
  const analysisObservations = useMemo(() => getAnalysisObservations(observations), [observations]);
  const availableMonths = useMemo(() => analysisObservations.map(o => o.month).sort(), [analysisObservations]);
  const years = useMemo(() => [...new Set(availableMonths.map(m => m.slice(0, 4)))].sort(), [availableMonths]);
  const filtered = useMemo(() => filterObservations(analysisObservations, { year, fromMonth, toMonth }), [analysisObservations, year, fromMonth, toMonth]);
  const analysisPeriodObservations = filtered;
  const analysisMonths = useMemo(() => analysisObservations.map(o => o.month).sort(), [analysisObservations]);
  const resolvedAnalysisMonth = analysisMonths.includes(selectedAnalysisMonth) ? selectedAnalysisMonth : (analysisMonths.at(-1) ?? '');
  const excludedLate2026Count = getExcludedLate2026Count(observations);
  const yearCoverageNote = getYearCoverageNote(filtered);
  const latest = filtered[filtered.length - 1];
  const canExport = filtered.length > 0;
  const fileMetadata = workbook?.name ?? '';

  async function readFile(file?: File) {
    if (!file || busy) return;
    setBusy(true); setError(''); setObservations([]); setSourceName(''); setBasis(''); setFilterCol(''); setFilterValue('');
    try {
      if (!/\.(xlsx|xls)$/i.test(file.name)) throw new Error('엑셀 파일(.xlsx 또는 .xls)만 업로드할 수 있습니다.');
      if (file.size > 25 * 1024 * 1024) throw new Error('파일 크기는 25MB 이하만 지원합니다. 필요한 시트만 남겨 다시 저장해 주세요.');
      const [buffer, excel] = await Promise.all([file.arrayBuffer(), import('xlsx')]);
      const wb = excel.read(buffer, { type: 'array', cellDates: true, cellNF: true });
      if (!wb.SheetNames.length) throw new Error('통합 문서에서 시트를 찾지 못했습니다.');
      const sheets: Record<string, unknown[][]> = {};
      wb.SheetNames.forEach(name => {
        const sheet = wb.Sheets[name];
        if (!sheet['!ref']) { sheets[name] = []; return; }
        const range = excel.utils.decode_range(sheet['!ref']);
        range.s = { r: 0, c: 0 };
        sheets[name] = excel.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: null, range });
      });
      const next = { name: file.name, workbook: wb, sheets, encodeCell: excel.utils.encode_cell };
      const first = wb.SheetNames.find((name) => detectHeader(sheets[name]).bestScore >= 6) ?? wb.SheetNames[0];
      setWorkbook(next);
      configureSheet(first, sheets[first]);
      setShowMapping(true);
      if (detectHeader(sheets[first]).bestScore === 0) setError('시트는 열렸지만 날짜·지표 머리글을 자동으로 찾지 못했습니다. 시트와 매핑을 직접 선택해 주세요.');
    } catch (e) {
      setError(e instanceof Error ? e.message : '파일을 읽지 못했습니다. 파일 형식과 내용을 확인해 주세요.');
      setWorkbook(null);
    } finally { setBusy(false); }
  }

  function configureSheet(name: string, data: unknown[][]) {
    setSheetName(name);
    setObservations([]);
    setError('');
    setFilterCol('');
    setFilterValue('');
    setConfirmedAge(false);
    setCountUnit('');
    const { index } = detectHeader(data);
    updateHeader(index, data);
    const source = data.slice(0, 12).map((row) => {
      const cells = row.map(cellText).filter(Boolean);
      const labeled = cells.findIndex((text) => /^출처\s*[:：]?\s*$/.test(text));
      if (labeled >= 0) return cells[labeled + 1];
      return cells.find((text) => /KOSIS|통계청|국가데이터처|경제활동인구조사|^출처\s*[:：]/i.test(text));
    }).find(Boolean);
    setSourceName(source ?? '');
    setBasis('');
  }

  function updateHeader(index: number, data = rows) {
    setHeaderRow(index);
    setFilterCol('');
    setFilterValue('');
    setConfirmedAge(false);
    setCountUnit('');
    const heading = data[index] ?? [];
    const layout = heading.some((value) => parseMonth(value)) ? 'pivot' : 'long';
    setMode(layout);
    const dateIndex = heading.findIndex((value) => dateHeader.test(cellText(value)));
    const sampleIndex = heading.findIndex((_, col) => data.slice(index + 1, index + 8).some((row) => parseMonth(row[col])));
    setDateCol(dateIndex >= 0 ? dateIndex : Math.max(0, sampleIndex));
    setMetricCols(chooseMetricIndices(data, index, 'long'));
    setMetricRows(chooseMetricIndices(data, index, 'pivot'));
  }

  function changeSheet(name: string) {
    configureSheet(name, workbook?.sheets[name] ?? []);
  }

  function applyMapping() {
    setError('');
    const data = workbook?.sheets[sheetName] ?? [];
    if (!workbook || !data.length) { setError('선택한 시트에 데이터가 없습니다.'); return; }
    const selections = Object.values(mode === 'long' ? metricCols : metricRows).filter((value) => value !== '');
    if (new Set(selections).size !== selections.length || (mode === 'long' && selections.includes(dateCol))) {
      setError('날짜와 지표에는 서로 다른 행 또는 열을 연결해 주세요.');
      return;
    }
    const ageColumn = header.findIndex((value) => /^(?:연령(?:계층|별|구분|대)?|나이)$/.test(cellText(value)));
    if (mode === 'long' && ageColumn >= 0 && filterCol !== ageColumn) {
      const ages = new Set(data.slice(headerRow + 1)
        .filter((row) => parseMonth(row[dateCol])).map((row) => cellText(row[ageColumn])).filter(Boolean));
      if (ages.size > 1 || (ages.size === 1 && !isYouth([...ages][0]))) {
        setError('분류 열에서 연령 열을 선택하고 15~29세 값을 연결해 주세요.');
        return;
      }
    }
    if (incompatibleAge || (!ageKnown && !confirmedAge)) {
      setError(incompatibleAge ? '선택한 자료에 다른 연령대가 표시되어 있습니다. 15~29세 범위를 확인해 주세요.' : '원자료에서 15~29세 범위를 확인하고 확인란을 선택해 주세요.');
      return;
    }
    const output: Observation[] = [];
    const invalidCells: string[] = [];
    const worksheet = workbook.workbook.Sheets[sheetName];
    const resolvedUnit = countUnit || detectedUnit || 'thousands';
    const readValue = (r: number, c: number, metric: Metric) => {
      const address = workbook.encodeCell({ r, c });
      const format = worksheet?.[address]?.z;
      const excelPercent = typeof format === 'string' && /%/.test(format.replace(/"[^"]*"|\\./g, ''));
      try {
        return readMetricValue(data[r]?.[c], metric, resolvedUnit, excelPercent);
      } catch {
        invalidCells.push(address);
        return null;
      }
    };
    if (mode === 'long') {
      if (!Object.values(metricCols).some(v => v !== '')) { setError('날짜 열과 하나 이상의 지표 열을 선택해 주세요.'); return; }
      if (filterCol !== '' && !filterValue) { setError('분류 열을 선택했다면 해당 분류 값을 하나 선택해 주세요.'); return; }
      if (filterCol !== '' && (filterCol === dateCol || Object.values(metricCols).includes(filterCol))) { setError('분류 열은 날짜 열이나 지표 열과 다른 열이어야 합니다.'); return; }
      for (let r = headerRow + 1; r < data.length; r += 1) {
        const row = data[r];
        if (filterCol !== '' && cellText(row[Number(filterCol)]).trim() !== filterValue) continue;
        const month = parseMonth(row[Number(dateCol)]);
        if (!month) continue;
        const obs: Observation = { month, employmentRate: null, unemploymentRate: null, employedCount: null };
        (Object.keys(metricCols) as Metric[]).forEach(metric => {
          const col = metricCols[metric];
          if (col !== '') obs[metric] = readValue(r, col, metric);
        });
        output.push(obs);
      }
    } else {
      const months = header.map((v, i) => ({ i, month: parseMonth(v) })).filter(x => x.month);
      if (!months.length) { setError('선택한 머리글 행에서 YYYY-MM 형식의 월 열을 찾지 못했습니다. 머리글 행을 다시 선택해 주세요.'); return; }
      if (!Object.values(metricRows).some(v => v !== '')) { setError('고용률·실업률·취업자 수에 해당하는 지표 행을 하나 이상 선택해 주세요.'); return; }
      months.forEach(({ i, month }) => {
        const obs: Observation = { month: month!, employmentRate: null, unemploymentRate: null, employedCount: null };
        (Object.keys(metricRows) as Metric[]).forEach(metric => {
          const r = metricRows[metric];
          if (r !== '') obs[metric] = readValue(r, i, metric);
        });
        output.push(obs);
      });
    }
    if (invalidCells.length) {
      setError(`선택한 데이터의 ${invalidCells[0]} 셀을 확인해 주세요. 고용률·실업률은 0~100%, 취업자 수는 선택한 단위의 0 이상 숫자여야 합니다.`);
      return;
    }
    const unique = new Map<string, Observation>();
    const conflictingMonths = new Set<string>();
    output.forEach(o => {
      const old = unique.get(o.month);
      if (!old) { unique.set(o.month, o); return; }
      (Object.keys(metricLabels) as Metric[]).forEach(metric => {
        if (old[metric] !== null && o[metric] !== null && old[metric] !== o[metric]) conflictingMonths.add(o.month);
      });
      unique.set(o.month, { month: o.month, employmentRate: o.employmentRate ?? old.employmentRate, unemploymentRate: o.unemploymentRate ?? old.unemploymentRate, employedCount: o.employedCount ?? old.employedCount });
    });
    if (conflictingMonths.size) {
      const exampleMonth = [...conflictingMonths].sort()[0];
      setObservations([]);
      setError(`${exampleMonth}에 서로 다른 값이 여러 개 있습니다. 분류 열과 값을 선택해 청년 대상 범위를 좁히거나, KOSIS에서 범위를 고정해 내려받아 주세요.`);
      return;
    }
    const parsed = [...unique.values()].sort((a, b) => a.month.localeCompare(b.month));
    if (!parsed.length || !parsed.some(o => o.employmentRate !== null || o.unemploymentRate !== null || o.employedCount !== null)) {
      setObservations([]); setError('유효한 월별 관측값을 찾지 못했습니다. 미리보기를 확인하고 날짜 및 지표 매핑을 수정해 주세요.'); return;
    }
    setObservations(parsed); setAppliedMetadata({ source: sourceName.trim(), basis: basis.trim() || '15~29세' }); setYear('all'); setFromMonth(''); setToMonth(''); setSelectedAnalysisMonth(''); setShowMapping(false);
  }

  function exportCsv() {
    if (!canExport) return;
    const blob = new Blob([createEmploymentCsv(filtered)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = 'youth-employment-filtered.csv'; a.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function resetData() {
    setWorkbook(null); setObservations([]); setError(''); setShowMapping(false); setSourceName(''); setBasis(''); setSelectedAnalysisMonth('');
    if (fileRef.current) fileRef.current.value = '';
  }
  function selectMetric(metric: Metric) {
    setSelectedMetric(metric);
    if (compareMetric === metric) setCompareMetric('');
  }
  const previewStart = Math.max(0, headerRow - 1);
  const previewRows = rows.slice(previewStart, headerRow + 5);
  const previewValue = (row: number, column: number, raw: unknown) => {
    const address = workbook?.encodeCell({ r: previewStart + row, c: column });
    const formatted = address && workbook?.workbook.Sheets[sheetName]?.[address]?.w;
    return formatted || cellText(raw) || '—';
  };
  const sameAxis = !compareMetric || metricUnits[selectedMetric] === metricUnits[compareMetric];
  const primarySegments = getContiguousMetricSegments(filtered, selectedMetric);
  const compareSegments = compareMetric ? getContiguousMetricSegments(filtered, compareMetric) : [];
  const primaryValues = primarySegments.flat().map(({ value }) => value);
  const compareValues = compareSegments.flat().map(({ value }) => value);
  const axis = (values: number[]) => {
    const min = values.length ? Math.min(...values) : 0;
    const max = values.length ? Math.max(...values) : 1;
    return max === min ? { min: Math.max(0, min - 0.5), max: max + 0.5 } : { min, max };
  };
  const leftAxis = axis(sameAxis ? [...primaryValues, ...compareValues] : primaryValues);
  const rightAxis = axis(compareValues);
  const firstChartMonth = filtered[0]?.month;
  const lastChartMonth = filtered.at(-1)?.month;
  const xPosition = (month: string) => {
    if (!firstChartMonth || !lastChartMonth || firstChartMonth === lastChartMonth) return 300;
    return 58 + ((monthIndex(month) - monthIndex(firstChartMonth)) /
      (monthIndex(lastChartMonth) - monthIndex(firstChartMonth))) * 484;
  };
  const yPosition = (value: number, scale: typeof leftAxis) => 204 - ((value - scale.min) / (scale.max - scale.min)) * 164;
  const tickValue = (y: number, scale: typeof leftAxis) =>
    (scale.max - ((y - 40) / 164) * (scale.max - scale.min)).toLocaleString('ko-KR', { maximumFractionDigits: 2 });
  const renderSeries = (segments: ReturnType<typeof getContiguousMetricSegments>, metric: Metric, dashed = false) => {
    const scale = dashed && !sameAxis ? rightAxis : leftAxis;
    const color = metricColors[metric];
    return segments.map((segment) => <g key={segment[0].month}>
      {segment.length > 1 && <polyline points={segment.map(({ month, value }) => `${xPosition(month)},${yPosition(value, scale)}`).join(' ')} fill="none" stroke={color} strokeWidth="2.5" strokeDasharray={dashed ? '6 5' : undefined} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />}
      {segment.map(({ month, value }) => <circle key={month} cx={xPosition(month)} cy={yPosition(value, scale)} r="4" fill="white" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke"><title>{month}: {formatEmploymentValue(value, metric)}</title></circle>)}
    </g>);
  };
  const chartTicks = filtered.length > 4
    ? [firstChartMonth, filtered[Math.floor((filtered.length - 1) / 2)].month, lastChartMonth]
    : filtered.map(({ month }) => month);
  const startAvailable = availableMonths[0] ?? '';
  const endAvailable = availableMonths.at(-1) ?? '';

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand-lockup">
          <div className="brand-mark" aria-hidden="true"><Activity size={20} strokeWidth={2.2} /></div>
          <div><div className="brand-name">청년 취업 Navi</div><div className="brand-caption">LABOR MARKET, MADE CLEAR</div></div>
        </div>
        <div className="topbar-right"><span className="privacy-pill"><span className="privacy-dot" /> 브라우저에서 안전하게 처리</span><span className="topbar-divider" /><a className="topbar-link" href="#job-search">채용정보 검색 <ArrowUpRight size={14} /></a></div>
      </header>
      <main className="main-content">
        <section className="intro-row">
          <div>
            <div className="eyebrow"><span className="eyebrow-line" /> 청년 고용 흐름 읽기</div>
            <h1>숫자 너머의<br className="mobile-break" /> <span>일자리 흐름</span>을 보다</h1>
            <p className="intro-copy">KOSIS 통계 엑셀을 업로드하면 월별 고용 지표를 한눈에 비교할 수 있습니다.<br className="desktop-break" /> 데이터는 이 브라우저 안에서만 처리됩니다.</p>
          </div>
          <div className="intro-stamp"><span className="stamp-icon"><BarChart3 size={20} /></span><span><b>나의 통계 보드</b><small>업로드한 실제 데이터로만 표시</small></span></div>
        </section>

        {error && <div className="alert-banner" role="alert" data-testid="status-import-error"><CircleAlert size={18} /><span>{error}</span><button className="icon-button alert-close" aria-label="오류 닫기" onClick={() => setError('')} data-testid="button-dismiss-error"><X size={16} /></button></div>}
        {busy && <div className="loading-card" role="status" data-testid="status-file-loading"><div className="skeleton-line wide" /><div className="skeleton-line" /><span>엑셀 시트와 통계 항목을 읽고 있습니다…</span></div>}

        <section className="upload-panel" aria-labelledby="upload-title">
          <div className="upload-panel-heading">
            <div className="section-index">01 <span>DATA SOURCE</span></div>
            <div className="upload-title-wrap"><h2 id="upload-title">통계 파일 불러오기</h2><p>사용 중인 KOSIS 엑셀 파일을 선택하세요.</p></div>
            {workbook && <button className="text-button reset-button" onClick={resetData} data-testid="button-reset-data"><RefreshCw size={15} /> 파일 바꾸기</button>}
          </div>
          {!workbook ? (
            <button className="upload-drop" disabled={busy} onClick={() => fileRef.current?.click()} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); void readFile(e.dataTransfer.files[0]); }} data-testid="button-upload-workbook">
              <span className="upload-icon"><FileUp size={22} /></span>
              <span className="upload-main"><b>엑셀 파일을 선택하거나 여기로 끌어오세요</b><small>.xlsx, .xls 파일 · 데이터는 외부로 전송되지 않습니다</small></span>
              <span className="upload-cta">파일 선택 <ArrowUpRight size={15} /></span>
            </button>
          ) : (
            <div className="file-loaded" data-testid="status-workbook-loaded">
              <span className="file-loaded-icon"><FileSpreadsheet size={21} /></span><span className="file-details"><b>{workbook.name}</b><small>{workbook.workbook.SheetNames.length}개 시트 · {observations.length ? `${observations.length}개 월별 관측값 확인` : '시트 및 항목 확인 완료'}</small></span>
              <button className="text-button mapping-toggle" onClick={() => setShowMapping(v => !v)} data-testid="button-toggle-mapping"><SlidersHorizontal size={15} /> 데이터 매핑 <ChevronDown className={showMapping ? 'chevron-up' : ''} size={15} /></button>
            </div>
          )}
          <input ref={fileRef} type="file" accept=".xlsx,.xls" className="visually-hidden" onChange={e => void readFile(e.target.files?.[0])} data-testid="input-workbook" aria-label="KOSIS 엑셀 파일 업로드" />
          {workbook && showMapping && (
            <div className="mapping-area">
              <div className="mapping-top"><div><b>시트와 항목 연결</b><p>자동으로 찾은 구조를 확인하거나 직접 수정하세요.</p></div><span className="mapping-step">파일 분석 완료 <Check size={14} /></span></div>
              <div className="mapping-grid">
                <label className="field-label">시트 선택<select value={sheetName} onChange={e => changeSheet(e.target.value)} data-testid="select-sheet">{workbook.workbook.SheetNames.map(s => <option key={s}>{s}</option>)}</select></label>
                <label className="field-label">표 구조<select value={mode} onChange={e => setMode(e.target.value as 'long' | 'pivot')} data-testid="select-data-layout"><option value="long">행별 데이터 (월이 행에 있음)</option><option value="pivot">월별 열 데이터 (월이 열에 있음)</option></select></label>
                <label className="field-label">머리글 행<select value={headerRow} onChange={e => updateHeader(Number(e.target.value))} data-testid="select-header-row">{rowOptions.slice(0, 35).map(o => <option value={o.value} key={o.value}>{o.value + 1}행 · {rows[o.value]?.map(cellText).filter(Boolean).slice(0, 3).join(' / ') || '빈 행'}</option>)}</select></label>
                {mode === 'long' ? <>
                  <label className="field-label">월 / 날짜 열<select value={dateCol} onChange={e => setDateCol(Number(e.target.value))} data-testid="select-date-column">{colOptions.map(o => <option value={o.value} key={o.value}>{o.label}</option>)}</select></label>
                  {(Object.keys(metricLabels) as Metric[]).map(m => <label className="field-label" key={m}>{metricLabels[m]} 열 <span className="optional-label">선택</span><select value={metricCols[m]} onChange={e => setMetricCols(prev => ({ ...prev, [m]: e.target.value === '' ? '' : Number(e.target.value) }))} data-testid={`select-column-${m}`}><option value="">연결 안 함</option>{colOptions.map(o => <option value={o.value} key={o.value}>{o.label}</option>)}</select></label>)}
                   <label className="field-label">분류 열 <span className="optional-label">중복 월이 있을 때 선택</span><select value={filterCol} onChange={e => { setFilterCol(e.target.value === '' ? '' : Number(e.target.value)); setFilterValue(''); }} data-testid="select-category-column"><option value="">분류 필터 없음</option>{colOptions.filter(o => o.value !== dateCol && !Object.values(metricCols).includes(o.value)).map(o => <option value={o.value} key={o.value}>{o.label}</option>)}</select></label>
                   {filterCol !== '' && <label className="field-label">분류 값 <span className="optional-label">한 항목만 연결</span><select value={filterValue} onChange={e => setFilterValue(e.target.value)} data-testid="select-category-value"><option value="">분류를 선택하세요</option>{categoryValues.map(value => <option key={value} value={value}>{value}</option>)}</select></label>}
                </> : <>
                  {(Object.keys(metricLabels) as Metric[]).map(m => <label className="field-label" key={m}>{metricLabels[m]} 지표 행<select value={metricRows[m]} onChange={e => setMetricRows(prev => ({ ...prev, [m]: e.target.value === '' ? '' : Number(e.target.value) }))} data-testid={`select-row-${m}`}><option value="">연결 안 함</option>{rowOptions.map(o => <option value={o.value} key={o.value}>{o.label}</option>)}</select></label>)}
                  <p className="mapping-hint"><Info size={14} /> 월이 열에 놓인 표는 머리글 행에서 YYYY-MM 월을 읽습니다. 지표 행은 미리보기를 보고 선택하세요.</p>
                </>}
                 <label className="field-label">출처 / 통계표명 <span className="optional-label">파일에 없으면 비워 두세요</span><input className="metadata-input" type="text" value={sourceName} onChange={e => setSourceName(e.target.value)} placeholder="엑셀에 기재된 출처 또는 통계표명" data-testid="input-source-name" /></label>
                 <label className="field-label">통계 기준 / 연령 <span className="optional-label">원자료와 동일하게 입력</span><input className="metadata-input" type="text" value={basis} onChange={e => setBasis(e.target.value)} placeholder="엑셀에 기재된 기준, 연령, 대상 등" data-testid="input-statistical-basis" /></label>
                {(mode === 'long' ? metricCols.employedCount : metricRows.employedCount) !== '' &&
                  <label className="field-label">원자료의 취업자 수 단위
                    <select value={countUnit || detectedUnit || 'thousands'} onChange={e => setCountUnit(e.target.value as CountUnit)}>
                      <option value="thousands">천 명</option><option value="people">명</option><option value="tenThousands">만 명</option>
                    </select>
                  </label>}
                {!ageKnown && <label className="age-confirmation"><input type="checkbox" checked={confirmedAge} onChange={e => setConfirmedAge(e.target.checked)} /> 선택한 값이 15~29세 청년 자료임을 확인했습니다.</label>}
              </div>
              <div className="preview-wrap">
                <div className="preview-heading"><span><Table2 size={15} /> 실제 데이터 미리보기</span><span>앞뒤 {previewRows.length}행 표시</span></div>
                <div className="table-scroll"><table className="preview-table"><tbody>{previewRows.map((r, ri) => <tr key={previewStart + ri} className={previewStart + ri === headerRow ? 'preview-header-row' : ''}><th scope="row">{previewStart + ri + 1}</th>{r.slice(0, 8).map((v, ci) => <td key={ci}>{previewValue(ri, ci, v)}</td>)}</tr>)}</tbody></table></div>
              </div>
              <div className="mapping-footer"><span className="mapping-note">자료에 없는 지표는 비워 두어도 됩니다. 빈 값은 추정하지 않습니다.</span><button className="primary-button" onClick={applyMapping} data-testid="button-apply-mapping">매핑 적용하고 보기 <ArrowUpRight size={16} /></button></div>
            </div>
          )}
          {workbook && !showMapping && <div className="source-inline"><span><Check size={14} /> 월별 데이터를 불러왔습니다</span><button onClick={() => setShowMapping(true)} data-testid="button-edit-mapping">매핑 수정</button></div>}
        </section>

        {!observations.length ? (
          <section className="empty-dashboard" data-testid="empty-dashboard">
            <div className="empty-illustration" aria-hidden="true"><div className="empty-grid"><span /><span /><span /><span /><span /><span /><span /><span /><span /></div><div className="empty-axis" /><div className="empty-spark"><Activity size={28} /></div></div>
            <div className="empty-copy"><div className="section-index">02 <span>YOUR DASHBOARD</span></div><h2>데이터가 들어오면<br />흐름이 보입니다.</h2><p>아직 표시할 통계가 없습니다. KOSIS에서 내려받은 월별 고용 통계 엑셀을 위에서 업로드하고, 날짜와 지표 항목을 확인해 주세요.</p><div className="empty-points"><span><Check size={14} /> 실제 업로드 데이터만 표시</span><span><Check size={14} /> 원본에 없는 값은 비워 둠</span><span><Check size={14} /> 브라우저 안에서만 처리</span></div></div>
          </section>
        ) : (
          <section className="dashboard" aria-label="월별 취업 통계 대시보드">
             <div className="dashboard-heading"><div><div className="section-index">02 <span>YOUR DASHBOARD</span></div><h2>월별 고용 현황 <span className="age-tag">15~29세</span></h2><p>업로드한 통계에서 읽은 값입니다. 기준과 단위는 원본 표를 확인해 주세요.</p></div><button className="secondary-button export-button" onClick={exportCsv} disabled={!canExport} data-testid="button-export-csv"><ArrowDownToLine size={16} /> CSV 다운로드</button></div>
            <div className="filter-bar"><div className="filter-title"><SlidersHorizontal size={15} /> 보기 설정</div><label className="filter-control">연도<select value={year} onChange={e => setYear(e.target.value)} data-testid="select-year"><option value="all">전체 기간</option>{years.map(y => <option key={y}>{y}</option>)}</select></label><label className="filter-control">시작 월<input type="month" min={startAvailable} max={endAvailable} value={fromMonth} onChange={e => setFromMonth(e.target.value)} data-testid="input-date-from" /></label><label className="filter-control">종료 월<input type="month" min={startAvailable} max={endAvailable} value={toMonth} onChange={e => setToMonth(e.target.value)} data-testid="input-date-to" /></label><span className="filter-count">{filtered.length}개월</span></div>
             {yearCoverageNote && <p className="partial-year-note" role="note" data-testid="note-2026-partial"><Info size={15} /> {yearCoverageNote}</p>}
            <div className="metric-grid">{(Object.keys(metricLabels) as Metric[]).map((m, i) => <button key={m} className={`metric-card ${selectedMetric === m ? 'metric-selected' : ''}`} onClick={() => selectMetric(m)} data-testid={`button-metric-${m}`} aria-pressed={selectedMetric === m}>
              <span className="metric-top"><span className={`metric-symbol symbol-${m}`}><Activity size={16} /></span><span className="metric-card-label">{metricLabels[m]}</span><span className="metric-card-arrow"><ArrowUpRight size={14} /></span></span>
              <strong data-testid={`value-latest-${m}`}>{latest ? formatEmploymentValue(latest[m], m) : '—'}</strong>
              <span className="metric-foot">{latest ? `${latest.month} 기준` : '선택한 기간에 값 없음'}<span className="metric-unit">{metricHints[m]}</span></span>
            </button>)}</div>
            <div className="chart-panel">
              <div className="chart-heading"><div><div className="chart-title-row"><h3>월별 추이</h3><span className="data-range-tag"><CalendarDays size={13} /> {filtered[0]?.month ?? '—'} — {filtered.at(-1)?.month ?? '—'}</span></div><p>선택한 통계 지표의 월별 변화</p></div><div className="chart-controls"><label className="visually-hidden" htmlFor="chart-metric">주 지표</label><select id="chart-metric" value={selectedMetric} onChange={e => selectMetric(e.target.value as Metric)} data-testid="select-chart-metric">{(Object.keys(metricLabels) as Metric[]).map(m => <option value={m} key={m}>{metricLabels[m]}</option>)}</select><label className="visually-hidden" htmlFor="chart-compare">비교 지표</label><select id="chart-compare" value={compareMetric} onChange={e => setCompareMetric(e.target.value as Metric | '')} data-testid="select-compare-metric"><option value="">비교 지표 없음</option>{(Object.keys(metricLabels) as Metric[]).filter(m => m !== selectedMetric).map(m => <option value={m} key={m}>{metricLabels[m]}와 비교</option>)}</select></div></div>
              {filtered.length ? <div className="chart-area">
                {(primaryValues.length || compareValues.length) ? <div className="chart-svg-wrap"><svg viewBox="0 0 600 250" preserveAspectRatio="none" role="img" aria-label="선택 지표 월별 추이 그래프">
                  <text x="4" y="24" className="chart-tick">{metricUnits[selectedMetric]}</text>
                  {!sameAxis && compareMetric && <text x="596" y="24" textAnchor="end" className="chart-tick">{metricUnits[compareMetric]}</text>}
                  {[40, 81, 122, 163, 204].map(y => <g key={y}>
                    <line x1="58" x2="542" y1={y} y2={y} className="chart-gridline" />
                    {!!(primaryValues.length || (sameAxis && compareValues.length)) && <text x="4" y={y + 4} className="chart-tick">{tickValue(y, leftAxis)}</text>}
                    {!sameAxis && compareValues.length > 0 && <text x="596" y={y + 4} textAnchor="end" className="chart-tick">{tickValue(y, rightAxis)}</text>}
                  </g>)}
                  {renderSeries(primarySegments, selectedMetric)}
                  {compareMetric && renderSeries(compareSegments, compareMetric, true)}
                  {chartTicks.map(month => month && <text key={month} x={xPosition(month)} y="235" textAnchor="middle" className="chart-month-label">{month}</text>)}
                </svg></div> : <div className="chart-no-metric"><Info size={17} /> 선택한 기간에 표시할 지표 값이 없습니다.</div>}
                <div className="chart-legend"><span><i style={{ background: metricColors[selectedMetric] }} />{metricLabels[selectedMetric]} <small>({metricUnits[selectedMetric]})</small></span>{compareMetric && <span><i className="legend-dashed" style={{ background: metricColors[compareMetric] }} />{metricLabels[compareMetric]} <small>({metricUnits[compareMetric]})</small></span>}</div>
              </div> : <div className="chart-no-metric"><CalendarDays size={17} /> 선택한 날짜 범위에 데이터가 없습니다. 기간을 다시 설정해 주세요.</div>}
              <div className="chart-footnote"><Info size={13} /> 결측 월에서는 선이 끊깁니다. {!sameAxis && '단위가 다른 지표는 왼쪽과 오른쪽 축에서 각각 읽으세요.'}</div>
            </div>
            <div className="table-panel">
              <div className="table-panel-title"><div><h3>월별 원자료</h3><p>필터가 적용된 실제 관측값</p></div><span>{filtered.length}개 행</span></div>
               <div className="table-scroll"><table className="data-table"><thead><tr><th>월</th><th>고용률</th><th>실업률</th><th>취업자 수 (천 명)</th></tr></thead><tbody>{filtered.map(o => <tr key={o.month} data-testid={`row-observation-${o.month}`}><th scope="row">{o.month}</th><td>{formatEmploymentValue(o.employmentRate, 'employmentRate')}</td><td>{formatEmploymentValue(o.unemploymentRate, 'unemploymentRate')}</td><td>{formatEmploymentValue(o.employedCount, 'employedCount')}</td></tr>)}</tbody></table></div>
            </div>
             <div className="source-panel"><div className="source-icon"><Layers3 size={17} /></div><div className="source-copy"><b>데이터 출처 및 기준</b><p><span>파일</span>{fileMetadata}</p><p><span>출처</span>{appliedMetadata.source || '파일에서 확인되지 않음'}</p><p><span>기준</span>{appliedMetadata.basis}</p><p className="source-disclaimer">통계 원본의 수치와 기준은 업로드한 파일을 따릅니다. 파일에서 찾지 못한 내용은 데이터 매핑에서 직접 입력할 수 있습니다.</p></div><button className="edit-source" onClick={() => setShowMapping(true)} data-testid="button-review-source">파일 및 매핑 확인</button></div>
          </section>
        )}
        {observations.length > 0 && (
          <EmploymentAnalysis
            observations={analysisObservations}
            periodObservations={analysisPeriodObservations}
            selectedMonth={resolvedAnalysisMonth}
            onSelectedMonthChange={setSelectedAnalysisMonth}
            filter={{ year, fromMonth, toMonth }}
            sourceName={appliedMetadata.source || (fileMetadata ? `출처 미확인 · ${fileMetadata}` : '출처 미기재')}
            basis={appliedMetadata.basis}
            excludedLate2026Count={excludedLate2026Count}
          />
        )}
        <JobSearch />
        <footer className="footer"><span>청년 취업 Navi</span><span>공식 통계를 이해하기 쉬운 월별 흐름으로</span><span>통계 자료는 출처와 기준을 함께 확인하세요.</span></footer>
      </main>
    </div>
  );
}
function calcWidth() { return 516 - 52; }
function App() {
  return <TooltipProvider><AppHome /><Toaster /></TooltipProvider>;
}
export default App;
