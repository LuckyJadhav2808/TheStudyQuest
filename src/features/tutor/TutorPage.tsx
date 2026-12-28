"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Brain,
  Check,
  CheckCircle,
  DownloadSimple,
  FilePlus,
  GearSix,
  GraduationCap,
  Lightning,
  NotePencil,
  PaperPlaneTilt,
  PencilSimple,
  Plus,
  Sparkle,
  StopCircle,
  Trash,
  UploadSimple,
  X,
} from "@phosphor-icons/react";
import { BentoCard } from "@/components/shell/BentoCard";
import { Panels } from "@/components/shell/Panels";
import { Modal } from "@/components/ui/modal";
import { Card, PageFrame, Segmented, Skeleton } from "@/components/ui/misc";
import { db } from "@/core/db";
import { flashcardsRepo, notesRepo } from "@/core/repos";
import { strobiSay } from "@/features/strobi/toast";
import { extractAutoTitle } from "@/features/notes/noteActions";
import { buildRevisionMarkdown, exportAnkiTsv, exportRevisionMarkdownFile } from "@/lib/exporters";
import { ingestFileToChunks, parseTextToChunks } from "@/lib/ingestion/parser";
import { retrieveWorkspaceContext } from "@/lib/ingestion/retriever";
import { computeRemoteEmbedding } from "@/lib/llm-router";
import { MarkdownView } from "@/lib/MarkdownView";
import {
  buildConceptGraphFromChunks,
  buildLessonPlanFromGraph,
  evaluatePredictResponse,
  evaluateProbeResponse,
  explainAttachedCode,
  generatePredictCard,
  generateProbeCards,
  generateQuizOrMimicExam,
  generateVivaCard,
  gradeVivaResponse,
  runDualLoopSolver,
  runTutorChatTurn,
} from "@/lib/tutor-engine";
import { computeNextSm2 } from "@/lib/tutor-math";
import { tutorStore } from "@/lib/tutor-store";
import { downloadBlob, uid } from "@/lib/utils";
import type {
  Citation,
  ConceptEdge,
  ConceptNode,
  KnowledgeChunk,
  MimicExamPaper,
  QuestionBankItem,
  QuestionFormat,
  SolverTraceResult,
  StudyWorkspace,
  TutorMessage,
  TutorSession,
  TutorStage,
} from "@/types/tutor";
import { ByokSettingsModal } from "./ByokSettingsModal";
import { PredictCardWidget, ProbeCardWidget, VivaCardWidget } from "./InteractiveCards";
import { LessonDagMap } from "./LessonDagMap";

type StudioTab = "tutor" | "map" | "solver" | "exam" | "bank";
const STAGES: TutorStage[] = ["FREE", "PROBE", "TEACH", "PRACTICE", "TEST"];
const STAGE_LABELS: Record<TutorStage, string> = {
  FREE: "Free AI",
  PROBE: "1. Probe (MCQ)",
  TEACH: "2. Teach",
  PRACTICE: "3. Practice",
  TEST: "4. Test",
  PLAN: "Plan",
};
const CODE_EXT_RE = /\.(txt|py|js|ts|tsx|jsx|java|cpp|c|cs|go|rs)$/i;

