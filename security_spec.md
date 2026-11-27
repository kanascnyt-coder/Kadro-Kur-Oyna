# KadroKur Security Specification

## 1. Data Invariants
1. User private records (`/users/{uid}`) store email and role; only the owner (`request.auth.uid == uid`) or a verified admin may read them. Users cannot self-assign `role: 'admin'`.
2. Admin privileges are verified strictly via `/admins/{uid}` existence or the bootstrapped verified email (`drappe34@gmail.com` with `email_verified == true`), never client-side variables.
3. Match rooms (`/rooms/{roomId}`) enforce `ownerUid == request.auth.uid` on creation and preserve `ownerUid` and `createdAt` as immutable fields on update.
4. Room chat messages (`/rooms/{roomId}/messages/{msgId}`) require the parent room document to exist and enforce `uid == request.auth.uid` and `text.size() <= 300`.
5. Tournaments (`/tournaments/{tournamentId}`) lock once `status == 'completed'` so non-admins cannot alter finalized championship standings.
6. Contact messages (`/contactMessages/{msgId}`) require verified sign-in, strict message bounds (10–1500 chars), and atomic 60-second cooldown enforcement via `/contactRateLimits/{uid}` (`getAfter`).
7. All `createdAt` / `updatedAt` timestamps must match `request.time`.

## 2. Dirty Dozen Attack Payloads (All Expected: PERMISSION_DENIED)
1. **Self-Admin Escalation**: Creating `/users/attacker` with `{ role: "admin" }`.
2. **PII Scraping**: Reading `/users/victimUid` as another signed-in user.
3. **Unverified Write**: Creating a room with `email_verified: false`.
4. **Shadow Field Injection**: Creating `/rooms/r1` with `{ ..., isVerified: true }`.
5. **Owner Hijack**: Updating `/rooms/r1` to change `ownerUid` to attacker UID.
6. **ID Poisoning**: Creating `/rooms/` with an invalid 200-character ID containing `$` or spaces.
7. **Orphan Room Message**: Writing to `/rooms/nonexistent_room/messages/m1`.
8. **Chat Impersonation**: Creating `/generalChat/m1` with `uid: "otherUser"`.
9. **Chat Flood / Payload Exhaustion**: Creating `/generalChat/m1` with a 2,000-character `text`.
10. **Completed Tournament Tampering**: Updating `matches` on a tournament with `status: "completed"` as non-admin.
11. **Contact Spam Bypass**: Writing `/contactMessages/c1` without atomically updating `/contactRateLimits/{uid}` or within 60 seconds.
12. **Announcement Defacement**: Writing `/announcements/current` as a non-admin user.
