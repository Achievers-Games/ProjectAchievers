// Chaque lien du site garde la langue de l'adresse : `<a href="/jeux">` est compilé comme
// `<a href={localHref("/jeux")}>`. Fait ici plutôt que dans les composants, un nouveau lien ne peut
// pas l'oublier, et le serveur et le navigateur rendent la même adresse.
import MagicString from 'magic-string';
import { parse } from 'svelte/compiler';

const ATTRIBUTES = { a: 'href', form: 'action', 'svelte:element': 'href' };
const HELPER = '__localHref';

const literal = (text) => text.replace(/[\\`]|\$\{/g, '\\$&');

/** L'expression équivalente à la valeur d'un attribut, ou `null` si ce n'est pas un lien du site. */
function expressionOf(value, source) {
  const parts = Array.isArray(value) ? value : [value];
  const [first] = parts;
  if (!first || first === true) return null;
  if (first.type === 'Text' && !/^\/(?!\/)/.test(first.data)) return null;
  const code = (tag) => source.slice(tag.expression.start, tag.expression.end);
  if (parts.length === 1 && first.type === 'ExpressionTag') return code(first);
  return `\`${parts
    .map((part) => (part.type === 'Text' ? literal(part.data) : `\${(${code(part)}) ?? ''}`))
    .join('')}\``;
}

function* elements(node) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const child of node) yield* elements(child);
    return;
  }
  if (node.type === 'RegularElement' || node.type === 'SvelteElement') yield node;
  for (const [key, child] of Object.entries(node)) {
    if (key !== 'metadata' && key !== 'parent') yield* elements(child);
  }
}

/** @returns {{ code: string, map: import('magic-string').SourceMap } | null} */
export function localizeLinks(content, filename = '') {
  if (!/<(?:a|form|svelte:element)\b/.test(content)) return null;
  const ast = parse(content, { modern: true, filename });
  const output = new MagicString(content);
  let found = false;
  for (const element of elements(ast.fragment)) {
    const name = ATTRIBUTES[element.name];
    for (const attribute of element.attributes) {
      if (!name || attribute.type !== 'Attribute' || attribute.name !== name) continue;
      const expression = expressionOf(attribute.value, content);
      if (expression === null) continue;
      output.overwrite(attribute.start, attribute.end, `${name}={${HELPER}(${expression})}`);
      found = true;
    }
  }
  if (!found) return null;
  const helper = `import { localHref as ${HELPER} } from '#lib/links';`;
  if (ast.instance) output.appendLeft(ast.instance.content.start, `${helper}`);
  else output.append(`\n<script>${helper}</script>\n`);
  return { code: output.toString(), map: output.generateMap({ source: filename, hires: true }) };
}

/** @returns {import('svelte/compiler').PreprocessorGroup} */
export const localizedLinks = () => ({
  name: 'localized-links',
  markup({ content, filename = '' }) {
    // Les composants des bibliothèques ne mènent jamais à une page du site.
    if (filename.includes('node_modules')) return undefined;
    return localizeLinks(content, filename) ?? undefined;
  },
});
