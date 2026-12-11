# Admin AI agent

## Access and conversation

- **Agent** is available to an authenticated catalog administrator only when the server has a nonempty `OPEN_AI` environment variable. Standalone and SAS use their existing catalog permissions. The secret stays on the server.
- The startup log reports whether Agent is enabled. When disabled, it names the missing `OPEN_AI` setting. The log never displays the API key.
- Node logs correlate each exchange with a per-turn identifier and report usage. Detailed request and response logs are limited to direct localhost requests in development. Authorization headers are omitted and sensitive values and encrypted reasoning are masked.
- Requests containing detected credentials are refused before contacting OpenAI. Known server secrets are masked in model context, responses, and previews. Only validated catalog tools and actions are available.
- The server reserves each accepted request against persistent limits of 100 per catalog and 300 per server per UTC day. Failed provider requests count towards the limits. The Agent runs at most one request per catalog and two per server concurrently. Each request has up to 150 seconds, ten provider calls, twelve Web tool calls, twenty-four local tool calls, and 6,000 output tokens per provider call.
- Changing SAS credentials invalidates Agent sessions and live connections for that catalog.
- The Agent defaults to the lower-cost GPT-6 Luna model. `OPEN_AI_MODEL` can override it with a compatible Responses API model.
- Agent accepts a single message and shows one result. Each request starts with the new message and current catalog context. Tool calls can build on results from that request. Approving, refusing, or dismissing the result clears the request, reply, and draft before the next request.
- The Agent proceeds with reasonable assumptions for missing preferences and omits irreversible changes when the target is ambiguous. The validated draft and any sources appear immediately without a written summary. Read-only answers can mention important assumptions.
- Edits preserve saved fields, entries, and order outside the requested change. An addition to an existing list or table keeps its existing entries.
- The server uses structured tool calls to read specific articles or search the current catalog by name, description, category, price, or ownership. Read-only questions can return a result without changes to approve. Web search can supply product pages and photos. The interface displays available sources. External photo URLs are loaded by the browser.
- Agent tools and draft review have no access to reservation identities, dates, status, or counts. An approved deletion still clears reservations associated with deleted items.
- The editable [Agent prompt](../../agent/prompt.txt) is loaded for each request. When research is needed, the Agent starts with a focused query on Amazon France. For a named brand, it can start with the brand's official French site and try Amazon France next. If needed, it broadens the search to reliable retailers serving France. It follows an explicitly requested retailer or market and stops at the first suitable offer unless a comparison is requested.
- The Agent includes a photo for each proposed new item unless the administrator explicitly requests an item without a photo. It uses a supplied photo or prefers the exact product image from the selected merchant, followed by a representative photo matching the requested type and visible details. A plain white sweater can illustrate an unbranded request for a white sweater. The Agent omits an item when all permitted sources fail to provide a suitable photo. If a request also edits a page, it completes permitted product research before reading saved page content.
- For each new item, the Agent looks for a direct purchase page from a reputable seller for the exact product and variant. It cites the selected merchant and uses that page’s displayed price in euros when verifiable. The item can retain a verified purchase link when its price is unavailable.
- Agent opens to a single composer. The introduction leads with preparing new catalog items with product photos, prices, and purchase links, then mentions managing categories, pages, and site colors. After sending, the user sees the current request, live progress, then the completed draft or a brief answer. An animated border highlights progress and respects reduced motion.
- In the composer, Enter sends the message and Shift+Enter inserts a line break. Confirming text composition keeps the input method's normal behavior.
- **Exemples** opens and closes an animated list of sample requests for catalog items, categories, searches, page content, appearance, visibility, Top picks, and recent wishes. Examples are read-only and opening them preserves the composer text. The disclosure supports keyboard use and respects reduced motion.
- Agent answers display Markdown formatting, including headings, emphasis, lists, tables, code, and HTTP or HTTPS links. Links open in a new tab. Raw HTML is displayed as text and embedded images are inactive.

## Draft and approval

