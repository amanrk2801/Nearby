# Authentication and Authorization

Status: approved 28 Dec 2026

## Sign-in
```mermaid
sequenceDiagram
  participant App
  participant API
  participant Redis
  participant SMS as SMS provider
  participant DB as PostgreSQL
  App->>API: otp/request (+91 number, device attestation)
  API->>Redis: rate limits, store keyed hash of code (5 min)
  API->>SMS: send code
  API-->>App: 202 (always the same)
  App->>API: otp/verify (number, code)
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
| Form | Signed JWT: `sub`, `sid`, `exp` | 256-bit random value |
| Life | 10 minutes | 60 days, renewed on use |
| On the phone | Memory | `expo-secure-store` |
| On the server | Not stored | SHA-256 hash only |

- **Theft detection.** Each refresh replaces the token. If an old one is used again, the whole session is revoked. A short grace window lets the app retry after losing a response.
- **Immediate cut-off.** Logout, suspension and ban write the `sid` to a Redis revocation list for 10 minutes, disconnect sockets and delete the Nearby session.
- **No profile data in the JWT**, so it cannot go stale or leak.
- If Redis is down, sign-in and discovery fail closed. Refresh still works from PostgreSQL.

## OTP risks
| Risk | Control |
|---|---|
| Paid-SMS fraud | +91 only, limits per number, IP and device, spend alarm, Play Integrity and App Attest |
| Guessing | 6 digits, 5 attempts, 5 minutes |
| Finding out who has an account | Identical responses |
| Recycled phone number | Long-dormant account plus a new device requires a selfie check before access |
| SIM swap | New-device sign-in alerts existing devices; exporting data asks for a fresh OTP |

The provider sits behind an `OtpSender` interface. Compare MSG91 and at least one other on Pune delivery rate and price before choosing. Commercial SMS in India requires DLT registration of the business and message templates, so **start that now**.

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

## Authorization
Every request passes the checks in this order, and access is denied by default:
1. Valid token, `sid` not revoked.
2. Account state allows the action. Suspended users can still appeal, export and delete.
3. Ownership or relationship, enforced inside the SQL query rather than after loading:

| Resource | Rule |
|---|---|
| Own data | `user_id = me` |
| Another profile | In my served deck, or a current match |
| Conversation | I am a member, and the match is live |
| Photo | Signed CloudFront URL with a short life, issued only with a profile I may see |

**Staff** use separate accounts with SSO and MFA, never app logins. Moderators see only the evidence in a report. Every view and action is written to `moderation_actions`.
