# FoodWatch security

## What's in place (local-only, no server)

| Threat | Protection |
| --- | --- |
| Someone picks up your unlocked phone | Optional Face ID / passcode lock (Settings > Privacy & security). Locks on launch and after 30 s in the background. Turning it off needs Face ID too. |
| App switcher snapshot shows your log | Screen is covered whenever the app leaves the foreground (when the lock is on). |
| Another app, a backup or a forensic copy reads stored data | Food log, goals, body profile and pantry are encrypted with AES-256-GCM (`src/lib/security/vault.ts`). The key lives in the iOS keychain, `WHEN_UNLOCKED_THIS_DEVICE_ONLY`: never synced to iCloud or restored onto another phone. GCM also detects tampering. |
| API keys stolen from storage | The optional USDA key stays in the keychain with the same this-device-only setting. Meal photos are recognized on the phone, so they are never uploaded. |
| Man-in-the-middle on Wi-Fi | All network calls go through `secureFetch` (`src/lib/security/net.ts`): HTTPS only, allow-listed hosts (USDA, Open Food Facts, and Hugging Face for the older download-based scanner, which is switched off), no redirects, no cookies, timeouts. iOS App Transport Security also enforces TLS 1.2+ with valid certificates; `app.json` adds no ATS exceptions. |
| Injection | There is no SQL database, so no SQL injection surface. Stored data is validated with zod on load and malformed entries are dropped (`validate.ts`); typed notes and search terms are cleaned and length-capped; USDA queries are URL-encoded; barcodes must be digits only. |

Meal photos are kept in the app's own sandbox, protected by iOS file encryption while the phone is locked.

## Not yet (needs a development build or a server)

- Certificate pinning: needs a native module that Expo Go doesn't include.
- Stricter file protection (`NSFileProtectionComplete`) for photos: needs a development build with the data-protection entitlement.
- User accounts and cloud sync (planned). Recommended: Supabase free tier, with email sign-in, Postgres row-level security so each user can only read their own rows, and the anon key only (never the service key) in the app. Firebase Auth + Firestore rules is the alternative.
