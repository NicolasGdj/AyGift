# JSON import

Open **Import JSON** from the menu in **Catalog → Items**. It accepts a single object or an array of objects.

## Item fields

| Field | Value |
|---|---|
| `name` | Required item name |
| `category_id` | Numeric ID of an existing category |
| `category_name` | Category name as an alternative to its ID. Creates the category if needed |
| `category_description` | Description used when creating the category |
| `description` | Item description |
| `price` | Numeric price in euros, or `null` if unknown |
| `link` | HTTP or HTTPS product URL |
| `image` | HTTP or HTTPS image URL, or `null` |
| `owned` | Boolean. `true` for an owned item. Defaults to `false` |
| `last_interest_date` | ISO 8601 date when interest was renewed |

Each item needs a name and a category reference, by ID or by name.

## Help and results

- **Item structure** lists all supported fields and provides a valid JSON template.
- **Copy template** copies the JSON. If the clipboard is unavailable, the text is selected for manual copying. **Insert into field** fills an empty field directly.
- Opening help or copying the template preserves text already entered. Invalid JSON produces a clear error.
- A partially successful import keeps the valid entries and reports errors by entry. A category created for an entry is saved along with that valid entry. The result shows the number of items created.

## Acceptance checks

- Copy and import the template into an empty catalog and a catalog with existing categories. Try an invalid document and an array containing both valid and invalid entries.
