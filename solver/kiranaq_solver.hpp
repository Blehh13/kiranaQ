// KiranaQ dispatch engine: plan generation -> QUBO -> ballistic Simulated Bifurcation (bSB).
// Portable C++17, no dependencies. Plain loops over replicas so the compiler vectorises them
// (AVX on a laptop, NEON on the phone through the Android NDK).
//
// Algorithm: Goto et al., Science Advances 7, eabe7953 (2021). This is a CLASSICAL algorithm
// derived from the equations of a quantum bifurcation machine. No qubits are involved.
#pragma once
#include <algorithm>
#include <array>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <numeric>
#include <random>
#include <vector>

namespace kq {

struct Pt { float x, y; };
struct Rider { Pt at; float ready; };                                   // minutes from now
struct Order { Pt at; std::vector<std::pair<int, int>> items; float waited = 0; float priority = 1; };
struct Lane {
  std::vector<Pt> shops;
  std::vector<std::vector<int>> stock;                                  // stock[shop][sku]
  std::vector<Rider> riders;
  std::vector<Order> orders;
};

struct Params {
  float speed = 250, pickup = 1, drop = 1, promise = 10;                // m/min, min, min, min
  float tripCost = 2, late = 4, broken = 10, defer = 40;                           // cost units are minutes
  int maxBundle = 3, perRider = 120;
};

struct Use { int shop, sku, qty; };
struct Plan {
  int rider; uint32_t orders; float cost, end;                          // cost in minutes
  std::vector<int> shopSeq, dropSeq; std::vector<float> eta; std::vector<Use> uses;
};

inline float dist(Pt a, Pt b) { return std::fabs(a.x - b.x) + std::fabs(a.y - b.y); }  // street grid
inline int popc(uint32_t v) { int c = 0; while (v) { v &= v - 1; ++c; } return c; }

// ---------------------------------------------------------------- 1. candidate plans
// All pickups come before the first drop (shops sit within ~150 m of each other).
inline bool bestRoute(const Lane& L, const Params& P, int r, const std::vector<int>& ord,
                      const std::vector<int>& shopsIn, Plan& out) {
  std::vector<int> sh = shopsIn, dr = ord;
  std::sort(sh.begin(), sh.end());
  bool found = false;
  do {
    float t0 = L.riders[r].ready; Pt p = L.riders[r].at;
    for (int s : sh) { t0 += dist(p, L.shops[s]) / P.speed + P.pickup; p = L.shops[s]; }
    std::sort(dr.begin(), dr.end());
    do {
      float t = t0, c = 0; Pt q = p; float eta[3];
      for (size_t i = 0; i < dr.size(); ++i) {
        const Order& o = L.orders[dr[i]];
        t += dist(q, o.at) / P.speed; q = o.at; eta[i] = t;
        float over = o.waited + t - P.promise;
        if (over > 0) c += o.priority * (P.broken + P.late * over);       // a broken promise costs at once
        t += P.drop;
      }
      c += P.tripCost + (t - L.riders[r].ready);
      if (!found || c < out.cost) {
        found = true; out.cost = c; out.shopSeq = sh; out.dropSeq = dr;
        out.eta.assign(eta, eta + dr.size()); out.end = t + dist(q, L.shops[0]) / P.speed;
      }
    } while (std::next_permutation(dr.begin(), dr.end()));
  } while (std::next_permutation(sh.begin(), sh.end()));
  return found;
}

inline std::vector<Plan> makePlans(const Lane& L, const Params& P) {
  const int nO = (int)L.orders.size(), nS = (int)L.shops.size();
  std::vector<Plan> all;
  for (int r = 0; r < (int)L.riders.size(); ++r) {
    std::vector<Plan> mine;
    auto tryBundle = [&](const std::vector<int>& b) {
      std::vector<std::pair<int, int>> need;
      for (int o : b) for (auto& it : L.orders[o].items) {
        auto f = std::find_if(need.begin(), need.end(), [&](auto& n) { return n.first == it.first; });
        if (f == need.end()) need.push_back(it); else f->second += it.second;
      }
      Plan best; bool ok = false; int minStops = 99;
      std::vector<int> masks(1 << nS); std::iota(masks.begin(), masks.end(), 0);
      std::stable_sort(masks.begin(), masks.end(), [](int a, int c) { return popc(a) < popc(c); });
      for (int m : masks) {                                             // which shops supply the basket
        int k = popc(m); if (!k || k > 4) continue; if (k > minStops) break;
        std::vector<Use> uses; std::vector<int> sh; bool cover = true; uint32_t used = 0;
        for (auto& n : need) {
          int pick = -1;
          for (int s = 0; s < nS; ++s) if ((m >> s & 1) && L.stock[s][n.first] >= n.second &&
              (pick < 0 || L.stock[s][n.first] > L.stock[pick][n.first])) pick = s;
          if (pick < 0) { cover = false; break; }
          uses.push_back({pick, n.first, n.second}); used |= 1u << pick;
        }
        if (!cover || (int)used != m) continue;
        for (int s = 0; s < nS; ++s) if (m >> s & 1) sh.push_back(s);
        Plan p; p.rider = r; p.orders = 0; for (int o : b) p.orders |= 1u << o;
        bestRoute(L, P, r, b, sh, p); p.uses = uses; minStops = k;
        if (!ok || p.cost < best.cost) { best = p; ok = true; }
      }
      if (ok) mine.push_back(best);
    };
    for (int a = 0; a < nO; ++a) {
      tryBundle({a});
      for (int b = a + 1; b < nO && P.maxBundle >= 2; ++b) {
        tryBundle({a, b});
        for (int c = b + 1; c < nO && P.maxBundle >= 3; ++c) tryBundle({a, b, c});
      }
    }
    // prune: keep each rider's best plans by value per plan (defer cost avoided minus plan cost)
    std::sort(mine.begin(), mine.end(), [&](const Plan& a, const Plan& b) {
      return P.defer * popc(a.orders) - a.cost > P.defer * popc(b.orders) - b.cost; });
    std::vector<Plan> keep; uint32_t seen = 0;
    for (auto& p : mine) {
      bool single = popc(p.orders) == 1;                                // singles always stay: a fallback
      if ((int)keep.size() < P.perRider || single) { keep.push_back(p); seen |= p.orders; }
    }
    all.insert(all.end(), keep.begin(), keep.end());
  }
  return all;
}

// ---------------------------------------------------------------- 2. QUBO
// "Every order once, or deferred at a price" lets us eliminate the defer variables:
//   gain_p = defer * (orders in p) - cost_p
//   minimise  E(z) = - SUM gain_p z_p  +  A * SUM_{cliques} SUM_{p<q in clique} z_p z_q
// One clique per order (covered at most once), one per rider (one trip at a time), plus
// pairwise terms where two plans want the same last unit of stock.
struct Qubo {
  int n = 0; float scale = 1; std::vector<float> gain;                  // gains divided by scale
  int nc = 0; std::vector<std::vector<int>> cl;                         // cliques each plan is in
  std::vector<std::pair<int, int>> stockPairs;
};

inline Qubo makeQubo(const Lane& L, const Params& P, const std::vector<Plan>& pl) {
  Qubo q; q.n = (int)pl.size(); const int nO = (int)L.orders.size();
  q.nc = nO + (int)L.riders.size(); q.gain.resize(q.n); q.cl.resize(q.n);
  for (int i = 0; i < q.n; ++i) {
    q.gain[i] = P.defer * popc(pl[i].orders) - pl[i].cost;
    for (int o = 0; o < nO; ++o) if (pl[i].orders >> o & 1) q.cl[i].push_back(o);
    q.cl[i].push_back(nO + pl[i].rider);
  }
  q.scale = std::max(1.f, *std::max_element(q.gain.begin(), q.gain.end()));
  for (float& g : q.gain) g /= q.scale;
  for (int i = 0; i < q.n; ++i) for (int j = i + 1; j < q.n; ++j) {
    if ((pl[i].orders & pl[j].orders) || pl[i].rider == pl[j].rider) continue;
    bool hit = false;
    for (auto& a : pl[i].uses) for (auto& b : pl[j].uses)
      if (a.shop == b.shop && a.sku == b.sku && a.qty + b.qty > L.stock[a.shop][a.sku]) hit = true;
    if (hit) q.stockPairs.push_back({i, j});
  }
  return q;
}

inline float quboEnergy(const Qubo& q, float A, const std::vector<int>& chosen) {
  std::vector<int> cnt(q.nc, 0), on(q.n, 0); float e = 0;
  for (int p : chosen) { e -= q.gain[p]; on[p] = 1; for (int c : q.cl[p]) e += A * cnt[c]++; }
  for (auto& s : q.stockPairs) if (on[s.first] && on[s.second]) e += A;
  return e;
}

// ---------------------------------------------------------------- feasibility
struct Feas {                                                            // the final gate: hard rules only
  const Lane& L; const std::vector<Plan>& pl; uint32_t ord = 0, rid = 0; std::vector<std::vector<int>> left;
  Feas(const Lane& l, const std::vector<Plan>& p) : L(l), pl(p), left(l.stock) {}
  bool ok(int i) const {
    if ((pl[i].orders & ord) || (rid >> pl[i].rider & 1)) return false;
    for (auto& u : pl[i].uses) if (left[u.shop][u.sku] < u.qty) return false;
    return true;
  }
  void add(int i) { ord |= pl[i].orders; rid |= 1u << pl[i].rider; for (auto& u : pl[i].uses) left[u.shop][u.sku] -= u.qty; }
  void del(int i) { ord &= ~pl[i].orders; rid &= ~(1u << pl[i].rider); for (auto& u : pl[i].uses) left[u.shop][u.sku] += u.qty; }
};

struct Result { std::vector<int> plans; float gain = 0; double ms = 0; float rawFeasible = 0, rawHit = 0; bool proven = false; };

inline float gainOf(const Qubo& q, const std::vector<int>& v) { float g = 0; for (int i : v) g += q.gain[i]; return g * q.scale; }

// walk the plans in a given order and keep whatever still fits
inline std::vector<int> fill(const Lane& L, const std::vector<Plan>& pl, const std::vector<int>& order) {
  Feas f(L, pl); std::vector<int> out;
  for (int i : order) if (f.ok(i)) { f.add(i); out.push_back(i); }
  return out;
}
struct Timer { std::chrono::steady_clock::time_point t = std::chrono::steady_clock::now();
  double ms() const { return std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t).count(); } };

