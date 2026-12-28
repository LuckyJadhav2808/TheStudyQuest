"use client";
import { useEffect, useRef, useState } from "react";
import { NotePencil, Microphone, PaperPlaneTilt, Plus, SpeakerHigh, Trash } from "@phosphor-icons/react";
import { Panels } from "@/components/shell/Panels";
import { BentoCard } from "@/components/shell/BentoCard";
import { useUI } from "@/components/shell/ui-store";
import { EmptyState, HeroCard } from "@/components/ui/design-primitives";
import { PageFrame } from "@/components/ui/misc";
import { Select } from "@/components/ui/fields";
import { chatRepo, notesRepo } from "@/core/repos";
import { emit } from "@/core/events";
import type { ChatMessage, ChatThread } from "@/core/types";
import { PERSONAS, getPersona } from "@/content/personas";
import { deleteWithUndo, useRows } from "@/features/shared/hooks";
import { extractAutoTitle } from "@/features/notes/noteActions";
import { strobiSay } from "@/features/strobi/toast";
import { AiError, getLastAiEngine, streamAI, type AiContextMode } from "@/lib/aiClient";
import { MarkdownView } from "@/lib/MarkdownView";

const CHAT_PROMPTS = [
  "Summarize my notes",
  "What is cloud computing?",
  "Explain deadlocks in easy language",
  "Quiz me on my next topic",
  "Solve x^2 - 5x + 6 = 0",
  "Make a quick study plan",
];

interface SpeechRec { lang: string; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onend: (() => void) | null; start: () => void; stop: () => void }
type RecCtor = new () => SpeechRec;

