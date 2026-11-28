import { useEffect, useRef } from 'react';
import { distKm, fmtKm } from '../geo';
import { baliNow, dateLabel } from '../cinema';

const HALL_TAG = { Premiere: 'Premiere', IMAX: 'IMAX' };

function Times({ shows, showTitle }) {
  if (!showTitle) {
    return (
      <div className="cn-times">
        {shows.map((s) => (
          <span key={`${s.film}-${s.hall}-${s.time}`} className={'cn-time' + (s.hall !== 'XXI' ? ' special' : '')}
            title={`${s.hall}${s.price ? ` · Rp ${s.price.toLocaleString('id')}` : ''}`}>
            {s.time}{HALL_TAG[s.hall] && <small> {HALL_TAG[s.hall]}</small>}
          </span>
        ))}
      </div>
    );
  }
  const byFilm = new Map();
  for (const s of shows) byFilm.set(s.title, [...(byFilm.get(s.title) || []), s]);
  return [...byFilm].map(([title, list]) => (
    <div key={title} className="cn-film-times">
      <div className="cn-film-name">{title}</div>
      <Times shows={list} />
    </div>
  ));
}

/** Movie + start time → which cinemas still show it (green on the map). */
export default function CinemaPanel({ data, error, view, sel, onSel, me, onClose, onFocusCinema, onRoute }) {
  const selRef = useRef();
  useEffect(() => { selRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [sel.cinema]);

  const head = (
    <div className="ref-head">
      <div className="ref-title">
        <span className="cn-logo">🎬</span>
        <div>
          <h3>Cinemas in Bali</h3>
          <div className="ref-meta">
            {data ? <span>Cinema XXI · Premiere · IMAX · updated {data.updated.slice(11, 16)}</span> : <span>Showtimes</span>}
          </div>
        </div>
      </div>
      <button type="button" className="icon-btn" onClick={onClose} title="Close">×</button>
    </div>
  );

  if (error || !data) {
    return (
      <aside className="ref-panel cinema-panel">
        {head}
        <p className="muted pad">{error || 'Loading today’s showtimes…'}</p>
      </aside>
    );
  }

  const isToday = sel.date === data.today;
  const film = view.movies.find((m) => m.id === sel.film);
  const matches = view.cinemas.filter((c) => c.match);
  const others = view.cinemas.filter((c) => !c.match);
  const withDist = (c) => (me ? fmtKm(distKm(me, c)) : null);

  const row = (c) => (
    <li key={c.id} ref={sel.cinema === c.id ? selRef : null}
      className={'cn-cinema' + (c.match ? ' match' : '') + (sel.cinema === c.id ? ' sel' : '')}
      onClick={() => onFocusCinema(c)}>
      <div className="cn-cinema-head">
        <span className={'cn-pin' + (c.match ? ' on' : '')}>🎬</span>
        <div className="cn-cinema-name">
          <b>{c.name}</b>
          <span className="muted">{c.halls.join(' · ')}{withDist(c) ? ` · ${withDist(c)} from you` : ''}</span>
          {c.address && (
            <a className="cn-addr" href={`https://www.google.com/maps/search/?api=1&query=${c.lat},${c.lng}`}
              target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} title="Open in Google Maps">
              📍 {c.address}
            </a>
          )}
        </div>
        {me && (
          <button type="button" className="btn sm" title="Road distance from you"
            onClick={(e) => { e.stopPropagation(); onRoute(c); }}>🛣</button>
        )}
      </div>
      {c.match ? <Times shows={c.shows} showTitle={!film} />
        : <p className="muted cn-none">No {film ? `“${film.title}”` : 'show'} from {sel.from}{isToday ? '' : ` on ${dateLabel(sel.date, data.today)}`}</p>}
    </li>
  );

  return (
    <aside className="ref-panel cinema-panel">
      {head}

      <div className="cn-controls">
        <div className="seg wrap">
          {data.dates.map((d) => (
            <button key={d} type="button" className={sel.date === d ? 'on' : ''}
              onClick={() => onSel({ date: d, from: d === data.today ? baliNow() : '00:00' })}>
              {dateLabel(d, data.today)}
            </button>
          ))}
        </div>
        <label className="cn-from">
          <span>From</span>
          <input type="time" value={sel.from} step={900} onChange={(e) => onSel({ from: e.target.value || '00:00' })} />
          {isToday && <button type="button" className="btn sm" onClick={() => onSel({ from: baliNow() })}>Now</button>}
          <button type="button" className="btn sm ghost" onClick={() => onSel({ from: '00:00' })}>All day</button>
        </label>
      </div>

      <div className="cn-sec">Now showing <span className="muted">· hottest first</span></div>
      <div className="cn-movies">
        <button type="button" className={'cn-movie any' + (!sel.film ? ' on' : '')} onClick={() => onSel({ film: null })}>
          <span className="cn-poster any">🎞️</span>
          <span className="cn-mtitle">Any movie</span>
          <span className="cn-mcount">{view.movies.reduce((n, m) => n + m.left, 0)} shows</span>
        </button>
        {view.movies.map((m) => (
          <button key={m.id} type="button" className={'cn-movie' + (sel.film === m.id ? ' on' : '') + (m.left ? '' : ' none')}
            onClick={() => onSel({ film: sel.film === m.id ? null : m.id })} title={m.title}>
            <span className="cn-poster">
              <img src={m.poster} alt="" loading="lazy" referrerPolicy="no-referrer" />
              {view.hot.has(m.id) && <span className="cn-hot">🔥</span>}
            </span>
            <span className="cn-mtitle">{m.title}</span>
            <span className="cn-mcount">
              {m.left ? `${m.left} show${m.left > 1 ? 's' : ''} · ${m.cinemaCount} cinema${m.cinemaCount > 1 ? 's' : ''}` : `none from ${sel.from}`}
            </span>
          </button>
        ))}
      </div>
      {film && (
        <p className="cn-film-meta">
          <b>{film.title}</b> · {film.minutes ? `${film.minutes} min` : ''}{film.age ? ` · ${film.age}` : ''}
        </p>
      )}

      <div className="cn-sec">
        <span className="cn-green" />
        <span>
          {matches.length} of {view.cinemas.length} cinemas{film ? ` show “${film.title}”` : ' have shows'} from {sel.from}
          {isToday ? ' today' : ` · ${dateLabel(sel.date, data.today)}`}
        </span>
      </div>
      <ul className="cn-list">
        {matches.map(row)}
        {others.map(row)}
      </ul>
      <p className="hint pad">Times are Bali time (WITA). Book in the Cinema XXI app or at the counter. Cinépolis and CGV are not included.</p>
    </aside>
  );
}
