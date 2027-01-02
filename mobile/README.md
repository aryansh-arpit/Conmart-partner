# Conmart mobile

Customer app and delivery-partner app for Conmart's own platform at [https://www.conmart.in](https://www.conmart.in). Both apps are Expo (React Native) projects in this npm workspace. They talk to the Conmart site in AWS Mumbai. Nothing in this folder places a real order: `acceptOrders` stays off until `GET /api/v1/config` returns `acceptOrders: true`.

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

`acceptOrders` is not an environment variable. The apps read it from `GET /api/v1/config`. If that route is missing, or the flag is absent, ordering stays off.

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

## Test against the Phase 2 backend

Phase 2 is the storefront API on draft PR #18 (`cursor/phase2-rider-ops-backend-081a`). It is not deployed to `https://www.conmart.in` yet. Point both apps at a machine that is running that branch:

```bash
# from a checkout of cursor/phase2-rider-ops-backend-081a
cd storefront
npm install
npm run dev
```

Then set the same origin in `mobile/customer-app/.env` and `mobile/rider-app/.env`:

```bash
# iOS Simulator on the same Mac
EXPO_PUBLIC_API_BASE_URL=http://localhost:3000

# Android emulator
EXPO_PUBLIC_API_BASE_URL=http://10.0.2.2:3000

# Expo Go on a phone (use the computer's LAN address, not localhost)
EXPO_PUBLIC_API_BASE_URL=http://192.168.1.20:3000
```

Restart Expo after changing the env file (`npx expo start -c`). The client sends `Authorization: Bearer <token>` and stores the cart id returned by `/api/v1/cart`.

Useful checks once that server is up:

- `GET /api/v1/config` shows `acceptOrders: false` and the checkout button stays locked.
- `POST /api/v1/pincode/check` with `{ "pincode": "226010" }`.
- Search uses `GET /api/v1/search?q=sariya&city=lucknow`.
- Rider login is `POST /api/v1/rider/auth` with `{ "phone", "pin" }`.
- Proof of delivery posts JSON `{ otp, recipient, note, photoBase64, contentType }` to `POST /api/v1/rider/orders/{id}/pod`.

Leave `EXPO_PUBLIC_API_BASE_URL` unset, or set it to `https://www.conmart.in`, to exercise the fallback. `GET /api/health` still hits the public site. Search tries `/api/v1/search` and, when that route is not deployed, uses the live `GET /api/search/suggest`.

## What falls back until Phase 2 is deployed

Responses use the envelope `{ ok: true, data }` or `{ ok: false, error: { code, message } }`. A 404 that is not that envelope (the public site today), or a 404 that says the path does not exist, uses the in-memory adapter. A real 401, 403, or a 404 for a missing product is shown as an error.

While the adapter is active:

- any 6-digit customer code signs in on this phone
- any 4-digit rider PIN signs in on this phone
- the practice delivery code is `4821`
- the practice coupon is `WELCOME10` (10%, capped at ₹200)

None of these are production credentials. Place-order still returns `orders_closed` and does not invent an order.

## Cities

Lucknow is the default and the only open city. Kanpur, Gurgaon, Ayodhya, and Gorakhpur are on the map with their store titles, localities, and pincodes, and they stay closed until the city desk enables them. Add another city later with `registerCity` from `@conmart/shared`.

Pincode checks follow the storefront rules: a 6-digit pin, Lucknow `226001`–`226030` (central pins aim for 45 minutes, the rest of that list for 60), and a "not open yet" message for pins that belong to a closed city.

## Checkout lock

Cart and quote work. Place order is cash on delivery, matching `POST /api/v1/orders`. The button stays disabled, with a banner, while `acceptOrders` is false.

## Tokens and weight

Customer and rider bearer tokens go through `createSecureTokenStore` (`expo-secure-store`, with a memory fallback if that store is unavailable).

Vehicle class matches the Phase 2 fleet table: bike up to 30 kg, e-rickshaw up to 250 kg, loader up to 1000 kg, tempo up to 3000 kg, and tractor above that. The practice rider is a loader rated to 1000 kg, so a heavier drop shows that it does not fit.

## Design

Coral `#E45B3C`, teal `#0F6B68`, background `#F5F6F4`, matching the storefront.
