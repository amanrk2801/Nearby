# Product Requirements: Nearby

Status: approved 28 Dec 2026 · Launch market: Pune, India · Adults 18+ only

## Problem and proposition
Dating and friend-finding apps show people who are neither close nor free right now. Nearby shows adults who are close, have switched themselves on, and want the same kind of interaction: dating, friendship or conversation.

**Core promise:** you are visible only while you choose to be, never at an exact location, and nobody can message you unless you both said yes.

## Audience
| Segment | Main job | What stops them |
|---|---|---|
| Professionals 22–35 | Meet someone without weeks of chat | Low trust in profiles, wasted time |
| Students 18–24 | Widen their circle around campus | Being recognised, harassment |
| Café, mall and event visitors | Talk to someone now | Awkwardness, nobody else on the app |

Safety for women is an adoption requirement, not only an ethical one. If women do not feel safe, the product has no supply.

## The main risk: density
Nearby discovery is empty unless enough people are active in the same place at the same time. Assuming an even spread, a 1 km radius covers 3.14 km². To show a viewer 10 compatible people, with 1 in 4 compatible after gender, age and intent filters, we need about 40 active people inside that circle, or about **13 per km² at the same moment**. A city-wide launch cannot reach that early on.

The first Pune cluster is not chosen yet. The app is location-independent: no neighbourhood appears in code or schema.

Launch rule: open one cluster at a time with promoted time windows such as "Friday 7–10 pm". Expand only when the density gate below is met.

## Success measures
The targets are starting hypotheses to test in beta, not benchmarks.

| Measure | Definition | Gate to expand |
|---|---|---|
| **Useful sessions (north star)** | Nearby sessions showing ≥ 5 eligible people | ≥ 50% in the launch window |
| Conversation rate | Matches where both people send a message | ≥ 30% |
| Week-4 retention | New users with a Nearby session in week 4 | ≥ 15% |
| Safety | Upheld reports per 1,000 sessions | Falling month on month |
| Women's retention | Women's week-4 retention ÷ men's | ≥ 0.9 |

## Functional requirements
Priority: **M** = needed for beta, **L** = later.

| ID | Requirement | Priority |
|---|---|---|
| A1 | Sign in with an Indian mobile number and OTP | M |
| A2 | Date of birth blocks under-18s; DOB is locked after onboarding | M |
| A3 | Itemised consent notice, versioned, withdrawable | M |
| P1 | Name, age, gender, bio, optional occupation, 2–6 photos, interests | M |
| P2 | Photos hidden from others until moderated | M |
| P3 | Selfie verification badge | M |
| N1 | Nearby Mode is off by default and never switches itself on | M |
| N2 | Duration 1, 2 or 4 hours (default 2), with a reminder before expiry | M |
| N3 | Radius 250 m, 500 m or 1 km; applies in both directions | M |
| N4 | Filters for age, gender and intent, applied in both directions | M |
| N5 | Distance shown only as a band | M |
| N6 | "Only verified people can see me" | M |
| S1 | Like or pass; mutual like makes a match; a pass resurfaces after 30 days | M |
| S2 | Unmatch closes the conversation for both; the pair is not shown again | M |
| C1 | Text chat between matches only: delivery, read receipts, unread counts | M |
| C2 | Push for new match and message; no message text on the lock screen | M |
| T1 | Block and report from every profile, card and chat | M |
| T2 | Moderation queue with legal deadlines | M |
| T3 | Delete account in the app | M |
| V1 | Venue discovery | L |
| G1 | Live location sharing between matches, by mutual consent | L |
| $1 | Premium filters, boosts, visibility options | L |
| X1 | Voice and video calls | L |

**Never paywalled:** block, report, verification, visibility controls, deletion.

## Non-functional requirements
- No API response, log line, analytics event or push payload contains another user's coordinates or grid cell.
- Provisional budget: discovery API p95 under 300 ms from Pune, to be confirmed under load in Phase 7.
- WCAG 2.2 AA contrast and touch targets; every swipe action also has a button; reduced motion respected.
- Works on low-end Android and unreliable mobile data.

## Out of scope for beta
Background location, group chat, media messages, web client, payments, cities other than Pune.

## Decisions
| Decision | Outcome |
|---|---|
| Radii | 250 m, 500 m and 1 km. No 100 m. Venue check-in later |
| Safety timing | Block, report and account deletion move into earlier phases |
| Launch cluster | Open. To be chosen on density, communities and acquisition; tracked as D10 in [launch-dependencies.md](launch-dependencies.md) |
