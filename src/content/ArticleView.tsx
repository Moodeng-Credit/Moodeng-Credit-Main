import { type CSSProperties, type JSX, useLayoutEffect } from 'react';

import { ArrowRight, Info, Lightbulb, TriangleAlert } from 'lucide-react';

import { usePageSeo } from '@/hooks/usePageSeo';

import { articleBreadcrumb, articleJsonLd } from '@/content/articleSeo';
import '@/content/ArticleView.css';
import { formatIsoDate, sectionAnchors } from '@/content/format';
import { normalizeInternalPath } from '@/content/links';
import { pagePicture } from '@/content/pagePicture';
import { articlePath, resolveInternalLink } from '@/content/registry';
import { RichText, SmartLink } from '@/content/RichText';
import type { Article, Block } from '@/content/types';

type Callout = Extract<Block, { type: 'callout' }>;

// The label says what the box is, so the meaning never rests on its colour alone.
const CALLOUT_LABEL: Record<Callout['tone'], string> = { tip: 'Tip', warning: 'Watch out', note: 'Good to know' };
const CALLOUT_ICON = { tip: Lightbulb, warning: TriangleAlert, note: Info };

const RELATED_KIND_LABEL = { guide: 'Guide', post: 'Blog', page: 'Moodeng Credit' };

/** Pairs each item with a React key made from its own words; a repeated one gets "#2", "#3". Never the array index. */
function keyed<T>(items: T[], describe: (item: T) => string): { key: string; item: T }[] {
   const seen = new Map<string, number>();
   return items.map((item) => {
      const base = describe(item).slice(0, 96);
      const count = (seen.get(base) ?? 0) + 1;
      seen.set(base, count);
      return { key: count === 1 ? base : `${base}#${count}`, item };
   });
}

function describeBlock(block: Block): string {
   switch (block.type) {
      case 'ul':
      case 'ol':
         return `${block.type}:${block.items.join('|')}`;
      case 'steps':
         return `steps:${block.items.map((step) => step.title).join('|')}`;
      case 'table':
         return `table:${block.caption ?? ''}:${block.head.join('|')}`;
      case 'image':
         return `image:${block.src}`;
      default:
         return `${block.type}:${block.text}`;
   }
}

function BlockView({ block }: { block: Block }): JSX.Element {
   switch (block.type) {
      case 'p':
         return (
            <p className="mc-p">
               <RichText text={block.text} />
            </p>
         );
      case 'h3':
         return <h3 className="mc-h3">{block.text}</h3>;
      case 'ul':
      case 'ol': {
         const List = block.type;
         return (
            <List className={`mc-list mc-list--${block.type}`}>
               {keyed(block.items, (item) => item).map(({ key, item }) => (
                  <li key={key}>
                     <RichText text={item} />
                  </li>
               ))}
            </List>
         );
      }
      case 'steps':
         return (
            <ol className="mc-steps">
               {keyed(block.items, (step) => step.title).map(({ key, item: step }) => (
                  <li key={key} className="mc-steps__item">
                     <strong className="mc-steps__title">{step.title}</strong>
                     <p className="mc-steps__text">
                        <RichText text={step.text} />
                     </p>
                  </li>
               ))}
            </ol>
         );
      case 'callout': {
         const Icon = CALLOUT_ICON[block.tone];
         return (
            <aside className={`mc-callout mc-callout--${block.tone}`} role="note">
               <p className="mc-callout__label">
                  <Icon aria-hidden="true" size={18} strokeWidth={2.4} />
                  {CALLOUT_LABEL[block.tone]}
               </p>
               {block.title ? <p className="mc-callout__title">{block.title}</p> : null}
               <p className="mc-callout__text">
                  <RichText text={block.text} />
               </p>
            </aside>
         );
      }
      case 'table':
         return (
            <figure className="mc-table">
               {block.caption ? <figcaption className="mc-table__caption">{block.caption}</figcaption> : null}
               {/* The table scrolls sideways inside this box on a phone; focusable so the keyboard can scroll it too. */}
               <div className="mc-table__scroll" role="region" aria-label={block.caption ?? 'Table'} tabIndex={0}>
                  <table style={{ '--mc-cols': block.head.length } as CSSProperties}>
                     <thead>
                        <tr>
                           {keyed(block.head, (cell) => cell).map(({ key, item: cell }) => (
                              <th key={key} scope="col">
                                 {cell}
                              </th>
                           ))}
                        </tr>
                     </thead>
                     <tbody>
                        {keyed(block.rows, (row) => row.join('|')).map(({ key, item: row }) => (
                           <tr key={key}>
                              {keyed(row, (cell) => cell).map(({ key: cellKey, item: cell }) => (
                                 <td key={cellKey}>
                                    <RichText text={cell} />
                                 </td>
                              ))}
                           </tr>
                        ))}
                     </tbody>
                  </table>
               </div>
            </figure>
         );
      case 'image':
         return (
            <figure className="mc-figure">
               {/* The frame keeps its 3:2 shape before the picture arrives, so the text below never jumps. */}
               <div className="mc-figure__frame">
                  <img src={block.src} alt={block.alt} loading="lazy" decoding="async" />
               </div>
               {block.caption ? <figcaption>{block.caption}</figcaption> : null}
            </figure>
         );
      case 'quote':
         return (
            <figure className="mc-quote">
               <blockquote>
                  <p>{block.text}</p>
               </blockquote>
               {block.cite ? <figcaption>{block.cite}</figcaption> : null}
            </figure>
         );
   }
}

