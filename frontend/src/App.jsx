import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { api, AuthError, getPassword, setPassword } from './api';
import { BALI_CENTER, distKm } from './geo';
import { findImages } from './images';
import { reverseArea, reverseGeocode } from './search';
import { roadRoute } from './routing';
import { BUCKETS, CUISINES, bucketOf, cuisineOf, refGradient } from './reference';
import MapView from './components/MapView';
import { useBackToClose, useIsMobile } from './mobile';
import SearchPanel, { PinTo } from './components/SearchPanel';
import Sheet, { HALF_RATIO } from './components/Sheet';
import PinList, { GroupChips } from './components/PinList';
import PinDetail from './components/PinDetail';
import RefPanel from './components/RefPanel';
import RouteCard from './components/RouteCard';
import CinemaPanel from './components/CinemaPanel';
import { baliNow, cinemaView } from './cinema';
import { GroupDialog, Lightbox, PasswordDialog } from './components/Dialogs';

const PREFS_KEY = 'baliPinMap.prefs';
const LEGACY_KEY = 'baliPinMap.v1';
const UNGROUPED = { id: null, name: 'Ungrouped', color: '#64748b' };
const DEFAULT_PREFS = {
  hiddenGroups: [], showLabels: true, baseLayer: 'OpenStreetMap', activeGroup: 'none',
  refOn: false, refArea: 'all', refBucket: 'all', refCuisine: 'all', rings: true, travelMode: 'car',
};

const groupKey = (g) => String(g.id ?? 'none');

function loadPrefs() {
  try { return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') }; } catch { return DEFAULT_PREFS; }
}

function useToast() {
  const [msg, setMsg] = useState('');
  const timer = useRef();
  const toast = useCallback((m) => {
    setMsg(m);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setMsg(''), 2800);
  }, []);
  return [msg, toast];
}

