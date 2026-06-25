import { NextResponse } from "next/server";
import { getZeroGComputeHealth } from "@/lib/ai/zerog-compute";
import { getZeroGStorageConfig, hasZeroGStorage } from "@/lib/zerog-storage";

/**
 * GET /api/zerog/health
 *
 * Returns the configuration status of all 0G ecosystem integrations:
 * - 0G Compute Router (AI inference)
 * - 0G Storage (care record archival)
 *
 * Used by the UI to show the provider badge and seal button state.
 */
export async function GET() {
  const compute = getZeroGComputeHealth();
  const storage = getZeroGStorageConfig();

  return NextResponse.json({
    ok: true,
    timestamp: new Date().toISOString(),
    compute: {
      configured: compute.configured,
      model: compute.model,
      base_url: compute.base_url,
      status: compute.configured ? "ready" : "not_configured",
    },
    storage: {
      configured: hasZeroGStorage(),
      node: storage.storage_node,
      explorer: storage.explorer_base,
      status: hasZeroGStorage() ? "ready" : "demo_mode",
    },
    network: "galileo_testnet",
    docs: "https://docs.0g.ai/developer-hub",
  });
}
