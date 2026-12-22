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

## One-time index
If the browser console says "The query requires an index" with a link, open it and press Create index.
