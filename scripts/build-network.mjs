/**
 * Build the compact, app-ready Beijing metro network from the CC BY 4.0
 * RailMapGen source map (https://github.com/HappyCode-HC/Beijing-Subway-Map).
 *
 * The upstream graph stores station coordinates in an SVG design space and
 * edges as Catmull-Rom curves in a chord-relative coordinate system. This
 * script converts those curves to plain world-space polylines, joins the
 * graph across unnamed transfer nodes, and builds routing edges.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pinyin } from 'pinyin-pro';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'src', 'data');
fs.mkdirSync(OUT, { recursive: true });

const raw = JSON.parse(fs.readFileSync(path.join(ROOT, '.scratch/map_now.json'), 'utf8'));
const graph = raw.graph;
const nodes = new Map(graph.nodes.map(n => [n.key, n]));
const rawEdges = graph.edges;
// Amap's public transfer directory supplies romanised search aliases. It is
// only used for the optional `pinyin` field; the geometry above stays the
// single source of truth for this app.
let pinyinByName = new Map();
try {
  const amap = JSON.parse(fs.readFileSync(path.join(ROOT, '.scratch/amap_drw.json'), 'utf8'));
  for (const line of amap.l || []) for (const stn of line.st || []) {
    if (stn.n && stn.sp && !pinyinByName.has(stn.n)) {
      const full = String(stn.sp).replace(/\s+/g, '').toLowerCase();
      // Amap only supplies full romanisation (and some fields are camel-cased
      // full names rather than syllable-separated), so compute proper initials
      // from the Chinese station name at build time.
      const initials = pinyin(stn.n, { pattern: 'first', toneType: 'none', nonZh: 'consecutive' })
        .replace(/\s+/g, '').toLowerCase();
      pinyinByName.set(stn.n, { full, initials });
    }
  }
} catch { /* aliases are optional */ }

const STATION_TYPES = new Set(['bjsubway-basic', 'shmetro-int', 'suzhourt-basic']);
const PALETTE_TO_LINE = {
  bj1: '1', bj2: '2', bj3: '3', bj4: '4', bj5: '5', bj6: '6', bj7: '7', bj8: '8', bj9: '9',
  bj10: '10', bj11: '11', bj12: '12', bj13: '13', bj14: '14', bj15: '15', bj16: '16',
  bj17: '17', bj18: '18', bj19: '19', bj26s1: 'S1', bj34sj: 'CA', bj24yz: 'YZ',
  bj35dj: 'DA', bj25fs: 'FS', bj27cp: 'CP', btxj: 'XJ', btt1: 'T1', sh1: 'T1',
};

