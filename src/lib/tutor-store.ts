"use client";
import Dexie, { type EntityTable } from "dexie";
import type {
  ConceptEdge,
  ConceptNode,
  KnowledgeChunk,
  QuestionBankItem,
  StudyWorkspace,
  TutorSession,
} from "@/types/tutor";

class StudyQuestTutorDB extends Dexie {
  workspaces!: EntityTable<StudyWorkspace, "id">;
  chunks!: EntityTable<KnowledgeChunk, "id">;
  conceptNodes!: EntityTable<ConceptNode, "id">;
  conceptEdges!: EntityTable<ConceptEdge, "id">;
  sessions!: EntityTable<TutorSession, "id">;
  questionBank!: EntityTable<QuestionBankItem, "id">;

  constructor() {
    super("studyquest-tutor");
    this.version(1).stores({
      workspaces: "id, updatedAt, subject",
      chunks: "id, workspaceId, sourceFileName, pageNumber",
      conceptNodes: "id, workspaceId, status, masteryScore",
      conceptEdges: "id, workspaceId, fromConceptId, toConceptId",
      sessions: "id, workspaceId, updatedAt",
      questionBank: "id, workspaceId, conceptId, nextReviewDate",
    });
  }
}

export const tutorDb = new StudyQuestTutorDB();

export const tutorStore = {
  async listWorkspaces(): Promise<StudyWorkspace[]> {
    return tutorDb.workspaces.orderBy("updatedAt").reverse().toArray();
  },

  async saveWorkspace(ws: StudyWorkspace): Promise<void> {
    await tutorDb.workspaces.put({ ...ws, updatedAt: Date.now() });
  },

  async deleteWorkspace(workspaceId: string): Promise<void> {
    await tutorDb.transaction(
      "rw",
      [tutorDb.workspaces, tutorDb.chunks, tutorDb.conceptNodes, tutorDb.conceptEdges, tutorDb.sessions, tutorDb.questionBank],
      async () => {
        await tutorDb.workspaces.delete(workspaceId);
        await tutorDb.chunks.where("workspaceId").equals(workspaceId).delete();
        await tutorDb.conceptNodes.where("workspaceId").equals(workspaceId).delete();
        await tutorDb.conceptEdges.where("workspaceId").equals(workspaceId).delete();
        await tutorDb.sessions.where("workspaceId").equals(workspaceId).delete();
        await tutorDb.questionBank.where("workspaceId").equals(workspaceId).delete();
      }
    );
  },

  async addChunks(chunks: KnowledgeChunk[]): Promise<void> {
    if (chunks.length === 0) return;
    await tutorDb.chunks.bulkPut(chunks);
  },

  async replaceChunks(workspaceId: string, chunks: KnowledgeChunk[]): Promise<void> {
    await tutorDb.transaction("rw", tutorDb.chunks, async () => {
      await tutorDb.chunks.where("workspaceId").equals(workspaceId).delete();
      if (chunks.length > 0) await tutorDb.chunks.bulkPut(chunks);
    });
  },

  async getChunks(workspaceId: string): Promise<KnowledgeChunk[]> {
    return tutorDb.chunks.where("workspaceId").equals(workspaceId).toArray();
  },

  async deleteSourceFile(workspaceId: string, sourceFileName: string): Promise<void> {
    await tutorDb.chunks
      .where("workspaceId")
      .equals(workspaceId)
      .filter((c) => c.sourceFileName === sourceFileName)
      .delete();
  },

  async getGraph(workspaceId: string): Promise<{ nodes: ConceptNode[]; edges: ConceptEdge[] }> {
    const [nodes, edges] = await Promise.all([
      tutorDb.conceptNodes.where("workspaceId").equals(workspaceId).toArray(),
      tutorDb.conceptEdges.where("workspaceId").equals(workspaceId).toArray(),
    ]);
    return { nodes, edges };
  },

  async saveGraph(workspaceId: string, nodes: ConceptNode[], edges: ConceptEdge[]): Promise<void> {
    await tutorDb.transaction("rw", [tutorDb.conceptNodes, tutorDb.conceptEdges], async () => {
      await tutorDb.conceptNodes.where("workspaceId").equals(workspaceId).delete();
      await tutorDb.conceptEdges.where("workspaceId").equals(workspaceId).delete();
      if (nodes.length) await tutorDb.conceptNodes.bulkPut(nodes);
      if (edges.length) await tutorDb.conceptEdges.bulkPut(edges);
    });
  },

  async updateConceptNode(node: ConceptNode): Promise<void> {
    await tutorDb.conceptNodes.put(node);
  },

  async getSession(workspaceId: string): Promise<TutorSession | undefined> {
    const list = await tutorDb.sessions.where("workspaceId").equals(workspaceId).toArray();
    return list.sort((a, b) => b.updatedAt - a.updatedAt)[0];
  },

  async saveSession(session: TutorSession): Promise<void> {
    await tutorDb.sessions.put({ ...session, updatedAt: Date.now() });
  },

  async listQuestionBank(workspaceId: string): Promise<QuestionBankItem[]> {
    return tutorDb.questionBank.where("workspaceId").equals(workspaceId).toArray();
  },

  async saveQuestionItem(item: QuestionBankItem): Promise<void> {
    await tutorDb.questionBank.put(item);
  },

  async exportWorkspaceBundle(workspaceId: string): Promise<string> {
    const [workspace, chunks, graph, session, questionBank] = await Promise.all([
      tutorDb.workspaces.get(workspaceId),
      this.getChunks(workspaceId),
      this.getGraph(workspaceId),
      this.getSession(workspaceId),
      this.listQuestionBank(workspaceId),
    ]);
    return JSON.stringify(
      {
        version: 1,
        exportedAt: Date.now(),
        workspace,
        chunks,
        nodes: graph.nodes,
        edges: graph.edges,
        session,
        questionBank,
      },
      null,
      2
    );
  },

  async importWorkspaceBundle(rawJson: string): Promise<StudyWorkspace> {
    const parsed = JSON.parse(rawJson) as {
      workspace?: StudyWorkspace;
      chunks?: KnowledgeChunk[];
      nodes?: ConceptNode[];
      edges?: ConceptEdge[];
      session?: TutorSession;
      questionBank?: QuestionBankItem[];
    };
    if (!parsed.workspace?.id) throw new Error("Invalid workspace backup JSON");
    const ws = { ...parsed.workspace, updatedAt: Date.now() };
    await this.saveWorkspace(ws);
    if (parsed.chunks?.length) await this.addChunks(parsed.chunks);
    if (parsed.nodes?.length || parsed.edges?.length) {
      await this.saveGraph(ws.id, parsed.nodes ?? [], parsed.edges ?? []);
    }
    if (parsed.session) await this.saveSession(parsed.session);
    if (parsed.questionBank?.length) await tutorDb.questionBank.bulkPut(parsed.questionBank);
    return ws;
  },
};
