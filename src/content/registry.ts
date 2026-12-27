/**
 * Every article in src/content/guides and src/content/posts, found by file. Adding an article is adding one file
 * there: nothing in this file (or any list, route, sitemap or feed) needs an edit.
 */
import { normalizeInternalPath } from '@/content/links';
import type { Article, GuideCategory, PostCategory } from '@/content/types';
import { blogPosts } from '@/views/blogs/blogPosts';
import { getGuideForLocale, type GuideArticle, GUIDES } from '@/views/support/data/guides';

// Both folders may be empty (only a .gitkeep): the globs then give {} and the lists are empty.
const guideModules = import.meta.glob<Article | undefined>('./guides/*.ts', { eager: true, import: 'default' });
const postModules = import.meta.glob<Article | undefined>('./posts/*.ts', { eager: true, import: 'default' });

const TEXT_FIELDS = ['slug', 'title', 'seoTitle', 'metaDescription', 'dek', 'category', 'publishedAt', 'updatedAt'] as const;
const LIST_FIELDS = ['keywords', 'quickAnswer', 'sections', 'faq', 'related'] as const;

/**
 * A complete article. One with a part missing is left out: the lists read these fields of every article, so a single
 * bad file would otherwise take down /learn, /blogs and every article with it. (The article test reports the file.)
 */
export function isArticle(value: Article | undefined): value is Article {
   if (!value) return false;
   const given: Article = value;
   return (
      TEXT_FIELDS.every((field) => typeof given[field] === 'string' && given[field] !== '') &&
      LIST_FIELDS.every((field) => Array.isArray(given[field]))
   );
}

/** Newest first; the same day in title order, so the lists never reshuffle between builds. */
const byNewest = (a: Article, b: Article): number => b.publishedAt.localeCompare(a.publishedAt) || a.title.localeCompare(b.title);

/** Guides and money lessons (`/learn/<slug>`), newest first. */
export const GUIDE_ARTICLES: Article[] = Object.values(guideModules).filter(isArticle).sort(byNewest);

/** Blog posts (`/blogs/<slug>`), newest first. */
export const POST_ARTICLES: Article[] = Object.values(postModules).filter(isArticle).sort(byNewest);

export function findGuideArticle(slug: string | undefined): Article | undefined {
   return slug ? GUIDE_ARTICLES.find((article) => article.slug === slug) : undefined;
}

export function findPostArticle(slug: string | undefined): Article | undefined {
   return slug ? POST_ARTICLES.find((article) => article.slug === slug) : undefined;
}

/** The address an article is read at. */
export function articlePath(article: Pick<Article, 'kind' | 'slug'>): string {
   return `${article.kind === 'post' ? '/blogs' : '/learn'}/${article.slug}`;
}

/** The order of the category headings on `/learn`. */
export const GUIDE_CATEGORY_ORDER: GuideCategory[] = [
   'Getting started',
   'Borrowing',
   'Repaying',
   'Cashing out',
   'Your credit record',
   'Staying safe',
   'Dollars and pesos',
   'Money basics',
   'For lenders',
   'For companies'
];

/** The blog's topic labels, in the order of the type. */
export const POST_CATEGORY_ORDER: PostCategory[] = [
   'Work and pay',
   'Borrowing safely',
   'Credit record',
   'Dollars and pesos',
   'Money basics',
   'For lenders',
   'For companies'
];

/** The older plain-text guides (src/views/support/data/guides.ts) have no category of their own: this is where each is listed. */
export const LEGACY_GUIDE_CATEGORIES: Record<string, GuideCategory> = {
   'how-to-request-your-first-loan': 'Getting started',
   'understanding-your-trust-score': 'Your credit record',
   'how-credit-levels-work': 'Your credit record',
   'trust-building-vs-credit-building-loans': 'Borrowing',
   'how-repayments-affect-your-trust-score': 'Your credit record',
   'what-happens-when-you-repay-a-loan-on-time': 'Repaying',
   'repaying-your-loan': 'Repaying',
   'adding-funds-to-your-wallet': 'Dollars and pesos',
   'withdrawing-to-your-bank': 'Cashing out',
   'using-usdc-on-moodeng-credit': 'Dollars and pesos',
   'verification-and-why-its-required': 'Staying safe',
   'managing-your-account-and-security-settings': 'Staying safe'
};

