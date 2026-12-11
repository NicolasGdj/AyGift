# Production architecture and security

## Application structure

- The Node.js entry point configures shared HTTP policy and selects Standalone or SAS. Each mode mounts its own page and catalog routes. The routes use catalog services and catalog-scoped database models.
- Keep browser behavior in JavaScript modules, layout in stylesheets, and view markup in HTML. The server composes the catalog shell, guest view, admin views, and reusable components from trusted templates. It compiles those templates at startup and serves render modules with Vue's runtime.
- Serve an explicit set of browser assets and catalog image routes. Keep source templates, databases, keys, prompts, and environment files outside the browser asset routes. Serve legacy Standalone photos through the image route.

## Authentication and authorization

- Every protected operation checks a server-issued session. SAS sessions identify a role and, for catalog operations, an immutable catalog ID and the current credential version. Guest sessions authorize the reservation flow. [Reservations](reservations.md)
- The browser receives administrator sessions in host-only `HttpOnly`, `SameSite=Strict` cookies. Network-facing sign-in requires HTTPS for those cookies. Each authenticated browser request selects a session with a same-origin header. WebSocket connections for Agent verify the same catalog session as the request that opened its draft.
- Owner tokens and cookies expire seven days after issuance in Standalone and SAS. SAS issues a fresh owner session when the owner updates their credentials.
- SAS owner and delegated sessions are distinct. A catalog owner can administer their own catalog and update their credentials. A SuperAdmin can open a delegated session for any catalog and can reset an owner's password using their own fresh OTP. SuperAdmin sessions expire after one hour. Delegated sessions allow catalog administration and expire within one hour or when the issuing SuperAdmin session expires, whichever is earlier.
- Credential changes invalidate existing SAS catalog admin sessions and Agent connections. Signing out clears the applicable browser session cookie and closes its Agent connection.
- Sign-in attempts are rate-limited. Real authenticator codes are single-use across concurrent requests and server restarts. Fixed development and setup codes follow the local access rules. [Local demo](local-demo.md)

## Browser and API boundaries

- Guest responses contain published catalog content. Keep admin settings, hidden gift preferences, agent drafts, credentials, signing keys, and internal errors on the server or within their authorized workflows. Reservation details follow the guest identification rules.
- Live reservation subscriptions require a valid guest token for the current catalog. The subscription emits only invalidation signals. [Live reservation updates](live-reservations.md)
- Apply a Content Security Policy that permits same-origin scripts and styles and supports remote HTTP and HTTPS photos. Catalog item links must use HTTP or HTTPS. Historical product links that fail validation are hidden from the guest response.
- Validate writable item and category fields and bound list pagination to 200 items per request. Category and item deletions commit their reservation changes in the same transaction. Each JSON import entry commits independently, together with any category created for that entry.
- Prevent caching of API responses. Report internal failures with a generic client response and record diagnostic context in server logs without database statement parameters.

## Acceptance checks

- In Standalone and SAS, sign in, reload, and sign out. Verify that the owner cookie and its token both expire after seven days, including after a SAS owner credential update. Verify that admin session cookies are inaccessible to browser JavaScript and that API responses do not include browser session tokens. On HTTPS, verify the `Secure` cookie attribute and HSTS.
- With two SAS catalogs, check that an owner can administer only their own catalog. Check that the SuperAdmin can open a delegated session for each catalog and that a delegated session cannot change owner credentials. Rotate the owner's credentials and verify the previous session and live Agent connection expire.
- Check that guests cannot access admin settings or Agent drafts. Verify that draft preview and publication remain distinct. Request the catalog shell and confirm that the browser runs with the production Content Security Policy.
- On a narrow phone, exercise sign-in, guest browsing, item editing, page preview, and publication. Open an existing catalog and verify photos, settings, and reservations. Import a mix of valid and invalid entries and verify that failed entries leave no new categories.