// Canonical metadata uses the colour set actually rendered by the source map.
const LINE_META = {
  '1': ['1号线 / 八通线', '1号线', 'Line 1 / Batong Line', '#c23a30', '#ffffff', 'metro', '01'],
  '2': ['2号线', '2号线', 'Line 2', '#006098', '#ffffff', 'metro', '02'],
  '3': ['3号线', '3号线', 'Line 3', '#ce093d', '#ffffff', 'metro', '03'],
  '4': ['4号线 / 大兴线', '4号线', 'Line 4 / Daxing Line', '#008e9c', '#ffffff', 'metro', '04'],
  '5': ['5号线', '5号线', 'Line 5', '#a6217f', '#ffffff', 'metro', '05'],
  '6': ['6号线', '6号线', 'Line 6', '#d29700', '#ffffff', 'metro', '06'],
  '7': ['7号线', '7号线', 'Line 7', '#f6c582', '#3a2c18', 'metro', '07'],
  '8': ['8号线', '8号线', 'Line 8', '#009b6b', '#ffffff', 'metro', '08'],
  '9': ['9号线', '9号线', 'Line 9', '#8fc31f', '#24320d', 'metro', '09'],
  '10': ['10号线', '10号线', 'Line 10', '#009bc0', '#ffffff', 'metro', '10'],
  '11': ['11号线', '11号线', 'Line 11', '#ed796b', '#ffffff', 'metro', '11'],
  '12': ['12号线', '12号线', 'Line 12', '#bd6f16', '#ffffff', 'metro', '12'],
  '13': ['13号线', '13号线', 'Line 13', '#f9e700', '#3d3600', 'metro', '13'],
  '14': ['14号线', '14号线', 'Line 14', '#d5a7a1', '#3c251f', 'metro', '14'],
  '15': ['15号线', '15号线', 'Line 15', '#5b2c68', '#ffffff', 'metro', '15'],
  '16': ['16号线', '16号线', 'Line 16', '#76a32e', '#ffffff', 'metro', '16'],
  '17': ['17号线', '17号线', 'Line 17', '#00a9a9', '#ffffff', 'metro', '17'],
  '18': ['18号线', '18号线', 'Line 18', '#776cb1', '#ffffff', 'metro', '18'],
  '19': ['19号线', '19号线', 'Line 19', '#d6abc1', '#3d2932', 'metro', '19'],
  'S1': ['S1线', 'S1线', 'Line S1', '#b35a20', '#ffffff', 'metro', '20'],
  'CP': ['昌平线', '昌平线', 'Changping Line', '#de82b2', '#3b1d2d', 'metro', '21'],
  'FS': ['房山线', '房山线', 'Fangshan Line', '#e46022', '#ffffff', 'metro', '22'],
  'YF': ['燕房线', '燕房线', 'Yanfang Line', '#e46022', '#ffffff', 'metro', '23'],
  'YZ': ['亦庄线', '亦庄线', 'Yizhuang Line', '#e40077', '#ffffff', 'metro', '24'],
  'T1': ['亦庄T1线', 'T1线', 'Yizhuang T1 Line', '#e5061b', '#ffffff', 'light', '25'],
  'XJ': ['西郊线', '西郊线', 'Xijiao Line', '#e50619', '#ffffff', 'tram', '26'],
  'CA': ['首都机场线', '机场线', 'Capital Airport Express', '#a29bbb', '#241c30', 'metro', '27'],
  'DA': ['大兴机场线', '大兴机场线', 'Daxing Airport Express', '#004a9f', '#ffffff', 'metro', '28'],
};
const LINE_ORDER = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14', '15', '16', '17', '18', '19', 'S1', 'CP', 'FS', 'YF', 'YZ', 'T1', 'XJ', 'CA', 'DA'];
const LINES = LINE_ORDER.map((id, i) => {
  const [name, shortName, enName, color, fg, type, legacyCode] = LINE_META[id];
  return { id, name, shortName, enName, color, fg, type, legacyCode, order: i };
});

const paletteOfEdge = e => {
  const a = e.attributes;
  return a['single-color']?.color || a['bjsubway-tram']?.color || a['mtr-light-rail']?.color || null;
};
const lineOfEdge = e => {
  const pal = paletteOfEdge(e);
  return pal ? PALETTE_TO_LINE[pal[1]] ?? null : null;
};
const infoOfNode = n => {
  const a = n.attributes;
  const t = a.type;
  return { type: t, info: t in a && a[t] && typeof a[t] === 'object' ? a[t] : {} };
};
const stationNameOfNode = n => {
  const { type, info } = infoOfNode(n);
  return STATION_TYPES.has(type) ? (info.names?.[0] || '').replaceAll('</br>', ' ') : '';
};

// ---------- 1. Station groups ------------------------------------------------
/** name -> group. The source has six unnamed station nodes at the opposite end
 * of a paid-area link. They are physically the same station complex as the
 * named neighbour (e.g. the airport line platform at Sanyuanqiao), so merge
 * them into the named group. Two named-to-named links are different stations
 * connected by an out-of-station interchange corridor and stay separate. */
const groups = new Map();
const owner = new Map(); // raw node key -> group name
const paidLinks = [];
for (const n of graph.nodes) {
  const name = stationNameOfNode(n);
  if (name) {
    if (!groups.has(name)) groups.set(name, { id: name, nodes: [] });
    groups.get(name).nodes.push(n);
    owner.set(n.key, name);
  }
}
for (const e of rawEdges) {
  if (e.attributes.style !== 'mtr-paid-area') continue;
  const a = owner.get(e.source);
  const b = owner.get(e.target);
  if (a && b) {
    if (a !== b) paidLinks.push({ a, b, key: e.key });
    continue;
  }
  if (a && !b) {
    owner.set(e.target, a);
    groups.get(a).nodes.push(nodes.get(e.target));
  } else if (!a && b) {
    owner.set(e.source, b);
    groups.get(b).nodes.push(nodes.get(e.source));
  }
}
for (const n of graph.nodes) {
  if (STATION_TYPES.has(n.attributes.type) && !owner.has(n.key)) {
    // Defensive: no orphan station is expected in the pinned source data.
    console.warn('Unassigned station node:', n.key);
  }
}

