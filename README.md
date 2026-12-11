# AyGift

AyGift is a self-hosted gift list application with a guest catalog, reservations, and an administration interface for managing items, categories, and page settings.

See the [product specifications](src/docs/specs/README.md) for user journeys, feature requirements, and acceptance criteria.

| Mode | Who it serves | Where to go |
| --- | --- | --- |
| **Standalone** (default) | One list with a configured owner | Open `/` for the gift list and owner sign-in. |
| **SAS** | Multiple accounts, each with a separate list and SQLite database | Browse catalogs at `/` or share a catalog URL such as `/kevin`. Manage accounts from `/admin`. |

## Quick start

Use Node.js 22 or later. From the repository root, install the dependencies, set up the owner’s one-time password (OTP), and start AyGift in Standalone mode.

```sh
cd src
npm ci
node manage-2fa.js
npm start
```

Scan the QR code with an authenticator app, then open `http://localhost:3000`. Use the current code to sign in as the owner. The setup command creates `.2fa-secret.json` on first run and reuses the saved secret on subsequent runs.

### Development demo

From `src`, run `npm ci` once and then `npm run dev`. Open `http://127.0.0.1:3000` and use **000000** to sign in as administrator. As a guest, enter **Camille Martin** to see a reservation already made under that name.

The demo includes a Top 3, recent gifts, category carousels, the roulette, purchased items, reservations, and examples on the profile and gift preferences pages. Demo edits persist in `src/data/demo/` across restarts. Set `DATABASE_PATH` explicitly to work with a different Standalone database.

With `APP_MODE=sas` and no `SAS_DATA_DIR` or `SAS_JWT_SECRET`, the development demo opens at `/demo`. Its owner password is **00000000**. The local SuperAdmin code at `/admin` is **000000**.

### Try SAS locally

From `src`, start AyGift with `APP_MODE=sas` and leave `SAS_JWT_SECRET` unset.

```sh
APP_MODE=sas npm start
```

In PowerShell, run `$env:APP_MODE = 'sas'` before `npm start`.

Open `http://localhost:3000/admin` and enter `000000`. This setup code works on direct localhost connections, both at `/admin` and on individual catalog pages. AyGift generates a temporary session signing key for each launch. Restarting signs everyone out and preserves saved accounts and catalogs.

## Configuration

For local use, add settings to `.env` at the repository root. AyGift reads it at startup, including when launched from `src`. Environment variables already set on the process take precedence. Restart AyGift after editing `.env`.

Set `OPEN_AI` in `.env` to enable the Agent. For containers, pass settings as environment variables. Relative data paths resolve from the working directory.

The `npm run dev` terminal shows request and response details for requests made directly from localhost. Sensitive values and encrypted reasoning are masked. Other requests log usage and status without their payloads.

The Agent accepts 100 requests per catalog per UTC day and 300 per server per UTC day. Store the generated `agent-usage.sqlite` with the Standalone database directory or the SAS data directory to retain quotas across restarts. These limits apply to AyGift's own API usage.

### General and Standalone

| Variable | Default | Description |
| --- | --- | --- |
| `APP_MODE` | `standalone` | Select `standalone` or `sas`. |
| `PORT` | `3000` | HTTP port. |
| `OWNER` | `Owner` | Default display name for the Standalone owner. |
| `DATABASE_PATH` | `./database.sqlite` | Path to the Standalone SQLite database. Point this to your existing database when upgrading. |
| `JWT_SECRET` | Generated for each launch | Standalone session signing key. Use a random secret of at least 32 bytes to preserve sessions across restarts. |
| `OPEN_AI` | Unset | Server-side OpenAI API key. Enables the Agent for catalog administrators in both modes. |
| `OPEN_AI_MODEL` | `gpt-6-luna` | Optional Responses API model override. Use a model with function calling and Web search support. |

### SAS

