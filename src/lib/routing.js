/**
 * Small, dependency-free trip planner on top of the station-pair graph.
 *
 * A search state is (station, line). Ride edges move along one line, transfer
 * edges change line at the same station, and the two "walk" edges reproduce
 * out-of-station interchanges (Fuxingmen ↔ Taipingqiao, Guanganmennei ↔ Niujie).
 * Using line-aware states lets us price transfers and count them accurately.
 */

const STATE_SEP = '\u0001';
const stateKey = (station, line) => `${station}${STATE_SEP}${line}`;
const lineKeyOfState = state => state.split(STATE_SEP)[1];
const stationOfState = state => state.split(STATE_SEP)[0];

function transferMinutesAt(station, network) {
  // A same-station change is a short walk through the paid concourse. Bigger
  // hubs take a little longer; out-of-station links use their own allowance.
  const lines = station.lines.length;
  return lines >= 3 ? 5 : 4;
}

function buildGraph(network) {
  const stations = new Map(network.stations.map(s => [s.id, s]));
  const lines = new Map(network.lines.map(l => [l.id, l]));
  const adjacency = new Map();
  const addEdge = (from, to, edge) => {
    if (!adjacency.has(from)) adjacency.set(from, []);
    adjacency.get(from).push({ ...edge, from, to });
  };
  const state = (stationId, lineId) => stateKey(stationId, lineId);

  const addUndirected = (a, b, edge) => {
    addEdge(a, b, edge);
    // `from` / `to` are the search states and are overwritten by addEdge;
    // the human-facing station endpoints must also be reversed explicitly.
    addEdge(b, a, {
      ...edge,
      fromStation: edge.toStation,
      toStation: edge.fromStation,
      fromState: a,
      toState: b,
    });
  };

  for (const r of network.rides) {
    if (!stations.has(r.a) || !stations.has(r.b)) continue;
    const a = state(r.a, r.lineId), b = state(r.b, r.lineId);
    addUndirected(a, b, {
      kind: 'ride', minutes: r.minutes, km: r.km, rideId: r.id, lineId: r.lineId,
      fromStation: r.a, toStation: r.b,
    });
  }
  for (const [sid, s] of stations) {
    const ls = s.lines;
    if (ls.length < 2) continue;
    const mins = transferMinutesAt(s, network);
    for (let i = 0; i < ls.length; i++) {
      for (let j = i + 1; j < ls.length; j++) {
        addUndirected(state(sid, ls[i]), state(sid, ls[j]), {
          kind: 'transfer', minutes: mins, km: 0, fromStation: sid, toStation: sid,
          fromLine: ls[i], toLine: ls[j],
        });
      }
    }
  }
  for (const w of network.transfers || []) {
    const a = stations.get(w.a), b = stations.get(w.b);
    if (!a || !b) continue;
    for (const la of a.lines) for (const lb of b.lines) {
      addUndirected(state(w.a, la), state(w.b, lb), {
        kind: 'walk', minutes: w.minutes, km: 0, fromStation: w.a, toStation: w.b,
        fromLine: la, toLine: lb, walkId: w.id,
      });
    }
  }
  return { adjacency, stations, lines };
}

const MODE_COST = {
  // Realistic minutes.
  fastest: e => e.minutes,
  // Heavily price each change; time is the tie-breaker, never the main goal.
  transfer: e => e.minutes + (e.kind === 'ride' ? 0 : 16),
  // Out-of-station links are slow and inconvenient, so discourage both them
  // and extra changes.
  walk: e => e.minutes + (e.kind === 'walk' ? 28 : e.kind === 'transfer' ? 5 : 0),
};

