# Reservations

## Guest journey

- A guest who has entered a name can reserve a desired item, withdraw their reservation, and find it again by entering the same name. The site normalizes differences in capitalization and spacing.
- Cards show **Already reserved** or **Reserved by you**. **Reserve as well** allows multiple guests to reserve the same item.
- Item details show reservation names and dates. Historical anonymous reservations still appear anonymously. Each name can have one active reservation per item.
- Open guest views update when a reservation is created, withdrawn, or cleared. [Live reservation updates](live-reservations.md)
- Owned items and examples on the **Gifts to avoid** page are available for viewing. Admin preview shows the guest journey with reservation actions disabled.

## Admin journey

- The item details menu can clear that item’s reservations after confirmation. The catalog menu can clear reservations across the catalog after confirmation.
- Owner, delegated, and SuperAdmin sessions cannot read guest reservation names or dates. Guest preview hides reservation details and disables reservation actions.
- Reactivating an owned item returns it to gift ideas and clears its previous reservations and renewed-interest date.

## Acceptance checks

- Reserve an item under two different names. Return using the first name and withdraw that reservation. Verify both the card and the item details.
- Perform reservation management in two SAS catalogs and verify that the changes are isolated.
