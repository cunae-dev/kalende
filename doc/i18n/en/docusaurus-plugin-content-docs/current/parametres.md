---
id: parametres
title: "Settings"
sidebar_position: 7
---

# Settings

Settings are grouped in four sections.

## Appearance {#apparence}

- **Language**: French, English, German, Spanish, Italian, Dutch, Portuguese, Polish, Swedish, Czech or Danish. It is kept on the device and on your account: Kalende's emails are sent in this language.
- **Colour**: royal blue, indigo or ocean.
- **Display**: light, dark, or **System** to follow the device's setting.

Colour and display are kept on the device. The language and theme buttons at the top of the screen do the same.

## Account {#compte}

- **Edit my account**: display name, email address, and username on a personal server. A new address is confirmed with a link received by email, valid for 30 minutes; the old one works until then.
- **Change my password**: you will then need to sign in again.
- **API tokens**: so that a script can use Kalende without your password. See [API tokens](./jetons).

## Notifications {#notifications}

An admin can have a signed message (**webhook**) sent to their automation tool:

- **Upcoming charge**: one summary a day at 09:00 when an expense is due within the next 3 days;
- **Monthly limit exceeded**: one message a month, as soon as expected expenses exceed the limit.

**Send a test** checks the address. The message format is described in [the API](./api#webhook).

## Administration {#administration}

For admins:

- **Separate business and personal expenses**: each subscription and income can then be marked "Business". The monthly limit then covers personal spending only.
- **Space members**: **Add a member**, by email invitation, or with a temporary password on a personal server; change their role (admin or member), disable their account, or, on a personal server, generate a new temporary password for them. The space always keeps at least one active admin.

For everyone:

- **Export my data**: a CSV file of subscriptions and income, with semicolons (French, German, Spanish and similar spreadsheets) or commas (English spreadsheet).
- **Clear the space's data** (admin): deletes subscriptions, income, history, categories and payment methods, but keeps the space and its accounts. You must type the space's name. It is final: export first.
- **Delete my account**: with your password. An admin can also delete the whole space; the last member takes it with them.

## Roles {#roles}

| | Member | Admin |
|---|---|---|
| See and add subscriptions and income | ✓ | ✓ |
| Edit, change a price | ✓ | ✓ |
| Delete a subscription or income | — | ✓ |
| Set up notifications, the business and personal option | — | ✓ |
| Manage members, clear the space | — | ✓ |
