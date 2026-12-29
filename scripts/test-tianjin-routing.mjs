import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRouter, estimateFare } from '../src/lib/routing.js';

const network = JSON.parse(fs.readFileSync(new URL('../src/data/tianjin.json', import.meta.url), 'utf8'));
const byName = new Map(network.stations.map(s => [s.id, s]));
const router = createRouter(network);
let n = 0;

for (const [a, b] of [['营口道', '天津站'], ['西站', '新兴村'], ['刘园', '东海路'], ['鼓楼', '小街'], ['天津站', '滨海国际机场'], ['团泊医学园', '东丽六经路']]) {
  const plans = router.alternatives(a, b);
  assert.ok(plans.length, `no route ${a} → ${b}`);
  for (const p of plans) {
    assert.equal(p.tour[0].from, a);
    const last = p.tour[p.tour.length - 1];
    assert.equal(last.type === 'ride' ? last.to : last.toStation, b);
    let cur = a;
    for (const part of p.tour) {
      if (part.type === 'ride') { assert.equal(part.from, cur); cur = part.to; }
      else { assert.equal(part.at, cur); cur = part.toStation; }
    }
    assert.equal(cur, b);
    assert.ok(p.minutes > 0 && p.km > 0 && p.fare >= 2);
    n++;
  }
}

// Station name is new in AMap but routing stays connected through line 4's
// two separate operating segments once the rest of the network is used.
assert.ok(router.alternatives('西站', '新兴村').length);

// Tianjin fare is by number of stops for the ordinary network.
const a = estimateFare(3, ['1'], { city: 'tianjin', stopCount: 3 });
const b = estimateFare(10, ['1'], { city: 'tianjin', stopCount: 9 });
const c = estimateFare(20, ['1'], { city: 'tianjin', stopCount: 16 });
assert.equal(a.amount, 2); assert.equal(b.amount, 3); assert.equal(c.amount, 5);

// Z4 is the one isolated component (Binhai New Area, not yet connected to
// the central network); all other stations must be reachable from the core.
const ids = network.stations.map(s => s.id);
const adj = new Map(ids.map(id => [id, new Set()]));
for (const r of network.rides) { adj.get(r.a).add(r.b); adj.get(r.b).add(r.a); }
const comps = [];
const globalSeen = new Set();
for (const id of ids) {
  if (globalSeen.has(id)) continue;
  const seen = new Set([id]); const q = [id];
  while (q.length) { const x = q.pop(); for (const y of adj.get(x)) if (!seen.has(y)) { seen.add(y); q.push(y); } }
  for (const x of seen) globalSeen.add(x);
  comps.push(seen);
}
comps.sort((a, b) => b.size - a.size);
assert.equal(comps[0].size, 243, 'central network component');
assert.equal(comps[1].size, 10, 'Z4 isolated component');
assert.ok([...comps[1]].every(id => byName.get(id).lines.includes('Z4')));
assert.ok(router.alternatives('寨上', '北塘').length, 'Z4 is routable internally');

// No ride may cross the unbuilt gap of line 4 (新兴村 ↔ 小街).
assert.ok(!network.rides.some(r => r.lineId === '4' && ((r.a === '新兴村' && r.b === '小街') || (r.a === '小街' && r.b === '新兴村'))));

console.log(`✓ Tianjin routing checks passed (${n} plans + fare/connectivity assertions)`);
