# Google Play listing: Golf Cart Maps

Ready-to-paste copy for Play Console Organization publishing. Do not submit from this branch. Production and Play uploads wait for Max.

Package: `com.matchimus.golfcartmaps`
Default language: English (United States)
Category: Maps & Navigation
Contact: max@golfcartmap.com
Privacy policy: https://golfcartmap.com/privacy
Website: https://golfcartmap.com

## Store listing

**App name:** Golf Cart Maps

**Short description (80 characters max):**
Legal golf cart and LSV roads, with turn-by-turn routes on your phone and car.

**Full description:**

Golf Cart Maps shows which roads a golf cart or street-legal LSV can use, then builds a route that stays on those roads.

Open a mapped town, see allowed roads in green and roads to avoid in red, and get a route from the beach to lunch without guessing the speed limit. Golf cart mode uses the stricter 25 mph neighborhood rule. LSV mode uses roads posted 35 mph or less, except where a town posts a tighter rule.

The phone app includes:
- Town maps with legal and prohibited road colors
- Place search that prefers nearby results
- Saved places that stay on this device
- Turn-by-turn guidance on legal roads
- Offline town downloads
- Android Auto navigation with the same map colors, route line, and spoken turns

Golf Cart Map Unlimited is $1/month for unlimited routing and golf course pins. Roads stay visible without a subscription. On Android, checkout opens in the browser at golfcartmap.com. After you subscribe, return to the app and tap Restore subscription with the email used at checkout.

This map is for informational purposes only and is not legal advice. Posted signs always take precedence. Speed data can be wrong or out of date. Always obey posted signs and traffic laws.

**Feature graphic:** `assets/play-feature-graphic.png` (1024 x 500)

## Data safety answers

Use these answers in Play Console. Recheck them if a later build adds a new SDK.

- Does the app collect or share user data? Yes
- Location: collected, not shared, optional, used for app functionality (map position, routing, Android Auto guidance). Precise location is used on device. Analytics stay at town level and do not store coordinates, except a failed route search may store start and end rounded to 0.01 degree.
- Personal info (email): collected only if the rider restores a subscription. Used for account management / subscription restore. Processed by Stripe on the website.
- Financial info: not collected by the Android app. Payment happens on golfcartmap.com through Stripe.
- Photos: optional map icon photo stays on the device.
- App activity: optional anonymous analytics (town, session, route started/completed). Honors opt-out. No advertising ID.
- Device or other IDs: anonymous install id for analytics. Not used for ads.
- Data is encrypted in transit: yes
- Users can request deletion: yes, email max@golfcartmap.com
- Account creation required: no

## Android Auto review instructions (NF-1 to NF-7)

1. Install the phone APK or internal-test AAB on a phone with Google Play services and Android Auto.
2. Grant location permission when the phone app asks.
3. Connect the phone to the Desktop Head Unit or a car. Open Golf Cart Maps from the car launcher.
4. NF-1 / NF-5: the car screen shows a map with OpenStreetMap tiles, green legal roads, red prohibited roads, and a location puck.
5. NF-6: from the car, use Search or Towns, pick a destination, then tap Go. A geo or google.navigation intent also opens a route preview.
6. NF-2 / NF-3: after Go, the car shows the next turn, remaining distance, and spoken guidance. Mute is on the action strip.
7. NF-4: leave the route. The app says Rerouting and draws a new legal route from the same web router the phone uses.
8. NF-7 / parked review: on Route preview or Home, tap Test drive. The puck follows the planned line so review can run without driving. Desktop Head Unit auto-drive also starts this simulation.
9. End stops guidance and returns to the map.

The car app does not reimplement road rules. It calls `window.GCMCarPlay` in the Capacitor WebView, including a headless WebView when the phone screen is off.

## Play Console follow-ups after Organization enrollment

These cannot be finished until the Play Console Organization account and app signing exist:

1. Create the app in Play Console with package `com.matchimus.golfcartmaps`.
2. Copy the Play App Signing SHA-256 certificate fingerprint.
3. Publish `https://golfcartmap.com/.well-known/assetlinks.json` with that fingerprint so Android App Links can open the phone app. Do not invent a fingerprint before Play signing is on.
4. Enroll in the Play External Content Links / user choice billing program if required for the $1/month browser checkout in the launch countries. Until then the app opens `https://golfcartmap.com/?upgrade=map` with `ACTION_VIEW`. The native hook is `GCMExternalLinks.openUpgrade`.
5. Upload the signed AAB to internal testing. Add the upload key and Play signing certs to any restricted API keys if Maps keys are added later. This build draws OpenStreetMap tiles and does not use a Google Maps key.
6. Complete the Android Auto declaration and attach the review notes above.
7. Store `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, and `ANDROID_KEY_PASSWORD` in GitHub Actions before a signed release build.

## Content rating notes

The app shows maps and routes. It does not include user chat, unrestricted web browsing, or sale of physical goods inside the Android app.
