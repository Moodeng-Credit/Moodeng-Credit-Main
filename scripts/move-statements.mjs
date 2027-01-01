// Moves top-level statements out of one TypeScript file into a new one, without changing them.
//
// Why: Supabase uploads whole files, so a server function carries every file it imports. When a small function
// needs a few helpers that sit in a big file of the paper checks, it carries all of the paper checks. Moving the
// helpers into a small file that imports none of them frees the function (docs/UPLOAD_FUNCTIONS.md, and the test
// src/test/functionSize.test.ts that keeps it that way).
//
// What it does: takes the names you want, adds every top-level statement of the same file they need, and
//  - writes those statements, as they are, to the new file with the imports they need;
//  - cuts them from the old file, drops imports nobody there uses any more, imports back what the rest of the
//    old file still uses, and passes on (re-exports) what was exported, so every other import keeps working.
// It moves text; it never rewrites a statement. Check types and run the tests afterwards.
//
// usage (from the repository root):
//   node scripts/move-statements.mjs <old file> <new file> <name,name,...> <file with the new file's header comment> [old-spec=new-spec,...]
// The last argument re-points imports IN THE NEW FILE only, for example ./docAccounts.ts=./docAccountRows.ts.
import ts from 'typescript';
import fs from 'node:fs'; import path from 'node:path';
const [oldFile, newFile, wantedArg, headerFile, respecArg] = process.argv.slice(2);
const wanted = wantedArg.split(','); const respec = new Map((respecArg ?? '').split(',').filter(Boolean).map((p) => p.split('=')));
const src = fs.readFileSync(oldFile, 'utf8'); const sf = ts.createSourceFile(oldFile, src, ts.ScriptTarget.Latest, true);
const newSpec = './' + path.basename(newFile);
const decls = new Map(); const imports = new Map(); const stmts = []; const importDecls = [];
for (const st of sf.statements) {
  if (ts.isImportDeclaration(st)) { const spec = st.moduleSpecifier.text; const c = st.importClause; const els = [];
    if (c) { if (c.name) els.push({ local: c.name.text, orig: 'default', typeOnly: c.isTypeOnly }); if (c.namedBindings && ts.isNamedImports(c.namedBindings)) for (const e of c.namedBindings.elements) els.push({ local: e.name.text, orig: (e.propertyName ?? e.name).text, typeOnly: c.isTypeOnly || e.isTypeOnly }); if (c.namedBindings && ts.isNamespaceImport(c.namedBindings)) els.push({ local: c.namedBindings.name.text, orig: '*', typeOnly: c.isTypeOnly }); }
    for (const e of els) imports.set(e.local, { spec, ...e }); importDecls.push({ st, spec, els, wholeType: !!c?.isTypeOnly }); continue; }
  const names = [];
  if (ts.isVariableStatement(st)) for (const d of st.declarationList.declarations) { const collect = (n) => { if (ts.isIdentifier(n)) names.push(n.text); else n.elements.forEach((e) => e.name && collect(e.name)); }; collect(d.name); }
  else if ((ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st) || ts.isInterfaceDeclaration(st) || ts.isTypeAliasDeclaration(st) || ts.isEnumDeclaration(st)) && st.name) names.push(st.name.text);
  const exported = !!(st.modifiers && st.modifiers.some((m) => m.kind === ts.SyntaxKind.ExportKeyword));
  const info = { st, names, exported, isType: ts.isInterfaceDeclaration(st) || ts.isTypeAliasDeclaration(st), refs: new Set() };
  stmts.push(info); for (const n of names) decls.set(n, info);
}
for (const info of stmts) { const visit = (n) => { if (ts.isIdentifier(n)) { const t = n.text; if ((decls.has(t) && !info.names.includes(t)) || imports.has(t)) { const p = n.parent; const propName = (ts.isPropertyAccessExpression(p) && p.name === n) || (ts.isPropertyAssignment(p) && p.name === n) || (ts.isPropertySignature(p) && p.name === n) || (ts.isMethodDeclaration(p) && p.name === n) || (ts.isMethodSignature(p) && p.name === n) || (ts.isBindingElement(p) && p.propertyName === n) || (ts.isQualifiedName(p) && p.right === n) || (ts.isEnumMember(p) && p.name === n); if (!propName) info.refs.add(t); } } ts.forEachChild(n, visit); }; visit(info.st); }
const need = new Set(); const needImports = new Set(); const q = [...wanted];
while (q.length) { const n = q.pop(); if (imports.has(n)) { needImports.add(n); continue; } const d = decls.get(n); if (!d) throw new Error('not found in ' + oldFile + ': ' + n); if (need.has(d)) continue; need.add(d); for (const r of d.refs) q.push(r); }
const moved = stmts.filter((s) => need.has(s)); const stay = stmts.filter((s) => !need.has(s));
const movedNames = new Map(moved.flatMap((d) => d.names.map((n) => [n, d])));
const back = new Set(); for (const s of stay) for (const r of s.refs) if (movedNames.has(r)) back.add(r);
// a name used only as a type by what stays is imported back as a type
const el = (e) => (e.typeOnly ? 'type ' : '') + (e.orig !== e.local && e.orig !== 'default' && e.orig !== '*' ? e.orig + ' as ' + e.local : e.local);
const importLine = (spec, els, wholeType0, forNew = false) => { const wholeType = wholeType0 || (els.length > 0 && els.every((e) => e.typeOnly && e.orig !== 'default' && e.orig !== '*')); const named = els.filter((e) => e.orig !== 'default' && e.orig !== '*'); const def = els.find((e) => e.orig === 'default'); const star = els.find((e) => e.orig === '*'); const parts = []; if (def) parts.push(def.local); if (star) parts.push('* as ' + star.local); if (named.length) parts.push('{ ' + named.map((e) => (wholeType ? { ...e, typeOnly: false } : e)).map(el).join(', ') + ' }'); return 'import ' + (wholeType ? 'type ' : '') + parts.join(', ') + " from '" + ((forNew ? respec.get(spec) : undefined) ?? spec) + "';"; };
// ---- the new file
const newImports = importDecls.map((d) => ({ d, els: d.els.filter((e) => needImports.has(e.local)) })).filter((x) => x.els.length).map((x) => importLine(x.d.spec, x.els, x.d.wholeType, true));
const body = moved.map((d) => { let text = src.slice(d.st.getFullStart(), d.st.end); if (!d.exported && d.names.some((n) => back.has(n))) { const at = d.st.getStart() - d.st.getFullStart(); text = text.slice(0, at) + 'export ' + text.slice(at); } return text; }).join('');
fs.writeFileSync(newFile, newImports.join('\n') + '\n\n' + fs.readFileSync(headerFile, 'utf8').trimEnd() + '\n' + body.replace(/^\n*/, '\n') + '\n');
// ---- the old file: cut the moved statements, drop imports nobody uses any more, import back and pass on
const stillUsed = new Set(); for (const s of stay) for (const r of s.refs) if (imports.has(r)) stillUsed.add(r);
const edits = [];
for (const d of moved) edits.push([d.st.getFullStart(), d.st.end, '']);
for (const d of importDecls) { if (!d.els.length) continue; const keep = d.els.filter((e) => stillUsed.has(e.local)); if (keep.length === d.els.length) continue; edits.push([d.st.getStart(), d.st.end, keep.length ? importLine(d.spec, keep, d.wholeType) : '// (was imported only by what moved to ' + newSpec + ')']); }
const lastImport = importDecls[importDecls.length - 1].st.end;
const backEls = [...back].sort().map((n) => (movedNames.get(n).isType ? 'type ' : '') + n);
const expValues = moved.filter((d) => d.exported && !d.isType).flatMap((d) => d.names).sort(); const expTypes = moved.filter((d) => d.exported && d.isType).flatMap((d) => d.names).sort();
let glue = '\n';
if (backEls.length) glue += 'import { ' + backEls.join(', ') + " } from '" + newSpec + "';\n";
glue += '\n// These moved to ' + newSpec + ' and are passed on here, so every old import keeps working.\n';
if (expValues.length) glue += 'export { ' + expValues.join(', ') + " } from '" + newSpec + "';\n";
if (expTypes.length) glue += 'export type { ' + expTypes.join(', ') + " } from '" + newSpec + "';\n";
edits.push([lastImport, lastImport, glue]);
let out = src; for (const [a, b, t] of edits.sort((x, y) => y[0] - x[0] || y[1] - x[1])) out = out.slice(0, a) + t + out.slice(b);
fs.writeFileSync(oldFile, out);
console.log(path.basename(oldFile), '->', path.basename(newFile) + ':', moved.length, 'statements,', (Buffer.byteLength(body) / 1e3).toFixed(1), 'KB moved; imported back:', back.size, '; passed on:', expValues.length, 'values,', expTypes.length, 'types; newly exported:', moved.filter((d) => !d.exported && d.names.some((n) => back.has(n))).flatMap((d) => d.names).join(', '));
