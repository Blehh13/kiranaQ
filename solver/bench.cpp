// Build:  g++ -O3 -march=x86-64-v2 -ffast-math -std=c++17 bench.cpp -o bench   (128-bit vectors, same width as NEON)
// Run:    ./bench            benchmark (test seeds), writes results.json and demo_qubo.json
// SB settings were tuned on seeds 50000+, which this benchmark never uses.
#include "kiranaq_solver.hpp"
#include <cstdio>
#include <string>
using namespace kq;

static Lane randomLane(unsigned seed, int nO, int nR, int nS) {
  std::mt19937 g(seed); auto U = [&](float a, float b) { return std::uniform_real_distribution<float>(a, b)(g); };
  Lane L; const int SKU = 24;
  for (int s = 0; s < nS; ++s) L.shops.push_back({U(0, 130), U(0, 20)});          // one lane, about 150 m end to end
  L.stock.assign(nS, std::vector<int>(SKU, 0));
  for (int k = 0; k < SKU; ++k) { int have = 0;
    for (int s = 0; s < nS; ++s) if (U(0, 1) < 0.35f) { L.stock[s][k] = 1 + (int)U(0, 8); ++have; }
    if (!have) L.stock[(int)U(0, nS - 0.01f)][k] = 6; }
  for (int r = 0; r < nR; ++r) L.riders.push_back({{U(0, 130), U(0, 20)}, U(0, 1) < 0.5f ? 0.f : U(0, 3)});
  for (int o = 0; o < nO; ++o) { Order x; float d = U(150, 500), f = U(0.2f, 0.8f);
    x.at = {65 + (U(0, 1) < .5f ? -1 : 1) * d * f, 10 + (U(0, 1) < .5f ? -1 : 1) * d * (1 - f)};
    int k = 1 + (int)U(0, 2.99f);
    while ((int)x.items.size() < k) { int sku = (int)U(0, SKU - 0.01f); int best = 0; for (auto& s : L.stock) best = std::max(best, s[sku]);
      bool dup = false; for (auto& i : x.items) dup |= i.first == sku; if (!dup) x.items.push_back({sku, std::min(best, 1 + (int)U(0, 1.99f))}); }
    L.orders.push_back(x); }
  return L;
}

struct Sim { float onTime = 0, mean = 0; int trips = 0, lost = 0, n = 0; };

// Keep dispatching until every order is delivered. Each wave re-solves with the riders' new ready times.
static Sim simulate(Lane L, const Params& P, int mode) {
  Sim s; s.n = (int)L.orders.size(); std::vector<float> done;
  while (!L.orders.empty()) {
    auto pl = makePlans(L, P); if (pl.empty()) { s.lost += (int)L.orders.size(); break; }
    Qubo q = makeQubo(L, P, pl); Result r = mode == 0 ? dispatch(L, pl, q) : solveGreedy(L, pl, q);
    if (r.plans.empty()) { s.lost += (int)L.orders.size(); break; }
    uint32_t gone = 0;
    for (int i : r.plans) { const Plan& p = pl[i]; for (float e : p.eta) done.push_back(e); ++s.trips; gone |= p.orders;
      L.riders[p.rider] = {L.shops[0], p.end}; for (auto& u : p.uses) L.stock[u.shop][u.sku] -= u.qty; }
    std::vector<Order> rest; for (size_t o = 0; o < L.orders.size(); ++o) if (!(gone >> o & 1)) rest.push_back(L.orders[o]);
    L.orders = rest;
  }
  for (float e : done) { s.onTime += e <= P.promise; s.mean += e; }
  if (!done.empty()) s.mean /= done.size(); return s;
}
// How a lane works today with pooled stock but no planning: orders in arrival order, one per trip, first free rider.
static Sim oneByOne(Lane L, Params P) {
  Sim s; s.n = (int)L.orders.size(); P.maxBundle = 1; int got = 0;
  for (auto o : std::vector<Order>(L.orders)) {
    L.orders = {o}; auto pl = makePlans(L, P); if (pl.empty()) { ++s.lost; continue; }
    auto b = std::min_element(pl.begin(), pl.end(), [](const Plan& a, const Plan& c) { return a.eta[0] < c.eta[0]; });
    s.onTime += b->eta[0] <= P.promise; s.mean += b->eta[0]; ++s.trips; ++got;
    L.riders[b->rider] = {L.shops[0], b->end}; for (auto& u : b->uses) L.stock[u.shop][u.sku] -= u.qty;
  }
  if (got) s.mean /= got; return s;
}