// ---------- 2. Geometry helpers ---------------------------------------------
const round = (v, d = 1) => Math.round(v * 10 ** d) / 10 ** d;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const lerpPt = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Resolve RMP's chord-relative control points into source-local coordinates. */
function edgePoints(e, source, target) {
  const f = e.attributes.freeform;
  if (!f) return [source, target];
  const dx = target.x - source.x;
  const dy = target.y - source.y;
  return f.points.map(p => ({
    x: source.x + p.x * dx - p.y * dy,
    y: source.y + p.x * dy + p.y * dx,
  }));
}

/** Sample a freeform edge exactly like RMP's Catmull-Rom generator. */
function centerline(points, smoothing = 0.65) {
  if (points.length < 2) return [];
  const out = [];
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    const steps = clamp(Math.ceil(dist(p1, p2) / 8), 8, 28);
    for (let s = 0; s <= steps; s++) {
      if (i > 0 && s === 0) continue;
      const t = s / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      const curved = {
        x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
      };
      out.push(lerpPt(p1, p2, t * (1 - (smoothing ?? 0.65)) + 0), );
      const lin = out.pop();
      out.push({ x: lin.x + (curved.x - lin.x) * (smoothing ?? 0.65), y: lin.y + (curved.y - lin.y) * (smoothing ?? 0.65) });
    }
  }
  return out;
}
function dedupePoints(pts) {
  const out = [];
  for (const p of pts) {
    const q = out[out.length - 1];
    if (!q || Math.abs(q.x - p.x) > 0.01 || Math.abs(q.y - p.y) > 0.01) out.push(p);
  }
  return out;
}
function formatPoint(p) {
  return `${round(p.x)},${round(p.y)}`;
}
const pointsToPath = pts => {
  if (!pts.length) return '';
  return 'M' + formatPoint(pts[0]) + pts.slice(1).map(p => 'L' + formatPoint(p)).join('');
};

// ---------- 3. Assign edges to lines ----------------------------------------
const graphEdgesByKey = new Map();
const edgesByLine = new Map(LINE_ORDER.map(id => [id, []]));
for (const e of rawEdges) {
  const source = nodes.get(e.source).attributes;
  const target = nodes.get(e.target).attributes;
  const lineId = lineOfEdge(e);
  if (!lineId) continue;
  const pts = dedupePoints(e.attributes.type === 'freeform'
    ? centerline(edgePoints(e, source, target), e.attributes.freeform.smoothing)
    : [{ x: source.x, y: source.y }, { x: target.x, y: target.y }]);
  const g = owner.get(e.source);
  const h = owner.get(e.target);
  const rec = {
    key: e.key, lineId, a: g || null, b: h || null,
    source: e.source, target: e.target,
    sGroup: g || null, tGroup: h || null,
    points: pts, lengthUnits: pts.slice(1).reduce((s, p, i) => s + dist(pts[i], p), 0),
  };
  graphEdgesByKey.set(e.key, rec);
  edgesByLine.get(lineId).push(rec);
}

// Split the 房山线 / 燕房线 pair: both use the same orange in the source. The
// eight-station chain beyond Yancun East is the Yanfang Line.
const yfStationNames = new Set(['紫草坞', '阎村', '星城', '大石河东', '马各庄', '饶乐府', '房山城关', '燕山', '阎村东']);
for (const rec of [...edgesByLine.get('FS')]) {
  const s = rec.sGroup, t = rec.tGroup;
  const touchesYf = (x, other) => x && x !== '阎村东' && yfStationNames.has(x) && other !== undefined;
  if (touchesYf(s, t) || touchesYf(t, s)) {
    // Move only edges entirely inside the Yanfang chain (including its 阎村东 boundary edge).
    const inChain = s && t && yfStationNames.has(s) && yfStationNames.has(t);
    if (inChain) {
      edgesByLine.get('FS').splice(edgesByLine.get('FS').indexOf(rec), 1);
      rec.lineId = 'YF';
      edgesByLine.get('YF').push(rec);
    }
  }
}

