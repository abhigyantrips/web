# Astro Starter Kit: Minimal

```sh
pnpm create astro@latest -- --template minimal
```

> 🧑‍🚀 **Seasoned astronaut?** Delete this file. Have fun!

## 🚀 Project Structure

Inside of your Astro project, you'll see the following folders and files:

```text
/
├── public/
└── src/
    └── pages/
        └── index.astro
└── package.json
```

Astro looks for `.astro` or `.md` files in the `src/pages/` directory. Each page is exposed as a route based on its file name.

There's nothing special about `src/components/`, but that's where we like to put any Astro/React/Vue/Svelte/Preact components.

Any static assets, like images, can be placed in the `public/` directory.

## 🧞 Commands

All commands are run from the root of the project, from a terminal:

| Command                | Action                                           |
| :--------------------- | :----------------------------------------------- |
| `pnpm install`         | Installs dependencies                            |
| `pnpm dev`             | Starts local dev server at `localhost:4321`      |
| `pnpm build`           | Build your production site to `./dist/`          |
| `pnpm preview`         | Preview your build locally, before deploying     |
| `pnpm astro ...`       | Run CLI commands like `astro add`, `astro check` |
| `pnpm astro -- --help` | Get help using the Astro CLI                     |

## 👀 Want to learn more?

Feel free to check [our documentation](https://docs.astro.build) or jump into our [Discord server](https://astro.build/chat).

## Formatting

Run `pnpm format` to format application code and repository documentation, or
`pnpm format:check` to check it without writing files. Prettier uses the existing
Astro, TypeScript import-organizer, and Tailwind plugins. Tailwind sorting reads
`apps/now/src/styles/global.css` for this site's custom utilities and theme.

Authored files in the shared root `content/` directory,
public assets and generated files are excluded
from bulk formatting. This keeps published Markdown/MDX and its whitespace intact.

Prettier remains the chosen formatter for this repository. Oxfmt provides native
formatting for JS/TS and several other languages, built-in import sorting, and
Tailwind sorting. Its Astro and MDX support delegates to bundled Prettier, with
Astro additionally requiring `@astrojs/compiler-rs`. It does not load arbitrary
Prettier plugins, so its import sorting does not preserve our TypeScript language
service's sort/combine/remove behavior. All three apps already use the same
Prettier plugin configuration; retaining it avoids a formatter migration alongside
the repository migration.

References: [Oxfmt language support](https://oxc.rs/docs/guide/usage/formatter/language-support),
[plugin limitations](https://oxc.rs/docs/guide/usage/formatter/unsupported-features),
[sorting](https://oxc.rs/docs/guide/usage/formatter/sorting), and
[TypeScript import organizer](https://github.com/simonhaenisch/prettier-plugin-organize-imports).

## Snippet collections

Each folder in `../../content/snippets/` has an `_collection.json` containing
`name`, `description`, and `permalink`. Any collection can mix text-only,
single-image, and multi-image snippets.

```json
{
  "name": "out-and-about",
  "description": "things i saw while being out in the world.",
  "permalink": "out-and-about"
}
```

Posts keep their unique 10-digit Unix timestamp filenames. Every post must have
either a non-empty Markdown body or 1–4 `attachments` in its frontmatter (or
both). Each attachment specifies a relative local image `src` and nonempty
`alt` description; don't repeat attached images in the Markdown body.

```md
---
attachments:
  - src: ./images/1795271040-1.jpg
    alt: Sunlight falling across trees beside a walking path.
  - src: ./images/1795271040-2.jpg
    alt: Shadows stretching across the gravel bend ahead.
---

I just remember my legs hurting from the exertion.
It was an amazingly extroverted day.
```

Single-image posts preserve their aspect ratios: on mobile they stack inset
inside the card (`caption → photo → footer`), and from the `md` breakpoint
captioned single-image posts switch to a two-column split card (alternating the
photo left and right among captioned single-image posts) while captionless
single-image posts sit centered above the footer. Multi-image posts (2–4
attachments) render a bento grid below the text, with prev/next navigation in
the lightbox. The same presentation applies to the mixed feed and folder pages.
RSS appends attached images after the rendered Markdown body.
