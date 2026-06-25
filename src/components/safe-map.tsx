"use client";

import dynamic from "next/dynamic";
import type { LatestLocation, PlaceMemory } from "@/lib/types";

export interface SafeMapProps {
  latestLocation?: LatestLocation;
  safeZoneRadius: number;
  places?: PlaceMemory[];
}

const SafeMapLeaflet = dynamic(() => import("./safe-map-leaflet").then((module) => module.SafeMapLeaflet), {
  ssr: false,
  loading: () => (
    <div className="grid h-[560px] place-items-center rounded-b-[32px] bg-[#ede4d6] text-sm font-semibold text-[#746b61]">
      Loading interactive map...
    </div>
  )
});

export function SafeMap(props: SafeMapProps) {
  return <SafeMapLeaflet {...props} />;
}