// ---------------------------------------------------------------- 3. ballistic Simulated Bifurcation
// Each replica gets its own penalty A and coupling c0 from these ranges, so one bad setting cannot sink a solve.
struct SbParams { int steps = 300; float dt = 0.24f, Alo = 0.57f, Ahi = 0.67f, clo = 0.30f, chi = 0.49f; unsigned seed = 7; };
constexpr int R = 64;                                                    // replicas, i.e. parallel attempts

inline Result solveSB(const Lane& L, const std::vector<Plan>& pl, const Qubo& q, const SbParams& S = {}) {
  Timer T; const int n = q.n; using Row = std::array<float, R>;
  std::vector<Row> X(n), Y(n), F(n), C(q.nc);
  std::mt19937 rng(S.seed); std::uniform_real_distribution<float> U(-0.1f, 0.1f);
  for (auto& r : X) for (float& v : r) v = U(rng);
  for (auto& r : Y) for (float& v : r) v = U(rng);
  Row A, c0; std::uniform_real_distribution<float> UA(S.Alo, S.Ahi), UC(S.clo, S.chi);
  for (int r = 0; r < R; ++r) { A[r] = UA(rng); c0[r] = UC(rng); }
  for (int k = 0; k < S.steps; ++k) {
    const float a = (float)(k + 1) / S.steps;                            // bifurcation parameter ramps 0 -> 1
    // Structured product: summing each clique once costs O(4N) per step, not the O(N^2) of a dense J.
    for (auto& c : C) c.fill(0);
    for (int i = 0; i < n; ++i) for (int c : q.cl[i]) for (int r = 0; r < R; ++r) C[c][r] += 0.5f * (1 + X[i][r]);
    for (int i = 0; i < n; ++i) {
      Row& f = F[i]; const float g = q.gain[i], m = (float)q.cl[i].size(); f.fill(0);
      for (int c : q.cl[i]) for (int r = 0; r < R; ++r) f[r] += C[c][r];
      for (int r = 0; r < R; ++r) f[r] = 0.5f * (g - A[r] * (f[r] - m * 0.5f * (1 + X[i][r])));
    }
    for (auto& s : q.stockPairs) for (int r = 0; r < R; ++r) {
      F[s.first][r] -= 0.25f * A[r] * (1 + X[s.second][r]); F[s.second][r] -= 0.25f * A[r] * (1 + X[s.first][r]); }
    for (int i = 0; i < n; ++i) for (int r = 0; r < R; ++r) {
      float y = Y[i][r] + S.dt * (-(1 - a) * X[i][r] + c0[r] * F[i][r]);
      float x = X[i][r] + S.dt * y;
      float in = (x <= 1.f && x >= -1.f) ? 1.f : 0.f;                    // perfectly inelastic walls at +-1
      X[i][r] = std::min(1.f, std::max(-1.f, x)); Y[i][r] = y * in;
    }
  }
  Result best; best.gain = -1e9f; int feas = 0; std::vector<int> idx(n); std::vector<float> raws;
  for (int r = 0; r < R; ++r) {                                          // read out, gate, keep the best replica
    std::iota(idx.begin(), idx.end(), 0);
    std::sort(idx.begin(), idx.end(), [&](int a, int b) { return X[a][r] != X[b][r] ? X[a][r] > X[b][r] : q.gain[a] > q.gain[b]; });
    Feas f(L, pl); bool ok = true; std::vector<int> raw;
    for (int i = 0; i < n; ++i) if (X[i][r] > 0) { if (!f.ok(i)) ok = false; else f.add(i); raw.push_back(i); }
    if (ok) { ++feas; raws.push_back(gainOf(q, raw)); }
    auto v = fill(L, pl, idx); float g = gainOf(q, v);
    if (g > best.gain) { best.gain = g; best.plans = v; }
  }
  best.rawFeasible = (float)feas / R; best.ms = T.ms();
  best.rawHit = raws.empty() ? -1e9f : *std::max_element(raws.begin(), raws.end());
  return best;
}

