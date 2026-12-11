# Modes, access, and data

## Standalone

- The site serves one catalog with one owner. Guests enter through the welcome screen, and administrators sign in with a six-digit OTP.
- The owner, database, and session settings are configurable. Catalog data and image files persist across restarts.

## SAS

- The root page lists public catalogs grouped by account category. A group can have an optional public title. Each catalog has its own URL.
- The SuperAdmin signs in at **/admin** with an OTP. They can create accounts, organize account categories, open delegated admin sessions, and reset a password using a fresh OTP.
- A catalog owner can use a password, an OTP, or both, depending on their account. Admin passwords must contain 8–256 characters when created, changed, or reset.
- In **Admin account → Security**, the owner verifies their current credential before changing the password or generating an OTP QR code. An update revokes their other sessions. A SuperAdmin password reset preserves the account’s OTP.
- SAS authenticator codes are single-use and sign-in attempts are rate-limited. Local credentials are documented separately. [Local demo](local-demo.md)
- Each catalog has isolated items, reservations, settings, and files. Guest, owner, and delegated sessions are bound to their catalog.

## Compatibility and persistence

- At startup, AyGift reads the optional repository-root `.env` file. Existing process environment variables take precedence. The file is excluded from Git.
- Upgrades preserve saved items, categories, reservations, images, credentials, and settings. New options use defaults compatible with previous behavior.
- Legacy sizes and palettes appear as profile blocks. Historical categories on the Gifts to avoid page retain their descriptions and examples.
- Draft data stays within the admin workflow until publication. Admin settings and the contents of a disabled Gifts to avoid page remain private.
- The repository guide documents configuration and backups. [Configuration and backups](../../../README.md#configuration)

## Acceptance checks

- Open an existing Standalone database and verify its items, images, reservations, and historical settings.
- Verify sign-in, credential updates, seven- and eight-character passwords, and isolation between two SAS catalogs.
