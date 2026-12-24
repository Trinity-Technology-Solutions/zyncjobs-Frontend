import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, Briefcase, Check, Download, FileSearch, FileText, FolderOpen, Loader2, ShieldCheck, Trash2, UploadCloud, X } from 'lucide-react';
import { AutocompleteCombobox } from '../components/AutocompleteCombobox';
import { apiFetch } from '../api/apiFetch';
import { API_ENDPOINTS } from '../config/constants';

const base = `${API_ENDPOINTS.BASE_URL}/resume-vetting`;
type Job = { id: string; jobTitle?: string; title?: string; location?: string; positionId?: string };
type Skill = { skill: string; matched: boolean };
type Report = {
  id: string;
  evaluatedAt: string;
  jd: { title: string; code?: string; experience?: string; location?: string; education?: string };
  candidateName: string;
  score: number | null;
  scoring?: { label: string; weight: number; score: number }[];
  required: Skill[];
  preferred: Skill[];
  experience: { minimum: number | null; actual: number | null };
  education: string[];
  projects: string[];
  location?: string;
  recommendation: string;
};
type SavedResume = { id: string; fileName: string; reports: Report[] };

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await apiFetch(`${base}${path}`, options);
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.error || 'Unable to complete the request. Try again.');
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

function downloadReport(report: Report) {
  const lines = [
    'ZyncJobs Resume Vetting', report.candidateName, report.jd.title,
    `Evaluated: ${report.evaluatedAt}`, `Score: ${report.score === null ? 'Insufficient evidence' : report.score + '%'}`,
    ...(report.scoring || []).map(item => `${item.label}: ${item.score}% (weight ${item.weight})`),
    ...[['Required', report.required], ['Preferred', report.preferred]].flatMap(([group, entries]) =>
      (entries as Skill[]).map(({ skill, matched }) => `${group} | ${skill} | ${matched ? 'Matched' : 'Evidence not found'}`)),
    `Experience stated in resume: ${report.experience.actual ?? 'Not available'}`,
    `Minimum years in posting: ${report.experience.minimum ?? 'Not available'}`,
    `Education: ${report.education.join(', ') || 'Not available'}`,
    `Posting education: ${report.jd.education || 'Not specified'}`,
    `Projects: ${report.projects.join(', ') || 'Not available'}`,
    `Location: ${report.location || 'Not available'}`,
    report.recommendation,
  ];
  const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'zyncjobs-resume-vetting.txt';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function ResumeVettingPage() {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [pool, setPool] = useState<SavedResume[]>([]);
  const [tab, setTab] = useState<'match' | 'pool'>('match');
  const [jobId, setJobId] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [savedId, setSavedId] = useState('');
  const [report, setReport] = useState<Report | null>(null);
  const [receipt, setReceipt] = useState('');
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    request<Job[]>('/jobs', { signal: controller.signal })
      .then(setJobs)
      .catch(error => { if (!controller.signal.aborted) setError(error.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, []);

  async function showPool() {
    setTab('pool');
    setError('');
    setBusy(true);
    try { setPool(await request<SavedResume[]>('/pool')); }
    catch (error) { setError((error as Error).message); }
    finally { setBusy(false); }
  }

  function clearReport() {
    setReport(null);
    setReceipt('');
    setStatus('');
    setError('');
  }

  async function runMatch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !jobId || (!file && !savedId)) return;
    clearReport();
    setBusy(true);
    try {
      if (savedId) {
        const data = await request<{ report: Report }>(`/pool/${savedId}/evaluate`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jobId }),
        });
        setReport(data.report);
        setStatus('Report saved to the External Candidate Pool.');
      } else if (file) {
        const body = new FormData();
        body.append('resume', file);
        body.append('jobId', jobId);
        const data = await request<{ report: Report; receipt: string }>('/evaluate', { method: 'POST', body });
        setReport(data.report);
        setReceipt(data.receipt);
      }
    } catch (error) { setError((error as Error).message); }
    finally { setBusy(false); }
  }

  async function saveCandidate() {
    if (busy || !file || !receipt) return;
    setBusy(true);
    setError('');
    try {
      const body = new FormData();
      body.append('resume', file);
      body.append('receipt', receipt);
      await request('/pool', { method: 'POST', body });
      setReceipt('');
      setStatus('Candidate saved to the External Candidate Pool.');
    } catch (error) { setError((error as Error).message); }
    finally { setBusy(false); }
  }

  async function removeCandidate(candidate: SavedResume) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const confirmed = await (window as Window & { confirmAsync: (message: string) => Promise<boolean> })
        .confirmAsync(`Delete ${candidate.fileName} and its match reports?`);
      if (!confirmed) return;
      await request(`/pool/${candidate.id}`, { method: 'DELETE' });
      setPool(previous => previous.filter(item => item.id !== candidate.id));
      if (savedId === candidate.id) { setSavedId(''); clearReport(); }
    } catch (error) { setError((error as Error).message); }
    finally { setBusy(false); }
  }

  function selectResume(next: File | null) {
    clearReport();
    if (next && (next.size > 10 * 1024 * 1024 || !/\.(pdf|docx)$/i.test(next.name))) {
      setError('Choose a PDF or DOCX file up to 10 MB.');
      setFile(null);
    } else setFile(next);
  }

  const primary = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500';
  const secondary = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-800 transition hover:border-blue-200 hover:bg-blue-50 disabled:opacity-50';
  const panel = 'rounded-2xl border border-slate-200 bg-white shadow-sm';
  const tabStyle = (active: boolean) => `inline-flex items-center gap-2 border-b-2 px-3 py-3 text-sm font-semibold transition ${active ? 'border-blue-700 text-blue-700' : 'border-transparent text-slate-600 hover:text-slate-900'}`;

  return (
    <main className="mx-auto min-h-[65vh] max-w-6xl space-y-6 px-4 py-8 sm:px-6 sm:py-10">
      <header className="flex items-start gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:items-center sm:p-7">
        <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-blue-50 text-blue-700"><FileSearch size={23} aria-hidden="true" /></span>
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">Resume Vetting</h1>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600">Compare an external resume with a job posted in your workspace.</p>
        </div>
      </header>
      <nav aria-label="Resume vetting sections" className="flex flex-wrap gap-x-3 border-b border-slate-200">
        <button className={tabStyle(tab === 'match')} aria-pressed={tab === 'match'} disabled={busy} onClick={() => setTab('match')}><FileSearch size={16} aria-hidden="true" />New Match</button>
        <button className={tabStyle(tab === 'pool')} aria-pressed={tab === 'pool'} disabled={busy} onClick={() => void showPool()}><FolderOpen size={16} aria-hidden="true" />External Candidate Pool</button>
      </nav>
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {status && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{status}</p>}
      {tab === 'match' ? (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <form onSubmit={runMatch} className={`${panel} space-y-5 p-5 sm:p-6`}>
          <h2 className="text-lg font-bold text-slate-900">Set up your match</h2>
          <AutocompleteCombobox
            label="Active job posting"
            value={jobId}
            options={jobs.map(job => ({
              value: job.id,
              label: [job.jobTitle || job.title || 'Untitled job', job.location, job.positionId || job.id.slice(0, 8)].filter(Boolean).join(' ? '),
            }))}
            onChange={value => { if (value !== jobId) { setJobId(value); clearReport(); } }}
            placeholder={loading ? 'Loading jobs?' : 'Search by job title, location, or code'}
            disabled={busy || loading || jobs.length === 0}
            maxOptions={jobs.length}
            openOnFocus
            preserveValueOnSearch
            emptyMessage="No active postings match your search."
            renderOption={(option) => {
              const [title, ...details] = option.label.split(' ? ');
              return (
                <span className="flex min-w-0 items-start gap-3 py-1">
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-blue-50 text-blue-700">
                    <Briefcase size={16} aria-hidden="true" />
                  </span>
                  <span className="min-w-0">
                    <span className="block break-words text-sm font-semibold text-slate-900">{title}</span>
                    <span className="block break-words text-xs text-slate-600">{details.join(' ? ')}</span>
                  </span>
                </span>
              );
            }}
          />
          {!loading && jobs.length === 0 && !error && <p className="text-sm text-slate-600">There are no active postings to evaluate against.</p>}
          {savedId ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-100 bg-blue-50 p-4 text-sm"><span className="font-semibold"><FileText size={16} className="mr-2 inline" aria-hidden="true" />Saved resume selected</span><button type="button" className="font-semibold text-blue-700 underline" disabled={busy} onClick={() => { setSavedId(''); clearReport(); }}>Upload a different resume</button></div>
          ) : (
            <div>
              <p className="mb-2 text-sm font-semibold text-slate-800">External resume</p>
              <label onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); if (!busy) selectResume(event.dataTransfer.files[0] || null); }}
                className={`flex flex-col items-center gap-2 rounded-xl border border-dashed px-4 py-6 text-center transition focus-within:ring-2 focus-within:ring-blue-500 ${busy ? 'border-slate-200 bg-slate-50' : 'cursor-pointer border-blue-200 bg-blue-50/50 hover:border-blue-500 hover:bg-blue-50'}`}>
                <input type="file" accept=".pdf,.docx" disabled={busy} className="sr-only" aria-label="Choose external resume" onChange={event => {
                  selectResume(event.target.files?.[0] || null);
                  event.target.value = '';
                }} />
                <UploadCloud className="text-blue-700" size={24} aria-hidden="true" />
                <span className="text-sm font-semibold text-blue-800">{file ? 'Replace resume' : 'Choose a file or drag it here'}</span>
                <span className="text-xs text-slate-600">PDF or DOCX · Up to 10 MB</span>
              </label>
              {file && <div className="mt-3 flex items-center gap-2 rounded-lg border border-emerald-100 bg-emerald-50 p-3 text-sm text-emerald-900"><Check size={16} className="shrink-0" aria-hidden="true" /><span className="min-w-0 flex-1 break-all">{file.name}</span><button type="button" disabled={busy} aria-label="Remove selected resume" onClick={() => selectResume(null)} className="grid size-8 shrink-0 place-items-center rounded-md hover:bg-emerald-100"><X size={16} /></button></div>}
            </div>
          )}
          <div className="flex justify-end border-t border-slate-100 pt-4">
            <button className={`${primary} w-full sm:w-auto`} disabled={busy || !jobId || (!file && !savedId)}>{busy ? 'Working…' : 'Run match'}{busy ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <ArrowRight size={16} aria-hidden="true" />}</button>
          </div>
        </form>
        <aside className={`${panel} p-5`}>
          <ShieldCheck size={21} className="mb-3 text-blue-700" aria-hidden="true" />
          <h2 className="font-semibold text-slate-900">Private to your workspace</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">Choose Save Candidate to keep the resume and report in your team’s External Candidate Pool. Running a match creates no job application.</p>
        </aside>
        </div>
      ) : (
        <section aria-busy={busy} className="space-y-3">
          {busy && !pool.length && <p role="status">Loading saved candidates…</p>}
          {!busy && !pool.length && !error && <div className={`${panel} px-6 py-12 text-center`}><FolderOpen className="mx-auto mb-3 text-blue-700" aria-hidden="true" /><h2 className="font-semibold text-slate-900">No saved external candidates yet</h2><button className={`${secondary} mt-4`} onClick={() => setTab('match')}>Start a match</button></div>}
          {pool.map(candidate => (
            <article key={candidate.id} className={`${panel} space-y-3 p-5`}>
              <h2 className="font-semibold">{candidate.reports[0]?.candidateName || candidate.fileName}</h2>
              <p className="break-all text-sm text-slate-600">{candidate.fileName}</p>
              <div className="flex flex-wrap gap-2">
                <button className={secondary} disabled={busy} onClick={() => {
                  clearReport(); setFile(null); setSavedId(candidate.id); setJobId(''); setTab('match');
                }}>Evaluate against another job</button>
                <button className={secondary} disabled={busy} onClick={() => void removeCandidate(candidate)}><Trash2 className="mr-1 inline size-4" aria-hidden="true" />Delete</button>
              </div>
              <ul className="space-y-2 text-sm">
                {candidate.reports.map(previous => (
                  <li key={previous.id}>
                    <button className="text-left font-medium text-blue-700 underline" onClick={() => { clearReport(); setReport(previous); }}>
                      {previous.jd.title} · {previous.score === null ? 'Insufficient evidence' : `${previous.score}%`} · {new Date(previous.evaluatedAt).toLocaleDateString()}
                    </button>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </section>
      )}
      {report && (
        <section className={`${panel} space-y-5 overflow-hidden p-5 sm:p-6`} aria-label="Match report">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-blue-100 bg-blue-50/70 p-4 sm:p-5">
            <div><p className="mb-1 text-xs font-semibold text-blue-700">Match report</p><h2 className="text-xl font-bold text-slate-900">{report.candidateName}</h2><p className="mt-1 text-sm text-slate-600">{report.jd.title}</p></div>
            <div className="rounded-xl border border-blue-100 bg-white px-4 py-3 text-blue-900"><strong className={report.score === null ? 'text-sm' : 'text-3xl tabular-nums'}>{report.score === null ? 'Insufficient evidence' : `${report.score}%`}</strong><p className="text-xs text-slate-600">Evidence match</p></div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {[{ title: 'Required skills', entries: report.required }, { title: 'Preferred skills', entries: report.preferred }].map(({ title, entries }) => (
              <div key={title} className="rounded-lg border border-slate-200 p-4">
                <h3 className="mb-2 font-semibold">{title}</h3>
                {entries.length ? <ul className="divide-y divide-slate-100 text-sm">{entries.map(item => <li key={item.skill} className="flex flex-wrap items-center justify-between gap-2 py-2"><span className="break-words text-slate-800">{item.skill}</span><span className={`rounded-full px-2 py-1 text-xs font-medium ${item.matched ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-900'}`}>{item.matched ? 'Matched' : 'Evidence not found'}</span></li>)}</ul> : <p className="text-sm text-slate-600">No skills listed in the posting.</p>}
              </div>
            ))}
          </div>
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div><dt className="font-semibold">Experience</dt><dd>{report.experience.actual === null ? 'Not stated explicitly' : `${report.experience.actual} years stated`} · Minimum {report.experience.minimum ?? 'unavailable'}</dd></div>
            <div><dt className="font-semibold">Location</dt><dd>{report.location || 'Not available'} · Posting {report.jd.location || 'not specified'}</dd></div>
            <div><dt className="font-semibold">Education</dt><dd>{report.education.join(', ') || 'Not available'} · Posting {report.jd.education || 'not specified'}</dd></div>
            <div><dt className="font-semibold">Projects</dt><dd>{report.projects.join(', ') || 'Not available'}</dd></div>
          </dl>
          {!!report.scoring?.length && <p className="text-sm text-slate-600">Scored evidence · {report.scoring.map(item => `${item.label} ${item.score}% (weight ${item.weight})`).join(' · ')}</p>}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm"><h3 className="mb-1 font-semibold text-slate-900">Recommendation</h3><p className="leading-relaxed text-slate-700">{report.recommendation}</p></div>
          <div className="flex flex-wrap gap-2">
            {receipt && <button className={primary} disabled={busy} onClick={() => void saveCandidate()}>Save Candidate</button>}
            <button className={secondary} onClick={() => downloadReport(report)}><Download className="mr-1 inline size-4" aria-hidden="true" />Download Report</button>
          </div>
        </section>
      )}
    </main>
  );
}