// ---------------------------------------------------------------- 4. baselines
inline Result solveGreedy(const Lane& L, const std::vector<Plan>& pl, const Qubo& q) {
  Timer T; std::vector<int> idx(q.n); std::iota(idx.begin(), idx.end(), 0);
  std::sort(idx.begin(), idx.end(), [&](int a, int b) { return q.gain[a] > q.gain[b]; });
  Result r; r.plans = fill(L, pl, idx); r.gain = gainOf(q, r.plans); r.ms = T.ms(); return r;
}
// Control: the same gate fed random orderings instead of SB states, for the same wall-clock time SB used.
// If SB did not beat this, the physics would be adding nothing.
inline Result solveRandom(const Lane& L, const std::vector<Plan>& pl, const Qubo& q, double budgetMs, unsigned seed = 7) {
  Timer T; std::mt19937 g(seed); std::vector<int> idx(q.n); std::iota(idx.begin(), idx.end(), 0); Result b; b.gain = -1e9f;
  do { std::shuffle(idx.begin(), idx.end(), g); auto v = fill(L, pl, idx);
    float x = gainOf(q, v); if (x > b.gain) { b.gain = x; b.plans = v; } } while (T.ms() < budgetMs);
  b.ms = T.ms(); return b;
}
// Control: simulated annealing over valid dispatches (insert a plan, evict what it clashes with), same time as SB.
inline Result solveSA(const Lane& L, const std::vector<Plan>& pl, const Qubo& q, double budgetMs, unsigned seed = 7,
                      const std::vector<int>* start = nullptr, float t0 = 0.3f) {
  Timer T; std::mt19937 rng(seed); std::uniform_real_distribution<float> U(0, 1); std::uniform_int_distribution<int> pick(0, q.n - 1);
  Feas f(L, pl); std::vector<int> cur, out; float g = 0; Result b; b.gain = -1e9f; float temp = t0;
  if (start) { for (int i : *start) { f.add(i); cur.push_back(i); g += q.gain[i]; } b.gain = g; b.plans = cur; }
  for (long it = 0;; ++it) {
    if ((it & 255) == 0) { double u = T.ms() / budgetMs; if (u >= 1) break; temp = t0 * std::pow(0.003f / t0, (float)u); }
    int i = pick(rng); if (std::count(cur.begin(), cur.end(), i)) continue;
    out.clear(); float lose = 0;
    for (int j : cur) { bool clash = (pl[i].orders & pl[j].orders) || pl[i].rider == pl[j].rider;
      if (!clash) for (auto& a : pl[i].uses) for (auto& c : pl[j].uses)
        if (a.shop == c.shop && a.sku == c.sku && a.qty > f.left[a.shop][a.sku]) clash = true;
      if (clash) { out.push_back(j); lose += q.gain[j]; } }
    float d = q.gain[i] - lose; if (d < 0 && U(rng) > std::exp(d / temp)) continue;
    for (int j : out) { f.del(j); cur.erase(std::find(cur.begin(), cur.end(), j)); }
    f.add(i); cur.push_back(i); g += d; if (g > b.gain) { b.gain = g; b.plans = cur; }
  }
  b.gain = gainOf(q, b.plans); b.ms = T.ms(); return b;
}
// Exact branch and bound, rider by rider. Up to 16 orders it uses a DP table over order subsets as the bound.
inline Result solveExact(const Lane& L, const std::vector<Plan>& pl, const Qubo& q, double limitMs = 2000,
                         const Result* start = nullptr) {
  Timer T; const int nR = (int)L.riders.size(), nO = (int)L.orders.size(); const bool dp = nO <= 16;
  std::vector<std::vector<int>> by(nR); for (int i = 0; i < q.n; ++i) if (q.gain[i] > 0) by[pl[i].rider].push_back(i);
  for (auto& v : by) std::sort(v.begin(), v.end(), [&](int a, int b) { return q.gain[a] > q.gain[b]; });
  std::vector<std::vector<float>> D;                                     // D[r][taken] = best gain from riders r..end
  if (dp) { D.assign(nR + 1, std::vector<float>(1u << nO, 0.f));
    for (int r = nR - 1; r >= 0; --r) for (uint32_t m = 0; m < (1u << nO); ++m) {
      float b = D[r + 1][m];
      for (int i : by[r]) if (!(pl[i].orders & m)) b = std::max(b, q.gain[i] + D[r + 1][m | pl[i].orders]);
      D[r][m] = b; } }
  Result best = start ? *start : solveGreedy(L, pl, q); float bg = best.gain / q.scale; Feas f(L, pl); std::vector<int> cur; bool out = false; long nodes = 0;
  auto bound = [&](int r) { if (dp) return D[r][f.ord]; float b = 0;
    for (int k = r; k < nR; ++k) for (int i : by[k]) if (f.ok(i)) { b += q.gain[i]; break; }
    return b; };
  auto rec = [&](auto&& self, int r, float g) -> void {
    if (out || ((++nodes & 1023) == 0 && T.ms() > limitMs && (out = true))) return;
    if (g > bg + 1e-6f) { bg = g; best.plans = cur; }
    if (r == nR || g + bound(r) <= bg + 1e-6f) return;
    for (int i : by[r]) if (f.ok(i)) { f.add(i); cur.push_back(i); self(self, r + 1, g + q.gain[i]); cur.pop_back(); f.del(i); }
    self(self, r + 1, g);
  };
  rec(rec, 0, 0.f); best.gain = gainOf(q, best.plans); best.proven = !out; best.ms = T.ms(); return best;
}

// ---------------------------------------------------------------- 5. the engine KiranaQ ships
// SB proposes. Up to 16 orders an exact search then certifies or improves the answer.
// Above that, exact search is out of reach, so a short anneal polishes SB's state instead.
inline Result dispatch(const Lane& L, const std::vector<Plan>& pl, const Qubo& q, double polishMs = 70) {
  Timer T; SbParams S; const bool small = L.orders.size() <= 16; if (!small) S.steps = 100;
  Result a = solveSB(L, pl, q, S), b = small ? solveExact(L, pl, q, 250, &a) : solveSA(L, pl, q, polishMs, 7, &a.plans, 0.15f);
  b.ms = T.ms(); return b;
}

}  // namespace kq
