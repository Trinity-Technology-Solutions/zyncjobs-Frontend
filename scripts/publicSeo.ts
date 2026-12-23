import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Plugin, ResolvedConfig } from 'vite';
import { SEO_MAP } from '../src/config/pageSeo';
import { candidateJourney, candidateJourneySteps, candidateTools } from '../src/config/candidateHomeContent';
import { companyProfilePath } from '../src/utils/companyProfilePath';

const links = [
  { href: '/job-listings', label: 'Find Jobs' },
  { href: '/companies', label: 'Explore Companies' },
  { href: '/employers', label: 'For Employers' },
  { href: '/help', label: 'Help Center' },
];

const headings: Record<string, string> = {
  '/': 'Find your next job on ZyncJobs',
  '/job-listings': 'Browse jobs',
  '/companies': 'Explore companies',
  '/employers': 'Hire the right talent',
  '/about': 'About ZyncJobs',
  '/features': 'ZyncJobs features',
  '/why-zyncjobs': 'Why ZyncJobs?',
  '/contact': 'Contact ZyncJobs',
  '/help': 'Help Center',
  '/interview-tips': 'Interview tips',
  '/terms': 'Terms & Conditions',
  '/privacy': 'Privacy Policy',
  '/accessibility': 'Accessibility',
};

interface PublicJob {
  slug: string;
  jobTitle?: string;
  title?: string | null;
  company?: string;
  location?: string;
  country?: string;
  jobType?: string;
  isActive?: boolean;
  status?: string;
  isDeleted?: boolean;
  deletedAt?: string | null;
  applicationDeadline?: string | null;
}

