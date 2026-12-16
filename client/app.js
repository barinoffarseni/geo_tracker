// (() => {
//     'use strict';

//     const CFG = {
//       KEY: 'geo_tracker_v1',
//       MAX_ACC: 100,            // м — точки с худшей точностью отбрасываем
//       MAX_SPEED: 70,           // м/с — «телепорты» отбрасываем
//       DEFAULT_VIEW: [55.7558, 37.6173],
//       DEFAULT_ZOOM: 12,
//       DEMO_POINTS: 80,
//       DEMO_STEP_M: 4,
//       DEMO_DT_MS: 1500,
//       DEMO_REPLAY_MS: 45,
//     };

//     const $ = (id) => document.getElementById(id);

//     const state = {
//       points: [],
//       running: false,
//       mode: null,              // 'gps' | 'demo' | null
//       watchId: null,
//       timer: null,
//       follow: true,
//     };

//     let map = null;
//     let polyline = null;
//     let marker = null;
//     let accCircle = null;
//     let demoTimer = null;
//     let saveTimer = null;

//     // ---------- утилиты ----------
//     const distM = (a, b) => {
//       const R = 6371000, rad = Math.PI / 180;
//       const dLat = (b.lat - a.lat) * rad;
//       const dLng = (b.lng - a.lng) * rad;
//       const s = Math.sin(dLat / 2) ** 2 +
//         Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
//       return 2 * R * Math.asin(Math.sqrt(s));
//     };

//     const fmtDist = (m) => m < 1000
//       ? `${Math.round(m)} м`
//       : `${(m / 1000).toFixed(m < 10000 ? 2 : 1)} км`;
//     const fmtSpeed = (mps) => `${(mps * 3.6).toFixed(1)} км/ч`;

//     function fmtTime(ms) {
//       const s = Math.max(0, Math.round(ms / 1000));
//       const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
//       return h
//         ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
//         : `${m}:${String(sec).padStart(2, '0')}`;
//     }

//     function totalDist() {
//       let d = 0;
//       for (let i = 1; i < state.points.length; i++) d += distM(state.points[i - 1], state.points[i]);
//       return d;
//     }

//     function durationMs() {
//       const p = state.points;
//       if (!p.length) return 0;
//       if (state.running && state.mode === 'gps') return Date.now() - p[0].ts;
//       return Math.max(0, p[p.length - 1].ts - p[0].ts);
//     }

//     function setStatus(text, kind = '') {
//       const el = $('status');
//       el.textContent = text;
//       el.className = 'status' + (kind ? ' ' + kind : '');
//     }

//     // ---------- UI ----------
//     function updateUI() {
//       const pts = state.points;
//       const d = totalDist();
//       const dur = durationMs();

//       $('dist').textContent = fmtDist(d);
//       $('time').textContent = fmtTime(dur);
//       $('avg').textContent = dur > 0 ? fmtSpeed(d / (dur / 1000)) : '—';

//       let cur = null;
//       if (pts.length >= 2) {
//         const a = pts[pts.length - 2], b = pts[pts.length - 1];
//         const dt = (b.ts - a.ts) / 1000;
//         if (dt > 0) cur = distM(a, b) / dt;
//       }
//       $('speed').textContent = state.running && cur != null ? fmtSpeed(cur) : '—';

//       $('points').textContent = pts.length;
//       $('acc').textContent = pts.length ? `±${Math.round(pts[pts.length - 1].acc || 0)} м` : '—';

//       $('btnStart').disabled = state.running;
//       $('btnStop').disabled = !state.running;
//       $('btnDemo').disabled = state.running;
//     }

//     function initMap() {
//       if (!window.L) {
//         setStatus('Карта не загрузилась (CDN Leaflet недоступен) — трекер работает без карты.', 'warn');
//         return;
//       }
//       map = L.map('map', { zoomControl: false }).setView(CFG.DEFAULT_VIEW, CFG.DEFAULT_ZOOM);

//       L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
//         maxZoom: 19,
//         attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
//       }).addTo(map);

