"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  addEdge,
  useNodesState,
  useEdgesState,
  type Connection,
  type Edge,
  type Node,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Modal } from "@/components/ui/modal";
import { Segmented } from "@/components/ui/misc";
import { renderMermaid } from "@/lib/markdown";

const SAMPLE = "graph TD\n  A[Read] --> B{Understood?}\n  B -- yes --> C[Practice]\n  B -- no --> A";

const INITIAL_NODES: Node[] = [
  { id: "n1", position: { x: 180, y: 20 }, data: { label: "Read concept", shape: "rect" } },
  { id: "n2", position: { x: 180, y: 120 }, data: { label: "Understood?", shape: "diamond" } },
  { id: "n3", position: { x: 70, y: 230 }, data: { label: "Practice problems", shape: "round" } },
  { id: "n4", position: { x: 290, y: 230 }, data: { label: "Review notes", shape: "rect" } },
];

const INITIAL_EDGES: Edge[] = [
  { id: "e1-2", source: "n1", target: "n2" },
  { id: "e2-3", source: "n2", target: "n3", label: "Yes" },
  { id: "e2-4", source: "n2", target: "n4", label: "No" },
];

function graphToMermaid(nodes: Node[], edges: Edge[]): string {
  const esc = (s: string) => s.replace(/"/g, "'").replace(/\n/g, " ");
  const nodeLines = nodes.map((n) => {
    const label = esc(String(n.data?.label ?? n.id));
    const shape = n.data?.shape;
    if (shape === "diamond") return `  ${n.id}{"${label}"}`;
    if (shape === "round") return `  ${n.id}("${label}")`;
    return `  ${n.id}["${label}"]`;
  });
  const edgeLines = edges.map((e) =>
    e.label ? `  ${e.source} -- "${esc(String(e.label))}" --> ${e.target}` : `  ${e.source} --> ${e.target}`
  );
  return ["graph TD", ...nodeLines, ...edgeLines].join("\n");
}

export function MermaidModal({
  open,
  onClose,
  onInsert,
}: {
  open: boolean;
  onClose: () => void;
  onInsert: (block: string) => void;
}) {
  const [tab, setTab] = useState<"visual" | "code">("visual");
  const [nodes, setNodes, onNodesChange] = useNodesState(INITIAL_NODES);
  const [edges, setEdges, onEdgesChange] = useEdgesState(INITIAL_EDGES);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [code, setCode] = useState(SAMPLE);
  const [err, setErr] = useState("");
  const host = useRef<HTMLDivElement>(null);

  const onConnect = useCallback(
    (params: Connection) => setEdges((eds) => addEdge(params, eds)),
    [setEdges]
  );

  useEffect(() => {
    if (!open || tab !== "code") return;
    const t = setTimeout(() => {
      if (!host.current) return;
      renderMermaid(host.current, code, "mm" + Math.random().toString(36).slice(2))
        .then(() => setErr(""))
        .catch((e: unknown) => setErr(e instanceof Error ? e.message.slice(0, 120) : "Syntax error"));
    }, 300);
    return () => clearTimeout(t);
  }, [code, open, tab]);

  const addNode = (shape: "rect" | "diamond" | "round", defaultLabel: string) => {
    const id = `n${Date.now().toString(36).slice(-4)}`;
    const next: Node = {
      id,
      position: { x: 100 + (nodes.length % 3) * 140, y: 40 + Math.floor(nodes.length / 3) * 90 },
      data: { label: defaultLabel, shape },
    };
    setNodes((nds) => [...nds, next]);
    setSelectedId(id);
  };

  const selectedNode = nodes.find((n) => n.id === selectedId);

  const handleTabChange = (nextTab: string) => {
    if (nextTab === "code" && tab === "visual") {
      setCode(graphToMermaid(nodes, edges));
    }
    setTab(nextTab as "visual" | "code");
  };

  const handleInsert = () => {
    const mermaidText = tab === "visual" ? graphToMermaid(nodes, edges) : code;
    onInsert("\n```mermaid\n" + mermaidText + "\n```\n");
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose} title="Diagram builder" wide>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Segmented
            value={tab}
            onChange={handleTabChange}
            options={[
              { value: "visual", label: "Visual Builder" },
              { value: "code", label: "Mermaid Code" },
            ]}
          />
          {tab === "visual" && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => addNode("rect", "New step")}
                className="chip !min-h-7 !px-2.5 text-xs font-bold bg-surface hover:bg-[var(--domain-notes-tint)]"
              >
                + Step
              </button>
              <button
                type="button"
                onClick={() => addNode("diamond", "Decision?")}
                className="chip !min-h-7 !px-2.5 text-xs font-bold bg-surface hover:bg-[var(--domain-notes-tint)]"
              >
                + Decision
              </button>
              <button
                type="button"
                onClick={() => addNode("round", "Outcome")}
                className="chip !min-h-7 !px-2.5 text-xs font-bold bg-surface hover:bg-[var(--domain-notes-tint)]"
              >
                + Outcome
              </button>
            </div>
          )}
        </div>

        {tab === "visual" ? (
          <>
            <div className="h-72 w-full overflow-hidden rounded-2xl border border-line/40 bg-white text-ink">
              <ReactFlow
                nodes={nodes}
                edges={edges}
                onNodesChange={onNodesChange}
                onEdgesChange={onEdgesChange}
                onConnect={onConnect}
                onNodeClick={(_, n) => setSelectedId(n.id)}
                fitView
              >
                <Background gap={16} size={1} />
                <Controls showInteractive={false} />
              </ReactFlow>
            </div>
            {selectedNode ? (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line/40 bg-soft/60 px-3 py-2">
                <span className="text-xs font-bold text-muted">Node label:</span>
                <input
                  type="text"
                  className="input flex-1 min-w-40 !py-1 text-xs"
                  value={String(selectedNode.data?.label ?? "")}
                  onChange={(e) => {
                    const val = e.target.value;
                    setNodes((nds) =>
                      nds.map((n) => (n.id === selectedNode.id ? { ...n, data: { ...n.data, label: val } } : n))
                    );
                  }}
                />
                <button
                  type="button"
                  onClick={() => {
                    setNodes((nds) => nds.filter((n) => n.id !== selectedNode.id));
                    setEdges((eds) => eds.filter((ed) => ed.source !== selectedNode.id && ed.target !== selectedNode.id));
                    setSelectedId(null);
                  }}
                  className="chip !min-h-7 !px-2.5 text-xs font-bold text-[var(--danger-text)]"
                >
                  Delete node
                </button>
              </div>
            ) : (
              <p className="text-xs text-muted">
                Drag nodes to arrange, drag between dots to connect, or click a node to rename it.
              </p>
            )}
          </>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <textarea
              className="input !min-h-64 font-mono text-xs"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              aria-label="Mermaid source"
            />
            <div className="min-h-64 overflow-auto rounded-[24px] bg-white p-3 text-ink">
              <div ref={host} />
              {err && <p className="text-xs text-[var(--danger-text)]">{err}</p>}
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2">
          <button type="button" className="btn btn-sm" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn-lime btn-sm" onClick={handleInsert}>
            Insert diagram
          </button>
        </div>
      </div>
    </Modal>
  );
}
