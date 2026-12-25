/**
 * One card shape for every blog post, so the blog list and "Keep reading" treat the new posts (src/content/posts)
 * and the older ones (blogPosts.ts) alike.
 */
import { formatIsoDate } from '@/content/format';
import { POST_ARTICLES } from '@/content/registry';
import type { Article, PostCategory } from '@/content/types';
import { type BlogPost, blogPosts, getBlogPostIsoDate } from '@/views/blogs/blogPosts';

export interface BlogCard {
   slug: string;
   title: string;
   dek: string;
   /** The search-result description, for structured data. */
   description: string;
   category: string;
   audience: NonNullable<Article['audience']>;
   image: string;
   imageAlt: string;
   accent: BlogPost['accent'];
   /** As shown on the card: "25 Dec 2026" for new posts, the older posts' own wording ("May 2026") for those. */
   dateLabel: string;
   /** "6 min read". */
   readLabel: string;
   /** YYYY-MM-DD, for structured data. */
   isoDate: string;
}

/** A new post has no accent of its own: its card colour follows its category. */
export const POST_CATEGORY_ACCENTS: Record<PostCategory, BlogPost['accent']> = {
   'Work and pay': 'gold',
   'Borrowing safely': 'violet',
   'Credit record': 'green',
   'Dollars and pesos': 'blue',
   'Money basics': 'gold',
   'For lenders': 'blue',
   'For companies': 'violet'
};

/** The card picture of a new post that names none. */
export const DEFAULT_POST_IMAGE = { src: '/hippos/thinking.png', alt: 'Moodeng the hippo, thinking' };

export function articleToBlogCard(article: Article): BlogCard {
   return {
      slug: article.slug,
      title: article.title,
      dek: article.dek,
      description: article.metaDescription,
      category: article.category,
      audience: article.audience ?? 'Everyone',
      image: article.image ?? DEFAULT_POST_IMAGE.src,
      imageAlt: article.image ? (article.imageAlt ?? '') : DEFAULT_POST_IMAGE.alt,
      accent: POST_CATEGORY_ACCENTS[article.category as PostCategory] ?? 'violet',
      dateLabel: formatIsoDate(article.publishedAt),
      readLabel: `${article.readMinutes} min read`,
      isoDate: article.publishedAt
   };
}

export function legacyToBlogCard(post: BlogPost): BlogCard {
   return {
      slug: post.slug,
      title: post.title,
      dek: post.dek,
      description: post.metaDescription ?? post.dek,
      category: post.category,
      audience: post.audience,
      image: post.image,
      imageAlt: post.imageAlt,
      accent: post.accent,
      dateLabel: post.publishedAt,
      readLabel: post.readTime,
      isoDate: getBlogPostIsoDate(post.slug)
   };
}

const newSlugs = new Set(POST_ARTICLES.map((article) => article.slug));

/**
 * Every post once: the new posts first (newest first), then the older posts in their own order. An older post
 * whose slug a new post has taken is left out, because `/blogs/<slug>` now shows the new one.
 */
export const BLOG_CARDS: BlogCard[] = [
   ...POST_ARTICLES.map(articleToBlogCard),
   ...blogPosts.filter((post) => !newSlugs.has(post.slug)).map(legacyToBlogCard)
];

/**
 * "Keep reading" for a post: the same category first, then the same audience, then whatever is newest. Posts that
 * tie keep the order of BLOG_CARDS.
 */
export function relatedBlogCards(current: Pick<BlogCard, 'slug' | 'category' | 'audience'>, count = 3): BlogCard[] {
   const closeness = (card: BlogCard): number =>
      (card.category === current.category ? 2 : 0) + (card.audience === current.audience ? 1 : 0);
   return BLOG_CARDS.filter((card) => card.slug !== current.slug)
      .map((card, position) => ({ card, position, score: closeness(card) }))
      .sort((a, b) => b.score - a.score || a.position - b.position)
      .slice(0, count)
      .map(({ card }) => card);
}
