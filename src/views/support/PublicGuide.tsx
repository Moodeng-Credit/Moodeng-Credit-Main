import type { JSX } from 'react';

import { Link, Navigate, useParams } from 'react-router-dom';

import { usePageSeo } from '@/hooks/usePageSeo';

import { useLocalization } from '@/i18n';
import { useLadderLive } from '@/lib/ladderGate';
import NeedMoreHelp from '@/views/support/components/NeedMoreHelp';
import { getGuideForLocale, getGuidesForLocale, type GuideArticle, guideBodyPublic, GUIDES } from '@/views/support/data/guides';
import HowCreditLevelsWork from '@/views/support/HowCreditLevelsWork';
import '@/views/support/PublicGuide.css';
import QrCashoutGuide, { QR_CASHOUT_GUIDE_SLUG } from '@/views/support/QrCashoutGuide';

function metaDescription(body: string): string {
   const flat = body.replace(/\s+/g, ' ').trim();
   if (flat.length <= 155) return flat;
   return `${flat.slice(0, 152).replace(/\s+\S*$/, '')}…`;
}

// Structured data needs an ISO date. Localized guides show a translated date, so read the English
// guide's date (e.g. "Jun 9, 2026") and format it as YYYY-MM-DD.
function isoGuideDate(slug: string): string | undefined {
   const englishDate = GUIDES.find((item) => item.slug === slug)?.lastUpdated;
   const parsed = englishDate ? new Date(`${englishDate} 12:00 UTC`) : null;
   return parsed && !Number.isNaN(parsed.getTime()) ? parsed.toISOString().slice(0, 10) : undefined;
}

function GuideArticleView({
   guide,
   slug,
   locale,
   ladderLive
}: {
   guide: GuideArticle;
   slug: string;
   locale: string;
   ladderLive: boolean;
}): JSX.Element {
   // The Pandesal guide's "never spent" line: the both-ways line (voucher-mode follow-up), like the support bot's.
   const body = guideBodyPublic(guide, locale);
   const description = metaDescription(body);
   const related = getGuidesForLocale(locale, ladderLive)
      .filter((item) => item.slug !== slug)
      .slice(0, 3);
   const origin = typeof window !== 'undefined' ? window.location.origin : 'https://moodeng.app';
   const isoDate = isoGuideDate(slug);

   usePageSeo({
      title: `${guide.title} | Moodeng Credit`,
      description,
      canonicalPath: `/learn/${slug}`,
      jsonLd: [
         {
            '@context': 'https://schema.org',
            '@type': 'Article',
            headline: guide.title,
            description,
            datePublished: isoDate,
            dateModified: isoDate,
            author: { '@type': 'Organization', name: 'Moodeng Credit' },
            publisher: { '@type': 'Organization', name: 'Moodeng Credit' },
            mainEntityOfPage: `${origin}/learn/${slug}`
         },
         {
            '@context': 'https://schema.org',
            '@type': 'BreadcrumbList',
            itemListElement: [
               { '@type': 'ListItem', position: 1, name: 'Academy', item: `${origin}/academy` },
               { '@type': 'ListItem', position: 2, name: 'Guides', item: `${origin}/learn` },
               { '@type': 'ListItem', position: 3, name: guide.title, item: `${origin}/learn/${slug}` }
            ]
         }
      ]
   });

   return (
      <main className="public-guide">
         <nav className="public-guide__breadcrumb" aria-label="Breadcrumb">
            <Link to="/academy">Academy</Link>
            <span aria-hidden="true">/</span>
            <Link to="/learn">Guides</Link>
            <span aria-hidden="true">/</span>
            <span aria-current="page">{guide.title}</span>
         </nav>

         <article className="public-guide__article">
            <p className="public-guide__eyebrow">Moodeng Academy</p>
            <h1>{guide.title}</h1>
            <p className="public-guide__meta">By the Moodeng Team · Updated {guide.lastUpdated}</p>
            <div className="public-guide__body">{body}</div>
         </article>

         {related.length > 0 ? (
            <section className="public-guide__related" aria-label="More guides">
               <h2>More guides</h2>
               <div className="public-guide__related-grid">
                  {related.map((item) => (
                     <Link key={item.slug} to={`/learn/${item.slug}`} className="public-guide__related-card">
                        <strong>{item.title}</strong>
                        <em aria-hidden="true">Read guide →</em>
                     </Link>
                  ))}
               </div>
            </section>
         ) : null}

         <div className="public-guide__help">
            <NeedMoreHelp />
         </div>
      </main>
   );
}

export default function PublicGuide(): JSX.Element {
   const { slug } = useParams<{ slug: string }>();
   const { locale } = useLocalization();
   // The ladder gate (src/lib/ladderGate.ts): closed or signed out = today's wording.
   const ladderLive = useLadderLive();

   // The Credit Levels guide has its own rich, illustrated public page.
   if (slug === 'how-credit-levels-work') {
      return <HowCreditLevelsWork variant="public" />;
   }
   // The QR cash-out guide has its own step-by-step page (shareable link for borrowers).
   if (slug === QR_CASHOUT_GUIDE_SLUG) {
      return <QrCashoutGuide variant="public" />;
   }

   const guide = getGuideForLocale(slug, locale, ladderLive);
   if (!guide || !slug) {
      return <Navigate to="/learn" replace />;
   }

   return <GuideArticleView guide={guide} slug={slug} locale={locale} ladderLive={ladderLive} />;
}
