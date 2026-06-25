import { NextResponse } from "next/server";
import { appendWearEvent, loadCareState, readLatestWatchCue, saveCareState } from "@/lib/watch-sync-server";
import { DEMO_PATIENT_ID } from "@/lib/seed";
import { uid } from "@/lib/utils";
import { assessGeofence, googleMapsLink } from "@/lib/geofence";
import type { AacCardResponse, Alert, AlertSeverity, MemoryEvent, WatchCue, WearEvent } from "@/lib/types";

interface AacCardDef {
  id: string;
  label: string;
  severity: AlertSeverity;
  action: "reassure" | "notify_caregiver" | "speak_location" | "show_help_card" | "speak_aloud";
}

const AAC_CARDS: AacCardDef[] = [
  { id: "confused", label: "I'm confused", severity: "low", action: "reassure" },
  { id: "need_help", label: "I need help", severity: "medium", action: "notify_caregiver" },
  { id: "call_careg", label: "Call my daughter", severity: "medium", action: "notify_caregiver" },
  { id: "where_am_i", label: "Where am I?", severity: "low", action: "speak_location" },
  { id: "scared", label: "I'm scared", severity: "high", action: "notify_caregiver" },
  { id: "help_card", label: "Show help card", severity: "low", action: "show_help_card" }
];

export async function GET() {
  return NextResponse.json({
    ok: true,
    cards: AAC_CARDS
  });
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const cardId = String(body.card_id || "");
  const cardLabel = String(body.card_label || "");
  const patientId = body.patient_id || DEMO_PATIENT_ID;
  const timestamp = body.timestamp || new Date().toISOString();
  const latitude = typeof body.latitude === "number" ? body.latitude : undefined;
  const longitude = typeof body.longitude === "number" ? body.longitude : undefined;

  const card = AAC_CARDS.find((c) => c.id === cardId) || AAC_CARDS[0];

  const state = await loadCareState();
  const patient = state.patients[0];
  const caregiver = state.caregivers[0];
  const location = state.latestLocation;

  const response = aacCardResponse(card, patient, caregiver, location);

  const wearEvent: WearEvent = {
    id: uid("wear_aac"),
    patient_id: patientId,
    type: "aac_card_tapped",
    timestamp,
    message: `AAC card tapped: "${cardLabel}". Action: ${card.action}.`,
    latitude,
    longitude
  };

  const memoryEvent: MemoryEvent = {
    id: uid("event_aac"),
    patient_id: patientId,
    event_type: "aac_card_tapped",
    timestamp,
    source: "wearos",
    location: location ? googleMapsLink(location) : "Watch AAC card",
    people_involved: [patient?.name || "Rajamma"],
    summary: `AAC card used: "${cardLabel}". Lumo replied: "${response.reply}"`,
    risk_score: card.severity === "high" ? 65 : card.severity === "medium" ? 35 : 12,
    privacy_level: "caregiver_only",
    retention_policy: "saved",
    action_items: [response.caregiver_notified ? "Caregiver notified via AAC card." : "AAC card logged."]
  };

  let alerts = state.alerts;
  if (response.caregiver_notified) {
    const alert: Alert = {
      id: uid("alert_aac"),
      patient_id: patientId,
      alert_type: card.severity === "high" ? "emergency" : "cognitive_dip",
      severity: card.severity,
      message: `${patient?.name || "Rajamma"} used AAC card "${cardLabel}" on Galaxy Watch. ${response.reply}`,
      recipients: ["caregiver"],
      status: "pending",
      created_at: timestamp,
      linked_memory_event_id: memoryEvent.id
    };
    alerts = [alert, ...alerts];
  }

  const watchCue: WatchCue = {
    id: uid("watch_cue_aac"),
    patient_id: patientId,
    cue: response.reply,
    source_event: "manual",
    created_at: timestamp,
    should_vibrate: response.should_vibrate,
    speak_mode: "native_tts"
  };

  await saveCareState({
    ...state,
    alerts,
    memoryEvents: [memoryEvent, ...state.memoryEvents],
    wearEvents: [wearEvent, ...(state.wearEvents || [])].slice(0, 30),
    latestWatchCue: watchCue
  });

  return NextResponse.json({
    ok: true,
    ...response,
    card: { id: card.id, label: card.label }
  });
}

function aacCardResponse(
  card: AacCardDef,
  patient: { name: string } | undefined,
  caregiver: { name: string; relation: string } | undefined,
  location: { latitude: number; longitude: number; geofence_status?: string; distance_from_home_m?: number } | undefined
): AacCardResponse {
  const patientName = patient?.name || "Rajamma";
  const caregiverName = caregiver?.name || "Ananya";
  const caregiverRelation = caregiver?.relation || "daughter";

  switch (card.action) {
    case "reassure":
      return {
        reply: `It is okay, ${patientName}. Take your time. Breathe slowly. I am here with you, and I am quietly letting ${caregiverName} know.`,
        should_speak: true,
        should_vibrate: false,
        should_show_help_card: false,
        caregiver_notified: true
      };

    case "notify_caregiver":
      if (card.id === "scared") {
        return {
          reply: `I understand you are scared, ${patientName}. I am telling ${caregiverName} right now. Please stay where you are and do not cross the road. Someone from your care circle will help you soon.`,
          should_speak: true,
          should_vibrate: true,
          should_show_help_card: true,
          caregiver_notified: true
        };
      }
      return {
        reply: `Okay, I am notifying ${caregiverName}, your ${caregiverRelation}, right now. Please stay where you are. Help is coming.`,
        should_speak: true,
        should_vibrate: true,
        should_show_help_card: true,
        caregiver_notified: true
      };

    case "speak_location": {
      const insideZone = location?.geofence_status === "inside";
      const distance = location?.distance_from_home_m
        ? `${Math.round(location.distance_from_home_m)} metres from home`
        : "nearby";
      const locationText = insideZone
        ? `You are at home or inside your safe zone. You are safe, ${patientName}.`
        : `Your last recorded location is ${distance}. You can tap Send GPS on the watch to update it. ${caregiverName} can see your location.`;
      return {
        reply: locationText,
        should_speak: true,
        should_vibrate: false,
        should_show_help_card: !insideZone,
        caregiver_notified: false
      };
    }

    case "show_help_card":
      return {
        reply: `I am showing your help card now. A bystander can scan it to help you. ${caregiverName} has been informed.`,
        should_speak: true,
        should_vibrate: false,
        should_show_help_card: true,
        caregiver_notified: true
      };

    case "speak_aloud":
      return {
        reply: card.label,
        should_speak: true,
        should_vibrate: false,
        should_show_help_card: false,
        caregiver_notified: false
      };

    default:
      return {
        reply: `I am here with you, ${patientName}. ${caregiverName} has been notified.`,
        should_speak: true,
        should_vibrate: false,
        should_show_help_card: false,
        caregiver_notified: true
      };
  }
}
