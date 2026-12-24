import { useEffect, useState, type FormEvent } from 'react';
import { apiFetch } from '../api/apiFetch';
import { API_ENDPOINTS } from '../config/constants';

const endpoint = `${API_ENDPOINTS.BASE_URL}/ai-rejection-settings`;
const rules = {
  skillsMismatch: 'Required skills',
  insufficientExperience: 'Experience',
  educationGap: 'Education',
  locationMismatch: 'Location',
};
const thresholds = {
  minSkillsMatch: 'Skills threshold',
  minExperienceMatch: 'Experience threshold',
  minOverallScore: 'Overall threshold',
};
type Settings = Record<keyof typeof thresholds, number> & {
  autoReject: boolean;
  rejectReasons: Record<keyof typeof rules, boolean>;
};
type Score = number | null;
type Candidate = {
  id: string;
  name: string;
  status: string;
  overallScore: Score;
  skillsScore: Score;
  experienceScore: Score;
  educationScore: Score;
  reviewReasons: string[];
};
type Job = { id: string; title: string; location?: string; code?: string };

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await apiFetch(`${endpoint}${path}`, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Screening is temporarily unavailable.');
  return data;
}

function JobScreening({ jobId, canEdit }: { jobId: string; canEdit: boolean }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    request<{ settings: Settings; candidates: Candidate[] }>(`/${jobId}/results`, { signal: controller.signal })
      .then(data => {
        if (controller.signal.aborted) return;
        setSettings(data.settings);
        setCandidates(data.candidates);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('Could not load screening results for this job.');
      });
    return () => controller.abort();
  }, [jobId, revision]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settings || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await request(`/${jobId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      });
      setNotice('Screening settings saved for this job.');
      setRevision(value => value + 1);
    } catch {
      setError('Could not save screening settings. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  const analyzed = candidates.filter(candidate =>
    [candidate.overallScore, candidate.educationScore].some(score => score != null)).length;
  const flagged = candidates.filter(candidate => candidate.status === 'pending' && candidate.reviewReasons.length > 0).length;

  return (
    <>
      {error && <div role="alert" className="rounded-lg bg-red-50 p-4 text-sm text-red-800">{error}{!settings && (
        <button type="button" className="ml-3 font-semibold underline" onClick={() => { setError(''); setRevision(value => value + 1); }}>Retry</button>
      )}</div>}
      {!settings ? (!error && <p role="status" className="p-4 text-sm text-slate-600">Loading screening results…</p>) : (
        <>
          <form onSubmit={save} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="font-semibold text-slate-900">Screening rules for this job</h2>
            <fieldset disabled={busy || !canEdit} className="space-y-4">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={settings.autoReject} onChange={event => setSettings({ ...settings, autoReject: event.target.checked })} />
                Automatically flag pending applications for review
              </label>
              <div className="grid gap-4 sm:grid-cols-3">
                {(Object.keys(thresholds) as (keyof typeof thresholds)[]).map(key => (
                  <label key={key} className="grid gap-1 text-sm text-slate-700">
                    {thresholds[key]} (%)
                    <input type="number" min="0" max="100" required value={settings[key]} onChange={event => setSettings({ ...settings, [key]: event.target.valueAsNumber })} className="rounded-lg border border-slate-200 p-2" />
                  </label>
                ))}
              </div>
              <div className="flex flex-wrap gap-4">
                {(Object.keys(rules) as (keyof typeof rules)[]).map(key => (
                  <label key={key} className="flex items-center gap-2 text-sm text-slate-700">
                    <input type="checkbox" checked={settings.rejectReasons[key]} onChange={event => setSettings({ ...settings, rejectReasons: { ...settings.rejectReasons, [key]: event.target.checked } })} />
                    {rules[key]}
                  </label>
                ))}
              </div>
              {canEdit && <button type="submit" className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Saving…' : 'Save job settings'}</button>}
            </fieldset>
            {notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}
          </form>
          <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="font-semibold text-slate-900">Screening results</h2>
            <dl className="grid grid-cols-3 gap-3 text-sm text-slate-600">
              {[[candidates.length, 'Applications'], [analyzed, 'Analyzed'], [flagged, 'Flagged in preview']].map(([count, label]) => (
                <div key={label} className="rounded-lg bg-slate-50 p-3"><dt>{label}</dt><dd className="text-xl font-semibold text-slate-900">{count}</dd></div>
              ))}
            </dl>
            {candidates.length ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 text-slate-600"><tr>
                    {['Candidate', 'Overall', 'Skills', 'Experience', 'Education', 'Status', 'Reason'].map(title => <th key={title} scope="col" className="p-3">{title}</th>)}
                  </tr></thead>
                  <tbody>{candidates.map(candidate => (
                    <tr key={candidate.id} className="border-b border-slate-100 align-top">
                      <th scope="row" className="p-3 font-medium">{candidate.name || 'Candidate'}</th>
                      {[candidate.overallScore, candidate.skillsScore, candidate.experienceScore, candidate.educationScore].map((score, index) => (
                        <td key={index} className="p-3 tabular-nums">{score == null ? 'Unverified' : `${score}%`}</td>
                      ))}
                      <td className="p-3 capitalize">{candidate.status === 'pending' && candidate.reviewReasons.length ? 'Needs review' : candidate.status}</td>
                      <td className="min-w-48 p-3">{candidate.reviewReasons.join(' ') || '—'}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            ) : <p className="text-sm text-slate-600">No applications for this job yet.</p>}
          </section>
        </>
      )}
    </>
  );
}

export default function AutoRejectionSettings({ jobId, canEdit }: { jobId?: string; canEdit: boolean }) {
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [selected, setSelected] = useState(jobId || '');
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    setSelected(jobId || '');
  }, [jobId]);

  useEffect(() => {
    const controller = new AbortController();
    request<Job[]>('/jobs', { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setJobs(data); })
      .catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [revision]);

  return (
    <div className="space-y-4">
      <label className="grid gap-2 rounded-xl border border-slate-200 bg-white p-5 text-sm font-semibold">
        Posted job
        <select value={selected} onChange={event => setSelected(event.target.value)} disabled={!jobs?.length} className="w-full rounded-lg border border-slate-200 bg-white p-3 font-normal">
          <option value="">{jobs ? (jobs.length ? 'Select a job' : 'No posted jobs available') : (error ? 'Jobs unavailable' : 'Loading jobs…')}</option>
          {jobs?.map(job => <option key={job.id} value={job.id}>{[job.title, job.location, job.code].filter(Boolean).join(' · ')}</option>)}
        </select>
      </label>
      {error && <p role="alert" className="text-sm text-red-800">Could not load screening jobs. <button type="button" className="underline" onClick={() => { setError(false); setRevision(value => value + 1); }}>Retry</button></p>}
      {jobs?.some(job => job.id === selected) && <JobScreening key={selected} jobId={selected} canEdit={canEdit} />}
    </div>
  );
}
