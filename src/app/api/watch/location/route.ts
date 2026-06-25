import { NextResponse } from "next/server";
import { appendWearEvent } from "@/lib/watch-sync-server";
import type { WearEvent } from "@/lib/types";

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const event: WearEvent = {
    id: body.id || `wear_${Date.now()}`,
    patient_id: body.patient_id || "patient_rajamma",
    type: "location_ping",
    timestamp: body.timestamp || new Date().toISOString(),
    message: body.message || "Galaxy Watch GPS ping received.",
    latitude: typeof body.latitude === "number" ? body.latitude : undefined,
    longitude: typeof body.longitude === "number" ? body.longitude : undefined
  };
  const { stored, geofence, sosDelivery } = await appendWearEvent(event);
  return NextResponse.json({
    ok: true,
    stored,
    type: "location_ping",
    patient_id: event.patient_id,
    latitude: event.latitude ?? null,
    longitude: event.longitude ?? null,
    message: geofence?.should_sos ? "Watch GPS ping received. SOS workflow triggered." : "Watch GPS ping received.",
    geofence,
    sos_delivery: sosDelivery,
    event,
    received_at: new Date().toISOString()
  });
}
