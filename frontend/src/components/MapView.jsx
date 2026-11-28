import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import L from 'leaflet';
import {
  Circle, CircleMarker, LayerGroup, LayersControl, MapContainer, Marker, Polyline, Popup, ScaleControl, TileLayer, Tooltip,
  ZoomControl, useMap, useMapEvents,
} from 'react-leaflet';
import { BALI_CENTER, distKm, fmtKm, nearestTo } from '../geo';
import { bucketOf, refColor, refRadius, refScore, refStroke } from '../reference';

// Fingers are less precise than a mouse: enlarge the tap area of the Reference circles
if (window.matchMedia('(pointer: coarse)').matches) L.Canvas.mergeOptions({ tolerance: 8 });

const FAR_ZOOM = 12; // below this, phones hide the name labels (see .labels-far)

const BASE_LAYERS = [ // OpenStreetMap is the default; the Google tiles are unofficial (no API key)
  { name: 'OpenStreetMap', url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' },
  { name: 'Google Maps', url: 'https://mt{s}.google.com/vt/lyrs=m&hl=en&x={x}&y={y}&z={z}', subdomains: '0123', maxZoom: 21, attribution: 'Map data &copy; Google' },
  { name: 'Google Satellite', url: 'https://mt{s}.google.com/vt/lyrs=y&hl=en&x={x}&y={y}&z={z}', subdomains: '0123', maxZoom: 21, attribution: 'Imagery &copy; Google' },
  { name: 'Esri Streets', url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', maxZoom: 19, attribution: 'Tiles &copy; Esri' },
];

const iconCache = new Map();
function pinIcon(color, label, selected) {
  const key = `${color}|${label}|${selected}`;
  if (iconCache.has(key)) return iconCache.get(key);
  const k = selected ? 1.25 : 1;
  const w = 30 * k;
  const h = 40 * k;
  const text = String(label);
  const icon = L.divIcon({
    className: 'pin',
    iconSize: [w, h],
    iconAnchor: [w / 2, h],
    html: `<svg viewBox="0 0 30 40" width="${w}" height="${h}">
      <path d="M15 39C15 39 28 25.7 28 15A13 13 0 0 0 2 15C2 25.7 15 39 15 39Z" fill="${color}" stroke="#fff" stroke-width="2"/>
      <circle cx="15" cy="15" r="9" fill="#fff"/>
      <text x="15" y="19" text-anchor="middle" font-size="${text.length > 2 ? 8.5 : 11}" font-weight="700"
        font-family="system-ui, sans-serif" fill="${color}">${text}</text>
    </svg>`,
  });
  iconCache.set(key, icon);
  return icon;
}

const RINGS = [ // drawn largest first
  { km: 20, line: '#d97706', fill: '#f59e0b', fillOpacity: 0.06 },
  { km: 10, line: '#0d9488', fill: '#14b8a6', fillOpacity: 0.09 },
];
const ringLabel = (r) => L.divIcon({
  className: 'ring-label', iconSize: [52, 20], iconAnchor: [26, 10],
  html: `<span style="color:${r.line};border-color:${r.line}">${r.km} km</span>`,
});
const RING_ICONS = Object.fromEntries(RINGS.map((r) => [r.km, ringLabel(r)]));
const TARGET_ICON = L.divIcon({ className: 'target-marker', iconSize: [24, 24], iconAnchor: [12, 12], html: '<span class="target-dot"></span>' });

const cinemaIcons = new Map();
function cinemaIcon(match, sel) {
  const key = `${match}|${sel}`;
  if (!cinemaIcons.has(key)) {
    const s = sel ? 38 : 30;
    cinemaIcons.set(key, L.divIcon({
      className: 'cin-marker-wrap', iconSize: [s, s], iconAnchor: [s / 2, s / 2],
      html: `<span class="cin-marker${match ? ' on' : ''}${sel ? ' sel' : ''}">🎬</span>`,
    }));
  }
  return cinemaIcons.get(key);
}

const ME_ICON = L.divIcon({ className: 'me-marker', iconSize: [22, 22], iconAnchor: [11, 11], html: '<span class="me-dot"></span>' });

/** "Show my location" button, as a Leaflet control under the layer switcher. */
function LocateControl({ active, busy, onClick, area, rings, onToggleRings, nearby, refOn, onShowRef }) {
  const map = useMap();
  const [el, setEl] = useState(null);
  const [info, setInfo] = useState(false);
  useEffect(() => { if (!active) setInfo(false); }, [active]);
  useEffect(() => {
    const Ctl = L.Control.extend({
      onAdd() {
        const div = L.DomUtil.create('div', 'leaflet-bar locate-ctl');
        L.DomEvent.disableClickPropagation(div);
        L.DomEvent.disableScrollPropagation(div);
        return div;
      },
    });
    const ctl = new Ctl({ position: 'topright' }).addTo(map);
    setEl(ctl.getContainer());
    return () => ctl.remove();
  }, [map]);
  if (!el) return null;
  return createPortal(
    <>
    <button type="button" className={'locate-btn' + (active ? ' on' : '') + (busy ? ' busy' : '')} onClick={onClick}
      title={active ? 'Center on my location' : 'Show my location'} aria-label="Show my location">
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
        <circle cx="12" cy="12" r="7.5" fill="none" stroke="currentColor" strokeWidth="2" />
        <circle cx="12" cy="12" r="3.2" fill={active ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" />
        <path d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
    </button>
    {active && (
      <button type="button" className={'locate-btn rings-btn' + (rings ? ' on' : '')} onClick={onToggleRings}
        title={rings ? 'Hide the 10 / 20 km rings' : 'Show 10 / 20 km rings around me'} aria-label="10 and 20 km rings" aria-pressed={rings}>
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
          <circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" strokeWidth="1.8" strokeDasharray="3 2.4" />
          <circle cx="12" cy="12" r="5.6" fill="none" stroke="currentColor" strokeWidth="1.8" />
          <circle cx="12" cy="12" r="1.8" fill="currentColor" />
        </svg>
      </button>
    )}
    {active && (
      <button type="button" className={'locate-btn info-btn' + (info ? ' on' : '')} onClick={() => setInfo((v) => !v)}
        title="Where am I? (area, district, regency)" aria-label="Where am I" aria-expanded={info}>
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
          <circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" strokeWidth="2" />
          <path d="M12 11v6" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="12" cy="7.4" r="1.5" fill="currentColor" />
        </svg>
      </button>
    )}
    {active && info && <AreaCard area={area} nearby={nearby} refOn={refOn} onShowRef={onShowRef} onClose={() => setInfo(false)} />}
    </>,
    el,
  );
}

function AreaCard({ area, nearby, refOn, onShowRef, onClose }) {
  const rows = area ? [
    ['Village · Desa', area.village],
    ['District · Kecamatan', area.district],
    [area.regencyKind === 'city' ? 'City · Kota' : 'Regency · Kabupaten', area.regency],
    ['Province', area.province],
  ].filter(([, v]) => v) : [];
  const title = area && (area.village || area.district || area.regency || area.province || area.country);
  return (
    <div className="area-card" role="status" aria-live="polite">
      <div className="area-head">
        <span className="area-kicker">📍 You are in</span>
        <button type="button" className="area-x" onClick={onClose} aria-label="Close">✕</button>
      </div>
      {title ? (
        <>
          <div className="area-title">{title}</div>
          {area.road && <div className="area-road">on {area.road}</div>}
          <dl className="area-rows">
            {rows.map(([k, v]) => (<div key={k}><dt>{k}</dt><dd>{v}</dd></div>))}
          </dl>
        </>
      ) : (
        <div className="area-title muted">{area?.failed ? 'Could not look up this area' : 'Finding your area…'}</div>
      )}
      {nearby && (
        <div className="area-near">
          <div className="area-near-h">Nearby</div>
          {RINGS.slice().reverse().map((r) => (
            <div key={r.km} className="area-near-row">
              <span className="ring-swatch" style={{ borderColor: r.line, background: `${r.fill}33` }} />
              <span>Within {r.km} km</span>
              <b>
                {nearby.loaded ? `${nearby[`ref${r.km}`]} popular` : '…'}
                {nearby[`pins${r.km}`] ? ` · ${nearby[`pins${r.km}`]} pinned` : ''}
              </b>
            </div>
          ))}
          {!refOn && nearby.ref20 > 0 && (
            <button type="button" className="btn sm full area-show" onClick={onShowRef}>⭐ Show popular places</button>
          )}
        </div>
      )}
      <div className="area-foot">
        <span className={'live-dot' + (area?.loading ? ' busy' : '')} />
        {area?.loading ? 'Updating…' : 'Live · updates as you move'}
      </div>
    </div>
  );
}

function MapEvents({ onBaseLayerChange, onContextMenu, onMapClick }) {
  const map = useMapEvents({
    click: onMapClick,
    zoomend: () => map.getContainer().classList.toggle('labels-far', map.getZoom() < FAR_ZOOM),
    baselayerchange: (e) => onBaseLayerChange(e.name),
    contextmenu: (e) => onContextMenu(e.latlng),
  });
  useEffect(() => {
    const el = map.getContainer();
    el.classList.toggle('labels-far', map.getZoom() < FAR_ZOOM);
    // Leaflet caches the container size: re-measure on rotation, and if the CSS arrived after the map was created
    const ro = new ResizeObserver(() => map.invalidateSize({ pan: false }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [map]);
  return null;
}

export default function MapView({
  setMap, pins, groupOf, isHidden, selectedPinId, onSelectPin, onMovePin, showLabels,
  baseLayer, onBaseLayerChange, preview, refPlaces, selectedRefId, onSelectRef, onPinHere, onMapClick, isMobile,
  me, area, locating, onLocate, onStopLocate, rings, onToggleRings, nearby, refOn, onShowRef,
  target, route, onMoveTarget, cinemas, selectedCinema, onSelectCinema,
}) {
  const [ctx, setCtx] = useState(null); // { pos, me } popup: right-click / long-press, or a tap on my location
  const visiblePins = useMemo(() => pins.filter((p) => !isHidden(groupOf(p))), [pins, groupOf, isHidden]);
  const selected = pins.find((p) => p.id === selectedPinId);
  const links = selected && !isHidden(groupOf(selected)) ? nearestTo(selected, 3, visiblePins) : [];
  const sortedRef = useMemo(
    // draw strongest last so they sit on top
    () => (refPlaces || []).map((p) => ({ p, s: refScore(p), b: bucketOf(p.category) })).sort((a, b) => a.s - b.s),
    [refPlaces],
  );
  const initialLayer = BASE_LAYERS.some((l) => l.name === baseLayer) ? baseLayer : 'OpenStreetMap';

  return (
    <MapContainer ref={setMap} center={BALI_CENTER} zoom={10} preferCanvas zoomControl={false} className="map">
      {!isMobile && <ZoomControl position="topleft" />}
      <LayersControl position="topright">
        {BASE_LAYERS.map((l) => (
          <LayersControl.BaseLayer key={l.name} name={l.name} checked={l.name === initialLayer}>
            <TileLayer url={l.url} subdomains={l.subdomains || 'abc'} maxZoom={l.maxZoom} attribution={l.attribution} />
          </LayersControl.BaseLayer>
        ))}
      </LayersControl>
      <LocateControl active={!!me} busy={locating && !me} onClick={onLocate} area={area}
        rings={rings} onToggleRings={onToggleRings} nearby={nearby} refOn={refOn} onShowRef={onShowRef} />
      <ScaleControl imperial={false} />
      <MapEvents onBaseLayerChange={onBaseLayerChange} onContextMenu={(pos) => setCtx({ pos })}
        onMapClick={(e) => { if (!ctx) onMapClick(e); }} />

      {me && rings && RINGS.map((r) => (
        <Circle key={r.km} center={[me.lat, me.lng]} radius={r.km * 1000} interactive={false}
          pathOptions={{ color: r.line, weight: 1.5, opacity: 0.6, dashArray: '7 6', fillColor: r.fill, fillOpacity: r.fillOpacity }} />
      ))}
      {me && rings && RINGS.map((r) => (
        <Marker key={r.km} position={[me.lat + r.km / 111.32, me.lng]} icon={RING_ICONS[r.km]}
          interactive={false} keyboard={false} />
      ))}

      {refPlaces && (
        <LayerGroup>
          {sortedRef.map(({ p, s, b }) => {
            const sel = p.id === selectedRefId;
            return (
              <CircleMarker
                key={p.id}
                center={[p.lat, p.lng]}
                bubblingMouseEvents={false}
                radius={refRadius(s) + (sel ? 4 : 0)}
                pathOptions={{
                  color: sel ? '#0f172a' : refStroke(b), weight: sel ? 3 : 1, opacity: sel ? 1 : 0.55,
                  fillColor: refColor(s, b), fillOpacity: 0.92,
                }}
                eventHandlers={{ click: () => onSelectRef(p.id) }}
              >
                <Tooltip direction="top" offset={[0, -8]} className="pin-label">
                  {p.name} · {p.rating}★ ({p.review_count.toLocaleString('en')}){me ? ` · ${fmtKm(distKm(me, p))} from you` : ''}
                </Tooltip>
              </CircleMarker>
            );
          })}
        </LayerGroup>
      )}

      {links.map(({ place: o, d }) => (
        <Polyline
          key={`${selected.id}-${o.id}`}
          interactive={false}
          positions={[[selected.lat, selected.lng], [o.lat, o.lng]]}
          pathOptions={{ color: groupOf(selected).color, weight: 3, opacity: 0.85, dashArray: '6 7' }}
        >
          <Tooltip permanent direction="center" className="dist-label">{fmtKm(d)}</Tooltip>
        </Polyline>
      ))}

      {pins.map((p, i) => {
        const g = groupOf(p);
        if (isHidden(g)) return null;
        const sel = p.id === selectedPinId;
        return (
          <Marker
            key={`${p.id}-${sel}-${showLabels}`}
            position={[p.lat, p.lng]}
            icon={pinIcon(g.color, i + 1, sel)}
            draggable={sel}
            zIndexOffset={sel ? 1000 : 0}
            riseOnHover
            eventHandlers={{
              click: () => onSelectPin(p.id, false),
              dragend: (e) => onMovePin(p, e.target.getLatLng()),
            }}
          >
            <Tooltip permanent={showLabels || sel} direction="top" offset={[0, sel ? -50 : -40]}
              className={'pin-label' + (sel ? ' sel' : '')}>
              {p.name}
            </Tooltip>
          </Marker>
        );
      })}

      {cinemas && cinemas.map((c) => {
        const sel = c.id === selectedCinema;
        return (
          <Marker key={`cin-${c.id}-${c.match}-${sel}`} position={[c.lat, c.lng]} icon={cinemaIcon(c.match, sel)}
            title={c.address ? `${c.name} — ${c.address}` : c.name}
            zIndexOffset={sel ? 950 : c.match ? 800 : 300} eventHandlers={{ click: () => onSelectCinema(c) }}>
            <Tooltip permanent={c.match || sel} direction="top" offset={[0, sel ? -20 : -16]}
              className={'pin-label cinema-label' + (c.match ? ' match' : '') + (sel ? ' sel' : '')}>
              <span>{c.name}{c.next ? ` · next ${c.next}` : ''}</span>
              {/* the full address on the selected cinema, and in the hover label of the others */}
              {c.address && (sel || !c.match) && <span className="cin-addr">📍 {c.address}</span>}
            </Tooltip>
          </Marker>
        );
      })}

      {preview && (
        <CircleMarker key={`${preview.lat},${preview.lng}`} center={[preview.lat, preview.lng]} radius={10}
          pathOptions={{ color: '#0ea5e9', weight: 4, fillColor: '#fff', fillOpacity: 1 }}>
          <Tooltip permanent direction="top" offset={[0, -12]} className="pin-label preview">{preview.name}</Tooltip>
        </CircleMarker>
      )}

      {target && me && (
        route?.coords ? (
          <>
            <Polyline positions={route.coords} interactive={false} pathOptions={{ color: '#fff', weight: 9, opacity: 0.9 }} />
            <Polyline positions={route.coords} interactive={false} pathOptions={{ color: '#1a73e8', weight: 5, opacity: 0.95 }} />
          </>
        ) : (
          <Polyline positions={[[me.lat, me.lng], [target.lat, target.lng]]} interactive={false}
            pathOptions={{ color: '#64748b', weight: 2, opacity: 0.8, dashArray: '4 6' }} />
        )
      )}
      {target && (
        <Marker position={[target.lat, target.lng]} icon={TARGET_ICON} draggable zIndexOffset={900} keyboard={false}
          eventHandlers={{ dragend: (e) => onMoveTarget(e.target.getLatLng()) }} />
      )}

      {me && (
        <>
          <Circle center={[me.lat, me.lng]} radius={me.acc} interactive={false}
            pathOptions={{ color: '#1a73e8', weight: 1, opacity: 0.35, fillColor: '#1a73e8', fillOpacity: 0.1 }} />
          <Marker position={[me.lat, me.lng]} icon={ME_ICON} zIndexOffset={500} keyboard={false}
            eventHandlers={{ click: () => setCtx({ pos: L.latLng(me.lat, me.lng), me: true }) }} />
        </>
      )}

      {ctx && (
        <Popup key={ctx.me ? 'me' : 'ctx'} position={ctx.pos} closeButton={false} offset={ctx.me ? [0, -4] : undefined}
          autoPanPaddingTopLeft={isMobile ? [10, 130] : [5, 5]} eventHandlers={{ remove: () => setCtx(null) }}>
          <div className="ctx">
            {ctx.me && <b>You are here</b>}
            <span className="muted">
              {ctx.pos.lat.toFixed(5)}, {ctx.pos.lng.toFixed(5)}{ctx.me && me ? ` · ±${Math.round(me.acc)} m` : ''}
            </span>
            <button type="button" className="btn primary sm" onClick={() => { onPinHere(ctx.pos); setCtx(null); }}>
              📌 Pin this spot
            </button>
            {ctx.me && (
              <button type="button" className="btn sm" onClick={() => { onStopLocate(); setCtx(null); }}>
                Stop showing my location
              </button>
            )}
          </div>
        </Popup>
      )}
    </MapContainer>
  );
}
