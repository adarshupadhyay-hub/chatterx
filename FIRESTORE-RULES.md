# Firestore rules to add (copy into your existing rules, inside `match /databases/{database}/documents { ... }`)

I could not see your current rules, so these are the pieces the new features need. Merge them with what you
already have (keep your existing `users`, `chats`, `friendRequests`, `capsules`, `presence` rules).

```
// Orbit: each person's private screen-time / message stats about their friends
match /users/{uid}/orbit/{friendId} {
  allow read, write: if request.auth != null && request.auth.uid == uid;
}

// Moments (public moments are readable by everyone signed in; others by the author and their friends)
match /moments/{id} {
  allow read: if request.auth != null && (
    resource.data.authorId == request.auth.uid ||
    resource.data.isPublic == true ||
    exists(/databases/$(database)/documents/users/$(request.auth.uid)/friends/$(resource.data.authorId))
  );
  allow create: if request.auth != null && request.resource.data.authorId == request.auth.uid;
  allow update, delete: if request.auth != null && resource.data.authorId == request.auth.uid;

  match /likes/{uid} {
    allow read: if request.auth != null;
    allow create, delete: if request.auth != null && request.auth.uid == uid;
  }
  match /comments/{commentId} {
    allow read: if request.auth != null;
    allow create: if request.auth != null && request.resource.data.authorId == request.auth.uid;
  }
  match /relayEntries/{uid} {
    allow read: if request.auth != null;
    allow write: if request.auth != null && request.auth.uid == uid;
  }
}
```

Also check your `users/{uid}` rule lets the owner update the field **`photoURL`** (profile photo), and lets
signed-in users read profiles where `isPublic == true`.

## One-time index for Discover
The first time Discover loads public Moments, the browser console may show "The query requires an index" with a
link. Open that link and press **Create index** (takes ~1 minute). Until then the app falls back to a simpler query.