/**
 * The page for one article from src/content (guide, money lesson or blog post): header, Quick answer, the sections,
 * FAQ, sources and further reading, with its own SEO tags and structured data.
 */
export default function ArticleView({ article }: { article: Article }): JSX.Element {
   const isPost = article.kind === 'post';
   const path = articlePath(article);
   const anchors = sectionAnchors(article.sections);
   const sections = article.sections.map((section, position) => ({ ...section, anchor: anchors[position] }));
   const crumbs = articleBreadcrumb(article);
   const trail = crumbs.slice(0, -1);
   const sources = article.sources ?? [];
   const related = keyed(
      [...new Set(article.related.map(normalizeInternalPath))].filter((target) => target !== path),
      (target) => target
   ).flatMap(({ key, item: target }) => {
      const page = resolveInternalLink(target);
      return page ? [{ key, href: target, page }] : [];
   });

   usePageSeo({
      title: article.seoTitle,
      description: article.metaDescription,
      canonicalPath: path,
      type: 'article',
      publishedTime: article.publishedAt,
      modifiedTime: article.updatedAt,
      image: article.image,
      imageAlt: article.image ? article.imageAlt : undefined,
      jsonLd: articleJsonLd(article)
   });

   // A new article opens at its top, or at the part the link names (/learn/x#fees).
   useLayoutEffect(() => {
      // Our anchors are plain a-z, 0-9 and hyphens, so nothing needs decoding (and a broken "#%" cannot throw here).
      const anchor = window.location.hash.slice(1);
      const target = anchor ? document.getElementById(anchor) : null;
      if (target) target.scrollIntoView();
      else window.scrollTo({ left: 0, top: 0 });
   }, [article.slug]);

   return (
      <main className={`mc-article mc-article--${article.kind}`}>
         <nav className="mc-breadcrumb" aria-label="Breadcrumb">
            <ol>
               {trail.map((crumb) => (
                  <li key={crumb.href}>
                     <SmartLink href={crumb.href}>{crumb.name}</SmartLink>
                  </li>
               ))}
               <li aria-current="page">{article.title}</li>
            </ol>
         </nav>

         {/* Articles are written in English only, so the translator that swaps known phrases (src/i18n/localizeNode.ts)
             must not turn one into a mix. The navigation, cards and buttons around the article are still translated. */}
         <article data-i18n-skip lang="en">
            <header className="mc-header">
               <p className="mc-eyebrow">{article.category}</p>
               <h1>{article.title}</h1>
               <p className="mc-dek">{article.dek}</p>
               <p className="mc-meta">
                  <span>By the Moodeng Credit team</span>
                  <span>
                     Updated <time dateTime={article.updatedAt}>{formatIsoDate(article.updatedAt)}</time>
                  </span>
                  <span>{article.readMinutes} min read</span>
               </p>
               {article.image ? (
                  <div className="mc-art">
                     <img src={pagePicture(article.image)} alt={article.imageAlt ?? ''} decoding="async" />
                  </div>
               ) : null}
            </header>

            <section className="mc-quick" aria-labelledby="quick-answer">
               <h2 id="quick-answer">Quick answer</h2>
               <ul>
                  {keyed(article.quickAnswer, (item) => item).map(({ key, item }) => (
                     <li key={key}>
                        <RichText text={item} />
                     </li>
                  ))}
               </ul>
            </section>

            {sections.length >= 4 ? (
               <nav className="mc-toc" aria-labelledby="on-this-page">
                  <p id="on-this-page" className="mc-toc__title">
                     On this page
                  </p>
                  <ol>
                     {sections.map((section) => (
                        <li key={section.anchor}>
                           <a href={`#${section.anchor}`}>{section.heading}</a>
                        </li>
                     ))}
                     {article.faq.length > 0 ? (
                        <li>
                           <a href="#common-questions">Common questions</a>
                        </li>
                     ) : null}
                  </ol>
               </nav>
            ) : null}

            <div className="mc-body">
               {sections.map((section) => (
                  <section key={section.anchor} aria-labelledby={section.anchor}>
                     <h2 id={section.anchor}>{section.heading}</h2>
                     {keyed(section.blocks, describeBlock).map(({ key, item: block }) => (
                        <BlockView key={key} block={block} />
                     ))}
                  </section>
               ))}
            </div>

            {article.faq.length > 0 ? (
               <section className="mc-faq" aria-labelledby="common-questions">
                  <h2 id="common-questions">Common questions</h2>
                  {keyed(article.faq, (item) => item.question).map(({ key, item }) => (
                     <div className="mc-faq__item" key={key}>
                        <h3>{item.question}</h3>
                        <p>
                           <RichText text={item.answer} />
                        </p>
                     </div>
                  ))}
               </section>
            ) : null}

            {sources.length > 0 ? (
               <section className="mc-sources" aria-labelledby="sources">
                  <h2 id="sources">Sources</h2>
                  <ul>
                     {keyed(sources, (source) => source.label).map(({ key, item: source }) => (
                        <li key={key}>{source.href ? <SmartLink href={source.href}>{source.label}</SmartLink> : source.label}</li>
                     ))}
                  </ul>
               </section>
            ) : null}
         </article>

         {related.length > 0 ? (
            <aside className="mc-related" aria-labelledby="keep-reading">
               <h2 id="keep-reading">Keep reading</h2>
               <div className="mc-related__grid">
                  {related.map(({ key, href, page }) => (
                     <SmartLink key={key} href={href} className="mc-related__card">
                        <span className="mc-related__kind">{RELATED_KIND_LABEL[page.kind]}</span>
                        <strong>{page.title}</strong>
                        <em aria-hidden="true">Read →</em>
                     </SmartLink>
                  ))}
               </div>
            </aside>
         ) : null}

         <nav className="mc-closing" aria-label="Where to go next">
            <SmartLink href="/how-it-works" className="mc-closing__link mc-closing__link--primary">
               How Moodeng Credit works
               <ArrowRight aria-hidden="true" size={18} />
            </SmartLink>
            <SmartLink href={isPost ? '/blogs' : '/learn'} className="mc-closing__link">
               {isPost ? 'More from the blog' : 'All guides'}
               <ArrowRight aria-hidden="true" size={18} />
            </SmartLink>
         </nav>
      </main>
   );
}
