<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';

const props = defineProps({
  network: { type: Object, required: true },
  /** A Set of line ids to show. null = all lines. */
  visibleLines: { type: Object, default: null },
  /** A single line id to spotlight (others fade but stay visible). */
  focusLine: { type: String, default: null },
  selectedStation: { type: String, default: null },
  origin: { type: String, default: null },
  destination: { type: String, default: null },
  /** { tour: [...], rideIds: [...] } */
  activePlan: { type: Object, default: null },
  hoverStation: { type: String, default: null },
  fitToken: { type: Number, default: 0 },
  focusRequest: { type: Object, default: null },
  focusLineRequest: { type: Object, default: null },
  zoomRequest: { type: Object, default: null },
  resizeToken: { type: Number, default: 0 },
  /** Desktop pixels occupied by a floating side panel on the left. */
  leftInset: { type: Number, default: 0 },
});
const emit = defineEmits(['select-station', 'hover-station', 'view-change', 'background-click']);

const viewEl = ref(null);
const svgEl = ref(null);
const viewport = reactive({ width: 1200, height: 800 });
const camera = reactive({ x: 0, y: 0, k: 0.17 });
const panning = ref(false);
const hoveredRide = ref(null);
const isTouch = ref(false);
let userHasMoved = false;
let resizeObserver;
let resizeRaf = 0;
let cameraFrame = 0;
let suppressClickUntil = 0;

// Bounds depend on the selected city; use computeds rather than module-lifetime
// constants so switching between Beijing and Tianjin reframes correctly.
const world = computed(() => props.network.bounds);
const WORLD_W = computed(() => world.value[2] - world.value[0]);
const WORLD_H = computed(() => world.value[3] - world.value[1]);
const MIN_K = 0.03;
const MAX_K = 1.6;

const lineById = computed(() => new Map(props.network.lines.map(l => [l.id, l])));
const stationById = computed(() => new Map(props.network.stations.map(s => [s.id, s])));
const visibleIds = computed(() => props.visibleLines || new Set(props.network.lines.map(l => l.id)));
const hasRoute = computed(() => !!props.activePlan?.tour?.length);
const routeStops = computed(() => {
  const set = new Set();
  if (!hasRoute.value) return set;
  for (const t of props.activePlan.tour) {
    if (t.type === 'ride') for (const s of t.stops) set.add(s);
    else { set.add(t.at); set.add(t.toStation); }
  }
  return set;
});
const routeRides = computed(() => new Set(props.activePlan?.rideIds || []));
const ridesByLine = computed(() => {
  const m = new Map();
  for (const r of props.network.rides) {
    if (!m.has(r.lineId)) m.set(r.lineId, []);
    m.get(r.lineId).push(r);
  }
  return m;
});
const lineGroups = computed(() => props.network.lines
  .filter(l => visibleIds.value.has(l.id))
  .map(line => ({ line, rides: ridesByLine.value.get(line.id) || [] })));
const rideLine = computed(() => {
  const m = new Map();
  for (const r of props.network.rides) m.set(r.id, r.lineId);
  return m;
});
const routeLineSet = computed(() => new Set((props.activePlan?.rideIds || []).map(id => rideLine.value.get(id))));
const focusActive = computed(() => !!props.focusLine && visibleIds.value.has(props.focusLine));
function lineOpacity(lineId) {
  if (hasRoute.value && !routeLineSet.value.has(lineId)) return 0.2;
  if (focusActive.value && props.focusLine !== lineId) return 0.12;
  return 1;
}
const badgeList = computed(() => (props.network.badges || []).filter(b => visibleIds.value.has(b.lineId)
  && (!focusActive.value || props.focusLine === b.lineId) && (!hasRoute.value || routeLineSet.value.has(b.lineId))));
const lineWidth = computed(() => {
  const k = camera.k;
  if (k < 0.09) return 2.8;
  return Math.min(7.2, 3.15 + (k - 0.09) * 8.5);
});
const svgStyle = computed(() => ({
  '--line-world': `${lineWidth.value / camera.k}px`,
  '--casing-world': `${(lineWidth.value + 2.2) / camera.k}px`,
}));

/**
 * Greedy, priority-aware label collision avoidance in screen space. A naive
 * "show all labels when zoom > X" switch overlaps dozens of names in the
 * dense inner-city area; here important stations (route stops, selection,
 * interchanges) win first, then as many regular stations as fit without
 * overlap. More labels naturally appear as the user zooms in.
 */
