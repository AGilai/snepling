import { useState } from "react";
import { MapContainer, TileLayer, Marker, Popup, useMapEvents } from "react-leaflet";
import L from "leaflet";
import { Link } from "@tanstack/react-router";
import type { Spot } from "@/data/spots";

const colors = { קל: "#2f8f5b", בינוני: "#d99a1e", קשה: "#c8402b" } as const;

function icon(d: Spot["difficulty"]) {
  return L.divIcon({
    className: "",
    html: `<div style="width:30px;height:30px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:${colors[d]};border:3px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.4)"></div>`,
    iconSize: [30, 30],
    iconAnchor: [15, 30],
  });
}

function clusterIcon(n: number) {
  const d = Math.round(30 + Math.min(n, 30) * 4);
  return L.divIcon({
    className: "",
    html: `<div style="width:${d}px;height:${d}px;border-radius:50%;background:#1f2937;color:#fff;border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;font:800 16px sans-serif">${n}</div>`,
    iconSize: [d, d],
    iconAnchor: [d / 2, d / 2],
  });
}

const RADIUS_PX = 40;

function Points({ spots }: { spots: Spot[] }) {
  const map = useMapEvents({ zoomend: () => setZoom(map.getZoom()) });
  const [zoom, setZoom] = useState(map.getZoom());
  const groups: { lat: number; lng: number; items: Spot[]; p: L.Point }[] = [];
  for (const s of spots) {
    const p = map.project([s.lat, s.lng], zoom);
    const g = groups.find((x) => x.p.distanceTo(p) < RADIUS_PX);
    if (g) g.items.push(s);
    else groups.push({ lat: s.lat, lng: s.lng, items: [s], p });
  }
  return (
    <>
      {groups.map((g) => {
        if (g.items.length === 1) {
          const s = g.items[0]!;
          return (
            <Marker key={s.id} position={[s.lat, s.lng]} icon={icon(s.difficulty)}>
              <Popup>
                <div dir="rtl" className="text-right font-sans">
                  <div className="text-base font-bold">{s.name}</div>
                  <div className="mb-2 text-sm">{s.region} · {s.difficulty}</div>
                  <Link to="/spots/$id" params={{ id: s.id }} className="font-bold text-primary">לפרטי המסלול ←</Link>
                </div>
              </Popup>
            </Marker>
          );
        }
        const bounds = L.latLngBounds(g.items.map((s) => [s.lat, s.lng] as [number, number]));
        return (
          <Marker
            key={g.items.map((s) => s.id).join("|")}
            position={[g.items.reduce((a, s) => a + s.lat, 0) / g.items.length, g.items.reduce((a, s) => a + s.lng, 0) / g.items.length]}
            icon={clusterIcon(g.items.length)}
            title={`${g.items.length} נקודות סנפלינג — לחצו להגדלה`}
            eventHandlers={{ click: () => map.fitBounds(bounds.pad(0.5), { maxZoom: 16 }) }}
          />
        );
      })}
    </>
  );
}

export default function SpotsMap({ spots }: { spots: Spot[] }) {
  return (
    <MapContainer center={[31.4, 35.0]} zoom={7} scrollWheelZoom={false} className="h-full w-full">
      <TileLayer attribution="&copy; OpenStreetMap" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
      <Points spots={spots} />
    </MapContainer>
  );
}
