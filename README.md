# 🌴 Bali Pin Map

A map for planning a Bali trip. Search for places and pin them, sort them into color groups, and see how far apart they are. Turn on **⭐ Reference** to see every popular place in Bali and Nusa Penida (Google rating 4★ or higher, more than 1,000 reviews), each with up to 15 photos and videos taken from Google Maps.

- **Backend:** Django 5 + Django REST Framework, with PostgreSQL in production and SQLite locally.
- **Frontend:** React 18 + Vite + react-leaflet.
- **Scraper:** Playwright (`scraper/scrape_gmaps.py`). It runs on your own computer, not on the server.
- **Hosting:** a single Render web service. Django serves both the API and the built React app, and the database runs on Neon.

## Features

- **Search and pin.** Search uses OpenStreetMap (Nominatim + Photon). You can also paste coordinates or a full Google Maps link, or right-click the map to pin any spot.
- **Unpin.** Use ✕ on a list item, the *Unpin* button on a place's detail page, or *Pinned · Unpin* in the Reference panel.
- **Color groups.** Each group gets its own pin color. You can show or hide a group, or show only one group.
- **Distances.** The map shows each pin's nearest neighbour and dashed lines to its 3 closest pins, plus a full distance list with Google Maps directions.
- **Reference mode.** Popular places are drawn as circles coloured by category (nature green, temples amber, beach clubs purple, food orange, sights blue, stays cyan). Within a colour, the darker the circle, the higher the rating and review count. Click one to open a side panel with its photos and videos, then pin it in one click. You can filter by area (Bali / Nusa Penida) and type (nature, temples, beach clubs, food, sights, stays: hotels, resorts, hostels, villas). Food & drink is split further by cuisine: local Balinese/Indonesian, Thai, Japanese, Korean, Vietnamese, Chinese, Indian, other Asian, seafood, Western, cafés & bakeries (from Google's category, or the place name when Google only says "Restaurant").
- **🎬 Cinema.** In Reference mode, the Cinema category lists today's movies in Bali cinemas (Cinema XXI, Premiere and IMAX halls), hottest first (most screenings). Pick a movie, a day and a start time ("from 19:00"): the cinemas that still show it turn green on the map, with their next showtime, and the panel lists every matching time. Showtimes come from 21cineplex.com (`/api/cinema/`, cached 30 minutes on the server). Cinépolis and CGV block automated requests, so they are not included.
- **My location.** The ◎ button under the layer switcher shows where you are as a blue dot (with its accuracy circle) and keeps following you; tap it again to re-center. A pin's detail page then shows the distance from you and directions from your position. Tap the blue dot to pin the spot or stop sharing your location. While it is on, the ⓘ button shows where you are in words (village/desa, district/kecamatan, regency or city, province, street), updated live as you move (OpenStreetMap reverse geocoding, at most once per 15 s after moving ~200 m). The browser needs HTTPS and your permission.
- **10 / 20 km rings.** With your location on, two light rings (teal 10 km, amber 20 km) show what is close; the ⓘ card counts the popular places and your pins inside each ring. The rings button toggles them.
- **Road distance.** With your location on, tap or click anywhere on the map to drop a red dot: you get the shortest road distance from you, the travel time (drive/scooter or walk, without traffic), the route drawn on the map, and a note when it needs a boat (Nusa Penida). Drag the red dot to adjust it, or use the 🛣 row on a pin's page. Opening a Reference place also shows its road distance and travel time from you, with *Show route*; hovering a Reference circle shows the straight-line distance. Routing: OSRM on OpenStreetMap data (routing.openstreetmap.de).
- **Phones.** Full-screen map with a floating search bar, swipeable filter chips and a draggable bottom sheet (peek / half / full). The Back button closes the open photo or place instead of leaving the site.
- **Private pins.** Visitors can use Reference, Cinema, their location and road distances, but your pins, groups and notes stay hidden until `APP_PASSWORD` is entered on the device (*⋯ → Unlock my pins*). The default base map is OpenStreetMap; the Google layers (unofficial tiles) remain selectable.
- **Installable app.** The site is a PWA (manifest, icons, offline page, `/sw.js`) and is packaged for Android as a Trusted Web Activity (see below). Privacy policy: `/privacy/`.

## Run locally

```bat
start.bat
```

This builds the frontend, migrates SQLite and opens http://localhost:8000.

For frontend development with hot reload, run the backend and Vite separately:

```bash
.venv/Scripts/python backend/manage.py runserver 8000
cd frontend && npm run dev        # http://localhost:5173, /api is proxied to Django
```

Tests: `.venv/Scripts/python backend/manage.py test places`

## Reference data (Google Maps scraping)

```bash
pip install -r scraper/requirements.txt
python scraper/scrape_gmaps.py                      # ~1–2 h, resumable; writes data/reference.json
python backend/manage.py load_reference             # upsert into the DB (SQLite locally)
```

To fill the production database, run `load_reference` with Neon's connection string:

```bash
DATABASE_URL="postgresql://…neon.tech/neondb?sslmode=require" .venv/Scripts/python backend/manage.py load_reference
```

Notes:

- Scraping Google Maps is against Google's Terms of Service. Keep request volumes low and use the data for personal trip planning only. Scraped data (`data/`) is not committed.
- Google's video playback links expire after a few hours and are tied to an IP address. Videos are therefore stored as thumbnails linking to that exact video on Google Maps.
- If Google shows a captcha, re-run with `--headful`, solve it, and the script continues where it left off.

## Deploy (Render + Neon)

1. **Neon:** create a free project at https://neon.tech and copy the connection string.
2. **Render:** go to *New → Blueprint* and pick this repo. `render.yaml` sets up the service. Fill in the following:
   - `DATABASE_URL`: the Neon connection string
   - `APP_PASSWORD`: the password for editing on the live site
3. Load the reference data into Neon (see above).
4. Optional: to bring over pins from the first (localStorage) version, open it, use *⋯ → Export data*, then use *⋯ → Import data* on the live site.

Every push to `main` redeploys automatically. The free Render plan sleeps after 15 minutes of inactivity, so the first visit after that takes about 30–50 seconds.

## Android app (Google Play)

The Android app is a [Trusted Web Activity](https://developer.chrome.com/docs/android/trusted-web-activity) built with Bubblewrap: it opens this site full screen, so every push to `main` updates the app too.

- Package name: `io.github.tranphong1011.balipinmap`
- Digital Asset Links: `/.well-known/assetlinks.json` lists the SHA-256 fingerprints in `ANDROID_CERT_SHA256` (`backend/config/settings.py`; add Google Play's app signing key through the `ANDROID_CERT_SHA256` env var on Render).
- Icons and the Play Store feature graphic: `python frontend/scripts/make_icons.py` (writes `frontend/public/icons/` and `android-store/`).
- The Android project, the build tools and the upload key live outside this repo (`D:\BaliPinMap-android`). Never commit the keystore.
