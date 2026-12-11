# AyGift product specifications

These documents define AyGift’s expected behavior and serve as the reference for design, implementation, and verification.

## Product decisions

- **Catalog** manages gift ideas, owned items, and categories.
- **Pages** manages guest-facing content and page-specific settings. Roulette has a dedicated editor alongside the welcome page, profile, gifts to avoid, and featured content.
- **Customization** manages the shared site appearance. The preset themes are light. Saved colors and settings remain compatible.
- **Guest preview** shows the administrator’s draft. Guests see the version updated through **Publish** or **Save settings**.
- Design for phones first. Keep common actions visible and make advanced settings available on demand.
- Administrator passwords require at least eight characters. Six-digit OTP codes and local demo credentials follow the rules of their respective modes.

## Feature index

| Specification | Scope |
|---|---|
| [Navigation and preview](navigation-and-preview.md) | Guest and admin navigation, drafts, preview, and publication |
| [Welcome and identification](welcome.md) | Entry screen, guest identification, and welcome copy |
| [Guest catalog](guest-catalog.md) | Cards, item details, Top picks, recent wishes, and categories |
| [Search and filters](search-and-filters.md) | Search, sorting, budget, and dual-handle price control |
| [Reservations](reservations.md) | Creating, withdrawing, and managing reservations |
| [Live reservation updates](live-reservations.md) | Guest-only notifications and catalog isolation |
| [Catalog management](catalog-management.md) | Item creation, editing, reordering, and ownership status |
| [Photos](photos.md) | Image upload, cropping, and mystery item illustration |
| [JSON import and export](json-import.md) | Copyable Markdown model, selected exports, and create or update imports |
| [Bulk article actions](bulk-articles.md) | Showing all results, selecting articles, moving, and deleting |
| [Profile](profile.md) | Templates, sections, and profile blocks |
| [Gifts to avoid](gifts-to-avoid.md) | Examples, visibility, and blocks |
| [Roulette](roulette.md) | Gift draws, dedicated settings, and preview before publication |
| [Appearance and mobile experience](appearance.md) | Themes, layout, monogram, and motion |
| [Modes, access, and data](modes-and-access.md) | Standalone, SAS, credentials, and compatibility |
| [SAS catalog directory](sas-directory.md) | Public title, descriptions, grouping, and display order |
| [Standalone catalog import](standalone-import.md) | Importing a Standalone backup as a new SAS account |
| [SAS account deletion](sas-account-deletion.md) | Two-step confirmation, catalog removal, and reuse of a catalog URL |
| [Production architecture and security](production-and-security.md) | Application structure, session isolation, safe browser responses, and deployment checks |
| [Search engine exclusion](search-engine-exclusion.md) | Site-wide crawling and indexing directives |
| [Local demo](local-demo.md) | Development startup, demo content, access, and persistence |
| [Admin AI agent](admin-agent.md) | One-message requests, web research, editable proposals, and explicit approval |
| [Agent page content](agent-page-content.md) | Reading and editing guest page copy, sections, and blocks |

## Changing a requirement

Follow the [repository instructions](../../../.github/copilot-instructions.md) when a request conflicts with an existing decision. Update the affected specification and acceptance criteria when the correction is explicit. Ask a focused question when the ambiguity changes the user journey.
