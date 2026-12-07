# API Contracts

Interactive OpenAPI / Swagger documentation is exposed at `GET /docs`.

## System
- `GET /` — API root status and metadata.
- `GET /health` — Health check (`{"status": "ok", "message": "API is running"}`).

## Authentication, Sessions & Password OTP (`/api/auth`)
- `POST /api/auth/signup` — Create an active account without signup OTP.
- `POST /api/auth/login` — OAuth2 password login returning an HS256 JWT bearer token (`30`-minute expiry).
- `GET /api/auth/me` — Return the authenticated user.
- `POST /api/auth/sessions/revoke-all` — Increment `token_version` to invalidate prior tokens and return a fresh JWT.
- `POST /api/auth/password/forgot/request` — Request a 6-digit password-reset OTP (requires Resend or MSG91).
- `POST /api/auth/password/forgot/verify` — Verify forgot-password OTP and return a short-lived `action_token`.
- `POST /api/auth/password/forgot/reset` — Reset password using a verified `action_token`.
- `POST /api/auth/password/change/request` — Request a 6-digit password-change OTP for the logged-in user.
- `POST /api/auth/password/change/verify` — Verify change-password OTP and return a short-lived `action_token`.
- `POST /api/auth/password/change/confirm` — Update password, increment `token_version`, and return a fresh JWT.

## Profile & Preferences (`/api/profile`)
- `GET /api/profile` — Fetch profile details, avatar status, and notification preferences.
- `PATCH /api/profile` — Update full name and optional phone number.
- `PATCH /api/profile/notifications` — Update notification preference flags.
- `POST /api/profile/avatar` — Upload a PNG/JPEG/WebP avatar image (up to `2 MB`).
- `GET /api/profile/avatar` — Retrieve the authenticated user's avatar image.
- `DELETE /api/profile/avatar` — Remove the user's avatar image.

## Documents, Queries, Conversations & Analytics (`/api`)
- `POST /api/upload` — Multipart upload (`.pdf`, `.docx`, `.txt`, `.md`, `.csv`); SHA-256 deduplication, parsing, chunking, Cloudflare embeddings, and FAISS indexing.
- `GET /api/documents` — List uploaded documents belonging to the authenticated user.
- `GET /api/documents/{document_id}` — Return chunk count and metadata for an owned document.
- `DELETE /api/documents/{document_id}` — Delete document, processed text, fingerprint record, and FAISS vectors.
- `POST /api/query` — JSON body: `{"question": "...", "conversation_id": null, "document_id": null}`; runs the 6-agent RAG/pandas orchestrator.
- `GET /api/conversations` — List conversations owned by the current user.
- `POST /api/conversations` — Create a new named conversation workspace.
- `PATCH /api/conversations/{conversation_id}` — Rename a conversation.
- `POST /api/conversations/{conversation_id}/clear` — Clear messages from a conversation.
- `DELETE /api/conversations/{conversation_id}` — Delete a conversation and its messages.
- `GET /api/history/{conversation_id}` — Retrieve persisted messages for a conversation.
- `GET /api/analytics/summary` — Per-user counts for queries, conversations, documents, and CSV datasets.
- `POST /api/feedback` — JSON body with `query_id`, `rating` (`1`–`5`), and optional `comment` (currently stateless acknowledgment).

## WhatsApp Integration (`/api/whatsapp`)
- `GET /api/whatsapp/status` — Linking status, masked phone, active code expiry, and failed/pending message summaries.
- `POST /api/whatsapp/link-code` — Generate an 8-digit single-use linking code.
- `DELETE /api/whatsapp/link` — Unlink the current user's WhatsApp number.
- `POST /api/whatsapp/retry/{message_id}` — Reset retry eligibility and queue a manual retry for an owned failed message.
- `DELETE /api/whatsapp/retry/{message_id}` — Dismiss a non-processing failed delivery record.
- `GET /api/whatsapp/webhook` — Meta webhook verification handshake.
- `POST /api/whatsapp/webhook` — Signed Meta webhook receiver for WhatsApp text, document, and audio messages.
