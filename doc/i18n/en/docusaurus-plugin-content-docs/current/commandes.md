---
id: commandes
title: "Server commands"
sidebar_position: 8
---

# Server commands

For the person who hosts, from the `kalende` folder. No command reads subscriptions or amounts. `<compte>` is a username or an email address.

```sh
docker compose exec kalende node api/dist/cli.js list-users
```

| Command | Purpose |
|---|---|
| `stats` | spaces, accounts by state (active, email confirmed, pending sign-ups, invited, disabled), open sessions, mails of the last 24 hours by kind |
| `list-users` | username, name, email address, role, state and space of each account |
| `household create <nom> <adresse \| ->` | in `multi`: new space and its pending admin, without sign-up or mail; prints a single-use invitation link valid for 7 days |
| `invitation renew <adresse \| ->` | in `multi`: new link for a pending invitation; the old one stops working |
| `user show <compte>` | state of an account: role, state, email confirmed or not, creation date, last session, space and number of members, without its content or its email address |
| `user disable <compte>` | disables the account, closes its sessions and deletes its personal tokens (re-enabling does not bring them back); also possible for the last admin of a space (abuse) |
| `user enable <compte>` | re-enables a disabled account (like `enable-user`) |
| `user resend <compte>` | resends the relevant mail: sign-up confirmation, email confirmation, otherwise forgotten password; only with mail set up, 3 per hour and per address at most |
| `sessions revoke <compte>` | closes all its sessions (signs out all its devices) and deletes its personal tokens |
| `reset-password <compte>` | temporary password, shown once; closes the account's sessions and deletes its tokens (`standalone` only) |
| `enable-user <compte>` | re-enables a disabled account |
| `set-role <compte> <admin \| user>` | changes the role, never removing a space's last admin |
| `set-email <compte> <adresse \| ->` | assigns an email address, considered confirmed |
| `purge` | immediate cleanup (expired sessions and tokens, sign-ups never confirmed for 7 days), with the number of rows per category |
| `demo-reset` | demo only (`KALENDE_DEMO=on`): erases everything and recreates the sample data |

- **`-` instead of `<compte>` or the address**: the value is read from standard input and does not appear in the shell history: run `docker compose exec -T kalende node api/dist/cli.js user show -`, type the address, then Enter and Ctrl+D.
- **`household create` and `invitation renew`**: `KALENDE_PUBLIC_URL` must give the web address (e.g. `https://app.kalende.fr`) to build the link. The link is valid for 7 days and works only once; it lets the admin account choose its password. No mail is sent: pass it on through a safe channel. The space is created in EUR and `Europe/Paris`; the admin can change the currency and the time zone through the API (`PATCH /household`) before the first commitment (the currency is then fixed); the web app does not offer it.
- **Exit code**: 0 if all goes well, 1 on error (unknown account, mail not set up…), 2 for a badly written command.
- **Log**: each write adds a JSON line on standard error (`source: "cli"`, action, internal identifier of the account), without email address or name.
- No command reads a space's subscriptions, amounts or income.


A space admin who has lost their password, with no mail and no other admin: `reset-password`, then pass on the temporary password.