//       polyline = L.polyline([], {
//         color: '#2ee6a6', weight: 5, opacity: 0.95, lineJoin: 'round', lineCap: 'round',
//       }).addTo(map);

//       const icon = L.divIcon({
//         className: 'gps-icon',
//         html: '<div class="gps-dot"></div>',
//         iconSize: [20, 20],
//         iconAnchor: [10, 10],
//       });
//       marker = L.marker(CFG.DEFAULT_VIEW, { icon, interactive: false, keyboard: false, zIndexOffset: 1000 });
//       accCircle = L.circle(CFG.DEFAULT_VIEW, {
//         radius: 0, color: '#2ee6a6', weight: 1, opacity: 0.5,
//         fillColor: '#2ee6a6', fillOpacity: 0.08, interactive: false,
//       });
//     }

//     function renderTrack() {
//       if (!map) return;
//       const pts = state.points;
//       polyline.setLatLngs(pts.map((p) => [p.lat, p.lng]));

//       if (!pts.length) {
//         if (map.hasLayer(marker)) map.removeLayer(marker);
//         if (map.hasLayer(accCircle)) map.removeLayer(accCircle);
//         return;
//       }

//       const last = pts[pts.length - 1];
//       const ll = [last.lat, last.lng];
//       marker.setLatLng(ll);
//       if (!map.hasLayer(marker)) marker.addTo(map);
//       accCircle.setLatLng(ll);
//       accCircle.setRadius(last.acc || 0);
//       if (!map.hasLayer(accCircle)) accCircle.addTo(map);

//       if (state.follow) map.panTo(ll, { animate: true, duration: 0.35 });
//     }

//     // ---------- сохранение в localStorage ----------
//     function scheduleSave() {
//       clearTimeout(saveTimer);
//       saveTimer = setTimeout(() => {
//         try {
//           localStorage.setItem(CFG.KEY, JSON.stringify({ points: state.points }));
//         } catch (e) { /* приватный режим / переполнение — не критично */ }
//       }, 400);
//     }

//     function loadSaved() {
//       let raw = null;
//       try { raw = localStorage.getItem(CFG.KEY); } catch (e) { return false; }
//       if (!raw) return false;
//       try {
//         const data = JSON.parse(raw);
//         const pts = Array.isArray(data && data.points) ? data.points : [];
//         state.points = pts
//           .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng) && Number.isFinite(p.ts))
//           .map((p) => ({
//             lat: p.lat,
//             lng: p.lng,
//             acc: Number.isFinite(p.acc) ? p.acc : 0,
//             ts: p.ts,
//           }));
//         if (!state.points.length) return false;
//         renderTrack();
//         updateUI();
//         if (map && state.points.length > 1) {
//           map.fitBounds(polyline.getBounds(), { padding: [70, 70], maxZoom: 17 });
//         } else if (map) {
//           map.setView([state.points[0].lat, state.points[0].lng], 16);
//         }
//         setStatus(`Восстановлен сохранённый трек: ${state.points.length} точек.`, 'ok');
//         return true;
//       } catch (e) {
//         console.warn('Не удалось прочитать сохранённый трек', e);
//         return false;
//       }
//     }

//     // ---------- добавление точки ----------
//     function addPoint(p) {
//       state.points.push(p);
//       if (state.points.length === 1 && map) map.setView([p.lat, p.lng], 16);
//       renderTrack();
//       updateUI();
//       scheduleSave();
//     }

//     // ---------- GPS ----------
//     function onPos(pos) {
//       if (state.mode !== 'gps' || !state.running) return;
//       const c = pos.coords;
//       const p = {
//         lat: c.latitude,
//         lng: c.longitude,
//         acc: c.accuracy || 0,
//         ts: pos.timestamp || Date.now(),
//       };
//       const prev = state.points[state.points.length - 1];