static double pct(std::vector<double> v, double p) { std::sort(v.begin(), v.end()); return v[(size_t)std::min<double>(v.size() - 1, p * v.size())]; }
static double avg(const std::vector<double>& v) { double s = 0; for (double x : v) s += x; return v.empty() ? 0 : s / v.size(); }

struct Case { const char* name; int o, r, s; };
static const Case CASES[] = {{"Evening", 4, 2, 4}, {"Peak", 15, 5, 6}, {"Stress", 30, 8, 6}};

static Lane demoLane() {                                                 // the 7:42 PM scene from the deck
  Lane L; enum { MILK, BUTTER, EGGS, BREAD, MAGGI, SURF, PARLE, COKE, TOMATO, SKU };
  L.shops = {{0, 0}, {120, 0}, {60, 0}, {150, 0}};                       // Sharma, Lakshmi, Ganesh, Anand
  L.stock.assign(4, std::vector<int>(SKU, 0));
  L.stock[0][MAGGI] = 12; L.stock[0][SURF] = 4; L.stock[0][PARLE] = 30; L.stock[0][COKE] = 6;
  L.stock[1][MILK] = 8; L.stock[1][BUTTER] = 3; L.stock[1][EGGS] = 24; L.stock[1][BREAD] = 4;
  L.stock[2][TOMATO] = 20; L.stock[3][BREAD] = 6; L.stock[3][EGGS] = 24;
  L.riders = {{{0, 0}, 0}, {{120, 0}, 2}};                               // Imran idle at Sharma, Suresh 2 min from Lakshmi
  L.orders = {{{200, 250}, {{MILK, 2}, {MAGGI, 1}, {TOMATO, 1}}}, {{120, -280}, {{BREAD, 1}, {EGGS, 12}, {BUTTER, 1}}},
              {{350, 100}, {{SURF, 1}, {PARLE, 2}, {COKE, 1}}}};         // Priya 450 m, Neha 400 m, Rahul 300 m from Priya
  return L;
}
static void demo() {
  const char* SH[] = {"Sharma", "Lakshmi", "Ganesh", "Anand"}; const char* RI[] = {"Imran", "Suresh"}; const char OR[] = "ABC";
  Lane L = demoLane(); Params P; auto pl = makePlans(L, P); Qubo q = makeQubo(L, P, pl);
  Result sb = dispatch(L, pl, q), ex = solveExact(L, pl, q);
  printf("DEMO  plans=%d  sb=%.3f ms  gain sb=%.2f exact=%.2f proven=%d\n", q.n, sb.ms, sb.gain, ex.gain, ex.proven);
  for (int i : sb.plans) { printf("  %s:", RI[pl[i].rider]); for (int s : pl[i].shopSeq) printf(" %s ->", SH[s]);
    for (size_t k = 0; k < pl[i].dropSeq.size(); ++k) printf(" %c@%.1f", OR[pl[i].dropSeq[k]], pl[i].eta[k]); printf("\n"); }
  Sim a = simulate(L, P, 0), b = oneByOne(L, P);
  printf("  planned: trips=%d mean=%.1f ontime=%.0f/3 | one-by-one: trips=%d mean=%.1f ontime=%.0f/3\n", a.trips, a.mean, a.onTime, b.trips, b.mean, b.onTime);
  { Lane M = L; Params Q = P; Q.maxBundle = 1; for (int o = 0; o < 3; ++o) { M.orders = {L.orders[o]}; auto p2 = makePlans(M, Q);
      auto m = std::min_element(p2.begin(), p2.end(), [](auto& x, auto& y) { return x.eta[0] < y.eta[0]; });
      printf("  one-by-one %c: %s eta=%.1f\n", OR[o], RI[m->rider], m->eta[0]); M.riders[m->rider] = {M.shops[0], m->end}; } }
  FILE* f = fopen("demo_qubo.json", "w"); const float A = 1.05f;  // same QUBO, ready for any solver that accepts one
  fprintf(f, "{\"note\":\"minimise sum linear[i] z_i + sum quadratic[i,j] z_i z_j, z binary\",\"n\":%d,\n\"plans\":[", q.n);
  for (int i = 0; i < q.n; ++i) { std::string o; for (int k = 0; k < 3; ++k) if (pl[i].orders >> k & 1) o += OR[k];
    bool on = std::count(sb.plans.begin(), sb.plans.end(), i); fprintf(f, "%s{\"rider\":\"%s\",\"orders\":\"%s\",\"minutes_cost\":%.2f,\"chosen\":%s}", i ? "," : "", RI[pl[i].rider], o.c_str(), pl[i].cost, on ? "true" : "false"); }
  fprintf(f, "],\n\"linear\":["); for (int i = 0; i < q.n; ++i) fprintf(f, "%s%.4f", i ? "," : "", -q.gain[i]);
  fprintf(f, "],\n\"quadratic\":["); bool first = true;
  for (int i = 0; i < q.n; ++i) for (int j = i + 1; j < q.n; ++j) { float w = quboEnergy(q, A, {i, j}) + q.gain[i] + q.gain[j];
    if (w > 1e-6f) { fprintf(f, "%s[%d,%d,%.2f]", first ? "" : ",", i, j, w); first = false; } }
  fprintf(f, "]}\n"); fclose(f);
}

