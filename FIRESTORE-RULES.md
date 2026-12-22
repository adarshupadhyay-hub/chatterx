# Firestore rules to add

Copy these into your existing rules, inside `match /databases/{database}/documents { ... }`.
I could not see your current rules, so merge these with what you already have
(keep your existing `users`, `chats`, `friendRequests`, `capsules`, `presence` rules).
Multiple `allow` rules for the same action are OR-ed together, so adding these blocks will not break existing ones.

```
// ---- Orbit: private per-user stats about friends ----
match /users/{uid}/orbit/{friendId} {
  allow read, write: if request.auth != null && request.auth.uid == uid;
}

// ---- Typing indicator + read ticks (NEW) ----
match /chats/{chatId}/meta/{uid} {
  allow read: if request.auth != null
    && request.auth.uid in get(/databases/$(database)/documents/chats/$(chatId)).data.participants;
  allow write: if request.auth != null && request.auth.uid == uid
    && request.auth.uid in get(/databases/$(database)/documents/chats/$(chatId)).data.participants;
}

// ---- Reactions, poll votes, shared-list edits (NEW) ----
// Any chat member may change ONLY these three fields on a message.
match /chats/{chatId}/messages/{messageId} {
  allow update: if request.auth != null
    && request.auth.uid in get(/databases/$(database)/documents/chats/$(chatId)).data.participants
    && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['reactions', 'votes', 'items']);
}

// ---- Moments ----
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

Also check:
- `users/{uid}` lets the owner update **`photoURL`** and lets signed-in users read profiles with `isPublic == true`.
- If your existing message **create** rule lists allowed fields, add `messageKind`, `pollQuestion`, `pollOptions`, `votes`,
  `todoTitle`, `items`, `reactions`.

## One-time index for Discover
If the browser console shows "The query requires an index" with a link, open it and press **Create index**.
