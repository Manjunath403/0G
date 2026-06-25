"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from "react";
import { doc, getDoc, onSnapshot, setDoc } from "firebase/firestore";
import { toast } from "sonner";
import type {
  Alert,
  CareLearnTraining,
  CareState,
  CommunityTask,
  ConversationSummary,
  DoctorReport,
  HealthSnapshot,
  LatestLocation,
  MemoryEvent,
  MobileFrame,
  PersonProfile,
  TrainingCard,
  WatchCue,
  WearEvent
} from "./types";
import { getFirebaseDb, firebaseConfigured } from "./firebase";
import { sanitizeCareStateForFirestore } from "./firestore-state";
import { saveLiveWatchCue } from "./live-watch";
import { DEMO_PATIENT_ID, seedState } from "./seed";
import { uid } from "./utils";

const STORAGE_KEY = "rememberme-caregrid-state-v1";
const PEOPLE_BACKUP_KEY = "rememberme-caregrid-enrolled-people-v1";
const CHANNEL_KEY = "rememberme-caregrid-sync";
const FIREBASE_DOC = ["demoState", "rememberme-caregrid"] as const;

type Committer = (updater: (state: CareState) => CareState, label?: string) => void;

interface CareStoreValue {
  state: CareState;
  isFirebase: boolean;
  resetDemo: () => void;
  commit: Committer;
  addMemoryEvent: (event: MemoryEvent) => void;
  updatePerson: (id: string, patch: Partial<PersonProfile>) => void;
  createAlert: (alert: Alert) => void;
  resolveAlert: (alertId: string) => void;
  createTask: (task: CommunityTask) => void;
  updateTask: (taskId: string, status: CommunityTask["status"]) => void;
  addTraining: (training: CareLearnTraining) => void;
  addDoctorReport: (report: DoctorReport) => void;
  setLatestMobileFrame: (frame: MobileFrame) => void;
  setLatestLocation: (location: LatestLocation) => void;
  setLatestHealthSnapshot: (snapshot: HealthSnapshot) => void;
  setLatestWatchCue: (cue: WatchCue) => void;
  addWearEvent: (event: WearEvent) => void;
  runLakshmiConversation: (summary: ConversationSummary, transcript: string) => void;
  runMemoryJournal: (journal: {
    memory_topic: string;
    emotion: string;
    people: string[];
    location: string;
    summary: string;
    future_conversation_starter: string;
  }, transcript: string) => void;
  simulateWandering: () => { alert: Alert; task: CommunityTask; event: MemoryEvent };
  markNeighbourTrained: (card: TrainingCard) => void;
}

const CareStoreContext = createContext<CareStoreValue | null>(null);

function cloneSeed(mode: CareState["mode"] = "demo"): CareState {
  return JSON.parse(JSON.stringify({ ...seedState, mode })) as CareState;
}

function normalizeCareLearnState(state: CareState & Record<string, unknown>): CareState {
  if (state.careLearnResources?.length) return state as CareState;
  const legacyResourceKey = "nd" + "liResources";
  const legacySourceUrlKey = "nd" + "li_search_url";
  const legacyResources = Array.isArray(state[legacyResourceKey]) ? state[legacyResourceKey] as Array<Record<string, unknown>> : [];
  return {
    ...state,
    careLearnResources: legacyResources.map((resource) => ({
      id: String(resource.id || "").replace(new RegExp("^" + "nd" + "li_"), "carelearn_") || uid("carelearn"),
      title: String(resource.title || "CareLearn topic"),
      query: String(resource.query || ""),
      role: Array.isArray(resource.role) ? resource.role as CareState["careLearnResources"][number]["role"] : ["caregiver"],
      use_case: String(resource.use_case || "communication"),
      language: Array.isArray(resource.language) ? resource.language as string[] : ["English"],
      source_url: String(resource.source_url || resource[legacySourceUrlKey] || ""),
      summary: String(resource.summary || ""),
      generated_training_card: String(resource.generated_training_card || ""),
      quiz_questions: Array.isArray(resource.quiz_questions) ? resource.quiz_questions as string[] : [],
      source_type: resource.source_type === "curated" ? "curated" : "gemma4_generated"
    }))
  } as CareState;
}

