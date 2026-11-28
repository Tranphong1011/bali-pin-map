// Helpers for the "Cinema" category (showtimes from /api/cinema/)

/** Current time in Bali (WITA, UTC+8) as "HH:MM", whatever the device's time zone. */
export const baliNow = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(11, 16);

export function dateLabel(iso, today) {
  const d = new Date(`${iso}T00:00:00Z`);
  const diff = Math.round((d - new Date(`${today}T00:00:00Z`)) / 864e5);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
}

/**
 * What to show for a day, a start time and an optional film:
 * - movies: films with shows that day, hottest first (most screenings that day), with how many are left after `from`
 * - cinemas: every cinema with its matching shows; match = at least one
 */
export function cinemaView(data, { date, from, film }) {
  const movies = data.movies.map((m) => {
    const day = m.shows.filter((s) => s.date === date);
    const left = day.filter((s) => s.time >= from);
    return { ...m, total: day.length, left: left.length, cinemaCount: new Set(left.map((s) => s.cinema)).size };
  }).filter((m) => m.total > 0 || m.id === film)
    .sort((a, b) => b.total - a.total || a.title.localeCompare(b.title));
  const hot = new Set(movies.filter((m) => m.total).slice(0, 3).map((m) => m.id));

  const cinemas = data.cinemas.map((c) => {
    const shows = [];
    for (const m of movies) {
      if (film && m.id !== film) continue;
      for (const s of m.shows) {
        if (s.cinema === c.id && s.date === date && s.time >= from) shows.push({ ...s, film: m.id, title: m.title });
      }
    }
    shows.sort((a, b) => a.time.localeCompare(b.time));
    return { ...c, shows, match: shows.length > 0, next: shows[0]?.time || null };
  });
  return { movies, hot, cinemas };
}