function dijkstra(graph, startStates, destination, weightFn) {
  const dist = new Map();
  const prev = new Map();
  const visited = new Set();
  // Small frontier: a plain array scan beats heap overhead for <1k states.
  const frontier = [];
  for (const s of startStates) {
    dist.set(s, 0);
    frontier.push({ key: s, cost: 0 });
  }
  let best = null;
  while (frontier.length) {
    let bi = 0;
    for (let i = 1; i < frontier.length; i++) if (frontier[i].cost < frontier[bi].cost) bi = i;
    const cur = frontier.splice(bi, 1)[0];
    if (visited.has(cur.key)) continue;
    visited.add(cur.key);
    if (stationOfState(cur.key) === destination) { best = cur.key; break; }
    for (const edge of graph.adjacency.get(cur.key) || []) {
      if (visited.has(edge.to)) continue;
      const next = cur.cost + weightFn(edge);
      if (next < (dist.get(edge.to) ?? Infinity) - 1e-9) {
        dist.set(edge.to, next);
        prev.set(edge.to, edge);
        frontier.push({ key: edge.to, cost: next });
      }
    }
  }
  if (!best) return null;
  const edges = [];
  let cur = best;
  while (prev.has(cur)) {
    const edge = prev.get(cur);
    edges.unshift(edge);
    cur = edge.from;
  }
  return edges;
}

/** A route part is a ride segment or an interchange between two rides. */
function pathToTour(edges, stations, lines) {
  const tour = [];
  for (const e of edges) {
    if (e.kind === 'ride') {
      const tail = tour[tour.length - 1];
      if (tail && tail.type === 'ride' && tail.lineId === e.lineId && tail.to === e.fromStation) {
        tail.rides.push(e);
        tail.to = e.toStation;
      } else {
        tour.push({ type: 'ride', lineId: e.lineId, from: e.fromStation, to: e.toStation, rides: [e] });
      }
    } else {
      tour.push({
        type: e.kind, minutes: e.minutes, kind: e.kind,
        at: e.fromStation, toStation: e.toStation,
        fromLine: e.fromLine, toLine: e.toLine, walkId: e.walkId,
      });
    }
  }
  return tour.map(item => {
    if (item.type !== 'ride') {
      const toLine = lines.get(item.toLine || lineKeyOfState(item.toLine));
      const name = toLine?.shortName || item.toLine || '';
      return {
        ...item,
        title: item.type === 'walk'
          ? `步行至${item.toStation}站`
          : `在${item.at}站内换乘${name}`,
        detail: item.type === 'walk'
          ? `站外换乘，约 ${Math.round(item.minutes)} 分钟`
          : `站内换乘，约 ${item.minutes} 分钟`,
      };
    }
    const rideEdges = item.rides;
    const stops = [rideEdges[0].fromStation, ...rideEdges.map(r => r.toStation)];
    const minutes = rideEdges.reduce((s, r) => s + r.minutes, 0);
    const km = rideEdges.reduce((s, r) => s + (r.km || 0), 0);
    return {
      type: 'ride', lineId: item.lineId, from: item.from, to: item.to,
      stops, minutes: Math.round(minutes * 10) / 10, km,
      rideIds: rideEdges.map(r => r.rideId),
      stationsCount: stops.length - 2,
      direction: `${item.from} → ${item.to}`,
    };
  });
}

/**
 * Fare estimate. Beijing uses distance bands; Tianjin's ordinary network uses
 * a station-count table, with the east section of Line 9 priced by distance.
 * These are estimates and never claim to be the operator's live price.
 */
export function estimateFare(km, lines = [], options = {}) {
  if (options.city === 'tianjin') {
    const stops = Math.max(0, Math.round(options.stopCount || 0));
    let amount = stops <= 4 ? 2 : stops <= 9 ? 3 : stops <= 15 ? 4 : 5;
    if (options.usesEast9) {
      // 9号线 中山门—东海路 uses a distance rate (about ¥0.13/km, ¥2 start).
      const mileage = Math.min(6, Math.max(2, Math.ceil(Math.max(km, 0.1) * 0.13)));
      amount = Math.max(amount, mileage);
      return { amount, note: '按站数估算·9号线东段按里程' };
    }
    return { amount, note: '按乘坐站数估算' };
  }
  const airport = lines.some(id => id === 'CA' || id === 'DA');
  if (airport) {
    return { amount: null, note: '机场线票价另计' };
  }
  const distance = Math.max(km, 0.1);
  let amount;
  if (distance <= 6) amount = 3;
  else if (distance <= 12) amount = 4;
  else if (distance <= 22) amount = 5;
  else if (distance <= 32) amount = 6;
  else amount = 6 + Math.ceil((distance - 32) / 10);
  return {
    amount,
    note: lines.some(id => id === 'XJ' || id === 'T1') ? '估算票价，特殊线路以现场为准' : '按里程估算',
  };
}