// ---------- 4. Rides (two station groups connected through virtual nodes) ---
const rides = [];
const ridesByLine = new Map(LINE_ORDER.map(id => [id, []]));
for (const lineId of LINE_ORDER) {
  const lineEdges = edgesByLine.get(lineId);
  // Node key: `s:<group>` or `v:<rawKey>`. Unnamed endpoints inherit their group.
  const nodeKeyForEdge = (rawKey) => owner.has(rawKey) ? 's:' + owner.get(rawKey) : 'v:' + rawKey;
  const adj = new Map();
  const addAdj = (a, b, rec, forward) => {
    if (!adj.has(a)) adj.set(a, []);
    adj.get(a).push({ to: b, rec, forward });
  };
  for (const rec of lineEdges) {
    const a = nodeKeyForEdge(rec.source), b = nodeKeyForEdge(rec.target);
    addAdj(a, b, rec, true);
    addAdj(b, a, rec, false);
  }
  const stationKeys = [...adj.keys()].filter(k => k.startsWith('s:'));
  const seenPairs = new Set();
  for (const start of stationKeys) {
    const queue = [start];
    const prev = new Map([[start, null]]);
    let qh = 0;
    while (qh < queue.length) {
      const cur = queue[qh++];
      for (const step of adj.get(cur) || []) {
        if (prev.has(step.to)) continue;
        prev.set(step.to, { from: cur, step });
        if (step.to.startsWith('s:')) {
          if (step.to === start) continue;
          const aName = start.slice(2), bName = step.to.slice(2);
          const pairKey = [aName, bName].sort().join('\u0000');
          if (seenPairs.has(pairKey)) continue;
          seenPairs.add(pairKey);
          // Reconstruct edge chain start -> target.
          const chain = [];
          let k = step.to;
          while (prev.get(k)) { chain.unshift(prev.get(k).step); k = prev.get(k).from; }
          let pts = [];
          for (const ch of chain) {
            let p = ch.forward ? ch.rec.points : [...ch.rec.points].reverse();
            if (pts.length) p = p.slice(1);
            pts.push(...p);
          }
          pts = dedupePoints(pts);
          const km = pts.slice(1).reduce((s, p, i) => s + dist(pts[i], p), 0) * 0.0146;
          let speed = 36, base = 1.2;
          if (lineId === 'CA' || lineId === 'DA') { speed = 78; base = 1.5; }
          if (lineId === 'XJ' || lineId === 'T1') { speed = 28; base = 1.3; }
          const minutes = round(base + (km / speed) * 60, 2);
          const ride = {
            id: `r${rides.length}`, lineId, a: aName, b: bName, minutes,
            pts, km: round(km, 2), edgeKeys: chain.map(c => c.rec.key),
          };
          rides.push(ride);
          ridesByLine.get(lineId).push(ride);
          // Do not continue through a station: it is the edge's endpoint.
          continue;
        }
        queue.push(step.to);
      }
    }
  }
}

const lineStationIds = new Map(LINE_ORDER.map(id => [id, new Set()]));
const lineNeighbors = new Map(LINE_ORDER.map(id => [id, new Map()])); // group -> Set(group)
for (const r of rides) {
  lineStationIds.get(r.lineId).add(r.a); lineStationIds.get(r.lineId).add(r.b);
  for (const [x, y] of [[r.a, r.b], [r.b, r.a]]) {
    const m = lineNeighbors.get(r.lineId);
    if (!m.has(x)) m.set(x, new Set());
    m.get(x).add(y);
  }
}