const visibleLabelIds = computed(() => {
  const visible = new Set();
  const placedRects = [];
  const k = camera.k;
  const margin = 4;
  const candidates = [];
  const names = new Set(
    props.network.lines
      .filter(l => visibleIds.value.has(l.id))
      .flatMap(l => l.stationIds || []),
  );
  for (const st of props.network.stations) {
    if (!names.has(st.id)) continue;
    const forced = routeStops.value.has(st.id)
      || props.selectedStation === st.id || props.hoverStation === st.id;
    const tightFocus = visibleIds.value.size <= 2 || routeRides.value.size > 0;
    // In route mode we keep the map calm: endpoints, transfer stops, and
    // hovered/selected names only; the full stops list lives in the panel.
    if (hasRoute.value && !forced) continue;
    const onScreen = st.x * k + camera.x > 20 && st.x * k + camera.x < viewport.width - 20
      && st.y * k + camera.y > 20 && st.y * k + camera.y < viewport.height - 20;
    if (!onScreen && !forced) continue;
    candidates.push({
      st, forced,
      priority: (st.lines.length * 100) + (st.terminals?.length ? 25 : 0) - Math.min(st.name.length, 8) * 3,
    });
  }
  candidates.sort((a, b) => Number(b.forced) - Number(a.forced) || b.priority - a.priority || a.st.id.localeCompare(b.st.id, 'zh-Hans-CN'));
  for (const { st, forced } of candidates) {
    const g = labelGeometry(st);
    const sx = st.x * k + camera.x;
    const sy = st.y * k + camera.y;
    let width = 0;
    for (const ch of st.name) width += /[\u4e00-\u9fff]/.test(ch) ? g.fs * 1.03 : g.fs * 0.58;
    if (st.notice) width += g.fs * 3.2;
    const left = sx + g.dx + (g.anchor === 'end' ? -width : g.anchor === 'start' ? 0 : -width / 2);
    const rect = { left, right: left + width, top: sy + g.dy - g.fs * 0.86, bottom: sy + g.dy + g.fs * 0.28 };
    // Do not draw a label whose station itself is off-screen.
    if (sx < -6 || sx > viewport.width + 6 || sy < -6 || sy > viewport.height + 6) continue;
    const collides = placedRects.some(r => !(rect.right + margin < r.left || rect.left - margin > r.right || rect.bottom + margin < r.top || rect.top - margin > r.bottom));
    if (collides && !forced) continue;
    placedRects.push(rect);
    visible.add(st.id);
  }
  return visible;
});
function showLabel(st) { return visibleLabelIds.value.has(st.id); }
function isMajor(st) { return st.lines.length >= 3; }

/** Visual metrics for a station glyph, in screen pixels. */
function stationStyle(st) {
  const hub = st.lines.length > 1;
  const grow = camera.k > 0.45 ? 1.12 : 1;
  if (!hub) return { kind: 'dot', r: (camera.k < 0.15 ? 2.9 : 3.35) * grow, w: 0, h: 0 };
  const count = st.lines.length;
  const w = (13.8 + Math.min(8, (count - 2) * 4.2)) * grow;
  return { kind: 'pill', r: 4.65 * grow, w, h: 9.3 * grow };
}
/** Labels are screen-space: they stay readable at every zoom level. */
function labelGeometry(st) {
  const s = stationStyle(st);
  const base = camera.k < 0.15 ? 9.8 : 11.2;
  const fs = base * (st.lines.length > 1 ? 1.04 : 1);
  let dx = 0, dy = 0, anchor = 'middle';
  if (st.offX === 'left') { dx = -(st.lines.length > 1 ? s.w / 2 : s.r) - 4; anchor = 'end'; }
  else if (st.offX === 'right') { dx = (st.lines.length > 1 ? s.w / 2 : s.r) + 4; anchor = 'start'; }
  if (st.offY === 'top') dy = -s.h / 2 - 4;
  else if (st.offY === 'bottom') dy = s.h / 2 + fs * 0.86;
  else dy = fs * 0.32;
  // Precise offsets from RMP are not used in the browser: a screen-space
  // offset would depend on the export zoom. The generic, side-aware anchor
  // keeps labels attached to their station at any view scale.
  return { dx, dy, fs, anchor };
}
const badgeWidthCache = new Map();
function badgeWidth(b) {
  const key = `${b.text}|${b.lineId}`;
  if (badgeWidthCache.has(key)) return badgeWidthCache.get(key);
  let units = 0;
  for (const ch of b.text) units += /[\u4e00-\u9fff]/.test(ch) ? 1 : 0.55;
  const w = Math.ceil(22 + units * 13);
  badgeWidthCache.set(key, w);
  return w;
}