function loadLocalState(): CareState {
  if (typeof window === "undefined") return cloneSeed();
  const raw = window.localStorage.getItem(STORAGE_KEY);
  const backupPeople = loadBackedUpPeople();
  if (!raw) return { ...cloneSeed(), people: mergePeople(cloneSeed().people, backupPeople) };
  try {
    const parsed = normalizeCareLearnState({ ...cloneSeed(), ...(JSON.parse(raw) as CareState), mode: "demo" as const });
    return { ...parsed, people: mergePeople(parsed.people, backupPeople), places: mergePlaces(parsed.places, cloneSeed().places) };
  } catch {
    return { ...cloneSeed(), people: mergePeople(cloneSeed().people, backupPeople) };
  }
}

function loadBackedUpPeople(): PersonProfile[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(PEOPLE_BACKUP_KEY);
    return raw ? (JSON.parse(raw) as PersonProfile[]) : [];
  } catch {
    return [];
  }
}

function backupEnrolledPeople(state: CareState) {
  if (typeof window === "undefined") return;
  const embeddedPeople = state.people.filter((person) => person.face_embedding?.length);
  window.localStorage.setItem(PEOPLE_BACKUP_KEY, JSON.stringify(embeddedPeople));
}

function mergePeople(primary: PersonProfile[] = [], secondary: PersonProfile[] = []) {
  const people = new Map<string, PersonProfile>();
  for (const person of primary) people.set(person.id, person);
  for (const person of secondary) {
    const existing = people.get(person.id);
    if (!existing) {
      people.set(person.id, person);
      continue;
    }
    const shouldPreferSecondary =
      Boolean(person.face_embedding?.length && !existing.face_embedding?.length) ||
      Boolean(
        person.face_embedding_updated_at &&
          existing.face_embedding_updated_at &&
          person.face_embedding_updated_at > existing.face_embedding_updated_at
      );
    people.set(person.id, shouldPreferSecondary ? { ...existing, ...person } : existing);
  }
  return Array.from(people.values());
}

function mergeRemoteWithLocal(remote: CareState, local: CareState): CareState {
  const normalizedRemote = normalizeCareLearnState(remote as CareState & Record<string, unknown>);
  return {
    ...cloneSeed("firebase"),
    ...normalizedRemote,
    mode: "firebase",
    people: mergePeople(normalizedRemote.people || [], local.people || []),
    places: mergePlaces(normalizedRemote.places || [], cloneSeed("firebase").places),
    latestMobileFrame: normalizedRemote.latestMobileFrame || local.latestMobileFrame,
    latestCaptureCommand: normalizedRemote.latestCaptureCommand || local.latestCaptureCommand,
    latestLocation: normalizedRemote.latestLocation || local.latestLocation,
    latestHealthSnapshot: normalizedRemote.latestHealthSnapshot || local.latestHealthSnapshot,
    latestWatchCue: normalizedRemote.latestWatchCue || local.latestWatchCue,
    wearEvents: normalizedRemote.wearEvents?.length ? normalizedRemote.wearEvents : local.wearEvents || []
  };
}

function mergePlaces(primary = seedState.places, fallback = seedState.places) {
  const seeds = new Map(fallback.map((place) => [place.id, place]));
  return primary.map((place) => {
    const seed = seeds.get(place.id);
    return {
      ...seed,
      ...place,
      latitude: place.latitude ?? seed?.latitude,
      longitude: place.longitude ?? seed?.longitude,
      risk_radius_m: place.risk_radius_m ?? seed?.risk_radius_m
    };
  });
}

function hasLocalEmbeddedPeopleMissing(remote: CareState, merged: CareState) {
  const remoteIds = new Set((remote.people || []).filter((person) => person.face_embedding?.length).map((person) => person.id));
  return (merged.people || []).some((person) => person.face_embedding?.length && !remoteIds.has(person.id));
}

function stripUndefined(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripUndefined).filter((item) => item !== undefined);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, item]) => item !== undefined)
        .map(([key, item]) => [key, stripUndefined(item)])
    );
  }
  return value;
}

