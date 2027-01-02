// Tests sur un vrai PostgreSQL : `npm run dev:db` ou le service de la CI.
import 'dotenv/config';
import { describe, expect, it } from 'vitest';
import {
  activityFeed,
  bestCards,
  cardFeed,
  collectors,
  drawGame,
  listGames,
  profileCards,
  userCards,
  userStats,
  visibleLibrary,
} from './queries';
import { grantFrames } from './frames';
import { resolveIdentity } from './accounts';
import {
  consolesOf,
  copiesFor,
  difficultyTier,
  nextCopy,
  psnConsole,
  stepOf,
  xboxConsole,
} from '#lib/collection';
import { db } from './db';
import { familyKey, matchFamilies } from './family';
import { shelfFromUrl } from './game-list';
import { groupLibrary } from './library';
import { saveAchievements, upsertGame } from './sync/store';
import { PREFIX, identity, setupIntegration } from './test-helpers';

setupIntegration();

describe('jeux sur plusieurs plateformes', () => {
  it('reconnaît un même jeu malgré les mentions commerciales', () => {
    expect(familyKey('HEAVY RAIN™')).toBe(familyKey('Heavy Rain'));
    expect(familyKey('Little Nightmares Enhanced Edition')).toBe(familyKey('Little Nightmares'));
    expect(familyKey('The Witcher 3: Wild Hunt — Remastered')).toBe(
      familyKey('The Witcher 3: Wild Hunt'),
    );
    expect(familyKey('Persona 5 Royal')).not.toBe(familyKey('Persona 4 Golden'));
    expect(familyKey('Hotline Miami 2: Wrong Number')).not.toBe(familyKey('Hotline Miami'));
    expect(familyKey('Remastered')).not.toBe('');
  });

  it('réunit deux noms différents quand leurs listes de succès sont identiques', async () => {
    const tag = `${PREFIX}${Math.random().toString(36).slice(2, 8)}`;
    const names = [
      'Premier pas',
      'Deuxième acte',
      'Troisième vague',
      'Quatre saisons',
      'Cinq sur cinq',
    ];
    const list = (extra: string[] = []) =>
      [...names, ...extra].map((name, i) => ({
        platformAchievementId: `${tag}-${i}`,
        name: `${tag} ${name}`,
        description: '',
        hidden: false,
        trophyType: 'BRONZE' as const,
      }));
    const game = (platform: 'STEAM' | 'PSN' | 'XBOX', name: string) =>
      upsertGame({ platform, platformGameId: `${tag}-${platform}`, name });
    const steam = await game('STEAM', `${tag} Saison Deux`);
    const psn = await game('PSN', `${tag} Season 2 Trophies`);
    const xbox = await game('XBOX', `${tag} Saison Deux Bis`);
    await saveAchievements(steam.id, list());
    // Le Platine n'existe que sur PSN : il ne compte pas dans la comparaison.
    await saveAchievements(psn.id, [
      ...list(),
      {
        platformAchievementId: `${tag}-platine`,
        name: `${tag} Platine`,
        description: '',
        hidden: false,
        trophyType: 'PLATINUM',
      },
    ]);
    // Un succès de plus : ce n'est plus le même jeu.
    await saveAchievements(xbox.id, list(['Bonus']));
    // Une réédition sur la même plateforme, avec la même liste, reste le même jeu.
    const remaster = await upsertGame({
      platform: 'STEAM',
      platformGameId: `${tag}-legacy`,
      name: `${tag} Saison Deux Legacy`,
    });
    await saveAchievements(remaster.id, list());

    await matchFamilies();
    const key = async (id: string) =>
      (await db.game.findUniqueOrThrow({ where: { id }, select: { familyKey: true } })).familyKey;
    expect(await key(psn.id)).toBe(await key(steam.id));
    expect(await key(remaster.id)).toBe(await key(steam.id));
    expect(await key(xbox.id)).not.toBe(await key(steam.id));

    // La synchronisation suivante ne défait pas la famille trouvée par les succès.
    await game('PSN', `${tag} Season 2 Trophies`);
    expect(await key(psn.id)).toBe(await key(steam.id));

    // Une liste qui change rend au jeu la famille de son nom.
    await saveAchievements(psn.id, list(['Nouveau DLC']));
    await matchFamilies();
    expect(await key(psn.id)).toBe(familyKey(`${tag} Season 2 Trophies`));
  });

  const row = (platform: 'STEAM' | 'PSN', completion: number, key: string | null = 'jeu') => ({
    unlockedCount: 1,
    completion,
    platinum: false,
    lastUnlockedAt: null,
    game: {
      id: `${platform}-${key}`,
      name: 'Jeu',
      slug: platform.toLowerCase(),
      platform,
      coverUrl: null,
      headerUrl: null,
      totalAchievements: 2,
      familyKey: key,
      tier: null as number | null,
    },
  });

  it('fixe les paliers avant le 100 %', () => {
    expect([0, 24.9, 25, 49, 50, 74, 75, 99, 100].map(stepOf)).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 0]);
  });

  it('réunit les versions sur la plus avancée, sans pénaliser une version finie', () => {
    const [card] = groupLibrary([row('PSN', 40), row('STEAM', 100)]);
    expect(card).toMatchObject({ slug: 'steam', tier: 1, copies: 1 });
    expect(card?.progress.completion).toBe(100);
    expect(card?.versions.map((v) => v.platform)).toEqual(['STEAM', 'PSN']);
  });

  it('montre l’exemplaire suivant dès qu’une autre plateforme est commencée', () => {
    expect(nextCopy([{ platform: 'STEAM', completion: 40 }])).toBeNull();
    expect(nextCopy([{ platform: 'STEAM', completion: 100 }])).toBeNull();
    expect(
      nextCopy([
        { platform: 'STEAM', completion: 100 },
        { platform: 'PSN', completion: 0 },
      ]),
    ).toBeNull();
    expect(
      nextCopy([
        { platform: 'STEAM', completion: 100 },
        { platform: 'PSN', completion: 58 },
      ]),
    ).toEqual({ copies: 2, platform: 'PSN', console: null, completion: 58 });
    expect(
      nextCopy([
        { platform: 'STEAM', completion: 100 },
        { platform: 'PSN', completion: 100 },
        { platform: 'XBOX', completion: 12 },
      ]),
    ).toEqual({ copies: 3, platform: 'XBOX', console: null, completion: 12 });
  });

  it('ajoute un exemplaire à chaque plateforme finie, sans changer le niveau', () => {
    const [double] = groupLibrary([row('PSN', 100), row('STEAM', 100)]);
    expect(double).toMatchObject({ tier: 1, copies: 2 });
    expect(groupLibrary([row('PSN', 100), row('STEAM', 100)])).toHaveLength(1);
    expect(groupLibrary([row('PSN', 100, 'a'), row('STEAM', 100, 'b')])).toHaveLength(2);
    expect(copiesFor(5)).toBe(4);
  });

  it('compte chaque console PlayStation comme un exemplaire à part', () => {
    expect(['PS4', 'PS5,PS4', 'PSVITA', 'PS4,PSVITA', 'PSPC', '', null].map(psnConsole)).toEqual([
      'PS4',
      'PS4/PS5',
      'Vita',
      'PS4/Vita',
      null,
      null,
      null,
    ]);
    const on = (console: string, completion: number) => {
      const version = row('PSN', completion);
      return { ...version, game: { ...version.game, id: console, console } };
    };
    const [card] = groupLibrary([on('PS3', 100), on('PS4', 100), row('STEAM', 100)]);
    expect(card?.copies).toBe(3);
    expect(card?.versions.map((v) => v.console)).toEqual(['PS3', 'PS4', null]);
    expect(
      nextCopy([
        { platform: 'PSN', console: 'PS3', completion: 100 },
        { platform: 'PSN', console: 'PS4', completion: 30 },
      ]),
    ).toEqual({ copies: 2, platform: 'PSN', console: 'PS4', completion: 30 });
  });

  it('sépare Xbox 360 des listes One, Series et PC qu’elles partagent', () => {
    expect(
      [
        ['Xbox360'],
        ['XboxOne', 'XboxSeries', 'PC'],
        ['XboxSeries', 'PC'],
        ['PC'],
        ['Mobile'],
        [],
      ].map(xboxConsole),
    ).toEqual(['Xbox 360', 'Xbox One/Series', 'Xbox Series', 'PC', null, null]);
    expect(consolesOf('Xbox One/Series')).toEqual(['One', 'Series']);
    expect(consolesOf('PS4/PS5')).toEqual(['PS4', 'PS5']);
  });

  it('utilise le niveau commun quel que soit le compte terminé', () => {
    const version = (platform: 'STEAM' | 'PSN', completion: number) => {
      const version = row(platform, completion);
      version.game.tier = 3;
      return version;
    };
    expect(groupLibrary([version('PSN', 100), version('STEAM', 100)])[0]).toMatchObject({
      tier: 3,
      copies: 2,
    });
    expect(groupLibrary([version('STEAM', 100), version('PSN', 50)])[0]).toMatchObject({
      tier: 3,
      copies: 1,
    });
  });

  it('classe un jeu selon son succès le plus rare, sinon selon sa taille', () => {
    expect([40, 10, 5, 2, 1.5, 0.5, 0.2].map((rarity) => difficultyTier(rarity, 30))).toEqual([
      1, 1, 2, 3, 4, 5, 6,
    ]);
    expect([10, 30, 50, 100, 200, 8000].map((size) => difficultyTier(null, size))).toEqual([
      1, 2, 3, 4, 5, 6,
    ]);
  });
});

