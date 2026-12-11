# Bulk article actions

- In **Catalog → Items** and **Already owned**, each row has a selection checkbox. **Tout sélectionner** loads and selects all items in the current view and filters, including results on later pages. Clearing the selection or changing filters or views clears the applicable selection.
- **Afficher tous les articles** loads remaining pages in the current filter and order. The existing **Afficher plus** control loads one page at a time.
- With a selection, the administrator can change the category of the selected items in a simple dialog or delete them after confirmation. The move preserves other item fields. Deletion removes the selected items and their reservations in one transaction.
- Export and bulk changes are limited to the authenticated administrator's current catalog. If an item in the selection is no longer available, the action reports an error and applies no partial move or deletion. [JSON import and export](json-import.md)

## Acceptance checks

- With more than one page of items, use **Afficher tous les articles** and **Tout sélectionner** at 320 px. Verify that search and category filters constrain the selection and that the controls remain usable with a keyboard.
- Select non-consecutive items, move them to another category, cancel a delete, and confirm a delete. Verify that items outside the selection remain in the catalog.
- Verify account isolation in SAS and repeat selection and batch actions in Standalone.
