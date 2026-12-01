export const announcementTypes = {
  e01: '공개경쟁채용',
  e02: '경력경쟁채용',
  e03: '계약직',
  e04: '행정지원인력',
  e06: '공모직위',
};

export const institutionTypes = {
  g01: '국가공무원 채용',
  g02: '지방공무원 채용',
  g03: '공공기관 채용',
  g04: '교육청 채용',
};

export type PublicJob = {
  id: string;
  title: string;
  institution: string | null;
  sector: string;
  category: string;
  posted: string | null;
  deadline: string | null;
};

export type PublicJobsSnapshot =
  | { status: 'pending' }
  | { status: 'ready'; fetchedAt: string; from: string; to: string; truncated: boolean; jobs: PublicJob[] };

export const emptyFilters = { keyword: '', institution: '', sector: '', category: '', from: '', to: '' };
export type Filters = typeof emptyFilters;

export function filterPublicJobs(jobs: PublicJob[], filters: Filters) {
  const terms = filters.keyword.toLocaleLowerCase('ko').trim().split(/\s+/).filter(Boolean);
  const institution = filters.institution.toLocaleLowerCase('ko').trim();
  return jobs.filter((job) => {
    if (filters.sector && filters.sector !== job.sector) return false;
    if (filters.category && filters.category !== job.category) return false;
    if (filters.from && (!job.posted || job.posted < filters.from)) return false;
    if (filters.to && (!job.posted || job.posted > filters.to)) return false;
    const employer = (job.institution ?? '').toLocaleLowerCase('ko');
    if (institution && !employer.includes(institution)) return false;
    const searchable = `${job.title.toLocaleLowerCase('ko')} ${employer}`;
    return terms.every((term) => searchable.includes(term));
  });
}
