import { distKm, fmtKm } from '../geo';
import { fmtDuration } from '../routing';

const fmtRoad = (km) => (km < 1 ? `${Math.round(km * 1000)} m` : `${km < 100 ? km.toFixed(1) : Math.round(km)} km`);

const MODES = [['car', '🛵', 'Drive'], ['foot', '🚶', 'Walk']];

/** Card for the red dot: shortest road distance from my location, travel time, and actions. */
export default function RouteCard({ target, route, me, mode, onMode, onPin, onClose, style }) {
  const straight = me ? distKm(me, target) : null;
  const gmaps = me && `https://www.google.com/maps/dir/?api=1&origin=${me.lat},${me.lng}`
    + `&destination=${target.lat},${target.lng}&travelmode=${mode === 'foot' ? 'walking' : 'driving'}`;
  const offRoad = route?.offRoad && Math.max(route.offRoad.from, route.offRoad.to);

  let main;
  if (!me) main = <div className="rc-main muted">Waiting for your location…</div>;
  else if (!route || route.loading) main = <div className="rc-main muted"><span className="live-dot busy" /> Finding the shortest road…</div>;
  else if (route.error) main = <div className="rc-main err">{route.error}</div>;
  else {
    main = (
      <div className="rc-main">
        <span className="rc-km">{fmtRoad(route.km)}</span>
        <span className="rc-time">≈ {fmtDuration(route.min)}{mode === 'car' ? ' without traffic' : ' on foot'}</span>
      </div>
    );
  }

  return (
    <div className="route-card" style={style} role="status" aria-live="polite">
      <div className="rc-head">
        <span className="rc-dot" />
        <span className="rc-title">Road distance from you</span>
        <button type="button" className="area-x" onClick={onClose} aria-label="Clear the red dot">✕</button>
      </div>
      {main}
      {me && (
        <div className="rc-sub">
          Straight line {fmtKm(straight)}
          {route?.ferry && <> · <b>⛴ includes a boat crossing</b></>}
          {offRoad > 150 && <> · nearest road {fmtKm(offRoad / 1000)} away</>}
        </div>
      )}
      <div className="rc-actions">
        <div className="seg rc-modes">
          {MODES.map(([v, icon, label]) => (
            <button key={v} type="button" className={mode === v ? 'on' : ''} onClick={() => onMode(v)} title={label} aria-label={label}>
              {icon}<span className="rc-mode-label"> {label}</span>
            </button>
          ))}
        </div>
        {gmaps && <a className="btn sm" href={gmaps} target="_blank" rel="noopener noreferrer">Google Maps ↗</a>}
        <button type="button" className="btn primary sm" onClick={onPin}>📌 Pin</button>
      </div>
    </div>
  );
}
