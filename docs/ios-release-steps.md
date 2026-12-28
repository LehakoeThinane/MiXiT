# iOS 1.0 release day

What to do once the **Apple Developer Program membership is approved**. Target: about 2 hours from start to "Submit for Review", plus Apple's processing time.

Everything that doesn't need Apple is already done: the API is on Fly, the reviewer demo content works, and iOS ships free (Path B: `EXPO_PUBLIC_IOS_PURCHASES_ENABLED=false`).

Run commands from the repo root on `main`. `eas` means `npx eas-cli@latest`.

| # | Step | Who | Time |
|---|---|---|---|
| 0 | Pre-flight checks | Claude | 10 min |
| 1 | Apple Developer: Team ID, Sign in with Apple key | Owner | 15 min |
| 2 | App Store Connect: app record and API key | Owner | 15 min |
| 3 | Repo: `ascAppId`, `appleTeamId` | Claude (PR) | 10 min |
| 4 | Server: Apple secrets | Owner | 5 min |
| 5 | Production iOS build | Claude, owner signs in to Apple once | 40 min (mostly waiting) |
| 6 | Metadata in App Store Connect, done during the build | Owner | 45 min |
| 7 | Submit the build to TestFlight | Claude | 10 min + 10–30 min processing |
| 8 | iPhone walkthrough | Owner, Claude records | 30 min |
| 9 | Submit for Review | Owner | 5 min |

---

## 0. Pre-flight checks (Claude, 10 min)

```bash
curl -sS https://mixit.fly.dev/health                 # {"ok":true,...}
curl -sS -o /dev/null -w "%{http_code}\n" https://mixit.fly.dev/legal/privacy   # 200
curl -sS -o /dev/null -w "%{http_code}\n" https://mixit.fly.dev/legal/terms     # 200
curl -sS -o /dev/null -w "%{http_code}\n" https://mixit.fly.dev/legal/support   # 200
fly status -a mixit                                   # 1 machine, started, jnb

# Refresh the reviewer demo content so timestamps ("active 5 min ago") are recent.
fly ssh console -a mixit -C "sh -c 'SEED_REVIEW_CONTENT=1 pnpm run db:seed-review'"
```

Then sign in with the reviewer credentials (`POST /auth/review`) and confirm Discover has candidates, the demo room has 15 messages, and the chat with "Amara" exists.

## 1. Apple Developer portal (owner, 15 min)

developer.apple.com → Account:

