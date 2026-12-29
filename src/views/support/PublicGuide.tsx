import type { JSX } from 'react';

import { Link, Navigate, useParams } from 'react-router-dom';

import { usePageSeo } from '@/hooks/usePageSeo';

import ArticleView from '@/content/ArticleView';
import { findGuideArticle, resolveInternalLink, translatedLegacyGuide } from '@/content/registry';
import { SmartLink } from '@/content/RichText';
import { useLocalization } from '@/i18n';
import NeedMoreHelp from '@/views/support/components/NeedMoreHelp';
import { getGuideForLocale, getGuidesForLocale, type GuideArticle, guideBodyPublic, GUIDES } from '@/views/support/data/guides';
import HowCreditLevelsWork from '@/views/support/HowCreditLevelsWork';
import '@/views/support/PublicGuide.css';

// "Keep reading" under an older guide: the newer, fuller pages on the same subject. Public page only. Titles come from
// the pages themselves (resolveInternalLink); a path that no longer exists is left out.
const KEEP_READING: Record<string, string[]> = {
   'how-to-request-your-first-loan': [
      '/learn/what-to-check-before-you-take-a-loan',
      '/learn/proof-of-income-without-payslip',
      '/learn/how-to-check-it-is-really-moodeng-credit'
   ],
   'understanding-your-trust-score': ['/credit-record', '/learn/credit-score-philippines-explained'],
   'trust-building-vs-credit-building-loans': ['/learn/what-to-check-before-you-take-a-loan', '/learn/which-debt-to-pay-first'],
   'how-repayments-affect-your-trust-score': ['/credit-record', '/learn/cant-pay-online-loan-what-to-do', '/learn/budget-sweldo-15th-30th'],
   'what-happens-when-you-repay-a-loan-on-time': [
      '/credit-record',
      '/learn/credit-score-philippines-explained',
      '/learn/budget-sweldo-15th-30th'
   ],
   'repaying-your-loan': [
      '/learn/how-to-buy-usdc-gcash',
      '/learn/usdc-base-ethereum-solana-which-network',
      '/learn/sent-usdc-wrong-network'
   ],
   'adding-funds-to-your-wallet': [
      '/learn/how-to-buy-usdc-gcash',
      '/learn/usdc-base-ethereum-solana-which-network',
      '/learn/sent-usdc-wrong-network'
   ],
   'withdrawing-to-your-bank': ['/learn/usdc-to-gcash', '/learn/usdc-not-received-gcrypto', '/learn/sent-usdc-wrong-network'],
   'using-usdc-on-moodeng-credit': ['/learn/what-is-usdc', '/learn/usdc-to-gcash', '/learn/how-to-buy-usdc-gcash'],
   'verification-and-why-its-required': [
      '/learn/how-to-check-it-is-really-moodeng-credit',
      '/learn/proof-of-income-without-payslip',
      '/learn/otp-sim-phishing-scams'
   ],
   'managing-your-account-and-security-settings': ['/learn/otp-sim-phishing-scams', '/learn/how-to-check-it-is-really-moodeng-credit']
};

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

function GuideArticleView({ guide, slug, locale }: { guide: GuideArticle; slug: string; locale: string }): JSX.Element {
   // The Pandesal guide's "never spent" line: the both-ways line (voucher-mode follow-up), like the support bot's.
   const body = guideBodyPublic(guide, locale);
   const description = metaDescription(body);
   const related = getGuidesForLocale(locale)
      .filter((item) => item.slug !== slug)
      .slice(0, 3);
   const keepReading = (KEEP_READING[slug] ?? []).flatMap((href) => {
      const page = resolveInternalLink(href);
      return page ? [{ href, title: page.title }] : [];
   });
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
            // Only "updated": these guides keep no first-published date, and the updated date is not one.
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

         {keepReading.length > 0 ? (
            <section className="public-guide__related" aria-labelledby="keep-reading">
               <h2 id="keep-reading">Keep reading</h2>
               <div className="public-guide__related-grid">
                  {keepReading.map(({ href, title }) => (
                     <SmartLink key={href} href={href} className="public-guide__related-card">
                        {/* These pages are in English, so their titles are not translated either. */}
                        <strong data-i18n-skip="" lang="en">
                           {title}
                        </strong>
                        <em aria-hidden="true">Read →</em>
                     </SmartLink>
                  ))}
               </div>
            </section>
         ) : null}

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

   // The Credit Levels guide has its own rich, illustrated public page.
   if (slug === 'how-credit-levels-work') {
      return <HowCreditLevelsWork variant="public" />;
   }

   // A guide or money lesson from src/content/guides replaces the older plain-text guide of the same slug. One
   // exception: a reader in another language keeps the older guide when it is translated (the new ones are English).
   const article = findGuideArticle(slug);
   if (article && !translatedLegacyGuide(slug, locale)) {
      return <ArticleView article={article} />;
   }

   const guide = getGuideForLocale(slug, locale);
   if (!guide || !slug) {
      return <Navigate to="/learn" replace />;
   }

   return <GuideArticleView guide={guide} slug={slug} locale={locale} />;
}
