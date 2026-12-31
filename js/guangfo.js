'use strict';
// 广州与佛山共用连续线网和日期，各自承担建设、运营和当地任务的收支。
(function (CM) {
  const U = CM.U, CFG = CM.CFG;
  const G = CM.Guangfo = {};
  const names = G.names = { gz: '广州', fs: '佛山' };
  const other = { gz: 'fs', fs: 'gz' };
  const ids = G.ids = ['gz', 'fs'];
  const n = v => Number.isFinite(v) ? v : 0;
  const on = () => CM.mapId === 'gf' && !!CM.DATA.guangfo;
  const empty = (y, m) => ({ y, m, grant: 0, fare: 0, ops: 0, build: 0, reward: 0, commerce: 0, todCost: 0, debt: 0 });

  G.seed = function (e, saved, source, credit) {
    if (!on()) return;
    const y = e.cur.y, m = e.cur.m, cur = saved?.cur;
    const fsShare = CM.DATA.guangfo.funds.fs / CFG.economy.startFunds;
    const sourceIsGuangzhou = source === 'gz', ratio = sourceIsGuangzhou ? 0 : fsShare;
    const fsCash = e.isFree() ? 0 : sourceIsGuangzhou ? CM.DATA.guangfo.funds.fs : e.funds * ratio;
    const fsCapex = e.capex * ratio;
    if (sourceIsGuangzhou && !e.isFree()) {
      credit(fsCash);
      if (!e.cur.closed) { e.cur.start += fsCash; }
    }
    const period = id => {
      const row = empty(y, m);
      if (cur?.[id]?.y === y && cur[id].m === m) for (const key in row) {
        if (key !== 'y' && key !== 'm') row[key] = n(cur[id][key]);
      } else {
        const share = id === 'fs' ? ratio : 1 - ratio;
        for (const key of ['grant', 'fare', 'ops', 'reward', 'commerce', 'todCost']) row[key] = n(e.cur[key]) * share;
        row.build = ['construction', 'demolition', 'relocation', 'upgrade'].reduce((a, k) => a + n(e.cur[k]), 0) * share;
        row.debt = ['interest', 'principal', 'penalty'].reduce((a, k) => a + n(e.cur[k]), 0) * share;
      }
      return row;
    };
    const fsFunds = saved?.cash && Number.isFinite(saved.cash.fs) ? saved.cash.fs : fsCash;
    const fsCapital = saved?.capital && Number.isFinite(saved.capital.fs) ? U.clamp(saved.capital.fs, 0, e.capex) : fsCapex;
    e.cityAccounts = { cash: { gz: e.funds - fsFunds, fs: fsFunds }, capital: { gz: e.capex - fsCapital, fs: fsCapital },
      negative: { gz: n(saved?.negative?.gz), fs: n(saved?.negative?.fs) },
      penalties: { gz: saved?.penalties ? n(saved.penalties.gz) : n(e.odParts().penalty), fs: n(saved?.penalties?.fs) },
      active: saved?.active === 'fs' ? 'fs' : 'gz', cur: { gz: period('gz'), fs: period('fs') },
      ledger: Array.isArray(saved?.ledger) ? saved.ledger.slice(-600) : [] };
  };

  // A few old save and finance paths update the total directly. Assign their
  // balance delta to the selected city before the next localized transaction.
  G.align = function (e) {
    const A = e.cityAccounts;
    if (!A) return;
    const id = A.active, peer = other[id];
    A.cash[id] = e.funds - A.cash[peer];
    A.capital[id] = Math.max(0, e.capex - A.capital[peer]);
  };
  G.openMonth = function (e, y, m) {
    if (e.cityAccounts) e.cityAccounts.cur = { gz: empty(y, m), fs: empty(y, m) };
  };
  G.closeMonth = function (e) {
    const A = e.cityAccounts;
    if (!A) return;
    G.align(e);
    A.ledger.push({ gz: { ...A.cur.gz, end: A.cash.gz, capex: A.capital.gz }, fs: { ...A.cur.fs, end: A.cash.fs, capex: A.capital.fs } });
    if (A.ledger.length > 600) A.ledger.shift();
  };
  G.cityAt = function (city, x, y) {
    return city && Number.isFinite(x) && Number.isFinite(y) && city.regionAt(x, y)?.account === 'fs' ? 'fs' : 'gz';
  };
  const owner = (g, a) => G.cityAt(g.city, a?.x, a?.y);
  G.taskCity = function (g, t) {
    if (ids.includes(t.account)) return t.account;
    const a = t.spot || t.anchors?.[0] || t.parts?.find(p => p.anchors?.length)?.anchors[0] || g.net.stations[t.station];
    if (Number.isFinite(a?.x) && Number.isFinite(a?.y)) return owner(g, a);
    if (Number.isInteger(t.zone) && g.model.zCx) return G.cityAt(g.city, g.model.zCx[t.zone], g.model.zCy[t.zone]);
    if (t.fac) { const f = CM.Fac.list(g.city).find(f => f.id === t.fac); if (f) return owner(g, f); }
    return 'gz';
  };
  G.grantWeights = function (y) {
    const base = CM.DATA.guangfo.grants;
    return { gz: U.interp(base.gz, y), fs: U.interp(base.fs, y) };
  };
  G.grants = function (e, y, m, total) {
    const w = G.grantWeights(y), sum = w.gz + w.fs, ym = U.ymIndex(y, m);
    const factor = id => e.mods.filter(o => o.kind === 'grant' && o.account === id && o.until >= ym).reduce((n, o) => n * o.factor, 1);
    return { gz: total * w.gz / sum * Math.max(CFG.economy.grantModFloor || 0.6, factor('gz')),
      fs: total * w.fs / sum * Math.max(CFG.economy.grantModFloor || 0.6, factor('fs')) };
  };
  G.repayArrears = function (e, when, debit) {
    const A = e.cityAccounts, P = e.odParts(); G.align(e);
    for (const id of ids) {
      const pay = (k, due) => {
        const v = Math.min(Math.max(0, A.cash[id]), Math.max(0, due));
        if (v > 0) {
          G.booking(e, 'debt', v, false, id); debit(v); P[k] -= v; e.overdue -= v;
          e.cur[k] += v; e.log('repay', -v, 'gen', names[id] + '偿还逾期', when);
        }
        return v;
      };
      A.penalties[id] -= pay('penalty', A.penalties[id]);
      for (const key of ['interest', 'principal']) for (const b of e.bonds) {
        if ((b.account || 'gz') !== id) continue;
        const field = key + 'Arrears', v = pay(key, n(b[field]));
        if (!v) continue;
        b[field] -= v;
        if (key === 'interest') b.interestPaid = n(b.interestPaid) + v;
        if (e.bondSettled(b)) b.repaid = [when.y, when.m];
      }
    }
  };
  G.overdue = (e, id) => n(e.cityAccounts.penalties[id]) + e.bonds.reduce((sum, b) =>
    sum + ((b.account || 'gz') === id ? n(b.interestArrears) + n(b.principalArrears) : 0), 0);
  // Move an amount between the two ledgers using nonnegative weights.
  G.booking = function (e, key, amount, income, weights, earmarked = false) {
    const A = e.cityAccounts;
    if (!A || !(amount > 0)) return;
    if (weights == null) weights = A.active;
    const total = typeof weights === 'string' ? 0 : n(weights.gz) + n(weights.fs);
    const fs = typeof weights === 'string' ? (weights === 'fs' ? amount : 0)
      : total > 0 ? amount * n(weights.fs) / total : A.active === 'fs' ? amount : 0;
    for (const [id, part] of [['gz', amount - fs], ['fs', fs]]) {
      if (Object.hasOwn(A.cur[id], key)) A.cur[id][key] += part;
      if (!e.isFree()) (earmarked ? A.capital : A.cash)[id] += income ? part : -part;
    }
  };
  const weightsAt = function (city, pts) {
    const w = { gz: 0, fs: 0 };
    for (let k = 1; k < pts.length; k++) {
      const a = pts[k - 1], b = pts[k];
      w[G.cityAt(city, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2)] += U.dist(a[0], a[1], b[0], b[1]);
    }
    return w;
  };
  const share = (w, id) => w.gz + w.fs > 0 ? w[id] / (w.gz + w.fs) : 0.5;
  G.building = function (g, ev, net) {
    if (!g.econ.cityAccounts) return null;
    const out = { gz: {}, fs: {} }, seen = new Map(), M = CM.Metro;
    const rail = function (id) {
      if (seen.has(id)) return seen.get(id);
      const s = net.segments[id], w = s ? weightsAt(g.city, M.segGeom(net, s, g.city).pts) : null;
      seen.set(id, w); return w;
    };
    for (const item of ev.items) {
      const endpoints = net.links?.[item.ref?.slice(2)];
      const st = net.stations[item.ref], R = rail(item.ref);
      let fsShare = R ? share(R, 'fs') : st ? +(owner(g, st) === 'fs') : +(g.econ.cityAccounts.active === 'fs');
      if (endpoints && item.ref.startsWith('k:')) fsShare = (+(owner(g, net.stations[endpoints.a]) === 'fs') + +(owner(g, net.stations[endpoints.b]) === 'fs')) / 2;
      if (item.trackShares?.length) {
        let sum = 0, total = 0;
        for (const [id, d] of item.trackShares) { const w = rail(id); if (w && d > 0) { sum += share(w, 'fs') * d; total += d; } }
        if (total) fsShare = sum / total;
      } else if (item.line || net.lines[item.ref]) {
        let w = { gz: 0, fs: 0 };
        for (const s of M.lineSegs(net, item.line || item.ref)) { const sw = rail(s.id); if (sw) for (const id of ids) w[id] += sw[id]; }
        if (w.gz + w.fs) fsShare = share(w, 'fs');
      }
      const fs = item.amount * fsShare;
      out.fs[item.kind] = n(out.fs[item.kind]) + fs;
      out.gz[item.kind] = n(out.gz[item.kind]) + item.amount - fs;
    }
    return out;
  };

  const trafficCache = new WeakMap();
  G.trafficWeights = function (g, dt) {
    const model = g.model, net = model.net, C = g.compiled, per = model.resultsFor(dt)?.per;
    if (!net || !C || !per) return null;
    const first = per[0], hit = trafficCache.get(first), fleet = model.fleetOf(net);
    if (hit && hit.net === net && hit.fleet === fleet) return hit;
    const fare = { gz: 0, fs: 0 }, ops = { gz: 0, fs: 0 };
    const byRoute = C.routes.map(r => r.legLenM.map((_, k) => share(weightsAt(g.city, r.pts.slice(r.stopPt[k], r.stopPt[k + 1] + 1)), 'fs')));
    for (let p = 0; p < per.length; p++) {
      const P = per[p], h = model.pHours[p], serviceHours = p === 3 ? 5 : h;
      for (let e = 0; e < net.nE; e++) {
        if (net.eType[e] !== 2) continue;
        const r = net.eRoute[e], f = byRoute[r]?.[net.eLeg[e]] ?? 0.5;
        const km = net.eKm[e], riders = n(P.load?.[e]), rate = CM.Model.dirFreq(P, net, r, net.eDir[e]);
        const pkm = km * h * riders;
        fare.gz += pkm * (1 - f); fare.fs += pkm * f;
        const fp = fleet?.[r], train = (net.eDir[e] & 1) && fp?.reverse ? fp.reverse : fp;
        const stock = train?.cars || C.routes[r].cars;
        const cost = km * serviceHours * rate * stock * (train?.opsF ?? 1) * CFG.ops.carKmCost;
        ops.gz += cost * (1 - f); ops.fs += cost * f;
      }
    }
    for (const s of C.stations) ops[owner(g, s)] += CM.Metro.stationOpsBase(s) * CM.Metro.sysStationOpsK(C.net, s.id);
    for (const L of C.links || []) {
      const i = CM.Metro.linkOpsBase(L) / 2;
      ops[owner(g, C.stations[L.a])] += i; ops[owner(g, C.stations[L.b])] += i;
    }
    const row = { net, fleet, fare, ops };
    if (first) trafficCache.set(first, row);
    return row;
  };
})(window.CM);
