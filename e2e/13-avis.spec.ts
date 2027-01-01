import { expect } from '@playwright/test';
import { closePops, login, ready, test } from './helpers';

test('un membre note un jeu, retrouve son avis, puis le supprime', async ({ page }) => {
  await login(page);
  await page.goto('/jeux/hades');
  await ready(page);
  await closePops(page);
  const reviews = page.getByTestId('game-reviews');
  await reviews.getByRole('button', { name: 'Donner mon avis' }).click();
  const form = page.getByTestId('review-form');
  await form.getByLabel('Note sur 20').fill('17.5');
  await form.getByLabel(/^Difficulté/).fill('6');
  await form.getByLabel(/^Ton avis/).fill('Une boucle parfaite.');
  await form.getByRole('button', { name: 'Publier' }).click();
  await expect(page.getByTestId('my-review')).toContainText('17,5/20');
  await expect(page.getByTestId('review-average')).toHaveText('17,5/20');

  // La liste se range par note et affiche la moyenne sur la carte.
  await page.goto('/jeux?vue=cartes&tri=note');
  await expect(page.locator('.framed-card').first()).toContainText('Hades');
  await expect(page.getByTestId('card-review').first()).toContainText('17,5/20');
  await page.goto('/jeux?vue=cartes&difficulte=facile');
  await expect(page.locator('.framed-card')).toHaveCount(0);

  await page.goto('/jeux/hades');
  await ready(page);
  await closePops(page);
  await reviews.getByRole('button', { name: 'Modifier mon avis' }).click();
  await reviews.getByRole('button', { name: 'Supprimer mon avis' }).click();
  await expect(reviews).toContainText('Aucun avis pour l’instant.');
});
