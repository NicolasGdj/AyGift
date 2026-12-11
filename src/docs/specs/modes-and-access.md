# Modes, access, and data

## Standalone

- The site serves one catalog with one owner. Guests enter through the welcome screen, and administrators sign in with a six-digit, single-use OTP.
- The owner, database, and session settings are configurable. Catalog data and image files persist across restarts.

## SAS

- The root page lists public catalogs grouped by account category. Each catalog has its own URL. The SuperAdmin controls the directory's title, group presentation, and order. [SAS catalog directory](sas-directory.md)
- The SuperAdmin signs in at **/admin** with an OTP. They can create accounts, organize account categories, open delegated admin sessions, and reset a password using a fresh OTP.
- The SuperAdmin can create a new account from a ZIP containing a Standalone catalog. [Standalone catalog import](standalone-import.md)
- The SuperAdmin can permanently delete a catalog account after two confirmations. [SAS account deletion](sas-account-deletion.md)
- A catalog owner can use a password, an OTP, or both, depending on their account. Admin passwords must contain 8–256 characters when created, changed, or reset.
- In **Security**, the owner verifies their current credential before changing the password or generating an OTP QR code. An update revokes their other sessions. A delegated session offers a return to the owner's sign-in screen. A SuperAdmin password reset preserves the account’s OTP.
- SAS authenticator codes are single-use and sign-in attempts are rate-limited. Local credentials are documented separately. [Local demo](local-demo.md)
- Each catalog has isolated items, reservations, settings, and files. Guest, owner, and delegated sessions are bound to their catalog.
- Without a SAS signing key, the server listens on the loopback interface for local setup. Public deployments use a persistent signing key and an authenticator secret.

## Compatibility and persistence

- In both modes, a catalog owner's browser stays signed in for seven days after sign-in. Signing out clears that browser's session immediately.
- At startup, AyGift reads the optional repository-root `.env` file. Existing process environment variables take precedence. The file is excluded from Git.
- Upgrades preserve saved items, categories, reservations, images, credentials, and settings. New options use defaults compatible with previous behavior.
- Legacy sizes and palettes appear as profile blocks. Historical categories on the Gifts to avoid page retain their descriptions and examples.
- Draft data stays within the admin workflow until publication. Admin settings and the contents of a disabled Profile or Gifts to avoid page remain private.
- After upgrading from browser-stored tokens, administrators sign in once to establish a new browser session. The underlying catalog data and credentials are preserved. [Production architecture and security](production-and-security.md)
- The repository guide documents configuration and backups. [Configuration and backups](../../../README.md#configuration)

## Acceptance checks

- Open an existing Standalone database and verify its items, images, reservations, and historical settings.
- Verify sign-in, credential updates, seven- and eight-character passwords, and isolation between two SAS catalogs.
- In Standalone and SAS, sign in as the catalog owner, reopen the browser, and verify that the admin view resumes. Sign out and reopen the catalog to check that it returns to the welcome screen.
