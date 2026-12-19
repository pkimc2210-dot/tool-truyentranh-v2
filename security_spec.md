# Security Specification — Ngàn Năm Sông Nile Vẫn Chảy (Firestore)

## 1. Data Invariants
1. **Strict Admin Gate**: Only verified Google accounts in the bootstrapped admin allowlist (`pkimc2210@gmail.com`, `ngannamsongnilevanchay@gmail.com`) or listed in `/admins/{uid}` may create, edit, or delete comics, chapters, chapter contents, chapter grants, media assets, watermark settings, or Typesetter Studio pages.
2. **No Self-Escalation**: A reader creating or updating `/users/{uid}` can NEVER set `role: 'admin'`, modify another user's profile, or inject shadow fields.
3. **PII Isolation**: `/users/{uid}` and `/chapter_grants/{grantId}` contain reader Gmail addresses and are NEVER readable by other readers (`allow get/list` strictly enforces owner email/UID or `isAdmin()`).
4. **Protected Chapter Pages**: `/comics/{comicId}/chapter_contents/{chapterId}` is strictly denied to anonymous users and ungranted readers; access requires `isAdmin()` OR a verified user whose exact lowercase Gmail matches an existing `/chapter_grants/{comicId}__ch{chapterNumber}__{emailSlug}` document.
5. **Master Gate on Subcollections**: `/comics/{comicId}/chapters/{chapterId}` and `/media_assets/{assetId}/chunks/{chunkId}` check the parent document via `get()` so hidden comics and admin-only Studio media remain strictly inaccessible to readers.
6. **Temporal & Structural Integrity**: All timestamps (`createdAt`, `updatedAt`) are verified against `request.time`, all document IDs pass `isValidId`, all strings and lists have explicit `.size()` upper bounds, and all updates use `affectedKeys().hasOnly(...)` wrapped by `isValid[Entity](incoming())`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Self-Admin Escalation on User Create**: Reader creates `/users/{uid}` with `{ uid, email, name: "Hacker", role: "admin", createdAt, updatedAt }`.
2. **Role Tampering on User Update**: Reader updates `/users/{uid}` changing `role` from `'reader'` to `'admin'`.
3. **Shadow Field Injection**: Reader updates `/users/{uid}` adding ghost key `isVip: true`.
4. **PII Cross-Read**: Reader A calls `get('/users/readerB')` or `list('/users')`.
5. **Email Spoofing Attack**: Unverified account (`email_verified: false`) with email `pkimc2210@gmail.com` attempts to write `/comics/c1`.
6. **Unauthorized Chapter Content Read**: Signed-in reader without a matching `/chapter_grants/...` doc attempts `get('/comics/c1/chapter_contents/ch5')`.
7. **Grant Forgery**: Reader attempts to create `/chapter_grants/c1__ch5__hacker_gmail_com`.
8. **Hidden Comic Leak**: Non-admin attempts `get('/comics/secret')` or `get('/comics/secret/chapters/ch1')` where parent comic has `isHidden: true`.
9. **Studio Snooping**: Reader attempts `get('/studio_pages/page1')` or `get('/media_assets/studioAsset/chunks/0')` where parent media asset has `visibility: 'admin'`.
10. **Views Tampering / Value Poisoning**: Reader updates `/comics/c1` setting `views: 999999` (instead of `existing().views + 1`) or modifying `title`.
11. **Oversized Payload / Resource Exhaustion**: Malicious client attempts to write a 200KB string into `title` or a 1.5KB junk string as `{comicId}`.
12. **Client Timestamp Spoofing**: Admin or user attempts to create a document with a backdated `createdAt` not equal to `request.time`.
