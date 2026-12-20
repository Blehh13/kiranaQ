# Working without internet

There are two separate situations.

**One phone has no signal.** It keeps working from its own copy and sends its changes later.

**The whole lane has no signal.** The shops' Android phones connect to each other by Bluetooth and Wi-Fi Direct, choose one of them as the hub, and keep taking, planning and delivering orders between themselves.

A browser cannot do the second part. A WebSocket needs a network and a server, so the web app does not join an offline lane and does not pretend to.

## One phone: the outbox

- Every change is written to the phone's database first, then sent. Each has its own id, so sending it twice applies it once.
- The server runs queued changes through the same code and the same checks as live ones.
- Order is always: send changes, hand over the lane's work, then fetch.
- If the server refuses a change because the facts moved (the stock is gone, the order was cancelled), nothing is overwritten. The change stays on the **Sync** screen with the reason until someone deals with it.
- The screen shows unsent changes over the last copy from the server. The copy itself is never edited.

## The lane: one shared log

Shops' phones keep an identical list of signed entries: order placed, plan, packed, trip started, picked up, delivered. The method is Raft, with two additions (pre-vote and leader leases).

- **Who is the hub.** The phone that a majority of shop phones currently answer. It loses the role 3.5 seconds after it last heard from a majority.
- **Never two hubs.** No phone votes for a new hub until 5 seconds after it last heard the old one. The old role always ends first.
- **If the hub dies,** another takes over and has every agreed entry.
- **If the street splits in two,** only the side with a majority plans. The other side keeps its work and joins again later.
- **Riders and customers** take part but do not vote. A rider can finish a trip out of range and report on return.

Every message is signed by the sending phone and numbered, so strangers, forged entries and replays are ignored. The list of members and their public keys (the roster) is fetched while online.

### Stock

The hub asks, each shop answers only for itself, capped at the quantity asked. The answer is signed and goes into the plan. Every phone checks that a plan uses only goods that a shop offered and signed for.

### Privacy

The log shows other shops an order's items and a position rounded to about 100 metres. It never holds the customer's name or address. Those go directly to the rider assigned to the order.

## When the internet returns

Each phone uploads its copy of the log and the private parts it holds, in any order and any number of times. The server keeps each entry once and checks every signature. It then replays finished work through the same services as online orders, at the time it really happened. Stock, proofs and ledger entries end up the same as for an online order.

If offline sales used more than a shop's recorded stock, the goods clearly left the shelf, so the count was too low. The server adds a visible correction and asks the shop to count again. A log whose past was rewritten is refused.

An order waits on the server until all the phones that hold a part of it have synced, and the app says whose phone is missing.

## Limits

- Takeover needs a majority. A lane of two shops cannot replace a lost hub. Use three or more.
- The log is not shortened during a long outage. A new one starts after the old one is finished and synced.
- The other shops can see what an order contains and roughly where it goes.
- Phones must have been online once since the last change of members.
- On the server, a lane's own clock is trusted only up to the present: later times are cut to now.
- **The radio code has not been compiled or tried on phones.** The log, election, planning and sync above are tested with simulated phones that drop, delay and lose messages. See [DEVELOPMENT_STATUS.md](../DEVELOPMENT_STATUS.md).

## Airplane-mode test on real phones

1. Install the app on at least three shop phones and one rider phone. Sign in, join the same lane, and open each once while online.
2. Turn on airplane mode on all of them, then turn Bluetooth and Wi-Fi back on.
3. On the Lane screen, check that the phones see each other and that one is named as the hub.
4. Take a counter order that needs goods from two shops. Pack, collect and deliver it.
5. Force-stop the app on the hub's phone and take another order. A new hub should appear within about 15 seconds.
6. Turn the internet back on everywhere. On the web, check the orders, proofs, stock and ledger.
