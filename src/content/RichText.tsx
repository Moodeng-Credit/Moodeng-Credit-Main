import type { JSX, ReactNode } from 'react';

import { Link } from 'react-router-dom';

import { type InlineNode, parseInline } from '@/content/inline';
import { linkKind } from '@/content/links';

interface SmartLinkProps {
   href: string;
   className?: string;
   children: ReactNode;
}

/**
 * One link rule for everything an article page links to (inline text, breadcrumb, cards, closing band):
 * static landing pages get a plain `<a>` (the app does not own them), other internal paths a router `<Link>`,
 * https addresses a new tab. Anything else is shown as text, never as a link.
 */
export function SmartLink({ href, className, children }: SmartLinkProps): JSX.Element {
   switch (linkKind(href)) {
      case 'router':
         return (
            <Link to={href} className={className}>
               {children}
            </Link>
         );
      case 'external':
         return (
            <a href={href} className={className} target="_blank" rel="noopener noreferrer">
               {children}
            </a>
         );
      case 'static':
      case 'anchor':
         return (
            <a href={href} className={className}>
               {children}
            </a>
         );
      default:
         return <span className={className}>{children}</span>;
   }
}

function renderNodes(nodes: InlineNode[]): ReactNode[] {
   return nodes.map((node) => {
      const key = `${node.type}-${node.at}`;
      if (node.type === 'text') return node.text;
      if (node.type === 'bold') return <strong key={key}>{renderNodes(node.children)}</strong>;
      return (
         <SmartLink key={key} href={node.href}>
            {renderNodes(node.children)}
         </SmartLink>
      );
   });
}

/** Article text with its two inline marks, `[label](href)` and `**bold**`, as React elements (no raw HTML). */
export function RichText({ text }: { text: string }): ReactNode {
   return renderNodes(parseInline(text));
}
