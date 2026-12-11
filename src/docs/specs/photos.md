# Photos

## Upload and cropping

- The administrator can select a file, drop it from a desktop, or enter an image URL. An existing photo can be replaced or removed.
- The crop frame supports dragging and two-finger pinch gestures. A zoom slider and keyboard controls provide alternatives. A crop grid guides positioning.
- The available formats are **Original**, **Square**, **Landscape**, and **Portrait**. The user can rotate the photo and reset the crop. The saved photo matches the crop preview.
- Unreadable or oversized files produce an actionable message. If a remote image blocks cropping, the interface suggests choosing a file from the device.
- The browser loads remote image URLs. Catalog creation and import do not download remote images on the server.
- Uploaded photos are served through the catalog image route. Standalone preserves valid legacy image filenames. SAS serves uploads from the catalog that owns the file.

## Fallback illustration

- A missing or inaccessible photo displays the **Mystery item** SVG, a package with a question mark in the active theme colors.
- The same fallback appears on cards, item details, carousels, admin thumbnails, and Roulette. Valid photos display as usual.

## Acceptance checks

- Pinch, drag, rotate, and save a photo on a phone. Reopen the item to verify the saved crop.
- Test a broken URL and an item without a photo, then switch between two light themes.