| Variable | Description |
| --- | --- |
| `SAS_JWT_SECRET` | Persistent session signing key of at least 32 bytes, distinct from `JWT_SECRET`. Set it for a public deployment. |
| `SAS_ADMIN_TOTP_SECRET` | Base32 secret for the SuperAdmin’s authenticator app. When unset or empty, SAS uses the `base32` value in `src/.2fa-secret.json`. One of these sources must provide a valid secret when `SAS_JWT_SECRET` is set. |
| `SAS_DATA_DIR` | Directory containing the account database, catalog databases, and uploads. The default is `./data/sas`. Keep it outside the public directory. |
| `SAS_TRUST_PROXY` | Optional trusted reverse proxy IP address or CIDR range. AyGift uses the client address for sign-in rate limiting. |

## Deploy SAS

1. To keep an existing authenticator entry, keep its `src/.2fa-secret.json` in place and leave `SAS_ADMIN_TOTP_SECRET` unset. In a container, mount the file at `/usr/src/app/.2fa-secret.json`, ideally read-only. For a dedicated SuperAdmin secret, run `node manage-2fa.js --sas` from `src`, scan the QR code, and set `SAS_ADMIN_TOTP_SECRET` to the printed Base32 value. Each run generates a new secret.
2. Generate a signing key with the command below and save the output as `SAS_JWT_SECRET`.
3. Set `APP_MODE=sas` and start AyGift with `npm start` or Docker. Serve the app over HTTPS and restrict access to the data directory and secrets.

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

With Docker, the default SAS data directory is `/usr/src/app/data/sas`. Mount a persistent volume there or at the path specified by `SAS_DATA_DIR`. Back up the entire directory to retain accounts, catalogs, and uploads.

## Manage SAS accounts

1. Sign in to `/admin` with the SuperAdmin’s authenticator code.
2. Create an account with a display name and a URL slug such as `kevin`. Set a password of at least 8 characters, generate an OTP QR code, or enable both. Download the QR code when it is generated and share it privately with the owner.
3. Share the catalog URL, such as `/kevin`. Guests can browse and reserve gifts using the link. Owners can sign in to manage their own catalog with their password or OTP. The SuperAdmin can manage any catalog from `/admin` or sign in on its page with the SuperAdmin OTP.
4. As the owner, choose **Sécurité** from the account menu in your catalog to change your password, generate or replace an OTP QR code, or do both at once. If your account has a password, enter that current password. If your account uses OTP only, enter a fresh code from your authenticator to enroll a first password or replace the QR code. Scan or download a new QR code before leaving the page.

The SAS home page publicly lists the display name and link for each catalog. From `/admin`, the SuperAdmin can select **Réinitialiser le mot de passe** and enter a fresh SuperAdmin code to set a new password for that account. The reset preserves the account’s OTP and revokes its existing administrator sessions. After upgrading, sign in again as the owner to access **Sécurité**. Each code generated by an authenticator app can be used once.

Use **Catégories** in `/admin` to create groups such as *Famille* or *Amis*, then assign a category to each account. The home page groups the catalog cards by category. Leave **Titre public** empty to separate a group visually without displaying a heading. Accounts without a category appear together at the end.

## Data and backups

For Standalone backups, keep the configured SQLite database, `.2fa-secret.json`, and the contents of `src/public/images/uploads/`. SAS stores its data separately and starts each new catalog empty. Switching back to Standalone restores access to the configured Standalone database.

Uploaded and cropped images are saved with the catalog. In SAS, images added by URL are loaded directly from the original host.

## Tests

Run `npm test` from `src` to check Standalone database compatibility, SAS sign-in, and isolation between catalogs.

## Troubleshooting

If WSL reports `invalid ELF header` for `node_sqlite3.node`, the shared `node_modules` directory likely contains the Windows build of SQLite. Run `npm rebuild sqlite3` from `src` inside WSL, using the same environment that runs AyGift. If you switch between Windows and WSL regularly, use separate checkouts so each environment can keep its own native dependencies.
