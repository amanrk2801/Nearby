# Legal requirements register

**Nothing here is confirmed.** This is an engineering reading prepared for review by an Indian technology and privacy lawyer. No period or deadline below may be coded as a fixed rule until its status is **Confirmed**.

How the software stays neutral:
- Deadlines and retention periods come from versioned policy configuration, not from code or the schema. Reports and deletions store the `policy_version` applied to them.
- `reports.due_at` may be empty. With no confirmed policy, reports are handled first come, first served, and unscheduled ones sort to the top.
- Account deletion tracks retention, content and personal data as three separate stages, so rules can differ for each.

## Register
Status: **Open** = needs counsel · **Confirmed** = signed off, with name and date.

| ID | Topic | Our reading | Source | Status |
|---|---|---|---|---|
| L1 | When DPDP duties begin | Most rules start 18 months after publication of the Rules dated 13 Nov 2025, so about mid-May 2027 | DPDP Rules, r. 1(4) | Open |
| L2 | Notice and consent | Separate, itemised, plain-language notice; withdrawing is as easy as giving | DPDP Act; Rules, r. 3 | Open |
| L3 | Breach notice | Affected users and the Board without delay; detailed report to the Board within 72 hours | Rules, r. 7 | Open |
| L4 | Minimum retention | Personal data, traffic data and processing logs kept at least one year, apparently even after account deletion | Rules, r. 8(3) and illustration | Open |
| L5 | Under-18s | Not admitted; what level of age assurance is adequate? | DPDP Act; Rules, r. 10 | Open |
| L6 | Privacy contact | Published contact who can answer questions | Rules, r. 9 | Open |
| L7 | Intimate imagery and impersonation complaints | Remove or disable access within 2 hours | IT Rules, r. 3(2)(b), amended Feb 2026 | Open |
| L8 | Government or court orders | Act within 3 hours | IT Rules, r. 3(1)(d), as amended | Open |
| L9 | General grievances | Acknowledge in 24 hours; resolve in 7 days; some removal requests in 36 hours | IT Rules, r. 3(2)(a), as amended | Open |
| L10 | Grievance Officer | Named officer with published contact details | IT Rules, r. 3(2) | Open |
| L11 | Selfie and face matching | Consent, vendor contract terms, deletion period | DPDP Act | Open |
| L12 | Data location and vendors | Mumbai hosting; push, SMS and verification vendors may process data elsewhere | DPDP Act and Rules | Open |

Sources: [DPDP Rules 2025](https://www.meity.gov.in/static/uploads/2025/11/53450e6e5dc0bfa85ebd78686cadad39.pdf) (read directly) · [comparison of the IT Rules amendment by Shardul Amarchand Mangaldas](https://www.amsshardul.com/wp-content/uploads/2026/02/Legislative-Update-IT-Rules-Amendment.pdf) (secondary source; counsel should check the gazette).

## Questions for counsel
1. **L4 against deletion:** when a user deletes their account, exactly what must we keep, in what form, and for how long? Do messages, photos and swipes count?
2. **L4 against location privacy:** we discard a user's approximate area when their session ends. Does r. 8(3) require keeping it? Would a record that a session took place, without the location, be enough?
3. **L7:** does the 2-hour clock start on receipt at any hour? Does hiding content automatically, pending review, satisfy it?
4. Which intermediary category do we fall under, and which extra duties follow?
5. May we keep a keyed hash of a phone number after deletion, and for how long, when the user (a) is suspended or banned, (b) has an undecided report about them, or (c) was refused for being under 18?
6. Is self-declared birth date plus selfie age estimation adequate for an 18+ service?
7. What may moderators read, and must users be told when a report exposes their messages?
8. What must a user's copy of their data contain? We leave out who reported or blocked them, what others wrote, and the names of ended matches.

## Blocks
| Milestone | Needs |
|---|---|
| 2.1 consent screen | L2, L5 |
| 2.4 final erase stage | L4, question 1 |
| 6.1 response deadlines | L7–L10 |
| 6.2 selfie verification | L11 |
| Public beta | Every row confirmed |
