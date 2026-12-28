# Security review before launch

An internal review of the code on 29 December 2026. **It does not replace the penetration test**, which must be done by somebody outside the team.

## Found and fixed
Every finding has been fixed. Those marked ✓ have an automated test.

| # | Finding | Now |
|---|---|---|
| 1 | Deleting an account and signing up again escaped an undecided report or the age limit | The number's keyed hash stays while either applies, and the new account inherits it ✓ |
| 2 | A decision about a deleted account reached nobody | It applies to the same number's new account ✓ |
| 3 | One person could hide others with false urgent reports | Only reporters in good standing can cause a hold ✓ |
| 4 | Repeated reports could bury the queue | A repeat adds nothing, and frequent reporters come last ✓ |
| 5 | Signing out left Nearby on | Signing out ends it ✓ |
| 6 | Switching Nearby off and on got around the wait between cells and the scan checks | Both now span sessions of the same day ✓ |
| 7 | Withdrawing consent at the same moment as starting Nearby could leave it on | Consent is checked in the same step that starts it |
| 8 | Blocking an unknown ID showed that person's name, now and after later changes | The name is saved when blocking, and only for people one has met here ✓ |
| 9 | Staff could not remove a photo once approved | They can ✓ |
| 10 | A stranger could spoil somebody's sign-in code, or use up all codes for everybody | A code works only with the request it was sent for, and known numbers have their own daily budget ✓ |
| 11 | An IPv6 customer could get around limits per address | One /64 network counts as one address ✓ |
| 12 | Production accepted unencrypted connections and a wrong proxy setting | It refuses to start ✓ |

## Known and accepted for now
| Limit | Until |
|---|---|
| Five requests a day for somebody else's number still block that person's **new** sign-ins for a day. Existing ones keep working | Device attestation (D4) |
| A patient attacker who meets a person's filters can learn their ~250 m square while Nearby is on | Remains. The privacy notice must say so |
| No automatic check for nudity or minors: staff look at every photo | A provider (D9) |
| A photo link already handed out works for up to 15 minutes, also after a block | Remains |

## Brief for the penetration test
Against staging, with the source code. No critical or high finding may be open at launch.
1. **Location:** trilateration, several accounts together, following one person for days, moving with a modified app.
2. **Access:** other people's chats, matches, photos and reports; staff functions from an app account.
3. **Sign-in:** codes, token theft and reuse, SMS cost fraud.
4. **Safety tools:** hiding people with false reports, returning after a ban, contact after a block.
5. **Uploads, sockets and the staff app.**
6. **Cloud setup:** storage buckets, network rules, secrets, roles.