export default function App() {
  const [groups, setGroups] = useState([]);
  const [pins, setPins] = useState([]);
  const [loadError, setLoadError] = useState('');
  const [authRequired, setAuthRequired] = useState(false);
  const [locked, setLocked] = useState(false); // pins are private until the password is entered on this device
  const [prefs, setPrefs] = useState(loadPrefs);
  const [selectedPinId, setSelectedPinId] = useState(null);
  const [refPlaces, setRefPlaces] = useState(null);
  const [selectedRefId, setSelectedRefId] = useState(null);
  const [map, setMap] = useState(null);
  const [preview, setPreview] = useState(null);
  const [lightbox, setLightbox] = useState(null);
  const [groupDlg, setGroupDlg] = useState(null);
  const [pwPrompt, setPwPrompt] = useState(null);
  const [imagesLoading, setImagesLoading] = useState(() => new Set());
  const [menuOpen, setMenuOpen] = useState(false);
  const [legacyCount, setLegacyCount] = useState(0);
  const [toastMsg, toast] = useToast();
  const isMobile = useIsMobile();
  const [snap, setSnap] = useState('half');
  const didFit = useRef(false);
  const imgPage = useRef({});
  const fileInput = useRef();

  useEffect(() => { window.baliMap = map; }, [map]); // handy for debugging / browser tests

  const updatePrefs = (patch) => setPrefs((p) => ({ ...p, ...patch }));
  useEffect(() => {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* ignore */ }
  }, [prefs]);

  // ---------- loading ----------
  const reload = useCallback(async () => {
    try {
      setAuthRequired((await api.authInfo()).required);
      try {
        const [g, p] = await Promise.all([api.groups(), api.pins()]);
        setGroups(g);
        setPins(p);
        setLocked(false);
        setLoadError('');
        return p;
      } catch (e) {
        if (!(e instanceof AuthError)) throw e;
        if (getPassword()) setPassword(''); // an old or wrong password
        setGroups([]);
        setPins([]);
        setLocked(true);
        setLoadError('');
        return [];
      }
    } catch (e) {
      setLoadError(e.message);
      return null;
    }
  }, []);

  useEffect(() => {
    reload().then(() => {
      try {
        const legacy = JSON.parse(localStorage.getItem(LEGACY_KEY) || 'null');
        if (legacy?.places?.length && !localStorage.getItem(LEGACY_KEY + '.imported')) setLegacyCount(legacy.places.length);
      } catch { /* ignore */ }
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const [me, setMe] = useState(null); // { lat, lng, acc } while location is on
  const wantRef = prefs.refOn || !!me; // my location also needs them, for the "nearby" counts
  useEffect(() => {
    if (wantRef && refPlaces === null) {
      api.reference().then(setRefPlaces).catch((e) => toast('Could not load reference places: ' + e.message));
    }
  }, [wantRef, refPlaces, toast]);

  // ---------- auth ----------
  const askPassword = () => new Promise((resolve) => setPwPrompt({ resolve }));
  const canWrite = !authRequired || !!getPassword();

  /** Runs a write; on 403 asks for the password and retries. Returns undefined on failure. */
  const guarded = useCallback(async (fn) => {
    for (;;) {
      try {
        return await fn();
      } catch (e) {
        if (!(e instanceof AuthError)) {
          toast('Error: ' + e.message);
          return undefined;
        }
        setPassword('');
        const pw = await askPassword();
        if (!pw) return undefined;
      }
    }
  }, [toast]);

  // ---------- groups ----------
  const groupOf = useCallback((p) => groups.find((g) => g.id === p.group) || UNGROUPED, [groups]);
  const isHidden = useCallback((g) => prefs.hiddenGroups.includes(groupKey(g)), [prefs.hiddenGroups]);
  const activeGroupObj = groups.find((g) => String(g.id) === prefs.activeGroup) || UNGROUPED;
  const counts = useMemo(() => {
    const c = {};
    pins.forEach((p) => { const k = groupKey(groupOf(p)); c[k] = (c[k] || 0) + 1; });
    return c;
  }, [pins, groupOf]);

  const showGroup = (g) => updatePrefs({ hiddenGroups: prefs.hiddenGroups.filter((k) => k !== groupKey(g)) });
  const toggleGroup = (g) => {
    const k = groupKey(g);
    updatePrefs({ hiddenGroups: isHidden(g) ? prefs.hiddenGroups.filter((x) => x !== k) : [...prefs.hiddenGroups, k] });
    const sel = pins.find((p) => p.id === selectedPinId);
    if (sel && groupOf(sel) === g && !isHidden(g)) setSelectedPinId(null);
  };
  const soloGroup = (g) => {
    updatePrefs({ hiddenGroups: [UNGROUPED, ...groups].map(groupKey).filter((k) => k !== groupKey(g)) });
    setSelectedPinId(null);
  };

  const saveGroup = async (data) => {
    const editing = groupDlg.group;
    const saved = await guarded(() => (editing ? api.updateGroup(editing.id, data) : api.createGroup({ ...data, order: groups.length })));
    if (!saved) return;
    setGroups((gs) => (editing ? gs.map((g) => (g.id === saved.id ? saved : g)) : [...gs, saved]));
    if (!editing) updatePrefs({ activeGroup: String(saved.id) }); // a new group becomes the pin target
    setGroupDlg(null);
  };

  const deleteGroup = async (g) => {
    const n = pins.filter((p) => p.group === g.id).length;
    if (!confirm(`Delete group “${g.name}”?${n ? ` ${n} place${n > 1 ? 's' : ''} will move to “Ungrouped”.` : ''}`)) return;
    if ((await guarded(() => api.deleteGroup(g.id))) === undefined) return;
    setGroups((gs) => gs.filter((x) => x.id !== g.id));
    setPins((ps) => ps.map((p) => (p.group === g.id ? { ...p, group: null } : p)));
    if (prefs.activeGroup === String(g.id)) updatePrefs({ activeGroup: 'none' });
    setGroupDlg(null);
  };

  // ---------- pins ----------
  /** On phones, how much of the map the floating bars (top) and the sheet (bottom) cover, in px. */
  const coveredBy = (sheet) => ({
    top: (document.querySelector('.m-top')?.getBoundingClientRect().bottom || 0) + 52,
    bottom: sheet === 'half' ? window.innerHeight * HALF_RATIO : 96,
  });

  const flyTo = (lat, lng, minZoom = 12, sheet = 'half') => {
    if (!map) return;
    const z = Math.max(map.getZoom(), minZoom);
    let target = L.latLng(lat, lng);
    if (isMobile) {
      const c = coveredBy(sheet);
      target = map.unproject(map.project(target, z).add([0, (c.bottom - c.top) / 2]), z);
    } else {
      const panel = document.querySelector('.ref-panel'); // desktop side panel over the right of the map
      if (panel) target = map.unproject(map.project(target, z).add([panel.offsetWidth / 2, 0]), z);
    }
    map.flyTo(target, z, { duration: 0.6 });
  };

  /** Frames bounds in the part of the map that nothing covers. onlyIfHidden: do nothing when already in view. */
  const fitView = (bounds, extraBottom = 0, onlyIfHidden = false) => {
    if (!map) return;
    const c = isMobile ? coveredBy('peek') : { top: 0, bottom: 0 };
    const side = isMobile ? 24 : 50;
    const right = !isMobile && document.querySelector('.ref-panel') ? document.querySelector('.ref-panel').offsetWidth : 0;
    const tl = [side, c.top + side];
    const br = [side + right, c.bottom + extraBottom + side];
    if (onlyIfHidden) {
      const s = map.getSize();
      const a = map.latLngToContainerPoint(bounds.getNorthWest());
      const b = map.latLngToContainerPoint(bounds.getSouthEast());
      if (a.x >= tl[0] && a.y >= tl[1] && b.x <= s.x - br[0] && b.y <= s.y - br[1]) return;
    }
    map.flyToBounds(bounds, { paddingTopLeft: tl, paddingBottomRight: br, maxZoom: 16, duration: 0.6 });
  };

  // ---------- my location ----------
  const ringsOn = prefs.rings !== false;
  const showRings = (pos) => fitView(L.latLng(pos.lat, pos.lng).toBounds(2 * 20000)); // the 20 km ring
  const toggleRings = () => {
    updatePrefs({ rings: !ringsOn });
    if (!ringsOn && me) { if (isMobile) setSnap('peek'); showRings(me); }
  };
  const [locating, setLocating] = useState(false);
  const watchId = useRef(null);
  const gotFix = useRef(false);

  const stopLocate = () => {
    if (watchId.current != null) navigator.geolocation.clearWatch(watchId.current);
    watchId.current = null;
    setLocating(false);
    setMe(null);
  };
  useEffect(() => () => watchId.current != null && navigator.geolocation.clearWatch(watchId.current), []);

  // Live administrative area of my location: looked up again after moving ~200 m (at most every 15 s)
  const [area, setArea] = useState(null); // { village, district, regency, province, road, loading, failed }
  const areaAt = useRef({ at: null, t: 0, busy: false });
  useEffect(() => {
    const g = areaAt.current;
    if (!me) { setArea(null); areaAt.current = { at: null, t: 0, busy: false }; return; }
    if (g.busy || (g.at && (distKm(g.at, me) < 0.2 || Date.now() - g.t < 15000))) return;
    g.busy = true; g.t = Date.now(); g.at = { lat: me.lat, lng: me.lng };
    setArea((o) => ({ ...o, loading: true }));
    const done = (fn) => { g.busy = false; if (areaAt.current === g) setArea(fn); };
    reverseArea(me.lat, me.lng)
      .then((a) => done((o) => (a ? { ...a, loading: false } : { ...o, loading: false })))
      .catch(() => { g.at = null; done((o) => ({ ...o, loading: false, failed: !o?.province })); });
  }, [me]);

  // Popular places and pins inside the 10 / 20 km rings
  const nearby = useMemo(() => {
    if (!me) return null;
    const within = (list, km) => list.filter((p) => distKm(me, p) <= km).length;
    const ref = refPlaces || [];
    return { loaded: !!refPlaces, ref10: within(ref, 10), ref20: within(ref, 20), pins10: within(pins, 10), pins20: within(pins, 20) };
  }, [me, refPlaces, pins]);

  // ---------- road distance to the red dot ----------
  const [target, setTarget] = useState(null); // { lat, lng } of the red dot
  const [route, setRoute] = useState(null); // { loading } | { km, min, coords, ferry, offRoad } | { error }
  const meRef = useRef(me);
  meRef.current = me;
  const hasMe = !!me;
  useEffect(() => { if (!hasMe) setTarget(null); }, [hasMe]);
  useEffect(() => {
    const from = meRef.current;
    if (!target || !from) { setRoute(null); return undefined; }
    const ac = new AbortController();
    setRoute({ loading: true });
    roadRoute(from, target, prefs.travelMode, ac.signal)
      .then((r) => {
        setRoute(r || { error: 'No road route to this spot (sea or no roads nearby?)' });
        if (r && !target.refId) { // a Reference place: its panel shows it, "Show route" frames it
          const card = document.querySelector('.route-card')?.offsetHeight || 130;
          fitView(L.latLngBounds(r.coords).extend([from.lat, from.lng]), card + 16, true);
        }
      })
      .catch((e) => { if (e.name !== 'AbortError') setRoute({ error: 'Could not reach the routing service. Check your connection' }); });
    return () => ac.abort();
  }, [target, prefs.travelMode]); // eslint-disable-line react-hooks/exhaustive-deps

  // An opened Reference place is measured from my location too: its panel shows the road distance
  useEffect(() => {
    if (!selectedRefId || !hasMe) { setTarget((t) => (t?.refId ? null : t)); return; }
    const r = refPlaces?.find((x) => x.id === selectedRefId);
    if (r) setTarget((t) => (t?.refId === r.id ? t : { lat: r.lat, lng: r.lng, refId: r.id }));
  }, [selectedRefId, hasMe, refPlaces]);

  const showRoute = () => {
    if (!route?.coords || !me) return;
    if (isMobile) setSnap('peek');
    setTimeout(() => {
      const card = isMobile ? (document.querySelector('.route-card')?.offsetHeight || 130) + 16 : 0;
      fitView(L.latLngBounds(route.coords).extend([me.lat, me.lng]), card);
    }, isMobile ? 350 : 0); // after the sheet has lowered
  };

  const routeTo = (p) => {
    if (isMobile) setSnap('peek');
    setTarget({ lat: p.lat, lng: p.lng });
  };

  const locate = () => {
    if (me) { // already on: re-center
      if (isMobile) setSnap('peek');
      if (ringsOn) showRings(me);
      else flyTo(me.lat, me.lng, 15, 'peek');
      return;
    }
    if (watchId.current != null) return; // waiting for the first fix
    if (!window.isSecureContext || !('geolocation' in navigator)) {
      toast('Your location needs the https:// version of the site');
      return;
    }
    gotFix.current = false;
    setLocating(true);
    watchId.current = navigator.geolocation.watchPosition(
      ({ coords }) => {
        const pos = { lat: coords.latitude, lng: coords.longitude, acc: coords.accuracy };
        setMe(pos);
        if (gotFix.current) return;
        gotFix.current = true;
        if (isMobile) setSnap('peek');
        if (ringsOn) showRings(pos);
        else flyTo(pos.lat, pos.lng, 15, 'peek');
        toast(pos.acc > 1000 ? `📍 Approximate location (±${Math.round(pos.acc / 1000)} km)`
          : `📍 Tap${isMobile ? '' : ' / click'} anywhere on the map for the road distance from you`);
      },
      (err) => {
        if (gotFix.current && err.code !== err.PERMISSION_DENIED) return; // keep the last known position
        stopLocate();
        toast(err.code === err.PERMISSION_DENIED
          ? '📍 Location is blocked: allow it for this site in your browser / phone settings'
          : '📍 Could not find your location. Try again outside or turn on GPS');
      },
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 },
    );
  };

  const fitPins = (list = pins) => {
    if (!map) return;
    const pts = list.filter((p) => !isHidden(groupOf(p)));
    const c = isMobile ? coveredBy('peek') : { top: 0, bottom: 0 };
    const side = isMobile ? 24 : 50;
    if (isMobile) setSnap('peek');
    if (!pts.length) map.setView(BALI_CENTER, 10);
    else if (pts.length === 1) flyTo(pts[0].lat, pts[0].lng, 14, 'peek');
    else map.fitBounds(pts.map((p) => [p.lat, p.lng]), {
      paddingTopLeft: [side, c.top + side], paddingBottomRight: [side, c.bottom + side], maxZoom: 15,
    });
  };

  // Frame all pins once, when both the map and the pins are ready
  useEffect(() => {
    if (!map || !pins.length || didFit.current) return undefined;
    const t = setTimeout(() => {
      didFit.current = true;
      map.invalidateSize();
      fitPins();
    }, 150);
    return () => clearTimeout(t);
  }, [map, pins.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const setLoadingImg = (id, on) => setImagesLoading((s) => {
    const n = new Set(s);
    if (on) n.add(id); else n.delete(id);
    return n;
  });

  /** Updates local state immediately; saves to the server only if this viewer may write. */
  const updatePin = useCallback(async (pin, patch, { silent = false } = {}) => {
    setPins((ps) => ps.map((p) => (p.id === pin.id ? { ...p, ...patch } : p)));
    if (silent && !canWrite) return;
    const saved = await guarded(() => api.updatePin(pin.id, patch));
    if (!saved) reload();
  }, [canWrite, guarded, reload]);

  const loadImages = useCallback(async (pin, next = false) => {
    setLoadingImg(pin.id, true);
    const page = next ? (imgPage.current[pin.id] || 0) + 1 : 0;
    const { images, exhausted } = await findImages(pin, page);
    imgPage.current[pin.id] = page;
    if (next && exhausted) toast('No more photos — try “Google Images” or “+ Add photo”');
    setLoadingImg(pin.id, false);
    await updatePin(pin, { images, images_tried: true }, { silent: true });
  }, [toast, updatePin]);

  const selectPin = (id, fly = true) => {
    const p = pins.find((x) => x.id === id);
    setSelectedPinId(p ? id : null);
    if (!p) return;
    showGroup(groupOf(p));
    if (fly) flyTo(p.lat, p.lng);
    else if (isMobile) flyTo(p.lat, p.lng, 0); // keep it clear of the sheet
    if (isMobile) { // one sheet: show the pin, its Google photos are one tap away
      setSelectedRefId(null);
      setSnap('half');
    } else if (p.ref_place) setSelectedRefId(p.ref_place);
    if (!p.images?.length && !p.images_tried && !imagesLoading.has(p.id)) loadImages(p);
    document.querySelector('.scroll')?.scrollTo(0, 0);
  };

  const addPin = async (data) => {
    const group = prefs.activeGroup === 'none' ? null : +prefs.activeGroup;
    const created = await guarded(() => api.createPin({ ...data, group }));
    if (!created) return false;
    setPins((ps) => [...ps, created]);
    showGroup(activeGroupObj);
    setPreview(null);
    setSelectedPinId(created.id);
    setSnap('half');
    flyTo(created.lat, created.lng);
    if (!created.images?.length) loadImages(created);
    toast(`📌 Pinned “${created.name}”`);
    return true;
  };

  const pinFromRef = (r) => addPin({
    name: r.name, address: r.address || '', region: 'Bali', lat: r.lat, lng: r.lng, ref_place: r.id,
    images: (r.media || []).filter((m) => m.type === 'photo').slice(0, 3)
      .map((m) => ({ thumb: m.thumb, full: m.full, page: r.maps_url, title: r.name, src: 'Google Maps' })),
    images_tried: true,
  });

  const pinHere = async ({ lat, lng }) => {
    const info = await reverseGeocode(lat, lng).catch(() => null);
    addPin({
      name: info?.name || `Location ${lat.toFixed(4)}, ${lng.toFixed(4)}`,
      address: info?.address || '', region: info?.region || '', lat, lng,
    });
  };

  const unpin = async (pin) => {
    if (!confirm(`Unpin “${pin.name}”?`)) return;
    if ((await guarded(() => api.deletePin(pin.id))) === undefined) return;
    setPins((ps) => ps.filter((p) => p.id !== pin.id));
    if (selectedPinId === pin.id) setSelectedPinId(null);
    toast(`Unpinned “${pin.name}”`);
  };

  const movePin = (pin, ll) => {
    updatePin(pin, { lat: ll.lat, lng: ll.lng });
    toast('Location updated');
  };

  const addImage = (pin) => {
    const url = prompt('Paste an image link (URL).\nTip: in Google Images, open a photo → right-click → “Copy image address”.');
    if (!url) return;
    if (!/^https?:\/\//i.test(url.trim())) return toast('Image link must start with http(s)://');
    const u = url.trim();
    updatePin(pin, { images: [...(pin.images || []), { thumb: u, full: u, page: u, title: pin.name, src: 'Added manually', custom: true }] });
  };

  const removeImage = (pin, i) => updatePin(pin, { images: pin.images.filter((_, k) => k !== i) });

  const stepPin = (d) => {
    const i = pins.findIndex((p) => p.id === selectedPinId);
    selectPin(pins[(i + d + pins.length) % pins.length].id);
  };

  // ---------- reference ----------
  const inArea = (p) => prefs.refArea === 'all' || p.area === prefs.refArea;
  const isFood = prefs.refBucket === 'food';
  const filteredRef = useMemo(() => (refPlaces || []).filter((p) =>
    inArea(p)
    && (prefs.refBucket === 'all' || bucketOf(p.category) === prefs.refBucket)
    && (!isFood || prefs.refCuisine === 'all' || cuisineOf(p) === prefs.refCuisine)),
  [refPlaces, prefs.refArea, prefs.refBucket, prefs.refCuisine]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- cinema: movie + start time → cinemas still showing it ----------
  const cinemaOn = prefs.refOn && prefs.refBucket === 'cinema';
  const [cinemaData, setCinemaData] = useState(null);
  const [cinemaErr, setCinemaErr] = useState('');
  const [cinSel, setCinSel] = useState({ date: null, from: '00:00', film: null, cinema: null });
  const cinemaLoadedAt = useRef(0);
  useEffect(() => {
    if (!cinemaOn) return;
    setSelectedRefId(null);
    if (isMobile) { setSelectedPinId(null); setSnap('half'); }
    if (Date.now() - cinemaLoadedAt.current < 20 * 60e3) return; // the server refreshes every 30 min
    setCinemaErr('');
    api.cinema().then((d) => {
      cinemaLoadedAt.current = Date.now();
      setCinemaData(d);
      setCinSel((s) => {
        const date = d.dates.includes(s.date) ? s.date : d.dates.includes(d.today) ? d.today : d.dates[0];
        return { ...s, date, from: date === d.today ? baliNow() : s.from };
      });
      const pts = d.cinemas.map((c) => [c.lat, c.lng]);
      if (pts.length) setTimeout(() => fitView(L.latLngBounds(pts), isMobile ? window.innerHeight * HALF_RATIO - 96 : 0), 50);
    }).catch((e) => setCinemaErr(`Could not load the cinema schedule: ${e.message}`));
  }, [cinemaOn]); // eslint-disable-line react-hooks/exhaustive-deps
  const cinView = useMemo(() => (cinemaData && cinSel.date ? cinemaView(cinemaData, cinSel) : null), [cinemaData, cinSel]);
  const updCin = (patch) => setCinSel((s) => ({ ...s, ...patch }));
  const focusCinema = (c) => {
    updCin({ cinema: c.id });
    if (isMobile) { setSelectedPinId(null); setSelectedRefId(null); }
    flyTo(c.lat, c.lng, 13, 'half');
    if (isMobile) setSnap('half');
  };

  // Phones: the filters are one swipeable row, so bring the cuisine chips into view when Food is chosen
  useEffect(() => {
    if (!isFood || !isMobile) return;
    requestAnimationFrame(() => document.querySelector('.seg.cuisines')
      ?.scrollIntoView({ behavior: 'smooth', inline: 'start', block: 'nearest' }));
  }, [isFood, isMobile]);

  // How many food places of each cuisine (in the chosen area), for the cuisine chips
  const cuisineCounts = useMemo(() => {
    const n = {};
    if (!isFood) return n;
    for (const p of refPlaces || []) {
      if (!inArea(p) || bucketOf(p.category) !== 'food') continue;
      const c = cuisineOf(p);
      n[c] = (n[c] || 0) + 1;
      n.all = (n.all || 0) + 1;
    }
    return n;
  }, [refPlaces, prefs.refArea, isFood]); // eslint-disable-line react-hooks/exhaustive-deps

  const selectRef = (id) => {
    setSelectedRefId(id);
    if (isMobile) {
      setSelectedPinId(null);
      setSnap('half');
    }
    const r = refPlaces?.find((x) => x.id === id);
    if (r) flyTo(r.lat, r.lng, 11);
  };

  const toggleRef = () => {
    updatePrefs({ refOn: !prefs.refOn });
    if (prefs.refOn) setSelectedRefId(null);
  };

  // ---------- import / export ----------
  const importData = async (data, source) => {
    const res = await guarded(() => api.importLegacy(data));
    if (!res) return;
    if (source === 'legacy') {
      try { localStorage.setItem(LEGACY_KEY + '.imported', '1'); } catch { /* ignore */ }
      setLegacyCount(0);
    }
    const p = await reload();
    if (p) fitPins(p);
    toast(`Imported ${res.added} place(s)${res.skipped ? `, skipped ${res.skipped} duplicate(s)` : ''}`);
  };

  const importLegacyLocal = () => {
    try { importData(JSON.parse(localStorage.getItem(LEGACY_KEY)), 'legacy'); } catch (e) { toast('Import failed: ' + e.message); }
  };

  const onImportFile = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try { await importData(JSON.parse(await file.text()), 'file'); } catch (err) { toast('Import failed: ' + err.message); }
  };

  const exportData = () => {
    // Same shape as the first version's export, so it can be re-imported
    const data = {
      groups: groups.map((g) => ({ id: g.id, name: g.name, color: g.color })),
      places: pins.map(({ group, ...p }) => ({ ...p, groupId: group ?? 'none' })),
    };
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    a.download = `bali-pins-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  // ---------- phone back button ----------
  useBackToClose(
    isMobile ? [lightbox, selectedRefId, selectedPinId].filter(Boolean).length : 0,
    () => {
      if (lightbox) setLightbox(null);
      else if (selectedRefId) setSelectedRefId(null);
      else setSelectedPinId(null);
    },
  );

  // New sheet content starts at the top
  useEffect(() => { document.querySelector('.sheet .scroll')?.scrollTo(0, 0); }, [selectedRefId, selectedPinId]);

  // ---------- keyboard ----------
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape' || lightbox || groupDlg || pwPrompt) return;
      if (selectedRefId) setSelectedRefId(null);
      else if (selectedPinId) setSelectedPinId(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [lightbox, groupDlg, pwPrompt, selectedRefId, selectedPinId]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const close = (e) => !e.target.closest('.menu') && setMenuOpen(false);
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, [menuOpen]);

  const selectedPin = pins.find((p) => p.id === selectedPinId);
  const refSummary = refPlaces?.find((r) => r.id === selectedRefId);

  const pinTo = (
    <PinTo groups={groups} activeGroup={prefs.activeGroup} activeColor={activeGroupObj.color}
      onActiveGroup={(v) => updatePrefs({ activeGroup: v })} />
  );

  const search = (
    <SearchPanel pins={pins} pinTo={pinTo} isMobile={isMobile}
      onPreview={(r) => {
        setPreview(r);
        if (!r) return;
        if (isMobile) setSnap('peek');
        setTimeout(() => flyTo(r.lat, r.lng, 13, 'peek'), 60); // after the results list is laid out
      }}
      onPin={addPin} />
  );

  const header = (
    <header className="top">
      <div className="brand">
        <span className="logo">🌴</span>
        <div>
          <h1>Bali Pin Map{isMobile && <span className="count">{pins.length}</span>}</h1>
          {locked ? (
            <button type="button" className="saved unlock-link" onClick={() => askPassword()}>🔒 Pins are private · Unlock</button>
          ) : (
            <span className="saved">{loadError ? '⚠️ Offline' : canWrite ? 'Saved to the database' : '🔒 View only'}</span>
          )}
        </div>
      </div>
      <div className="menu">
        <button type="button" className="menu-btn" title="Options" onClick={() => { if (snap === 'peek') setSnap('half'); setMenuOpen((o) => !o); }}>⋯</button>
        {menuOpen && (
          <div className="menu-pop" onClick={() => setMenuOpen(false)}>
            <button type="button" onClick={exportData}>⬇️ Export data (JSON)</button>
            <button type="button" onClick={() => fileInput.current.click()}>⬆️ Import data (JSON)</button>
            {authRequired && (getPassword()
              ? <button type="button" onClick={() => { setPassword(''); setSelectedPinId(null); reload(); toast('Locked on this device'); }}>🔒 Lock (forget password)</button>
              : <button type="button" onClick={async () => { await askPassword(); }}>🔓 Unlock my pins</button>)}
          </div>
        )}
      </div>
      <input type="file" ref={fileInput} accept="application/json,.json" hidden onChange={onImportFile} />
    </header>
  );

  const body = (
    <>
      {locked && (
        <div className="banner locked">
          <b>🔒 The pins on this map are private.</b>
          <span>Explore ⭐ Reference places, 🎬 cinemas and your location freely. The owner can unlock their pins on this device.</span>
          <button type="button" className="btn primary sm" onClick={() => askPassword()}>🔓 Unlock</button>
        </div>
      )}
      {loadError && <div className="banner error">Could not reach the server: {loadError}. <button type="button" className="link" onClick={reload}>Retry</button></div>}
      {legacyCount > 0 && (
        <div className="banner">
          Found {legacyCount} pin(s) saved by the previous version in this browser.
          <button type="button" className="btn primary sm" onClick={importLegacyLocal}>Import them</button>
          <button type="button" className="link" onClick={() => setLegacyCount(0)}>Dismiss</button>
        </div>
      )}

      {selectedPin ? (
        <PinDetail
          pin={selectedPin} index={pins.indexOf(selectedPin) + 1} total={pins.length} groups={groups}
          groupOf={groupOf} pins={pins} me={me} onRouteTo={routeTo} imagesLoading={imagesLoading.has(selectedPin.id)} toast={toast}
          onBack={() => setSelectedPinId(null)} onStep={stepPin} onUpdate={updatePin} onUnpin={unpin}
          onMoreImages={(p) => loadImages(p, true)} onAddImage={addImage} onRemoveImage={removeImage}
          onOpenImage={(items, index) => setLightbox({ items, index })} onSelect={selectPin}
          onOpenRef={isMobile && selectedPin.ref_place ? () => setSelectedRefId(selectedPin.ref_place) : null}
        />
      ) : (
        <>
          <GroupChips groups={groups} ungrouped={UNGROUPED} counts={counts} isHidden={isHidden}
            onToggle={toggleGroup} onSolo={soloGroup}
            onShowAll={() => updatePrefs({ hiddenGroups: [] })}
            onEdit={(g) => setGroupDlg({ group: g })} onAdd={() => setGroupDlg({ group: null })} />
          <PinList pins={pins} groups={groups} ungrouped={UNGROUPED} groupOf={groupOf} isHidden={isHidden}
            selectedPinId={selectedPinId} onSelect={selectPin} onUnpin={unpin}
            showLabels={prefs.showLabels} onShowLabels={(v) => updatePrefs({ showLabels: v })} onFit={() => fitPins()} />
        </>
      )}
    </>
  );

  const cinemaPanel = cinemaOn && (
    <CinemaPanel data={cinemaData} error={cinemaErr} view={cinView} sel={cinSel} onSel={updCin} me={me}
      onClose={() => updatePrefs({ refBucket: 'all' })} onFocusCinema={focusCinema} onRoute={routeTo} />
  );

  const refPanel = selectedRefId && (
    <RefPanel key={selectedRefId} refId={selectedRefId} summary={refSummary} pins={pins} pinTo={isMobile ? pinTo : null}
      me={me} route={target?.refId === selectedRefId ? route : null} mode={prefs.travelMode} onShowRoute={showRoute}
      onRoad={() => refSummary && setTarget({ lat: refSummary.lat, lng: refSummary.lng, refId: refSummary.id })}
      onClose={() => setSelectedRefId(null)} onPin={pinFromRef} onUnpin={unpin}
      onOpenImage={(items, index) => setLightbox({ items, index })} />
  );

  return (
    <div id="app">
      {isMobile ? (
        <>
          <div className="m-top">{search}</div>
          <Sheet snap={snap} onSnap={setSnap} peek={selectedRefId || selectedPin ? 124 : 80}
            head={!selectedRefId && !selectedPin && !cinemaOn && header}>
            {refPanel || (cinemaOn && !selectedPin ? cinemaPanel : body)}
          </Sheet>
        </>
      ) : (
        <aside id="sidebar">
          {header}
          {search}
          <div className="scroll">{body}</div>
        </aside>
      )}

      <main className="map-wrap">
        <MapView
          setMap={setMap} pins={pins} groupOf={groupOf} isHidden={isHidden} selectedPinId={selectedPinId}
          onSelectPin={selectPin} onMovePin={movePin} showLabels={prefs.showLabels}
          baseLayer={prefs.baseLayer} onBaseLayerChange={(name) => updatePrefs({ baseLayer: name })}
          preview={preview} refPlaces={prefs.refOn ? filteredRef : null} selectedRefId={selectedRefId}
          onSelectRef={selectRef} onPinHere={pinHere} isMobile={isMobile}
          me={me} area={area} locating={locating} onLocate={locate} onStopLocate={stopLocate}
          rings={ringsOn} onToggleRings={toggleRings} nearby={nearby} refOn={prefs.refOn}
          onShowRef={() => { if (!prefs.refOn) toggleRef(); if (me) showRings(me); }}
          cinemas={cinemaOn && cinView ? cinView.cinemas : null} selectedCinema={cinSel.cinema} onSelectCinema={focusCinema}
          target={target} route={route} onMoveTarget={(ll) => setTarget({ lat: ll.lat, lng: ll.lng })}
          onMapClick={(e) => {
            if (isMobile && snap !== 'peek') { setSnap('peek'); return; } // first tap only lowers the sheet
            if (me) setTarget({ lat: e.latlng.lat, lng: e.latlng.lng });
          }}
        />

        <div className="ref-toolbar">
          <button type="button" className={'ref-toggle' + (prefs.refOn ? ' on' : '')} onClick={toggleRef}
            title="Show popular places in Bali & Nusa Penida (Google rating ≥ 4★, over 1,000 reviews)">
            <span className="switch"><span /></span>
            ⭐ Reference
          </button>
          {prefs.refOn && (
            <div className="ref-filters">
              <div className="ref-legend">
                {cinemaOn ? (
                  <span>{cinView ? `🟢 ${cinView.cinemas.filter((c) => c.match).length} of ${cinView.cinemas.length} cinemas match` : 'Loading showtimes…'}</span>
                ) : (
                  <>
                    <span>{refPlaces ? `${filteredRef.length} places${isMobile ? '' : ' · ≥4★ · >1,000 reviews'}` : 'Loading…'}</span>
                    <span className="grad" style={{ background: refGradient(prefs.refBucket === 'all' ? 'other' : prefs.refBucket) }} />
                    <span className="grad-labels"><span>lower</span><span>higher rating &amp; reviews</span></span>
                  </>
                )}
              </div>
              <div className="seg">
                {[['all', 'All'], ['bali', 'Bali'], ['penida', 'Nusa Penida']].map(([v, l]) => (
                  <button key={v} type="button" className={prefs.refArea === v ? 'on' : ''} onClick={() => updatePrefs({ refArea: v })}>{l}</button>
                ))}
              </div>
              <div className="seg wrap">
                {BUCKETS.map((b) => (
                  <button key={b.id} type="button" className={prefs.refBucket === b.id ? 'on' : ''}
                    style={b.color && prefs.refBucket === b.id ? { background: b.color, borderColor: b.color } : undefined}
                    onClick={() => updatePrefs({ refBucket: b.id })}>
                    {b.color && <span className="bdot" style={{ background: b.color }} />}{b.label}
                  </button>
                ))}
              </div>
              {isFood && (
                <div className="seg wrap cuisines" aria-label="Cuisine">
                  {CUISINES.filter((c) => cuisineCounts[c.id] || prefs.refCuisine === c.id).map((c) => (
                    <button key={c.id} type="button" className={prefs.refCuisine === c.id ? 'on' : ''}
                      onClick={() => updatePrefs({ refCuisine: c.id })}>
                      {c.label} <span className="n">{cuisineCounts[c.id] || 0}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {target && !(target.refId && !isMobile) && (
          <RouteCard target={target} route={route} me={me} mode={prefs.travelMode}
            onMode={(m) => updatePrefs({ travelMode: m })} onClose={() => setTarget(null)}
            onPin={() => { pinHere(L.latLng(target.lat, target.lng)); setTarget(null); }}
            style={isMobile ? { // phones: only above the lowered sheet, so the card never hides the map
              bottom: (selectedRefId || selectedPin ? 124 : 80) + 10, display: snap === 'peek' ? undefined : 'none',
            } : cinemaOn ? { left: 'calc(50% - 200px)' } : undefined} />
        )}

        {!isMobile && (refPanel || (cinemaOn && cinemaPanel))}
      </main>

      {groupDlg && (
        <GroupDialog group={groupDlg.group} usedColors={groups.map((g) => g.color)}
          onSave={saveGroup} onDelete={deleteGroup} onClose={() => setGroupDlg(null)} />
      )}
      {pwPrompt && (
        <PasswordDialog onDone={(pw) => {
          if (pw) { setPassword(pw); toast('🔓 Unlocked on this device'); if (locked) reload(); }
          pwPrompt.resolve(pw);
          setPwPrompt(null);
        }} />
      )}
      {lightbox && <Lightbox key={lightbox.items[lightbox.index]?.full} items={lightbox.items} index={lightbox.index}
        onClose={() => setLightbox(null)} />}
      <div className={'toast' + (toastMsg ? ' show' : '')}>{toastMsg}</div>
    </div>
  );
}