1. **Membership details:** copy the **Team ID** (10 characters).
2. **Certificates, IDs & Profiles → Keys → +**: name it "MiXiT Sign in with Apple", tick **Sign in with Apple**, configure it with the primary App ID `com.mixit.app`, then **Download the .p8 once** (it can't be downloaded again). Note the **Key ID**.
   - EAS creates the App ID `com.mixit.app` and turns on its capabilities (Sign in with Apple, Push Notifications) during the first build in step 5. If the key form asks for an App ID that doesn't exist yet, do step 5's credentials part first, then come back.
3. You don't need to create a push key, certificates or profiles by hand. EAS generates them in step 5.

## 2. App Store Connect (owner, 15 min)

appstoreconnect.apple.com:

1. **Apps → + → New App**
   - Platform: iOS · Name: **MiXiT** (choose an alternative if it's taken; the home-screen name stays "MiXiT") · Primary language: English (U.K.) or English (U.S.)
   - Bundle ID: **com.mixit.app** (it appears once EAS has registered it; if it isn't listed, run step 5 to the credentials prompt and refresh) · SKU: `mixit-ios`
   - Copy the app's **Apple ID** (a number, under App Information). This is `ascAppId`.
2. **Users and Access → Integrations → App Store Connect API → Team Keys → +**: name "EAS", access **App Manager**. Download the .p8 and note the **Issuer ID** and **Key ID**. EAS uses it to submit without an Apple ID password or 2FA prompts.
3. **Agreements, Tax and Banking:** the free-apps agreement is enough for 1.0 (Path B). Start the **Paid Applications** agreement now anyway; it's needed for IAP in 1.1 and can take days.

## 3. Repo (Claude, PR, 10 min)

`eas.json`:

```json
"submit": {
  "production": {
    "ios": {
      "ascAppId": "<Apple ID from step 2.1>",
      "appleTeamId": "<Team ID from step 1.1>"
    }
  }
}
```

If the owner has the values, also add `EXPO_PUBLIC_SENTRY_DSN` and `SENTRY_ORG` / `SENTRY_PROJECT` to the production `env`, plus the auth token as an EAS secret: `eas env:create --name SENTRY_AUTH_TOKEN --value <token> --environment production --visibility secret`.

Confirm the production profile still has `EXPO_PUBLIC_IOS_PURCHASES_ENABLED: "false"`; a Jest test enforces this. Merge once CI is green.

## 4. Server secrets (owner, 5 min)

Owner runs this; the values are never printed or committed:

```powershell
fly secrets set -a mixit APPLE_TEAM_ID="<team id>" APPLE_KEY_ID="<key id>" APPLE_PRIVATE_KEY="<contents of the .p8 with \n for newlines>"
```

`APPLE_CLIENT_IDS=com.mixit.app` should already be set. Without these keys Sign in with Apple still works, but account deletion can't revoke the Apple token, which Apple requires (5.1.1(v)).

## 5. Production iOS build (Claude, owner signs in once, 40 min)

```bash
eas login                                   # if not already
eas build --platform ios --profile production
```

First run only, interactively:
- "Do you want to log in to your Apple account?" **Yes**. The owner signs in with their Apple ID and 2FA.
- Accept generating a **Distribution Certificate** and **Provisioning Profile** (EAS manages them).
- "Set up Push Notifications?" **Yes**. EAS creates the APNs key and Expo's push service uses it.
- Optional: `eas credentials -p ios` → App Store Connect API Key → upload the key from step 2.2.

`autoIncrement` and the remote app version source set the build number, and version 1.0.0 comes from `app.config.js`. `usesNonExemptEncryption: false` answers the export-compliance question.

Note the **build ID** and **build number** for the walkthrough doc.

## 6. App Store Connect metadata (owner, during the build, 45 min)

**App Information**
- Subtitle (≤ 30 chars), e.g. "Meet people nearby"
- Category: **Social Networking** (secondary: Lifestyle)
- Content Rights: doesn't contain third-party content
- **Age Rating:** answer the questionnaire truthfully. The app has user-generated content, messaging between users and dating/meeting people, so expect **18+**. Make sure the result is 18+, matching the in-app 18+ gate.

**App Privacy** ("Data Not Used to Track You", **Tracking: No** for every item). What the app actually collects:

| Apple data type | Collected because | Linked to user | Purpose |
|---|---|---|---|
| Contact Info → Email Address | Sign in with Apple/Google, reviewer account | Yes | App Functionality |
| Contact Info → Name | display name | Yes | App Functionality |
| Contact Info → Phone Number | optional, `PUT /auth/phone` | Yes | App Functionality |
| Location → **Precise Location** | the app sends device coordinates ("Balanced" accuracy); the server rounds them to ~1 km after receiving them | Yes | App Functionality |
| User Content → Photos or Videos | profile and chat photos | Yes | App Functionality |
| User Content → Audio Data | voice intro and voice notes | Yes | App Functionality |
| User Content → Emails or Text Messages | in-app chat and room messages | Yes | App Functionality |
| User Content → Other User Content | bio, interests, reports | Yes | App Functionality |
| Identifiers → User ID | account id | Yes | App Functionality |
| Diagnostics → Crash Data, Performance Data | Sentry (only if the DSN is set) | No (no user id is sent) | App Functionality |
| Sensitive Info | age and gender are collected for matching; review Apple's definition and declare them if they apply | Yes | App Functionality |

Purchases: **not collected on iOS 1.0** (Path B). Add it in 1.1.

**URLs**
- Privacy Policy: `https://mixit.fly.dev/legal/privacy`
- Support: `https://mixit.fly.dev/legal/support`
- ⚠️ The policy is still marked as a draft pending POPIA review. Publishing it is the owner's legal decision; at minimum it must match the table above.

**Pricing and Availability:** Free. Storefronts: South Africa at least. Discover is limited to `LAUNCH_CITIES`, Rooms work everywhere, and the reviewer account is exempt from gating.

**Version 1.0**
- Screenshots: 6.9" (1320 × 2868) and 6.5" (1284 × 2778 or 1242 × 2688). iPhone only (`supportsTablet: false`), so no iPad shots.
- Description, keywords, promotional text, copyright "2026 Peloentle Digital Solution".
- No in-app purchases attached (Path B).
- **Build:** select the TestFlight build from step 7 once it has processed.
- **App Review Information:**
  - Sign-in required: **Yes**, with username = `REVIEW_ACCOUNT_EMAIL` and password = `REVIEW_ACCOUNT_PASSWORD`
  - Contact name, phone and email of the owner
  - Notes:
    > Sign in via "App reviewer? Sign in with email" on the first screen after ticking the 18+ box. This account is pre-loaded with sample profiles in Discover, a room with messages, a chat and an incoming vibe. Sample profiles are visible only to this review account. To delete an account: Profile → Delete account.
- Version release: **Manually release this version**, so the owner chooses launch time after approval.

## 7. TestFlight (Claude, 10 min + processing)

```bash
eas submit --platform ios --profile production --latest
```

Processing takes 10–30 minutes, and App Store Connect emails when it's done. Then **TestFlight → Internal Testing → add the owner**, and install it on the iPhone from the TestFlight app.

## 8. iPhone walkthrough (owner, 30 min)

Work through `docs/ios-1.0-walkthrough.md`, focusing on the iOS-only items still marked *pending* (Sign in with Apple, APNs push, iOS permission prompts, no purchase UI). Claude records the results and checks Sentry for crashes. Any blocker means fix, rebuild and repeat steps 5 and 7.

## 9. Submit (owner, 5 min)

App Store Connect → the 1.0 version → **Add for Review** → **Submit for Review**. Typical review time is 24–48 hours.

## After approval

- Keep the demo content **while 1.0 is in review**. After approval, remove it with `fly ssh console -a mixit -C "sh -c 'SEED_REVIEW_CONTENT=1 pnpm run db:seed-review --remove'"`, and **seed it again before every future submission**.
- Release manually from App Store Connect.
- Watch Sentry and `fly logs -a mixit` for the first 24 hours.
- 1.1: IAP (Paid Applications agreement, products, RevenueCat key, set the flag to `true`, fix the Premium card's "Unlimited vibes" copy).

## If something goes wrong

| Problem | Fix |
|---|---|
| Bad JS release after approval | `eas update --channel production --message "fix"`, or `eas update:rollback`. Over-the-air updates only reach builds of the same app version (`runtimeVersion` policy `appVersion`). |
| Native bug | Bump `version` in `app.config.js`, rebuild, resubmit. |
| API down | `fly status`, `fly logs`, `fly machine restart`. Redeploy the previous image: `fly releases -a mixit`, then `fly deploy --image <previous image>`. |
| Rejected under 2.1 because the reviewer couldn't sign in | Check the review secrets on Fly, run the seed again, and reply in Resolution Center. |