describe('filtres par niveau', () => {
  async function library(extraCards = 0) {
    const result = await resolveIdentity(identity(), null);
    if (!result.ok) throw new Error('compte non créé');
    const userId = result.userId;
    const add = async (
      name: string,
      platform: 'STEAM' | 'PSN',
      completion: number,
      familyKey?: string,
      tier?: number,
    ) => {
      const game = await db.game.create({
        data: {
          platform,
          platformGameId: `${PREFIX}-${Math.random()}`,
          name: `${PREFIX} ${name}`,
          slug: `${PREFIX}-${Math.random().toString(36).slice(2)}`,
          totalAchievements: 10,
          familyKey,
          tier,
        },
      });
      await db.userGame.create({
        data: { userId, gameId: game.id, completion, unlockedCount: 0, totalCount: 10 },
      });
    };
    const key = () => `${PREFIX}-${Math.random()}`;
    const platinum = key();
    const gold = key();
    await add('platine', 'STEAM', 100, platinum, 4);
    await add('platine', 'PSN', 100, platinum, 4);
    await add('or', 'STEAM', 100, gold);
    await add('or', 'PSN', 40, gold);
    await add('or seul', 'STEAM', 100);
    await add('presque', 'STEAM', 90);
    await add('debut', 'PSN', 10);
    for (let index = 0; index < extraCards; index++) await add(`carte ${index}`, 'STEAM', 100);
    return { sort: 'progression', page: 1, ownerId: userId } as const;
  }
  it('classe les cartes par niveau, puis par avancée vers l’exemplaire suivant', async () => {
    const { ownerId } = await library();
    const cards = await userCards(ownerId);
    expect(cards.map((card) => card.name)).toEqual([
      `${PREFIX} platine`,
      `${PREFIX} or`,
      `${PREFIX} or seul`,
    ]);
    expect(cards[1]?.next?.completion).toBe(40);
  });

  it('trie les jeux à finir par carte à gagner, la plus proche d’abord', async () => {
    const { ownerId } = await library();
    for (const [name, tier, completion] of [
      ['légendaire', 6, 20],
      ['prismatique loin', 5, 30],
      ['prismatique proche', 5, 80],
    ] as const) {
      const game = await db.game.create({
        data: {
          platform: 'STEAM',
          platformGameId: `${PREFIX}-${Math.random()}`,
          name: `${PREFIX} ${name}`,
          slug: `${PREFIX}-${Math.random().toString(36).slice(2)}`,
          totalAchievements: 10,
          tier,
        },
      });
      await db.userGame.create({
        data: { userId: ownerId, gameId: game.id, completion, unlockedCount: 1, totalCount: 10 },
      });
    }
    const { games } = await listGames(
      { sort: 'rarete', page: 1, ownerId, status: 'restants' },
      ownerId,
    );
    expect(games.slice(0, 4).map((game) => game.name)).toEqual([
      `${PREFIX} légendaire`,
      `${PREFIX} prismatique proche`,
      `${PREFIX} prismatique loin`,
      `${PREFIX} presque`,
    ]);
  });

  it('tire un jeu à finir, en évitant les finis, les infaisables et celui qui vient de sortir', async () => {
    const { ownerId } = await library();
    const draw = (except?: string, filters = {}) => drawGame({ ownerId, ...filters }, except);
    const add = async (name: string, rarities: number[]) => {
      const game = await db.game.create({
        data: {
          platform: 'STEAM',
          platformGameId: `${PREFIX}-${Math.random()}`,
          name: `${PREFIX} ${name}`,
          slug: `${PREFIX}-${Math.random().toString(36).slice(2)}`,
          totalAchievements: rarities.length,
          achievements: {
            create: rarities.map((globalRarity, index) => ({
              platformAchievementId: String(index),
              name: String(index),
              globalRarity,
            })),
          },
        },
      });
      await db.userGame.create({ data: { userId: ownerId, gameId: game.id, totalCount: 2 } });
      return game;
    };
    await add('infaisable', [40, 0]);
    // Aucun taux connu : rien ne dit que le jeu est infaisable.
    await add('sans taux', [0, 0]);

    const names = new Set<string>();
    for (let index = 0; index < 40; index++) names.add((await draw())!.name);
    expect([...names].sort()).toEqual(
      ['debut', 'presque', 'sans taux'].map((name) => `${PREFIX} ${name}`),
    );

    const first = (await draw())!;
    for (let index = 0; index < 5; index++) expect((await draw(first.id))!.id).not.toBe(first.id);
    // Seul jeu possible, il sort quand même.
    expect((await draw(undefined, { q: 'infaisable' }))?.name).toBe(`${PREFIX} infaisable`);
    expect(await draw(undefined, { q: 'platine' })).toBeNull();
  });

  it('met les exemplaires multiples devant une carte rare seule', async () => {
    const { ownerId } = await library();
    const game = await db.game.create({
      data: {
        platform: 'STEAM',
        platformGameId: `${PREFIX}-${Math.random()}`,
        name: `${PREFIX} prismatique seul`,
        slug: `${PREFIX}-${Math.random().toString(36).slice(2)}`,
        totalAchievements: 10,
        tier: 5,
      },
    });
    await db.userGame.create({
      data: {
        userId: ownerId,
        gameId: game.id,
        completion: 100,
        unlockedCount: 10,
        totalCount: 10,
      },
    });
    const { games } = await listGames({ sort: 'progression', page: 1, ownerId }, ownerId);
    expect(games.slice(0, 2).map((card) => card.name)).toEqual([
      `${PREFIX} platine`,
      `${PREFIX} prismatique seul`,
    ]);
  });

  it('combine « Non 100 % » et un niveau : la carte à gagner compte', async () => {
    const { ownerId } = await library();
    const game = await db.game.create({
      data: {
        platform: 'STEAM',
        platformGameId: `${PREFIX}-${Math.random()}`,
        name: `${PREFIX} légendaire à finir`,
        slug: `${PREFIX}-${Math.random().toString(36).slice(2)}`,
        totalAchievements: 10,
        tier: 6,
      },
    });
    await db.userGame.create({
      data: { userId: ownerId, gameId: game.id, completion: 30, unlockedCount: 3, totalCount: 10 },
    });
    const { games } = await listGames(
      { sort: 'progression', page: 1, ownerId, status: 'restants', tier: 6 },
      ownerId,
    );
    expect(games.map((card) => card.name)).toEqual([`${PREFIX} légendaire à finir`]);
  });

  it('range un jeu selon sa rareté, fini ou non, quel que soit le statut', async () => {
    const { ownerId } = await library();
    for (const [name, completion] of [
      ['légendaire fini', 100],
      ['légendaire commencé', 40],
    ] as const) {
      const game = await db.game.create({
        data: {
          platform: 'STEAM',
          platformGameId: `${PREFIX}-${Math.random()}`,
          name: `${PREFIX} ${name}`,
          slug: `${PREFIX}-${Math.random().toString(36).slice(2)}`,
          totalAchievements: 10,
          tier: 6,
        },
      });
      await db.userGame.create({
        data: { userId: ownerId, gameId: game.id, completion, unlockedCount: 4, totalCount: 10 },
      });
    }
    const list = async (status?: 'termines' | 'restants') =>
      (await listGames({ sort: 'nom', page: 1, ownerId, status, tier: 6 }, ownerId)).games.map(
        (card) => card.name.replace(`${PREFIX} `, ''),
      );
    expect(await list()).toEqual(['légendaire commencé', 'légendaire fini']);
    expect(await list('termines')).toEqual(['légendaire fini']);
    expect(await list('restants')).toEqual(['légendaire commencé']);
  });

  it('filtre par console PlayStation, une liste partagée comptant pour chacune', async () => {
    const { ownerId } = await library();
    for (const [name, console] of [
      ['cross-gen', 'PS4/PS5'],
      ['ancien', 'PS3'],
    ] as const) {
      const game = await db.game.create({
        data: {
          platform: 'PSN',
          console,
          platformGameId: `${PREFIX}-${Math.random()}`,
          name: `${PREFIX} ${name}`,
          slug: `${PREFIX}-${Math.random().toString(36).slice(2)}`,
          totalAchievements: 10,
        },
      });
      await db.userGame.create({
        data: {
          userId: ownerId,
          gameId: game.id,
          completion: 50,
          unlockedCount: 5,
          totalCount: 10,
        },
      });
    }
    const names = async (console: string) =>
      (
        await listGames(
          { sort: 'nom', page: 1, ownerId, platform: 'PSN', consoles: [console] },
          ownerId,
        )
      ).games.map((game) => game.name);
    expect(await names('PS5')).toEqual([`${PREFIX} cross-gen`]);
    expect(await names('PS4')).toEqual([`${PREFIX} cross-gen`]);
    expect(await names('PS3')).toEqual([`${PREFIX} ancien`]);
  });

  it('ne montre que la version de la plateforme choisie, avec son avancement', async () => {
    const { ownerId } = await library();
    const familyKey = `${PREFIX}-${Math.random()}`;
    for (const [platform, console, completion] of [
      ['STEAM', null, 40],
      ['PSN', 'PS4/PS5', 100],
      ['PSN', 'PS3', 10],
    ] as const) {
      const game = await db.game.create({
        data: {
          platform,
          console,
          familyKey,
          platformGameId: `${PREFIX}-${Math.random()}`,
          name: `${PREFIX} partout`,
          slug: `${PREFIX}-${Math.random().toString(36).slice(2)}`,
          totalAchievements: 10,
        },
      });
      await db.userGame.create({
        data: { userId: ownerId, gameId: game.id, completion, unlockedCount: 1, totalCount: 10 },
      });
    }
    const user = { id: ownerId } as App.Locals['user'];
    const read = async (search: string, draw = false) =>
      (
        await shelfFromUrl(
          new URL(`http://localhost/jeux?q=partout&${search}`),
          user,
          undefined,
          draw,
        )
      ).games.map((game) => [game.platform, game.console, game.progress?.completion]);
    const steam = [['STEAM', null, 40]];

    expect(await read('')).toEqual([['PSN', 'PS4/PS5', 100]]);
    expect(await read('plateforme=STEAM')).toEqual(steam);
    expect(await read('plateforme=PS4')).toEqual([['PSN', 'PS4', 100]]);
    expect(await read('plateforme=PS3')).toEqual([['PSN', 'PS3', 10]]);
    expect(await read('plateforme=XONE')).toEqual([]);
    expect(await read('plateforme=STEAM&filtre=termines')).toEqual([]);
    expect(await read('plateforme=STEAM&filtre=restants')).toEqual(steam);
    // Fini sur PlayStation, il reste à finir sur Steam.
    expect(await read('', true)).toEqual([]);
    expect(await read('plateforme=STEAM', true)).toEqual(steam);
  });

  it('garde le niveau d’une carte quand la recherche ne vise qu’une version', async () => {
    const { ownerId } = await library();
    const family = `${PREFIX}-${Math.random()}`;
    const names = ['Royal', 'Classique'];
    for (const [index, platform] of (['STEAM', 'PSN'] as const).entries()) {
      const game = await db.game.create({
        data: {
          platform,
          platformGameId: `${PREFIX}-${Math.random()}`,
          name: `${PREFIX} ${names[index]}`,
          slug: `${PREFIX}-${Math.random().toString(36).slice(2)}`,
          totalAchievements: 10,
          familyKey: family,
        },
      });
      await db.userGame.create({
        data: {
          userId: ownerId,
          gameId: game.id,
          completion: 100,
          unlockedCount: 10,
          totalCount: 10,
        },
      });
    }
    const { games } = await listGames({ sort: 'nom', page: 1, ownerId, q: 'classique' }, ownerId);
    expect(games).toHaveLength(1);
    expect(games[0]?.copies).toBe(2);
  });

  it('retrouve les éditions malgré une inversion et trie les noms dans les deux sens', async () => {
    const { ownerId } = await library();
    const prefix = `${PREFIX}-${Math.random().toString(36).slice(2)}`;
    const names = [`${prefix} Skyrim Alpha`, `${prefix} Skyrim Zulu`];
    for (const [index, name] of names.entries()) {
      const game = await upsertGame({
        platform: 'STEAM',
        platformGameId: `${prefix}-${index}`,
        name,
      });
      await db.userGame.create({ data: { userId: ownerId, gameId: game.id } });
    }

    const filters = { sort: 'nom', page: 1, ownerId, q: 'skryim' } as const;
    const ascending = await listGames({ ...filters, direction: 'asc' }, ownerId);
    const descending = await listGames({ ...filters, direction: 'desc' }, ownerId);
    expect(ascending.games.map((game) => game.name)).toEqual(names);
    expect(descending.games.map((game) => game.name)).toEqual(names.toReversed());
  });

  it('garde les jeux cachés et non classés hors des fils publics', async () => {
    const { ownerId } = await library();
    await db.user.update({ where: { id: ownerId }, data: { isPublic: true } });
    const add = async (name: string, contentCheckedAt: Date | null, hidden: boolean) => {
      const game = await db.game.create({
        data: {
          platform: 'STEAM',
          platformGameId: `${PREFIX}-${Math.random()}`,
          name: `${PREFIX} ${name}`,
          slug: `${PREFIX}-${Math.random().toString(36).slice(2)}`,
          contentCheckedAt,
        },
      });
      const achievement = await db.achievement.create({
        data: { gameId: game.id, platformAchievementId: '0', name },
      });
      await db.userGame.create({
        data: {
          userId: ownerId,
          gameId: game.id,
          completion: 100,
          unlockedCount: 1,
          totalCount: 1,
          hidden,
          lastUnlockedAt: new Date(Date.now() + 60_000),
        },
      });
      await db.userAchievement.create({
        data: {
          userId: ownerId,
          achievementId: achievement.id,
          unlockedAt: new Date(Date.now() + 60_000),
        },
      });
    };
    await add('visible', new Date(), false);
    await add('secret', new Date(), true);
    await add('non classe', null, false);

    const feed = (await activityFeed()).map((row) => row.achievement.name);
    expect(feed).toContain('visible');
    expect(feed).not.toContain('secret');
    expect(feed).not.toContain('non classe');
    const cards = (await cardFeed()).map((row) => row.game.name);
    expect(cards).toContain(`${PREFIX} visible`);
    expect(cards).not.toContain(`${PREFIX} non classe`);
  });

  it('annonce le niveau et les exemplaires de chaque carte du fil', async () => {
    const { ownerId } = await library();
    await db.user.update({ where: { id: ownerId }, data: { isPublic: true } });
    // Deux plateformes, un seul jeu : une carte, deux exemplaires.
    const family = `${PREFIX}-${Math.random()}`;
    for (const [index, platform] of (['STEAM', 'PSN'] as const).entries()) {
      const game = await db.game.create({
        data: {
          platform,
          platformGameId: `${PREFIX}-${Math.random()}`,
          name: `${PREFIX} exemplaire ${index}`,
          slug: `${PREFIX}-${Math.random().toString(36).slice(2)}`,
          familyKey: family,
          tier: 4,
          contentCheckedAt: new Date(),
        },
      });
      await db.userGame.create({
        data: {
          userId: ownerId,
          gameId: game.id,
          completion: 100,
          unlockedCount: 10,
          totalCount: 10,
          lastUnlockedAt: new Date(),
        },
      });
    }

    const card = (await cardFeed()).find((row) => row.game.name.startsWith(`${PREFIX} exemplaire`));
    expect(card).toMatchObject({ copies: 2, game: { tier: 4 } });
  });

  it('garde au classement un joueur aux cartes sans succès lus', async () => {
    const { ownerId } = await library();
    const user = await db.user.update({ where: { id: ownerId }, data: { isPublic: true } });
    const row = (await collectors(10_000)).find((entry) => entry.handle === user.handle);
    expect(row).toMatchObject({ cards: 3, tiers: [2, 0, 0, 1, 0, 0], score: 0 });
  });

  it('classe aux succès selon leur rareté, avec le palier de chaque jeu en bonus', async () => {
    const result = await resolveIdentity(identity(), null);
    if (!result.ok) throw new Error('compte non créé');
    const userId = result.userId;
    const user = await db.user.update({ where: { id: userId }, data: { isPublic: true } });
    const play = async (
      platform: 'STEAM' | 'PSN',
      completion: number,
      rarities: (number | null)[],
      options: { familyKey?: string; hidden?: boolean } = {},
    ) => {
      const game = await db.game.create({
        data: {
          platform,
          platformGameId: `${PREFIX}-${Math.random()}`,
          name: `${PREFIX} score`,
          slug: `${PREFIX}-${Math.random().toString(36).slice(2)}`,
          totalAchievements: 10,
          familyKey: options.familyKey,
          contentCheckedAt: new Date(),
        },
      });
      await db.userGame.create({
        data: { userId, gameId: game.id, completion, totalCount: 10, hidden: options.hidden },
      });
      for (const [index, globalRarity] of rarities.entries()) {
        const achievement = await db.achievement.create({
          data: {
            gameId: game.id,
            platformAchievementId: `a${index}`,
            name: 'Succès',
            globalRarity,
          },
        });
        await db.userAchievement.create({
          data: { userId, achievementId: achievement.id, unlockedAt: new Date() },
        });
      }
    };
    const family = `${PREFIX}-${Math.random()}`;
    // Fini : un commun (5) et un très rare (50), doublés par le 100 % → 110.
    await play('STEAM', 100, [60, 3], { familyKey: family });
    // L'autre version du même jeu rapporte aussi : un moyen (10), doublé → 20. La carte, elle,
    // reste unique.
    await play('PSN', 100, [null], { familyKey: family });
    // À moitié : deux peu communs (10 + 10), +50 % → 30.
    await play('STEAM', 50, [30, 30]);
    // Sous le premier palier : un rare (25), sans bonus.
    await play('STEAM', 20, [10]);
    // Un jeu caché ne compte pas.
    await play('STEAM', 100, [1], { hidden: true });

    const row = (await collectors(10_000)).find((entry) => entry.handle === user.handle);
    expect(row).toMatchObject({ cards: 1, tiers: [1, 0, 0, 0, 0, 0], score: 185 });
    // Le détail retombe sur le total : 110 points de succès, 10 + 65 de paliers.
    const breakdown = {
      achievements: { common: 1, uncommon: 3, rare: 1, epic: 1 },
      steps: [
        { percent: 25, games: 0, bonus: 0 },
        { percent: 50, games: 1, bonus: 10 },
        { percent: 75, games: 0, bonus: 0 },
        { percent: 100, games: 2, bonus: 65 },
      ],
    };
    expect(row?.breakdown).toMatchObject(breakdown);
    // Les jeux qui rapportent le plus, versions additionnées ; le jeu caché n'y est pas.
    expect(row?.breakdown.best.map((game) => game.points)).toEqual([130, 30, 25]);
    expect(await userStats(userId)).toMatchObject({ points: 185, breakdown });
  });

  it('attribue une fois les cadres, et les garde', async () => {
    const { ownerId } = await library(7);
    await db.user.update({ where: { id: ownerId }, data: { isPublic: true } });

    await grantFrames();
    await grantFrames();
    const owned = await db.userFrame.findMany({ where: { userId: ownerId, frame: 'collector' } });
    expect(owned).toHaveLength(1);

    await db.userGame.deleteMany({ where: { userId: ownerId } });
    await grantFrames();
    expect(await db.userFrame.count({ where: { userId: ownerId, frame: 'collector' } })).toBe(1);
  });

  const names = (result: Awaited<ReturnType<typeof listGames>>) =>
    result.games.map((game) => game.name.replace(`${PREFIX} `, ''));

  it('garde le niveau de la carte quand on filtre par plateforme', async () => {
    const filters = await library();
    const steam = await listGames({ ...filters, platform: 'STEAM', tier: 4 }, filters.ownerId);
    expect(names(steam)).toEqual(['platine']);
  });

  it('place chaque carte selon son avancée vers l’exemplaire suivant', async () => {
    const filters = await library();
    expect(names(await listGames(filters, filters.ownerId))).toEqual([
      'platine',
      'or',
      'or seul',
      'presque',
      'debut',
    ]);
  });

  it('garde dans « Non 100 % » les cartes dont une autre version avance', async () => {
    const filters = await library();
    const unfinished = await listGames({ ...filters, status: 'restants' }, filters.ownerId);
    expect(names(unfinished)).toEqual(['presque', 'or', 'debut']);
  });
});

