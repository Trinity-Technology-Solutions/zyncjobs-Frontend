import { useEffect, useRef, useState } from 'react';
import { ArrowRight, MessageSquare, Loader2, X } from 'lucide-react';
import './ScreeningDrawer.css';

export type ScreeningQuestion = {
  id: string;
  prompt: string;
  type: 'boolean' | 'number' | 'choice' | 'text';
  required: boolean;
  options?: string[];
  preferred?: string;
};
export type ScreeningAnswers = Record<string, string>;

export function ScreeningDrawer({ title, questions, busy, error, onClose, onSubmit }: {
  title: string;
  questions: ScreeningQuestion[];
  busy: boolean;
  error: string;
  onClose: () => void;
  onSubmit: (answers: ScreeningAnswers) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [answers, setAnswers] = useState<ScreeningAnswers>({});
  useEffect(() => { dialog.current?.showModal(); }, []);

  const canSubmit = questions.every(question => !question.required || answers[question.id]?.trim());
  return (
    <dialog ref={dialog} aria-label="Complete your application"
      onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}
      className="screening-apply-drawer fixed inset-y-0 left-auto right-0 m-0 h-dvh max-h-none w-full max-w-lg overflow-hidden bg-white p-0 shadow-2xl sm:rounded-l-2xl">
      <form className="flex h-full flex-col" onSubmit={event => { event.preventDefault(); if (!busy && canSubmit) onSubmit(answers); }}>
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-100 px-5 py-3 sm:px-6">
          <p className="min-w-0 break-words text-sm font-semibold text-slate-900">{title}</p>
          <button type="button" autoFocus aria-label="Close application panel" disabled={busy} onClick={onClose} className="grid size-10 shrink-0 place-items-center rounded-lg text-slate-600 hover:bg-slate-100"><X size={20} /></button>
        </header>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-6 sm:px-6">
          <div className="flex items-start gap-2.5">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-blue-100 text-blue-800"><MessageSquare size={17} aria-hidden="true" /></span>
            <p className="max-w-sm rounded-2xl rounded-tl-sm bg-blue-50 px-4 py-3 text-sm leading-relaxed text-slate-800">Thanks for your interest! Answer the recruiter?s questions below to complete your application.</p>
          </div>
          {questions.map(question => {
            const options = question.type === 'boolean' ? ['Yes', 'No'] : question.options || [];
            const value = answers[question.id] || '';
            const id = 'answer-' + question.id;
            const update = (answer: string) => setAnswers(previous => ({ ...previous, [question.id]: answer }));
            return (
              <fieldset key={question.id} aria-labelledby={id + '-label'} disabled={busy} className="min-w-0">
                <div id={id + '-label'} className="w-fit max-w-full whitespace-normal break-words rounded-2xl rounded-tl-sm bg-slate-100 px-4 py-3 text-sm font-medium text-slate-950">
                  {question.prompt}
                  {!question.required && <span className="ml-2 text-xs font-normal text-slate-600">(optional)</span>}
                </div>
                {options.length > 0 ? (
                  <div className={question.type === 'boolean' ? 'mt-3 grid grid-cols-2 gap-2' : 'mt-3 grid gap-2'}>
                    {options.map(option => (
                      <label key={option} className={`flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2.5 text-sm transition-colors hover:border-blue-300 ${value === option ? 'border-blue-500 bg-blue-50 font-medium text-blue-900' : 'border-slate-200 text-slate-700'}`}>
                        <input type="radio" name={id} value={option} required={question.required} checked={value === option} onChange={() => update(option)} className="size-4 shrink-0 accent-blue-600" />
                        <span className="min-w-0 break-words">{option}</span>
                      </label>
                    ))}
                    {!question.required && value && <button type="button" className="justify-self-start text-xs font-semibold text-blue-700 underline" onClick={() => update('')}>Clear answer</button>}
                  </div>
                ) : (
                  <input id={id} aria-labelledby={id + '-label'} value={value} required={question.required} onChange={event => update(event.target.value)}
                    type={question.type === 'number' ? 'number' : 'text'} min={0} step="any" maxLength={1000}
                    pattern={question.required && question.type === 'text' ? '.*\\S.*' : undefined}
                    placeholder={question.type === 'number' ? 'Enter a number' : 'Enter your answer'}
                    className="mt-3 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100" />
                )}
              </fieldset>
            );
          })}
        </div>
        {error && <p role="alert" className="border-t border-red-100 bg-red-50 px-6 py-3 text-sm text-red-800">{error}</p>}
        <footer className="shrink-0 border-t border-slate-200 bg-white p-5 sm:px-6">
          <button type="submit" disabled={busy || !canSubmit} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 py-3 text-sm font-semibold text-white hover:bg-blue-800 disabled:bg-slate-200 disabled:text-slate-600">
            {busy ? <Loader2 size={17} className="motion-safe:animate-spin" aria-hidden="true" /> : null}
            {busy ? 'Submitting...' : 'Submit application'}
            {!busy && <ArrowRight size={16} aria-hidden="true" />}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