// ---------- 5. Station metadata ---------------------------------------------
const stations = [];
const stationById = new Map();
for (const [id, g] of groups) {
  const primaryNode = g.nodes.find(n => stationNameOfNode(n) === id) || g.nodes[0];
  const a = primaryNode.attributes;
  const primaryInfo = infoOfNode(primaryNode).info;
  const lines = LINE_ORDER.filter(lid => lineStationIds.get(lid).has(id));
  const extraCoords = dedupePoints(g.nodes.filter(n => n !== primaryNode).map(n => ({ x: n.attributes.x, y: n.attributes.y })))
    .filter(p => dist(p, { x: a.x, y: a.y }) > 0.5);
  const intNode = g.nodes.find(n => n.attributes.type === 'shmetro-int') || primaryNode;
  const intInfo = infoOfNode(intNode).info;
  const interchange = lines.length > 1;
  // Some interchange names were hand-placed in RMP (to clear a large diagonal
  // pill, for example). Keep those curated label offsets.
  const preciseRaw = intInfo.preciseNameOffsets || primaryInfo.preciseNameOffsets || null;
  const precise = preciseRaw
    ? { x: round(Number(preciseRaw.x) || 0), y: round(Number(preciseRaw.y) || 0), anchor: preciseRaw.anchor || 'middle' }
    : null;
  const glyph = interchange
    ? {
        type: 'pill',
        width: Number(intInfo.width || primaryInfo.width || Math.max(13, 7 + lines.length * 3.5)),
        height: Number(intInfo.height || primaryInfo.height || 10),
        rotate: Number(intInfo.rotate ?? primaryInfo.rotate ?? 0),
      }
    : { type: 'dot', radius: 4 };
  const notice = primaryInfo.open === false ? '暂缓开通' : primaryInfo.construction === true ? '施工封闭' : null;
  const neighbors = {};
  for (const lid of lines) neighbors[lid] = [...(lineNeighbors.get(lid).get(id) || [])];
  const station = {
    id, name: id,
    en: (primaryInfo.names?.[1] || intInfo.names?.[1] || '').replaceAll('</br>', ' '),
    pinyin: pinyinByName.get(id)?.full || (primaryInfo.names?.[1] || '').replace(/[^a-zA-Z]/g, '').toLowerCase(),
    initials: pinyinByName.get(id)?.initials || '',
    x: a.x, y: a.y,
    precise,
    lines, glyph, notice,
    terminals: lines.filter(lid => (neighbors[lid]?.length || 0) === 1).map(lid => lid),
    extras: extraCoords.map(p => ({ x: p.x, y: p.y })),
    offX: intInfo.nameOffsetX || primaryInfo.nameOffsetX || 'middle',
    offY: intInfo.nameOffsetY || primaryInfo.nameOffsetY || 'top',
    neighbors,
  };
  stationById.set(id, station);
  stations.push(station);
}

// ---------- 6. Ordering, line bounds and terminal labels --------------------
function orderLineStations(lineId) {
  const adj = lineNeighbors.get(lineId);
  const all = [...lineStationIds.get(lineId)];
  if (!all.length) return [];
  const ends = all.filter(x => (adj.get(x)?.size || 0) <= 1).sort();
  const result = [];
  const visited = new Set();
  const appendBranch = (start) => {
    let cur = start, prev = null;
    while (cur && !visited.has(cur)) {
      visited.add(cur); result.push(cur);
      const next = [...(adj.get(cur) || [])].find(n => n !== prev && !visited.has(n));
      prev = cur; cur = next;
    }
  };
  // Walk long chains first; this yields natural terminus-to-terminus ordering.
  appendBranch(ends[0] ?? all[0]);
  for (const e of ends.slice(1)) if (!visited.has(e)) appendBranch(e);
  for (const x of all) if (!visited.has(x)) appendBranch(x);
  return result;
}
for (const line of LINES) {
  const lineRides = ridesByLine.get(line.id);
  const stationIds = orderLineStations(line.id);
  line.stationIds = stationIds;
  line.stationCount = stationIds.length;
  line.terminals = stationIds.filter(id => (lineNeighbors.get(line.id).get(id)?.size || 0) === 1);
  line.isLoop = line.terminals.length === 0;
  line.rides = lineRides.length;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of lineRides.flatMap(r => r.pts)) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  line.bounds = [round(minX), round(minY), round(maxX), round(maxY)];
  const groupsByType = line.type === 'metro' ? 'single-color' : line.type === 'tram' ? 'bjsubway-tram' : 'mtr-light-rail';
  line.baseD = edgesByLine.get(line.id).map(r => pointsToPath(r.points)).join('');
  line.edgeCount = edgesByLine.get(line.id).length;
  line.strokeName = groupsByType;
}

// ---------- 7. Line badges (source-artboard placements) ---------------------
const paletteToLineOrName = (pal) => {
  if (!pal) return null;
  return PALETTE_TO_LINE[pal[1]] ?? null;
};
const nameToLine = {
  '八通线': '1', '大兴线': '4', '西郊线': 'XJ', '燕房线': 'YF', '房山线': 'FS', '亦庄线': 'YZ',
  '昌平线': 'CP', '首都机场线': 'CA', '大兴机场线': 'DA', '亦庄T1线': 'T1', 'S1线': 'S1',
};
const badges = [];
for (const n of graph.nodes) {
  const a = n.attributes;
  if (a.type === 'bjsubway-num-line-badge') {
    const text = `${a['bjsubway-num-line-badge'].num}号线`;
    const lineId = String(a['bjsubway-num-line-badge'].num);
    if (!LINE_META[lineId]) continue;
    const meta = LINES.find(l => l.id === lineId);
    badges.push({ id: `b${badges.length}`, x: a.x, y: a.y, text, lineId, color: meta.color, fg: meta.fg });
  } else if (a.type === 'bjsubway-text-line-badge') {
    const info = a['bjsubway-text-line-badge'];
    const text = info.names[0].replaceAll('</br>', ' ');
    const lineId = nameToLine[text] ?? paletteToLineOrName(info.color) ?? paletteToLineOrName(paletteOfEdge({ attributes: {} }));
    if (!lineId || !LINE_META[lineId]) continue;
    const meta = LINES.find(l => l.id === lineId);
    badges.push({ id: `b${badges.length}`, x: a.x, y: a.y, text, lineId, color: meta.color, fg: meta.fg });
  }
}