describe('lecture de la bibliothèque d’un profil', () => {
  /** Une bibliothèque de 30 familles : quelques-unes finies, les autres à peine commencées. */
  async function profile() {
    const result = await resolveIdentity(identity(), null);
    if (!result.ok) throw new Error('compte non créé');
    const userId = result.userId;
    const add = async (
      name: string,
      platform: 'STEAM' | 'PSN',
      completion: number,
      familyKey: string | undefined,
      at: Date | null,
      tier = 2,
    ) => {
      const game = await db.game.create({
        data: {
          platform,
          platformGameId: `${PREFIX}-${Math.random()}`,
          name: `${PREFIX} ${name}`,
          slug: `${PREFIX}-${Math.random().toString(36).slice(2)}`,
          totalAchievements: 10,
          familyKey,
          tier,
        },
      });
      await db.userGame.create({
        data: {
          userId,
          gameId: game.id,
          completion,
          unlockedCount: 0,
          totalCount: 10,
          lastUnlockedAt: at,
        },
      });
    };
    const key = () => `${PREFIX}-${Math.random()}`;
    const day = 86_400_000;
    const now = Date.now();
    // Deux familles finies, dont une sur deux plateformes.
    const finished = key();
    await add('fini', 'STEAM', 100, finished, new Date(now - 40 * day), 4);
    await add('fini', 'PSN', 100, finished, new Date(now - 39 * day), 4);
    await add('fini seul', 'PSN', 100, undefined, new Date(now - 30 * day), 3);
    // Vingt-huit familles inachevées, dont les plus récentes passent devant.
    for (let index = 0; index < 28; index++) {
      await add(`encours ${index}`, 'STEAM', 10 + index, key(), new Date(now - index * day));
    }
    // Une famille sans date, qui doit rester en fin de liste.
    await add('sans date', 'PSN', 5, key(), null);
    return userId;
  }

  const shape = (cards: { slug: string; tier: number; copies: number }[]) =>
    cards.map((card) => `${card.slug}|${card.tier}|${card.copies}`);

  it('rend les mêmes cartes que la bibliothèque entière, sans la lire', async () => {
    const userId = await profile();
    for (const showAdult of [false, true]) {
      const full = await visibleLibrary(userId, showAdult);
      const reduced = await profileCards(userId, showAdult);
      expect(shape(reduced.slice(0, 24))).toEqual(shape(full.slice(0, 24)));
      expect(shape(bestCards(reduced).slice(0, 8))).toEqual(shape(bestCards(full).slice(0, 8)));
      expect(reduced.length).toBeLessThan(full.length);
    }
  });
});

