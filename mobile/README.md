# Conmart mobile

Customer app and delivery-partner app for Conmart's own platform at [https://www.conmart.in](https://www.conmart.in). Both apps are Expo (React Native) projects in this npm workspace. They talk to the Conmart site in AWS Mumbai. Nothing in this folder places a real order: `accept_orders` stays off until the API returns `accept_orders: true`.

This tree is only the mobile apps. It does not change the storefront or the partner API.

## Apps

| App | Folder | Bundle id |
| --- | --- | --- |
| Customer | `customer-app` | `in.conmart.customer` |
| Rider | `rider-app` | `in.conmart.rider` |

Shared types, the API client, city profiles, and design tokens live in `packages/shared`.

## Requirements

- Node.js 20 or newer
- npm 10
- [Expo Go](https://expo.dev/go) that matches Expo SDK 58, or a local Android emulator / iOS Simulator
- iOS builds and the iOS Simulator need macOS. This repo typechecks on Linux; it does not compile an iOS binary here.

## Install

From the repository root:

```bash
cd mobile
npm install
```

## Environment

The only public setting is the API origin. It defaults to `https://www.conmart.in`. No API keys, tokens, or private URLs belong in the app.

Optional, in `customer-app/.env` and `rider-app/.env` (copy from each `.env.example`):

```bash
EXPO_PUBLIC_API_BASE_URL=https://www.conmart.in
```

`accept_orders` is not an environment variable. The apps read it from `GET /api/v1/checkout/config`. If that route is missing, or the flag is absent, ordering stays off.

## Run the customer app

```bash
cd mobile
npm run customer
```

Or from `customer-app`:

```bash
npx expo start
```

- Expo Go: scan the QR code from the terminal.
- Android emulator or device: press `a`, or run `npm run android:customer` from `mobile/`.
- iOS Simulator (macOS): press `i`, or run `npm run ios:customer`.

## Run the rider app

Use a second terminal so it does not fight the customer Metro server. Expo will offer another port.

```bash
cd mobile
npm run rider
```

Android: `npm run android:rider`. iOS, on a Mac: `npm run ios:rider`.

The rider app asks for location while a delivery is `OUT_FOR_DELIVERY`, and for the camera (plus the photo library) on proof of delivery.

## Typecheck

```bash
cd mobile
npm run typecheck
```

That runs `tsc --noEmit` in `packages/shared`, `customer-app`, and `rider-app`.

## What is live today

These two calls hit the public site. They are not mocked:

- `GET /api/health`
- `GET /api/search/suggest?q=&city=`

The search screen sends the city slug and the query. Hinglish chips are `sariya`, `cement`, `tiles`, `paint`, `nal`, and `putty`.

## What falls back until Phase 2

`/api/v1/...` is the contract for the next API. The client sends `Authorization: Bearer <token>` from secure storage. When a v1 route returns 404, or the phone cannot reach it, the shared client uses an in-memory adapter so every screen still runs:

- cities and pincode serviceability
- categories, product listing, and product detail
- cart, quote, and place-order
- customer OTP login and orders
- custom product requests
- rider login, availability, orders, status, location, and proof of delivery

A live `401` or `500` is shown as an error. It does not silently switch to practice data.

Practice login, while v1 is offline: any 6-digit code for a customer, and any 4-digit PIN or 6-digit code for a rider. The practice delivery code is `4821`, shown on the customer tracking screen and on the rider proof screen only in that fallback. The practice coupon on a quote is `WELCOME10` (10%, capped at ₹200). None of these are production credentials.

Place-order never succeeds in the fallback. If the server says `accept_orders: true` but `POST /api/v1/checkout/place-order` is missing, the app still does not invent an order.

## Cities

Lucknow is the default and the only open city. Kanpur, Gurgaon, Ayodhya, and Gorakhpur are on the map with their store titles, localities, and pincodes, and they stay closed until the city desk enables them. Add another city later with `registerCity` from `@conmart/shared`.

Pincode checks follow the storefront rules: a 6-digit pin, Lucknow `226001`–`226030` (central pins aim for 45 minutes, the rest of that list for 60), and a "not open yet" message for pins that belong to a closed city.

## Checkout lock

Cart and quote work. Cash on delivery, UPI, Razorpay, and Khata are listed. Khata asks you to log in. The place-order button stays disabled, with a banner, while `accept_orders` is false.

## Tokens and weight

Customer and rider bearer tokens go through `createSecureTokenStore` (`expo-secure-store`, with a memory fallback if that store is unavailable).

Heavy-material helpers classify a load as light, medium, heavy, or bulk and pick a vehicle: bike, scooter, three-wheeler, pickup, mini truck, or truck. The rider shift is a pickup rated to 750 kg, so a 1 tonne cement drop shows a "needs a mini truck" badge.

## Design

Coral `#E45B3C`, teal `#0F6B68`, background `#F5F6F4`, matching the storefront.
