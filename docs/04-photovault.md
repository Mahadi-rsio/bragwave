# 04 • PhotoVault runtime contract

This is the archived runtime design. Photo Upload has been retired from the current Studio catalog.

Run PhotoVault as a single Next.js App Router app. Generate `POST /api/photos/upload` as a native Route Handler in the Node.js runtime. Reuse compatible auth or mount Better Auth at `/api/auth/[...all]` through a Next.js Route Handler. Check for route collisions and test real browser sessions on the same origin. The app must build and run with Studio stopped and removed. Hono, Cloudflare Workers and a reverse proxy are deferred.

## One request end to end

1. Configure Better Auth email/password locally with a disposable PostgreSQL database. Mount its handler on the auth prefix and resolve sessions from the original request headers. Use a test user, verify sign-in, sign-out and session expiry. Validate origins for cookie-authenticated writes and preserve protections required by the pinned auth release.
2. The client submits FormData with file under the exact key file. Let the browser set the boundary. Use same-origin credentials. Check HTTP status and decode the response against the shared public contract.
3. Apply a request size bound before expensive parsing, including a bounded allowance for multipart overhead. Enforce the byte limit on actual file contents. Reject missing, multiple, unsupported or malformed files. Check content using a Node.js-compatible image parser with dimension limits. Never trust a filename, MIME header or browser accept filter.
4. Generate an opaque ID and private object key on the server. Persist photos(id, owner_id, object_key, size_bytes, content_type, created_at), unique key and an owner/time index. Auth tables use the migration appropriate for the pinned version. Verify ownership before every read or delete.
5. Return 201 with Photo = { id: string, size: number, contentType: string, createdAt: string }. Time is ISO UTC. No bucket credentials or permanent public URL. A separate authenticated read endpoint can stream content.
6. For failures return { error: { code, message, requestId } }. Map invalid input to 400, unauthenticated to 401, quota to 403, size to 413, unsupported type to 415, rate limit to 429 and transient storage failures to 503. Return sanitized diagnostics. Trace durations by node without file contents, tokens or raw provider errors.

## Follow-up workflows

- Daily quota is distinct from rate limiting. Free users receive ten uploads per UTC day. Atomically reserve a slot in PostgreSQL before writing to storage. Use an owner-scoped idempotency key, pending state and replay-safe finalization. If the DB write fails, compensate by deleting orphaned objects and releasing reserved quota. Retry failed cleanup from a durable record. Test crashes between steps. Never assume a transaction spans object storage and PostgreSQL.
- Checkout accepts a server-allowlisted plan. Derive prices and user identity on the server. Verify payment webhooks on raw bytes with the provider library before recording unique event IDs. Reconcile late events. Never upgrade from a browser redirect.
- Registration and subscription changes write an outbox event alongside application state. A queue consumer sends mail with bounded retries and deduplication. Use a local mail sink first. Email failure must not roll back an accepted upload.
- Add read-only agent context queries for blueprint, contract, source, dependencies and sanitized traces. Check source hashes before claiming a map is current. Route any later agent edits through the same plan and conflict checks as GUI edits.