function mainFirestoreState(state: CareState) {
  return stripUndefined({ ...sanitizeCareStateForFirestore(state), mode: "firebase" });
}

export function CareStoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<CareState>(cloneSeed());
  const [isFirebase, setIsFirebase] = useState(false);
  const channelRef = useRef<BroadcastChannel | null>(null);
  const skipNextFirebaseWrite = useRef(false);

  useEffect(() => {
    setState(loadLocalState());
    if ("BroadcastChannel" in window) {
      channelRef.current = new BroadcastChannel(CHANNEL_KEY);
      channelRef.current.onmessage = (event: MessageEvent<CareState>) => {
        skipNextFirebaseWrite.current = true;
        setState(event.data);
      };
    }
    return () => channelRef.current?.close();
  }, []);

  useEffect(() => {
    const db = getFirebaseDb();
    if (!db) return;
    const ref = doc(db, ...FIREBASE_DOC);
    getDoc(ref)
      .then((snapshot) => {
        setIsFirebase(true);
        if (!snapshot.exists()) {
          void setDoc(ref, cloneSeed("firebase")).catch((error) => {
            console.error("Firebase seed write failed", error);
            setIsFirebase(false);
          });
        }
      })
      .catch((error) => {
        console.error("Firebase connection failed", error);
        setIsFirebase(false);
      });
    return onSnapshot(
      ref,
      (snapshot) => {
        setIsFirebase(true);
        if (!snapshot.exists()) return;
        const remote = snapshot.data() as CareState;
        const merged = mergeRemoteWithLocal(remote, loadLocalState());
        backupEnrolledPeople(merged);
        skipNextFirebaseWrite.current = true;
        setState(merged);
        if (hasLocalEmbeddedPeopleMissing(remote, merged)) {
          void setDoc(ref, merged).catch((error) => console.error("Firebase recovery write failed", error));
        }
      },
      (error) => {
        console.error("Firebase realtime listener failed", error);
        setIsFirebase(false);
      }
    );
  }, []);

  const persist = useCallback((nextState: CareState) => {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...nextState, mode: "demo" }));
      backupEnrolledPeople(nextState);
      channelRef.current?.postMessage({ ...nextState, mode: "demo" });
    }
    const db = getFirebaseDb();
    if (db && firebaseConfigured && !skipNextFirebaseWrite.current) {
      try {
        void setDoc(doc(db, ...FIREBASE_DOC), mainFirestoreState(nextState)).catch((error) =>
          console.error("Firebase write failed", error)
        );
      } catch (error) {
        console.error("Firebase write failed", error);
      }
    }
    skipNextFirebaseWrite.current = false;
  }, []);

  const commit = useCallback<Committer>(
    (updater, label) => {
      setState((current) => {
        const nextState = updater(current);
        persist(nextState);
        if (label) toast.success(label);
        return nextState;
      });
    },
    [persist]
  );

  const value = useMemo<CareStoreValue>(() => {
    const addMemoryEvent = (event: MemoryEvent) =>
      commit(
        (current) => ({
          ...current,
          memoryEvents: [event, ...current.memoryEvents]
        }),
        "Memory timeline updated"
      );

    const updatePerson = (id: string, patch: Partial<PersonProfile>) =>
      commit((current) => ({
        ...current,
        people: current.people.map((person) => (person.id === id ? { ...person, ...patch } : person))
      }));

    const createAlert = (alert: Alert) =>
      commit(
        (current) => ({
          ...current,
          alerts: [alert, ...current.alerts]
        }),
        "Caregiver alert created"
      );

    const resolveAlert = (alertId: string) =>
      commit(
        (current) => ({
          ...current,
          alerts: current.alerts.map((alert) =>
            alert.id === alertId
              ? { ...alert, status: "resolved", resolved_at: new Date().toISOString() }
              : alert
          )
        }),
        "Alert resolved"
      );

    const createTask = (task: CommunityTask) =>
      commit(
        (current) => ({
          ...current,
          communityTasks: [task, ...current.communityTasks]
        }),
        "CareCircle task created"
      );

    const updateTask = (taskId: string, status: CommunityTask["status"]) =>
      commit(
        (current) => ({
          ...current,
          communityTasks: current.communityTasks.map((task) =>
            task.id === taskId
              ? { ...task, status, completed_at: status === "completed" ? new Date().toISOString() : task.completed_at }
              : task
          )
        }),
        `Task marked ${status}`
      );

    const addTraining = (training: CareLearnTraining) =>
      commit(
        (current) => ({
          ...current,
          rewardPoints: (current.rewardPoints ?? 300) + 120,
          rewardTransactions: [
            {
              id: uid("reward"),
              patient_id: DEMO_PATIENT_ID,
              points: 120,
              reason: `${training.completed_by} completed ${training.role} 0G CareLearn training.`,
              source: "carelearn",
              created_at: training.completed_at
            },
            ...(current.rewardTransactions || [])
          ],
          careLearnTrainings: [training, ...current.careLearnTrainings],
          memoryEvents: [
            {
              id: uid("event_training"),
              patient_id: DEMO_PATIENT_ID,
              event_type: "carelearn_training_completed",
              timestamp: training.completed_at,
              source: "carelearn",
              location: "CareLearn",
              people_involved: [training.completed_by],
              summary: `${training.completed_by} completed ${training.role} CareLearn training.`,
              risk_score: 0,
              privacy_level: "care_circle",
              retention_policy: "saved",
              action_items: ["Keep role training refreshed after future incidents."]
            },
            ...current.memoryEvents
          ]
        }),
        "0G CareLearn training completed"
      );

    const addDoctorReport = (report: DoctorReport) =>
      commit(
        (current) => ({
          ...current,
          doctorReports: [report, ...current.doctorReports]
        }),
        "Doctor brief generated"
      );

    const setLatestMobileFrame = (frame: MobileFrame) => {
      setState((current) => {
        const nextState = { ...current, latestMobileFrame: frame };
        if (typeof window !== "undefined") {
          window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...nextState, mode: "demo" }));
        }
        return nextState;
      });
      toast.success("Phone camera frame received");
    };

    const setLatestLocation = (location: LatestLocation) =>
      commit((current) => ({ ...current, latestLocation: location }), "Latest location updated");

    const setLatestHealthSnapshot = (snapshot: HealthSnapshot) =>
      commit((current) => ({ ...current, latestHealthSnapshot: snapshot }), "Wearable health synced");

    const setLatestWatchCue = (cue: WatchCue) => {
      void saveLiveWatchCue(cue);
      commit((current) => ({ ...current, latestWatchCue: cue }), "Lumo cue sent to watch");
    };

    const addWearEvent = (event: WearEvent) =>
      commit(
        (current) => ({
          ...current,
          wearEvents: [event, ...current.wearEvents],
          latestLocation:
            event.latitude && event.longitude
              ? {
                  patient_id: event.patient_id,
                  latitude: event.latitude,
                  longitude: event.longitude,
                  captured_at: event.timestamp,
                  source: "wearos"
                }
              : current.latestLocation
        }),
        "Wear OS event logged"
      );

    const runLakshmiConversation = (summary: ConversationSummary, transcript: string) => {
      const timestamp = new Date().toISOString();
      const event: MemoryEvent = {
        id: uid("event_conversation"),
        patient_id: DEMO_PATIENT_ID,
        event_type: "conversation",
        timestamp,
        source: "voice",
        location: "Ramaiah temple gate",
        people_involved: ["Lakshmi"],
        summary: summary.summary,
        raw_transcript: transcript,
        risk_score: 4,
        privacy_level: "care_circle",
        retention_policy: "saved",
        action_items: [summary.action_item]
      };
      commit(
        (current) => ({
          ...current,
          memoryEvents: [event, ...current.memoryEvents],
          people: current.people.map((person) =>
            person.id === "person_lakshmi"
              ? {
                  ...person,
                  last_seen_at: timestamp,
                  last_seen_location: "Ramaiah temple gate",
                  last_conversation_summary: summary.summary
                }
              : person
          )
        }),
        "Lakshmi conversation saved"
      );
    };

    const runMemoryJournal = (
      journal: {
        memory_topic: string;
        emotion: string;
        people: string[];
        location: string;
        summary: string;
        future_conversation_starter: string;
      },
      transcript: string
    ) => {
      const event: MemoryEvent = {
        id: uid("event_journal"),
        patient_id: DEMO_PATIENT_ID,
        event_type: "memory_journal",
        timestamp: new Date().toISOString(),
        source: "voice",
        location: journal.location || "Home",
        people_involved: journal.people.length ? journal.people : ["Rajamma"],
        summary: journal.summary,
        raw_transcript: transcript,
        risk_score: 2,
        privacy_level: "caregiver_only",
        retention_policy: "saved",
        action_items: [journal.future_conversation_starter]
      };
      addMemoryEvent(event);
    };

    const simulateWandering = () => {
      const timestamp = new Date().toISOString();
      const event: MemoryEvent = {
        id: uid("event_wander"),
        patient_id: DEMO_PATIENT_ID,
        event_type: "safe_zone_exit",
        timestamp,
        source: "gps",
        location: "MSRIT gate, 520m from home",
        people_involved: ["Rajamma"],
        summary: "Rajamma left the safe zone near MSRIT gate. Nearest safe point is Lakshmi, 120m away.",
        risk_score: 78,
        privacy_level: "emergency",
        retention_policy: "72_hours",
        action_items: ["Contact Ananya.", "Notify Lakshmi if available.", "Ask patient to wait near the shop."]
      };
      const alert: Alert = {
        id: uid("alert_wander"),
        patient_id: DEMO_PATIENT_ID,
        alert_type: "safe_zone_exit",
        severity: "high",
        message:
          "Rajamma left the safe zone at 11:42 AM. Last known location near MSRIT gate. Nearest safe point is Lakshmi neighbour, 120m away.",
        recipients: ["caregiver", "neighbour", "rwa"],
        status: "pending",
        created_at: timestamp,
        linked_memory_event_id: event.id
      };
      const task: CommunityTask = {
        id: uid("task_neighbour"),
        patient_id: DEMO_PATIENT_ID,
        alert_id: alert.id,
        assigned_role: "neighbour",
        assigned_to: "Lakshmi",
        task_title: "Check on Rajamma near temple gate",
        task_steps: [
          "Speak slowly and calmly.",
          "Do not argue or ask many questions.",
          "Keep Rajamma away from traffic.",
          "Tap reached, then wait for caregiver confirmation."
        ],
        status: "pending",
        created_at: timestamp
      };
      commit(
        (current) => ({
          ...current,
          memoryEvents: [event, ...current.memoryEvents],
          alerts: [alert, ...current.alerts],
          communityTasks: [task, ...current.communityTasks]
        }),
        "SafePath alert and CareCircle task created"
      );
      return { alert, task, event };
    };

    const markNeighbourTrained = (card: TrainingCard) => {
      addTraining({
        id: uid("training"),
        patient_id: DEMO_PATIENT_ID,
        role: "neighbour",
        resource_ids: ["carelearn_wandering_001", "carelearn_communication_001"],
        generated_card: card.role_specific_card,
        quiz_score: 5,
        completed_by: "Lakshmi",
        completed_at: new Date().toISOString(),
        event_context: "Safe zone exit near MSRIT gate"
      });
    };

    return {
      state,
      isFirebase,
      resetDemo: () =>
        commit(() => cloneSeed(isFirebase ? "firebase" : "demo"), "Demo state reset"),
      commit,
      addMemoryEvent,
      updatePerson,
      createAlert,
      resolveAlert,
      createTask,
      updateTask,
      addTraining,
      addDoctorReport,
      setLatestMobileFrame,
      setLatestLocation,
      setLatestHealthSnapshot,
      setLatestWatchCue,
      addWearEvent,
      runLakshmiConversation,
      runMemoryJournal,
      simulateWandering,
      markNeighbourTrained
    };
  }, [commit, isFirebase, state]);

  return <CareStoreContext.Provider value={value}>{children}</CareStoreContext.Provider>;
}

export function useCareStore() {
  const value = useContext(CareStoreContext);
  if (!value) throw new Error("useCareStore must be used inside CareStoreProvider");
  return value;
}
