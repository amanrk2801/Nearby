# Security, Safety and Location Privacy

Status: approved 28 Dec 2026, subject to legal review. Legal requirements live in one place: [legal/requirements.md](../legal/requirements.md).

## Location guarantees
1. Precise position never leaves the phone for discovery; only a ~250 m cell does.
2. The cell exists only while Nearby Mode is on.
3. No other user receives a coordinate, cell or distance in metres.
4. Coordinates are excluded from logs, analytics, crash reports and push.
5. Foreground permission only.

These are one part of a layered design; see [discovery.md](discovery.md#layers-of-protection) for the other layers and what remains exposed.

Automated tests enforce 3 and 4: every response in the generated API description is scanned for location, birth date and phone fields, and log output is checked during integration tests.

**Live sharing (later)** is a separate consent and data path. Both people accept, it lasts 15, 30 or 60 minutes, either can stop it, a banner stays visible, and positions sit only in Redis until expiry. They go only to the other person's authenticated socket. Blocking or unmatching stops it immediately.

## Photos
```mermaid
stateDiagram-v2
  [*] --> uploading: signed link, 10 minutes, one exact size
  uploading --> processing: phone says it is done
  processing --> in_review: rebuilt from pixels
  processing --> rejected: damaged, not a JPEG or too small
  in_review --> approved: staff
  in_review --> rejected: staff
```
- **Hidden data.** The worker rebuilds each photo from its pixels, so GPS, camera details, embedded previews and anything appended to the file are lost. The app does this too before sending, but the server does not rely on it.
- **Uploads are never viewable.** They go to a separate private bucket, are read once by the worker and erased.
- **What is checked is what is kept.** Each processing run writes to its own random location and only one can become the photo, so swapping the upload during processing has no effect.
- **Only `approved` photos may be shown to others.** The database refuses to approve an unprocessed photo.
- **Erasing cannot be forgotten.** Deleting a photo or an account queues its files in the same transaction, by trigger. The worker erases them and retries until it succeeds. A viewing link lasts 10 to 15 minutes, and stops earlier once the file is gone. Staff can take down a photo they had approved.
- PostgreSQL holds the state. The queue only makes the worker start sooner; it also looks for missed work every minute.

**Set up with AWS:** both buckets private with public access blocked, a rule that deletes incoming files after one day (a link can be reused after the photo is removed), and CloudFront signed URLs in place of S3 ones.

**Copied photos** are found by a 64-bit fingerprint of what a picture broadly looks like, compared with every other account's. In a test with 120 pictures it matched all resized and brightened copies and no two different pictures. Heavy cropping, mirroring and photos taken from outside Nearby get past it.

**Not covered:** automatic checks for nudity and minors. They need a provider (D9). Until then, a person must look at every photo before anyone else can.

## Main threats
| Threat | Control |
|---|---|
| Locating a user with fake GPS | Grid snapping, caps on cells and speed, device attestation |
| Scraping profiles | Served decks, rate limits, signed photo URLs |
| Fake or stolen identity | Selfie liveness check matched to photos, badge, duplicate-photo checks |
| Harassment | Mutual match before chat, block everywhere, limits on unanswered messages |
| Banned user returns | Keyed phone hash, device signal, photo matching |
| Minors | DOB gate, age estimate during selfie check, urgent report queue, Play's minor-access restriction |
| Romance scams | Warnings on links, UPI IDs and phone numbers in early messages |
| Hidden GPS in photos | Worker re-encodes every image and strips metadata before anyone can see it |
| Insider access | SSO, MFA, least privilege, audited evidence views |
| Off-app harm | Safety guide, emergency 112 shortcut, reports for offline behaviour |

**The badge belongs to the photos that were compared.** If another photo becomes the first one others see, the badge goes until the next selfie. The selfie never passes through our servers.

Selfie verification proves a person resembles their photos. It does not prove good intent, and the badge text must say so.

Chat is encrypted in transit and at rest but is **not end-to-end encrypted**, so reports can be reviewed. The privacy notice says this plainly. Moderators see reported conversations only.

## Blocking
One transaction, under the pair lock described in [schema.md](../database/schema.md):

| Area | Effect | Enforced by |
|---|---|---|
| Discovery | Neither sees the other again | Query excludes blocks in both directions |
| Swipes | Refused in both directions; no new match | Block re-checked under the pair lock |
| Match | Ended with reason `blocked` | Same transaction |
| Messages | Conversation closed; a message sent at the same instant fails | Send updates the conversation only `WHERE closed_at IS NULL` |
| Notifications, photos | Pending pushes dropped, no new photo links | Worker and media re-check |

The blocked person is not told why. Unblocking does not restore the match.

## Reporting
1. A report saves its evidence immediately, so unmatching, blocking or deleting cannot remove it.
2. The database records every status change in `report_events` by trigger; the API has no permission to alter that history.
3. Every moderator view and action goes to `moderation_actions`, which can be added to but not edited.
4. `due_at` comes from the response-time policy in force, with its version stored. The policy is set only after legal review.
5. **High-risk reasons (intimate imagery, underage, threats) hide the account at once** until somebody decides. Chats of the reported person stop too. This can be misused, so it takes a reporter in good standing: an active account that does not report often, has not urgently reported this person before, and had no urgent report dismissed in the last 90 days. Every report is still saved, but the same one again adds nothing while the first waits. Overdue reports are written to the log as errors; an alert on that line, set up with AWS, pages the on-call person.

## Automatic checks
| Check | Notices | Then |
|---|---|---|
| Photo fingerprint | The same picture on another account | Shown next to the photo in the queue |
| Risky messages | Payment requests or links sent in three new conversations in a day | Flagged for staff |
| Repeated messages | The same long text in five conversations in a day | Flagged for staff |
| Location scanning | Many cells with few swipes, walking along a cell border, following one person across cells | Flagged, and decks drop to 5 per 10 minutes |

They count, and keep no text or place: Redis holds keyed hashes for a day, `risk_signals` holds only the kind and time. None of them bans anyone. The app also warns people under a message from a new match that asks for money, or has a link or phone number. That is worked out on the phone.

## Copy of my data
Needs a fresh code, like deleting. It includes the refusal for age, photo rejections, notifications, devices and earlier deletion requests. People from matches that ended are not named. It holds what the person gave us and what we recorded about them, and never another person's words. Whether it must also hold more, for example who reported them, is a question for the lawyer.

## App stores
- Google Play requires dating apps to use its [Restrict Minor Access feature](https://support.google.com/googleplay/android-developer/answer/16838200) and to meet its [Child Safety Standards](https://support.google.com/googleplay/android-developer/answer/14747720), including a named contact.
- Both stores expect in-app reporting, blocking and account deletion. Recheck current policy text before submission.

## Account deletion
Tracked in `deletion_requests` as three stages, because different rules may apply to each.

| When | What happens |
|---|---|
| Request, after a fresh OTP | Hidden from discovery, matches and chat at once; signed out; short grace period to cancel |
| Stage 1: retention | Records the law requires, if any, move to restricted storage with an erase date and the policy version |
| Stage 2: content | Photos, messages, swipes, interests and notifications erased |
| Stage 3: personal data | Profile, preferences, tokens, phone and birth date erased; a blank row remains for references |

**Built in 2.4.** `AccountEraser` in the worker runs the stages, each saved separately. Asking needs a code sent for this purpose only; the grace period is `DELETION_GRACE_DAYS` (7 by default, a product choice). A test checks every column that refers to an account. What remains is the empty row, the dates of consent and the deletion record. The keyed phone hash normally goes too. **It stays while something still applies to that number**, so that deleting is not a way out:

| Reason | A new account with the same number | The hash goes |
|---|---|---|
| Suspended or banned | Starts suspended | When an admin lifts it |
| A report is undecided | Starts hidden; the decision applies to it | When the last report is dismissed |
| Refused for being under 18 | Must wait for the rest of `AGE_RETRY_DAYS` | After that time |

Whether we may keep it is question 5 for the lawyer. Blocks do not survive: somebody who deletes their account and returns is a new person to those who had blocked them.

The database refuses to complete stage 3 before the first two. **What stage 1 keeps is an open legal question**, so it currently sets nothing aside. The policy in `apps/api/src/config/policies.ts` is marked as a draft, and production refuses to start with a draft. Backups expire on a schedule, and deletions are replayed after any restore.

## Baseline
TLS everywhere, KMS encryption, private subnets for data stores, separate least-privilege database roles, validated input, parameterised SQL, dependency and secret scanning in CI, and an external penetration test before public launch.
