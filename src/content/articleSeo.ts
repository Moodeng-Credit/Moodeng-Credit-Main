/** Structured data (JSON-LD) for one article page. Pure, so the article test can check it without a browser. */
import { DEFAULT_SHARE_IMAGE } from '@/hooks/usePageSeo';

import { stripInlineMarks } from '@/content/inline';
import { articlePath } from '@/content/registry';
import type { Article } from '@/content/types';

// Absolute URLs use the fixed production origin, so the prerendered <head> is right whatever host the snapshot runs on.
export const SITE_ORIGIN = 'https://moodeng.app';
export const ORGANIZATION_ID = `${SITE_ORIGIN}/#organization`;

const ORGANIZATION = {
   '@type': 'Organization',
   '@id': ORGANIZATION_ID,
   name: 'Moodeng Credit',
   url: SITE_ORIGIN,
   logo: { '@type': 'ImageObject', url: `${SITE_ORIGIN}/brand/moodeng-logo.png` }
};

export interface Crumb {
   name: string;
   href: string;
}

/** The trail above the headline: Academy › Guides › title for guides and lessons, Home › Blog › title for posts. */
export function articleBreadcrumb(article: Article): Crumb[] {
   const trail: Crumb[] =
      article.kind === 'post'
         ? [
              { name: 'Home', href: '/' },
              { name: 'Blog', href: '/blogs' }
           ]
         : [
              { name: 'Academy', href: '/academy' },
              { name: 'Guides', href: '/learn' }
           ];
   return [...trail, { name: article.title, href: articlePath(article) }];
}

/** One `@graph`: the Article (or BlogPosting), its BreadcrumbList, and a FAQPage when the article has questions. */
export function articleJsonLd(article: Article): object[] {
   const url = `${SITE_ORIGIN}${articlePath(article)}`;
   const graph: object[] = [
      {
         '@type': article.kind === 'post' ? 'BlogPosting' : 'Article',
         '@id': `${url}#article`,
         headline: article.title,
         description: article.metaDescription,
         datePublished: article.publishedAt,
         dateModified: article.updatedAt,
         image: `${SITE_ORIGIN}${article.image ?? DEFAULT_SHARE_IMAGE}`,
         mainEntityOfPage: url,
         url,
         inLanguage: 'en',
         isAccessibleForFree: true,
         articleSection: article.category,
         keywords: article.keywords.join(', '),
         author: ORGANIZATION,
         publisher: ORGANIZATION
      },
      {
         '@type': 'BreadcrumbList',
         itemListElement: articleBreadcrumb(article).map((crumb, index) => ({
            '@type': 'ListItem',
            position: index + 1,
            name: crumb.name,
            item: `${SITE_ORIGIN}${crumb.href === '/' ? '' : crumb.href}`
         }))
      }
   ];
   if (article.faq.length > 0) {
      graph.push({
         '@type': 'FAQPage',
         '@id': `${url}#faq`,
         mainEntity: article.faq.map((item) => ({
            '@type': 'Question',
            name: item.question,
            acceptedAnswer: { '@type': 'Answer', text: stripInlineMarks(item.answer) }
         }))
      });
   }
   return [{ '@context': 'https://schema.org', '@graph': graph }];
}
