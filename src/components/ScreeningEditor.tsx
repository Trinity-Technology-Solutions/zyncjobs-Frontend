import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ClipboardList, ListChecks, Plus, Trash2, X } from 'lucide-react';
import './ScreeningEditor.css';
import type { ScreeningQuestion } from './ScreeningDrawer';

const templates: [string, ScreeningQuestion['type'], string][] = [
  ['Relevant experience', 'number', 'How many years of relevant experience do you have?'],
  ['Relocation', 'boolean', 'Are you willing to relocate for this role?'],
  ['Commute', 'boolean', 'Can you reliably commute to the job location?'],
  ['Shift availability', 'boolean', 'Can you work the shifts listed in the job description?'],
  ['Travel', 'boolean', 'Are you willing to travel for this role?'],
  ['Language', 'text', 'Which languages can you use professionally?'],
  ['Education', 'text', 'What is your highest completed qualification?'],
  ['Certification', 'text', 'Which relevant certifications do you hold?'],
  ['Interview availability', 'text', 'When are you available for an interview?'],
  ['Custom question', 'text', ''],
];

export function ScreeningEditor({ initial, onClose, onPublish, action, jobTitle }: {
  initial: ScreeningQuestion[];
  onClose: () => void;
  onPublish: (questions: ScreeningQuestion[]) => void;
  action: string;
  jobTitle: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [questions, setQuestions] = useState(initial);
  const questionList = useRef<HTMLDivElement>(null);
  const atLimit = questions.length >= 10;
  const addQuestion = ([, type, prompt]: typeof templates[number]) => {
    setQuestions(previous => [...previous, { id: crypto.randomUUID(), type, prompt, required: true }]);
    requestAnimationFrame(() => questionList.current?.lastElementChild?.querySelector('textarea')?.focus());
  };
  useEffect(() => { dialog.current?.showModal(); }, []);
  const update = (id: string, fields: Partial<ScreeningQuestion>) => {
    setQuestions(previous => previous.map(question => question.id === id ? { ...question, ...fields } : question));
  };
  const field = 'screening-editor-field';
  return (
    <dialog ref={dialog} aria-label="Screening questions" onCancel={onClose}
      className="screening-editor m-auto max-h-[92dvh] w-[calc(100%-1.5rem)] max-w-3xl overflow-hidden rounded-2xl border border-slate-200 bg-white p-0 shadow-2xl backdrop:bg-slate-950/50 backdrop:backdrop-blur-sm">
      <form className="flex max-h-[90dvh] flex-col" onSubmit={event => {
        event.preventDefault();
        const cleaned = questions.map(question => ({ ...question, prompt: question.prompt.trim(), options: question.type === 'choice' ? [...new Set(question.options?.map(option => option.trim()).filter(Boolean))] : undefined }));
        if (cleaned.some(question => !question.prompt || (question.type === 'choice' && (question.options?.length || 0) < 2))) return;
        onPublish(cleaned);
      }}>
        <header className="flex shrink-0 items-start gap-3 bg-slate-900 px-5 py-5 text-white sm:px-7">
          <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-blue-400/15 text-blue-200"><ListChecks size={21} aria-hidden="true" /></div>
          <div className="min-w-0 flex-1">
            <h2 className="break-words text-xl font-bold tracking-tight !text-white sm:text-2xl">Screening questions</h2>
            <p className="mt-1 break-words text-sm text-slate-300">{jobTitle || 'Choose what candidates should answer before applying.'}</p>
          </div>
          <button type="button" aria-label="Close screening questions" onClick={onClose} className="grid size-9 shrink-0 place-items-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white"><X size={19} /></button>
        </header>
        <div className="min-h-0 overflow-y-auto bg-slate-50">
          <details open className="group border-b border-slate-200 bg-white px-5 py-4 sm:px-7">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded text-sm font-semibold text-slate-900 [&::-webkit-details-marker]:hidden">
              <span>Add a question</span><span className="text-xs font-medium text-slate-600 group-open:hidden">Show templates</span><span className="hidden text-xs font-medium text-slate-600 group-open:inline">Hide templates</span>
            </summary>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
              {templates.map(item => (
                <button key={item[0]} type="button" disabled={atLimit} onClick={() => addQuestion(item)}
                  className="flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-left text-xs font-semibold leading-snug text-slate-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-800 disabled:opacity-50">
                  <Plus size={14} className="shrink-0 text-blue-600" aria-hidden="true" /><span>{item[0]}</span>
                </button>
              ))}
            </div>
          </details>
          <section className="min-w-0 px-5 py-5 sm:px-7" aria-label="Selected questions">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h3 className="text-base font-semibold text-slate-900">Selected questions</h3>
              <span aria-live="polite" className="rounded-full bg-slate-200/70 px-2.5 py-1 text-xs font-semibold tabular-nums text-slate-700">{questions.length} of 10</span>
            </div>
              {questions.length === 0 && <div className="grid min-h-52 place-content-center justify-items-center rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center">
                <ClipboardList size={26} className="mb-3 text-blue-600" aria-hidden="true" />
                <p className="font-semibold text-slate-900">No questions added</p>
                <p className="mt-1 text-sm text-slate-600">Pick a template or add a custom question.</p>
              </div>}
              <div ref={questionList} className="space-y-4">
                {questions.map((question, index) => (
                  <fieldset key={question.id} className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                    <div className="flex items-center justify-between gap-3 border-b border-slate-100 bg-slate-50 px-4 py-2 sm:px-5">
                      <span className="text-sm font-semibold text-slate-800">Question {index + 1}</span>
                      <button type="button" className="grid size-8 place-items-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-700" aria-label={`Remove question ${index + 1}`} onClick={() => setQuestions(previous => previous.filter(item => item.id !== question.id))}><Trash2 size={16} /></button>
                    </div>
                    <div className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5">
                      <label className="screening-editor-label sm:col-span-2"><span>Question text</span>
                        <textarea rows={2} placeholder="Enter a question" className={field} required maxLength={250} value={question.prompt}
                          onChange={event => {
                            event.target.setCustomValidity(event.target.value.trim() ? '' : 'Enter a question.');
                            update(question.id, { prompt: event.target.value });
                          }} />
                      </label>
                      <label className="screening-editor-label"><span>Answer format</span>
                        <select className={field} value={question.type} onChange={event => update(question.id, { type: event.target.value as ScreeningQuestion['type'], preferred: '' })}>
                          <option value="boolean">Yes / No</option><option value="number">Number</option><option value="choice">Single choice</option><option value="text">Short text</option>
                        </select>
                      </label>
                      <label className="screening-editor-label">
                        <span>{question.type === 'number' ? 'Preferred minimum' : 'Preferred answer'} <span className="font-normal text-slate-500">(optional)</span></span>
                        {question.type === 'boolean'
                          ? <select className={field} value={question.preferred || ''} onChange={event => update(question.id, { preferred: event.target.value })}><option value="">Any answer</option><option>Yes</option><option>No</option></select>
                          : <input className={field} type={question.type === 'number' ? 'number' : 'text'} min={0} step="any" maxLength={250} placeholder={question.type === 'number' ? 'Enter a minimum' : 'Enter a preferred answer'} value={question.preferred || ''} onChange={event => update(question.id, { preferred: event.target.value })} />}
                      </label>
                      {question.type === 'choice' && <label className="screening-editor-label sm:col-span-2"><span>Options <span className="font-normal text-slate-500">(at least two, one per line)</span></span>
                        <textarea className={field} required rows={3} maxLength={1200} value={question.options?.join('\n') || ''} onChange={event => {
                          const options = event.target.value.split('\n');
                          const valid = new Set(options.map(option => option.trim()).filter(Boolean)).size >= 2;
                          event.target.setCustomValidity(valid ? '' : 'Enter at least two distinct options.');
                          update(question.id, { options });
                        }} />
                      </label>}
                      <label className="screening-editor-required flex items-center justify-between gap-4 rounded-lg bg-slate-50 px-3 py-2.5 text-sm font-medium text-slate-800 sm:col-span-2">
                        <span>Require an answer to submit</span>
                        <input className="size-4 shrink-0 accent-blue-600" type="checkbox" checked={question.required} onChange={event => update(question.id, { required: event.target.checked })} />
                      </label>
                    </div>
                  </fieldset>
                ))}
              </div>
          </section>
        </div>
        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-white px-4 py-4 sm:px-7">
          <button type="button" className="inline-flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-100" onClick={onClose}><ArrowLeft size={16} aria-hidden="true" /> Back to preview</button>
          <button type="submit" className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-800">{questions.length ? action : 'Skip and ' + action.toLowerCase()} <ArrowRight size={16} aria-hidden="true" /></button>
        </footer>
      </form>
    </dialog>
  );
}
