# SAS account deletion

- In **Comptes** at `/admin`, the SuperAdmin opens the account menu and selects **Supprimer le compte**. The first confirmation shows the display name, catalog address, and permanent effect of deletion.
- After selecting **Continuer la suppression**, the SuperAdmin enters the account's exact display name and selects **Supprimer définitivement**. The administrator can cancel at either step before submitting the deletion. The API checks the typed name and immutable account ID against the selected account.
- Deletion removes the account and its catalog, including items, photos, reservations, and settings. Existing sessions for that catalog stop working. The public directory removes the link, and the address can be used again for a new account or Standalone ZIP import.
- Catalog files remain private if cleanup is interrupted. SAS retries incomplete cleanup on startup. A new account at the same address has a new catalog ID and its own files.

## Acceptance checks

- On a narrow phone, start a deletion, cancel at each step, and verify that the account stays listed. Try a mismatched name, then enter the correct name and confirm. Check keyboard focus and the removal of the public link.
- Delete a catalog with a photo and an existing owner session, then import under the same address. Verify that only the newly imported content is accessible and that the previous session cannot access it. Verify another catalog stays available.
- Verify that a catalog owner and an unauthenticated caller cannot delete accounts. Attempt a stale confirmation after reusing an address and verify that the new account remains available.
