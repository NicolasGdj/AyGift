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

Repeat these steps for each Standalone instance. Each becomes a separate SAS catalog at its own URL, such as `/kevin`. The SQLite copy preserves items, categories, reservations, and saved settings. The SAS account supplies the display name and new owner credentials.

1. In the existing SAS, sign in at `/admin` and create a new account with an unused slug, the Standalone owner's display name, and a password, a new authenticator QR code, or both. Leave the new catalog unopened until after the copy.
2. Stop the Standalone instance and the SAS service before copying. Back up both installations as described below. Identify the source `DATABASE_PATH` (default `src/database.sqlite`), source uploads folder (default `src/public/images/uploads/`), and the existing SAS service's `SAS_DATA_DIR`. For Docker, use the host paths for the mounted data, or copy the source files out of the stopped container first. Keep any SQLite `-wal` and `-shm` files alongside the source database if present.
3. On the SAS host, run the following with Python 3, replacing the three paths and the slug. The script looks up the new account's ID in `accounts.sqlite` and installs the catalog under `catalogs/<account-id>/`. Use a fresh account with no catalog files. The script stops if that directory already exists.

   ```sh
   python3 - /path/to/standalone/database.sqlite /path/to/standalone/uploads /path/to/sas-data kevin <<'PY'
   from contextlib import closing
   from pathlib import Path
   from shutil import copyfile
   import sqlite3
   import sys
   from tempfile import TemporaryDirectory
   from urllib.parse import unquote
   from uuid import uuid4

   database, uploads, sas_data = map(Path, sys.argv[1:4])
   slug = sys.argv[4]
   with closing(sqlite3.connect((sas_data / 'accounts.sqlite').resolve().as_uri() + '?mode=ro', uri=True)) as accounts:
       account = accounts.execute('SELECT id FROM accounts WHERE slug = ?', (slug,)).fetchone()
   if account is None:
       raise SystemExit(f'Create the SAS account /{slug} in /admin first.')
   target = sas_data / 'catalogs' / account[0]
   if target.exists() or target.is_symlink():
       raise SystemExit(f'Catalog directory already exists: {target}')

   target.parent.mkdir(exist_ok=True)
   with TemporaryDirectory(dir=target.parent) as temp:
       catalog = Path(temp) / 'catalog'
       images = catalog / 'uploads'
       images.mkdir(parents=True)
       with closing(sqlite3.connect(database.resolve().as_uri() + '?mode=ro', uri=True)) as source:
           with closing(sqlite3.connect(catalog / 'catalog.sqlite')) as dest, dest:
               source.backup(dest)
               prefix = '/images/uploads/'
               for (url,) in dest.execute('SELECT DISTINCT image FROM items WHERE image GLOB ?', (prefix + '*',)).fetchall():
                   name = unquote(url[len(prefix):])
                   if not name or Path(name).name != name or name.startswith('.') or '\\' in name:
                       print(f'Re-upload this photo after migration: {url}')
                       continue
                   photo = uploads / name
                   extension = photo.suffix.lower().replace('.jpeg', '.jpg')
                   if extension not in {'.jpg', '.png', '.webp'} or photo.is_symlink() or not photo.is_file():
                       print(f'Re-upload this photo after migration: {url}')
                       continue
                   filename = f'{uuid4()}{extension}'
                   copyfile(photo, images / filename)
                   dest.execute('UPDATE items SET image = ? WHERE image = ?',
                                (f'/{slug}/images/uploads/{filename}', url))
       catalog.rename(target)
   print(f'Catalog ready at /{slug}: {target}')
   PY
   ```

4. Make sure the SAS service user can read and write the new catalog directory, database, and uploads. Restart SAS with its existing configuration. Sign in at `/<slug>` with the new owner credentials. Re-upload any photos reported by the script from your backup, converting older formats to JPEG, PNG, or WebP as needed. Remote image URLs stay as saved. If you entered an absolute URL pointing to the old Standalone host, update it or upload the photo before retiring that host.
5. Check the categories, items, photos, published pages, and reservations. Sign in as a guest with the same name to verify an existing reservation, and open another SAS catalog to check that it still works. Share the new URL once these checks pass. Keep the Standalone backups until you have verified every migrated catalog.

The SAS SuperAdmin retains the existing authenticator. Owners sign in with their SAS credentials and guests identify themselves again on the new catalog. Agent usage history stays in the Standalone backup.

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
