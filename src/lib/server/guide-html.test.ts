import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { GUIDE_FORMAT } from './guide-html';
import { renderGuide } from './markdown';

const installed = (name: string) =>
  (JSON.parse(readFileSync(`node_modules/${name}/package.json`, 'utf8')) as { version: string })
    .version;

const SAMPLE = `# Titre

## Partie & suite

Un **succès**, *vite*, \`code\` et [un lien](https://exemple.fr).

![carte](https://exemple.fr/a.gif) ![clip](https://exemple.fr/a.mp4)
![vidéo](https://youtu.be/dQw4w9WgXcQ?t=95) <script>alert(1)</script>

- [ ] {{terme:Dash}}
- [x] Deux

| a | b |
| - | - |
| 1 | 2 |

> Citation
`;

// Un échec ici veut dire que le rendu des guides change : passer `GUIDE_FORMAT` au numéro suivant,
// puis recopier la nouvelle empreinte. Sans cela, les guides déjà enregistrés gardent l'ancien.
it('change de version avec le rendu', () => {
  expect(GUIDE_FORMAT).toBe(
    `1 marked@${installed('marked')} sanitize-html@${installed('sanitize-html')}`,
  );
  expect(createHash('sha256').update(renderGuide(SAMPLE)).digest('hex')).toBe(
    'ea7f99387971d743f3b4d8c84d99bc7635c4672352c93be8a48d859187c47745',
  );
});