/**
 * The older guide in the reader's language, only when the reader is not reading English AND that guide really is
 * translated (getGuideForLocale quietly falls back to English). Such a reader keeps the translated older page even
 * when a new English article has the same slug.
 */
export function translatedLegacyGuide(slug: string | undefined, locale: string): GuideArticle | undefined {
   if (!slug || locale === 'en') return undefined;
   const english = GUIDES.find((guide) => guide.slug === slug);
   const localized = getGuideForLocale(slug, locale);
   return english && localized && localized.body !== english.body ? localized : undefined;
}

/**
 * Pages that are not articles but may be linked from one: the static landing pages and the app's public pages.
 * An article may link (inline or in `related`) only to these, to another new article, or to an older guide or post.
 */
export const STATIC_PAGE_TITLES: Record<string, string> = {
   '/': 'Moodeng Credit',
   '/how-it-works': 'How Moodeng Credit works',
   '/how-to-repay': 'How to repay a Moodeng loan',
   '/how-to-cash-out': 'How to cash out a Moodeng loan to pesos',
   '/credit-levels': 'Why borrowers repay',
   '/about': 'Our story',
   '/for-lenders': 'Moodeng for lenders',
   '/companies': 'Moodeng Credit for companies',
   '/gcrypto': 'Pay your Moodeng loan with GCash',
   '/pdax': 'Pay your Moodeng loan with PDAX',
   '/academy': 'Moodeng Academy',
   '/academy/money': 'Money and getting started',
   '/learn': 'Guides and money lessons',
   '/blogs': 'Moodeng Blog',
   '/support/faq': 'Frequently asked questions',
   '/benefits': 'Borrower benefits',
   '/whylend': 'Why lend on Moodeng',
   '/credit-leveling-guide': 'Credit leveling guide',
   '/learn/why-we-use-usdc': 'Why Moodeng uses USDC',
   '/learn/how-credit-levels-work': 'How Credit Levels work',
   '/stocks': 'Is this stock cheap? A 5-minute money lesson',
   '/the-loan': 'The loan: one cost, one date',
   '/payday-gap': 'The gap before payday',
   '/safe': 'Your phone stays yours',
   '/credit-record': 'Your credit record',
   '/funded': 'Funded on Moodeng',
   '/stories': 'Moo-borrower stories',
   '/loan-app-check': 'Five questions for any loan app',
   '/how-we-use-ai': 'How we use AI',
   '/sideline': 'Add a sideline'
};

export interface InternalLinkTarget {
   title: string;
   /** What the target is, for the small label on a "Keep reading" card. */
   kind: 'guide' | 'post' | 'page';
}

/**
 * The page an internal path points at, or undefined when no such page is known. `#anchor`, `?query` and a trailing
 * slash are ignored. New articles win over older guides and posts of the same slug, as they do on the page itself.
 */
export function resolveInternalLink(path: string): InternalLinkTarget | undefined {
   if (!path.startsWith('/')) return undefined;
   const clean = normalizeInternalPath(path);

   const staticTitle = STATIC_PAGE_TITLES[clean];
   if (staticTitle) return { title: staticTitle, kind: 'page' };

   const [, section, slug, ...rest] = clean.split('/');
   if (!slug || rest.length > 0) return undefined;

   if (section === 'learn') {
      const title = findGuideArticle(slug)?.title ?? GUIDES.find((guide) => guide.slug === slug)?.title;
      return title ? { title, kind: 'guide' } : undefined;
   }
   if (section === 'blogs') {
      const title = findPostArticle(slug)?.title ?? blogPosts.find((post) => post.slug === slug)?.title;
      return title ? { title, kind: 'post' } : undefined;
   }
   return undefined;
}
