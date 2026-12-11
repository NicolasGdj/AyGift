# Search engine exclusion

- Both Standalone and SAS serve a plain-text `/robots.txt` at the site root. The rule `User-agent: *` with `Disallow: /` asks crawlers to skip the entire site, including the SAS directory and all catalogs.
- The application sets `X-Robots-Tag: noindex, nofollow, noimageindex` on HTTP page, API, and asset responses. Crawlers that fetch these responses can read the indexing directive.
- These directives depend on crawler cooperation. Search engines may still show URLs discovered through public links, since a crawler that honors the crawl block cannot read the indexing header. Deployments requiring private access must enforce authentication in front of the site. [Google Search guidance](https://developers.google.com/search/docs/crawling-indexing/robots/intro)

## Acceptance checks

- In both modes, request `/robots.txt` and verify that it returns plain text with the site-wide crawl block.
- Verify the indexing header on the Standalone catalog, the SAS directory, the SuperAdmin page, a SAS catalog, and a public image. Check that the normal pages remain accessible.
