import { MapContainer, TileLayer, Marker, useMapEvents } from "react-leaflet";
import L from "leaflet";

const pin = (color: string) =>
  L.divIcon({
    className: "",
    html: `<div style="width:34px;height:34px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:${color};border:3px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.4)"></div>`,
    iconSize: [34, 34],
    iconAnchor: [17, 34],
  });

function Clicks({ onPick }: { onPick: (lat: number, lng: number) => void }) {
  useMapEvents({ click: (e) => onPick(e.latlng.lat, e.latlng.lng) });
  return null;
}

export default function LocationPickerMap({ lat, lng, onPick, color = "#c8402b" }: { lat?: number | undefined; lng?: number | undefined; onPick: (lat: number, lng: number) => void; color?: string | undefined }) {
  const has = lat != null && lng != null && !!lat && !!lng;
  return (
    <MapContainer center={has ? [lat!, lng!] : [31.4, 35.0]} zoom={has ? 13 : 7} className="h-72 w-full">
      <TileLayer attribution="&copy; OpenStreetMap" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
      <Clicks onPick={onPick} />
      {has && (
        <Marker
          position={[lat!, lng!]}
          icon={pin(color)}
          draggable
          eventHandlers={{ dragend: (e) => { const p = (e.target as L.Marker).getLatLng(); onPick(p.lat, p.lng); } }}
        />
      )}
    </MapContainer>
  );
}
