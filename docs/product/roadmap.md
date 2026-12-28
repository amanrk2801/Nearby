# MVP Roadmap

Status: approved 28 Dec 2026

Each milestone is a small, tested, working increment. A phase ends when its exit test passes, not on a date.

## Change from the brief
The brief puts safety in Phase 6, after chat. We moved **block, report and account deletion** into the phases that create the need for them. Blocking changes the discovery query and the match transaction, so adding it later means rewriting both. It also means no tester ever chats without a way out. Phase 6 keeps verification, moderation and hardening.

| Phase | Milestones | Exit test |
|---|---|---|
| **1. Foundation** | 1.1 Monorepo, lint, types, CI · 1.2 Docker with PostGIS and Redis, migrations · 1.3 API shell: config, errors, logs, health, OpenAPI · 1.4 OTP and token rotation · 1.5 App shell, theme, sign-in | Sign in on real Android and iOS devices; reusing an old refresh token revokes the session |
| **2. Profiles** | 2.1 Profile, DOB gate, consent · 2.2 Photo upload, re-encoding, moderation status · 2.3 Interests and preferences · 2.4 Edit profile, **delete account** | Under-18 refused; GPS metadata gone from photos; a deleted account leaves no personal data in live tables |
| **3. Nearby** | 3.1 `geo` package · 3.2 Sessions, expiry, query budgets, spoofing signals · 3.3 Discovery query and deck, **including block exclusion** · 3.4 Nearby screens and all empty states | Location attack simulation fails against the real API; load test repeated on staging |
| **4. Matching** | 4.1 Swipes and match transaction · 4.2 **Block and report** · 4.3 Match list and unmatch | Simultaneous likes always make exactly one match; a block wins every race |
| **5. Chat** | 5.1 Conversations and history · 5.2 Sockets, acknowledgements, reconnect · 5.3 Read state and presence · 5.4 Push and preferences | No message lost or duplicated while the network is cut repeatedly |
| **6. Safety** | 6.1 Admin queue with deadlines · 6.2 Selfie verification · 6.3 Automated photo, spam and location-scan checks · 6.4 Home hide zone, data export | A 2-hour report is handled in rehearsal; breach drill completed |
| **7. Launch** | 7.1 End-to-end tests · 7.2 Load test and tuning · 7.3 Penetration test · 7.4 Store submission · 7.5 Closed beta in one cluster | No open high-severity findings; density gate from the PRD met |

**After validation:** venue check-in, then live location, then monetization, then calls.

## Test approach
- **Unit:** grid snapping, eligibility rules, token rotation.
- **Integration:** real PostgreSQL, PostGIS and Redis in containers, no mocked database. Includes concurrency tests.
- **Privacy:** contract scan for location fields, log scan, attack simulation. All run in CI and block merging.
- **End to end:** two devices going from sign-in to first message.

## External dependencies
Tracked in [launch-dependencies.md](launch-dependencies.md).

## Progress
| Milestone | State |
|---|---|
| 1.1 Monorepo and CI | Done |
| 1.2 Docker, database, first migration | Done |
| 1.3 API shell: error format, request validation, structured logs, OpenAPI | Done |
| 1.4 OTP and token rotation | Built, awaiting review. Real SMS waits for D2 and D3 |
| 1.5 App shell, theme, sign-in | Built, awaiting review. Checked on an Android emulator; the phase exit test still needs real Android and iOS devices |
| 2.1 Profile, DOB gate, consent | Done. The consent text is a draft until L2 and L5 are confirmed |
| 2.2 Photo upload, re-encoding, moderation status | Done. Approval is a developer command until 6.1 |
| 2.3 Interests and preferences | Done |
| 2.4 Edit profile, delete account | Done. Retention stage waits for L4 |
| 3.1 Grid package | Done |
| 3.2 Sessions, budgets, spoofing signals | Done, except device attestation (needs D4) |
| 3.3 Discovery query and deck | Done. The attack simulation runs in CI; the staging load test waits for D8 |
| 3.4 Nearby screens | Done |
| 4.1 Swipes and match transaction | Done. Two likes at the same moment give exactly one match |
| 4.2 Block and report | Done. Reports are stored with their evidence; the staff queue is 6.1 |
| 4.3 Match list and unmatch, swipe deck, safety screens | Done |
| 5.1 Conversations and history | Done |
| 5.2 Sockets, acknowledgements, reconnect | Done. The exit test runs in CI against two API instances |
| 5.3 Read state and presence | Done |
| 5.4 Push and preferences | Built up to the sender. Real pushes wait for Firebase (D4, D5) |
| 6.1 Staff queue | Done. Deadlines stay empty until L7 to L9 are confirmed. Staff single sign-on waits for a provider |
| 6.2 Selfie verification | Built up to the provider (D9). Without one the app does not offer it |
| 6.3 Automated checks | Done for copied photos, scams, repeated messages and location scanning. Nudity and age checks need a provider (D9) |
| 6.4 Home hide zone, data export | Done |
| Phase 6 exit test | **Open.** The [report](../operations/moderation.md#rehearsal) and [breach](../operations/breach.md#drill) rehearsals need the people who will be on call |
| 7.1 End-to-end tests | Done through the public API: two people, a moderator and a live socket, from sign-up to deletion. On two real phones: open (D4) |
| 7.2 Load test and tuning | Done [on a laptop](../../infrastructure/benchmarks/journey/README.md). Staging waits for D8 |
| 7.3 Penetration test | [Internal review](../operations/security-review.md) done and its findings fixed. **The outside test is open** |
| 7.4 Store submission | Checklist ready. Waits for D4 to D6 |
| 7.5 Closed beta | Plan ready in the [launch checklist](../operations/launch.md). Waits for SMS, moderation cover and legal texts |
