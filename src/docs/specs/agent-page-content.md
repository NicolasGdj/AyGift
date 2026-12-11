# Agent page content

## Reading saved pages

- The catalog administrator can ask the Agent about the saved content of **Profile** (`En savoir plus sur moi`) and **Gifts to avoid** (`Pas pour moi`), including the contents of a hidden page. The Agent can also read the editable copy for Welcome, Roulette, Featured content, Gift ideas, and Already owned.
- Read-only requests return an answer without changing the catalog. Reads use the current catalog and its saved settings. The Agent uses preferences provided by the administrator or saved in that catalog.
- Once the Agent has read page content, Web search is disabled for the remaining calls in that request.

## Proposing and publishing changes

- The Agent can add sections and edit their titles, introductions, and examples where applicable. It can add or edit text, two-column tables, palettes, and item carousels. Existing content is preserved where the administrator asked for additions or targeted changes.
- Additions to an existing table use an append action. Its editor changes only the proposed rows, and approval keeps the existing rows, headers, and order. A table replacement that drops or renames existing rows lists those rows in the review.
- The Agent can change individual page labels, introductions, and other supported copy such as the Welcome buttons and Roulette button. When expressly requested, it can also show or hide Profile, Gifts to avoid, and Roulette, along with Top picks and recent wishes. Visibility changes preserve saved content.
- The administrator reviews the proposal and can edit it or remove actions before approving. The review shows previous and proposed content. Approval publishes the exact reviewed revision to the current catalog. A section change made after it was read or previewed requires a new proposal.

## Acceptance checks

- Read a hidden **Gifts to avoid** page and ask the Agent to add a table to an existing section. Check that the existing description, examples, and visibility are preserved.
- Ask the Agent to complete one row in a **Profile** table. On a narrow phone, review the previous table, edit a proposed cell, and verify that the guest page changes only after approval.
- Ask the Agent to add sizes to a table with several existing rows. Edit one proposed row before approval and verify that all pre-existing rows and both headers remain unchanged. Review an explicit replacement and verify the removal list.
- Create a new section with several block types. Verify that carousel references are limited to items in the current catalog. Change the target section elsewhere before approval and verify the conflict.
- Read and update supported copy on another page. Verify that unrelated saved settings and other SAS catalogs are unaffected.
- Ask the Agent to hide the profile. Verify that guests can still see it until approval and that its content remains in the admin editor afterward. Ask the Agent to show the profile and confirm that the original content reappears after approval.
