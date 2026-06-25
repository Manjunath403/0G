"use client";

/**
 * ZeroGProviderBadge — shows which AI provider is currently active.
 *
 * Fetches /api/watch/talk-health and renders a pill badge that indicates
 * whether Lumo is running on:
 *   • 🟣 0G Compute (decentralised GPU)
 *   • ✨ Gemini 2.5 Flash
 *   • 💻 Local Gemma
 *   • 🔵 Demo Mode
 *
 * Used on the /patient and /watch pages.
 */

import { useEffect, useState } from "react";

type ProviderInfo = {
  provider: string;
  model?: string;
  zerog_compute?: { configured: boolean; model: string };
  gemini?: { configured: boolean; model: string };
};

type BadgeVariant = "zerog" | "0G Compute" | "ollama" | "mock";

const VARIANT_STYLES: Record<BadgeVariant, { bg: string; border: string; dot: string; label: string; emoji: string }> = {
  zerog: {
    bg: "rgba(139,92,246,0.15)",
    border: "rgba(139,92,246,0.5)",
    dot: "#8b5cf6",
    label: "0G Compute",
    emoji: "🟣",
  },
  gemini: {
    bg: "rgba(59,130,246,0.12)",
    border: "rgba(59,130,246,0.4)",
    dot: "#3b82f6",
    label: "0G Compute",
    emoji: "✨",
  },
  ollama: {
    bg: "rgba(16,185,129,0.12)",
    border: "rgba(16,185,129,0.4)",
    dot: "#10b981",
    label: "Local Gemma",
    emoji: "💻",
  },
  mock: {
    bg: "rgba(107,114,128,0.12)",
    border: "rgba(107,114,128,0.4)",
    dot: "#6b7280",
    label: "Demo Mode",
    emoji: "🔵",
  },
};

function getVariant(info: ProviderInfo | null): BadgeVariant {
  if (!info) return "mock";
  if (info.provider === "zerog_compute") return "zerog";
  if (info.provider === "0G Compute") return "0G Compute";
  if (info.provider === "ollama") return "ollama";
  // If Gemini is configured, show gemini even in auto mode
  if (info.gemini?.configured) return "0G Compute";
  // If 0G is configured as the second tier, show it as secondary
  if (info.zerog_compute?.configured) return "zerog";
  return "mock";
}

export function ZeroGProviderBadge({
  compact = false,
}: {
  compact?: boolean;
}) {
  const [info, setInfo] = useState<ProviderInfo | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/watch/talk-health")
      .then((r) => r.json())
      .then((data: ProviderInfo) => {
        setInfo(data);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  const variant = getVariant(info);
  const style = VARIANT_STYLES[variant];

  if (compact) {
    return (
      <span
        title={`AI: ${style.label}${info?.model ? ` — ${info.model}` : ""}`}
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: "5px",
          padding: "3px 8px",
          borderRadius: "999px",
          fontSize: "11px",
          fontWeight: 600,
          fontFamily: "monospace",
          background: style.bg,
          border: `1px solid ${style.border}`,
          color: "#000000",
          whiteSpace: "nowrap",
          opacity: loading ? 0.5 : 1,
          transition: "opacity 0.3s",
        }}
      >
        <span
          style={{
            width: 6,
            height: 6,
            borderRadius: "50%",
            background: style.dot,
            flexShrink: 0,
          }}
        />
        {style.emoji} {style.label}
      </span>
    );
  }

  return (
    <div
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: "8px",
        padding: "6px 12px",
        borderRadius: "999px",
        fontSize: "12px",
        fontWeight: 600,
        background: style.bg,
        border: `1px solid ${style.border}`,
        color: "#000000",
        whiteSpace: "nowrap",
        opacity: loading ? 0.5 : 1,
        transition: "opacity 0.3s ease",
        letterSpacing: "0.02em",
      }}
    >
      {/* Animated pulse dot */}
      <span style={{ position: "relative", display: "inline-flex", alignItems: "center" }}>
        <span
          style={{
            width: 8,
            height: 8,
            borderRadius: "50%",
            background: style.dot,
            display: "block",
          }}
        />
        {!loading && (
          <span
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              width: 8,
              height: 8,
              borderRadius: "50%",
              background: style.dot,
              opacity: 0.4,
              animation: "zerog-pulse 2s ease-in-out infinite",
            }}
          />
        )}
      </span>

      <span>
        {style.emoji} Powered by <strong>{style.label}</strong>
        {info?.model && variant === "zerog" && (
          <span
            style={{
              marginLeft: 4,
              fontWeight: 400,
              opacity: 0.7,
              fontSize: "10px",
              fontFamily: "monospace",
            }}
          >
            ({info.model.split("/").pop()})
          </span>
        )}
      </span>

      {/* 0G branding link */}
      {variant === "zerog" && (
        <a
          href="https://0g.ai"
          target="_blank"
          rel="noopener noreferrer"
          style={{
            color: style.dot,
            textDecoration: "none",
            fontSize: "10px",
            opacity: 0.8,
            fontFamily: "monospace",
            marginLeft: 2,
          }}
          title="Learn about 0G Decentralized AI"
        >
          ↗ 0g.ai
        </a>
      )}

      <style>{`
        @keyframes zerog-pulse {
          0%, 100% { transform: scale(1); opacity: 0.4; }
          50% { transform: scale(2.2); opacity: 0; }
        }
      `}</style>
    </div>
  );
}

export default ZeroGProviderBadge;
