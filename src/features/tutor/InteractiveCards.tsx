"use client";
import { useState } from "react";
import { CheckCircle, WarningCircle } from "@phosphor-icons/react";
import type { PredictCard, ProbeCard, VivaCard } from "@/types/tutor";

export function ProbeCardWidget({
  card,
  busy,
  onSubmit,
}: {
  card: ProbeCard;
  busy: boolean;
  onSubmit: (selectedIndex: number, reasoning: string) => void;
}) {
  const [selected, setSelected] = useState<number>(card.submitted?.selectedIndex ?? -1);
  const [why, setWhy] = useState(card.submitted?.reasoning ?? "");
  const done = Boolean(card.submitted);

  return (
    <div className="mt-2 rounded-2xl border border-border-strong/40 bg-surface p-3.5 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="rounded-full bg-[var(--domain-notes-tint)] px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-[var(--domain-notes-text)]">
          Diagnostic Probe · {card.conceptLabel}
        </span>
        {done && (
          <span className="num text-xs font-extrabold text-fg">{card.submitted!.score}%</span>
        )}
      </div>

      <p className="text-xs font-bold text-fg leading-relaxed">{card.question}</p>

      <div className="grid gap-1.5">
        {card.options.map((opt, idx) => {
          const isPicked = selected === idx;
          const isRight = done && idx === card.correctIndex;
          const isWrongPicked = done && isPicked && idx !== card.correctIndex;
          return (
            <button
              key={idx}
              type="button"
              disabled={done || busy}
              onClick={() => setSelected(idx)}
              className={`rounded-xl border px-3 py-2 text-left text-xs font-semibold transition ${
                isRight
                  ? "border-[var(--domain-notes-text)] bg-[var(--domain-notes-tint)] text-fg"
                  : isWrongPicked
                    ? "border-[var(--danger)] bg-[var(--danger)]/10 text-fg"
                    : isPicked
                      ? "border-border-strong bg-soft text-fg"
                      : "border-line/60 bg-surface-2/60 text-fg hover:border-border-strong"
              }`}
            >
              {opt}
            </button>
          );
        })}
      </div>

      {!done ? (
        <div className="space-y-2 pt-1">
          <label className="block text-[11px] font-bold text-muted">
            Explain your reasoning (Why is this true?):
          </label>
          <textarea
            rows={2}
            value={why}
            onChange={(e) => setWhy(e.target.value)}
            placeholder="Because..."
            className="w-full rounded-xl border border-line bg-surface-2 px-3 py-2 text-xs text-fg outline-none focus-visible:ring-2 focus-visible:ring-focus"
          />
          <button
            type="button"
            disabled={busy || selected < 0 || why.trim().length < 4}
            onClick={() => onSubmit(selected, why.trim())}
            className="btn btn-lime btn-sm"
          >
            {busy ? "Evaluating…" : "Submit Diagnosis"}
          </button>
        </div>
      ) : (
        <div className="rounded-xl bg-surface-2 p-2.5 text-xs space-y-1">
          <p className="font-semibold text-fg">{card.submitted!.feedback}</p>
          {card.submitted!.detectedMisconception && (
            <p className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--warning-text)]">
              <WarningCircle size={13} /> Detected gap: {card.submitted!.detectedMisconception}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function PredictCardWidget({
  card,
  busy,
  onSubmitPrediction,
  onCompleteCheck,
}: {
  card: PredictCard;
  busy: boolean;
  onSubmitPrediction: (prediction: string) => void;
  onCompleteCheck: () => void;
}) {
  const [prediction, setPrediction] = useState(card.submitted?.prediction ?? "");
  const [checkAnswer, setCheckAnswer] = useState("");
  const submitted = card.submitted;

  return (
    <div className="mt-2 rounded-2xl border border-border-strong/40 bg-surface p-3.5 space-y-2.5">
      <span className="inline-block rounded-full bg-[var(--domain-quests-tint)] px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-fg">
        Predict → Explain → Check · {card.conceptLabel}
      </span>
      <p className="text-xs font-bold text-fg leading-relaxed">{card.prompt}</p>
      {card.codeSnippet && (
        <pre className="overflow-x-auto rounded-xl bg-ink p-3 font-mono text-[11px] text-paper">
          {card.codeSnippet}
        </pre>
      )}

      {!submitted ? (
        <div className="space-y-2">
          <textarea
            rows={2}
            value={prediction}
            onChange={(e) => setPrediction(e.target.value)}
            placeholder="Write your prediction before revealing the explanation..."
            className="w-full rounded-xl border border-line bg-surface-2 px-3 py-2 text-xs text-fg outline-none focus-visible:ring-2 focus-visible:ring-focus"
          />
          <button
            type="button"
            disabled={busy || prediction.trim().length < 3}
            onClick={() => onSubmitPrediction(prediction.trim())}
            className="btn btn-lime btn-sm"
          >
            {busy ? "Checking…" : "Submit Prediction & Reveal"}
          </button>
        </div>
      ) : (
        <div className="space-y-2.5 rounded-xl bg-surface-2 p-3 text-xs">
          <p className="font-semibold text-fg leading-relaxed">{submitted.explanation}</p>
          {submitted.lineMapping && submitted.lineMapping.length > 0 && (
            <div className="space-y-1 rounded-xl border border-line/50 bg-surface p-2">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted">Code-to-Theory Mapping</p>
              {submitted.lineMapping.map((m, i) => (
                <div key={i} className="grid grid-cols-1 sm:grid-cols-2 gap-1 border-t border-line/30 pt-1 text-[11px]">
                  <code className="font-mono text-fg">{m.line}</code>
                  <span className="text-muted">{m.meaning}</span>
                </div>
              ))}
            </div>
          )}
          <div className="border-t border-line/40 pt-2 space-y-1.5">
            <p className="font-bold text-fg">Micro-Check: {submitted.checkQuestion}</p>
            {!submitted.checkPassed ? (
              <div className="flex gap-2">
                <input
                  value={checkAnswer}
                  onChange={(e) => setCheckAnswer(e.target.value)}
                  placeholder="Your 1-sentence check answer..."
                  className="flex-1 rounded-full border border-line bg-surface px-3 py-1.5 text-xs text-fg outline-none focus-visible:ring-2 focus-visible:ring-focus"
                />
                <button
                  type="button"
                  disabled={busy || checkAnswer.trim().length < 2}
                  onClick={onCompleteCheck}
                  className="btn btn-lime btn-sm"
                >
                  Advance Step
                </button>
              </div>
            ) : (
              <p className="inline-flex items-center gap-1 font-bold text-[var(--domain-notes-text)]">
                <CheckCircle size={14} weight="fill" /> Step completed!
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function VivaCardWidget({
  card,
  busy,
  onSubmit,
}: {
  card: VivaCard;
  busy: boolean;
  onSubmit: (answer: string) => void;
}) {
  const [answer, setAnswer] = useState(card.submitted?.answer ?? "");
  const done = Boolean(card.submitted);

  return (
    <div className="mt-2 rounded-2xl border border-border-strong/40 bg-surface p-3.5 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="rounded-full bg-[var(--domain-play-tint)] px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-fg">
          Viva Examiner · {card.conceptLabel}
        </span>
        {done && <span className="num text-xs font-extrabold">{card.submitted!.score}%</span>}
      </div>
      <p className="text-xs font-bold text-fg leading-relaxed">{card.question}</p>
      {!done ? (
        <div className="space-y-2">
          <textarea
            rows={3}
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
            placeholder="Answer from memory (blind recall)..."
            className="w-full rounded-xl border border-line bg-surface-2 px-3 py-2 text-xs text-fg outline-none focus-visible:ring-2 focus-visible:ring-focus"
          />
          <button
            type="button"
            disabled={busy || answer.trim().length < 4}
            onClick={() => onSubmit(answer.trim())}
            className="btn btn-lime btn-sm"
          >
            {busy ? "Grading…" : "Submit Viva Answer"}
          </button>
        </div>
      ) : (
        <div className="rounded-xl bg-surface-2 p-2.5 text-xs space-y-1">
          <p className="font-semibold text-fg">{card.submitted!.feedback}</p>
          {card.submitted!.addedToBank && (
            <p className="text-[11px] font-bold text-[var(--warning-text)]">
              Scored under 75% — added to Spaced-Repetition Question Bank.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
