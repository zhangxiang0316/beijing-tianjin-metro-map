/**
 * Build the compact Tianjin metro network used by the app.
 *
 * Source: AMap's public subway line directory (2026-12 snapshot saved in
 * .scratch/amap_tj.json). The source contains schematic map coordinates and
 * the drawn polyline for every line; this script projects stations onto those
 * polylines to derive station order and inter-station rides. Line names,
 * colours and operational status were cross-checked against the Tianjin Metro
 * Wikipedia article and its Adjacent-stations module (December 2026).
 *
 * Output shape matches src/data/network.json so both cities share the same
 * renderer, search and trip planner.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pinyin } from 'pinyin-pro';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'src', 'data', 'tianjin.json');
const raw = JSON.parse(fs.readFileSync(path.join(ROOT, '.scratch/amap_tj.json'), 'utf8'));

// The Jiang map artboard is ~1840 units wide. Scaling it to Beijing's design
// space (~5000 units across) keeps the same zoom ranges, line widths and
// label-size breakpoints for both maps.
const SCALE = 3.6;
const round = (v, d = 1) => Math.round(v * 10 ** d) / 10 ** d;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// Colours from Wikipedia's Module:Adjacent stations/天津地铁 (Dec 2026).
const LINE_META = [
  ['1', '1号线', 'Line 1', '#cb333b', '#ffffff', 1],
  ['2', '2号线', 'Line 2', '#e1e000', '#22220a', 2],
  ['3', '3号线', 'Line 3', '#00acd0', '#ffffff', 3],
  ['4', '4号线', 'Line 4', '#007a33', '#ffffff', 4],
  ['5', '5号线', 'Line 5', '#de6d10', '#ffffff', 5],
  ['6', '6号线', 'Line 6', '#994878', '#ffffff', 6],
  ['7', '7号线', 'Line 7', '#c6893f', '#22170a', 7],
  ['8', '8号线', 'Line 8', '#714993', '#ffffff', 8],
  ['9', '9号线', 'Line 9', '#0047bb', '#ffffff', 9],
  ['10', '10号线', 'Line 10', '#c4d600', '#232600', 10],
  ['11', '11号线', 'Line 11', '#002d72', '#ffffff', 11],
  ['Z4', 'Z4线', 'Line Z4', '#a57fb2', '#1d1424', 12],
  ['JZ', '津静线', 'Jinjing Line', '#f8b5c4', '#3a2028', 13],
];
const LINE_ORDER = LINE_META.map(m => m[0]);
const lines = LINE_META.map(([id, name, enName, color, fg, order]) => ({
  id, name, shortName: name, enName, color, fg,
  type: 'metro', legacyCode: id, order: order - 1,
}));
const byId = new Map(lines.map(l => [l.id, l]));
const line4 = byId.get('4');
line4.note = '中段在建，北段（小街—西站）与南段（东南角—新兴村）暂分段运营';
line4.sectionCount = 2;

// ---- Parse source lines -----------------------------------------------------
const RAW_TO_ID = {
  '1号线': '1', '2号线': '2', '3号线': '3', '4号线': '4', '5号线': '5', '6号线': '6',
  '7号线': '7', '8号线': '8', '9号线': '9', '10号线': '10', '11号线': '11',
  'Z4线': 'Z4', '津静线': 'JZ',
};
const parsePoint = s => {
  const [x, y] = String(s).trim().split(/\s+/).map(Number);
  return { x: x * SCALE, y: y * SCALE };
};
const rawEntries = raw.l.map((entry, i) => ({
  raw: entry,
  lineId: RAW_TO_ID[entry.ln.trim()],
  index: i,
  stations: entry.st.map(s => {
    const [lng, lat] = String(s.sl || '').split(',').map(Number);
    return { name: String(s.n).trim(), ...parsePoint(s.p), lng, lat, ...s };
  }),
  path: entry.c.map(parsePoint),
})).filter(e => e.lineId);

const missing = raw.l.filter(e => !RAW_TO_ID[e.ln.trim()]);
if (missing.length) console.warn('Unmapped source lines:', missing.map(e => e.ln));

// Projection of a point onto a polyline, with the cumulative distance along it.
function cumulative(pathPts) {
  const s = [0];
  for (let i = 1; i < pathPts.length; i++) s.push(s[i - 1] + dist(pathPts[i - 1], pathPts[i]));
  return s;
}
function projectOnPath(p, pathPts, cum) {
  let best = { d: Infinity, s: 0 };
  for (let i = 1; i < pathPts.length; i++) {
    const a = pathPts[i - 1], b = pathPts[i];
    const dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy;
    let t = len2 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    const q = { x: a.x + dx * t, y: a.y + dy * t };
    const d = Math.hypot(p.x - q.x, p.y - q.y);
    if (d < best.d) best = { d, s: cum[i - 1] + Math.sqrt(len2) * t };
  }
  return best;
}
/** Great-circle distance between two stations in km. */
function haversine(a, b) {
  if (!Number.isFinite(a.lng) || !Number.isFinite(b.lng)) return null;
  const R = 6371, toRad = x => x * Math.PI / 180;
  const dLat = toRad(b.lat - a.lat), dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function interpolate(ptA, sa, ptB, sb, s) {
  const f = sb === sa ? 0 : (s - sa) / (sb - sa);
  return { x: ptA.x + (ptB.x - ptA.x) * f, y: ptA.y + (ptB.y - ptA.y) * f };
}
/** Sub-polyline between cumulative positions sa and sb (sa < sb). */
function subPath(pathPts, cum, sa, sb) {
  const out = [];
  for (let i = 1; i < pathPts.length; i++) {
    const a = pathPts[i - 1], b = pathPts[i];
    const s0 = cum[i - 1], s1 = cum[i];
    if (s1 <= sa + 1e-6 || s0 >= sb - 1e-6) continue;
    if (s0 < sa) out.push({ ...a, _t: sa });
    const startT = Math.max(0, (sa - s0) / (s1 - s0 || 1));
    const endT = Math.min(1, (sb - s0) / (s1 - s0 || 1));
    if (endT > startT) {
      out.push({ x: a.x + (b.x - a.x) * startT, y: a.y + (b.y - a.y) * startT, _t: s0 + (s1 - s0) * startT });
      out.push({ x: a.x + (b.x - a.x) * endT, y: a.y + (b.y - a.y) * endT, _t: s0 + (s1 - s0) * endT });
    }
  }
  return out;
}

const stationByName = new Map();
const rides = [];
const ridesByLine = new Map(LINE_ORDER.map(id => [id, []]));
const lineStationOrder = new Map(LINE_ORDER.map(id => [id, []])); // raw path order
const lineSegments = new Map(LINE_ORDER.map(id => [id, []]));
const warnings = [];

for (const entry of rawEntries) {
  const { lineId, stations, path: pathPts } = entry;
  const cum = cumulative(pathPts);
  const proj = stations.map(st => ({ st, ...projectOnPath(st, pathPts, cum) }));
  // Order stations along the drawn line so direction and consecutive rides are
  // derived from the source drawing, not the order of AMap's station array.
  proj.sort((a, b) => a.s - b.s);
  for (const p of proj) if (p.d > 3) warnings.push(`${entry.raw.ln} ${p.st.name}: ${p.d.toFixed(1)} units from line path`);

  for (const st of stations) {
    if (!stationByName.has(st.name)) stationByName.set(st.name, st);
    else {
      const prev = stationByName.get(st.name);
      if (dist(prev, st) > 2) warnings.push(`same-name station at different places: ${st.name}`);
    }
  }
  for (const { st } of proj) {
    if (!lineStationOrder.get(lineId).includes(st.name)) lineStationOrder.get(lineId).push(st.name);
  }
  lineSegments.get(lineId).push(proj.map(p => p.st.name));

  for (let i = 1; i < proj.length; i++) {
    const A = proj[i - 1], B = proj[i];
    if (B.s - A.s < 1e-6) { warnings.push(`${lineId} ${A.st.name}->${B.st.name}: same projection`); continue; }
    const middle = subPath(pathPts, cum, A.s, B.s).filter(p => p._t > A.s + 1e-6 && p._t < B.s - 1e-6)
      .map(p => [round(p.x), round(p.y)]);
    const pts = [[round(A.st.x), round(A.st.y)], ...middle, [round(B.st.x), round(B.st.y)]];
    // Remove consecutive duplicates after snapping endpoints to station dots.
    const clean = pts.filter((p, i) => i === 0 || p[0] !== pts[i - 1][0] || p[1] !== pts[i - 1][1]);
    const km = haversine(A.st, B.st) ?? 0;
    const minutes = round(1.2 + (km / 36) * 60, 2);
    const ride = {
      id: `r${rides.length}`, lineId, a: A.st.name, b: B.st.name,
      minutes, pts: clean, km: round(km, 2),
    };
    rides.push(ride);
    ridesByLine.get(lineId).push(ride);
  }
}

// ---- Stations, adjacency, line ordering -------------------------------------
const neighborMap = new Map(); // lineId -> station -> Set
for (const id of LINE_ORDER) neighborMap.set(id, new Map());
const addNeighbor = (lineId, a, b) => {
  const m = neighborMap.get(lineId);
  if (!m.has(a)) m.set(a, new Set());
  if (!m.has(b)) m.set(b, new Set());
  m.get(a).add(b); m.get(b).add(a);
};
for (const r of rides) addNeighbor(r.lineId, r.a, r.b);

const stationLines = new Map();
for (const id of LINE_ORDER) {
  for (const st of lineStationOrder.get(id)) {
    if (!stationLines.has(st)) stationLines.set(st, []);
    if (!stationLines.get(st).includes(id)) stationLines.get(st).push(id);
  }
}

const stations = [];
for (const [id, rawSt] of stationByName) {
  const stLines = LINE_ORDER.filter(lid => stationLines.get(id)?.includes(lid));
  const neighbors = {};
  for (const lid of stLines) neighbors[lid] = [...(neighborMap.get(lid).get(id) || [])];
  const interc = stLines.length > 1;
  const fullPinyin = String(rawSt.sp || '').replace(/\s+/g, '').toLowerCase();
  const initials = pinyin(id, { pattern: 'first', toneType: 'none', nonZh: 'consecutive' }).replace(/\s+/g, '').toLowerCase();
  const enSource = String(rawSt.sp || '');
  const en = enSource ? enSource.split(/\s+/).map(w => w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : '').join(' ') : '';
  stations.push({
    id, name: id, en: en || id,
    pinyin: fullPinyin, initials,
    x: round(rawSt.x), y: round(rawSt.y),
    lines: stLines,
    precise: null,
    glyph: interc ? { type: 'pill', width: 15, height: 10, rotate: 0 } : { type: 'dot', radius: 4 },
    notice: null,
    terminals: stLines.filter(lid => (neighbors[lid]?.length || 0) === 1),
    extras: [],
    offX: 'right', offY: 'middle',
    neighbors,
  });
}
stations.sort((a, b) => a.id.localeCompare(b.id, 'zh-Hans-CN'));

function pathString(points) { return 'M' + points.map(p => p.join(',')).join('L'); }

for (const line of lines) {
  const order = lineStationOrder.get(line.id);
  line.stationIds = order;
  line.stationCount = order.length;
  line.terminals = order.filter(id => (neighborMap.get(line.id).get(id)?.size || 0) === 1);
  line.isLoop = line.terminals.length === 0;
  line.rides = ridesByLine.get(line.id).length;
  const pts = ridesByLine.get(line.id).flatMap(r => r.pts);
  line.bounds = [
    round(Math.min(...pts.map(p => p[0]))), round(Math.min(...pts.map(p => p[1]))),
    round(Math.max(...pts.map(p => p[0]))), round(Math.max(...pts.map(p => p[1]))),
  ];
  line.baseD = ridesByLine.get(line.id).map(r => pathString(r.pts)).join('');
  line.edgeCount = line.rides;
  if (line.id === '4') line.segments = lineSegments.get('4');
}

const xs = stations.map(s => s.x), ys = stations.map(s => s.y);
const bounds = [round(Math.min(...xs) - 180), round(Math.min(...ys) - 180), round(Math.max(...xs) + 180), round(Math.max(...ys) + 180)];
const center = [round((Math.min(...xs) + Math.max(...xs)) / 2), round((Math.min(...ys) + Math.max(...ys)) / 2)];

// Line badges: place one near the middle of each line, perpendicular to the
// local drawing direction. These are screen-fixed chips in MetroMap. In the
// source AMap artwork badges are not available, so this is a derived layout.
const badges = [];
for (const line of lines) {
  const lr = ridesByLine.get(line.id);
  if (!lr.length) continue;
  // Prefer a long ride near the middle to avoid dense interchange clusters.
  const withLen = lr.map(r => ({ r, len: r.pts.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - r.pts[i][0], p[1] - r.pts[i][1]), 0) }));
  withLen.sort((a, b) => b.len - a.len);
  const pick = withLen[Math.floor(withLen.length / 2)].r;
  const p = pick.pts[Math.floor(pick.pts.length / 2)];
  const prev = pick.pts[Math.max(0, Math.floor(pick.pts.length / 2) - 1)];
  const next = pick.pts[Math.min(pick.pts.length - 1, Math.floor(pick.pts.length / 2) + 1)];
  let nx = -(next[1] - prev[1]), ny = next[0] - prev[0];
  const nl = Math.hypot(nx, ny) || 1; nx /= nl; ny /= nl;
  const off = 150;
  badges.push({ id: `b${badges.length}`, x: round(p[0] + nx * off), y: round(p[1] + ny * off), text: line.shortName, lineId: line.id, color: line.color, fg: line.fg });
}

