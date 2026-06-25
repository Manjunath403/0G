"use client";

/**
 * ZeroGSealButton — seals a care record to 0G Storage.
 *
 * Calls POST /api/zerog/seal with the record payload and displays the
 * returned Merkle root hash. The hash links to StorageScan so judges/doctors
 * can independently verify the data is on-chain.
 *
 * Shows a simulated-mode notice when ZEROG_PRIVATE_KEY is not configured
 * (demo-safe: works in all environments).
 */

import { useState } from "react";

interface SealPayload {
  record_type: string;
  record_id: string;
  patient_id: string;
  created_at: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: Record<string, any>;
}

interface SealResult {
  success: boolean;
  root_hash: string | null;
  explorer_url: string | null;
  bytes: number;
  simulated: boolean;
  sealed_at: string;
  error?: string;
}

type SealState = "idle" | "sealing" | "done" | "error";

export function ZeroGSealButton({
  payload,
  label = "Seal to 0G Storage",
}: {
  payload: SealPayload;
  label?: string;
}) {
  const [state, setState] = useState<SealState>("idle");
  const [result, setResult] = useState<SealResult | null>(null);

  async function handleSeal() {
    setState("sealing");
    try {
      const res = await fetch("/api/zerog/seal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data: SealResult = await res.json();
      setResult(data);
      setState(data.success ? "done" : "error");
    } catch (err) {
      setResult({
        success: false,
        root_hash: null,
        explorer_url: null,
        bytes: 0,
        simulated: false,
        sealed_at: new Date().toISOString(),
        error: err instanceof Error ? err.message : "Network error",
      });
      setState("error");
    }
  }

  // ── Idle state ──────────────────────────────────────────────────────────
  if (state === "idle") {
    return (
      <button
        id="zerog-seal-btn"
        onClick={handleSeal}
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: "8px",
          padding: "8px 16px",
          borderRadius: "8px",
          border: "1px solid rgba(139,92,246,0.5)",
          background: "rgba(139,92,246,0.12)",
          color: "#a78bfa",
          fontSize: "13px",
          fontWeight: 600,
          cursor: "pointer",
          transition: "all 0.2s ease",
          letterSpacing: "0.01em",
        }}
        onMouseEnter={(e) => {
          (e.currentTarget as HTMLButtonElement).style.background =
            "rgba(139,92,246,0.22)";
        }}
        onMouseLeave={(e) => {
          (e.currentTarget as HTMLButtonElement).style.background =
            "rgba(139,92,246,0.12)";
        }}
      >
        <span style={{ fontSize: "16px" }}>🔒</span>
        {label}
        <span
          style={{
            fontSize: "10px",
            padding: "1px 5px",
            borderRadius: "4px",
            background: "rgba(139,92,246,0.2)",
            fontFamily: "monospace",
          }}
        >
          0G
        </span>
      </button>
    );
  }

  // ── Sealing in progress ─────────────────────────────────────────────────
  if (state === "sealing") {
    return (
      <div
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: "8px",
          padding: "8px 16px",
          borderRadius: "8px",
          border: "1px solid rgba(139,92,246,0.3)",
          background: "rgba(139,92,246,0.08)",
          color: "#a78bfa",
          fontSize: "13px",
          fontWeight: 600,
        }}
      >
        <span style={{ animation: "zerog-spin 1s linear infinite", display: "inline-block" }}>⚙️</span>
        Sealing to 0G Storage…
        <style>{`@keyframes zerog-spin { to { transform: rotate(360deg); } }`}</style>
      </div>
    );
  }

  // ── Done / Error ────────────────────────────────────────────────────────
  if (!result) return null;

  const shortHash = result.root_hash
    ? result.root_hash.slice(0, 10) + "…" + result.root_hash.slice(-6)
    : null;

  return (
    <div
      style={{
        borderRadius: "10px",
        border: `1px solid ${result.success ? "rgba(139,92,246,0.4)" : "rgba(239,68,68,0.4)"}`,
        background: result.success ? "rgba(139,92,246,0.08)" : "rgba(239,68,68,0.08)",
        padding: "12px 16px",
        fontSize: "13px",
        display: "flex",
        flexDirection: "column",
        gap: "8px",
        maxWidth: "520px",
      }}
    >
      {/* Status row */}
      <div style={{ display: "flex", alignItems: "center", gap: "8px", fontWeight: 600 }}>
        <span>{result.success ? "✅" : "❌"}</span>
        <span style={{ color: result.success ? "#a78bfa" : "#f87171" }}>
          {result.success
            ? result.simulated
              ? "Sealed (Demo Mode — add ZEROG_PRIVATE_KEY for real chain upload)"
              : "Sealed to 0G Storage ✓"
            : "Seal failed"}
        </span>
      </div>

      {/* Hash row */}
      {result.root_hash && (
        <div
          style={{
            background: "rgba(0,0,0,0.25)",
            borderRadius: "6px",
            padding: "8px 10px",
            fontFamily: "monospace",
            fontSize: "11px",
            display: "flex",
            alignItems: "center",
            gap: "8px",
            flexWrap: "wrap",
          }}
        >
          <span style={{ color: "#9ca3af" }}>Root Hash:</span>
          <span
            id="zerog-root-hash"
            style={{ color: "#c4b5fd", wordBreak: "break-all" }}
          >
            {result.root_hash}
          </span>
        </div>
      )}

      {/* Explorer link + metadata */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "12px",
          flexWrap: "wrap",
          fontSize: "12px",
          color: "#9ca3af",
        }}
      >
        {result.explorer_url && (
          <a
            href={result.explorer_url}
            target="_blank"
            rel="noopener noreferrer"
            id="zerog-explorer-link"
            style={{
              color: "#8b5cf6",
              textDecoration: "none",
              fontWeight: 600,
              display: "inline-flex",
              alignItems: "center",
              gap: "4px",
            }}
          >
            🔍 View on StorageScan ↗
          </a>
        )}
        <span>{result.bytes.toLocaleString()} bytes</span>
        <span>{new Date(result.sealed_at).toLocaleTimeString()}</span>
        {result.simulated && (
          <span
            style={{
              color: "#f59e0b",
              fontFamily: "monospace",
              fontSize: "10px",
              padding: "1px 5px",
              borderRadius: "4px",
              background: "rgba(245,158,11,0.15)",
              border: "1px solid rgba(245,158,11,0.3)",
            }}
          >
            DEMO
          </span>
        )}
      </div>

      {/* Retry */}
      <button
        onClick={() => { setState("idle"); setResult(null); }}
        style={{
          alignSelf: "flex-start",
          fontSize: "11px",
          color: "#6b7280",
          background: "none",
          border: "none",
          cursor: "pointer",
          padding: 0,
          textDecoration: "underline",
        }}
      >
        Seal again
      </button>
    </div>
  );
}

export default ZeroGSealButton;
