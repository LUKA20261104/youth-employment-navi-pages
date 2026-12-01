import { writeFile, rename } from 'node:fs/promises';
import { parsePublicJobs, pageSize, publicJobsUrl, readPublicJobQuery } from './public-jobs-api.ts';
import { announcementTypes, institutionTypes, type PublicJob } from '../src/lib/public-jobs.ts';

const maxPagesPerFilter = 5;
const day = 24 * 60 * 60 * 1000;
const koreanDate = (time: number) => new Date(time + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);

async function synchronize() {
  const key = process.env.PUBLIC_JOBS_SERVICE_KEY?.trim();
  if (!key) throw new Error('PUBLIC_JOBS_SERVICE_KEY GitHub Actions secret is missing.');

  const now = new Date();
  const from = koreanDate(now.getTime() - 29 * day);
  const to = koreanDate(now.getTime());
  const jobs = new Map<string, PublicJob>();
  let truncated = false;

  for (const [type, category] of Object.entries(announcementTypes)) {
    for (const [sector, institutionType] of Object.entries(institutionTypes)) {
      for (let page = 1; page <= maxPagesPerFilter; page++) {
        const query = readPublicJobQuery({ type, sector, page: String(page), from, to });
        if (!query) throw new Error('The configured public jobs request is invalid.');

        const url = new URL(publicJobsUrl);
        url.search = query.params.toString();
        url.searchParams.set('serviceKey', key);
        let response: Response;
        let xml: string;
        try {
          response = await fetch(url, {
            headers: { Accept: 'application/xml' },
            redirect: 'error',
            signal: AbortSignal.timeout(15_000),
          });
          xml = await response.text();
        } catch (error) {
          const cause = (error as { cause?: { code?: string } }).cause?.code;
          const hint = cause === 'ENOTFOUND' || cause === 'EAI_AGAIN' ? 'DNS lookup failed'
            : cause === 'UND_ERR_CONNECT_TIMEOUT' ? 'connection timed out'
            : error instanceof Error && error.name === 'TimeoutError' ? 'request timed out'
            : 'HTTPS request failed';
          throw new Error(`Public jobs API: ${hint} (${type}/${sector}, page ${page}).`);
        }

        let results;
        try {
          results = parsePublicJobs(xml);
        } catch (error) {
          const code = error instanceof Error ? error.message : 'invalid_response';
          throw new Error(`Public jobs API: HTTP ${response.status}, ${code} (${type}/${sector}, page ${page}).`);
        }
        if (!response.ok) throw new Error(`Public jobs API: HTTP ${response.status}.`);
        if (results.jobs.length !== Math.min(pageSize, Math.max(0, results.total - (page - 1) * pageSize))) {
          throw new Error('Public jobs API: inconsistent pagination response.');
        }

        for (const job of results.jobs) {
          const { id, title, institution, posted, deadline } = job;
          jobs.set(id, { id, title, institution, posted, deadline, sector: institutionType, category });
        }
        if (page * pageSize >= results.total) break;
        if (page === maxPagesPerFilter) truncated = true;
      }
    }
  }

  const snapshot = JSON.stringify({
    status: 'ready',
    fetchedAt: now.toISOString(),
    from,
    to,
    truncated,
    jobs: [...jobs.values()].sort((a, b) => (b.posted ?? '').localeCompare(a.posted ?? '') || b.id.localeCompare(a.id, 'en', { numeric: true })),
  });
  if (snapshot.includes(key)) throw new Error('The API response unexpectedly contained the API key.');
  await writeFile('dist/jobs.json.tmp', snapshot + '\n');
  await rename('dist/jobs.json.tmp', 'dist/jobs.json');
  console.log(`Public jobs API verified: ${jobs.size} unique postings (${from} to ${to}).`);
}

try {
  await synchronize();
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Public jobs synchronization failed.');
  process.exitCode = 1;
}