describe('pagination de la bibliothèque', () => {
  it('pagine les familles en base sans couper ni dupliquer une carte', async () => {
    const result = await resolveIdentity(identity(), null);
    if (!result.ok) throw new Error('compte non créé');
    const ownerId = result.userId;
    const tag = `${PREFIX}${Math.random().toString(36).slice(2, 8)}`;
    // 40 familles, dont la première existe sur Steam et PSN : 41 versions, 40 cartes.
    for (let index = 0; index < 40; index++) {
      const platforms = index === 0 ? (['STEAM', 'PSN'] as const) : (['STEAM'] as const);
      for (const platform of platforms) {
        const game = await db.game.create({
          data: {
            platform,
            platformGameId: `${PREFIX}-${Math.random()}`,
            name: `${tag} jeu ${String(index).padStart(2, '0')}`,
            slug: `${PREFIX}-${Math.random().toString(36).slice(2)}`,
            totalAchievements: 10,
            familyKey: `${tag}-${index}`,
            tier: 2,
          },
        });
        await db.userGame.create({
          data: {
            userId: ownerId,
            gameId: game.id,
            completion: 100,
            unlockedCount: 10,
            totalCount: 10,
          },
        });
      }
    }
    const first = await listGames({ sort: 'nom', page: 1, ownerId }, ownerId);
    const second = await listGames({ sort: 'nom', page: 2, ownerId }, ownerId);
    expect(first.total).toBe(40);
    expect(second.total).toBe(40);
    expect(first.games).toHaveLength(36);
    expect(second.games).toHaveLength(4);
    const names = [...first.games, ...second.games].map((card) => card.name);
    expect(names).toEqual(
      Array.from({ length: 40 }, (_, index) => `${tag} jeu ${String(index).padStart(2, '0')}`),
    );
    expect(first.games[0]).toMatchObject({ copies: 2, tier: 2 });
    expect(first.games[0]?.versions).toHaveLength(2);
  });
});

