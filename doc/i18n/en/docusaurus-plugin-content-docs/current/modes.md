---
id: modes
title: "Modes: standalone and multi"
sidebar_position: 3
---

# Modes: `standalone` and `multi`

The same code and the same image serve two modes, chosen by `KALENDE_MODE`. Both are self-hosted.

|  | `standalone` (default) | `multi` |
|---|---|---|
| Spaces | one | several, isolated from each other |
| Login | username; email address too if mail is set up | email address |
| First account | first launch, protected by a code | `household create` command, or public sign-up if open |
| Adding a member | temporary password, or invitation with mail | invitation by email |
| Lost password | email, temporary password or server command | email |
| Mail | optional | needed in practice (see below) |

## The mode does not change

The mode is recorded in the database at its first start. After that, if `KALENDE_MODE` is absent, the recorded mode applies; if it is different, Kalende refuses to start, without changing anything, with a message that gives the recorded mode. A new database started with the wrong mode, still without any account, can be recreated: `docker compose down -v` erases the database, then start again.

## Old names

Up to 0.4, the modes were called `selfhost` (now `standalone`) and `service` (now `multi`). They are still accepted, with a warning in the log. See [updating from 0.4](./mise-a-jour#depuis-04).

## Self-hosting in `multi`: first account and spaces without mail {#multi}

The `multi` mode can create its spaces without opening sign-up and without mail:

1. **First account and new spaces**: `household create <nom> <adresse>` creates the space and its pending admin, and prints an invitation link that is **single-use and valid for 7 days**. Set `KALENDE_PUBLIC_URL` (web address) so that the link is complete. No mail is sent: pass the link on through a safe channel; it lets the person choose their password. `invitation renew <adresse>` issues another one if the first is lost.

2. **Members of a space**: the admin adds them in Settings. In `multi`, the invitation goes by email; the temporary password is refused there. Without mail, a space can therefore have its admin (created by the CLI) but no other members.

3. **Mail**: logging in with an email address works without mail, but public sign-up, inviting a member and password recovery all go through an email. Without mail, keep sign-up closed and create each space with the CLI.
