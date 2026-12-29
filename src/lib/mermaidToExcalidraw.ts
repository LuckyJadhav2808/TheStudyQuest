"use client";
import { sanitizeMermaidCode } from "./aiPrompting";

export interface ConvertedExcalidrawScene {
  elements: readonly Record<string, unknown>[];
  files: Record<string, unknown> | undefined;
  json: string;
}

/**
 * Converts Mermaid diagram source into fully editable Excalidraw elements & serializable JSON.
 * Dynamically imports both heavy packages so initial page load stays fast.
 */
export async function convertMermaidToExcalidraw(rawMermaid: string): Promise<ConvertedExcalidrawScene> {
  const cleaned = sanitizeMermaidCode(rawMermaid);
  if (!cleaned) {
    throw new Error("Mermaid diagram is empty.");
  }

  const [{ parseMermaidToExcalidraw }, { convertToExcalidrawElements, serializeAsJSON }] = await Promise.all([
    import("@excalidraw/mermaid-to-excalidraw"),
    import("@excalidraw/excalidraw"),
  ]);

  const parsed = await parseMermaidToExcalidraw(cleaned, {
    themeVariables: { fontSize: "18px" },
  });

  const elements = convertToExcalidrawElements(parsed.elements as Parameters<typeof convertToExcalidrawElements>[0], {
    regenerateIds: false,
  });

  const files = (parsed.files ?? undefined) as Parameters<typeof serializeAsJSON>[2] | undefined;
  const json = serializeAsJSON(
    elements as Parameters<typeof serializeAsJSON>[0],
    {},
    files ?? {},
    "local"
  );

  return {
    elements: elements as unknown as readonly Record<string, unknown>[],
    files: parsed.files as Record<string, unknown> | undefined,
    json,
  };
}