function pathOf(points) {
  if (!points?.length) return '';
  return 'M' + points.map(p => `${p[0]} ${p[1]}`).join('L');
}
const routePaths = computed(() => {
  const out = [];
  for (const r of props.network.rides) {
    if (routeRides.value.has(r.id)) out.push({ id: r.id, d: pathOf(r.pts), color: lineById.value.get(r.lineId)?.color || '#333' });
  }
  return out;
});
const walkLinks = computed(() => {
  if (!hasRoute.value) return [];
  return props.activePlan.tour.filter(t => t.type === 'walk').map((t, i) => {
    const a = stationById.value.get(t.at), b = stationById.value.get(t.toStation);
    return { id: i, d: a && b ? `M${a.x} ${a.y}L${b.x} ${b.y}` : '' };
  }).filter(w => w.d);
});
const transferStopIds = computed(() => {
  if (!hasRoute.value) return new Set();
  return new Set(props.activePlan.tour.filter(t => t.type !== 'ride').map(t => t.at));
});

// ---------- Camera ----------------------------------------------------------
function clampCamera(c) {
  c.k = Math.max(MIN_K, Math.min(MAX_K, c.k));
  const padX = Math.min(viewport.width * 0.3, 240);
  const padY = Math.min(viewport.height * 0.3, 220);
  const ww = WORLD_W.value * c.k, wh = WORLD_H.value * c.k;
  const leftEdge = Math.min(props.leftInset, viewport.width - 180);
  const usableW = viewport.width - leftEdge;
  if (ww <= usableW - padX * 2) c.x = leftEdge + (usableW - ww) / 2 - world.value[0] * c.k;
  else c.x = Math.min(leftEdge + padX - world.value[0] * c.k, Math.max(viewport.width - padX - world.value[2] * c.k, c.x));
  if (wh <= viewport.height - padY * 2) c.y = (viewport.height - wh) / 2 - world.value[1] * c.k;
  else c.y = Math.min(padY - world.value[1] * c.k, Math.max(viewport.height - padY - world.value[3] * c.k, c.y));
  return c;
}
function fitPadding() {
  const w = viewport.width;
  if (w >= 1120) return { l: 78, r: 78, t: 64, b: 50 };
  if (w >= 860) return { l: 48, r: 48, t: 72, b: 64 };
  if (w >= 640) return { l: 22, r: 22, t: 76, b: 78 };
  return { l: 12, r: 12, t: 72, b: 86 };
}
function fitCamera(pad = fitPadding()) {
  const left = Math.max(pad.l, props.leftInset + 28);
  const uw = Math.max(120, viewport.width - left - pad.r);
  const uh = Math.max(120, viewport.height - pad.t - pad.b);
  const k = Math.max(MIN_K, Math.min(MAX_K, Math.min(uw / WORLD_W.value, uh / WORLD_H.value)));
  return {
    k,
    x: left + uw / 2 - ((world.value[0] + world.value[2]) / 2) * k,
    y: pad.t + uh / 2 - ((world.value[1] + world.value[3]) / 2) * k,
  };
}
function applyCamera(next, animated = false) {
  cancelAnimationFrame(cameraFrame);
  const target = clampCamera({ ...next });
  if (!animated || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    Object.assign(camera, target);
    return;
  }
  const from = { ...camera };
  const t0 = performance.now();
  const ease = t => 1 - Math.pow(1 - t, 3);
  const step = now => {
    const t = Math.min(1, (now - t0) / 300), e = ease(t);
    camera.k = from.k * Math.pow(target.k / from.k, e);
    camera.x = from.x + (target.x - from.x) * e;
    camera.y = from.y + (target.y - from.y) * e;
    if (t < 1) cameraFrame = requestAnimationFrame(step);
    else { cameraFrame = 0; emitViewChange(); }
  };
  cameraFrame = requestAnimationFrame(step);
}
function fitAll(animated = true) {
  userHasMoved = false;
  applyCamera(fitCamera(), animated);
}
/** Starting view: whole network on desktop. On a phone, start a little more
 * zoomed into the urban core, which is how a map app opens in a new city. */
