import { NextResponse } from "next/server";
import { getAiHealth, hasConfiguredGemmaFallback } from "@/lib/ai/zerog-provider";
import { getOllamaHealth } from "@/lib/ai/ollama";
import { getLocalAsrHealth } from "@/lib/asr";

export async function GET(request: Request) {
  const preload = new URL(request.url).searchParams.get("preload") !== "false";
  const ai = getAiHealth();
  const [ollama, asr] = await Promise.all([
    hasConfiguredGemmaFallback()
      ? getOllamaHealth({ preload })
      : Promise.resolve({ provider: "ollama" as const, configured: false, reachable: false, installed: false, loaded: false }),
    getLocalAsrHealth()
  ]);

  return NextResponse.json({
    ok: ai.provider === "0G Compute" ? ai.gemini.configured : ai.provider === "ollama" ? ollama.reachable && ollama.installed : true,
    route: "/api/watch/talk-health",
    ...ai,
    ollama,
    asr
  });
}