export function ChatPage() {
  const threads = useRows(chatRepo) ?? [];
  const [id, setId] = useState<string | null>(null);
  const [persona, setPersona] = useState("sage");
  const [contextMode, setContextMode] = useState<AiContextMode>("open");
  const [lastEngine, setLastEngine] = useState("");
  const [input, setInput] = useState("");
  const [live, setLive] = useState<string | null>(null);
  const [err, setErr] = useState<AiError | null>(null);
  const [listening, setListening] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const abort = useRef<AbortController | null>(null);
  const cur = threads.find((t) => t.id === id) ?? null;
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [cur?.messages.length, live]);

  async function send(text: string) {
    if (!text.trim() || live !== null) return;
    setErr(null); setInput("");
    let t: ChatThread = cur ?? (await chatRepo.add({ title: text.slice(0, 40), persona, messages: [] }));
    setId(t.id);
    const msgs: ChatMessage[] = [...t.messages, { role: "user", content: text, at: Date.now() }];
    await chatRepo.update(t.id, { messages: msgs });
    setLive("");
    abort.current = new AbortController();
    try {
      const full = await streamAI(msgs.map(({ role, content }) => ({ role, content })), {
        system: getPersona(t.persona).system,
        contextMode,
        includeRefs: contextMode !== "open",
        signal: abort.current.signal,
        onChunk: setLive,
      });
      setLastEngine(getLastAiEngine());
      await chatRepo.update(t.id, { messages: [...msgs, { role: "assistant", content: full, at: Date.now() }] });
    } catch (e) { if (e instanceof AiError) setErr(e); else if (!(e instanceof DOMException)) setErr(new AiError("failed", "Something went wrong.")); }
    setLive(null);
  }
  const voice = () => {
    const w = window as unknown as { SpeechRecognition?: RecCtor; webkitSpeechRecognition?: RecCtor };
    const R = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!R) return setErr(new AiError("failed", "Voice input is not supported in this browser."));
    const r = new R(); r.lang = "en-US";
    r.onresult = (e) => setInput((v) => (v + " " + e.results[0][0].transcript).trim());
    r.onend = () => setListening(false);
    r.start(); setListening(true);
  };
  const speak = (t: string) => { window.speechSynthesis?.cancel(); window.speechSynthesis?.speak(new SpeechSynthesisUtterance(t.replace(/[#*`$]/g, ""))); };
  const list = (
    <BentoCard
      title="Threads"
      action={<button className="btn btn-sm btn-icon" aria-label="New chat" onClick={() => { setId(null); setErr(null); }}><Plus size={16} weight="bold" /></button>}
      className="h-full"
      bodyClassName="gap-2"
    >
      <Select value={persona} onChange={setPersona} options={PERSONAS.map((p) => ({ value: p.id, label: p.name }))} />
      <p className="text-[13px] text-muted">{getPersona(persona).blurb}</p>
      <div className="scroll-thin min-h-0 flex-1 space-y-1">
        {threads.sort((a, b) => b.updatedAt - a.updatedAt).map((t) => <div key={t.id} className={`flex items-center rounded-full ${t.id === id ? "bg-primary text-on-primary" : "hover:bg-soft"}`}><button className="min-h-10 flex-1 truncate px-3 text-left text-sm font-bold" onClick={() => { setId(t.id); setPersona(t.persona); }}>{t.title}</button><button className="px-2" aria-label="Delete thread" onClick={() => { if (id === t.id) setId(null); void deleteWithUndo(chatRepo, t.id, "thread"); }}><Trash size={14} /></button></div>)}
      </div>
    </BentoCard>
  );
  const chat = (
    <HeroCard tint="tools" hardShadow className="h-full" bodyClassName="gap-2">
      <div className="scroll-thin min-h-0 flex-1 space-y-3" aria-live="polite">
        {!cur && live === null && (
          <div className="flex flex-col gap-3">
            <EmptyState title="Ask me anything" hint={`Chatting as ${getPersona(persona).name}. Your threads stay on this device.`} mood="happy" ghostCount={2} ghostLabel="Prompt" />
            <div className="flex flex-wrap justify-center gap-1.5 px-2">
              {CHAT_PROMPTS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => void send(q)}
                  className="chip !min-h-[40px] sm:!min-h-8 bg-surface text-[13px] font-semibold hover:border-border-strong transition-colors"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        )}
        {[...(cur?.messages ?? []), ...(live !== null ? [{ role: "assistant" as const, content: live || "...", at: 0 }] : [])].map((m, i) => (
          <div
            key={i}
            onClick={(ev) => {
              const link = (ev.target as HTMLElement).closest("a");
              const href = link?.getAttribute("href") ?? "";
              if (href.startsWith("#peek-note-")) {
                ev.preventDefault();
                useUI.getState().set({ peek: { kind: "note", id: href.slice("#peek-note-".length) } });
              }
            }}
            className={`max-w-[92%] rounded-[24px] p-3.5 ${m.role === "user" ? "ml-auto bg-primary text-on-primary" : "bg-surface border border-line/30"}`}
          >
            {m.role === "user" ? <p className="whitespace-pre-wrap text-sm">{m.content}</p> : <MarkdownView source={m.content} className="!text-sm" />}
            {m.role === "assistant" && m.at > 0 && (
              <div className="mt-1.5 flex flex-wrap items-center gap-3">
                <button className="text-[13px] text-muted hover:text-fg" aria-label="Read aloud" onClick={() => speak(m.content)}>
                  <SpeakerHigh size={14} className="mr-1 inline" />Read aloud
                </button>
                <button
                  className="text-[13px] text-muted hover:text-fg"
                  aria-label="Save response as note"
                  onClick={async () => {
                    const title = extractAutoTitle(m.content, cur?.title || "AI Study Note");
                    const created = await notesRepo.add({ title, content: m.content, tags: ["ai"] });
                    emit("note.created", { title: created.title });
                    strobiSay(`Saved "${created.title}" to Notes`, "tip");
                  }}
                >
                  <NotePencil size={14} className="mr-1 inline" />Save to Notes
                </button>
              </div>
            )}
          </div>
        ))}
        {err && (
          <div className="tile border-[1.5px] border-border-strong bg-[var(--danger-tint)] text-[var(--danger-text)]" role="alert"><p className="font-bold">Chat hit a snag</p><p className="text-sm">{err.message}</p></div>
        )}
        <div ref={end} />
      </div>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void send(input); }}>
        <button
          type="button"
          onClick={() => setContextMode((m) => (m === "open" ? "notes" : "open"))}
          className={`chip shrink-0 !min-h-10 text-xs font-bold transition ${
            contextMode === "notes"
              ? "border-border-strong bg-[var(--domain-notes-tint)] text-[var(--domain-notes-text)]"
              : "bg-surface text-muted hover:text-fg"
          }`}
          title={lastEngine ? `Last engine: ${lastEngine}` : "Open AI uses full LLM knowledge. + Notes grounds answers in your saved notes."}
        >
          {contextMode === "notes" ? "+ Notes" : "Open AI"}
        </button>
        <button type="button" className={`btn btn-icon shrink-0 ${listening ? "bg-[var(--domain-quests-fill)]" : ""}`} aria-label="Voice input" onClick={voice}><Microphone size={20} /></button>
        <input className="input" aria-label="Message" placeholder="Type your question" value={input} onChange={(e) => setInput(e.target.value)} />
        {live !== null ? <button type="button" className="btn shrink-0" onClick={() => abort.current?.abort()}>Stop</button> : <button className="btn btn-lime btn-icon shrink-0" type="submit" aria-label="Send"><PaperPlaneTilt size={20} weight="fill" /></button>}
      </form>
    </HeroCard>
  );
  return (
    <PageFrame title="AI Chat" subtitle="Five tutors, streaming answers, math and code rendered properly.">
      <Panels className="lg:grid-cols-12" panels={[{ id: "t", label: "Threads", className: "lg:col-span-3", node: list }, { id: "c", label: "Chat", className: "lg:col-span-9", node: chat }]} />
    </PageFrame>
  );
}
