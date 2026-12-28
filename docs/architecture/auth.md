# Authentication and Authorization

Status: approved 28 Dec 2026. Built in milestone 1.4, except the items under [Not built yet](#not-built-yet).

## Sign-in
```mermaid
sequenceDiagram
  participant App
  participant API
  participant Redis
  participant SMS as SMS provider
  participant DB as PostgreSQL
  App->>API: otp/request (+91 number)
  API->>Redis: rate limits, store keyed hash of code (5 min)
  API->>SMS: send code
  API-->>App: 202 with a challenge ID (always the same shape)
  App->>API: otp/verify (number, code, challenge ID)
  API->>Redis: atomically check and consume, max 5 attempts
  API->>DB: find or create user, create auth session
  API-->>App: access token (10 min) + refresh token
  App->>App: refresh token to Keychain / Keystore
  loop when access token expires
    App->>API: refresh
    API->>DB: rotate refresh token
    API-->>App: new pair
  end
```

## Tokens
| | Access | Refresh |
|---|---|---|
| Form | Signed JWT (HS256): `sub`, `sid`, `exp` | Session ID, a dot, then a 256-bit secret |
| Life | 10 minutes | 60 days, renewed on use |
| On the phone | Memory | `expo-secure-store` |
| On the server | Not stored | SHA-256 hash of the secret only |

- **Theft detection.** Each refresh replaces the token. If an old one is used again, the whole session is revoked.
- **Lost responses.** Each token's successor is derived from it with a server key (HMAC), so an app that repeats the last refresh within 60 seconds gets the same answer instead of being signed out. Nothing extra is stored, and only the immediately previous token qualifies.
- **Immediate cut-off.** Every authenticated request reads the session and account state from PostgreSQL, by primary key. Logout, suspension and ban therefore apply to the next request, with no second list in Redis to keep in step. The same actions close the socket and end Nearby Mode, also when a stolen token is noticed.
- **No profile data in the JWT**, so it cannot go stale or leak.
- If Redis is down, sign-in fails closed. Refresh and signed-in requests still work from PostgreSQL.
- Changing `AUTH_SECRET` signs everyone out. Changing `PHONE_HASH_KEY` breaks recognition of banned numbers.

## OTP risks
| Risk | Control |
|---|---|
| Paid-SMS fraud | +91 only, limits per number and network (IPv6 counts per /64), and a daily ceiling for the whole service, counted apart for numbers with and without an account. Over the ceiling the answer stays the same, no code goes out and an error is logged. Device attestation and a spend alarm are still to come |
| Guessing | 6 digits, 5 attempts, 5 minutes. Checking and using up a code is one atomic Redis step |
| Spoiling somebody's code | A code only works with the challenge ID from the request that sent it, so guesses by a stranger do not count against it |
| Redis contents leaking | Only keyed hashes of numbers, IP addresses and codes |
| Finding out who has an account | Identical responses |
| Recycled phone number | Long-dormant account plus a new device requires a selfie check before access |
| SIM swap | New-device sign-in alerts existing devices; exporting data asks for a fresh OTP |

The provider sits behind an `OtpSender` interface. Compare MSG91 and at least one other on Pune delivery rate and price before choosing. Commercial SMS in India requires DLT registration of the business and message templates, so **start that now**.

**Until then, `OTP_SENDER=development` prints the code in the API terminal.** Production refuses to start with it, so there is no production sign-in before a real sender exists.

## Not built yet
| Item | Needed before |
|---|---|
| SMS provider and spend alarm | Any tester outside the team |
| Play Integrity and App Attest | Public launch |
| Selfie check for recycled numbers; alerts for sign-ins on new devices | Beta |

Known limit: anyone can use up a number's daily codes by requesting them, which blocks that person's new sign-ins for up to a day. Existing sessions are unaffected, and so are codes for deleting an account or getting a copy of the data. Attestation reduces this.

## Account states
```mermaid
stateDiagram-v2
  [*] --> onboarding: OTP verified
  onboarding --> active: adult, profile complete, photo approved, consent given
  active --> suspended: moderation
  suspended --> active: appeal upheld
  suspended --> banned
  active --> banned
  active --> deleted: user request, after grace period
  onboarding --> deleted
```

## Onboarding
`GET /v1/me` lists the steps still to do, and the app shows the first one. The API enforces the same order, so skipping a screen gains nothing. An account becomes `active`, and so visible to others, when all steps are done **and** staff have approved at least one photo. It goes back to `onboarding` when that stops being true, for example when consent is withdrawn or photos are removed. `AccountStatusService` is the only place that decides this, and it ends a running Nearby session at the same time.

1. **Consent.** The API serves the notice, and each consent stores the version that was shown. Withdrawing marks the record and brings the step back. Production refuses to start while the notice is a draft.
2. **Date of birth.** Set once, after the app shows the resulting age for confirmation. Correcting a mistake needs support.
3. **Profile.** Names take letters of any script, but no digits or symbols, which keeps phone numbers and links out.
4. **Photos,** two to six.
5. **Interests,** three to ten from a fixed catalogue.
6. **Preferences:** intents, genders and ages, applied in both directions.

**Under 18.** The date is discarded and only the time of refusal is kept. The account then accepts no other date for `AGE_RETRY_DAYS` (30 by default, a product choice and not a legal conclusion). This stops guessing on one account; a second phone number gets around it, which is why selfie age checks follow in Phase 6.

## Authorization
Every request passes the checks in this order, and access is denied by default:
1. Valid token, and the session is still open.
2. Account state allows the action, set by `access` in the endpoint's contract: `public`, `signed-in`, `active` or `staff`. Suspended users can still export and delete. An appeal goes to the Grievance Officer's address, which must be added to the suspended screen once there is one (L10).
3. Ownership or relationship, enforced inside the SQL query rather than after loading:

| Resource | Rule |
|---|---|
| Own data | `user_id = me` |
| Another profile | In my served deck, or a current match |
| Conversation | I am a member, and the match is live |
| Photo | Signed CloudFront URL with a short life, issued only with a profile I may see |

**Staff** use separate accounts, never app logins, and a phone number gives no access to `/v1/admin`.
- They sign in with an identity provider, which must require MFA. The API checks its token against `STAFF_OIDC_ISSUER`, `STAFF_OIDC_AUDIENCE` and `STAFF_OIDC_JWKS_URL`. **No provider is chosen yet**, so the staff app only takes a pasted token.
- A valid token is not enough: the verified email address must also be in `staff_users`. The first sign-in ties the account to that identity, so passing the address to somebody else gives them nothing.
- The API cannot add staff or change their role. `pnpm staff:add` does, with the database owner's password.
- Moderators warn, suspend and decide photos. Banning and ending a suspension need an admin.
- Every opened report and account, and every action, is written to `moderation_actions`, which nobody can edit.
- On a developer's machine `staff:add` prints a token signed with the local secret. Production never accepts one.
