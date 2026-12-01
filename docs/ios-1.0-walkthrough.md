# iOS 1.0 walkthrough

The full reviewer journey, run on a **physical phone** against the **production API** (`https://mixit.fly.dev`).

- **Android** (now): internal APK, `eas build -p android --profile preview`. Most code is shared, so this finds real bugs before the iOS build exists.
- **iOS** (once the Apple Developer membership is active): production build from TestFlight. See `docs/ios-release-steps.md`.

Result legend: ✅ pass · ❌ fail (bug linked below) · ⏳ pending · ➖ not applicable on this platform

## Builds

| | Android | iOS |
|---|---|---|
| EAS build ID | ⏳ | ⏳ |
| Version / build number | ⏳ | ⏳ |
| API | `https://mixit.fly.dev` | `https://mixit.fly.dev` |
| Device / OS | ⏳ | ⏳ |
| Date, tester | ⏳ | ⏳ |

## Checklist

| # | Step | Android | iOS | Notes |
|---|---|---|---|---|
| 1 | Fresh install opens without a crash | ⏳ | ⏳ | |
| 2 | No permission prompt at launch. Location, photos, microphone and notification prompts appear only when the feature is used, with the right text | ⏳ | ⏳ (iOS wording comes from `app.config.js` `infoPlist` and plugins) | iOS prompts differ from Android; recheck on iOS |
| 3 | 18+ / terms checkbox gates every sign-in button | ⏳ | ⏳ | |
| 4 | **Sign in with Apple** creates a new account | ➖ | ⏳ (iOS only) | |
| 5 | Continue with Google creates or opens an account | ⏳ | ⏳ | |
| 6 | Sign out, then "App reviewer? Sign in with email" with the review credentials | ⏳ | ⏳ | |
| 7 | Reviewer sees demo content: Discover cards, the "Coffee & Culture" room with 15 messages, a chat with Amara, an incoming vibe from Kabelo | ⏳ | ⏳ | |
| 8 | Complete or edit the profile, add a photo, record a voice intro | ⏳ | ⏳ | |
| 9 | Send a vibe from Discover | ⏳ | ⏳ | |
| 10 | Chat: send text, a **voice note** and a **photo**; they arrive, play and display | ⏳ | ⏳ | |
| 11 | No `Backend: …`, "Set EXPO_PUBLIC_…", debug or placeholder text anywhere | ⏳ | ⏳ | |
| 12 | Report a user (profile, chat menu, long-press a message) | ⏳ | ⏳ | |
| 13 | Block a user: they disappear from Discover, chats and rooms; unblock from Blocked users | ⏳ | ⏳ | |
| 14 | Rooms: join, post, leave | ⏳ | ⏳ | |
| 15 | Push notification for a new message while the app is in the background | ⏳ (FCM) | ⏳ (APNs, iOS only) | Android needs FCM credentials in EAS; see notes |
| 16 | Purchases: **iOS shows no Premium card and no prices anywhere; `/premium` redirects** (Path B). Android: the Premium screen loads, and nothing is bought in this pass | ⏳ | ⏳ (iOS only check) | |
| 17 | Privacy Policy, Terms and Support links open and load over HTTPS | ⏳ | ⏳ | |
| 18 | Delete account from Profile (≤ 3 taps): confirms, the account is gone, signing in again creates a fresh account | ⏳ | ⏳ | iOS: also revokes the Apple token (needs `APPLE_*` secrets) |
| 19 | A new, non-reviewer account sees **no** demo profiles, room or messages | ⏳ | ⏳ | Also enforced by `demo-content.int.test.ts` |
| 20 | Sentry: no new crashes from this run | ⏳ | ⏳ | Needs the Sentry DSN in the build |

## Bugs found

| # | Platform | Step | What happened | Severity | Fix / PR |
|---|---|---|---|---|---|
| | | | | | |

## Notes

- iOS-only items (Sign in with Apple, APNs push, iOS permission wording, no purchase UI) can only be checked on the TestFlight build.
- The Android preview build is an internal APK, not a Play release. Google Play billing isn't tested in this pass.