function initialView() {
  if (viewport.width < 660) {
    const meta = props.network.meta || {};
    const c = meta.initialCenter || [(world.value[0] + world.value[2]) / 2, (world.value[1] + world.value[3]) / 2];
    const k = Math.max(fitCamera().k, meta.mobileInitialZoom || 0.085);
    applyCamera({ k, x: viewport.width / 2 - c[0] * k, y: viewport.height / 2 + 16 - c[1] * k });
  } else {
    fitAll(false);
  }
}
function zoomBy(factor, anchor = null) {
  const ax = anchor?.x ?? viewport.width / 2, ay = anchor?.y ?? viewport.height / 2;
  const wx = (ax - camera.x) / camera.k, wy = (ay - camera.y) / camera.k;
  const k = Math.max(MIN_K, Math.min(MAX_K, camera.k * factor));
  applyCamera({ k, x: ax - wx * k, y: ay - wy * k }, true);
  userHasMoved = true;
}
const zoomIn = () => zoomBy(1.4);
const zoomOut = () => zoomBy(1 / 1.4);
function focusStation(id, scale, animated = true) {
  const s = stationById.value.get(id);
  if (!s) return;
  const mobile = viewport.width < 720;
  const k = scale ?? Math.max(camera.k, mobile ? 0.34 : 0.42);
  const usableLeft = Math.min(props.leftInset, viewport.width - 180);
  const dx = (usableLeft + (viewport.width - usableLeft) / 2) - viewport.width / 2;
  const dy = mobile ? -Math.min(96, viewport.height * 0.12) : 0;
  applyCamera({ k, x: viewport.width / 2 + dx - s.x * k, y: viewport.height / 2 + dy - s.y * k }, animated);
  userHasMoved = true;
}
function focusLineBounds(id) {
  const line = lineById.value.get(id);
  if (!line) return;
  const [x1, y1, x2, y2] = line.bounds;
  const bw = Math.max(x2 - x1, 650), bh = Math.max(y2 - y1, 650);
  const pad = fitPadding();
  const left = Math.max(pad.l, props.leftInset + 28);
  const uw = viewport.width - left - pad.r, uh = viewport.height - pad.t - pad.b;
  const k = Math.max(MIN_K, Math.min(MAX_K, Math.min(0.9 * uw / bw, 0.9 * uh / bh)));
  applyCamera({ k, x: left + uw / 2 - ((x1 + x2) / 2) * k, y: pad.t + uh / 2 - ((y1 + y2) / 2) * k }, true);
  userHasMoved = true;
}
/** Fit the visible geometry of a set of ride ids (used after planning). */
function fitRideIds(rideIds) {
  if (!rideIds?.length) return;
  const ids = new Set(rideIds);
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const r of props.network.rides) {
    if (!ids.has(r.id)) continue;
    for (const [x, y] of r.pts) {
      if (x < x1) x1 = x; if (x > x2) x2 = x;
      if (y < y1) y1 = y; if (y > y2) y2 = y;
    }
  }
  if (!Number.isFinite(x1)) return;
  // Include the endpoints' label envelopes so names aren't clipped.
  const padWorld = 150;
  x1 -= padWorld; y1 -= padWorld; x2 += padWorld; y2 += padWorld;
  const pad = fitPadding();
  const left = Math.max(pad.l, props.leftInset + 28);
  const uw = viewport.width - left - pad.r, uh = viewport.height - pad.t - pad.b;
  const bw = Math.max(620, x2 - x1), bh = Math.max(620, y2 - y1);
  const k = Math.max(MIN_K, Math.min(MAX_K, Math.min(uw / bw, uh / bh)));
  applyCamera({ k, x: left + uw / 2 - ((x1 + x2) / 2) * k, y: pad.t + uh / 2 - ((y1 + y2) / 2) * k }, true);
  userHasMoved = true;
}
function emitViewChange() {
  emit('view-change', { k: camera.k, width: viewport.width, height: viewport.height });
}

