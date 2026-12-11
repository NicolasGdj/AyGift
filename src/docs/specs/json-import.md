# JSON import and export

- **Catalog → Items** and **Already owned** offer **Importer en JSON**, **Exporter en JSON**, and **Modèle de données (Markdown)** in the catalog menu.
- Import accepts a pasted JSON object or array and can open a JSON file in the same field. Omit `id` to create an item. Specify an existing `id` to update that item in the current catalog. An unknown ID produces an entry error. Omitted update fields retain their current values.
- Export opens a dialog with buttons to download the selection as `aygift-articles.json` or copy the same JSON. If clipboard access is unavailable, the dialog reveals and selects the JSON for manual copying. Each entry includes `id`, `name`, `categoryName`, `categoryDescription`, `description`, `price`, `link`, `image`, `owned`, and `last_interest_date`. Reservation identities, status, counts, and other private metadata are excluded.
- `categoryName` is authoritative when present. The import reuses a matching category name or creates it and uses `categoryDescription` if provided. Category descriptions on existing categories stay unchanged. `category_name`, `category_id`, and `category_description` are accepted for older imports.
- The model opens separately from import. It shows a read-only Markdown source field, a rendered view, and a copy action. If clipboard access is unavailable, the copy action selects the source text.
- Each entry commits independently, together with any category created for it. The result reports created items, updated items, and errors by entry.

## Item fields

| Field | Value |
|---|---|
| `id` | Existing item ID for an update. Omit to create |
| `name` | Required when creating an item |
| `categoryName` | Preferred category reference. Required on creation unless a legacy reference is provided |
| `categoryDescription` | Description for a newly created category |
| `description` | Item description or `null` |
| `price` | Numeric price in euros or `null` |
| `link` | HTTP or HTTPS product URL or `null` |
| `image` | HTTP or HTTPS image URL, a local upload reference already used by the same catalog, or `null` |
| `owned` | Boolean. Defaults to `false` for new items |
| `last_interest_date` | ISO 8601 date when interest was renewed, or `null` |

The JSON contains image references. For local photos, reimporting into the same catalog preserves the upload reference.

## Acceptance checks

- On a narrow phone, open the export dialog for a selection with a local photo and an existing reservation. Copy and download the selection. Verify that both formats match and exclude reservation data. Change the price and category name, then reimport the file and verify that the same ID is updated.
- Import a mix of existing IDs, unknown IDs, creations, and invalid entries. Verify independent commits, category creation, `categoryName` precedence, and unchanged omitted fields. Import a legacy entry using `category_id` or `category_name`.
- Open the data model from the catalog menu, switch between source and preview, and verify copying in both views.
