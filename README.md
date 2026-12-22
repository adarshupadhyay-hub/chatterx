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

### Social
- **Moments:** posts that expire after 24 hours, shared publicly or with friends
- **Moment Relay:** ask a question and let friends add to the story
- **Discover:** find people by name or Friend ID and send friend requests
- **Time Capsules:** notes, photos and voice messages that open on a chosen date
- **Orbit:** see the friends you chat with most, plus achievements

### Calls and app
- Voice and video calls (WebRTC)
- Dark and light themes
- Browser notifications while the app is open
- Can be added to your home screen

## Tech stack

| Part | Used for |
|---|---|
| HTML, CSS, JavaScript | The whole interface |
| Firebase Authentication | Email and password sign-in |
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

These values are visible to anyone using the app, so restrict the preset (file types and size) and never put an API secret here.

### 4. Run it

```bash
python3 -m http.server 8000
```

Open <http://localhost:8000>.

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
| `calls.js` | Voice and video calls |
| `media-config.js` | Cloudinary settings |
| `firestore.rules` | Database security rules |
| `sw.js` | Handles notification clicks |
| `manifest.webmanifest`, `icon.svg` | Home screen install |

## Known limitations

- Calls use STUN servers only, so they may fail on some mobile or office networks. A TURN server would fix this.
- In group calls, members connect to the caller but not to each other.
- Uploads are limited to 25 MB per file.
- There is no offline mode.