// ---------- Pointer gestures -------------------------------------------------
const pointers = new Map();
let drag = null, pinch = null;
function onPointerDown(ev) {
  if (ev.pointerType === 'mouse' && ev.button !== 0) return;
  if (ev.target.closest?.('[data-no-pan]')) return;
  pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
  // Capturing the pointer on a station would retarget the subsequent `click`
  // to the map container, so station taps would never open the detail panel.
  // Capture only for pans that start on empty map space; drags that begin on
  // a station still bubble here and pan normally.
  if (!ev.target.closest?.('[data-station-hit]')) {
    try { viewEl.value?.setPointerCapture(ev.pointerId); } catch { /* older browsers */ }
  }
  if (pointers.size === 1) {
    drag = { sx: ev.clientX, sy: ev.clientY, cx: camera.x, cy: camera.y, moved: false };
    pinch = null;
  } else if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), k: camera.k, midX: (a.x + b.x) / 2, midY: (a.y + b.y) / 2, cx: camera.x, cy: camera.y };
    drag = null;
  }
  if (ev.pointerType === 'touch') isTouch.value = true;
}
function onPointerMove(ev) {
  if (!pointers.has(ev.pointerId)) return;
  pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
  if (pointers.size === 2 && pinch) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    const rect = viewEl.value.getBoundingClientRect();
    const mx = (a.x + b.x) / 2 - rect.left, my = (a.y + b.y) / 2 - rect.top;
    const k = Math.max(MIN_K, Math.min(MAX_K, pinch.k * d / Math.max(1, pinch.dist)));
    const wx = (pinch.midX - rect.left - pinch.cx) / pinch.k;
    const wy = (pinch.midY - rect.top - pinch.cy) / pinch.k;
    camera.k = k;
    camera.x = mx - wx * k;
    camera.y = my - wy * k;
    clampCamera(camera);
    panning.value = true;
    userHasMoved = true;
    return;
  }
  if (!drag) return;
  const dx = ev.clientX - drag.sx, dy = ev.clientY - drag.sy;
  if (!drag.moved && Math.hypot(dx, dy) > 5) {
    drag.moved = true;
    panning.value = true;
    if (cameraFrame) { cancelAnimationFrame(cameraFrame); cameraFrame = 0; }
  }
  if (drag.moved) {
    camera.x = drag.cx + dx;
    camera.y = drag.cy + dy;
    clampCamera(camera);
    userHasMoved = true;
  }
}
function onPointerUp(ev) {
  const d = drag;
  pointers.delete(ev.pointerId);
  if (pointers.size < 2) pinch = null;
  if (pointers.size === 0) {
    drag = null;
    panning.value = false;
    if (d?.moved) {
      suppressClickUntil = performance.now() + 120;
      emitViewChange();
    }
  }
}
function onWheel(ev) {
  ev.preventDefault();
  const rect = viewEl.value.getBoundingClientRect();
  const factor = Math.exp(Math.max(-180, Math.min(180, -ev.deltaY)) * 0.0018);
  zoomBy(factor, { x: ev.clientX - rect.left, y: ev.clientY - rect.top });
}
function onMapClick(ev) {
  if (performance.now() < suppressClickUntil) return;
  if (ev.target?.closest?.('[data-station-hit]')) return;
  emit('background-click');
}
function onStationClick(st, ev) {
  if (performance.now() < suppressClickUntil) return;
  // At dense interchange clusters the circular hit areas overlap. Prefer the
  // station whose glyph is closest to the actual pointer, not whichever DOM
  // node happens to be painted last. Keyboard activation passes no event and
  // still targets the focused station directly.
  if (ev && Number.isFinite(ev.clientX)) {
    const rect = viewEl.value.getBoundingClientRect();
    const px = ev.clientX - rect.left, py = ev.clientY - rect.top;
    let best = st, bestDist = Infinity;
    for (const s of props.network.stations) {
      if (!s.lines.some(l => visibleIds.value.has(l))) continue;
      const sx = s.x * camera.k + camera.x, sy = s.y * camera.k + camera.y;
      if (sx < -20 || sx > viewport.width + 20 || sy < -20 || sy > viewport.height + 20) continue;
      // Station glyphs are centred at their data coordinates; allow a little
      // extra reach for pills and high zoom.
      const d = Math.hypot(sx - px, sy - py);
      if (d < bestDist) { bestDist = d; best = s; }
    }
    if (bestDist <= 22) { emit('select-station', best.id); return; }
  }
  emit('select-station', st.id);
}
function onStationKey(ev, st) {
  if (ev.key === 'Enter' || ev.key === ' ') {
    ev.preventDefault();
    emit('select-station', st.id);
  }
}
function enterStation(st) { emit('hover-station', st.id); }
function leaveStation(st) { if (props.hoverStation === st.id) emit('hover-station', null); }
function onStationFocus(st) { if (!isTouch.value) emit('hover-station', st.id); }
function onStationBlur(st) { if (props.hoverStation === st.id) emit('hover-station', null); }

