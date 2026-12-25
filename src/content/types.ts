/**
 * The article model for the public help and blog pages. THIS FILE IS THE WRITER'S SPEC.
 *
 * How to add an article: add ONE file, nothing else.
 *  - a guide or money lesson: `src/content/guides/<slug>.ts`, read at `/learn/<slug>`
 *  - a blog post:             `src/content/posts/<slug>.ts`,  read at `/blogs/<slug>`
 * The file default-exports `defineArticle({ ... })`. The lists (`/learn`, `/blogs`), the page itself, its SEO tags,
 * the prerendered HTML, `sitemap.xml` and `rss.xml` all pick it up on the next build.
 *
 * Write every value as a plain string literal ('…', "…" or `…` with no ${}): the sitemap and feed are built by
 * reading the file as text, and `src/test/contentArticles.test.ts` fails when what they read differs from the article.
 * That test also holds every rule written below (lengths, counts, links, pictures, words we never use). Run it:
 *   pnpm exec vitest run src/test/contentArticles.test.ts
 *
 * INLINE MARKS. Text in `p`, list items, step text, callout text, table cells, `quickAnswer` and FAQ answers may
 * use two marks and nothing else (no HTML, no other Markdown):
 *  - a link:  `[label](href)`. `href` is an internal path that starts with `/` (for example `/learn/repaying-your-loan`,
 *    `/how-to-repay`), or a full `https://` address. Internal links must point at a page that exists: another new
 *    article, an older guide or post, or one of the pages listed in `STATIC_PAGE_TITLES` in `src/content/registry.ts`.
 *  - bold:    `**words**`.
 * Titles, headings, the dek, captions, table heads, step titles, callout titles and questions are plain text.
 */

/** One piece of a section's body. They are shown in the order written. */
export type Block =
   /** A paragraph. Inline marks allowed. */
   | { type: 'p'; text: string }
   /** A small heading inside a section (an `<h3>`). Plain text. */
   | { type: 'h3'; text: string }
   /** A bullet list (`ul`) or a numbered list (`ol`). Inline marks allowed in each item. */
   | { type: 'ul' | 'ol'; items: string[] }
   /** Numbered how-to steps: a short bold title (plain text) and what to do (inline marks allowed). */
   | { type: 'steps'; items: { title: string; text: string }[] }
   /**
    * A box that stands out. `tone` picks the look and the label in front of it: 'tip' = "Tip", 'warning' = "Watch out",
    * 'note' = "Good to know". `title` is an optional plain-text line; `text` allows inline marks.
    */
   | { type: 'callout'; tone: 'tip' | 'warning' | 'note'; title?: string; text: string }
   /**
    * A table. `head` is the column names (plain text); every row has one cell per column (inline marks allowed).
    * Keep it to 2–4 columns: on a phone a wider table scrolls sideways.
    */
   | { type: 'table'; caption?: string; head: string[]; rows: string[][] }
   /**
    * A picture. `src` is a root-relative path to a file that exists under `public/` (for example
    * `/hippos/thinking.png`). `alt` says what the picture shows. It is shown whole (never cropped) in a 3:2 frame, so
    * landscape pictures look best.
    */
   | { type: 'image'; src: string; alt: string; caption?: string }
   /** A quotation. Plain text. `cite` is who said it or where it is from. */
   | { type: 'quote'; text: string; cite?: string };

/** A part of the article. `heading` is shown as an `<h2>`; its link anchor (`id`) is the heading in lower-case-with-hyphens. */
export interface ArticleSection {
   heading: string;
   blocks: Block[];
}

/** Where a guide or lesson is listed on `/learn`. The list shows the categories in this order. */
export type GuideCategory =
   | 'Getting started'
   | 'Borrowing'
   | 'Repaying'
   | 'Cashing out'
   | 'Your credit record'
   | 'Staying safe'
   | 'Dollars and pesos'
   | 'Money basics'
   | 'For lenders'
   | 'For companies';

/** The topic label of a blog post. */
export type PostCategory =
   | 'Work and pay'
   | 'Borrowing safely'
   | 'Credit record'
   | 'Dollars and pesos'
   | 'Money basics'
   | 'For lenders'
   | 'For companies';

export interface Article {
   /** The last part of the address. Must equal the file name without `.ts`: lower-case letters, digits and hyphens. */
   slug: string;
   /**
    * 'guide' (how to do something on Moodeng Credit) and 'lesson' (a money lesson) live in `src/content/guides` and
    * are read at `/learn/<slug>`. 'post' lives in `src/content/posts` and is read at `/blogs/<slug>`.
    */
   kind: 'guide' | 'lesson' | 'post';
   /** The headline on the page (the only `<h1>`). */
   title: string;
   /**
    * The browser and search-result title. At most 65 characters, and it must end with " | Moodeng Credit" (17
    * characters), which leaves 48 for the words in front. No other article may use the same one.
    */
   seoTitle: string;
   /** The search-result description: 110–160 characters, one or two full sentences, unique to this article. */
   metaDescription: string;
   /** One or two sentences under the headline that say what the reader gets. Plain text. */
   dek: string;
   /** A `GuideCategory` for a guide or lesson, a `PostCategory` for a post. */
   category: GuideCategory | PostCategory;
   /** Who it is for. Shown on the blog cards and used by the blog's filter. Left out = 'Everyone'. */
   audience?: 'Borrowers' | 'Lenders' | 'Everyone' | 'Companies';
   /** The day it was first published, as YYYY-MM-DD. */
   publishedAt: string;
   /** The day it was last changed, as YYYY-MM-DD. Never before `publishedAt`. */
   updatedAt: string;
   /** Whole minutes to read it (about 200 words a minute). */
   readMinutes: number;
   /** The search phrases this article answers, most important first. */
   keywords: string[];
   /** 2–4 short bullets with the answer itself, shown in a "Quick answer" box right under the header. Inline marks allowed. */
   quickAnswer: string[];
   /** The body: at least 4 sections. Guides and lessons need 700 words or more in all, posts 900 or more. */
   sections: ArticleSection[];
   /** At least 3 questions people really ask, each with a short answer that stands on its own. Answers allow inline marks. */
   faq: { question: string; answer: string }[];
   /** Where the facts come from. `href`, when given, is a full `https://` address. */
   sources?: { label: string; href?: string }[];
   /**
    * Internal paths for the "Keep reading" cards (aim for 3–6), for example '/learn/repaying-your-loan',
    * '/blogs/<slug>' or '/how-to-repay'. Same rule as inline links: each must be a page that exists.
    */
   related: string[];
   /** Header picture and share picture: a root-relative path to a file under `public/`. Left out = no header picture. */
   image?: string;
   /** What the header picture shows. Give it whenever `image` is given. */
   imageAlt?: string;
}

/** Wraps an article so the file is type-checked. Every article file ends up as `export default defineArticle({ ... })`. */
export function defineArticle(article: Article): Article {
   return article;
}