// ---------- 8. Output -------------------------------------------------------
// Strip helper fields and round world coords to 0.1 design units (~1.5 m).
const output = {
  meta: {
    city: '北京',
    regionName: '北京市',
    version: '2026.08',
    title: '北京地铁线网',
    generatedFrom: 'HappyCode-HC/Beijing-Subway-Map (CC BY 4.0) — map_now.json',
    creditUrl: 'https://github.com/HappyCode-HC/Beijing-Subway-Map',
    attribution: '线路数据 HappyCode-HC / RailMapGen',
    license: 'CC BY 4.0',
    notes: '线路为实际比例示意图；站间用时为估算值，不含候车。',
    fareModel: 'beijing',
    initialCenter: [-29340, -62180],
    mobileInitialZoom: 0.085,
    updatedAt: raw.version ? String(raw.version) : undefined,
  },
  bounds: [
    round(Math.min(...stations.map(s => s.x)) - 180),
    round(Math.min(...stations.map(s => s.y)) - 180),
    round(Math.max(...stations.map(s => s.x)) + 180),
    round(Math.max(...stations.map(s => s.y)) + 180),
  ],
  stats: {
    lines: LINES.length,
    stations: stations.length,
    interchanges: stations.filter(s => s.lines.length > 1).length,
    rides: rides.length,
  },
  lines: LINES.map(l => ({ ...l, bounds: l.bounds.map(round) })),
  stations: stations.map(s => ({
    id: s.id, name: s.name, en: s.en, pinyin: s.pinyin, initials: s.initials, x: round(s.x), y: round(s.y), lines: s.lines,
    precise: s.precise,
    glyph: s.glyph, notice: s.notice, terminals: s.terminals,
    extras: s.extras.map(p => ({ x: round(p.x), y: round(p.y) })),
    offX: s.offX, offY: s.offY, neighbors: s.neighbors,
  })).sort((a, b) => a.id.localeCompare(b.id, 'zh-Hans-CN')),
  rides: rides.map(r => ({
    id: r.id, lineId: r.lineId, a: r.a, b: r.b, minutes: r.minutes,
    pts: r.pts.map(p => [round(p.x), round(p.y)]), km: r.km,
  })),
  transfers: paidLinks.map((pl, i) => ({ id: `w${i}`, a: pl.a, b: pl.b, minutes: pl.a === '复兴门' || pl.a === '广安门内' ? 8 : 6 })),
  badges: badges.map(b => ({ ...b, x: round(b.x), y: round(b.y) })),
};
// WGS84 registration kept for optional future geographic context; the current UI is a pure schematic.
fs.writeFileSync(path.join(OUT, 'network.json'), JSON.stringify(output));

console.log('Wrote', path.relative(ROOT, path.join(OUT, 'network.json')), (fs.statSync(path.join(OUT, 'network.json')).size / 1024).toFixed(0) + ' KB');
console.log('Lines:', LINES.length, 'stations:', stations.length, 'interchanges:', output.stats.interchanges, 'rides:', rides.length, 'badges:', badges.length);
console.log('Line counts:', LINES.map(l => `${l.shortName}:${l.stationCount}`).join(' '));
console.log('Notices:', stations.filter(s => s.notice).map(s => `${s.id}:${s.notice}`).join(', '));
console.log('Paid-area named links:', paidLinks.map(p => `${p.a}<->${p.b}`).join(', '));
console.log('Extras:', stations.filter(s => s.extras.length).map(s => `${s.id}(${s.extras.length})`).join(', '));
console.log('Line terminals:', LINES.map(l => `${l.id}:${l.terminals.join('/') || 'LOOP'}`).join(' | '));
