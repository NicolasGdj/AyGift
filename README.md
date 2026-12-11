# AyGift

AyGift is a self-hosted gift list. Guests can browse and reserve gifts, and administrators can manage the catalog and its pages.

**Standalone** serves one catalog at `/`. **SAS** serves multiple catalogs with separate data and URLs such as `/kevin`. The SAS administration page is at `/admin`.

## Try it on Linux

Install Node.js 22 or later. Start the demo from the repository root.

```sh
cd src
npm ci
npm run dev
```

Open `http://127.0.0.1:3000`. Use **000000** to sign in as the demo administrator, or enter **Camille Martin** as a guest to see an existing reservation.

For the SAS demo, stop the first server and run `APP_MODE=sas npm run dev` from `src`. Open `/demo` with the owner password **00000000**, or open `/admin` with the SuperAdmin code **000000**. The demos use their default local data and store changes under `src/data/demo/`. [Demo settings](src/docs/specs/local-demo.md)

## Run your own catalog

Run the following commands from `src` after installing the dependencies with `npm ci`.

### Standalone

```sh
node manage-2fa.js
npm start
```

Scan the QR code with an authenticator app. Open `http://127.0.0.1:3000` and use the current code to sign in. The setup command saves the authenticator secret in `src/.2fa-secret.json` and reuses it on subsequent runs.

### SAS

```sh
node manage-2fa.js --sas
node -e 'console.log(require("node:crypto").randomBytes(32).toString("hex"))'
```

Scan the QR code, then set `APP_MODE=sas` in the repository-root `.env`. Set `SAS_ADMIN_TOTP_SECRET` to the Base32 secret printed by the first command and `SAS_JWT_SECRET` to the key printed by the second command. If you already have `src/.2fa-secret.json`, you can leave `SAS_ADMIN_TOTP_SECRET` unset to reuse that authenticator.

Run `npm start`, sign in at `/admin`, and create a catalog account. Set a password of at least eight characters, generate a QR code for the owner’s authenticator app, or use both. Share the catalog URL with guests.

To change those credentials later, sign in directly to the catalog as its owner and open **Sécurité** in the admin navigation.

### Migrate Standalone catalogs into an existing SAS

1. Stop the Standalone instance long enough to make a consistent backup. Put its SQLite database (default `src/database.sqlite`, or your configured `DATABASE_PATH`) and local photos (default `src/public/images/uploads/`) in a ZIP using the format below. If SQLite still has a nonempty `-wal` file, make a single-file SQLite backup before zipping. The ZIP can be up to 64 MiB.
2. In your running SAS, sign in at `/admin` and click **Importer un catalogue**. Select the ZIP, enter the owner's display name and an unused address such as `kevin`, then set a password, enable OTP, or both. Click **Importer et créer le compte**.
3. Open the new address and verify your items, categories, reservations, settings, and photos. Re-upload any photos reported missing. Remote photo URLs stay as saved, so update any that still point to the old Standalone host before retiring it.

Repeat for each Standalone instance. Each import creates a separate catalog. Owners use their new SAS credentials and guests can find their reservations by entering the same name.

#### ZIP file format

```text
standalone-backup.zip
├── database.sqlite
└── uploads/
    ├── lamp.jpg
    └── book.webp
```

- Include exactly one Standalone database with a `.sqlite`, `.sqlite3`, or `.db` extension.
- Keep the original filenames of local photos. The importer supports JPEG (`.jpg` or `.jpeg`), PNG, and WebP files up to 16 MiB each. You can place them in `uploads/`, keep the original `public/images/uploads/` path, or put them alongside the database. A surrounding folder inside the ZIP is also accepted.
- If your catalog has no local photos, the ZIP can contain just the database. Remote photos keep their saved URLs.

## Configuration

AyGift reads `.env` from the repository root. Process environment variables take precedence. Relative paths below assume you start AyGift from `src`.

| Variable | Purpose |
| --- | --- |
| `APP_MODE` | `standalone` by default, or `sas`. |
| `PORT` | HTTP port. Defaults to `3000`. |
| `OWNER` | Display name of the Standalone catalog owner. |
| `DATABASE_PATH` | Standalone SQLite database. Defaults to `./database.sqlite`. Point it to your existing database when upgrading. |
| `JWT_SECRET` | Standalone signing key. Set a random key of at least 32 bytes to keep sessions across restarts. |
| `SAS_DATA_DIR` | SAS databases and uploads. Defaults to `./data/sas`. |
| `TRUST_PROXY` | Trusted reverse proxy IP address or CIDR range. SAS also accepts the legacy `SAS_TRUST_PROXY` setting. |
| `OPEN_AI` | Optional server-side API key for the admin Agent. [Agent settings](src/docs/specs/admin-agent.md) |

For public deployments, serve AyGift over HTTPS. If a reverse proxy handles TLS, set `TRUST_PROXY` to its IP address or subnet and restrict direct access to AyGift’s HTTP port. Keep secrets and databases outside the public directory. Without a SAS signing key, SAS listens only on loopback and signs everyone out on restart.

## Backups

- **Standalone** — Keep the SQLite database, `src/.2fa-secret.json`, and `src/public/images/uploads/`.
- **SAS** — Keep the entire `SAS_DATA_DIR` and the SuperAdmin authenticator secret. With the provided [Dockerfile](Dockerfile), the default data directory is `/usr/src/app/data/sas`.
- Keep your configured signing keys. If you use the Agent, also keep `agent-usage.sqlite`.

## Development

Run `npm test` from `src`. Start with the [product specifications](src/docs/specs/README.md) for user journeys and [production architecture](src/docs/specs/production-and-security.md) for the application structure.