//       if (!prev) {
//         if (p.acc > 500) {
//           setStatus(`Ждём точный сигнал GPS (сейчас ±${Math.round(p.acc)} м)…`, 'warn');
//           return;
//         }
//       } else {
//         const dt = (p.ts - prev.ts) / 1000;
//         const jump = distM(prev, p);
//         const badAccuracy = p.acc > CFG.MAX_ACC && state.points.length > 1;
//         const teleport = dt > 0 && jump / dt > CFG.MAX_SPEED;
//         if (badAccuracy || teleport) {
//           setStatus(`Точка отброшена (точность ±${Math.round(p.acc)} м, скачок ${Math.round(jump)} м)`, 'warn');
//           return;
//         }
//       }

//       addPoint(p);
//       setStatus(`Запись идёт · точность ±${Math.round(p.acc)} м`, 'ok');
//     }

//     function onPosError(err) {
//       if (state.mode !== 'gps') return;
//       const msg = {
//         1: 'Доступ к геолокации запрещён. Разрешите его в настройках сайта в браузере.',
//         2: 'Местоположение недоступно (нет сигнала GPS или сети).',
//         3: 'Таймаут GPS. Попробуйте выйти на открытое место.',
//       }[err.code] || 'Ошибка геолокации.';
//       if (err.code === 1) stopTracking();
//       setStatus(msg, 'err');
//     }

//     function startTracking() {
//       if (state.running) return;
//       if (!window.isSecureContext) {
//         setStatus('Геолокация работает только на HTTPS или http://localhost. Запустите: python3 -m http.server 8000', 'err');
//         return;
//       }
//       if (!navigator.geolocation) {
//         setStatus('Этот браузер не поддерживает геолокацию.', 'err');
//         return;
//       }
//       state.mode = 'gps';
//       state.running = true;
//       setStatus(state.points.length ? 'Продолжаем трек…' : 'Запрашиваем доступ к геолокации…');
//       state.watchId = navigator.geolocation.watchPosition(onPos, onPosError, {
//         enableHighAccuracy: true,
//         maximumAge: 2000,
//         timeout: 20000,
//       });
//       state.timer = setInterval(updateUI, 500);
//       updateUI();
//     }

//     function stopTracking() {
//       if (state.watchId != null && navigator.geolocation) navigator.geolocation.clearWatch(state.watchId);
//       state.watchId = null;
//       if (state.timer) { clearInterval(state.timer); state.timer = null; }
//       if (demoTimer) { clearInterval(demoTimer); demoTimer = null; }

//       const wasRunning = state.running;
//       const wasMode = state.mode;
//       state.running = false;
//       state.mode = null;
//       updateUI();

//       if (wasRunning && wasMode === 'gps' && state.points.length) {
//         setStatus(`Запись остановлена · ${fmtDist(totalDist())} · ${fmtTime(durationMs())}`, '');
//       } else if (wasRunning) {
//         setStatus('Запись остановлена.', '');
//       }
//       scheduleSave();
//     }

//     function resetTrack() {
//       stopTracking();
//       state.points = [];
//       renderTrack();
//       updateUI();
//       try { localStorage.removeItem(CFG.KEY); } catch (e) { /* ок */ }
//       setStatus('Трек очищен.', '');
//     }

//     // ---------- генерация демо-трека ----------
//     function angleDelta(from, to) {
//       return Math.atan2(Math.sin(to - from), Math.cos(to - from));
//     }

//     function makeDemoPath(start) {
//       const R = 111320;
//       const pts = [];
//       const lat0 = start.lat, lng0 = start.lng;
//       let lat = lat0, lng = lng0;
//       let heading = Math.random() * Math.PI * 2;
//       const t0 = Date.now();

//       for (let i = 0; i < CFG.DEMO_POINTS; i++) {
//         heading += (Math.random() - 0.5) * 0.6;

//         const dx = (lng - lng0) * R * Math.cos(lat0 * Math.PI / 180);
//         const dy = (lat - lat0) * R;
//         const dd = Math.hypot(dx, dy);
//         if (dd > 220) {
//           const back = Math.atan2(-dy, -dx);
//           heading += angleDelta(heading, back) * 0.22;
//         }

//         lat += (Math.cos(heading) * CFG.DEMO_STEP_M) / R;
//         lng += (Math.sin(heading) * CFG.DEMO_STEP_M) / (R * Math.cos(lat * Math.PI / 180));
//         pts.push({ lat, lng, acc: 6, ts: t0 + i * CFG.DEMO_DT_MS });
//       }
//       return pts;
//     }