// ---------- Resize & external commands -------------------------------------
function measure() {
  const el = viewEl.value;
  if (!el) return;
  const w = el.clientWidth, h = el.clientHeight;
  if (!w || !h) return;
  const prevW = viewport.width, prevH = viewport.height;
  viewport.width = w;
  viewport.height = h;
  if ((w !== prevW || h !== prevH) && !userHasMoved) applyCamera(fitCamera(), false);
  else clampCamera(camera);
}
function scheduleResize() {
  cancelAnimationFrame(resizeRaf);
  resizeRaf = requestAnimationFrame(() => {
    measure();
    emitViewChange();
  });
}
watch(() => props.network, () => {
  // Reset line hover and reframe for the new city's bounds.
  hoveredRide.value = null;
  userHasMoved = false;
  initialView();
  emitViewChange();
});
watch(() => props.fitToken, () => fitAll(true));
watch(() => props.focusRequest, req => { if (req?.station) focusStation(req.station, req.scale ?? undefined, true); });
watch(() => props.focusLineRequest, req => { if (req?.id) focusLineBounds(req.id); });
watch(() => props.zoomRequest, req => { if (!req?.token) return; req.delta > 0 ? zoomIn() : zoomOut(); });
watch(() => props.resizeToken, () => requestAnimationFrame(scheduleResize));
watch(() => props.leftInset, () => {
  // A panel opening / closing changes the usable canvas; reframe only if the
  // user hasn't taken manual control, otherwise just clamp the camera.
  if (!userHasMoved) applyCamera(fitCamera(), true);
  else clampCamera(camera);
});
watch(() => props.selectedStation, id => {
  if (!id) return;
  const s = stationById.value.get(id);
  if (!s) return;
  const sx = s.x * camera.k + camera.x, sy = s.y * camera.k + camera.y;
  const marginX = viewport.width >= 1120 ? 330 : 60, marginY = 90;
  if (sx < marginX || sx > viewport.width - marginX || sy < marginY || sy > viewport.height - marginY) {
    focusStation(id, Math.max(camera.k, viewport.width < 720 ? 0.34 : 0.42), true);
  }
});

onMounted(() => {
  measure();
  initialView();
  resizeObserver = new ResizeObserver(scheduleResize);
  resizeObserver.observe(viewEl.value);
  viewEl.value.addEventListener('wheel', onWheel, { passive: false });
  emitViewChange();
});
onBeforeUnmount(() => {
  cancelAnimationFrame(resizeRaf);
  cancelAnimationFrame(cameraFrame);
  resizeObserver?.disconnect();
  viewEl.value?.removeEventListener('wheel', onWheel);
});
defineExpose({ zoomIn, zoomOut, fitAll, focusStation, focusLineBounds, fitRideIds });
</script>

