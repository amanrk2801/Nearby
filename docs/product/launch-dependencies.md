# External launch dependencies

Work that depends on other organisations. Update the owner and status columns as things move. Lead times are left blank until a provider quotes one.

| ID | Dependency | Depends on | Blocks | Owner | Status | Lead time |
|---|---|---|---|---|---|---|
| D1 | Business registration, PAN, bank account | – | D2, D3, D4, D8 | – | Not started | – |
| D2 | SMS DLT registration: entity, sender ID, OTP template | D1 | Real OTP delivery (1.4) | – | Not started | – |
| D3 | SMS provider account and Pune delivery test | D1, D2 | Real OTP delivery (1.4) | – | Not started | – |
| D4 | Apple Developer and Google Play **organisation** accounts, including D-U-N-S number | D1 | Device test builds, push, store release | – | Not started | – |
| D5 | App name and trademark search; domain | – | Permanent app ID, D4 listing | – | Not started | – |
| D6 | Technology and privacy lawyer engaged | – | See [legal register](../legal/requirements.md) | – | Not started | – |
| D7 | Grievance Officer and moderation cover, including nights | D6 | Public beta | – | Not started | – |
| D8 | AWS account with billing and separate staging and production accounts | D1 preferred | Staging (end of Phase 1) | – | Not started | – |
| D9 | Selfie verification and photo moderation vendor | D1, D6 | 6.2, 6.3 | – | Not started | – |
| D10 | Launch area chosen from density, community and acquisition evidence | – | Beta marketing only, not code | – | Evaluating | – |

**Start first:** D1, D5 and D6. Most of the others wait on them.

**Not blocked:** milestone 1.4 can be built and tested with a development OTP sender. Only sending real SMS waits for D2 and D3.

**App ID is permanent.** The iOS bundle ID and Android package name cannot be changed after release, so they are unset until D5 is settled.
