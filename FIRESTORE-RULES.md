# Firestore rules

Open `firestore.rules`, copy ALL of it, and paste it over your rules in
Firebase Console -> Firestore Database -> Rules, then press **Publish**.
It replaces your current rules and keeps everything you had.

## What I changed (marked NEW or FIX inside the file)
FIX  Messages and Moments: the app sends empty `mediaUrl`/`mediaType` ('') for text-only posts, which the old rule rejected.
FIX  Messages: allowed the fields the app really sends (from, time, messageKind, pulsePattern, openedBy...).
FIX  Moments: allowed `authorName` and `authorPhoto`; split read into `get` (keeps the 24h check) and `list`
     (works for the queries the app runs, so friends' and public Moments load).
NEW  Reactions, poll votes, shared-list edits, opening mystery drops (members may only change their own entry).
NEW  `chats/{id}/meta/{uid}` for the typing dots and seen ticks.
NEW  Friend requests: a sender can re-send a request that was declined.
NEW  Orbit stats: values must be plain numbers.

## Block, report and groups
NEW  `users/{uid}/blocked/{other}`: blocked people cannot send messages, friend requests or one-to-one calls to each other.
NEW  `reports`: anyone signed in can file one; read them in Firebase Console -> Firestore Database -> Data.
NEW  `billing/{uid}`: ChatterX Plus plan. A person can read only their own plan; only the server can write it.
     `users/{uid}.plus` is the public Plus badge. The app cannot change it; the payment server sets it.
     Longer Moments, hidden-name Moments, groups over 100 people and the four Plus themes check the Plus flag.
NEW  `purchases/{uid}/items/{pack}`: shop packs (sticker packs and theme packs). A person can read only their own
     packs; only the payment server can write them. Paid sticker messages and extra theme skins need the pack.
NEW  Groups: an admin can add only their own friends, one per write.
NEW  An account whose `users` document was deleted can no longer write messages, requests, chats, calls or Moments.

## Removing an account
1. Firestore Database -> Data -> `users` -> delete that person's document.
   Leave their `friendIds` entry: the app uses it to know the account was removed.
2. To stop them signing in at all: Authentication -> Users -> ... -> Disable account.

## One-time index
If the browser console says "The query requires an index" with a link, open it and press Create index.
