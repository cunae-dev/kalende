---
id: abonnements
title: "Subscriptions"
sidebar_position: 3
---

# Subscriptions

Subscriptions are all the expenses that come back: streaming, phone, insurance, rent, loan… They are shown on **Home**, below the month card, sorted by name.

## Adding a subscription {#ajouter}

**Add a subscription** opens the form:

| Field | Purpose |
|---|---|
| **Name** | the service or expense. Kalende recognises more than 200 well-known services and suggests their logo and a category; **Ignore** declines the suggestion. |
| **Icon** (optional) | a PNG, JPEG, WebP or AVIF image, or an icon found in a free library. |
| **Price** and **Currency** | the amount of each charge, in the subscription's currency (the space's by default). |
| **Frequency** | weekly, monthly, yearly, or **Other**: every N weeks, months or years. |
| **First charge** | the date of the first charge: the next ones follow from it. |
| **Category** and **Payment method** | picked from the list, with a search, or created on the spot with **New…**. |
| **End date** (optional) | the last charge, for a commitment that stops. |
| **Business subscription** | shown only when business and personal expenses are separated (see [Settings](./parametres#administration)). |

The subscription immediately counts in the month's total and appears in the calendar.

## A subscription's actions {#actions}

Each row's menu offers:

- **Edit**: correct the subscription's details (name, icon, category, payment method, end date…);
- **Change the price or schedule**: from a **change date**. Earlier charges keep the old price;
- **Details and prices**: the payment method, the schedule, the end date and the price history. An old price can be corrected there;
- **Delete**: admins only. The price history is deleted too.

The **Show as list** and **Show as grid** buttons change the layout.

## Ended subscriptions {#termines}

Once its end date has passed, a subscription leaves the main list for the **Ended** section, with its last price. It still counts in the overview for the months it was paid.

## Several currencies {#devises}

A subscription in a currency other than the space's is converted for the totals, at the European Central Bank rate. These amounts carry "≈", with the rate's date. An amount with no known rate is not counted, and Kalende says so.
