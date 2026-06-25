import { NextResponse } from "next/server";
import { sealCareRecord } from "@/lib/zerog-storage";
import type { CareRecordPayload } from "@/lib/zerog-storage";

/**
 * POST /api/zerog/seal
 *
 * Seals a care record to 0G Storage (decentralised, content-addressed).
 * Returns the Merkle root hash that uniquely identifies the sealed payload.
 *
 * Request body:
 * {
 *   record_type: "doctor_report" | "memory_event" | "sos_log" | ...,
 *   record_id:   string,       // e.g. the Firestore document ID
 *   patient_id:  string,
 *   created_at:  string,       // ISO timestamp of the original record
 *   data:        object        // the full record payload to archive
 * }
 *
 * Response:
 * {
 *   success:      boolean,
 *   root_hash:    string,      // 0x... Merkle root (real or simulated)
 *   explorer_url: string,      // storagescan-galileo.0g.ai link
 *   bytes:        number,
 *   simulated:    boolean,     // true when ZEROG_PRIVATE_KEY is absent
 *   sealed_at:    string
 * }
 */
export async function POST(request: Request) {
  let body: Partial<CareRecordPayload>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, error: "Invalid JSON body." },
      { status: 400 }
    );
  }

  // Validate required fields
  if (!body.record_type || !body.record_id || !body.patient_id) {
    return NextResponse.json(
      {
        success: false,
        error:
          "Missing required fields: record_type, record_id, patient_id.",
      },
      { status: 400 }
    );
  }

  const payload: CareRecordPayload = {
    record_type: body.record_type,
    record_id: body.record_id,
    patient_id: body.patient_id,
    created_at: body.created_at || new Date().toISOString(),
    data: body.data || {},
    sealed_by: "caregrid_caregiver",
  };

  const result = await sealCareRecord(payload);

  // Return 200 even for simulated results — the UI handles the distinction.
  return NextResponse.json(result, { status: 200 });
}
