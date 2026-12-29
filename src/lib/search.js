/** Shared search helpers for station fields and the global search. */

export function normalizeQuery(value) {
  return String(value || '').trim().toLowerCase().replace(/[\s·\-_]/g, '');
}

export function matchesStation(station, query) {
  const q = normalizeQuery(query);
  if (!q) return true;
  const name = station.name.toLowerCase();
  return name.includes(q)
    || (station.pinyin || '').includes(q)
    || (station.initials || '').includes(q)
    || (station.en || '').toLowerCase().includes(q)
    || String(station.id).includes(q);
}

export function rankStations(stations, query, limit = 8) {
  const q = normalizeQuery(query);
  if (!q) return [];
  const scored = [];
  for (const s of stations) {
    if (!matchesStation(s, q)) continue;
    const name = s.name.toLowerCase();
    let score = 0;
    if (name === q) score = 100;
    else if (name.startsWith(q)) score = 80;
    else if ((s.pinyin || '').startsWith(q)) score = 60;
    else if (q.length >= 2 && (s.initials || '').startsWith(q)) score = 58;
    else if (name.includes(q)) score = 50;
    else score = 20;
    // Interchanges are often the intended target for a two-character query.
    score += Math.min(s.lines.length, 4) * 2;
    scored.push({ station: s, score });
  }
  scored.sort((a, b) => b.score - a.score || a.station.name.localeCompare(b.station.name, 'zh-Hans-CN'));
  return scored.slice(0, limit).map(x => x.station);
}

export function searchLines(lines, query, limit = 4) {
  const q = normalizeQuery(query);
  if (!q) return [];
  const shortQ = q.replace(/号线/g, '') || q;
  // A bare numeral ("10", "22号线") is a line number, never an English word.
  if (/^\d+$/.test(shortQ)) {
    const exact = lines.find(l => l.id === shortQ);
    return exact ? [exact] : [];
  }
  const scored = [];
  for (const l of lines) {
    const id = l.id.toLowerCase();
    const name = normalizeQuery(l.shortName);
    const long = normalizeQuery(l.name);
    let score = 0;
    if (id === q || name === q || name === shortQ || long === q) score = 100;
    else if (name.startsWith(q) || name.startsWith(shortQ)) score = 78;
    else if (normalizeQuery(l.enName).includes(q)) score = 65;
    else if (long.includes(q)) score = 55;
    else if (q === '机场' && (l.id === 'CA' || l.id === 'DA')) score = 70;
    else if (id.length > 1 && id.startsWith(q)) score = 50;
    else continue;
    scored.push({ l, score });
  }
  scored.sort((a, b) => b.score - a.score || a.l.order - b.l.order);
  return scored.slice(0, limit).map(x => x.l);
}

/** Tiny code shown inside line pills in compact lists and search results. */
export function lineCode(line) {
  if (/^\d+$/.test(line.id)) return line.id;
  const codes = { S1: 'S1', CP: '昌平', FS: '房山', YF: '燕房', YZ: '亦庄', T1: 'T1', XJ: '西郊', CA: '机场', DA: '大兴机场' };
  return codes[line.id] || line.id;
}

export function formatDuration(minutes) {
  if (minutes == null) return '';
  const m = Math.round(minutes);
  if (m < 60) return `${m} 分钟`;
  return `${Math.floor(m / 60)} 小时 ${m % 60} 分`;
}

/** Split a line name into a short glyph-friendly label. */
export function compactLineName(line) {
  return line.shortName.replace(/线$/, '') || line.id;
}
