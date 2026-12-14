import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { streamText, type ModelMessage } from "ai";
import { z } from "zod";
import { env } from "@/core/env";

export const maxDuration = 60;
const NVIDIA_BASE_URL = "https://integrate.api.nvidia.com/v1";
const NVIDIA_DEFAULT_MODEL = "deepseek-ai/deepseek-v4-flash-0731";

const body = z.object({
  messages: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string() })).min(1),
  system: z.string().optional(),
  provider: z.enum(["openrouter", "openai", "google", "nvidia"]).default("nvidia"),
  model: z.string().min(1).default(NVIDIA_DEFAULT_MODEL),
});

function buildModel(provider: "openrouter" | "openai" | "google" | "nvidia", model: string) {
  if (provider === "nvidia") {
    if (!env.NVIDIA_NIM_API_KEY) return null;
    return createOpenAI({ apiKey: env.NVIDIA_NIM_API_KEY, baseURL: NVIDIA_BASE_URL }).chat(model || NVIDIA_DEFAULT_MODEL);
  }
  if (provider === "google") {
    if (!env.GEMINI_API_KEY) return null;
    return createGoogleGenerativeAI({ apiKey: env.GEMINI_API_KEY })(model);
  }
  if (provider === "openrouter") {
    if (!env.OPENROUTER_API_KEY) return null;
    return createOpenAI({ apiKey: env.OPENROUTER_API_KEY, baseURL: "https://openrouter.ai/api/v1" }).chat(model);
  }
  if (!env.OPENAI_API_KEY) return null;
  return createOpenAI({ apiKey: env.OPENAI_API_KEY }).chat(model);
}

export async function POST(req: Request): Promise<Response> {
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "bad-request" }, { status: 400 });
  const { messages, system, provider, model } = parsed.data;

  const primary = buildModel(provider, model);
  const nvidiaFallback = provider !== "nvidia" ? buildModel("nvidia", NVIDIA_DEFAULT_MODEL) : null;

  if (!primary && !nvidiaFallback) {
    return Response.json({ error: "not-configured" }, { status: 503 });
  }

  if (primary) {
    try {
      const result = streamText({ model: primary, system, messages: messages as ModelMessage[] });
      return result.toTextStreamResponse();
    } catch {
      if (!nvidiaFallback) {
        return Response.json({ error: "provider-failed" }, { status: 502 });
      }
    }
  }

  if (nvidiaFallback) {
    try {
      const result = streamText({ model: nvidiaFallback, system, messages: messages as ModelMessage[] });
      return result.toTextStreamResponse();
    } catch {
      return Response.json({ error: "provider-failed" }, { status: 502 });
    }
  }

  return Response.json({ error: "provider-failed" }, { status: 502 });
}