static void selfTest() {                                                 // exact vs brute force, and QUBO ground state vs exact
  int bad = 0, gs = 0, n = 0;
  for (unsigned s = 0; s < 60; ++s) { Lane L = randomLane(90000 + s, 3, 2, 4); Params P; P.maxBundle = 2; auto pl = makePlans(L, P);
    if (pl.empty() || pl.size() > 16) continue; Qubo q = makeQubo(L, P, pl); Result e = solveExact(L, pl, q); ++n;
    float bf = 0, qb = 0; for (uint32_t m = 0; m < (1u << q.n); ++m) { std::vector<int> v; Feas f(L, pl); bool ok = true;
      for (int i = 0; i < q.n; ++i) if (m >> i & 1) { v.push_back(i); if (ok && f.ok(i)) f.add(i); else ok = false; }
      if (ok) bf = std::max(bf, gainOf(q, v)); qb = std::min(qb, quboEnergy(q, 1.05f, v)); }
    bad += std::fabs(bf - e.gain) > 1e-2f; gs += std::fabs(-qb * q.scale - e.gain) > 1e-2f; }
  printf("SELFTEST %d lanes: exact!=bruteforce %d, QUBO minimum!=exact %d\n", n, bad, gs);
}

int main() {
  selfTest(); demo();
  const int SEEDS = 100; FILE* f = fopen("results.json", "w"); fprintf(f, "{\"lanes_per_size\":%d,\"replicas\":%d,\"steps\":%d,\"sizes\":[\n", SEEDS, R, SbParams().steps);
  for (int k = 0; k < 3; ++k) { const Case& C = CASES[k]; Params P; std::vector<double> N, gen, t[6], gap[6], tot, rf, rawgap; int proven = 0, hit[6] = {}, rawOpt = 0, beat = 0; Sim S[3] = {};
    for (unsigned s = 0; s < (unsigned)SEEDS; ++s) { Lane L = randomLane(1000 * (k + 1) + s, C.o, C.r, C.s); Timer T; auto pl = makePlans(L, P); Qubo q = makeQubo(L, P, pl); gen.push_back(T.ms()); N.push_back(q.n);
      Result en = dispatch(L, pl, q), sb = solveSB(L, pl, q); tot.push_back(gen.back() + en.ms); const double B = en.ms;
      Result r[6] = {sb, solveGreedy(L, pl, q), solveRandom(L, pl, q, B), solveExact(L, pl, q, 1000), solveSA(L, pl, q, B), en};
      for (auto& x : r) { Feas z(L, pl); for (int i : x.plans) { if (!z.ok(i)) { printf("INVALID DISPATCH\n"); return 1; } z.add(i); } } proven += r[3].proven; rf.push_back(r[0].rawFeasible);
      float best = 0; for (auto& x : r) best = std::max(best, x.gain); beat += r[0].gain > r[3].gain + 1e-2f; rawOpt += r[0].rawHit > best - 1e-2f;
      for (int j = 0; j < 6; ++j) { t[j].push_back(r[j].ms); gap[j].push_back(100 * (best - r[j].gain) / best); hit[j] += r[j].gain > best - 1e-2f; }
      Sim m[3] = {simulate(L, P, 0), simulate(L, P, 1), oneByOne(L, P)};
      for (int j = 0; j < 3; ++j) { S[j].onTime += m[j].onTime; S[j].mean += m[j].mean; S[j].trips += m[j].trips; S[j].lost += m[j].lost; S[j].n += m[j].n; } }
    const char* nm[] = {"bsb", "greedy", "random_control", "exact_1s_limit", "simulated_annealing", "kiranaq_engine"}; const char* sn[] = {"kiranaq_engine", "greedy", "one_by_one"};
    printf("\n%s: %d orders %d riders %d shops | N p50=%.0f max=%.0f | plan+QUBO p50=%.2f ms | exact proven %d/%d | raw SB states feasible %.0f%%, raw best optimal %d, SB beats time-limited exact %d\n", C.name, C.o, C.r, C.s, pct(N, .5), pct(N, 1), pct(gen, .5), proven, SEEDS, 100 * avg(rf), rawOpt, beat);
    fprintf(f, "%s{\"name\":\"%s\",\"orders\":%d,\"riders\":%d,\"shops\":%d,\"plans_median\":%.0f,\"plans_max\":%.0f,\"plan_qubo_ms_p50\":%.3f,\"plan_qubo_ms_p95\":%.3f,\"total_ms_p50\":%.1f,\"total_ms_p95\":%.1f,\"exact_proven\":%d,\"raw_feasible_pct\":%.1f,\"raw_best_is_best_known\":%d,\"solvers\":{", k ? ",\n" : "", C.name, C.o, C.r, C.s, pct(N, .5), pct(N, 1), pct(gen, .5), pct(gen, .95), pct(tot, .5), pct(tot, .95), proven, 100 * avg(rf), rawOpt);
    for (int j = 0; j < 6; ++j) { printf("  %-19s best-known %3d/%d  gap mean %.3f%% p95 %.3f%%  time p50 %.3f p95 %.3f ms\n", nm[j], hit[j], SEEDS, avg(gap[j]), pct(gap[j], .95), pct(t[j], .5), pct(t[j], .95));
      fprintf(f, "%s\"%s\":{\"matches_best\":%d,\"gap_mean_pct\":%.4f,\"gap_p95_pct\":%.4f,\"ms_p50\":%.3f,\"ms_p95\":%.3f}", j ? "," : "", nm[j], hit[j], avg(gap[j]), pct(gap[j], .95), pct(t[j], .5), pct(t[j], .95)); }
    fprintf(f, "},\"delivery\":{"); bool first = true;
    for (int j = 0; j < 3; ++j) { double d = S[j].n; printf("  sim %-11s on time %.1f%%  mean %.1f min  trips/100 orders %.0f  unfillable %.1f%%\n", sn[j], 100 * S[j].onTime / d, S[j].mean / SEEDS, 100 * S[j].trips / (d - S[j].lost), 100 * S[j].lost / d);
      fprintf(f, "%s\"%s\":{\"on_time_pct\":%.1f,\"mean_min\":%.2f,\"trips_per_100\":%.1f,\"unfillable_pct\":%.1f}", first ? "" : ",", sn[j], 100 * S[j].onTime / d, S[j].mean / SEEDS, 100 * S[j].trips / (d - S[j].lost), 100 * S[j].lost / d); first = false; }
    fprintf(f, "}}"); fflush(stdout); }
  fprintf(f, "\n]}\n"); fclose(f);
}
