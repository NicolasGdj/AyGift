# Copilot instructions for AyGift

1. Before proposing or changing code, open the [specification index](../src/docs/specs/README.md). Read every specification affected by the request, including interactions with preview, publication, and existing data.
2. Compare the request, the specifications, and the current behavior. Base decisions on the product requirements and acceptance criteria in this repository. If the code diverges from a requirement, flag the gap and correct it within the scope of the request.
3. When a request conflicts with a documented decision, cite the affected requirement and explain the practical impact on users. Apply explicit corrections and update the affected specifications. If the intent is ambiguous, present the relevant choices, recommend one, and ask a focused question before changing the disputed behavior. Continue any work that can proceed independently.
4. Update the implementation, the affected specifications, and their acceptance criteria together. Write specifications and repository instructions in English. Give each new feature its own Markdown specification and add it to the index.
5. Verify the actual journey on a phone. Where relevant, verify keyboard use, desktop layout, and existing data. Verify both modes when a change affects access, persistence, or catalog isolation.
6. Use concise wording and established product terms in the interface and in responses. Report user-visible changes, significant decisions, and verification results.
