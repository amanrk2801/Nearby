# Personal data breach

For the on-call engineer. Status: draft. **Who must be told, and how fast, is decided by the lawyer** (L3 in the [legal register](../legal/requirements.md)). The clock may start when we first notice, so call them in the first hour, before everything is known.

## First hour
1. **Write down the time** and what you saw. Keep a running log with times.
2. Call the admin, the Grievance Officer and the lawyer. Numbers: *to be added with D7*.
3. **Stop it**, with the smallest step that works:

| What leaked or is misused | Step |
|---|---|
| One account | Suspend it in the staff app. This also ends its sessions |
| A staff account | Disable it at the identity provider, then run `UPDATE staff_users SET is_active = false WHERE email = '…'` as the database owner. It applies to the next request |
| Sign-in tokens or `AUTH_SECRET` | Change `AUTH_SECRET` and restart. Every token stops at once, because both kinds are made with it, and everybody signs in again |
| Database password | Change it, restart the API and worker, and end other connections |
| Storage key | Change it. Links already handed out stop working with the old key |
| `PHONE_HASH_KEY` | **Do not simply change it:** nobody could find their account again. Restrict access and plan a move to a new key |
| A fault in an endpoint | Block the path at the load balancer until it is fixed |

4. **Keep the evidence.** Copy the logs and take a database snapshot before cleaning up or restarting more than needed.

## Find out
- **Which data and whose?** API logs hold the account, path and time of each request, never content or places. `moderation_actions` shows what a staff account opened.
- **From when to when?** Take the earliest sign, not the first alarm.
- **What could somebody do with it?** Phone numbers, messages and evidence in reports weigh most. Exact positions are not on our servers. A leaked database would show the ~250 m cell of people with Nearby on at that moment.

## Afterwards
1. The lawyer decides on the notices to people and authorities, and approves the text.
2. Fix the cause, with a test that would have caught it.
3. Within a week, write down what happened, what went well and what changes. Look for causes, not for a person to blame.

## Drill
Before the public beta, and then twice a year. One person plays the attacker and knows the scenario; the others do not.

Scenario for the first: *a moderator's laptop was stolen while signed in. Strange account views show up in the history.*

1. Stop the access. How long did it take?
2. List every account that was opened since the theft.
3. Draft the notices with the lawyer.
4. Restore last night's backup into a separate database and check that deletions since then are applied again.

| Date | Took part | Access stopped after | List ready after | What to improve |
|---|---|---|---|---|
