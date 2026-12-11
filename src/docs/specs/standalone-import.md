# Standalone catalog import

- In SAS at **/admin**, the SuperAdmin opens **Importer un catalogue**, selects a ZIP, and enters the display name, an unused slug, and the new account credentials. Account category and OTP setup follow normal SAS account creation.
- The archive contains one consistent SQLite backup with a `.sqlite`, `.sqlite3`, or `.db` extension and any local photos. Photos can be included as individual files or in the original `uploads` directory. A surrounding folder is accepted. Archives are limited to 64 MiB compressed, 256 MiB expanded, and 10,000 entries.
- The import copies categories, items, reservations, and saved site settings into an isolated SAS catalog. It preserves row IDs and rewrites references to local JPEG, PNG, and WebP files to the new catalog URL. It leaves remote URLs as saved and reports how many distinct local photo references could not be restored. Local files larger than 16 MiB require re-upload.
- SAS creates the account after preparing its catalog. A duplicate slug or a failed import leaves existing accounts and catalogs intact. The imported database schema and Standalone credentials are excluded from the destination.
- To reuse an occupied address for a new import, the SuperAdmin can delete the existing account through the confirmation flow. [SAS account deletion](sas-account-deletion.md)

## Acceptance checks

- On a narrow screen, import two Standalone archives into SAS using distinct slugs. Open both URLs and verify settings, categories, images, and reservations under the guest’s original name. Sign in with the new SAS owner credentials and verify an existing third account still works.
- Import an archive with a legacy photo filename and an unavailable photo. Verify the restored image and the completion message for the unavailable photo.
- Attempt an unauthenticated import, a duplicate slug, and an archive with an incompatible database. Verify that only the successful imports create accounts.