export function TutorWorkspace() {
  const [workspaces, setWorkspaces] = useState<StudyWorkspace[] | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [chunks, setChunks] = useState<KnowledgeChunk[]>([]);
  const [nodes, setNodes] = useState<ConceptNode[]>([]);
  const [edges, setEdges] = useState<ConceptEdge[]>([]);
  const [session, setSession] = useState<TutorSession | null>(null);
  const [bank, setBank] = useState<QuestionBankItem[]>([]);
  const [tab, setTab] = useState<StudioTab>("tutor");
  const [busy, setBusy] = useState(false);
  const [creatingWs, setCreatingWs] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newSubject, setNewSubject] = useState("");
  const [editingWsId, setEditingWsId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editSubject, setEditSubject] = useState("");
  const [byokOpen, setByokOpen] = useState(false);
  const [streamingReply, setStreamingReply] = useState("");
  const [activeCitation, setActiveCitation] = useState<Citation | null>(null);
  const [tutorContextMode, setTutorContextMode] = useState<"open" | "sources">("sources");
  const [lastProviderUsed, setLastProviderUsed] = useState<string>("");
  const abortRef = useRef<AbortController | null>(null);

  // Solver state
  const [solverPrompt, setSolverPrompt] = useState("");
  const [solverRes, setSolverRes] = useState<SolverTraceResult | null>(null);

  // Exam / Quiz state
  const [examMode, setExamMode] = useState<"custom" | "mimic">("custom");
  const [examTopic, setExamTopic] = useState("");
  const [examDiff, setExamDiff] = useState<"Easy" | "Exam" | "Viva">("Exam");
  const [examFormat, setExamFormat] = useState<QuestionFormat>("short_answer");
  const [pastPaperText, setPastPaperText] = useState("");
  const [examPaper, setExamPaper] = useState<MimicExamPaper | null>(null);
  const [examAnswers, setExamAnswers] = useState<Record<string, string>>({});

  // Bank review state
  const [reviewAnswer, setReviewAnswer] = useState("");
  const [noteStale, setNoteStale] = useState(false);
  const [chatPrompt, setChatPrompt] = useState("");

  // Load workspaces & handle ?noteId= deep-link from Notes
  useEffect(() => {
    const paramNoteId =
      typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("noteId") : null;

    void tutorStore.listWorkspaces().then(async (list) => {
      if (paramNoteId) {
        const existing = list.find((w) => w.sourceNoteId === paramNoteId);
        if (existing) {
          setWorkspaces(list);
          setActiveId(existing.id);
          return;
        }
        const linkedNote = await db.notes.get(paramNoteId);
        if (linkedNote && !linkedNote.deletedAt) {
          const ws: StudyWorkspace = {
            id: uid(),
            subject: linkedNote.tags[0] || "Notes",
            title: linkedNote.title || "Untitled Note",
            syllabusTopics: linkedNote.tags,
            sourceNoteId: linkedNote.id,
            createdAt: Date.now(),
            updatedAt: Date.now(),
          };
          await tutorStore.saveWorkspace(ws);
          const parsed = parseTextToChunks(ws.id, `${linkedNote.title || "Note"}.md`, linkedNote.content);
          await tutorStore.addChunks(parsed);
          if (parsed.length > 0) {
            await buildConceptGraphFromChunks(ws, parsed).catch(() => undefined);
          }
          setWorkspaces([ws, ...list]);
          setActiveId(ws.id);
          strobiSay(`Loaded "${ws.title}" into Active Tutor`, "tip");
          return;
        }
      }

      if (list.length === 0) {
        const seed: StudyWorkspace = {
          id: uid(),
          subject: "Computer Science",
          title: "Starter Study Workspace",
          syllabusTopics: ["Core Concepts", "Problem Solving"],
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        await tutorStore.saveWorkspace(seed);
        setWorkspaces([seed]);
        setActiveId(seed.id);
      } else {
        setWorkspaces(list);
        setActiveId(list[0].id);
      }
    }).catch(() => {
      const fallbackWs: StudyWorkspace = {
        id: uid(),
        subject: "Computer Science",
        title: "Starter Study Workspace",
        syllabusTopics: ["Core Concepts", "Problem Solving"],
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      setWorkspaces([fallbackWs]);
      setActiveId(fallbackWs.id);
    });
  }, []);

  const activeWs = useMemo(
    () => workspaces?.find((w) => w.id === activeId) ?? null,
    [workspaces, activeId]
  );

  // Hydrate active workspace data
  useEffect(() => {
    if (!activeId) return;
    let live = true;
    void Promise.all([
      tutorStore.getChunks(activeId),
      tutorStore.getGraph(activeId),
      tutorStore.getSession(activeId),
      tutorStore.listQuestionBank(activeId),
    ]).then(([ch, gr, sess, qb]) => {
      if (!live) return;
      setChunks(ch);
      setNodes(gr.nodes);
      setEdges(gr.edges);
      setSession(
        sess ?? {
          id: uid(),
          workspaceId: activeId,
          stage: "PROBE",
          lessonPlan: [],
          messages: [],
          updatedAt: Date.now(),
        }
      );
      setBank(qb);
    });
    return () => {
      live = false;
    };
  }, [activeId]);

  // Check if linked StudyQuest note has been edited since workspace was last indexed
  useEffect(() => {
    if (!activeWs?.sourceNoteId) {
      setNoteStale(false);
      return;
    }
    let live = true;
    void db.notes.get(activeWs.sourceNoteId).then((n) => {
      if (!live) return;
      setNoteStale(Boolean(n && !n.deletedAt && n.updatedAt > activeWs.updatedAt));
    });
    return () => {
      live = false;
    };
  }, [activeWs?.id, activeWs?.sourceNoteId, activeWs?.updatedAt]);

  const reindexLinkedNote = async () => {
    if (!activeWs?.sourceNoteId) return;
    setBusy(true);
    try {
      const n = await db.notes.get(activeWs.sourceNoteId);
      if (!n || n.deletedAt) return;
      const parsed = parseTextToChunks(activeWs.id, `${n.title || "Note"}.md`, n.content);
      await tutorStore.replaceChunks(activeWs.id, parsed);
      setChunks(parsed);
      const updatedWs = { ...activeWs, updatedAt: Date.now() };
      await tutorStore.saveWorkspace(updatedWs);
      setWorkspaces((prev) => (prev ?? []).map((w) => (w.id === updatedWs.id ? updatedWs : w)));
      setNoteStale(false);
      strobiSay(`Re-indexed ${parsed.length} chunks from "${n.title}"`, "tip");
    } finally {
      setBusy(false);
    }
  };

  const saveCheatSheetToNotes = async () => {
    if (!activeWs) return;
    const md = buildRevisionMarkdown(activeWs, nodes, session ?? undefined, bank);
    const created = await notesRepo.add({
      title: `${activeWs.title} — Tutor Cheat-Sheet`,
      content: md,
      tags: ["tutor", activeWs.subject.toLowerCase().replace(/[^a-z0-9]+/g, "-")].filter(Boolean),
    });
    strobiSay("Saved cheat-sheet to StudyQuest Notes", "tip", {
      action: { label: "Open Note", onClick: () => window.location.assign(`/notes?id=${encodeURIComponent(created.id)}`) },
    });
  };

  const persistSession = async (next: TutorSession) => {
    setSession(next);
    await tutorStore.saveSession(next);
  };

  const refreshGraphAndBank = async (wsId: string) => {
    const [gr, qb] = await Promise.all([tutorStore.getGraph(wsId), tutorStore.listQuestionBank(wsId)]);
    setNodes(gr.nodes);
    setEdges(gr.edges);
    setBank(qb);
  };

  const createWorkspace = async () => {
    if (!newTitle.trim()) return;
    const ws: StudyWorkspace = {
      id: uid(),
      subject: newSubject.trim() || "General",
      title: newTitle.trim(),
      syllabusTopics: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await tutorStore.saveWorkspace(ws);
    setWorkspaces((prev) => [ws, ...(prev ?? [])]);
    setActiveId(ws.id);
    setCreatingWs(false);
    setNewTitle("");
    setNewSubject("");
  };

  const saveEditedWorkspace = async (ws: StudyWorkspace) => {
    const title = editTitle.trim();
    if (!title) return;
    const updated: StudyWorkspace = {
      ...ws,
      title,
      subject: editSubject.trim() || "General",
      updatedAt: Date.now(),
    };
    await tutorStore.saveWorkspace(updated);
    setWorkspaces((prev) => (prev ?? []).map((w) => (w.id === updated.id ? updated : w)));
    setEditingWsId(null);
    strobiSay(`Updated "${title}"`, "tip");
  };

  const deleteWorkspaceById = async (ws: StudyWorkspace) => {
    await tutorStore.deleteWorkspace(ws.id);
    const remaining = (workspaces ?? []).filter((x) => x.id !== ws.id);
    if (remaining.length === 0) {
      const starter: StudyWorkspace = {
        id: uid(),
        subject: "General",
        title: "Starter Study Workspace",
        syllabusTopics: [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      await tutorStore.saveWorkspace(starter);
      setWorkspaces([starter]);
      setActiveId(starter.id);
    } else {
      setWorkspaces(remaining);
      if (activeId === ws.id) setActiveId(remaining[0].id);
    }
    if (editingWsId === ws.id) setEditingWsId(null);
    strobiSay(`Deleted "${ws.title}"`, "tip");
  };

  const handleUploadSources = async (fileList: FileList) => {
    if (!activeWs || fileList.length === 0) return;
    setBusy(true);
    try {
      let merged = [...chunks];
      const names: string[] = [];
      for (const file of Array.from(fileList)) {
        const { chunks: parsed } = await ingestFileToChunks(activeWs.id, file);
        await tutorStore.addChunks(parsed);
        merged = [...merged, ...parsed];
        names.push(file.name);
      }
      setChunks(merged);
      const { nodes: gNodes, edges: gEdges } = await buildConceptGraphFromChunks(activeWs, merged);
      setNodes(gNodes);
      setEdges(gEdges);
      strobiSay(`Added ${names.join(", ")}`, "tip");

      // Non-blocking background pass to compute semantic embeddings (e.g. Ollama nomic-embed-text)
      void (async () => {
        const targets = merged.filter((c) => !c.embedding?.length).slice(0, 24);
        if (targets.length === 0) return;
        const firstVec = await computeRemoteEmbedding(targets[0].content);
        if (!firstVec) return; // Skip remaining if embedding endpoint is offline
        const updated: KnowledgeChunk[] = [{ ...targets[0], embedding: firstVec }];
        for (const chunk of targets.slice(1)) {
          const vec = await computeRemoteEmbedding(chunk.content);
          if (!vec) break;
          updated.push({ ...chunk, embedding: vec });
        }
        await tutorStore.addChunks(updated);
        const byId = new Map(updated.map((u) => [u.id, u]));
        setChunks((prev) => prev.map((c) => byId.get(c.id) ?? c));
      })();
    } catch (e) {
      strobiSay(e instanceof Error ? e.message : "Failed to parse file", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSource = async (sourceFileName: string) => {
    if (!activeWs) return;
    setBusy(true);
    try {
      await tutorStore.deleteSourceFile(activeWs.id, sourceFileName);
      const remaining = chunks.filter((c) => c.sourceFileName !== sourceFileName);
      setChunks(remaining);
      if (remaining.length > 0) {
        const { nodes: gNodes, edges: gEdges } = await buildConceptGraphFromChunks(activeWs, remaining);
        setNodes(gNodes);
        setEdges(gEdges);
      } else {
        await tutorStore.saveGraph(activeWs.id, [], []);
        setNodes([]);
        setEdges([]);
      }
      strobiSay(`Removed ${sourceFileName}`, "tip");
    } finally {
      setBusy(false);
    }
  };

  const uploadedFiles = useMemo(() => {
    const map = new Map<string, { name: string; count: number; isCode: boolean }>();
    for (const c of chunks) {
      const prev = map.get(c.sourceFileName);
      if (prev) prev.count += 1;
      else map.set(c.sourceFileName, { name: c.sourceFileName, count: 1, isCode: CODE_EXT_RE.test(c.sourceFileName) });
    }
    return Array.from(map.values());
  }, [chunks]);

  const importFromStudyQuestNotes = async () => {
    if (!activeWs) return;
    setBusy(true);
    try {
      const notes = await db.notes.filter((n) => !n.deletedAt && Boolean(n.content?.trim())).toArray();
      if (notes.length === 0) {
        strobiSay("No StudyQuest notes found to import.", "warning");
        return;
      }
      const imported = notes
        .slice(0, 8)
        .flatMap((n) => parseTextToChunks(activeWs.id, `${n.title || "Note"}.md`, n.content));
      await tutorStore.addChunks(imported);
      const allChunks = [...chunks, ...imported];
      setChunks(allChunks);
      const { nodes: gNodes, edges: gEdges } = await buildConceptGraphFromChunks(activeWs, allChunks);
      setNodes(gNodes);
      setEdges(gEdges);
      strobiSay(`Imported ${notes.slice(0, 8).length} notes (${imported.length} chunks)`, "tip");
    } finally {
      setBusy(false);
    }
  };

  const startProbeStage = async () => {
    if (!activeWs || !session) return;
    setBusy(true);
    try {
      let curNodes = nodes;
      if (curNodes.length === 0 && chunks.length > 0) {
        const built = await buildConceptGraphFromChunks(activeWs, chunks);
        curNodes = built.nodes;
        setNodes(built.nodes);
        setEdges(built.edges);
      }
      const fallbackNodes: ConceptNode[] =
        curNodes.length > 0
          ? curNodes
          : [
              {
                id: `${activeWs.id}:core`,
                workspaceId: activeWs.id,
                label: activeWs.title,
                summary: activeWs.subject,
                masteryScore: 25,
                status: "probing",
                misconceptions: [],
                lastReviewedAt: null,
              },
            ];
      if (curNodes.length === 0) {
        await tutorStore.saveGraph(activeWs.id, fallbackNodes, []);
        setNodes(fallbackNodes);
      }
      const probes = await generateProbeCards(activeWs, fallbackNodes, chunks);
      const newMsgs: TutorMessage[] = probes.map((p) => ({
        id: uid(),
        role: "assistant",
        content: `Diagnosing **${p.conceptLabel}** — pick the best option and explain *why*:`,
        timestamp: Date.now(),
        interactiveCard: p,
      }));
      await persistSession({
        ...session,
        stage: "PROBE",
        messages: [...session.messages, ...newMsgs],
      });
    } finally {
      setBusy(false);
    }
  };

  const advanceToPlan = async () => {
    if (!activeWs || !session) return;
    const plan = buildLessonPlanFromGraph(nodes, edges);
    const msg: TutorMessage = {
      id: uid(),
      role: "assistant",
      content: `Generated a **${plan.length}-step Dependency Lesson Map** starting from your weakest prerequisites. Review it in the **Lesson Map** tab or start **Teach** now.`,
      timestamp: Date.now(),
    };
    await persistSession({
      ...session,
      stage: "PLAN",
      lessonPlan: plan,
      messages: [...session.messages, msg],
    });
    setTab("map");
  };

  const startTeachStep = async (conceptId?: string) => {
    if (!activeWs || !session) return;
    setBusy(true);
    try {
      const plan =
        session.lessonPlan.length > 0 ? session.lessonPlan : buildLessonPlanFromGraph(nodes, edges);
      const target =
        (conceptId ? plan.find((s) => s.conceptId === conceptId) : undefined) ??
        plan.find((s) => s.status !== "completed") ??
        plan[0];
      if (!target) {
        strobiSay("Add a source or run Probe first.", "warning");
        return;
      }
      const { card, citations } = await generatePredictCard(activeWs, target, chunks);
      const msg: TutorMessage = {
        id: uid(),
        role: "assistant",
        content: `**Predict → Explain → Check** for **${target.title}**:`,
        timestamp: Date.now(),
        interactiveCard: card,
        citations,
      };
      setTab("tutor");
      await persistSession({
        ...session,
        stage: "TEACH",
        lessonPlan: plan.map((s) =>
          s.stepId === target.stepId ? { ...s, status: "active" } : s
        ),
        messages: [...session.messages, msg],
      });
    } finally {
      setBusy(false);
    }
  };

  const switchStageMode = async (nextStage: TutorStage) => {
    if (!activeWs || !session) return;
    if (nextStage === "PROBE") {
      await startProbeStage();
      return;
    }
    setTab("tutor");
    const modeHints: Record<TutorStage, string> = {
      FREE: "Switched to **Free AI** mode. Ask anything freely with full LLM knowledge, diagrams, math, code, and tables — zero stage restrictions.",
      PROBE: "Switched to **Probe (MCQ)** mode.",
      TEACH: "Switched to **Teach** mode. Ask about any topic, type **\"teach next topic\"**, or ask me to explain or shorten your attached code. I will stay in Teach mode until you switch.",
      PRACTICE: "Switched to **Practice** mode. Ask for a problem, trace exercise, or submit your solution for feedback.",
      TEST: "Switched to **Test** mode (exam proctor). Ask for a test question or submit your answer to be graded.",
      PLAN: "Lesson plan ready.",
    };
    const msg: TutorMessage = {
      id: uid(),
      role: "assistant",
      content: modeHints[nextStage],
      timestamp: Date.now(),
    };
    await persistSession({
      ...session,
      stage: nextStage,
      messages: [...session.messages, msg],
    });
  };

  const handleSendTutorPrompt = async (override?: string) => {
    const raw = (override ?? chatPrompt).trim();
    if (!raw || !activeWs || !session || busy) return;
    if (!override) setChatPrompt("");

    // Keep current mode unless user explicitly asks to switch mode
    let targetStage = session.stage;
    if (/switch to free|free mode|free chat/i.test(raw)) targetStage = "FREE";
    else if (/switch to probe|probe mode/i.test(raw)) targetStage = "PROBE";
    else if (/switch to teach|teach mode/i.test(raw)) targetStage = "TEACH";
    else if (/switch to practice|practice mode/i.test(raw)) targetStage = "PRACTICE";
    else if (/switch to test|test mode/i.test(raw)) targetStage = "TEST";

    const userMsg: TutorMessage = {
      id: uid(),
      role: "user",
      content: raw,
      timestamp: Date.now(),
    };
    const withUser: TutorSession = {
      ...session,
      stage: targetStage,
      messages: [...session.messages, userMsg],
    };
    await persistSession(withUser);
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setStreamingReply("");
    setBusy(true);
    try {
      const { reply, citations, summary, summarizedCount, providerUsed } = await runTutorChatTurn({
        workspace: activeWs,
        stage: targetStage,
        userPrompt: raw,
        chunks,
        nodes,
        lessonPlan: session.lessonPlan,
        history: withUser.messages,
        sessionSummary: session.summary,
        summarizedCount: session.summarizedCount,
        contextMode: targetStage === "FREE" && tutorContextMode === "open" ? "open" : tutorContextMode,
        onToken: (partial) => setStreamingReply(partial),
        signal: ctrl.signal,
      });
      if (providerUsed) setLastProviderUsed(providerUsed);
      const assistantMsg: TutorMessage = {
        id: uid(),
        role: "assistant",
        content: reply,
        timestamp: Date.now(),
        citations,
      };
      await persistSession({
        ...withUser,
        summary: summary ?? withUser.summary,
        summarizedCount: summarizedCount ?? withUser.summarizedCount,
        messages: [...withUser.messages, assistantMsg],
      });
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) {
        strobiSay(e instanceof Error ? e.message : "Tutor could not reply", "error");
      } else {
        strobiSay("Generation stopped", "tip");
      }
    } finally {
      setStreamingReply("");
      setBusy(false);
    }
  };

  const handleExplainCode = async (shorterApproach: boolean) => {
    if (!activeWs || !session || busy) return;
    const label = shorterApproach ? "Suggest a shorter, cleaner code approach." : "Explain the attached code line-by-line.";
    const userMsg: TutorMessage = { id: uid(), role: "user", content: label, timestamp: Date.now() };
    const withUser: TutorSession = { ...session, messages: [...session.messages, userMsg] };
    await persistSession(withUser);
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setStreamingReply("");
    setBusy(true);
    try {
      const { reply, citations } = await explainAttachedCode({
        workspace: activeWs,
        chunks,
        shorterApproach,
        onToken: (partial) => setStreamingReply(partial),
        signal: ctrl.signal,
      });
      const assistantMsg: TutorMessage = {
        id: uid(),
        role: "assistant",
        content: reply,
        timestamp: Date.now(),
        citations,
      };
      await persistSession({ ...withUser, messages: [...withUser.messages, assistantMsg] });
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) {
        strobiSay(e instanceof Error ? e.message : "Could not analyze attached code", "error");
      }
    } finally {
      setStreamingReply("");
      setBusy(false);
    }
  };

  const startPracticeViva = async () => {
    if (!activeWs || !session) return;
    setBusy(true);
    try {
      const card = await generateVivaCard(activeWs, nodes, chunks);
      const msg: TutorMessage = {
        id: uid(),
        role: "assistant",
        content: `**Examiner Viva Mode** — answer from memory without notes:`,
        timestamp: Date.now(),
        interactiveCard: card,
      };
      setTab("tutor");
      await persistSession({
        ...session,
        stage: "PRACTICE",
        messages: [...session.messages, msg],
      });
    } finally {
      setBusy(false);
    }
  };

  const [nowMs] = useState(() => Date.now());
  const dueBankItems = useMemo(() => {
    return [...bank].sort((a, b) => a.nextReviewDate - b.nextReviewDate).map((item) => ({
      item,
      due: item.nextReviewDate <= nowMs,
    }));
  }, [bank, nowMs]);

  if (!workspaces) return <Card><Skeleton className="h-full" /></Card>;

  const sidebar = (
    <BentoCard
      title="Workspaces"
      action={
        <div className="flex items-center gap-1">
          <button
            type="button"
            title="BYOK Model Router Settings"
            aria-label="BYOK Model Router Settings"
            onClick={() => setByokOpen(true)}
            className="btn btn-sm btn-icon"
          >
            <GearSix size={15} />
          </button>
          <button
            type="button"
            title="New study workspace"
            aria-label="New study workspace"
            onClick={() => setCreatingWs((v) => !v)}
            className="btn btn-sm btn-icon"
          >
            <Plus size={15} />
          </button>
        </div>
      }
      className="h-full bg-lavender/20"
    >
      <div className="flex h-full min-h-0 flex-col gap-3">
        {creatingWs && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void createWorkspace();
            }}
            className="space-y-1.5 rounded-2xl border border-line bg-surface p-2.5"
          >
            <input
              autoFocus
              placeholder="Workspace title (e.g. OS Exam)"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              className="w-full rounded-full border border-line bg-surface-2 px-3 py-1 text-xs"
            />
            <input
              placeholder="Subject (e.g. Operating Systems)"
              value={newSubject}
              onChange={(e) => setNewSubject(e.target.value)}
              className="w-full rounded-full border border-line bg-surface-2 px-3 py-1 text-xs"
            />
            <button type="submit" className="btn btn-lime btn-sm w-full">Create</button>
          </form>
        )}

        <div className="scroll-thin min-h-0 flex-1 space-y-1">
          {workspaces.map((w) =>
            editingWsId === w.id ? (
              <form
                key={w.id}
                onSubmit={(e) => {
                  e.preventDefault();
                  void saveEditedWorkspace(w);
                }}
                className="space-y-1.5 rounded-2xl border border-border-strong bg-surface p-2"
              >
                <input
                  autoFocus
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  placeholder="Workspace title"
                  aria-label="Edit workspace title"
                  className="w-full rounded-full border border-line bg-surface-2 px-2.5 py-1 text-xs"
                />
                <input
                  value={editSubject}
                  onChange={(e) => setEditSubject(e.target.value)}
                  placeholder="Subject"
                  aria-label="Edit workspace subject"
                  className="w-full rounded-full border border-line bg-surface-2 px-2.5 py-1 text-xs"
                />
                <div className="flex items-center justify-end gap-1">
                  <button
                    type="button"
                    aria-label="Cancel edit"
                    onClick={() => setEditingWsId(null)}
                    className="btn btn-xs btn-icon"
                  >
                    <X size={12} />
                  </button>
                  <button type="submit" aria-label="Save workspace" className="btn btn-xs btn-lime inline-flex items-center gap-1">
                    <Check size={12} /> Save
                  </button>
                </div>
              </form>
            ) : (
              <div
                key={w.id}
                className={`group flex items-center gap-1 rounded-2xl px-2.5 py-1.5 transition ${
                  w.id === activeId ? "bg-lime text-ink" : "hover:bg-soft"
                }`}
              >
                <button
                  type="button"
                  onClick={() => setActiveId(w.id)}
                  className="min-w-0 flex-1 text-left"
                >
                  <p className="truncate text-xs font-extrabold">{w.title}</p>
                  <p className="truncate text-[10px] opacity-75">{w.subject}</p>
                </button>
                <button
                  type="button"
                  title={`Rename ${w.title}`}
                  aria-label={`Rename ${w.title}`}
                  onClick={() => {
                    setEditingWsId(w.id);
                    setEditTitle(w.title);
                    setEditSubject(w.subject);
                  }}
                  className="p-1 opacity-60 hover:opacity-100"
                >
                  <PencilSimple size={13} />
                </button>
                <button
                  type="button"
                  title={`Delete ${w.title}`}
                  aria-label={`Delete ${w.title}`}
                  onClick={() => void deleteWorkspaceById(w)}
                  className="p-1 opacity-60 hover:text-danger hover:opacity-100"
                >
                  <Trash size={13} />
                </button>
              </div>
            )
          )}
        </div>

        {/* Ingestion & Exporters */}
        <div className="space-y-1.5 border-t border-line/40 pt-2.5 shrink-0">
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted">
              Uploaded Files ({uploadedFiles.length})
            </p>
            <span className="text-[10px] font-semibold text-muted">{chunks.length} chunks</span>
          </div>

          {uploadedFiles.length > 0 && (
            <div className="scroll-thin max-h-28 space-y-1 pr-0.5">
              {uploadedFiles.map((uf) => (
                <div
                  key={uf.name}
                  className="flex items-center justify-between gap-1.5 rounded-xl border border-line/50 bg-surface px-2.5 py-1 text-[11px]"
                >
                  <span className="min-w-0 flex-1 truncate font-bold text-fg" title={uf.name}>
                    {uf.isCode ? "Code · " : ""}{uf.name}
                  </span>
                  <span className="shrink-0 rounded-full bg-surface-2 px-1.5 py-0.5 text-[10px] font-semibold text-muted">
                    {uf.count}
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleDeleteSource(uf.name)}
                    aria-label={`Delete ${uf.name}`}
                    title={`Delete ${uf.name}`}
                    className="p-0.5 text-muted hover:text-danger transition-colors"
                  >
                    <Trash size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}

          <label className="btn btn-sm w-full cursor-pointer justify-start bg-surface">
            <UploadSimple size={14} /> Add PDF / Theory / Code (.txt)
            <input
              type="file"
              multiple
              hidden
              accept=".pdf,.docx,.md,.txt,.py,.js,.ts,.tsx,.java,.cpp,.c"
              onChange={(e) => {
                const files = e.target.files;
                if (files && files.length > 0) void handleUploadSources(files);
                e.target.value = "";
              }}
            />
          </label>
          <button
            type="button"
            disabled={busy}
            onClick={() => void importFromStudyQuestNotes()}
            className="btn btn-sm w-full justify-start bg-surface"
          >
            <NotePencil size={14} /> Import StudyQuest Notes
          </button>

          <p className="pt-1 text-[10px] font-extrabold uppercase tracking-wider text-muted">
            Export & Sync to Notes
          </p>
          <button
            type="button"
            disabled={!activeWs}
            onClick={() => void saveCheatSheetToNotes()}
            className="btn btn-sm w-full justify-start bg-[var(--domain-notes-tint)] text-[var(--domain-notes-text)]"
          >
            <NotePencil size={14} weight="fill" /> Save Cheat-Sheet to Notes
          </button>
          <div className="grid grid-cols-3 gap-1">
            <button
              type="button"
              onClick={() => activeWs && exportAnkiTsv(activeWs, nodes, bank)}
              className="chip !min-h-7 justify-center text-[10px] font-bold bg-surface"
              title="Export Anki-ready TSV deck"
            >
              Anki
            </button>
            <button
              type="button"
              onClick={() => activeWs && exportRevisionMarkdownFile(activeWs, nodes, session ?? undefined, bank)}
              className="chip !min-h-7 justify-center text-[10px] font-bold bg-surface"
              title="Export Revision Cheat-Sheet (.md)"
            >
              Notes .md
            </button>
            <button
              type="button"
              onClick={async () => {
                if (!activeWs) return;
                const json = await tutorStore.exportWorkspaceBundle(activeWs.id);
                downloadBlob(`${activeWs.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-backup.json`, json, "application/json");
              }}
              className="chip !min-h-7 justify-center text-[10px] font-bold bg-surface"
              title="Export portable workspace JSON"
            >
              Backup
            </button>
          </div>
        </div>
      </div>
    </BentoCard>
  );

  const mainStage = session?.stage ?? "PROBE";

  const mainPanel = (
    <BentoCard
      title={activeWs?.title ?? "Active Tutor"}
      action={
        <Segmented<StudioTab>
          value={tab}
          onChange={setTab}
          options={[
            { value: "tutor", label: "Tutor" },
            { value: "map", label: "Lesson Map" },
            { value: "solver", label: "Smart Solver" },
            { value: "exam", label: "Mimic Exam" },
            { value: "bank", label: `Bank (${bank.length})` },
          ]}
        />
      }
      className="h-full"
    >
      <div className="flex h-full min-h-0 flex-col gap-3">
        {/* Stage Progress Header (Probe -> Teach -> Practice -> Test) */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line/50 bg-surface-2/70 px-3 py-2 shrink-0">
          <div className="flex flex-wrap items-center gap-1.5">
            {STAGES.map((st) => {
              const active = mainStage === st;
              return (
                <button
                  key={st}
                  type="button"
                  disabled={busy}
                  onClick={() => void switchStageMode(st)}
                  className={`rounded-full px-3 py-1 text-[11px] font-extrabold transition ${
                    active ? "bg-ink text-paper" : "bg-surface text-muted hover:text-fg"
                  }`}
                >
                  {STAGE_LABELS[st]}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setTutorContextMode((m) => (m === "open" ? "sources" : "open"))}
              className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold transition ${
                tutorContextMode === "sources"
                  ? "border-border-strong bg-[var(--domain-notes-tint)] text-[var(--domain-notes-text)]"
                  : "border-line bg-surface text-muted hover:text-fg"
              }`}
              title="Open AI uses full LLM knowledge. + Sources grounds answers in uploaded PDFs & notes."
            >
              {tutorContextMode === "sources" ? "+ Sources" : "Open AI"}
            </button>
            {lastProviderUsed && (
              <button
                type="button"
                onClick={() => setByokOpen(true)}
                className="rounded-full border border-line bg-surface px-2.5 py-0.5 font-mono text-[10px] font-bold text-muted hover:border-border-strong hover:text-fg transition"
                title="Active model used for last reply — click to configure Router"
              >
                {lastProviderUsed}
              </button>
            )}
            {noteStale && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void reindexLinkedNote()}
                className="rounded-full bg-[var(--warning-tint)] px-2.5 py-0.5 text-[10px] font-bold text-[var(--warning-text)] hover:opacity-90"
              >
                Note updated · Re-index
              </button>
            )}
            <span className="text-[11px] font-bold text-muted">
              {nodes.filter((n) => n.status === "mastered").length}/{nodes.length} mastered
            </span>
          </div>
        </div>

        {/* Tab 1: Active Socratic Tutor */}
        {tab === "tutor" && (
          <div className="flex min-h-0 flex-1 flex-col gap-2.5">
            <div className="scroll-thin min-h-0 flex-1 space-y-3 rounded-2xl border border-line/40 bg-surface-2/40 p-3">
              {(session?.messages.length ?? 0) === 0 ? (
                <div className="flex h-full flex-col items-center justify-center gap-3 text-center p-6">
                  <GraduationCap size={34} className="text-violet" />
                  <div className="max-w-md space-y-1">
                    <p className="text-sm font-extrabold text-fg">LearnHarness + DeepTutor Active Session</p>
                    <p className="text-xs text-muted">
                      Upload a PDF/note on the left (or import StudyQuest notes), then start <strong>Probe</strong> to diagnose mental-model gaps before unlocking your Dependency Lesson Map.
                    </p>
                  </div>
                  <div className="flex flex-wrap justify-center gap-2">
                    <button type="button" disabled={busy} onClick={() => void startProbeStage()} className="btn btn-lime btn-sm">
                      <Sparkle size={14} weight="fill" /> Start Stage 1: Probe
                    </button>
                    <button type="button" disabled={busy} onClick={() => void startPracticeViva()} className="btn btn-sm bg-surface">
                      Jump to Viva Practice
                    </button>
                  </div>
                </div>
              ) : (
                session?.messages.map((m) => (
                  <div
                    key={m.id}
                    className={`rounded-2xl p-3 text-xs ${
                      m.role === "user" ? "ml-auto max-w-[85%] bg-ink text-paper" : "bg-surface border border-line/50"
                    }`}
                  >
                    <MarkdownView source={m.content} className="!text-xs" />

                    {m.role === "assistant" && !m.interactiveCard && m.content.trim().length > 40 && (
                      <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-line/25 pt-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            const title = extractAutoTitle(m.content, activeWs?.title || "Tutor Study Note");
                            const created = await notesRepo.add({
                              title,
                              content: m.content,
                              tags: ["tutor", activeWs?.subject.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "ai"].filter(Boolean),
                            });
                            strobiSay(`Saved "${created.title}" as a new note`, "tip", {
                              action: { label: "Open Note", onClick: () => window.location.assign(`/notes?id=${encodeURIComponent(created.id)}`) },
                            });
                          }}
                          className="inline-flex items-center gap-1 rounded-full border border-line/60 bg-surface-2 px-2 py-0.5 text-[10px] font-bold text-muted hover:border-border-strong hover:text-fg transition"
                        >
                          <NotePencil size={11} /> Save to Notes
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void handleSendTutorPrompt(
                              "Turn the previous explanation into a clean, detailed ```mermaid diagram (flowchart TD, sequenceDiagram, or stateDiagram-v2) with quoted node labels."
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-full border border-line/60 bg-surface-2 px-2 py-0.5 text-[10px] font-bold text-muted hover:border-border-strong hover:text-fg transition"
                        >
                          <Sparkle size={11} /> Diagram this
                        </button>
                      </div>
                    )}

                    {m.interactiveCard?.kind === "probe" && (
                      <ProbeCardWidget
                        card={m.interactiveCard}
                        busy={busy}
                        onSubmit={async (selectedIdx, reasoning) => {
                          if (!activeWs || !session) return;
                          setBusy(true);
                          try {
                            const card = m.interactiveCard as Extract<typeof m.interactiveCard, { kind: "probe" }>;
                            const node = nodes.find((n) => n.id === card.conceptId);
                            const graded = await evaluateProbeResponse(activeWs.id, card, selectedIdx, reasoning, node);
                            const updatedMsgs = session.messages.map((msg) =>
                              msg.id === m.id ? { ...msg, interactiveCard: graded } : msg
                            );
                            await persistSession({ ...session, messages: updatedMsgs });
                            await refreshGraphAndBank(activeWs.id);
                          } finally {
                            setBusy(false);
                          }
                        }}
                      />
                    )}

                    {m.interactiveCard?.kind === "predict" && (
                      <PredictCardWidget
                        card={m.interactiveCard}
                        busy={busy}
                        onSubmitPrediction={async (prediction) => {
                          if (!session) return;
                          setBusy(true);
                          try {
                            const card = m.interactiveCard as Extract<typeof m.interactiveCard, { kind: "predict" }>;
                            const updated = await evaluatePredictResponse(card, prediction, chunks);
                            const updatedMsgs = session.messages.map((msg) =>
                              msg.id === m.id ? { ...msg, interactiveCard: updated } : msg
                            );
                            await persistSession({ ...session, messages: updatedMsgs });
                          } finally {
                            setBusy(false);
                          }
                        }}
                        onCompleteCheck={async () => {
                          if (!activeWs || !session) return;
                          const card = m.interactiveCard as Extract<typeof m.interactiveCard, { kind: "predict" }>;
                          if (!card.submitted) return;
                          const updatedMsgs = session.messages.map((msg) =>
                            msg.id === m.id
                              ? { ...msg, interactiveCard: { ...card, submitted: { ...card.submitted!, checkPassed: true } } }
                              : msg
                          );
                          const nextPlan = session.lessonPlan.map((s) =>
                            s.conceptId === card.conceptId ? { ...s, status: "completed" as const } : s
                          );
                          const node = nodes.find((n) => n.id === card.conceptId);
                          if (node) {
                            await tutorStore.updateConceptNode({
                              ...node,
                              masteryScore: Math.max(node.masteryScore, 80),
                              status: "mastered",
                              lastReviewedAt: Date.now(),
                            });
                          }
                          await persistSession({ ...session, lessonPlan: nextPlan, messages: updatedMsgs });
                          await refreshGraphAndBank(activeWs.id);
                        }}
                      />
                    )}

                    {m.interactiveCard?.kind === "viva" && (
                      <VivaCardWidget
                        card={m.interactiveCard}
                        busy={busy}
                        onSubmit={async (ans) => {
                          if (!activeWs || !session) return;
                          setBusy(true);
                          try {
                            const card = m.interactiveCard as Extract<typeof m.interactiveCard, { kind: "viva" }>;
                            const node = nodes.find((n) => n.id === card.conceptId);
                            const graded = await gradeVivaResponse(activeWs.id, card, ans, node);
                            const updatedMsgs = session.messages.map((msg) =>
                              msg.id === m.id ? { ...msg, interactiveCard: graded } : msg
                            );
                            await persistSession({ ...session, messages: updatedMsgs });
                            await refreshGraphAndBank(activeWs.id);
                          } finally {
                            setBusy(false);
                          }
                        }}
                      />
                    )}

                    {m.citations && m.citations.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1 border-t border-line/30 pt-2">
                        {m.citations.map((c) =>
                          c.chunkId.startsWith("note:") ? (
                            <Link
                              key={c.chunkId}
                              href={`/notes?id=${encodeURIComponent(c.chunkId.slice(5))}`}
                              title={c.excerpt}
                              className="rounded-full bg-[var(--domain-notes-tint)] px-2 py-0.5 text-[10px] font-bold text-[var(--domain-notes-text)] hover:underline"
                            >
                              {c.sourceFileName}
                            </Link>
                          ) : (
                            <button
                              key={c.chunkId}
                              type="button"
                              onClick={() => setActiveCitation(c)}
                              title="Inspect source excerpt"
                              className="rounded-full bg-surface-2 px-2 py-0.5 text-[10px] font-bold text-muted hover:bg-lime hover:text-ink transition cursor-pointer"
                            >
                              {c.sourceFileName} p.{c.pageNumber}
                            </button>
                          )
                        )}
                      </div>
                    )}
                  </div>
                ))
              )}
              {busy && streamingReply && (
                <div className="mr-6 rounded-2xl border border-border-strong bg-surface p-3 text-xs">
                  <div className="mb-1 flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-muted">
                    <Sparkle size={12} weight="fill" className="text-primary" /> Strobi · Streaming…
                  </div>
                  <MarkdownView source={streamingReply} className="prose-sq text-xs" />
                </div>
              )}
            </div>

            {/* Quick Actions + Prompt Input */}
            <div className="space-y-2 shrink-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleSendTutorPrompt("Teach me the next topic from my uploaded notes step by step with a Mermaid diagram.")}
                    className="chip !min-h-7 text-[11px] font-bold bg-surface"
                  >
                    Teach next topic
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleSendTutorPrompt("Explain this topic deeply with a valid Mermaid diagram, comparison table, and worked example.")}
                    className="chip !min-h-7 text-[11px] font-bold bg-surface"
                  >
                    Explain + Diagram
                  </button>
                  {uploadedFiles.some((f) => f.isCode) && (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleExplainCode(false)}
                        className="chip !min-h-7 text-[11px] font-bold bg-surface"
                      >
                        Line-by-Line Table
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleExplainCode(true)}
                        className="chip !min-h-7 text-[11px] font-bold bg-surface"
                      >
                        Shorter Code
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void startProbeStage()}
                    className="chip !min-h-7 text-[11px] font-bold bg-surface"
                  >
                    New Probe (MCQ)
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void startPracticeViva()}
                    className="chip !min-h-7 text-[11px] font-bold bg-surface"
                  >
                    Viva Drill
                  </button>
                </div>
                {busy && <span className="text-xs font-bold text-muted animate-pulse">Tutor thinking…</span>}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSendTutorPrompt();
                }}
                className="flex items-end gap-2 rounded-2xl border border-line bg-surface p-2 shadow-2xs"
              >
                <textarea
                  rows={2}
                  value={chatPrompt}
                  onChange={(e) => setChatPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void handleSendTutorPrompt();
                    }
                  }}
                  placeholder={`Ask in ${STAGE_LABELS[mainStage]} mode (e.g. "Teach topic 1", "Explain the code", "Suggest a smaller approach")…`}
                  className="min-w-0 flex-1 resize-none bg-transparent px-2 py-1 text-xs text-fg placeholder:text-muted focus:outline-none"
                />
                {busy ? (
                  <button
                    type="button"
                    onClick={() => abortRef.current?.abort()}
                    aria-label="Stop generation"
                    className="btn btn-sm !min-h-9 shrink-0 px-3 bg-[var(--danger)] text-white"
                  >
                    <StopCircle size={15} weight="fill" />
                    Stop
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!chatPrompt.trim()}
                    aria-label="Send prompt"
                    className="btn btn-lime btn-sm !min-h-9 shrink-0 px-3.5"
                  >
                    <PaperPlaneTilt size={15} weight="fill" />
                    Send
                  </button>
                )}
              </form>
            </div>
          </div>
        )}

        {/* Tab 2: Dependency Lesson Map */}
        {tab === "map" && (
          <div className="scroll-thin min-h-0 flex-1">
            <LessonDagMap
              nodes={nodes}
              edges={edges}
              lessonPlan={session?.lessonPlan ?? []}
              onSelectStep={(cid) => void startTeachStep(cid)}
              onApprovePlan={() => void startTeachStep()}
            />
          </div>
        )}

        {/* Tab 3: Dual-Loop Smart Solver */}
        {tab === "solver" && (
          <div className="flex min-h-0 flex-1 flex-col gap-3">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!activeWs || !solverPrompt.trim()) return;
                setBusy(true);
                try {
                  const res = await runDualLoopSolver(activeWs, solverPrompt.trim(), chunks);
                  setSolverRes(res);
                } finally {
                  setBusy(false);
                }
              }}
              className="flex gap-2 shrink-0"
            >
              <input
                value={solverPrompt}
                onChange={(e) => setSolverPrompt(e.target.value)}
                placeholder="Ask a complex derivation, proof, or code-debugging question..."
                className="flex-1 rounded-full border border-line bg-surface px-4 py-2 text-xs text-fg outline-none focus-visible:ring-2 focus-visible:ring-focus"
              />
              <button type="submit" disabled={busy || !solverPrompt.trim()} className="btn btn-lime btn-sm">
                <PaperPlaneTilt size={14} weight="fill" /> {busy ? "Solving…" : "Dual-Loop Solve"}
              </button>
            </form>

            <div className="scroll-thin min-h-0 flex-1 space-y-3">
              {solverRes ? (
                <>
                  <div className="rounded-2xl border border-line/60 bg-surface p-4">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted">
                        Solve & Verify Loop Output
                      </p>
                      <button
                        type="button"
                        onClick={async () => {
                          const content = `## ${solverPrompt.trim() || "Solved Problem"}\n\n${solverRes.solution}\n\n> **Verification:** ${solverRes.verification}`;
                          if (activeWs?.sourceNoteId) {
                            const existing = await db.notes.get(activeWs.sourceNoteId);
                            if (existing && !existing.deletedAt) {
                              await notesRepo.update(existing.id, {
                                content: `${existing.content.trimEnd()}\n\n---\n\n${content}`,
                              });
                              strobiSay(`Appended solution to "${existing.title}"`, "tip");
                              return;
                            }
                          }
                          const created = await notesRepo.add({
                            title: solverPrompt.trim().slice(0, 60) || "Tutor Solution",
                            content,
                            tags: ["tutor", "solver"],
                          });
                          strobiSay("Saved solution to Notes", "tip", {
                            action: { label: "Open Note", onClick: () => window.location.assign(`/notes?id=${encodeURIComponent(created.id)}`) },
                          });
                        }}
                        className="chip !min-h-6 !px-2.5 text-[10px] font-bold bg-[var(--domain-notes-tint)] text-[var(--domain-notes-text)]"
                      >
                        <NotePencil size={12} /> {activeWs?.sourceNoteId ? "Append to Note" : "Save to Notes"}
                      </button>
                    </div>
                    <MarkdownView source={solverRes.solution} className="!text-xs" />
                  </div>
                  <details className="rounded-2xl border border-line/50 bg-surface-2/70 p-3 text-xs">
                    <summary className="cursor-pointer font-extrabold text-fg">
                      Reasoning & Citation Trace (Analysis + Verification)
                    </summary>
                    <div className="mt-2 space-y-2">
                      <div>
                        <p className="font-bold text-muted">Pass 1 — Analysis Loop:</p>
                        <MarkdownView source={solverRes.analysis} className="!text-xs" />
                      </div>
                      <div>
                        <p className="font-bold text-muted">Pass 2 — Verification Check:</p>
                        <p className="text-fg">{solverRes.verification}</p>
                      </div>
                      {solverRes.citations.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-1">
                          {solverRes.citations.map((c) => (
                            <span key={c.chunkId} className="rounded-full bg-surface px-2 py-0.5 text-[10px] font-bold text-muted">
                              {c.sourceFileName} p.{c.pageNumber}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </details>
                </>
              ) : (
                <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-xs text-muted">
                  <Brain size={28} className="text-violet" />
                  <p>Pass 1 (fast) diagnoses constraints & RAG chunks; Pass 2 (strong) solves & self-verifies.</p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab 4: Question & Mimic Exam Generator */}
        {tab === "exam" && (
          <div className="scroll-thin min-h-0 flex-1 space-y-3">
            <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-line/50 bg-surface-2/70 p-3">
              <Segmented<"custom" | "mimic">
                value={examMode}
                onChange={setExamMode}
                options={[
                  { value: "custom", label: "Custom Quiz" },
                  { value: "mimic", label: "Mimic Past Exam" },
                ]}
              />
              <input
                value={examTopic}
                onChange={(e) => setExamTopic(e.target.value)}
                placeholder="Topic focus (optional)"
                className="min-w-[160px] flex-1 rounded-full border border-line bg-surface px-3 py-1.5 text-xs"
              />
              <select
                value={examDiff}
                onChange={(e) => setExamDiff(e.target.value as "Easy" | "Exam" | "Viva")}
                className="rounded-full border border-line bg-surface px-3 py-1.5 text-xs font-bold"
              >
                <option value="Easy">Easy</option>
                <option value="Exam">Exam</option>
                <option value="Viva">Viva</option>
              </select>
              <select
                value={examFormat}
                onChange={(e) => setExamFormat(e.target.value as QuestionFormat)}
                className="rounded-full border border-line bg-surface px-3 py-1.5 text-xs font-bold"
              >
                <option value="short_answer">Written</option>
                <option value="mcq">MCQ</option>
                <option value="code_trace">Code Trace</option>
                <option value="viva">Viva</option>
              </select>
              <button
                type="button"
                disabled={busy || !activeWs}
                onClick={async () => {
                  if (!activeWs) return;
                  setBusy(true);
                  try {
                    const paper = await generateQuizOrMimicExam({
                      workspace: activeWs,
                      chunks,
                      mode: examMode,
                      topic: examTopic,
                      difficulty: examDiff,
                      format: examFormat,
                      count: 4,
                      pastPaperText,
                    });
                    setExamPaper(paper);
                    setExamAnswers({});
                  } finally {
                    setBusy(false);
                  }
                }}
                className="btn btn-lime btn-sm"
              >
                {busy ? "Generating…" : "Generate Paper"}
              </button>
            </div>

            {examMode === "mimic" && (
              <div className="space-y-1.5 rounded-2xl border border-line/50 bg-surface p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-fg">Paste or upload Past Exam Paper (PDF/Text)</span>
                  <label className="chip !min-h-7 cursor-pointer text-[11px] font-bold bg-surface-2">
                    <FilePlus size={13} /> Load Past Paper PDF
                    <input
                      type="file"
                      hidden
                      accept=".pdf,.txt,.md"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        e.target.value = "";
                        if (!f || !activeWs) return;
                        const { chunks: parsed } = await ingestFileToChunks(activeWs.id, f);
                        setPastPaperText(parsed.map((c) => c.content).join("\n\n"));
                        strobiSay(`Loaded past paper style from ${f.name}`, "tip");
                      }}
                    />
                  </label>
                </div>
                <textarea
                  rows={3}
                  value={pastPaperText}
                  onChange={(e) => setPastPaperText(e.target.value)}
                  placeholder="Paste past question paper structure/questions here..."
                  className="w-full rounded-xl border border-line bg-surface-2 p-2.5 text-xs"
                />
              </div>
            )}

            {examPaper && (
              <div className="space-y-3">
                <div className="rounded-2xl border border-line bg-surface p-3.5">
                  <h4 className="text-sm font-extrabold text-fg">{examPaper.title}</h4>
                  <p className="text-xs text-muted">
                    Total Marks: {examPaper.totalMarks} · {examPaper.styleSummary}
                  </p>
                </div>
                {examPaper.questions.map((q, idx) => (
                  <div key={q.id} className="rounded-2xl border border-line/60 bg-surface p-3.5 space-y-2">
                    <div className="flex items-center justify-between text-[11px] font-bold text-muted">
                      <span>{q.section} · Q{idx + 1}</span>
                      <span>{q.marks} marks</span>
                    </div>
                    <p className="text-xs font-bold text-fg">{q.prompt}</p>
                    <textarea
                      rows={2}
                      value={examAnswers[q.id] ?? ""}
                      onChange={(e) => setExamAnswers({ ...examAnswers, [q.id]: e.target.value })}
                      placeholder="Write your answer..."
                      className="w-full rounded-xl border border-line bg-surface-2 p-2 text-xs"
                    />
                    <details className="text-[11px] text-muted">
                      <summary className="cursor-pointer font-bold text-fg">Reveal Answer Key & Rubric</summary>
                      <p className="mt-1 text-fg"><strong>Answer:</strong> {q.answerKey}</p>
                      <p className="text-muted"><strong>Rubric:</strong> {q.rubric}</p>
                    </details>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Tab 5: Spaced-Repetition Question Bank */}
        {tab === "bank" && (
          <div className="scroll-thin min-h-0 flex-1 space-y-2.5">
            {dueBankItems.length > 0 && (
              <div className="flex items-center justify-between gap-2 rounded-2xl border border-line/50 bg-surface-2/70 px-3 py-2">
                <span className="text-xs font-bold text-muted">
                  {dueBankItems.filter((x) => x.due).length} due for review
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    for (const { item } of dueBankItems) {
                      await flashcardsRepo.add({
                        front: item.prompt,
                        back: item.correctAnswer,
                        noteId: activeWs?.sourceNoteId,
                        due: item.nextReviewDate,
                      });
                    }
                    strobiSay(`Sent ${dueBankItems.length} items to Notes Flashcards`, "tip");
                  }}
                  className="chip !min-h-7 !px-3 text-[11px] font-bold bg-[var(--domain-notes-tint)] text-[var(--domain-notes-text)]"
                >
                  Send All to Notes Flashcards
                </button>
              </div>
            )}
            {dueBankItems.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-line/50 bg-soft/30 p-6 text-center text-xs text-muted">
                Missed questions from <strong>Probe</strong> and <strong>Viva Practice</strong> (&lt; 75%) automatically appear here for SM-2 spaced repetition.
              </div>
            ) : (
              dueBankItems.map(({ item, due }) => (
                <div key={item.id} className="rounded-2xl border border-line/60 bg-surface p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase ${due ? "bg-[var(--warning-tint)] text-[var(--warning-text)]" : "bg-surface-2 text-muted"}`}>
                      {due ? "Due now" : `Next in ${item.intervalDays}d`} · {item.type}
                    </span>
                    <span className="num text-[11px] font-bold text-muted">
                      EF {item.easeFactor} · Reps {item.repetitions}
                    </span>
                  </div>
                  <p className="text-xs font-bold text-fg">{item.prompt}</p>
                  <div className="flex gap-2">
                    <input
                      value={reviewAnswer}
                      onChange={(e) => setReviewAnswer(e.target.value)}
                      placeholder="Recall answer..."
                      className="flex-1 rounded-full border border-line bg-surface-2 px-3 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        const score = reviewAnswer.trim().length > 10 ? 85 : 50;
                        const sm2 = computeNextSm2(item, score);
                        await tutorStore.saveQuestionItem({
                          ...item,
                          ...sm2,
                          userAttempts: [
                            ...item.userAttempts,
                            { answer: reviewAnswer, score, feedback: score >= 75 ? "Good recall" : "Review again", timestamp: Date.now() },
                          ],
                        });
                        setReviewAnswer("");
                        if (activeWs) await refreshGraphAndBank(activeWs.id);
                      }}
                      className="btn btn-lime btn-sm"
                    >
                      <CheckCircle size={13} /> Grade Recall
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </BentoCard>
  );

  return (
    <PageFrame
      title="Active AI Tutor"
      subtitle="LearnHarness Socratic state machine + DeepTutor Dual-Loop solver, Mimic Exams & Anki export."
    >
      <Panels
        className="lg:grid-cols-12 lg:grid-rows-[minmax(0,1fr)]"
        panels={[
          { id: "ws", label: "Workspaces", className: "lg:col-span-3", node: sidebar },
          { id: "studio", label: "Tutor Studio", className: "lg:col-span-9", node: mainPanel },
        ]}
      />
      <ByokSettingsModal open={byokOpen} onClose={() => setByokOpen(false)} />
      <Modal
        open={activeCitation !== null}
        onClose={() => setActiveCitation(null)}
        title={activeCitation ? `${activeCitation.sourceFileName} · p.${activeCitation.pageNumber}` : "Source Excerpt"}
      >
        {activeCitation && (
          <div className="space-y-2.5 text-xs">
            <p className="font-extrabold text-fg">{activeCitation.sectionTitle}</p>
            <p className="rounded-2xl border border-line bg-surface-2 p-3 leading-relaxed text-fg whitespace-pre-wrap">
              {activeCitation.excerpt}
            </p>
          </div>
        )}
      </Modal>
    </PageFrame>
  );
}
