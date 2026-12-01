import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, ArrowUpRight, BriefcaseBusiness, Search } from 'lucide-react';
import { emptyFilters, filterPublicJobs, type Filters, type PublicJobsSnapshot } from '@/lib/public-jobs';

const source = 'https://www.data.go.kr/data/15156780/openapi.do';
const pageSize = 12;

export default function JobSearch() {
  const [snapshot, setSnapshot] = useState<Extract<PublicJobsSnapshot, { status: 'ready' }> | null>(null);
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const [appliedFilters, setAppliedFilters] = useState<Filters>(emptyFilters);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    async function loadDataset() {
      try {
        const response = await fetch(`${import.meta.env.BASE_URL}jobs.json`, { signal: controller.signal });
        if (!response.ok) throw new Error('공고 목록을 읽지 못했습니다.');
        const data = await response.json() as PublicJobsSnapshot;
        if (controller.signal.aborted) return;
        if (data.status === 'pending') {
          setError('공고 데이터가 아직 게시되지 않았습니다.');
          return;
        }
        if (data.status !== 'ready' || !Array.isArray(data.jobs)) throw new Error('공고 데이터 형식이 올바르지 않습니다.');
        setSnapshot(data);
      } catch {
        if (!controller.signal.aborted) setError('공고를 불러오지 못했습니다. 페이지를 새로고침해 주세요.');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void loadDataset();
    return () => controller.abort();
  }, []);

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (filters.from && filters.to && filters.from > filters.to) {
      setError('공고 등록 종료일을 시작일과 같거나 그 이후로 선택해 주세요.');
      return;
    }
    setError('');
    setAppliedFilters(filters);
    setPage(1);
  }

  const sectors = useMemo(() => [...new Set(snapshot?.jobs.map((job) => job.sector))].sort((a, b) => a.localeCompare(b, 'ko')), [snapshot]);
  const categories = useMemo(() => [...new Set(snapshot?.jobs.map((job) => job.category))].sort((a, b) => a.localeCompare(b, 'ko')), [snapshot]);
  const results = useMemo(() => filterPublicJobs(snapshot?.jobs ?? [], appliedFilters), [snapshot, appliedFilters]);
  const lastPage = Math.max(1, Math.ceil(results.length / pageSize));
  const current = results.slice((page - 1) * pageSize, page * pageSize);

  return (
    <section className="jobs-panel" id="job-search" aria-labelledby="jobs-title">
      <div className="jobs-heading">
        <div>
          <h2 id="jobs-title"><BriefcaseBusiness size={21} aria-hidden="true" /> 공공채용 공고 검색</h2>
          <p>인사혁신처 공공취업정보 API에서 가져온 공고를 검색합니다.</p>
        </div>
        <a href={source} target="_blank" rel="noreferrer">공공데이터 원본 <ArrowUpRight size={15} /></a>
      </div>
      {snapshot && <p className="jobs-hint">
        API 수집 시각 {new Date(snapshot.fetchedAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })}
        {' · 공고 등록 기간 '}{snapshot.from} ~ {snapshot.to}
        {snapshot.truncated && ' · 유형·기관 구분 조합별 최대 50건을 표시합니다.'}
      </p>}
      <form onSubmit={search}>
        <div className="jobs-fields">
          <label className="field-label">기관 구분
            <select value={filters.sector} onChange={(event) => setFilters({ ...filters, sector: event.target.value })}>
              <option value="">전체</option>
              {sectors.map((label) => <option key={label}>{label}</option>)}
            </select>
          </label>
          <label className="field-label">채용 구분
            <select value={filters.category} onChange={(event) => setFilters({ ...filters, category: event.target.value })}>
              <option value="">전체</option>
              {categories.map((label) => <option key={label}>{label}</option>)}
            </select>
          </label>
          <label className="field-label">키워드
            <input type="search" value={filters.keyword} maxLength={100} placeholder="예: 인턴, 기관명" onChange={(event) => setFilters({ ...filters, keyword: event.target.value })} />
          </label>
          <label className="field-label">기관명
            <input type="search" value={filters.institution} maxLength={80} onChange={(event) => setFilters({ ...filters, institution: event.target.value })} />
          </label>
          <label className="field-label">공고 등록 시작일
            <input type="date" value={filters.from} max={filters.to || undefined} onChange={(event) => setFilters({ ...filters, from: event.target.value })} />
          </label>
          <label className="field-label">공고 등록 종료일
            <input type="date" value={filters.to} min={filters.from || undefined} onChange={(event) => setFilters({ ...filters, to: event.target.value })} />
          </label>
        </div>
        <div className="jobs-actions">
          <button className="primary-button" type="submit" disabled={loading || !snapshot}><Search size={17} /> 공고 검색</button>
          <span className="jobs-status" role="status">{loading ? '공공채용 공고 불러오는 중…' : snapshot ? `총 ${snapshot.jobs.length.toLocaleString('ko-KR')}건 수록` : ''}</span>
        </div>
      </form>
      {error && <p className="jobs-hint" role="alert">{error}</p>}
      {snapshot && <div className="jobs-results" aria-busy={loading}>
        <h3>검색 결과 {results.length.toLocaleString('ko-KR')}건</h3>
        {!current.length && <p className="jobs-hint">조건에 맞는 공고가 없습니다.</p>}
        <ul className="job-list">
          {current.map((job) => <li key={job.id}>
            <h4>{job.title}</h4>
            <p>{[job.institution, job.sector, job.category].filter(Boolean).join(' · ')}</p>
            <dl>
              <div><dt>공고 등록</dt><dd>{job.posted || '미기재'}</dd></div>
              <div><dt>접수 마감</dt><dd>{job.deadline || '미기재'}</dd></div>
            </dl>
          </li>)}
        </ul>
        {lastPage > 1 && <nav className="jobs-pagination" aria-label="공공채용 결과 페이지">
          <button type="button" className="secondary-button" disabled={page <= 1 || loading} onClick={() => setPage(page - 1)}><ArrowLeft size={15} /> 이전</button>
          <span>{page} / {lastPage}</span>
          <button type="button" className="secondary-button" disabled={page >= lastPage || loading} onClick={() => setPage(page + 1)}>다음 <ArrowRight size={15} /></button>
        </nav>}
      </div>}
    </section>
  );
}