<template>
  <div
    ref="viewEl"
    class="metro-map"
    :class="{ 'is-panning': panning, 'is-touch': isTouch }"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerUp"
    @click="onMapClick"
  >
    <svg
      ref="svgEl"
      class="metro-svg"
      :style="svgStyle"
      :viewBox="`0 0 ${viewport.width} ${viewport.height}`"
      preserveAspectRatio="xMidYMid slice"
      role="application"
      :aria-label="`${network.meta?.city || ''}地铁交互式线路图，可拖动、缩放和点击车站`"
      @dblclick.prevent="zoomBy(1.4)"
    >
      <defs>
        <clipPath id="metro-clip">
          <rect x="0" y="0" :width="viewport.width" :height="viewport.height" />
        </clipPath>
        <radialGradient id="bg-vignette" cx="50%" cy="48%" r="70%">
          <stop offset="70%" stop-color="#ffffff" stop-opacity="0" />
          <stop offset="100%" stop-color="#e2e8df" stop-opacity="0.55" />
        </radialGradient>
        <pattern id="bg-dots" width="28" height="28" patternUnits="userSpaceOnUse">
          <circle cx="1" cy="1" r="1" fill="#cdd8cd" opacity="0.55" />
        </pattern>
      </defs>

      <!-- Pure transit schematic: a paper background with a faint dot grid,
           no roads, water, parks or administrative boundaries. -->
      <rect x="0" y="0" :width="viewport.width" :height="viewport.height" fill="#f6f8f4" />
      <rect x="0" y="0" :width="viewport.width" :height="viewport.height" fill="url(#bg-dots)" pointer-events="none" />

      <g clip-path="url(#metro-clip)">
        <g class="metro-world" :transform="`translate(${camera.x} ${camera.y}) scale(${camera.k})`">
          <!-- Base transit lines -->
          <g
            v-for="group in lineGroups"
            :key="group.line.id"
            class="line-group"
            :class="{ 'is-focus': focusActive && focusLine === group.line.id }"
            :style="{ opacity: lineOpacity(group.line.id) }"
            :data-line="group.line.id"
          >
            <template v-if="group.line.type === 'metro'">
              <path v-for="r in group.rides" :key="'c' + r.id" class="line-casing" :d="pathOf(r.pts)"
                @pointerenter="!hasRoute && (hoveredRide = r.id)" @pointerleave="hoveredRide === r.id && (hoveredRide = null)" />
              <path v-for="r in group.rides" :key="r.id" class="line-stroke" :d="pathOf(r.pts)" :stroke="group.line.color"
                @pointerenter="!hasRoute && (hoveredRide = r.id)" @pointerleave="hoveredRide === r.id && (hoveredRide = null)" />
            </template>
            <template v-else-if="group.line.type === 'tram'">
              <path v-for="r in group.rides" :key="r.id" class="tram-stroke" :d="pathOf(r.pts)" :stroke="group.line.color" />
              <path v-for="r in group.rides" :key="'d' + r.id" class="tram-dash" :d="pathOf(r.pts)" />
            </template>
            <template v-else>
              <path v-for="r in group.rides" :key="r.id" class="light-stroke" :d="pathOf(r.pts)" :stroke="group.line.color" />
            </template>
          </g>

          <!-- Hover highlight for desktop line segments -->
          <g v-if="hoveredRide && !hasRoute" class="line-hover" pointer-events="none">
            <path v-for="r in [network.rides.find(x => x.id === hoveredRide)].filter(Boolean)" :key="r.id"
              :d="pathOf(r.pts)" :stroke="lineById.get(r.lineId)?.color" />
          </g>

          <!-- Station glyphs (screen-space size via inverse zoom scale) -->
          <g class="station-layer">
            <g
              v-for="st in network.stations"
              v-show="st.lines.some(l => visibleIds.has(l))"
              :key="st.id"
              class="station"
              :class="{
                'is-hub': st.lines.length > 1,
                'is-selected': selectedStation === st.id,
                'is-origin': origin === st.id,
                'is-destination': destination === st.id,
                'is-on-route': routeStops.has(st.id),
                'is-interchange-stop': transferStopIds.has(st.id),
                'is-dimmed-by-route': hasRoute && !routeStops.has(st.id),
                'is-focus-line': focusActive && st.lines.includes(focusLine),
              }"
              :transform="`translate(${st.x} ${st.y}) scale(${1 / camera.k})`"
            >
              <circle
                class="station-hit"
                :r="camera.k < 0.15 ? 13 : 11"
                data-station-hit
                :data-station="st.id"
                tabindex="0"
                :aria-label="`${st.name}站，${st.lines.length > 1 ? `换乘站，${st.lines.length}条线路` : `地铁${st.lines[0]}号线`}${st.notice ? '，' + st.notice : ''}`"
                @click.stop="onStationClick(st, $event)"
                @pointerenter="enterStation(st)"
                @pointerleave="leaveStation(st)"
                @focus="onStationFocus(st)"
                @blur="onStationBlur(st)"
                @keydown="onStationKey($event, st)"
              />
              <circle
                v-if="selectedStation === st.id || origin === st.id || destination === st.id"
                class="station-ring"
                :class="{ 'ring-origin': origin === st.id, 'ring-destination': destination === st.id, 'ring-selected': selectedStation === st.id }"
                :r="Math.max(stationStyle(st).w / 2, stationStyle(st).r) + 5"
              />
              <template v-if="stationStyle(st).kind === 'pill'">
                <g :transform="`rotate(${st.lines.length > 1 && st.glyph?.rotate ? st.glyph.rotate : 0})`">
                  <rect
                    class="station-pill"
                    :x="-(stationStyle(st).w / 2 - 1)"
                    :y="-(stationStyle(st).h / 2 - 1)"
                    :width="stationStyle(st).w - 2"
                    :height="stationStyle(st).h - 2"
                    :rx="(stationStyle(st).h - 2) / 2"
                    :stroke="origin === st.id ? '#111' : '#27312d'"
                  />
                </g>
              </template>
              <template v-else>
                <circle class="station-dot station-dot--outer" :r="stationStyle(st).r + 0.7" />
                <circle class="station-dot" :r="stationStyle(st).r - 0.7" />
              </template>
              <circle v-if="st.notice === '施工封闭'" class="station-closed" :r="stationStyle(st).r + 2.5" />
              <!-- origin / destination pins -->
              <g v-if="origin === st.id" class="station-pin station-pin--origin" :transform="`translate(0 ${-(stationStyle(st).h / 2 + 15)})`">
                <path d="M0 7C-7 -2 -11 -5 -11 -10a11 11 0 1 1 22 0C11 -5 7 -2 0 7Z" />
                <text y="-6">起</text>
              </g>
              <g v-if="destination === st.id" class="station-pin station-pin--dest" :transform="`translate(0 ${-(stationStyle(st).h / 2 + 15)})`">
                <path d="M0 7C-7 -2 -11 -5 -11 -10a11 11 0 1 1 22 0C11 -5 7 -2 0 7Z" />
                <text y="-6">终</text>
              </g>
            </g>
          </g>

          <!-- Station labels -->
          <g class="station-label-layer" pointer-events="none">
            <template v-for="st in network.stations" :key="'label' + st.id">
              <g
                v-if="showLabel(st)"
                :transform="`translate(${st.x} ${st.y}) scale(${1 / camera.k})`"
                class="station-label-wrap"
                :class="{
                  'is-selected': selectedStation === st.id || origin === st.id || destination === st.id,
                  'is-on-route': routeStops.has(st.id),
                  'is-hub': st.lines.length > 1,
                  'is-notice': !!st.notice,
                }"
              >
                <text
                  class="station-label"
                  :x="labelGeometry(st).dx"
                  :y="labelGeometry(st).dy"
                  :text-anchor="labelGeometry(st).anchor"
                  :font-size="labelGeometry(st).fs"
                >{{ st.name }}<tspan v-if="st.notice" class="station-notice-text" dx="3">{{ st.notice }}</tspan></text>
              </g>
            </template>
          </g>

          <!-- Route glow, casing and colour stroke (vector-effect keeps widths in px) -->
          <g v-if="hasRoute" class="route-layer" pointer-events="none" aria-hidden="true">
            <path v-for="r in routePaths" :key="'g' + r.id" class="route-glow" :d="r.d" />
            <path v-for="r in routePaths" :key="'c' + r.id" class="route-casing" :d="r.d" />
            <path v-for="r in routePaths" :key="'s' + r.id" class="route-stroke" :d="r.d" :stroke="r.color" />
            <path v-for="w in walkLinks" :key="'w' + w.id" class="walk-link" :d="w.d" />
          </g>

          <!-- Line number badges from the source artboard; screen-fixed size. -->
          <g class="badge-layer" pointer-events="none">
            <g
              v-for="b in badgeList"
              :key="b.id"
              class="line-badge"
              :transform="`translate(${b.x} ${b.y}) scale(${1 / camera.k})`"
            >
              <rect :width="badgeWidth(b)" height="21" rx="4" :fill="b.color" />
              <text :x="badgeWidth(b) / 2" y="14.7" text-anchor="middle" font-size="12.3" font-weight="750" :fill="b.fg">{{ b.text }}</text>
            </g>
          </g>
        </g>
      </g>

      <rect x="0" y="0" :width="viewport.width" :height="viewport.height" fill="url(#bg-vignette)" pointer-events="none" />
    </svg>

    <!-- Hover preview: a ride's from/to and minutes. -->
    <Transition name="map-pop">
      <div v-if="hoveredRide && !hasRoute" class="map-hover-card" aria-hidden="true">
        <template v-for="r in [network.rides.find(x => x.id === hoveredRide)].filter(Boolean)" :key="r.id">
          <span class="hover-swatch" :style="{ background: lineById.get(r.lineId)?.color }"></span>
          <strong>{{ lineById.get(r.lineId)?.shortName }}</strong>
          <span class="hover-route">{{ r.a }} <i>↔</i> {{ r.b }}</span>
          <span class="hover-minutes">约 {{ Math.max(1, Math.round(r.minutes)) }} 分钟</span>
        </template>
      </div>
    </Transition>

    <div class="map-zoom" data-no-pan role="group" aria-label="地图缩放">
      <button type="button" aria-label="放大地铁图" title="放大" @click="zoomIn">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
      </button>
      <span class="zoom-divider"></span>
      <button type="button" aria-label="缩小地铁图" title="缩小" @click="zoomOut">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 12h14"/></svg>
      </button>
      <span class="zoom-divider"></span>
      <button type="button" aria-label="显示整张地铁图" title="全图" @click="fitAll(true)">
        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3m8 0h3a2 2 0 0 0 2-2v-3"/></svg>
      </button>
    </div>

    <div class="map-attribution" aria-label="线路图数据来源">
      <span>{{ network.meta?.attribution || '线路数据 HappyCode-HC / RailMapGen' }}</span><i>·</i><span>{{ network.meta?.license || 'CC BY 4.0' }}</span>
    </div>
  </div>
</template>
