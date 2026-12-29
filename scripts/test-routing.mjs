/**
 * Lightweight correctness checks for the dependency-free trip planner.
 * Run with `npm run test:routing`.
 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRouter, estimateFare } from '../src/lib/routing.js';

const root = path.resolve(import.meta.dirname, '..');
const network = JSON.parse(fs.readFileSync(path.join(root, 'src/data/network.json'), 'utf8'));
const router = createRouter(network);
let checks = 0;

// 1. Same-station plans are rejected (the UI explains why separately).
assert.equal(router.plan('西直门', '西直门'), null); checks++;

// 2. Every plan starts/ends at the requested stations and has contiguous parts.
for (const [a, b] of [['西直门', '国贸'], ['苹果园', '环球度假区'], ['北京西站', '大兴机场'], ['天通苑北', '亦庄火车站'], ['房山城关', '北京南站'], ['国家图书馆', '雍和宫']]) {
  const plans = router.alternatives(a, b);
  assert.ok(plans.length > 0, `no plan for ${a} → ${b}`);
  for (const p of plans) {
    assert.equal(p.tour[0].from, a, 'route start');
    const last = p.tour[p.tour.length - 1];
    assert.equal(last.type === 'ride' ? last.to : last.toStation, b, 'route end');
    assert.ok(p.minutes > 0 && p.km > 0);
    // Station sequence of consecutive rides must join (possibly via a transfer).
    let current = a;
    for (const part of p.tour) {
      if (part.type === 'ride') {
        assert.equal(part.from, current, 'ride continues from current station');
        assert.equal(part.stops[0], part.from);
        assert.equal(part.stops[part.stops.length - 1], part.to);
        current = part.to;
      } else {
        assert.equal(part.at, current, 'transfer stays at current station');
        current = part.toStation;
      }
    }
    assert.equal(current, b);
    for (const t of p.tour) if (t.type === 'ride') for (const s of t.stops) assert.ok(network.stations.some(x => x.id === s));
    checks++;
  }
}

// 3. A direct same-line trip has no transfers.
{
  const [p] = router.alternatives('西直门', '国贸');
  assert.equal(p.transfers, 1);
  assert.ok(p.tour.some(t => t.type === 'transfer'));
  const direct = router.plan('苹果园', '国贸');
  assert.equal(direct.transfers, 0);
  assert.equal(direct.linesUsed.join(','), '1'); checks++;
}

// 4. Closed loops: 10号线 from Bagou around to Huoqiying without transfers.
{
  const p = router.plan('巴沟', '火器营');
  assert.ok(p);
  assert.ok(p.stopCount > 0);
  assert.equal(p.transfers, 0);
  checks++;
}

// 5. Fare brackets from the Beijing distance table.
assert.equal(estimateFare(5).amount, 3);
assert.equal(estimateFare(6).amount, 3);
assert.equal(estimateFare(10).amount, 4);
assert.equal(estimateFare(18).amount, 5);
assert.equal(estimateFare(28).amount, 6);
assert.equal(estimateFare(40).amount, 7);
assert.equal(estimateFare(2, ['CA']).amount, null);
checks += 7;

// 6. Every ride references known stations and a known line.
const stIds = new Set(network.stations.map(s => s.id));
const lineIds = new Set(network.lines.map(l => l.id));
for (const r of network.rides) {
  assert.ok(stIds.has(r.a) && stIds.has(r.b), `ride station ${r.id}`);
  assert.ok(lineIds.has(r.lineId), `ride line ${r.id}`);
  assert.ok(r.minutes > 0, `ride time ${r.id}`);
  checks++;
}
for (const l of network.lines) for (const s of l.stationIds) assert.ok(stIds.has(s));
checks++;

console.log(`✓ routing checks passed (${checks} assertions)`);