describe('jeux à acheter', () => {
  it('ne montre que les jeux qu’on n’a sous aucune version, avec leur boutique', async () => {
    const result = await resolveIdentity(identity(), null);
    if (!result.ok) throw new Error('compte non créé');
    const ownerId = result.userId;
    // Une étiquette propre au test : le catalogue contient aussi les jeux des autres tests.
    const tag = `${PREFIX} achat ${Math.random().toString(36).slice(2, 8)}`;
    const make = (
      name: string,
      platform: 'STEAM' | 'PSN' | 'XBOX',
      options: { family?: string; achievements?: number; tier?: number } = {},
    ) =>
      db.game.create({
        data: {
          platform,
          platformGameId: `${Math.floor(Math.random() * 1e6)}`,
          name: `${tag} ${name}`,
          slug: `${PREFIX}-${Math.random().toString(36).slice(2)}`,
          familyKey: options.family ?? null,
          totalAchievements: options.achievements ?? 10,
          tier: options.tier ?? null,
        },
      });
    const family = `${PREFIX}-famille-${Math.random()}`;
    const owned = await make('possédé', 'STEAM', { family });
    await make('autre version', 'PSN', { family });
    const rare = await make('rare', 'STEAM', { tier: 4 });
    const xbox = await make('xbox', 'XBOX', { tier: 2 });
    await make('sans succès', 'STEAM', { achievements: 0 });
    await db.userGame.create({ data: { userId: ownerId, gameId: owned.id } });

    const { games } = await listGames(
      { q: tag, sort: 'rarete', page: 1, ownerId, status: 'non-possedes' },
      ownerId,
    );
    expect(games.map((game) => [game.name, game.tier, game.store])).toEqual([
      [rare.name, 4, `https://store.steampowered.com/app/${rare.platformGameId}`],
      [xbox.name, 2, `https://www.xbox.com/search?q=${encodeURIComponent(xbox.name)}`],
    ]);
  });
});
