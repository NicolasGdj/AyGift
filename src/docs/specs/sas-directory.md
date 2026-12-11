# SAS catalog directory

- The public SAS root shows the directory's configured title, centered category headings, and centered rows of catalog links. A catalog link shows its display name and optional public description. The catalog slug stays in the destination URL.
- In **Page d’accueil** at `/admin`, the SuperAdmin edits the directory title. It appears in the main heading and browser tab. Existing installations use **Catalogues** until the title is edited.
- In **Catégories**, the SuperAdmin controls the order of categories and edits each category's internal name, optional public title and description, and separator. A separator appears above that category when enabled and when another group is displayed before it. Categories without accounts stay out of the public directory.
- In **Comptes**, the SuperAdmin can reorder accounts within each category with the up and down buttons. Accounts without a category form a group at the end and can be reordered within it. The SuperAdmin can edit a public account description and supply it when creating or importing an account.
- Existing directories keep alphabetical order until reordered, and existing categories start with separators enabled. When a group has a custom order, accounts newly added or moved into it appear after its ordered accounts. Before a custom order exists, the displayed name determines the order.
- Saves are visible on the public directory immediately. Directory settings belong to SAS and leave catalog URLs and contents intact. Only the SuperAdmin can change them.

## Acceptance checks

- On a narrow phone, change the public title, reorder two categories and two accounts in one category, and reload `/admin` to verify the order. Open `/` and check the same order, centered headings and links, and the absence of visible slug labels. Use an order button with the keyboard.
- Edit a category description and account description. Test a category with a blank title and an enabled separator, then with a title and a disabled separator. Verify that the descriptions and separators render independently of the title.
- Upgrade a SAS database created before directory customization. Verify its existing categories and catalog links, then verify that the new settings persist after restart. Check that a catalog owner cannot change the directory and that Standalone starts normally.
