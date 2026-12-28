# Launch checklist

Nothing here has been done yet. IDs such as D4 are in [launch-dependencies.md](../product/launch-dependencies.md), and L2 in the [legal register](../legal/requirements.md).

## 1. Code that waits for a decision
| Needs | Then build |
|---|---|
| SMS provider (D2, D3) | An `OtpSender`, and an alarm on spending. **Production cannot start without it** |
| Store accounts and app name (D4, D5) | Permanent app ID, signed builds, device attestation |
| Firebase project (D4, D5) | A push sender, and `google-services` files outside the repository |
| Identity provider for staff | Sign-in page of the staff app. The API side is ready |
| Selfie and photo provider (D9) | A `SelfieVerifier`, and photo checks |
| Lawyer (D6) | Final consent texts, deadlines and retention. Production refuses drafts |
| AWS accounts (D8) | Infrastructure as code, deployment from GitHub, CloudFront links |

## 2. Production setup
- [ ] Separate AWS accounts for staging and production, in Mumbai, with MFA and a spending alarm
- [ ] RDS offers PostgreSQL 18 with PostGIS 3.6; otherwise follow [overview.md](../architecture/overview.md)
- [ ] Database private, encrypted, backed up; `nearby_owner` for migrations only, `nearby_app` for the API and worker
- [ ] **A restore was tried,** and deletions made since the backup were applied again
- [ ] Redis private, with TLS and a password, and `noeviction`, because it holds limits and jobs
- [ ] Both buckets block public access; uploads expire after a day
- [ ] `AUTH_SECRET` and `PHONE_HASH_KEY` made for production, kept in Secrets Manager, and the second also stored safely elsewhere: losing it loses every account
- [ ] `TRUST_PROXY_HOPS` equals the real number of proxies. Check that a made-up `X-Forwarded-For` changes nothing
- [ ] At least two API containers and one worker. Database connections allow for every container's `DATABASE_POOL_MAX`
- [ ] The staff app is served over HTTPS and cannot be shown inside other pages
- [ ] Alarms that wake somebody: "Urgent report", "Reports are past their deadline", "The daily number of codes is used up", failed health checks, 5xx answers, full disk, waiting jobs

**Each release:** CI passes → back up → migrate → deploy → check `/health/ready`, sign-in and a message. Migrations must work with the version still running. To go back, deploy the previous image; never undo a migration by hand.

## 3. Before the stores
Read the current rules again on the day of submission.
- [ ] Every screen checked on real Android phones and iPhones, with a screen reader and large text. So far only an Android emulator was used
- [ ] Privacy notice, terms and community rules on public pages, and a page to ask for deletion without the app
- [ ] Google: [Restrict Minor Access](https://support.google.com/googleplay/android-developer/answer/16838200), [Child Safety Standards](https://support.google.com/googleplay/android-developer/answer/14747720) with a named contact, data safety form, content rating
- [ ] Apple: privacy details, age rating, and notes on reporting, blocking and moderation
- [ ] A way for reviewers to sign in without an SMS, limited to one test account and switched off afterwards. **Not built**
- [ ] Listing text, screenshots with invented people who agreed or drawings, final icon

| Data to declare | Why | Shared |
|---|---|---|
| Phone number, birth date | Account, age | SMS provider |
| Approximate location | Showing people nearby; not kept afterwards | No |
| Profile, photos, interests, who one wants to meet | Showing people to each other | Photo check provider, once chosen |
| Messages | Delivering them, and handling reports | No |
| Device push address | Notifications | Google, Apple |

The answer for location must match what the app does: precise position is read on the phone, and only the 250 m square is sent.

## 4. Closed beta
One area and one community in Pune (D10), by invitation. **Do not start** before SMS, moderation cover (D7), the final consent texts, both rehearsals ([reports](moderation.md#rehearsal), [breach](breach.md#drill)) and the penetration test.

| Week | Do | Go on when |
|---|---|---|
| 0 | The team and friends, on their own phones | No crash or lost message for a week |
| 1–2 | About 50 invited people, one evening window a week | Every report handled the same day |
| 3–6 | Grow in the same area, with promoted evenings | The density gate in the [PRD](../product/prd.md) is met |

Look at every week: how many see at least a few people when they switch Nearby on, matches that lead to a reply, reports and blocks per active person, time until a report is decided, and what people say. **Stop invitations at once** if a serious report could not be handled in time, or anybody's position leaked.

## 5. Go or no-go
- [ ] No open high finding from the penetration test
- [ ] Every row of the legal register confirmed
- [ ] [Load test](../../infrastructure/benchmarks/journey/README.md) repeated on staging at three times the expected evening traffic
- [ ] People on call, day and night, with phone numbers in the runbooks
- [ ] The density gate met
