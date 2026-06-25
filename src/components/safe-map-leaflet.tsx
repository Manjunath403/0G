"use client";

import { useEffect, useMemo } from "react";
import L from "leaflet/dist/leaflet.js";
import { Circle, MapContainer, Marker, Popup, TileLayer, ZoomControl, useMap } from "react-leaflet";
import { safePathPlaces } from "@/lib/safepath";
import type { PlaceMemory } from "@/lib/types";
import type { SafeMapProps } from "./safe-map";

function markerTone(safety?: "safe" | "neutral" | "risky") {
  if (safety === "risky") return { bg: "#bc6f55", fg: "#fff8eb", label: "!" };
  if (safety === "neutral") return { bg: "#e9ba66", fg: "#24201c", label: "?" };
  return { bg: "#6f8b78", fg: "#fff8eb", label: "OK" };
}

function divIcon(html: string, className = "") {
  return L.divIcon({
    html,
    className,
    iconSize: [42, 42],
    iconAnchor: [21, 21],
    popupAnchor: [0, -18]
  });
}

function placeIcon(place: PlaceMemory) {
  const tone = markerTone(place.safety_level);
  return divIcon(
    `<div style="display:grid;width:36px;height:36px;place-items:center;border-radius:999px;border:3px solid #fffaf1;background:${tone.bg};color:${tone.fg};font-weight:900;box-shadow:0 12px 28px rgba(36,32,28,.25)">${tone.label}</div>`
  );
}

const patientIcon = divIcon(
  `<div style="display:grid;width:42px;height:42px;place-items:center;border-radius:999px;border:4px solid #fffaf1;background:#3f4d7a;color:#fff8eb;font-weight:900;box-shadow:0 18px 34px rgba(36,32,28,.32)">R</div>`
);

function ResizeMap() {
  const map = useMap();
  useEffect(() => {
    const id = window.setTimeout(() => map.invalidateSize(), 80);
    return () => window.clearTimeout(id);
  }, [map]);
  return null;
}

export function SafeMapLeaflet({ latestLocation, safeZoneRadius, places = [] }: SafeMapProps) {
  const mappedPlaces = useMemo(
    () => places.filter((place) => typeof place.latitude === "number" && typeof place.longitude === "number"),
    [places]
  );
  const homePlace = mappedPlaces.find((place) => place.type === "home");
  const homeCenter = homePlace ? { latitude: homePlace.latitude!, longitude: homePlace.longitude! } : safePathPlaces.home;
  const patient = latestLocation || {
    latitude: 13.0319,
    longitude: 77.5688,
    source: "simulated" as const,
    captured_at: new Date().toISOString(),
    patient_id: "patient_rajamma"
  };

  const positionedPlaces = mappedPlaces.length
    ? mappedPlaces
    : Object.values(safePathPlaces).map((place) => ({
        id: place.name,
        patient_id: "patient_rajamma",
        name: place.name,
        type: "park" as PlaceMemory["type"],
        location: place.name,
        latitude: place.latitude,
        longitude: place.longitude,
        safety_level: place.safety,
        notes: "",
        last_visit_at: "",
        usual_companions: []
      }));

  return (
    <div className="relative h-[560px] overflow-hidden rounded-b-[32px] bg-[#ede4d6]">
      <MapContainer
        center={[homeCenter.latitude, homeCenter.longitude]}
        zoom={16}
        minZoom={13}
        maxZoom={19}
        zoomControl={false}
        scrollWheelZoom
        dragging
        touchZoom
        doubleClickZoom
        className="h-full w-full"
        style={{ height: "100%", width: "100%" }}
      >
        <ResizeMap />
        <ZoomControl position="topright" />
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <Circle
          center={[homeCenter.latitude, homeCenter.longitude]}
          radius={safeZoneRadius}
          pathOptions={{ color: "#6f8b78", fillColor: "#6f8b78", fillOpacity: 0.14, weight: 2 }}
        />
        {positionedPlaces.map((place) => (
          <Marker key={place.id} position={[place.latitude!, place.longitude!]} icon={placeIcon(place)}>
            <Popup>
              <strong>{place.name}</strong>
              <br />
              {place.safety_level} place
              {place.notes ? (
                <>
                  <br />
                  {place.notes}
                </>
              ) : null}
            </Popup>
          </Marker>
        ))}
        <Marker position={[patient.latitude, patient.longitude]} icon={patientIcon}>
          <Popup>
            <strong>Rajamma</strong>
            <br />
            Latest source: {patient.source.replace(/_/g, " ")}
          </Popup>
        </Marker>
      </MapContainer>

      <div className="pointer-events-none absolute bottom-3 left-3 z-[450] rounded-full bg-[#fffaf1]/92 px-3 py-1 text-[10px] font-bold text-[#746b61] shadow-sm">
        Drag, pinch, scroll, or use + / - to explore
      </div>
    </div>
  );
}