- Progress and proposed actions arrive over Socket.IO. An authenticated refresh path keeps the view usable when the live connection drops.
- The Agent displays the current catalog and its path in SAS. Activity identifies search criteria, matching or opened articles by name, and pages, sections, and tables being read. The recent activity is available alongside the result until the turn is dismissed.
- When a session expires or the server loses it, automatic refresh stops. The agent explains the interruption and offers to reconnect. The expired draft is cleared and the unsent message stays in the composer.
- The draft reveals actions in their execution order. A category creation appears before the first item action that depends on it. Consecutive item creation and edit proposals use the catalog carousel and its touch and keyboard controls. Each card opens the standard item preview and offers **Edit**. Edit previews include the previous values. Categories, colors, and visibility appear at their respective positions in the sequence. Destructive actions show affected items and warn that any related reservations will be cleared. The reveal respects reduced motion.
- Item creation and edit proposals use the standard item editor, including image upload and crop. Saving changes updates the draft. Uploaded photos stay private until approval. Other actions open an editor directly below the relevant action. Each item proposal has a direct **Retirer** control that removes that proposal and keeps the remaining actions available for approval. Administrators can also reject the entire draft.
- Approval validates the exact draft revision and applies all actions to the current catalog in one transaction. Conflicts require a refreshed draft. Drafts are temporary and can be reopened in the same admin session while the server is running.

## Supported actions

| Action | Scope |
|---|---|
| Create, edit, move, or delete an item | Item fields and category membership |
| Renew interest | Refreshes the date of an existing gift idea so it moves up in recent wishes. Ownership and reservations are preserved |
| Set the Top 3 | Change the ordered selection of up to three existing gift ideas. Previously ranked items below third keep their relative order and may move up when a slot is empty |
| Create or delete a category | Removing a category also removes its items and their reservations |
| Rename or move a category | Change its name or position in the effective guest order. References and items are preserved |
| Change a color | Accent, background, surface, text, or reservation badge |
| Toggle visibility | Profile, Gifts to avoid, Roulette, Top picks, or recent wishes |
| Edit saved pages | Page copy, profile sections, gift preferences, and content blocks. [Agent page content](agent-page-content.md) |

Structured actions use these specific fields and the current catalog. Account controls, arbitrary settings paths, and executable commands are outside the action schema. No model response authorizes a write.

Each action module defines its input schema, preview, and approved write. The [action registry](../../agent/action-registry.js) defines the allowlist shared by OpenAI proposals and draft approval. OpenAI calls the catalog tools through the Responses API. [Function calling](https://developers.openai.com/api/docs/guides/function-calling) · [Web search](https://developers.openai.com/api/docs/guides/tools-web-search)

## Acceptance checks

- Verify that guests, disabled deployments, and other SAS catalogs cannot use the agent or read its drafts.
- Propose a category and item in the same request. Verify the preview, edit the item, and confirm that the catalog changes only after approval.
- On a narrow phone, verify that the introduction presents adding items to the catalog as the primary use and that the composer remains usable beneath it.
- On a narrow phone, start with the composer and open a draft containing a new category and several items. Check the message, reply, category, and item carousel. Use touch or the controls to move between items, edit one in place, and remove another directly from its card. Approve the remaining proposals and verify that only those changes are saved.
- At 320 px and on desktop, open and close **Exemples** with the pointer and keyboard. Check that the samples never fill or submit the composer, existing input stays intact, and reduced motion disables the animation.
- In the composer, press Shift+Enter to create a line break and continue typing. Press Enter to send the multiline message once. Check that an empty message and an Enter key used to confirm text composition are not submitted.
- Return an answer containing an emphasized list, a table, and an HTTPS link. Verify the layout on a narrow phone. Check that raw HTML, embedded images, and unsafe link schemes stay inactive.
- Request a new item with only its name and category. Check for an exact or representative photo. Repeat with a supplied photo, an explicit request to omit the photo, and no permitted suitable photo. Verify that only the explicit request can produce a new item without a photo.
- Check the research sequence for an unbranded item, an item with a named brand, and an item with an explicitly requested retailer. Check that the broader default search stays within the French market.
- For a researched item, open the purchase link and check the merchant, variant, and displayed price. Check that a verified page with no price in euros can still be proposed with its purchase link.
- Reject a draft, try a stale revision, and verify that neither changes stored data.
- Approve or refuse a draft, then send another request. Verify the previous conversation is cleared from the interface and absent from the model input. Dismiss a read-only result and verify the composer returns.
- Search the catalog by description or budget, read an item, and inspect a saved page. Verify that the activity identifies the criteria, item, and page. Confirm that the activity clears when the result is dismissed.
- In one draft, replace a Top 3 item, renew a wish, and rename and move a category. Verify the before-and-after podium and the new category position. Edit the selection, approve it, and verify the resulting guest order, wish date, and unchanged reservations.
- Preview a color change alongside an item with a product link. Verify that both render. Simulate an expired session, verify that refresh stops, and reconnect to start a new draft.
