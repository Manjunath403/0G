export const careGridAgents = [
  {
    name: "Memory Ingestion Agent",
    tool: "create_memory_event",
    purpose: "Turns camera, voice, GPS, watch, caregiver, ASHA, pharmacy, and RWA signals into structured MemoryEvents."
  },
  {
    name: "Face Match Agent",
    tool: "match_trusted_person",
    purpose: "Matches only enrolled trusted people using consented face embeddings. Unknown faces stay unknown."
  },
  {
    name: "Conversation Agent",
    tool: "summarize_conversation",
    purpose: "Summarizes short interactions into recall-safe caregiver memory."
  },
  {
    name: "Patient Cue Agent",
    tool: "generate_lumo_cue",
    purpose: "Creates short, calm Lumo Companion prompts without pretending to be human."
  },
  {
    name: "Privacy Agent",
    tool: "decide_privacy",
    purpose: "Applies data minimization, retention, and sharing policy to each event."
  },
  {
    name: "Wandering Agent",
    tool: "assess_wandering_risk",
    purpose: "Classifies safe-zone exits and proposes caregiver/community actions."
  },
  {
    name: "Community Agent",
    tool: "create_carecircle_task",
    purpose: "Turns alerts into neighbour, ASHA, pharmacy, or RWA tasks."
  },
  {
    name: "CareLearn Agent",
    tool: "generate_carelearn_training",
    purpose: "Creates 0G CareLearn packs and role-specific training cards."
  },
  {
    name: "Doctor Report Agent",
    tool: "generate_doctor_report",
    purpose: "Prepares doctor-ready weekly summaries without diagnosis claims."
  }
];

export function adkWorkflowSummary() {
  return {
    framework: "ADK-style TypeScript workflow",
    model: process.env.GEMINI_MODEL || "gemini-2.5-flash",
    fallback_model: process.env.OLLAMA_MODEL || "gemma4:e2b",
    workflow:
      "Memory Ingestion -> Privacy -> Patient Cue -> Caregiver -> Community -> CareLearn -> Doctor Report",
    agents: careGridAgents
  };
}