const output = {
  meta: {
    city: '天津', region: '天津市', version: '2026.12', title: '天津地铁线网',
    generatedFrom: '高德地图天津地铁线路图（2026-12 获取），线路名称、颜色与运营状态核对自维基百科天津地铁条目',
    creditUrl: 'https://www.amap.com/subway',
    attribution: '线路数据 高德地图 · 维基百科核对',
    license: '以原站声明为准',
    notes: '线路为相对比例示意图；站间用时按里程估算，不含候车。',
    fareModel: 'tianjin',
    initialCenter: [2862, 3010],
    mobileInitialZoom: 0.06,
    updatedAt: '2026-12',
  },
  bounds,
  stats: {
    lines: lines.length,
    stations: stations.length,
    interchanges: stations.filter(s => s.lines.length > 1).length,
    rides: rides.length,
  },
  lines: lines.map(l => ({ ...l, bounds: l.bounds.map(round) })),
  stations,
  rides,
  transfers: [],
  badges,
};

fs.writeFileSync(OUT, JSON.stringify(output));
console.log('Wrote', path.relative(ROOT, OUT), (fs.statSync(OUT).size / 1024).toFixed(0) + ' KB');
console.log('Lines:', lines.length, 'stations:', stations.length, 'interchanges:', output.stats.interchanges, 'rides:', rides.length, 'badges:', badges.length);
console.log('Line counts:', lines.map(l => `${l.shortName}:${l.stationCount}`).join(' '));
if (warnings.length) { console.log('Warnings (' + warnings.length + '):'); for (const w of warnings.slice(0, 20)) console.log(' ', w); }
else console.log('No geometry warnings.');
