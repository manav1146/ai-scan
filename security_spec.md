# Security Specification — Smart College ID Finder

## 1. Data Invariants
1. **Default Deny**: Every collection path is denied by default via `match /{document=**} { allow read, write: if false; }`.
2. **Verified Identity**: All authenticated mutations require `request.auth != null && request.auth.token.email_verified == true`.
3. **Role Authority**: Admin privileges are verified strictly against the bootstrapped admin email (`solankimanavp@gmail.com` with `email_verified == true`) or a document in `/admins/{uid}` — never from client claims or user-editable profile fields.
4. **No Self-Assigned Roles**: On `/users/{uid}` creation, non-admins can only create `role: "staff"` with `isActive: true` (matching their own `uid` and `email`), and can never modify `role` or `isActive`.
5. **Master Student Integrity**: Only verified Admins can create, update, or delete `/students/{enrollmentNumber}` and `/departments/{departmentId}`.
6. **Parent Existence**: Every student record must reference an existing `/departments/{departmentId}` document on create.
7. **Server Timestamps**: All `createdAt` and `updatedAt` fields must equal `request.time`. `createdAt` and `createdBy` / `enrollmentNumber` are immutable on update.
8. **PII Isolation & Query Enforcement**: Only active authorized staff or admins can read students. `identification_logs` list queries require either `isAdmin()` or `resource.data.searchedBy == request.auth.uid`.
9. **Append-Only Audit Logs**: `audit_logs` cannot be modified or deleted by clients; only created by verified admins with `actorUid == request.auth.uid`.
10. **Strict Key Allowlists & Size Bounds**: Every `isValid*` helper checks `hasAll` / `hasOnly`, string types with `.size()` limits, enum values, and ID regexes `^[a-zA-Z0-9_\\-]+$`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Privilege Escalation (User)**: Staff creates `/users/staff1` with `role: "admin"` -> DENIED.
2. **Role Tampering Update**: Staff updates `/users/staff1` changing `role` from `"staff"` to `"admin"` -> DENIED.
3. **Email Spoof**: Unverified account with `email: "solankimanavp@gmail.com"` and `email_verified: false` attempts admin write -> DENIED.
4. **Shadow Field Injection**: Admin creates `/students/CS001` with extra ghost field `isVerified: true` -> DENIED.
5. **Orphan Department Student**: Admin creates `/students/CS001` with `departmentId: "nonexistent"` -> DENIED.
6. **Staff Database Write**: Staff attempts to create/update/delete `/students/CS001` -> DENIED.
7. **Client Timestamp Forgery**: Admin creates `/departments/CS` with backdated `createdAt` != `request.time` -> DENIED.
8. **ID Poisoning**: Admin creates `/departments/` with 200-char ID or invalid symbols `../../bad` -> DENIED.
9. **Value Poisoning**: Admin updates `/students/CS001` setting `status: 12345` or 2000-char `fullName` -> DENIED.
10. **Cross-User Log Scraping**: Staff tries to list `/identification_logs` without scoping `searchedBy == request.auth.uid` -> DENIED.
11. **Log Forgery**: Staff creates `/identification_logs/log1` with `searchedBy: "someone-else"` -> DENIED.
12. **Audit Log Deletion**: Admin attempts to delete or overwrite `/audit_logs/a1` -> DENIED.
