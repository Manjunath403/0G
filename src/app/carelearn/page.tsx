"use client";

import { useMemo, useState } from "react";
import { Award, BookOpen, CheckCircle2, ClipboardList, ExternalLink, FileCheck2, Loader2, PlayCircle, Sparkles } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Badge, Button, Card, SectionHeader } from "@/components/ui";
import { useCareStore } from "@/lib/care-store";
import type { AwarenessEvent, CareLearnResource, Role, TrainingCard } from "@/lib/types";
import { DEMO_PATIENT_ID } from "@/lib/seed";
import { uid } from "@/lib/utils";

const roles: Role[] = ["caregiver", "neighbour", "asha", "pharmacy", "rwa", "volunteer"];
const useCases = ["wandering", "medication", "communication", "emergency", "caregiver_stress"];

export default function CareLearnPage() {
  const { state, markNeighbourTrained, addTraining } = useCareStore();
  const [role, setRole] = useState<Role>("neighbour");
  const [useCase, setUseCase] = useState("wandering");
  const [card, setCard] = useState<TrainingCard | null>(null);
  const [eventPlan, setEventPlan] = useState<AwarenessEvent | null>(null);
  const [loading, setLoading] = useState(false);
  const [selectedResourceId, setSelectedResourceId] = useState<string | null>(null);
  const [completedLessons, setCompletedLessons] = useState<string[]>([]);

  const resources = useMemo(
    () => state.careLearnResources.filter((resource) => resource.role.includes(role) && (resource.use_case === useCase || resource.use_case === "communication")),
    [role, state.careLearnResources, useCase]
  );
  const selectedResource = resources.find((resource) => resource.id === selectedResourceId) || resources[0];
  const lesson = selectedResource ? buildLesson(selectedResource, role, useCase) : null;

  const generateCard = async () => {
    setLoading(true);
    try {
      const data = await fetch("/api/carelearn/generate-training-card", {
        method: "POST",
        body: JSON.stringify({
          role,
          use_case: useCase,
          event_context: "Rajamma had a safe-zone exit near MSRIT gate and a neighbour was notified."
        })
      }).then((res) => res.json());
      setCard(data);
    } finally {
      setLoading(false);
    }
  };

  const generateEvent = async () => {
    setLoading(true);
    try {
      const data = await fetch("/api/carelearn/generate-awareness-event", {
        method: "POST",
        body: JSON.stringify({ recent_events: state.memoryEvents.slice(0, 5).map((event) => event.summary).join("\n") })
      }).then((res) => res.json());
      setEventPlan(data);
    } finally {
      setLoading(false);
    }
  };

  const completeLesson = (resource: CareLearnResource) => {
    if (completedLessons.includes(resource.id)) return;
    setCompletedLessons((current) => [...current, resource.id]);
    addTraining({
      id: uid("training"),
      patient_id: DEMO_PATIENT_ID,
      role,
      resource_ids: [resource.id],
      generated_card: `Completed in-app 0G CareLearn lesson: ${resource.title}. focus query: ${resource.query}`,
      quiz_score: 5,
      completed_by: role === "neighbour" ? "Lakshmi" : role === "asha" ? "Meena" : role === "pharmacy" ? "Ravi" : "CareCircle member",
      completed_at: new Date().toISOString(),
      event_context: `${useCase} lesson completion`
    });
  };

  return (
    <AppShell>
      <SectionHeader
        eyebrow="CareLearn powered by 0G"
        title="Train the community around the patient"
        body="0G generates practical dementia-care training for caregivers, neighbours, ASHA workers, pharmacy partners, RWA volunteers, and student volunteers."
      />
      <div className="grid gap-5 xl:grid-cols-[420px_minmax(0,1fr)]">
        <Card>
          <p className="text-xs font-bold uppercase tracking-[0.22em] text-[#bc6f55]">Training generator</p>
          <label className="mt-5 block text-sm font-bold text-[#746b61]">Role</label>
          <select value={role} onChange={(event) => setRole(event.target.value as Role)} className="mt-2 w-full rounded-2xl border border-[#24201c]/10 bg-white/70 p-3 font-semibold outline-none">
            {roles.map((item) => (
              <option key={item} value={item}>{item}</option>
            ))}
          </select>
          <label className="mt-4 block text-sm font-bold text-[#746b61]">Use case</label>
          <select value={useCase} onChange={(event) => setUseCase(event.target.value)} className="mt-2 w-full rounded-2xl border border-[#24201c]/10 bg-white/70 p-3 font-semibold outline-none">
            {useCases.map((item) => (
              <option key={item} value={item}>{item.replace(/_/g, " ")}</option>
            ))}
          </select>
          <div className="mt-5 flex flex-col gap-3">
            <Button onClick={generateCard} disabled={loading}>
              {loading ? <Loader2 className="animate-spin" size={16} /> : <Sparkles size={16} />}
              Generate training card
            </Button>
            <Button variant="secondary" onClick={generateEvent} disabled={loading}>
              <Award size={16} />
              Create community awareness session
            </Button>
            <Button variant="secondary" onClick={() => card && markNeighbourTrained(card)} disabled={!card}>
              <CheckCircle2 size={16} />
              Mark trained
            </Button>
          </div>
        </Card>

        <div className="space-y-5">
          <Card>
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.22em] text-[#bc6f55]">0G training topics</p>
                <h2 className="mt-1 font-display text-3xl">{role} / {useCase.replace(/_/g, " ")}</h2>
              </div>
              <Badge tone="indigo">CareLearn resources</Badge>
            </div>
            <div className="mt-5 grid gap-3 md:grid-cols-2">
              {resources.map((resource) => (
                <div key={resource.id} className="rounded-3xl border border-[#24201c]/10 bg-white/52 p-4">
                  <div className="flex items-center gap-2">
                    <BookOpen size={18} className="text-[#3f4d7a]" />
                    <p className="font-semibold">{resource.title}</p>
                  </div>
                  <p className="mt-2 text-sm leading-5 text-[#746b61]">{resource.summary}</p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <a className="rounded-full bg-[#24201c] px-4 py-2 text-xs font-bold text-[#fff8eb]" href={resource.source_url} target="_blank" rel="noreferrer">
                      <ExternalLink size={13} className="mr-1 inline" />
                      Reference search
                    </a>
                    <button
                      className="rounded-full bg-[#3f4d7a] px-4 py-2 text-xs font-bold text-[#fff8eb]"
                      onClick={() => setSelectedResourceId(resource.id)}
                    >
                      <PlayCircle size={13} className="mr-1 inline" />
                      Start lesson
                    </button>
                    <button
                      className="rounded-full bg-[#24201c]/7 px-4 py-2 text-xs font-bold text-[#746b61]"
                      onClick={() => navigator.clipboard?.writeText(resource.query)}
                    >
                      Copy query
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </Card>

          {lesson && selectedResource && (
            <Card>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.22em] text-[#bc6f55]">In-app CareLearn lesson</p>
                  <h2 className="mt-1 font-display text-3xl">{selectedResource.title}</h2>
                  <p className="mt-2 text-sm leading-6 text-[#746b61]">
                    Training content Generated by 0G for this demo, with a simple reference search kept available.
                  </p>
                </div>
                <Badge tone={completedLessons.includes(selectedResource.id) ? "safe" : "indigo"}>
                  {completedLessons.includes(selectedResource.id) ? "completed" : "lesson mode"}
                </Badge>
              </div>
              <div className="mt-5 grid gap-4 lg:grid-cols-3">
                <LessonBlock title="Learn" items={lesson.learn} />
                <LessonBlock title="Do" items={lesson.do} />
                <LessonBlock title="Do not" items={lesson.doNot} />
              </div>
              <div className="mt-4 rounded-3xl bg-[#6f8b78]/10 p-4">
                <p className="font-semibold text-[#476353]">Practice scenario</p>
                <p className="mt-2 text-sm leading-6 text-[#476353]">{lesson.scenario}</p>
              </div>
              <div className="mt-5 grid gap-3 md:grid-cols-2">
                {selectedResource.quiz_questions.length
                  ? selectedResource.quiz_questions.map((question, index) => (
                      <div key={question} className="rounded-3xl bg-white/52 p-4">
                        <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#746b61]">Check {index + 1}</p>
                        <p className="mt-2 font-semibold">{question}</p>
                      </div>
                    ))
                  : lesson.quiz.map((question, index) => (
                      <div key={question} className="rounded-3xl bg-white/52 p-4">
                        <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#746b61]">Check {index + 1}</p>
                        <p className="mt-2 font-semibold">{question}</p>
                      </div>
                    ))}
              </div>
              <div className="mt-5 flex flex-wrap gap-3">
                <Button onClick={() => completeLesson(selectedResource)}>
                  <FileCheck2 size={16} />
                  Complete lesson
                </Button>
                <a className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-[#24201c]/15 bg-white/60 px-5 py-2.5 text-sm font-semibold transition hover:bg-white" href={selectedResource.source_url} target="_blank" rel="noreferrer">
                  <ExternalLink size={16} />
                  Open reference search
                </a>
              </div>
            </Card>
          )}

          {card && (
            <Card>
              <div className="flex items-center gap-3">
                <ClipboardList size={20} className="text-[#bc6f55]" />
                <h2 className="font-display text-3xl">Generated by 0G CareLearn</h2>
              </div>
              <pre className="mt-5 whitespace-pre-wrap rounded-3xl bg-[#24201c] p-5 text-sm leading-6 text-[#fff8eb]">{card.role_specific_card}</pre>
              <div className="mt-5 grid gap-3 md:grid-cols-2">
                {card.quiz_questions.map((question, index) => (
                  <div key={question} className="rounded-3xl bg-white/52 p-4">
                    <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#746b61]">Question {index + 1}</p>
                    <p className="mt-2 font-semibold">{question}</p>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {eventPlan && (
            <Card>
              <Badge tone="warn">CareLearn session</Badge>
              <h2 className="mt-3 font-display text-4xl">{eventPlan.title}</h2>
              <p className="mt-2 text-sm font-semibold text-[#746b61]">{eventPlan.duration} - {eventPlan.audience}</p>
              <div className="mt-5 grid gap-4 lg:grid-cols-2">
                <List title="Agenda" items={eventPlan.agenda} />
                <List title="Volunteer checklist" items={eventPlan.volunteer_checklist} />
                <List title="Learning topics" items={eventPlan.learning_topics} />
                <List title="Quiz" items={eventPlan.quiz_questions} />
              </div>
              <p className="mt-5 rounded-3xl bg-[#7d6aa8]/10 p-4 text-sm leading-6 text-[#5a4b78]">{eventPlan.roleplay_activity}</p>
            </Card>
          )}
        </div>
      </div>
    </AppShell>
  );
}

function LessonBlock({ title, items }: { title: string; items: string[] }) {
  return (
    <div className="rounded-3xl bg-white/52 p-4">
      <p className="font-display text-2xl">{title}</p>
      <ul className="mt-3 space-y-2 text-sm leading-5 text-[#746b61]">
        {items.map((item) => (
          <li key={item}>- {item}</li>
        ))}
      </ul>
    </div>
  );
}

function List({ title, items }: { title: string; items: string[] }) {
  return (
    <div className="rounded-3xl bg-white/52 p-4">
      <p className="font-display text-2xl">{title}</p>
      <ul className="mt-3 space-y-2 text-sm leading-5 text-[#746b61]">
        {items.map((item) => (
          <li key={item}>- {item}</li>
        ))}
      </ul>
    </div>
  );
}

function buildLesson(resource: CareLearnResource, role: Role, useCase: string) {
  const roleName = role === "rwa" ? "RWA volunteer" : role;
  const wandering = useCase === "wandering";
  const medication = useCase === "medication";
  return {
    learn: [
      resource.summary,
      `0G focus query: "${resource.query}".`,
      `This lesson is for a ${roleName} supporting Rajamma's care circle.`
    ],
    do: wandering
      ? ["Approach from the front and use Rajamma's name.", "Move slowly toward a safe, quiet place.", "Notify the caregiver before sharing details with others."]
      : medication
        ? ["Confirm refill date with caregiver.", "Record repeated medicine requests as a care note.", "Escalate sudden confusion to caregiver or ASHA worker."]
        : ["Speak slowly and give one instruction at a time.", "Offer water or a calm place to sit.", "Use the CareCircle task flow instead of crowding the patient."],
    doNot: [
      "Do not argue or test memory.",
      "Do not identify unknown strangers.",
      "Do not share private medical details outside the approved care circle."
    ],
    scenario: wandering
      ? "Rajamma is near the temple gate and seems unsure where to go. Practice one calm sentence, one safety action, and one caregiver notification."
      : "A care circle member notices a routine change. Practice documenting only the useful observation and escalating without making a diagnosis.",
    quiz: [
      "Should you argue with a confused dementia patient?",
      "Who should be notified first in a non-emergency?",
      "Should private medical details be posted in an apartment group?",
      "What is one calm phrase you can use?",
      "When should the care circle escalate?"
    ]
  };
}
