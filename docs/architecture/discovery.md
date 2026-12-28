# Nearby Discovery Design

Status: approved 28 Dec 2026

## The privacy problem
Hiding coordinates is not enough. In a [USENIX Security 2024 study](https://www.usenix.org/system/files/usenixsecurity24-dhondt.pdf) of 15 dating apps, researchers located users of several, including Bumble and Hinge. A fake-GPS account only had to move around and note when a person appeared or vanished at the edge of the radius. Tinder and LOVOO resisted because they snap positions to a grid *before* measuring distance.

## Solution: snap to a grid on the phone
1. The app reads a foreground location.
2. `packages/geo` replaces it with the centre of its ~250 m square **on the device**. The precise position is never sent.
3. The API checks that the value is a valid cell centre and stores only that.
4. All filtering, distances and ordering use cell centres.

However many times an attacker queries, two people in the same cell look identical.

### Simulation
We ran the edge-of-radius attack against random simulated targets, and separately compared snapped results with true distance.

| Cell size | Attacker's median error (500 m radius) |
|---|---|
| None, exact distance | 0 m |
| 150 m | 60 m |
| **250 m** | **103 m** |
| 500 m | 227 m |

| Radius, with 250 m cells | People truly in range who are found | People shown who are really further away |
|---|---|---|
| 100 m | 66% | **68%** |
| 250 m | 58% | 40% |
| 500 m | 82% | 20% |
| 1 km | 90% | 7% |

**100 m is not offered.** It works only with cells so small that they identify a building. At 250 m cells, two-thirds of the people shown would be outside the range. The 250 m option is also approximate, so the app labels the choices "Very close", "Walking distance" and "Wider area", with metres as secondary text. Venue check-in will answer "in this café" later.

## Layers of protection
Snapping limits what one answer reveals. It does **not** stop spoofing, does not hide which cell someone is in, and does not stop someone learning a pattern over days. No layer below is sufficient alone.

| # | Layer | Stops | Does not stop | Milestone |
|---|---|---|---|---|
| 1 | Snap on the device | Finding a point inside the cell | Finding the cell | 3.1 |
| 2 | Bands, shuffled order, no metres or last-active time | Leaks through sorting and rounding | – | 3.3 |
| 3 | Opt-in, short sessions, two-way radius, "verified only" | Passive tracking; one-way watching from afar | A viewer who meets the target's filters | 3.2, 3.3 |
| 4 | Query budgets: decks, cell changes and distinct cells per account | Sweeping the city | Slow, patient scanning | 3.2 |
| 5 | Spoofing signals: device attestation, mock-location flag, impossible travel | Casual fake GPS and scripts | A determined attacker with a modified phone | 3.2 |
| 6 | Scan detection: many cells with few swipes, repeated edge crossing, one target reappearing | Patterns that stay under each limit | – | 6.3 |
| 7 | Raise the cost: selfie check before further discovery when risk is high; one account per number | Many throwaway accounts | Accounts run by real people together | 6.2 |
| 8 | Time protection: home hide zone, delayed cell updates | Learning a home or routine from repeated sessions | Meeting in person | 3.2, 6.4 |

Layers 5 to 7 produce a risk score that slows or challenges an account. They never ban automatically, because GPS errors and shared networks cause false alarms.

**Built so far:** layers 1 to 4, 6 and 8, the selfie check of layer 7 up to its provider, and from layer 5 the mock-location flag and impossible travel within a session. Refusals are noted in `risk_signals` by kind and time, never with a position. **Not built:** device attestation, which needs the store accounts (D4). Travel is not compared across sessions, because that would mean keeping someone's last cell after they switch off. The five-minute wait does span sessions: Redis keeps a keyed hash of the last cell for the day, which shows only whether the next one differs.

**Scan detection** looks for 15 or more cells in a day with fewer than 5 swipes, 24 moves between 4 cells or fewer, and one unanswered person seen from 5 cells. It keeps keyed hashes for a day, never cells. A finding cuts decks to 5 per 10 minutes and is shown to staff.

**Hide near home** works on the phone alone. The home cell is kept in the phone's secure storage and never sent, because telling us would create the record it is meant to avoid. Nearby does not start within about 400 m, and switches off on arrival if the app is open. With the app closed, others keep seeing the last cell from before, until the session ends. A steady gap around one place can still hint that somebody lives there.

**What remains. A patient attacker who meets a target's filters can learn their ~250 m cell while they are active. In a sparse area that may suggest a home. The privacy notice must say so plainly. Before beta, a penetration tester attempts trilateration, multi-account scanning and long-term tracking against the real API.

## Session rules
| Rule | Value |
|---|---|
| Duration | 1, 2 or 4 hours; server maximum 4 |
| Cell refresh | App in foreground only, at most once every 5 minutes, also after switching off and on |
| Implausible travel | Above 45 m/s, reject the update and note a risk signal |
| Cells per account per day | 40, counted with keyed hashes that change per person and day |
| Starts per day | 40 |
| Stop | Deletes the row; the next query no longer returns the person. Cards already on another phone stay until answered. Answering checks blocks and account state, and its result does not say whether the person has switched off |
| Location permission | Precise is needed for snapping. With approximate-only permission, the app explains why Nearby is unavailable |

## Algorithm
1. Load my unexpired session; if there is none, return `409 NEARBY_INACTIVE`.
2. Use the GiST index to find sessions whose cell centre is within my radius.
3. Keep only pairs where **both** radii, gender choices, age ranges and "verified only" settings allow it, and at least one intent is shared.
4. Remove expired sessions, inactive accounts, blocks in either direction, people I have already swiped on, and anyone I ever matched with.
5. Sort by distance band, then by a per-session shuffle. Exact ordering by distance would leak position.
6. Return up to 20 cards and remember them in Redis for four hours as my **served deck**.

Because all rules are symmetric, I can see you only if you could see me.

**Paging.** The next page repeats the query and leaves out the cards the phone says it still has; people already swiped are left out anyway. After the app restarts, unanswered cards therefore come back. People come and go constantly, so offset paging would skip or repeat them. The app prefetches when five cards remain.

**Swipes accept only served cards.** This stops scripts from liking arbitrary user IDs.

**Card contents:** profile ID, name, age, photos, bio, occupation if shown, shared intents, shared interests, verified badge, distance band (`very_close`, `walking_distance`, `wider_area`). No coordinates, cell, metres, birth date or last-active time.

## Reference query
[query.sql](../../infrastructure/benchmarks/discovery/query.sql): `$1` = me, `$2` = cards the phone holds, `$3` = session shuffle seed. The API uses this exact text, and a test keeps the two equal. The `+ 1` metre absorbs rounding between cell centres. Photos and interests for the 20 results are then loaded in one batched query each, avoiding N+1.

**Attack test.** An integration test repeats the edge-of-radius attack against the real API with the limits switched off. Four people in the four corners of one cell give the attacker the same answer. It covers one attack with one account, and does not replace the penetration test.

## Performance
See [discovery-benchmark.md](../database/discovery-benchmark.md) for results, hardware, data and limits. In short, the query uses the spatial index and is fast enough to build on, but it is not evidence of production capacity.
