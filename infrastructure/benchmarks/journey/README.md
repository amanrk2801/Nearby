# Load test of the whole API

Asks one API process for what people do in an evening: swipe, get cards, read matches and chats, send messages. New requests keep arriving at the set rate even when answers are slow, as they would from real people.

```bash
pnpm infra:up
pnpm --filter @nearby/api build
node infrastructure/benchmarks/journey/run.mjs
```
`RATES=50,100` and `SECONDS=30` change the steps. The script makes its own database, `nearby_load`, and uses Redis database 9; it removes both at the end. `KEEP=1` keeps the database.

## Result, 29 December 2026
One API process with 10 database connections. 100,000 accounts, 10,000 of them with Nearby on; requests come from 1,769 people who had somebody near them.

| Requests per second | Half answered within | 95% within | 99% within | Failed |
|---|---|---|---|---|
| 100 | 21 ms | 65 ms | 98 ms | 0 |
| 200 | 22–25 ms | 49–67 ms | 88–115 ms | 0 |
| 250 | 38 ms | 396 ms | 533 ms | 0 |
| 300 | 1.5 s | 3.5 s | 3.8 s | 0 |
| 400 | 5.9 s | 9.0 s | 9.1 s | 27% refused with 503 |

**One process keeps up to about 200 requests per second here.** Beyond 250 a queue forms. The limit is the processor time of the API process, spread over many small things, so more traffic means more API containers.

**Mix of requests:** about 42% swipes, 2% decks, 15% each for matches, sending a message and the state of Nearby, 10% opening a chat.

## What it does not show
- **Not production capacity.** The API, database, Redis and this script shared one laptop (Core i7-1355U, Windows, Docker). Results varied between runs: an earlier one with more decks in the mix already fell behind at 200.
- Sign-in, photo uploads, sockets, pushes and the worker were not loaded.
- It lasts minutes, not hours, so it would not show a slow leak.

Repeat it on staging (D8) before the public launch, with the real container size.

## What it changed
- **Photo links are given out again for five minutes** instead of being signed for every card. Signing was a large part of the work of a deck, and phones can now reuse pictures they already have.
- **Overload answers 503 with "try again in 5 seconds"**, not 500, when no database connection is free within three seconds.