const escape = (text: string) => text.replace(/[&<>"']/g, character =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPublicJob(value: unknown, now: number): value is PublicJob {
  if (!isRecord(value)) return false;
  const job = value;
  if (typeof job.slug !== 'string' || !job.slug.trim()) return false;
  if (job.title != null && typeof job.title !== 'string') return false;
  if (['jobTitle', 'company', 'location', 'country', 'jobType'].some(key =>
    job[key] != null && typeof job[key] !== 'string')) return false;
  if (job.isActive != null && typeof job.isActive !== 'boolean') return false;
  if (job.isDeleted != null && typeof job.isDeleted !== 'boolean') return false;
  if (job.status != null && typeof job.status !== 'string') return false;
  if (job.deletedAt != null && typeof job.deletedAt !== 'string') return false;
  if (job.applicationDeadline != null && typeof job.applicationDeadline !== 'string') return false;
  if (job.isActive === false || job.isDeleted || job.deletedAt) return false;
  if (typeof job.status === 'string' && job.status && !['approved', 'active'].includes(job.status.toLowerCase())) return false;
  if (typeof job.applicationDeadline === 'string' && job.applicationDeadline) {
    const deadline = Date.parse(job.applicationDeadline);
    if (!Number.isFinite(deadline) || deadline < now) return false;
  }
  return true;
}

async function fetchPublicJobs(): Promise<PublicJob[]> {
  const response = await fetch('https://api.zyncjobs.com/api/jobs?limit=500');
  if (!response.ok) {
    throw new Error(`Failed to load public jobs for SEO pages: HTTP ${response.status}`);
  }
  const data: unknown = await response.json();
  if (!Array.isArray(data)) {
    throw new Error('Public jobs API returned an unexpected response while building SEO pages');
  }
  const now = Date.now();
  return data.filter((job): job is PublicJob => isPublicJob(job, now));
}

async function fetchPublicCompanyNames(): Promise<string[]> {
  const response = await fetch('https://api.zyncjobs.com/api/companies', { signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error(`Failed to load public companies for SEO pages: HTTP ${response.status}`);
  const data: unknown = await response.json();
  if (!Array.isArray(data)) throw new Error('Public companies API returned an unexpected response');
  return [...new Set(data.flatMap(company => {
    const name = isRecord(company) && typeof company.name === 'string' ? company.name.trim() : '';
    return name ? [name] : [];
  }))];
}

function renderHomeSections() {
  return `<section id="how-it-works" class="mt-12 space-y-4">
    <p>${escape(candidateJourney.label)}</p>
    <h2 class="text-2xl font-bold">${escape(candidateJourney.title + ' ' + candidateJourney.highlight)}</h2>
    <p>${escape(candidateJourney.description)}</p>
    <ol class="grid gap-4 sm:grid-cols-2">
      ${candidateJourneySteps.map(step => `<li class="rounded-xl border border-slate-200 p-4"><h3 class="font-semibold">${escape(step.label)}</h3><p>${escape(step.desc)}</p></li>`).join('')}
    </ol>
  </section>
  <section class="mt-12 space-y-4">
    <h2 class="text-2xl font-bold">${escape(candidateTools.title + ' ' + candidateTools.highlight)}</h2>
    <p>${escape(candidateTools.description)}</p>
    <div class="grid gap-4 sm:grid-cols-2">
      ${Object.values(candidateTools.cards).map(tool => `<article class="rounded-xl border border-slate-200 p-4"><h3 class="font-semibold">${escape(tool.title)}</h3><p>${escape(tool.description)}</p></article>`).join('')}
    </div>
  </section>`;
}

function renderJobListings(jobs: PublicJob[]) {
  const items = jobs.map(job => {
    const title = typeof job.title === 'string' && job.title.trim() ? job.title : job.jobTitle || job.slug;
    const details = [job.company, job.location || job.country, job.jobType].filter(Boolean).join(' | ');
    return `<li class="rounded-xl border border-slate-200 p-4"><h3 class="font-semibold"><a class="text-blue-700 underline" href="/jobs/${escape(encodeURIComponent(job.slug))}">${escape(title)}</a></h3>${details ? `<p class="text-slate-700">${escape(details)}</p>` : ''}</li>`;
  }).join('');

  return `<section class="mt-8 space-y-4" aria-labelledby="seo-open-jobs-heading"><h2 id="seo-open-jobs-heading" class="text-2xl font-bold">Open jobs</h2>${items ? `<ul class="grid gap-4 sm:grid-cols-2">${items}</ul>` : '<p>No open jobs are available right now.</p>'}</section>`;
}

function renderCompanyDirectory(companyNames: string[]) {
  if (!companyNames.length) return '';
  const items = companyNames.map(name =>
    `<li class="rounded-xl border border-slate-200 p-4"><a class="font-semibold text-blue-700 underline" href="${escape(companyProfilePath(name))}">${escape(name)}</a></li>`).join('');
  return `<section class="mt-8 space-y-4" aria-labelledby="seo-company-directory-heading"><h2 id="seo-company-directory-heading" class="text-2xl font-bold">Company profiles</h2><ul class="grid gap-4 sm:grid-cols-2">${items}</ul></section>`;
}

function render(shell: string, pathname: string, origin: string, jobs: PublicJob[], companyNames: string[]) {
  const { title, description } = SEO_MAP[pathname];
  const pageUrl = new URL(pathname, origin).href;
  const schema = pathname === '/'
    ? { '@context': 'https://schema.org', '@type': 'WebSite', name: 'ZyncJobs', url: pageUrl }
    : {
      '@context': 'https://schema.org', '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: new URL('/', origin).href },
        { '@type': 'ListItem', position: 2, name: headings[pathname], item: pageUrl },
      ],
    };
  const meta = [
    `<title>${escape(title)}</title>`,
    `<meta name="description" content="${escape(description)}">`,
    `<link rel="canonical" href="${escape(pageUrl)}">`,
    ...[['og:title', title], ['og:description', description], ['og:url', pageUrl]].map(([property, content]) =>
      `<meta property="${property}" content="${escape(content)}">`),
    ...[['twitter:title', title], ['twitter:description', description]].map(([name, content]) =>
      `<meta name="${name}" content="${escape(content)}">`),
    `<script type="application/ld+json">${JSON.stringify(schema).replace(/</g, '\\u003c')}</script>`,
  ].join('\n');
  const pageLinks = pathname === '/' ? Object.entries(headings).map(([href, label]) => ({ href, label })) : links;
  const pageSections = pathname === '/'
    ? renderHomeSections()
    : pathname === '/job-listings' ? renderJobListings(jobs)
    : pathname === '/companies' ? renderCompanyDirectory(companyNames) : '';
  const content = `<main class="mx-auto max-w-4xl px-6 py-16"><h1 class="text-3xl font-bold">${escape(headings[pathname])}</h1><p class="mt-4 text-slate-700">${escape(description)}</p><nav aria-label="Explore ZyncJobs" class="mt-6 flex flex-wrap gap-4">${pageLinks.filter(link => link.href !== pathname).map(link => `<a class="text-blue-700 underline" href="${link.href}">${escape(link.label)}</a>`).join('')}</nav>${pageSections}</main>`;

  if (!shell.includes('<!-- seo-content-start -->')) throw new Error('Public SEO template marker is missing');
  return shell
    .replace(/<title>[^]*?<\/title>/i, '')
    .replace(/<meta\s+(?:name|property)="(?:description|og:title|og:description|og:url|twitter:title|twitter:description)"[^>]*>/gi, '')
    .replace(/<noscript>[^]*?<\/noscript>/i, '')
    .replace('</head>', () => `${meta}\n</head>`)
    .replace(/<!-- seo-content-start -->[^]*?<!-- seo-content-end -->/, () => content);
}

export function publicSeo(): Plugin {
  let config: ResolvedConfig;
  return {
    name: 'zyncjobs-public-seo',
    apply: 'build',
    configResolved(resolved) { config = resolved; },
    async closeBundle() {
      if (config.mode !== 'production') return;
      const output = resolve(config.root, config.build.outDir);
      const shell = await readFile(resolve(output, 'index.html'), 'utf8');
      const directory = resolve(output, 'seo-pages');
      await mkdir(directory, { recursive: true });
      const [jobs, companyNames] = await Promise.all([fetchPublicJobs(), fetchPublicCompanyNames()]);
      await writeFile(resolve(directory, 'app-only.html'), shell.replace(
        /<\/head>/i, '<meta name="robots" content="noindex" data-app-only>\n</head>',
      ));
      await Promise.all(Object.keys(headings).map(pathname => writeFile(
        resolve(directory, `${pathname === '/' ? 'home' : pathname.slice(1)}.html`),
        render(shell, pathname, 'https://www.zyncjobs.com', jobs, companyNames),
      )));
    },
  };
}
