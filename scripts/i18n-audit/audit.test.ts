// Lists the words a screen shows that have no translation yet. Not part of `pnpm test`: run it by hand with
//    AUDIT_PATHS=src/views/repay,src/app/documents AUDIT_OUT=/tmp/out.json pnpm exec vitest run -c scripts/i18n-audit/vitest.config.ts
// It reads the source (it does not open the pages), so it also lists text that only looks like screen text.
// Someone still has to look at each line before translating it.
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { loadScreenCoverage } from '@/i18n/coverage';
import { buildPhraseMap, getTranslation, normalizePhrase, translateKnownPhrases } from '@/i18n/phraseTranslation';

const LOCALES = ['fil', 'id', 'th', 'vi'] as const;
type Locale = (typeof LOCALES)[number];
type Kind = 'text' | 'attr' | 'prop' | 'expr' | 'literal' | 'template';
type Status = 'full' | 'same' | 'partial' | 'none';
interface Found {
   file: string;
   line: number;
   kind: Kind;
   text: string;
   name?: string;
}

const ROOT = process.cwd();
// AUDIT_FILES: a text file with one source path per line (instead of AUDIT_PATHS).
// AUDIT_EXTRA: JSON files (comma separated) shaped { add: { English: { fil, id, th, vi } } }, counted as already translated.
const PATHS = process.env.AUDIT_FILES
   ? fs
        .readFileSync(process.env.AUDIT_FILES, 'utf8')
        .split('\n')
        .map((entry) => entry.trim())
        .filter(Boolean)
   : (process.env.AUDIT_PATHS ?? 'src').split(',').map((entry) => entry.trim());
const EXTRA = (process.env.AUDIT_EXTRA ?? '').split(',').filter(Boolean);
const OUT = process.env.AUDIT_OUT ?? path.join(ROOT, 'scripts/i18n-audit/out.json');
const SKIP_DIRS = /(^|\/)(admin|team|test|testqr|sms-test|__tests__|__mocks__|i18n|types|store)(\/|$)/;
const SKIP_FILES = /\.(test|spec|stories)\.[tj]sx?$|\.d\.ts$/;

const VISIBLE_ATTRIBUTES = new Set(['aria-label', 'title', 'alt', 'placeholder']);
const NEVER_TEXT_PROPS =
   /^(className|class|id|key|href|src|srcSet|to|type|role|rel|target|htmlFor|name|value|defaultValue|style|variant|size|color|fill|stroke|d|viewBox|xmlns|method|action|accept|autoComplete|inputMode|pattern|lang|dir|as|mode|kind|tone|icon|testId|loading|decoding|fetchPriority|crossOrigin|preload|sizes|media|width|height|align|side|position|placement|animation|easing|locale|slot|event|eventName|track|path|route|scope|sandbox|allow|referrerPolicy|charSet|content|property|itemProp|strokeLinecap|strokeLinejoin|fillRule|clipRule|transform|points|gradientUnits|offset|stopColor|x|y|cx|cy|r|rx|ry|x1|x2|y1|y2|dangerouslySetInnerHTML)$|^data-|^on[A-Z]|ClassName$|Class$|Id$|Key$|Url$|Href$|Src$|Path$|Icon$|Color$/;
const SILENT_CALLS =
   /^(console\.\w+|logger\.\w+|log\w*|warn|debug|Error|TypeError|RangeError|invariant|assert|track\w*|capture\w*|posthog\.\w+|clarity\w*|t|translate|cn|clsx|classNames|twMerge|cva|require|import|fetch|navigate|redirect|push|replace|querySelector\w*|getElementById|closest|matches|getItem|setItem|removeItem|get|has|set|delete|append|includes|startsWith|endsWith|indexOf|split|join|match|test|exec|addEventListener|removeEventListener|dispatchEvent|CustomEvent|Event|createElement|getAttribute|setAttribute|removeAttribute|from|select|eq|neq|in|is|order|rpc|invoke|channel|on|emit|toLocaleString|toLocaleDateString|toLocaleTimeString|Intl\.\w+|lazyPage|lazy|performance\.\w+|describe|it|test|expect)$/;
const TAILWIND_WORDS = new Set(
   'flex grid block hidden relative absolute fixed sticky italic underline truncate uppercase lowercase capitalize border rounded shadow transition container inline static visible invisible group peer antialiased contents isolate outline ring blur filter grow shrink table'.split(
      ' '
   )
);

