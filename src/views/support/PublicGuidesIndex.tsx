import type { JSX } from 'react';

import { Link } from 'react-router-dom';

import { usePageSeo } from '@/hooks/usePageSeo';

import { slugifyHeading } from '@/content/format';
import { GUIDE_ARTICLES, GUIDE_CATEGORY_ORDER, LEGACY_GUIDE_CATEGORIES, translatedLegacyGuide } from '@/content/registry';
import { useLocalization } from '@/i18n';
import { getGuidesForLocale } from '@/views/support/data/guides';
import '@/views/support/PublicGuide.css';

const PAGE_TITLE = 'Guides and money lessons';
const PAGE_DESCRIPTION =
   'Plain-language guides and money lessons from Moodeng Credit: borrowing, repaying, cashing out to pesos, your credit record, staying safe and USDC.';

interface GuideCard {
   slug: string;
   title: string;
   summary: string;
   category: string;
}

// /learn/why-we-use-usdc is a page of its own (not in GUIDES, not an article), so it is listed by hand.
const WHY_USDC_CARD: GuideCard = {
   slug: 'why-we-use-usdc',
   title: 'Why Moodeng uses USDC',
   summary: 'USDC is a digital dollar pegged 1:1 to the US dollar. Why Moodeng Credit uses it for every loan and repayment.',
   category: 'Dollars and pesos'
};

function firstLine(body: string): string {
   const flat = body.replace(/\s+/g, ' ').trim();
   if (flat.length <= 120) return flat;
   // The cut can fall right after a full stop: "credit.…" would show four dots.
   return `${flat
      .slice(0, 117)
      .replace(/\s+\S*$/, '')
      .replace(/[\s.,;:!?]+$/, '')}…`;
}

/**
 * One list: the articles from src/content/guides, then the older guides that no article has replaced. A reader in
 * another language sees the older guide's translated card where one exists, because that is the page they will open.
 */
function guideCards(locale: string): GuideCard[] {
   const replaced = new Set(GUIDE_ARTICLES.map((article) => article.slug));
   const fromArticles = GUIDE_ARTICLES.map((article): GuideCard => {
      const translated = translatedLegacyGuide(article.slug, locale);
      return translated
         ? { slug: article.slug, title: translated.title, summary: firstLine(translated.body), category: article.category }
         : { slug: article.slug, title: article.title, summary: article.dek, category: article.category };
   });
   const fromOlderGuides = getGuidesForLocale(locale)
      .filter((guide) => !replaced.has(guide.slug))
      .map(
         (guide): GuideCard => ({
            slug: guide.slug,
            title: guide.title,
            summary: firstLine(guide.body),
            category: LEGACY_GUIDE_CATEGORIES[guide.slug] ?? 'Getting started'
         })
      );
   return [...fromArticles, ...fromOlderGuides, ...(replaced.has(WHY_USDC_CARD.slug) ? [] : [WHY_USDC_CARD])];
}

export default function PublicGuidesIndex(): JSX.Element {
   const { locale } = useLocalization();
   const cards = guideCards(locale);
   // The fixed order first; a category outside it (a mistake in an article) still shows, at the end, rather than vanish.
   const categories = [...new Set<string>([...GUIDE_CATEGORY_ORDER, ...cards.map((card) => card.category)])];
   const groups = categories
      .map((category) => ({
         category,
         anchor: slugifyHeading(category),
         cards: cards.filter((card) => card.category === category)
      }))
      .filter((group) => group.cards.length > 0);
   const listed = groups.flatMap((group) => group.cards);
   const origin = typeof window !== 'undefined' ? window.location.origin : 'https://moodeng.app';

   usePageSeo({
      title: `${PAGE_TITLE} | Moodeng Credit`,
      description: PAGE_DESCRIPTION,
      canonicalPath: '/learn',
      type: 'website',
      jsonLd: [
         {
            '@context': 'https://schema.org',
            '@type': 'CollectionPage',
            name: PAGE_TITLE,
            description: PAGE_DESCRIPTION,
            url: `${origin}/learn`,
            mainEntity: {
               '@type': 'ItemList',
               numberOfItems: listed.length,
               itemListElement: listed.map((card, index) => ({
                  '@type': 'ListItem',
                  position: index + 1,
                  name: card.title,
                  url: `${origin}/learn/${card.slug}`
               }))
            }
         }
      ]
   });

   return (
      <main className="public-guide public-guide--index">
         <header className="public-guide__index-head">
            <p className="public-guide__eyebrow">Moodeng Academy</p>
            <h1>{PAGE_TITLE}</h1>
            <p className="public-guide__index-sub">
               Short, plain answers about borrowing, repaying, cashing out and building your credit record on Moodeng Credit, and money
               lessons you can use anywhere. Pick a topic to start.
            </p>
         </header>

         <nav className="public-guide__index-nav" aria-label="Topics">
            {groups.map((group) => (
               <a key={group.anchor} href={`#${group.anchor}`}>
                  {group.category}
               </a>
            ))}
         </nav>

         {groups.map((group) => (
            <section key={group.anchor} className="public-guide__index-group" aria-labelledby={group.anchor}>
               <h2 id={group.anchor}>{group.category}</h2>
               <div className="public-guide__index-grid">
                  {group.cards.map((card) => (
                     <Link key={card.slug} to={`/learn/${card.slug}`} className="public-guide__index-card">
                        <h3>{card.title}</h3>
                        <p>{card.summary}</p>
                        <em aria-hidden="true">Read guide →</em>
                     </Link>
                  ))}
               </div>
            </section>
         ))}
      </main>
   );
}
