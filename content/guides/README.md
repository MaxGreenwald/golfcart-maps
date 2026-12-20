# Evergreen guides

Published guides live in this folder. Each file becomes a page at `/guides/<slug>/`.
The hub at `/guides/` lists whatever is published. An empty folder is valid: the hub
still links to the map and the town pages.

Do not add a guide until the legal claims in it have been checked. This folder starts
empty on purpose so the site does not ship placeholder articles.

## Add a guide

1. Create `content/guides/<slug>.json` or `content/guides/<slug>.md`.
2. Run `python scripts/seo_guides.py`.
3. Commit the source file, `public/guides/`, and `public/sitemap.xml`.
4. `scripts/build_web.py` also writes the same pages into `dist/` at site build.

The file name must match `slug`. Names that start with `_` are ignored.

## JSON fields

Required: `slug`, `title`, `description`, `summary`, `category`, `published`, `updated`.
Dates are `YYYY-MM-DD`.

Body: `sections` (list of `{heading, paragraphs, bullets}`) or `body_md`.

Optional:

- `seo_title`
- `reading_minutes` (otherwise estimated from the body)
- `faq`: list of `{q, a}`. The page shows the same text in the FAQ block and in FAQPage JSON-LD.
- `towns`: live town guides, as `"sandiego/pacific-beach"` or `{"region":"sandiego","slug":"pacific-beach"}`
- `regions`: live region page slugs, as `"sandiego"`
- `maps`: live map ids or slugs, as `"sd"` (links to `/map?r=sd`)

## Markdown

Use frontmatter between `---` lines. Values are plain text, numbers, or JSON arrays/objects.
The Markdown body supports headings, paragraphs, lists, links, and `**bold**`.

```
---
slug: example-guide
title: Example guide
description: One sentence for search and sharing.
summary: Short card text for the /guides/ hub.
category: How to use the map
published: 2026-12-20
updated: 2026-12-20
towns: ["sandiego/pacific-beach"]
maps: ["sd"]
faq: [{"q":"Is this legal advice?","a":"No. Posted signs and local law win."}]
---

## First section

Write the article here. Link town pages as [Pacific Beach](/sandiego/pacific-beach).
```

Keep copy free of em dashes. Do not use the words beta or verified in guide copy.
