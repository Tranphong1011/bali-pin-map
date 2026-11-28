# Bali Pin Map: Google Play

## Files

| What | Where |
|---|---|
| App bundle to upload | `D:\BaliPinMap-android\twa\app-release-bundle.aab` (version 1.0.0, code 1) |
| APK to try on a phone first | `D:\BaliPinMap-android\twa\app-release-signed.apk` |
| Upload key + password (private, back up!) | `D:\BaliPinMap-android\balipinmap-upload.jks`, `D:\BaliPinMap-android\KEYSTORE-INFO.txt` |
| App icon 512×512 | `android-store/play-icon-512.png` |
| Feature graphic 1024×500 | `android-store/feature-graphic.png` |
| Phone screenshots 1080×1920 | `android-store/screen-1…4-*.png` |
| Privacy policy URL | https://bali-pin-map.onrender.com/privacy/ |

Package name: `io.github.tranphong1011.balipinmap` · target SDK 36 · min SDK 24 (Android 7.0).

## Store listing (copy/paste)

**App name** (max 30): `Bali Pin Map`

**Short description** (max 80):
`Plan your Bali trip: popular places with photos, cinemas and road distances.`

**Full description:**

```
Bali Pin Map helps you plan and enjoy a trip to Bali and Nusa Penida on one simple map.

⭐ Popular places
See more than 1,200 of the best-rated places in Bali and Nusa Penida (4★ and over 1,000 reviews), coloured by type: nature, temples, beach clubs, food & drink, sights and stays. Tap one for photos and videos, rating and address. Filter food by cuisine: local Balinese & Indonesian, Thai, Japanese, Korean, Vietnamese, Chinese, Indian, seafood, Western, cafés.

📍 Around you
Show your location with 10 km and 20 km rings and see how many popular places are nearby. See which village, district and regency you are in.

🛣 Real road distance
Tap anywhere on the map to get the shortest road distance and travel time from where you are, by scooter/car or on foot, with the route on the map. Boat crossings to Nusa Penida are shown.

🎬 Cinemas
Today's movies in Bali cinemas (Cinema XXI, Premiere, IMAX), hottest first. Pick a movie and a start time: the cinemas still showing it light up in green, with all showtimes.

📌 Your own pins
Search and pin places, sort them into colour groups and add notes (owner only, password protected).

No account, no ads, no tracking.
```

**Category:** Travel & Local · **Tags:** Travel, Maps, Trip planner
**Website:** https://bali-pin-map.onrender.com
**Email:** your own contact email (Play shows it publicly)

## Play Console answers

- **Ads:** No ads.
- **App access:** pins are an owner-only feature behind a password; everything else works without login. Either choose *“All functionality is available without special access”* and explain that the lock is for the map owner only, or give reviewers a temporary password and change `APP_PASSWORD` on Render after the review.
- **Content rating:** category *Utility, Productivity, Communication or Other* (or *Reference/Travel*); no violence, sexual content, gambling or user-to-user communication; users cannot share content with each other.
- **Target audience:** 18+ (or 13+). Not designed for children.
- **Data safety:**
  - Location → *Approximate* and *Precise*: **collected**, **not shared**, **processed ephemerally**, **optional**, purpose **App functionality** (sent to OpenStreetMap Nominatim / OSRM to show your area and road distances; not stored).
  - App activity → *In-app search history*: collected, ephemeral, App functionality (search text sent to OpenStreetMap search).
  - Data is encrypted in transit (HTTPS). No account, so no deletion request flow is needed.
- **Government / financial / health / news app:** No.

## After the first upload: Play App Signing key

Google re-signs the app with its own key. Copy **Play Console → Test and release → App integrity → App signing key certificate → SHA-256** and add it to the site (Render → Environment → `ANDROID_CERT_SHA256` = that fingerprint), or send it to be added to `backend/config/settings.py`. Until then the app installed from Play shows a small URL bar at the top.

## New version of the Android shell (rarely needed)

Web changes reach the app automatically. Only icon/name/colour/permission changes need a new bundle: bump `appVersionCode` (2, 3, …) and `appVersion` in `D:\BaliPinMap-android\twa\twa-manifest.json`, then from PowerShell in that folder:

```powershell
$env:JAVA_HOME='D:\BaliPinMap-android\jdk17'; $env:ANDROID_HOME='D:\BaliPinMap-android\sdk'
Remove-Item Env:\NoDefaultCurrentDirectoryInExePath -ErrorAction SilentlyContinue
node ..\bw\node_modules\@bubblewrap\cli\bin\bubblewrap.js update --skipVersionUpgrade
node ..\bw\node_modules\@bubblewrap\cli\bin\bubblewrap.js build --skipPwaValidation   # asks for the keystore password
```
