import { expect } from '@playwright/test';
import { test, login, ready } from './helpers';

const avatar = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><path fill="#2563eb" d="M0 0h9v9H0z"/><circle cx="4.5" cy="4" r="2" fill="#fff"/></svg>')}`;

test('propose les comptes PSN avec leur avatar pendant la saisie', async ({ page }) => {
  await page.route('**/compte/psn?*', (route) =>
    route.fulfill({
      json: [
        { onlineId: 'JoueurDemo', avatarUrl: avatar },
        { onlineId: 'JoueurDemo_92', avatarUrl: avatar },
        { onlineId: 'JoueurDemoFR', avatarUrl: null },
      ],
    }),
  );
  await login(page);
  await page.goto('/compte');
  await ready(page);

  const input = page.getByRole('combobox', { name: 'Identifiant PSN' });
  await input.pressSequentially('joueur');
  const options = page.getByRole('listbox', { name: 'Identifiant PSN' }).getByRole('option');
  await expect(options).toHaveCount(3);
  await input.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await page.screenshot({ path: '/tmp/psn-liste.png' });

  // Au clavier, puis à la souris : le pseudo choisi remplit le champ et la liste se ferme.
  await input.press('ArrowDown');
  await input.press('Enter');
  await expect(input).toHaveValue('JoueurDemo');
  await expect(options).toHaveCount(0);

  await input.fill('joueurdemo_');
  await options.filter({ hasText: 'JoueurDemo_92' }).click();
  await expect(input).toHaveValue('JoueurDemo_92');
  await expect(options).toHaveCount(0);
  await input.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await page.screenshot({ path: '/tmp/psn-choisi.png' });
});
