"use client";
import { useEffect, useState } from "react";
import { Modal } from "@/components/ui/modal";
import { testOllamaConnection } from "@/lib/localAi";
import { loadLlmRouterConfig, saveLlmRouterConfig } from "@/lib/llm-router";
import { getPuterStatus, PUTER_MODELS, signInPuter, type PuterStatus } from "@/lib/puterAi";
import type { ByokProvider, LlmRouterConfig } from "@/types/tutor";

const PROVIDERS: { id: ByokProvider; label: string }[] = [
  { id: "studyquest", label: "StudyQuest Default (Built-in)" },
  { id: "puter", label: "Puter Cloud AI (Free)" },
  { id: "google", label: "Google AI Studio (Gemini)" },
  { id: "openrouter", label: "OpenRouter" },
  { id: "groq", label: "Groq" },
  { id: "ollama", label: "Ollama (Local)" },
];

export function ByokSettingsModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [cfg, setCfg] = useState<LlmRouterConfig>(() => loadLlmRouterConfig());
  const [puterStatus, setPuterStatus] = useState<PuterStatus>({ signedIn: false });
  const [ollamaInfo, setOllamaInfo] = useState<{ ok: boolean; models: string[]; error?: string }>({ ok: false, models: [] });

  useEffect(() => {
    if (!open) return;
    void getPuterStatus().then(setPuterStatus);
    void testOllamaConnection(cfg.ollamaUrl).then(setOllamaInfo);
  }, [open, cfg.ollamaUrl]);

  const save = () => {
    saveLlmRouterConfig(cfg);
    onClose();
  };

  const renderSlot = (label: string, slotKey: "strong" | "fast" | "fallback") => (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-center">
      <span className="text-xs font-bold text-fg">{label}</span>
      <select
        value={cfg[slotKey].provider}
        onChange={(e) =>
          setCfg({ ...cfg, [slotKey]: { ...cfg[slotKey], provider: e.target.value as ByokProvider } })
        }
        className="rounded-full border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-fg"
      >
        {PROVIDERS.map((p) => (
          <option key={p.id} value={p.id}>{p.label}</option>
        ))}
      </select>
      {cfg[slotKey].provider === "ollama" && ollamaInfo.models.length > 0 ? (
        <select
          value={cfg[slotKey].model}
          onChange={(e) =>
            setCfg({ ...cfg, [slotKey]: { ...cfg[slotKey], model: e.target.value } })
          }
          aria-label={`${label} Ollama model`}
          className="rounded-full border border-line bg-surface px-3 py-1.5 font-mono text-xs text-fg"
        >
          {ollamaInfo.models.map((m) => (
            <option key={m} value={m}>{m}</option>
          ))}
          {!ollamaInfo.models.includes(cfg[slotKey].model) && cfg[slotKey].model && (
            <option value={cfg[slotKey].model}>{cfg[slotKey].model}</option>
          )}
        </select>
      ) : (
        <input
          value={cfg[slotKey].model}
          onChange={(e) =>
            setCfg({ ...cfg, [slotKey]: { ...cfg[slotKey], model: e.target.value } })
          }
          placeholder="Model ID"
          className="rounded-full border border-line bg-surface px-3 py-1.5 font-mono text-xs text-fg"
        />
      )}
    </div>
  );

  return (
    <Modal open={open} onClose={onClose} title="BYOK Model Router & Rate-Limit Fallback">
      <div className="space-y-4">
        <p className="text-xs text-muted">
          Configure <strong>strong</strong> (Teach/Solve/Exam), <strong>fast</strong> (Probe/Analysis), and automatic{" "}
          <strong>429/503 fallback</strong>. Keys stay in your browser localStorage.
        </p>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line/60 bg-surface-2/60 p-3 text-xs">
          <div>
            <p className="font-bold text-fg">Puter Cloud AI ({PUTER_MODELS.map((m) => m.id).join(", ")})</p>
            <p className="text-[11px] text-muted">
              {puterStatus.signedIn ? `Signed in as @${puterStatus.username ?? "puter"}` : "Sign in to use free Puter Cloud models (GPT-4o mini, Gemini, Claude, DeepSeek)."}
            </p>
          </div>
          {!puterStatus.signedIn && (
            <button
              type="button"
              onClick={() => void signInPuter().then(setPuterStatus)}
              className="btn btn-sm bg-surface"
            >
              Sign in to Puter
            </button>
          )}
        </div>

        <div className="space-y-2.5 rounded-2xl border border-line/60 bg-surface-2/60 p-3">
          {renderSlot("Strong Tier", "strong")}
          {renderSlot("Fast Tier", "fast")}
          {renderSlot("Fallback (429/503)", "fallback")}
        </div>

        <div className="grid gap-2">
          <label className="text-xs font-bold text-fg">
            Google AI Studio Key
            <input
              type="password"
              value={cfg.keys.google}
              onChange={(e) => setCfg({ ...cfg, keys: { ...cfg.keys, google: e.target.value } })}
              placeholder="AIza..."
              className="mt-1 w-full rounded-full border border-line bg-surface px-3 py-1.5 font-mono text-xs"
            />
          </label>
          <label className="text-xs font-bold text-fg">
            OpenRouter Key
            <input
              type="password"
              value={cfg.keys.openrouter}
              onChange={(e) => setCfg({ ...cfg, keys: { ...cfg.keys, openrouter: e.target.value } })}
              placeholder="sk-or-..."
              className="mt-1 w-full rounded-full border border-line bg-surface px-3 py-1.5 font-mono text-xs"
            />
          </label>
          <label className="text-xs font-bold text-fg">
            Groq Key
            <input
              type="password"
              value={cfg.keys.groq}
              onChange={(e) => setCfg({ ...cfg, keys: { ...cfg.keys, groq: e.target.value } })}
              placeholder="gsk_..."
              className="mt-1 w-full rounded-full border border-line bg-surface px-3 py-1.5 font-mono text-xs"
            />
          </label>
          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs font-bold text-fg">
              <span>Ollama URL</span>
              <span className={`text-[11px] font-bold ${ollamaInfo.ok ? "text-[var(--success-text)]" : "text-muted"}`}>
                {ollamaInfo.ok ? `Connected · ${ollamaInfo.models.length} local models` : (ollamaInfo.error || "Offline")}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <input
                value={cfg.ollamaUrl}
                onChange={(e) => setCfg({ ...cfg, ollamaUrl: e.target.value })}
                className="min-w-0 flex-1 rounded-full border border-line bg-surface px-3 py-1.5 font-mono text-xs"
              />
              <button
                type="button"
                onClick={() => void testOllamaConnection(cfg.ollamaUrl).then(setOllamaInfo)}
                className="btn btn-sm bg-surface text-xs shrink-0"
              >
                Test
              </button>
            </div>
          </div>
        </div>

        <button type="button" onClick={save} className="btn btn-lime w-full">
          Save Router Config
        </button>
      </div>
    </Modal>
  );
}
