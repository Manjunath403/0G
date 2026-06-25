import { NextResponse } from "next/server";
import { handleWatchTalkTranscript } from "@/lib/watch-talk-server";

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const transcript = String(body.transcript || "").trim();
  const patientId = String(body.patient_id || "patient_rajamma");
  const sessionId = String(body.session_id || `watch_talk_${Date.now()}`);

  const response = await handleWatchTalkTranscript({
    transcript,
    patientId,
    sessionId,
    route: "/api/watch/talk",
    inputMode: "transcript"
  });

  return NextResponse.json(response);
}
