# ChatterX

**Your people, your moments, your conversations.**

ChatterX is a social chat app that runs in the browser. It is built with plain HTML, CSS and JavaScript, with Firebase for accounts and data and Cloudinary for media. There is no build step.

## Features

### Chat
- One-to-one and group conversations
- Photos and videos
- Replies, reactions, message editing and saved messages
- Typing indicator, read ticks and online status
- Polls, shared lists, "mystery drops" and pulse messages
- Chat wallpapers and bubble styles
- Stickers: a free Basics pack and paid packs in the shop
- Swipe to reply, delete for everyone, search inside a chat and chat streaks

### Social
- **Moments:** posts that expire after 24 hours, shared publicly or with friends
- **Moment Relay:** ask a question and let friends add to the story
- **Discover:** find people by name or Friend ID and send friend requests
- **Time Capsules:** notes, photos and voice messages that open on a chosen date
- **Orbit:** see the friends you chat with most, plus achievements

### Calls and app
- One-to-one and group voice and video calls with a full-screen call page
- Mute, camera on or off, switch camera, speaker choice and screen sharing (where the device supports it)
- Ringing, "No answer" after 45 seconds, missed-call notes, and a small bar so you can keep chatting
- HD video (720p) when the camera and network allow it, with quality adjusted on slow connections
- Dark and light themes
- Animated background on each page: chat bubbles, paper planes, camera lights, radar, falling sand, northern lights and snow
- A pleasant sound for each button
- Browser notifications while the app is open
- Can be added to your home screen
- Works offline: the saved chat list and an offline banner show when the connection is lost

## Tech stack

| Part | Used for |
|---|---|
| HTML, CSS, JavaScript | The whole interface |
| Firebase Authentication | Email and password sign-in, Google sign-in |
| Cloud Firestore | Chats, profiles, posts and call signalling |
| Cloudinary | Photo, video and audio uploads |
| WebRTC | Voice and video calls |

## Getting started

### 1. Get the code

```bash
git clone https://github.com/adarshupadhyay-hub/chatterx.git
cd chatterx
```

### 2. Set up Firebase

