# Live reservation updates

- In Standalone and SAS, guests who have identified themselves subscribe to reservation changes in their current catalog. The connection works independently of the Agent.
- A created, withdrawn, or cleared reservation refreshes the loaded cards and any open item details in other guest sessions. A reconnect refreshes the displayed reservation state. Guests can reserve or withdraw through the existing HTTP flow while the live connection is unavailable.
- The socket authorizes a guest token against the catalog and emits only the affected item ID, or a signal to refresh all visible items after a catalog-wide clear. Names, dates, counts, and tokens are excluded from events. The guest interface fetches its own current state through the existing HTTP endpoints.
- Active administrator browser sessions cannot subscribe as guests or read guest reservation details. Existing guest details remain available in separate guest sessions. The Agent's catalog context omits reservation models and draft previews omit reservation data.

## Acceptance checks

- On a narrow phone, open an item's details as one guest and reserve then withdraw the same item from another guest session. Confirm that the open details and corresponding card update without navigation. Repeat by clearing reservations from the administrator panel.
- In SAS, open a guest session in a second catalog with the same item ID. Confirm that the first catalog's updates do not reach the second. Reject a socket that supplies the first catalog's token for the second.
- Drop the live connection, change a reservation, and reconnect to verify the current state. Verify that same-name guests still see their own booking state.
- Verify that owner, delegated, and SuperAdmin browser cookies block guest reservation details. Review a proposed item or category deletion and verify that the Agent never receives booking data, while an approved deletion still removes associated reservations.