//     function generateDemo() {
//       if (state.running) stopTracking();

//       let start;
//       if (state.points.length) {
//         start = state.points[state.points.length - 1];
//       } else if (map) {
//         const c = map.getCenter();
//         start = { lat: c.lat, lng: c.lng };
//       } else {
//         start = { lat: CFG.DEFAULT_VIEW[0], lng: CFG.DEFAULT_VIEW[1] };
//       }

//       const pts = makeDemoPath(start);
//       state.mode = 'demo';
//       state.running = true;
//       updateUI();
//       setStatus('Генерация трека…', 'ok');

//       let i = 0;
//       const tick = () => {
//         if (!state.running || state.mode !== 'demo') return;
//         addPoint(pts[i++]);
//         if (i >= pts.length) {
//           clearInterval(demoTimer);
//           demoTimer = null;
//           state.running = false;
//           state.mode = null;
//           updateUI();
//           scheduleSave();
//           setStatus(`Трек сгенерирован: ${state.points.length} точек, ${fmtDist(totalDist())}.`, 'ok');
//         }
//       };
//       tick();
//       demoTimer = setInterval(tick, CFG.DEMO_REPLAY_MS);
//       state.timer = setInterval(updateUI, 500);
//     }

//     // ---------- экспорт GPX ----------
//     function exportGPX() {
//       if (!state.points.length) {
//         setStatus('Нет трека для экспорта.', 'warn');
//         return;
//       }
//       const iso = (ts) => new Date(ts).toISOString();
//       const trkpts = state.points.map((p) =>
//         `      <trkpt lat="${p.lat.toFixed(6)}" lon="${p.lng.toFixed(6)}"><time>${iso(p.ts)}</time></trkpt>`
//       ).join('\n');

//       const gpx = `<?xml version="1.0" encoding="UTF-8"?>
// <gpx version="1.1" creator="Geo Tracker" xmlns="http://www.topografix.com/GPX/1/1">
//   <trk>
//     <name>Geo Tracker ${new Date().toISOString().slice(0, 16).replace('T', ' ')}</name>
//     <trkseg>
// ${trkpts}
//     </trkseg>
//   </trk>
// </gpx>`;

//       const blob = new Blob([gpx], { type: 'application/gpx+xml' });
//       const url = URL.createObjectURL(blob);
//       const a = document.createElement('a');
//       const stamp = new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
//       a.href = url;
//       a.download = `geotrack-${stamp}.gpx`;
//       document.body.appendChild(a);
//       a.click();
//       a.remove();
//       setTimeout(() => URL.revokeObjectURL(url), 1000);
//       setStatus('GPX-файл сформирован.', 'ok');
//     }

//     // ---------- инициализация ----------
//     function init() {
//       initMap();
//       const restored = loadSaved();

//       $('btnStart').addEventListener('click', startTracking);
//       $('btnStop').addEventListener('click', stopTracking);
//       $('btnDemo').addEventListener('click', generateDemo);
//       $('btnReset').addEventListener('click', resetTrack);
//       $('btnExport').addEventListener('click', exportGPX);
//       $('chkFollow').addEventListener('change', (e) => { state.follow = e.target.checked; });

//       updateUI();

//       if (location.protocol === 'file:') {
//         setStatus('Открыто как file://. Если геолокация не сработает — запустите: python3 -m http.server 8000 и откройте http://localhost:8000', 'warn');
//       } else if (!window.isSecureContext) {
//         setStatus('Нужен HTTPS или http://localhost — иначе браузер не даст геолокацию.', 'err');
//       } else if (!restored) {
//         setStatus('Нажмите «Старт» для записи GPS-трека или «Сгенерировать трек» для демо.', '');
//       }
//     }

//     window.addEventListener('beforeunload', (e) => {
//       if (state.running) {
//         e.preventDefault();
//         e.returnValue = '';
//       }
//     });

//     init();
//   })();