1. Create a project in the [Firebase Console](https://console.firebase.google.com/).
2. Under **Authentication**, enable **Email/Password**.
3. Create a **Firestore Database**.
4. Add a web app, then replace `firebaseConfig` near the top of `app.js` with your values.
5. Copy all of `firestore.rules` into **Firestore Database > Rules** and publish. This replaces the existing rules. See [FIRESTORE-RULES.md](FIRESTORE-RULES.md).

If the browser console says a query requires an index, open the link it gives and create the index.

### 3. Set up Cloudinary

Create an **unsigned** upload preset, then edit `media-config.js`:

```js
window.CHATTERX_MEDIA_CONFIG = {
  cloudName: 'your-cloud-name',
  uploadPreset: 'your-unsigned-preset'
};
```

These values are visible to anyone using the app, so restrict the preset (file types) and never put an API secret here. Cloudinary upload presets do not have a file size setting; the app checks the file size before upload.

### 4. Run it

```bash
python3 -m http.server 8000
```

Open <http://localhost:8000>.

## Chatterbot (optional)

A round robot button opens Chatterbot, on a snowy night screen, for any question by typing or talking, with tap-to-ask starter buttons. Inside a chat, the robot button beside + opens tools: suggest a reply, translate, improve your message and summarise the chat. Turn on **“Hey chatbot”** in Profile to wake it by voice while the app is open. It uses the same `GROQ_API_KEY` as reply suggestions.

Questions go to `openai/gpt-oss-120b`; if that hits its free limit or fails, `openai/gpt-oss-20b` answers. The quick chat tools use the smaller model.

## AI reply suggestions (optional)

Tap the robot button beside the + button, then **Suggest a reply**, to get three suggested replies. Only then are the last 10 text messages of that chat sent to Groq. Nothing is sent automatically.

1. Create a free API key at [console.groq.com](https://console.groq.com/). In **Data Controls**, turn on **Zero Data Retention**.
2. In [Vercel](https://vercel.com/), import this GitHub repo as a new project.
3. Under **Settings > Environment Variables**, add `GROQ_API_KEY` with your key, then redeploy. Never put the key in the code.
4. If you use the app from the Vercel address, you are done. If it is hosted elsewhere, add this line to `media-config.js` with your Vercel address:

```js
window.CHATTERX_AI_URL = 'https://your-project.vercel.app/api/suggest';
```

You can also set `ALLOWED_ORIGIN` in Vercel to your app's address (for example `https://name.github.io`) so other websites cannot call it from a browser.

If you use your own Firebase project, also change `FIREBASE_WEB_KEY` in `api/suggest.js`, `api/chatbot.js` and `api/turn.js`.

Anyone who can sign up to your app can use your free Groq limit. When it runs out, the app asks them to try again shortly.

## Protecting the Firebase key

The Firebase web key in `app.js` is meant to be public; your Firestore rules protect the data. You can also limit the key to your own site: in [Google Cloud Credentials](https://console.cloud.google.com/apis/credentials), set **Application restrictions** to **Websites** and add your app's address and `https://YOUR-PROJECT.firebaseapp.com/*`. The server functions send `https://chatterx-nine.vercel.app/` as the referrer, so change that in `api/` if your address differs.

## Call relay (recommended)

Some mobile and office networks block direct connections. A free [Cloudflare TURN](https://developers.cloudflare.com/realtime/turn/) key relays those calls.

1. In the Cloudflare dashboard, create a TURN key.
2. In Vercel, under **Settings > Environment Variables**, add `CF_TURN_KEY_ID` and `CF_TURN_API_TOKEN`, then redeploy.
3. If the app is not served from Vercel, set `window.CHATTERX_TURN_URL` in `media-config.js` to `https://your-project.vercel.app/api/turn`.

## Error reports

Crashes are sent to [Sentry](https://sentry.io/) (errors only: no screen recording, no message contents). Settings are in `sentry-config.js`. In your own copy, replace the Sentry script address in `index.html`, or remove both Sentry script lines.

## Security setup

These settings are needed once. None of them put a secret in the code.

1. **AI and call limits (server key).** The AI and call-relay counters are kept in a server-only collection (`aiUsage`). Create a Firebase service account: Firebase Console > **Project settings** > **Service accounts** > **Generate new private key**. In Vercel > **Settings** > **Environment Variables**, add `FIREBASE_SERVICE_ACCOUNT` with the full JSON from that file (or add `FIREBASE_CLIENT_EMAIL` and `FIREBASE_PRIVATE_KEY`), then redeploy. Until this key is added, the AI tools and call relay answer "not set up yet". Client code can never write `aiUsage`.
2. **App Check (monitor mode first).** In the Google Cloud console > **Fraud Defense** (reCAPTCHA Enterprise), create a score-based **Web** key for `chatterx-nine.vercel.app`. In Firebase Console > **App Check** > **Apps**, register the web app with **Fraud Defense** and paste that key ID. Put the same public key ID in `app-check-config.js` as `window.CHATTERX_APPCHECK_KEY`. Keep App Check in **Monitor** mode first; switch to **Enforce** later for Authentication, Firestore and App Check. The key is public. The API functions (`api/chatbot.js`, `api/suggest.js`, `api/turn.js`) also require a valid App Check token in the `X-Firebase-AppCheck` header; they check it with Google's public keys, the same way the Firebase Admin SDK does. The app sends the token. A copied sign-in token alone is not enough.
3. **Cloudinary upload preset.** In Cloudinary > **Settings** > **Upload**, edit the unsigned preset `chatterx`: set signing mode to **Unsigned**, allowed formats to `jpg,jpeg,png,webp,gif,mp4,webm,mov,mp3,ogg,wav,m4a`, and disable **Allow arbitrary formats**. Cloudinary upload presets have no size setting. The app checks type and size: free accounts images 10 MB, video 25 MB, audio 10 MB; ChatterX Plus images 20 MB, video 50 MB, audio 20 MB.
4. **Firestore rules.** Publish `firestore.rules` in Firebase Console > **Firestore Database** > **Rules**. New accounts must verify their email before their first profile is saved; existing accounts keep working. Also set **Authentication > Settings > Password policy** to at least 8 characters if your project shows that option.
5. **Vercel headers.** `vercel.json` adds HSTS, nosniff, Referrer-Policy, X-Frame-Options and an enforced Content-Security-Policy. The policy allows only the scripts, styles, images and connections the app needs. The one inline JSON-LD script in `index.html` is allowed by a `sha256-...` hash in `script-src`; if you edit that JSON-LD block, make the hash again (or remove the hash line and the block). If a new feature loads files from a new website, add that website to the right list in `vercel.json`, or the browser will block it. To go back to report-only mode for testing, rename the header key to `Content-Security-Policy-Report-Only`.

## Firestore rules test

`tests/firestore-rules.cjs` checks `firestore.rules` on the Firestore emulator. It does not touch the live project. It needs Node.js, Java 25 or newer, and the Firebase CLI with two test packages:

    npm install -g firebase-tools
    npm install --no-save @firebase/rules-unit-testing firebase

Then run this from the project folder:

    firebase emulators:exec --only firestore --project demo-chatterx "node --test tests/firestore-rules.cjs"

The test needs 14 checks to pass: signed-out access, profiles, messages, blocked people, reports, friend requests, groups, calls, Moments, Plus limits, shop packs, capsules, whispers and Plus plans.

## ChatterX Plus and payments

ChatterX Plus costs ₹49 per month. It gives more AI (200 Chatterbot questions and 100 suggestion sets in 10 minutes, instead of 40 and 20), a Plus badge next to the name, bigger uploads (photos 20 MB, video 50 MB, audio 20 MB), longer Moments (1,000 characters instead of 500), hidden-name Moments (others see "Someone"), unlimited sealed Time Capsules (free accounts keep 5), four extra color themes (Ocean, Sunset, Forest and Rose), bigger groups (250 people instead of 100) and pinned chats that follow you to every device. The plan lives in the server-only `billing/{uid}` collection: the app can read its own plan, but it cannot write it. Publish the latest `firestore.rules` first; it checks the Plus flag for longer and hidden Moments and for groups over 100 people. The 5-capsule limit is checked in the app (Firestore rules cannot count documents). The hidden name only hides the name on screen: the Moment document still stores the author ID so the app can show and delete your own Moments.

Payments use Razorpay (UPI, cards, net banking and monthly auto-pay):

1. Create a Razorpay account and complete its business details.
2. In Razorpay > **Subscriptions** > **Plans**, create a monthly plan for ₹49 and copy its ID (`plan_...`).
3. In Vercel > **Settings** > **Environment Variables**, add `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` (Razorpay > **Account & Settings** > **API Keys**), `RAZORPAY_PLAN_ID` (the `plan_...` ID) and `RAZORPAY_WEBHOOK_SECRET` (a secret you choose). Redeploy.
4. In Razorpay > **Account & Settings** > **Webhooks**, add `https://chatterx-nine.vercel.app/api/razorpay-webhook`, use the same secret, and select the subscription events (`subscription.activated`, `subscription.charged`, `subscription.cancelled`, `subscription.halted`, `subscription.paused`, `subscription.completed`, `subscription.expired`) and the shop event `payment_link.paid`. The function checks the signature, asks Razorpay for the true state, then saves the plan or the pack.

Until the keys are added, the "Get Plus" button and the shop buttons say "Payments are not set up yet."

To test Plus without paying, open Firebase Console > **Firestore Database** > **Data**, create the collection `billing` and a document whose ID is the user's UID with fields `plan` (string) `plus` and `until` (timestamp) a future date. Then open `users/{uid}` and add field `plus` (boolean) `true`, so other people see the badge. Delete `until` to make a test plan that has no end date.

## Shop: sticker packs and themes

Open the shop from **Profile > Sticker and theme shop**. Each pack is a one-time payment with Razorpay (UPI, cards, net banking). The shop uses the same `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` as Plus. No plan ID is needed.

| Pack | Type | Price | What you get |
|---|---|---|---|
| Basics | Stickers | Free | 8 stickers for everyone |
| Desi | Stickers | ₹19 | 8 stickers |
| Love | Stickers | ₹19 | 8 stickers |
| Party | Stickers | ₹29 | 8 stickers |
| Neon | Themes | ₹29 | Neon, Cyber and Candy themes |
| Earth | Themes | ₹19 | Chai, Mint and Sand themes |

Open the sticker picker from the **+** menu in a chat. Tap a locked pack to buy it. Stickers are emoji pictures with a short caption, saved as a small sticker code on the message (no image upload).

The server (`api/shop.js`) creates a Razorpay Payment Link and uses `api/_shop.js` for the price list. When the person comes back, the app calls `/api/shop` with `confirm`, and the server asks Razorpay if the link is paid before it saves the pack. The webhook (`payment_link.paid`) does the same if the person closes the page too early. Packs are saved in `purchases/{uid}/items/{packId}`, a server-only collection: the app can read its own packs but cannot write them. Firestore rules check the pack for paid sticker messages and for extra theme skins.

To test a pack without paying, open Firebase Console > **Firestore Database** > **Data** and create `purchases/{uid}/items/desi` (or another pack ID) with fields `productId` (string), `type` (`stickers` or `themes`), `amount` (number, in paise), `paymentId` (string) and `createdAt` (timestamp). Reload the app.

## Deploying

Upload the files to any static host, such as GitHub Pages or Vercel. Use HTTPS, which the camera, microphone and notifications need. Add your domain under **Firebase Authentication > Settings > Authorized domains**.

## Project structure

| File | Contents |
|---|---|
| `index.html` | Page layout and icons |
| `chatterx.css` | All styles |
| `app.js` | Sign-in, profiles, chats, messages, friends |
| `social.js` | Moments, Discover, Orbit |
| `features.js` | Typing, ticks, reactions, polls, lists, themes, achievements |
| `capsule.js` | Time Capsules |
| `calls.js`, `api/turn.js` | Voice and video calls, call relay |
| `suggest.js`, `api/suggest.js` | AI reply suggestions |
| `chatbot.js`, `api/chatbot.js` | Chatterbot |
| `api/billing.js`, `api/razorpay-webhook.js`, `api/_billing.js` | ChatterX Plus plans and Razorpay payments |
| `api/shop.js`, `api/_shop.js` | Shop packs (stickers and themes) and Razorpay Payment Links |
| `scenes.js`, `scenes.css` | Animated backgrounds |
| `sounds.js` | Button sounds |
| `extras.js`, `polish.css` | Swipe reply, chat search, streaks, install, visual polish |
| `media-config.js` | Cloudinary settings |
| `tests/` | Automated tests (`node --test tests/*.test.js`) |
| `tests/firestore-rules.cjs` | Firestore rules test (needs the emulator, see above) |
| `firestore.rules` | Database security rules |
| `firebase.json` | Firebase CLI settings (rules file and emulator port) |
| `sw.js` | Offline app shell and notification clicks |
| `manifest.webmanifest`, `icon.svg` | Home screen install |
| `privacy.html` | Privacy policy and security report page |
| `vercel.json` | Security headers for Vercel |
| `app-check-config.js` | Public reCAPTCHA Enterprise (Fraud Defense) key for App Check |

## Known limitations

- Without the call relay, calls may fail on some mobile or office networks.
- Calls only ring while ChatterX is open.
- Phone browsers cannot share the screen, and only some let you switch the speaker.
- Group calls connect every member directly, so large groups need a fast connection.
- Uploads are limited by file type: images must be JPG, PNG, WebP or GIF, video MP4, WebM or MOV, and audio voice notes. Free accounts: images 10 MB, video 25 MB, audio 10 MB. ChatterX Plus: images 20 MB, video 50 MB, audio 20 MB. These sizes are checked in the app; Cloudinary upload presets have no per-preset size limit.
- Offline, ChatterX opens from the saved copy on your device and shows your saved chat list. You cannot open chats or send messages until you are back online.
