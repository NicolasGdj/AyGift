# Local demo

## Startup and access

- From `src`, run `npm run dev` to open the default Standalone demo at `http://127.0.0.1:3000`. The six-digit local admin code is **000000**.
- With `APP_MODE=sas` and the default local SAS data and signing settings, the demo catalog is at **/demo**. The owner password is **00000000** and the local SuperAdmin code at **/admin** is **000000**.
- Explicit Standalone database or SAS data settings open a different environment. The demo uses a separate directory excluded from version control.

## Demo content

- The first startup supplies Nicolas’s catalog with desired and owned items, several categories, local photos, a Top 3, and recent wishes.
- SAS seeds its demo catalog once. If the SuperAdmin deletes it, restart keeps the demo address available for reuse.
- Roulette, the profile, and the Gifts to avoid page are visible. The demo includes reservations and examples of content blocks.
- Guests can enter **Camille Martin** to find an existing reservation. Edits to the demo persist across restarts.

## Acceptance checks

- Start the demo, enter as a guest and as an administrator, then browse the Top, categories, Roulette, profile, and reservations.
- Change a demo item and restart. Verify that the change persists and that a normal startup uses its own database.
