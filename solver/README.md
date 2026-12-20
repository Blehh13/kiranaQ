# KiranaQ dispatch engine

Decides which shop supplies each item, which rider goes and which orders share a trip, for every order waiting in a lane. It is **quantum-inspired**: the choice is written as a QUBO and searched with Simulated Bifurcation, a classical algorithm. It uses no qubits and we claim no quantum advantage.

## Files

| File | Contents |
|---|---|
| `kiranaq_solver.hpp` | The engine. C++17, one header, no dependencies |
| `bench.cpp` | Self-test, the 7:42 PM demo scene, benchmark and delivery simulation |
| `results.json` | Output of the last benchmark run |
| `demo_qubo.json` | The demo scene as a 14-variable QUBO |

## Build and run

```
g++ -O3 -march=x86-64-v2 -ffast-math -std=c++17 bench.cpp -o bench
./bench
```

The run takes about 5 minutes and overwrites `results.json` and `demo_qubo.json`. On Windows use a recent 64-bit MinGW-w64 (we used GCC 14.2). `-march=native` crashed there, so keep the flag above.

## How it works

1. **List trips.** For each rider and each group of up to 3 orders, find the shops that can supply it and the cheapest route. Keep about 120 trips per rider.
2. **Build the QUBO.** One yes-or-no variable per trip. Reward useful trips; penalise pairs that share an order, a rider or the last unit of stock.
3. **Propose.** Ballistic Simulated Bifurcation runs 64 copies side by side, each with its own penalty and coupling strength.
4. **Finish.** Up to 16 orders, exact search proves the best answer. Above that, 70 ms of simulated annealing improves the proposal.
5. **Check.** Any dispatch that double-books a rider, order or stock is rejected.

The AI layer connects through `Order.priority`: an instruction such as "send Priya's order first" raises that order's lateness cost. The speech and language side is not part of this folder.

## Results

100 synthetic lanes per size, from seeds not used for tuning. One core of a Ryzen 9 8940HX laptop. **Not measured on a phone.**

| | 15 orders, 5 riders | 30 orders, 8 riders |
|---|---|---|
| On time: one order per trip | 58.5% | 46.8% |
| On time: greedy | 83.7% | 69.2% |
| On time: this engine | **91.8%** | **76.2%** |
| Average gap to best known plan: greedy | 12.3% | 19.6% |
| Average gap: exact search, 1 s limit | 0% (all proven) | 4.7% (none proven) |
| Average gap: simulated annealing, same time | 0.46% | 0.66% |
| Average gap: this engine | 0% | 0.64% |
| Total time including trip listing, median / 95th percentile | 90 / 216 ms | 271 / 348 ms |

Orders the lane has no stock for count as not on time.

## Limits

- At 15 orders, exact search alone is enough and faster than the full engine.
- At 30 orders, plain simulated annealing ties with the engine. The reason to keep Simulated Bifurcation is that it updates every variable at once, which suits a phone GPU. That is untested.
- Distances, speeds and stock are simulated, not taken from a real lane.

## Credit

Simulated Bifurcation: H. Goto et al., "High-performance combinatorial optimization based on classical mechanics", *Science Advances* 7, eabe7953 (2021). This is our own implementation.
