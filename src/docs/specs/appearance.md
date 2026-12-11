# Appearance and mobile experience

## Layout and interaction

- Design for phones first. Forms, menus, carousels, and dialogs remain usable at 320 px and adapt to desktop.
- Keep primary actions visible. Make secondary actions and advanced options available on demand. Icon controls have accessible names. Error and success messages are brief and appear near the relevant action.
- Guest content stays centered on the page. On wide screens, quick navigation sits to its left. On narrow screens, quick navigation is horizontally scrollable.
- Section headings share the same alignment. **Centered** is the default, with **Left aligned** as the alternative. Each divider appears above its heading.
- The welcome screen and catalog header show the site name alone when the optional monogram is empty. The monogram stays on one line when configured, and the badge expands to fit up to eight characters, including on the welcome screen and in the mobile preview.
- State transitions, carousels, the quick navigation indicator, drag and drop, and Roulette use short, purposeful animations. The site honors reduced motion preferences.

## Customization

- The first screen shows twelve light themes and a live desktop and mobile preview. Azur is the default for new catalogs.
- **Annuler** restores the last saved appearance. Switching to another admin tab discards unsaved appearance changes. The guest preview keeps the draft on its dedicated return path.
- Advanced settings cover accent, background, surface, text, and reservation badge colors. The interface flags low text contrast.
- Advanced styles cover typography, corners, spacing, page width, heading alignment, guest tabs, the header, cards, photo aspect ratio, and the catalog grid or list.
- Branding settings cover the monogram, footer, and greeting. Admin navigation labels remain configurable.
- Palettes are restrained and use a primary accent. Saved themes, including older custom palettes, retain their colors.

## Mockups

Use the mockups as layout references. Adapt text sizes and proportions to mobile use. The Top mockup calls for quick navigation that stays visible while scrolling and an animated indicator that follows the active section.

- [Welcome](../home.png)
- [Guest identification](../home-name.png)
- [Top picks and quick navigation](../top3.png)
- [Categories and carousels](../categories.png)

## Acceptance checks

- In Chrome and WebKit, verify narrow layouts, keyboard use, primary actions, and reduced motion.
- Check the single-line monogram, centered content, dividers, and heading alignment across several themes.
- Change the theme or monogram and use **Annuler**. Verify that controls and the preview use saved values. Repeat by switching admin tabs and returning to **Customization**.
- At 320 px, verify that the welcome screen and catalog header show the site name alone when the monogram is empty. Set a monogram in Customization, verify it in the preview, and save to verify that it appears alongside the site name.