function buildPlan(edges, network, graph, mode) {
  const tour = pathToTour(edges, graph.stations, graph.lines);
  let minutes = 0, km = 0, transferCount = 0;
  for (const item of tour) {
    minutes += item.minutes;
    if (item.type === 'ride') km += item.km;
    else transferCount++;
  }
  const linesUsed = [...new Set(tour.filter(x => x.type === 'ride').map(x => x.lineId))];
  const stopCount = tour.filter(t => t.type === 'ride').reduce((s, t) => s + t.stops.length - 1, 0);
  const city = network.meta?.fareModel || 'beijing';
  let usesEast9 = false;
  if (city === 'tianjin') {
    const l9 = network.lines.find(l => l.id === '9');
    const zsm = l9 ? l9.stationIds.indexOf('中山门') : -1;
    if (zsm >= 0) {
      usesEast9 = tour.some(t => t.type === 'ride' && t.lineId === '9'
        && t.stops.some(s => l9.stationIds.indexOf(s) > zsm));
    }
  }
  const fare = estimateFare(km, linesUsed, { city, stopCount, usesEast9 });
  const signature = tour.map(x => x.type === 'ride' ? `${x.lineId}:${x.from}-${x.to}` : `${x.type}:${x.at}-${x.toStation}`).join('|');
  const start = tour[0]?.from || network.origin;
  const end = tour[tour.length - 1]?.to || tour[tour.length - 1]?.toStation;
  return {
    mode,
    tour, minutes: Math.round(minutes), rawMinutes: minutes,
    km: Math.round(km * 10) / 10,
    transfers: transferCount, stopCount, linesUsed,
    fare: fare.amount, fareNote: fare.note,
    signature, start, end,
    rideIds: tour.filter(t => t.type === 'ride').flatMap(t => t.rideIds),
  };
}

export function createRouter(network) {
  const graph = buildGraph(network);
  const byId = new Map(network.stations.map(s => [s.id, s]));
  const lineById = new Map(network.lines.map(l => [l.id, l]));

  function plan(originId, destinationId, mode = 'fastest') {
    const origin = byId.get(originId), dest = byId.get(destinationId);
    if (!origin || !dest) return null;
    if (originId === destinationId) return null;
    const startStates = origin.lines.map(l => stateKey(originId, l));
    const edges = dijkstra(graph, startStates, destinationId, MODE_COST[mode] || MODE_COST.fastest);
    if (!edges) return null;
    const result = buildPlan(edges, network, graph, mode);
    result.tour = result.tour.map(part => part.type === 'ride'
      ? { ...part, line: lineById.get(part.lineId) }
      : { ...part, line: lineById.get(part.toLine) });
    return result;
  }

  function alternatives(originId, destinationId) {
    const out = [];
    const domain = ['fastest', 'transfer', 'walk'];
    const seen = new Set();
    for (const mode of domain) {
      const p = plan(originId, destinationId, mode);
      if (p && !seen.has(p.signature)) {
        seen.add(p.signature);
        out.push(p);
      }
    }
    if (!out.length) return [];
    // Sort by time; keep the fastest as the recommended plan. Prefer labels
    // that describe the actual differentiator of each non-fast plan.
    out.sort((a, b) => a.rawMinutes - b.rawMinutes);
    const fastest = out[0];
    const seenLabels = new Set();
    for (const p of out) {
      let label = '其他方案';
      if (p === fastest) label = out.length === 1 ? '推荐方案' : '最快';
      else if (out.some(q => q !== p && q.transfers < p.transfers)) label = '少换乘';
      else if (out.some(q => q !== p && q.tour.some(t => t.type === 'walk') && !p.tour.some(t => t.type === 'walk'))) label = '少步行';
      if (seenLabels.has(label)) label = '其他方案';
      seenLabels.add(label);
      p.label = label;
      p.isFastest = p === fastest;
    }
    return out;
  }

  return { plan, alternatives, graph };
}

/** Test hook used by a small Node verification script, not by the UI. */
export function createRoutingHarness(network) {
  return createRouter(network);
}
