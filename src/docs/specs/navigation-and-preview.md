# Navigation and preview

## Navigation

| Admin area | Scope |
|---|---|
| **Catalog** (`Catalogue`) | Gift ideas, owned items, and categories |
| **Pages** | Welcome page, profile, gifts to avoid, featured content, and Roulette |
| **Customization** (`Personnalisation`) | Shared themes and appearance settings |
| **Guest preview** (`Aperçu invité`) | Catalog and page preview using the current draft |
| **Admin account** (`Compte administrateur`) | Owner security settings in SAS and sign-out |
| **Agent** | Private assistant and action drafts when enabled by the server |

- **Pages** sits next to **Catalog**. The Pages overview opens each editor, and each editor provides a way back.
- Guests can reach gift ideas, owned items, and the profile. Gifts to avoid and Roulette appear according to their published visibility settings. On phones, the **Pages** menu groups secondary guest pages.
- SAS catalogs provide a left-arrow link in the upper-left corner of the welcome screen and catalog header. It opens the public catalog directory at `/`. The link has an accessible name and is available to guests and administrators.
- Navigation labels are customizable. The placement and purpose of each area follow the table above.
- On narrow screens, the admin menu wraps so all enabled areas remain visible without horizontal scrolling.

## Draft and publication

- **Preview** opens the current page with draft copy, content, theme, and options. Admins can preview disabled pages from their editors, including gifts to avoid and Roulette.
- The **Draft preview** banner identifies this view. **Back to editing** restores the original editor and the section being edited.
- **Publish** applies content changes. **Save settings** applies shared settings. Visitors see the saved version, and public actions remain protected by the appropriate session.
- The welcome editor and appearance settings have their own live previews. Roulette settings also provide a practice draw.

## Acceptance checks

- On a phone, open **Catalog**, **Pages → Roulette**, and **Customization**. Verify that each leads to a distinct destination and displays the active navigation state.
- Open a SAS catalog directly on a phone. Use the directory arrow on the welcome screen and after entering the catalog, then open a different catalog from the directory. Verify keyboard activation and check that Standalone omits the directory link.
- With Agent enabled, open it from the admin menu on a narrow phone without scrolling the menu sideways.
- Change the title of a hidden page and verify it in the admin preview. Open the site in another session to check the published version. Return to the editor and explicitly publish the change.