const ENTITIES: Record<string, string> = {
   amp: '&',
   apos: "'",
   quot: '"',
   lt: '<',
   gt: '>',
   nbsp: '\u00a0',
   rsquo: '’',
   lsquo: '‘',
   rdquo: '”',
   ldquo: '“',
   hellip: '…',
   mdash: '—',
   ndash: '–',
   middot: '·',
   rarr: '→',
   larr: '←',
   times: '×',
   copy: '©'
};
const decodeEntities = (value: string) =>
   value.replace(/&(#x?[0-9a-fA-F]+|\w+);/g, (whole, name: string) => {
      if (name[0] === '#') {
         const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
         return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
      }
      return ENTITIES[name] ?? whole;
   });

function looksLikeCode(text: string) {
   if (!/\p{L}{2,}/u.test(text)) return true;
   if (/^(https?:|mailto:|tel:|\/|#|\.\.?\/|@\/|data:|blob:)/.test(text)) return true;
   if (/^[a-z0-9]+([._:/-][a-z0-9]+)+$/i.test(text) && !/\s/.test(text)) return true;
   if (/^[A-Z0-9_]+$/.test(text) && text.includes('_')) return true;
   if (/(rgba?\(|var\(--|calc\(|=>|\$\{|<\/|\{\{|;\s*$|^\s*(select|insert|update|delete)\s)/i.test(text)) return true;
   if (/^(application|image|video|audio|text)\/[\w.+-]+$/.test(text)) return true;
   const tokens = text.split(/\s+/).filter(Boolean);
   const styleLike = tokens.filter(
      (token) =>
         /^[a-z0-9![\]\-:/.%()#_,'&>*+=@~]+$/.test(token) && (/[-:[\]/]/.test(token) || TAILWIND_WORDS.has(token) || /\d/.test(token))
   ).length;
   return tokens.length > 0 && styleLike / tokens.length > 0.5;
}

function looksLikeWords(text: string, strict: boolean) {
   if (looksLikeCode(text)) return false;
   const hasSpace = /\s/.test(text);
   const startsLikeSentence = /^[\p{Lu}\d“"'‘(¿¡$₱\p{Extended_Pictographic}]/u.test(text);
   if (strict) return hasSpace && (startsLikeSentence || /[.!?…:]$/.test(text)) && /\p{Ll}{2,}/u.test(text);
   if (hasSpace) return /\p{Ll}{2,}/u.test(text) || /\p{Lu}{2,}/u.test(text);
   return /^\p{Lu}/u.test(text) && text.length >= 2 && !/^[A-Z][a-z]+[A-Z]/.test(text);
}

function calleeName(node: ts.Node): string | null {
   let current: ts.Node | undefined = node.parent;
   while (current && (ts.isParenthesizedExpression(current) || ts.isAsExpression(current) || ts.isNonNullExpression(current))) {
      current = current.parent;
   }
   if (
      current &&
      (ts.isCallExpression(current) || ts.isNewExpression(current)) &&
      current.arguments?.some((argument) => argument === node || argument.pos === node.pos)
   ) {
      return current.expression.getText();
   }
   return null;
}

function hasSkipAttribute(node: ts.JsxOpeningLikeElement) {
   return node.attributes.properties.some((property) => ts.isJsxAttribute(property) && property.name.getText() === 'data-i18n-skip');
}

function insideJsxExpression(node: ts.Node) {
   let current: ts.Node | undefined = node.parent;
   while (current) {
      if (ts.isJsxExpression(current)) return !ts.isJsxAttribute(current.parent);
      if (ts.isJsxAttribute(current)) return false;
      if (ts.isFunctionLike(current) || ts.isBlock(current) || ts.isSourceFile(current)) return false;
      if (ts.isCallExpression(current) || ts.isNewExpression(current)) return false;
      current = current.parent;
   }
   return false;
}

function jsxAttributeName(node: ts.Node): string | null {
   let current: ts.Node | undefined = node.parent;
   while (current) {
      if (ts.isJsxAttribute(current)) return current.name.getText();
      if (ts.isFunctionLike(current) || ts.isBlock(current) || ts.isSourceFile(current) || ts.isCallExpression(current)) return null;
      current = current.parent;
   }
   return null;
}

function harvest(file: string): Found[] {
   const sourceText = fs.readFileSync(file, 'utf8');
   const source = ts.createSourceFile(
      file,
      sourceText,
      ts.ScriptTarget.Latest,
      true,
      file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
   );
   const found: Found[] = [];
   const relative = path.relative(ROOT, file);
   const add = (node: ts.Node, kind: Kind, raw: string, name?: string) => {
      const text = normalizePhrase(raw);
      if (!text) return;
      found.push({ file: relative, line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1, kind, text, name });
   };

   const visit = (node: ts.Node) => {
      if ((ts.isJsxElement(node) && hasSkipAttribute(node.openingElement)) || (ts.isJsxSelfClosingElement(node) && hasSkipAttribute(node)))
         return;
      if (
         ts.isImportDeclaration(node) ||
         ts.isExportDeclaration(node) ||
         ts.isTypeNode(node) ||
         ts.isTypeAliasDeclaration(node) ||
         ts.isInterfaceDeclaration(node)
      ) {
         return;
      }

      if (ts.isJsxText(node)) {
         const text = decodeEntities(node.text);
         if (/\p{L}/u.test(text)) add(node, 'text', text);
         return;
      }

      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateExpression(node)) {
         const parent = node.parent;
         // The English side and the translated side of a small word list kept next to a screen.
         const isKey =
            (ts.isPropertyAssignment(parent) && parent.name === node) ||
            ts.isComputedPropertyName(parent) ||
            ts.isElementAccessExpression(parent);
         const isListValue =
            ts.isPropertyAssignment(parent) &&
            parent.initializer === node &&
            ts.isStringLiteral(parent.name) &&
            /\s/.test(parent.name.text);
         const callee = calleeName(node);
         const silent =
            callee !== null &&
            SILENT_CALLS.test(
               callee
                  .replace(/^(window|globalThis|document|this)\./, '')
                  .replace(/^.*\.(?=\w+$)/, (prefix) => (/(console|logger|posthog|Intl|performance)\.$/.test(prefix) ? prefix : ''))
            );
         const comparison =
            ts.isBinaryExpression(parent) &&
            [
               ts.SyntaxKind.EqualsEqualsEqualsToken,
               ts.SyntaxKind.ExclamationEqualsEqualsToken,
               ts.SyntaxKind.EqualsEqualsToken,
               ts.SyntaxKind.ExclamationEqualsToken
            ].includes(parent.operatorToken.kind);
         const caseLabel = ts.isCaseClause(parent);
         if (isKey || isListValue || silent || comparison || caseLabel) {
            if (ts.isTemplateExpression(node)) ts.forEachChild(node, visit);
            return;
         }

         const attribute = jsxAttributeName(node);
         if (ts.isTemplateExpression(node)) {
            let index = 0;
            const pattern = node.head.text + node.templateSpans.map((span) => `{${index++}}${span.literal.text}`).join('');
            const wordsOnly = pattern.replace(/\{\d+\}/g, ' ').trim();
            if (attribute && NEVER_TEXT_PROPS.test(attribute)) return;
            if (looksLikeWords(wordsOnly, !(attribute || insideJsxExpression(node))) && /\p{L}{3,}/u.test(wordsOnly))
               add(node, 'template', pattern, attribute ?? undefined);
            ts.forEachChild(node, visit);
            return;
         }

         const text = node.text;
         if (attribute) {
            if (VISIBLE_ATTRIBUTES.has(attribute)) {
               if (looksLikeWords(text, false)) add(node, 'attr', text, attribute);
            } else if (!NEVER_TEXT_PROPS.test(attribute) && looksLikeWords(text, false)) {
               add(node, 'prop', text, attribute);
            }
            return;
         }
         if (insideJsxExpression(node)) {
            if (looksLikeWords(text, false)) add(node, 'expr', text);
            return;
         }
         if (looksLikeWords(text, true)) add(node, 'literal', text);
         return;
      }

      ts.forEachChild(node, visit);
   };
   visit(source);
   return found;
}

function listFiles(target: string): string[] {
   const absolute = path.resolve(ROOT, target);
   if (!fs.existsSync(absolute)) return [];
   const stat = fs.statSync(absolute);
   if (stat.isFile()) return /\.tsx?$/.test(absolute) && !SKIP_FILES.test(absolute) ? [absolute] : [];
   return fs.readdirSync(absolute).flatMap((entry) => {
      const next = path.join(absolute, entry);
      const relative = path.relative(ROOT, next);
      if (SKIP_DIRS.test(relative) && !process.env.AUDIT_ALL) return [];
      return listFiles(relative);
   });
}

describe('what is still in English', () => {
   it('writes the list', async () => {
      const files = [...new Set(PATHS.flatMap(listFiles))].sort();
      const found = files.flatMap(harvest);
      const maps = {} as Record<Locale, Map<string, string>>;
      for (const locale of LOCALES) maps[locale] = buildPhraseMap(locale, await loadScreenCoverage(locale));
      for (const extraFile of EXTRA) {
         const extra = JSON.parse(fs.readFileSync(extraFile, 'utf8')) as {
            add?: Record<string, Partial<Record<Locale, string>>>;
            fix?: Record<string, Partial<Record<Locale, string>>>;
         };
         for (const [english, byLocale] of [...Object.entries(extra.add ?? {}), ...Object.entries(extra.fix ?? {})]) {
            for (const locale of LOCALES) if (byLocale[locale]) maps[locale].set(normalizePhrase(english), byLocale[locale]);
         }
      }

      const check = (locale: Locale, text: string): { status: Status; shown?: string } => {
         const exact = getTranslation(maps[locale], text);
         if (exact !== null) return { status: exact === text ? 'same' : 'full', shown: exact };
         const swapped = translateKnownPhrases(maps[locale], text);
         return swapped ? { status: 'partial', shown: swapped } : { status: 'none' };
      };

      const seen = new Set<string>();
      const rows = found.map((entry) => {
         seen.add(entry.text);
         // A sentence built around a value is tried with a number in each gap, which is how the page translation matches it.
         const probe =
            entry.kind === 'template' ? entry.text.replace(/\{(\d+)\}/g, (_whole, at: string) => String(11 + Number(at) * 3)) : entry.text;
         const result = Object.fromEntries(LOCALES.map((locale) => [locale, check(locale, probe)])) as Record<
            Locale,
            { status: Status; shown?: string }
         >;
         return { ...entry, result };
      });

      const missing = rows.filter((row) =>
         LOCALES.some((locale) => row.result[locale].status === 'none' || row.result[locale].status === 'partial')
      );
      const byFile: Record<string, unknown[]> = {};
      for (const row of missing) {
         (byFile[row.file] ??= []).push({
            line: row.line,
            kind: row.kind,
            name: row.name,
            text: row.text,
            missing: LOCALES.filter((locale) => row.result[locale].status === 'none'),
            partial: Object.fromEntries(
               LOCALES.filter((locale) => row.result[locale].status === 'partial').map((locale) => [locale, row.result[locale].shown])
            )
         });
      }

      const summary = {
         paths: PATHS,
         files: files.length,
         found: rows.length,
         distinct: seen.size,
         notTranslated: Object.fromEntries(
            LOCALES.map((locale) => [
               locale,
               new Set(rows.filter((row) => row.result[locale].status === 'none').map((row) => row.text)).size
            ])
         ),
         partly: Object.fromEntries(
            LOCALES.map((locale) => [
               locale,
               new Set(rows.filter((row) => row.result[locale].status === 'partial').map((row) => row.text)).size
            ])
         )
      };

      const payload: Record<string, unknown> = { summary, byFile };
      if (process.env.AUDIT_UNUSED) {
         // Translations whose English is no longer anywhere in the source that was read: the English was probably reworded.
         payload.unused = Object.fromEntries(
            LOCALES.map((locale) => [locale, [...maps[locale].keys()].filter((english) => !seen.has(english)).sort()])
         );
      }
      if (process.env.AUDIT_INDEX) {
         // Where each text is used (first three places), to give a reviewer of the translations some context.
         const index: Record<string, string[]> = {};
         for (const row of rows) {
            const places = (index[row.text] ??= []);
            if (places.length < 3) places.push(`${row.file}:${row.line}`);
         }
         payload.index = index;
      }
      fs.mkdirSync(path.dirname(OUT), { recursive: true });
      fs.writeFileSync(OUT, JSON.stringify(payload, null, 1));
      console.log(JSON.stringify(summary));
      expect(files.length).toBeGreaterThan(0);
   }, 600_000);
});
