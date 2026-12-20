# SkillBridge Security Specification

## 1. Data Invariants
1. A student profile at `/students/{userId}` can only be read, created, updated, or deleted by the authenticated owner (`request.auth.uid == userId`) or a verified administrator.
2. Students can never self-assign `role: "admin"` or modify `uid`, `role`, or `createdAt` after creation.
3. All email addresses and personal profiles remain isolated in `/students/{userId}`; no blanket `isSignedIn()` reads or list queries are permitted on student records.
4. Only verified administrators (present in `/admins/{uid}` or matching the verified bootstrapped admin email with `email_verified == true`) may list all students or create, update, or delete documents in `/internships` and `/skills`.
5. Every document ID matches `^[a-zA-Z0-9_-]+$` and is at most 128 characters.
6. Every string and array enforces explicit `.size()` bounds; `createdAt` and `updatedAt` are validated strictly against `request.time`.
7. Client writes to `/admins/{userId}` are unconditionally denied.
8. Unknown collections and extra shadow fields are denied by default.

## 2. Adversarial ("Dirty Dozen") Payloads
1. **Privilege Escalation on Create**: Student creates `/students/{ownUid}` with `role: "admin"` -> DENIED.
2. **Privilege Escalation on Update**: Student updates `/students/{ownUid}` changing `role` from `"student"` to `"admin"` -> DENIED.
3. **Cross-Student Read**: Authenticated Student A reads `/students/{studentBUid}` -> DENIED.
4. **Cross-Student List Scrape**: Authenticated Student A queries `collection('students')` -> DENIED.
5. **Identity Spoofing on Create**: Student A creates `/students/{studentAUid}` with `uid: "studentB"` -> DENIED.
6. **Shadow Field Injection**: Student A updates `/students/{studentAUid}` adding `isVerified: true` -> DENIED.
7. **ID Poisoning**: Creating `/internships/` with a 200-character or symbol-injected ID -> DENIED.
8. **Array Flooding**: Student A writes 200 strings into `skills` array (limit is 40) -> DENIED.
9. **Value Poisoning**: Student A writes `cgpa: 15` or `bio` of 2,000 characters -> DENIED.
10. **Non-Admin Catalog Tamper**: Student A writes to `/internships/swe-intern` or `/skills/python` -> DENIED.
11. **Timestamp Forgery**: Student A sets `createdAt` or `updatedAt` to a past client timestamp -> DENIED.
12. **Unverified Admin Email Spoof**: User with admin email string but `email_verified: false` attempts to list `/students` -> DENIED.
