# Project Achievers

Site web communautaire pour les chasseurs de succès : la progression se synchronise automatiquement depuis Steam, Discord, Google, Xbox, PlayStation, RetroAchievements, Epic et Blizzard, avec profils publics, comparaison, classement, guides et discussions.

## Stack

| Couche          | Choix                                                     |
| --------------- | --------------------------------------------------------- |
| Application     | SvelteKit 3, Svelte 5, `adapter-node`                     |
| Base de données | PostgreSQL, Prisma                                        |
| Synchronisation | File de tâches pg-boss, progression en Server-Sent Events |
| Style           | Tailwind, tokens CSS dans `src/app.css`                   |
| Tests           | Vitest (intégration sur Postgres réel), Playwright        |

## Démarrer

Node 22 ou plus est requis. Copie `.env.example` vers `.env` et remplis `ENCRYPTION_KEY` avec 32 octets en hexadécimal :

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Puis :

```bash
npm install
npm run dev:db
```

Dans un second terminal :

```bash
npx prisma migrate deploy
npm run dev
```

`npm run dev:db` lance un PostgreSQL local sans Docker, sur le port 5433. Le site est sur
<http://localhost:3000>.

## Vérifier

```bash
npm run check
npm run lint
npm test
npm run test:e2e
```

`npm test` et `npm run test:e2e` recréent une base séparée, `achievers_test`, avec des données de
démonstration. La base de développement ne contient que de vraies données, et le serveur peut rester
allumé pendant les tests.

## Éditions des guides officiels

Pour ajouter une édition, place son fichier Markdown sous `src/lib/guides/locales/<langue>/`
en reprenant le chemin du fichier français, son identifiant de jeu et, pour les guides de
succès, les identifiants `@@`. Garde les mêmes cases dans le même ordre pour conserver le suivi.
Le site affiche l'édition de la langue choisie si elle existe, ou le guide original.

Pour reprendre un libellé vérifié dans le jeu, utilise `{{terme:Nom anglais}}` avec une entrée
du glossaire du jeu dans `src/lib/server/guide-terms/`. Vérifie les noms de succès sur la plateforme.

## Comptes de jeu

Un fournisseur sans configuration est simplement masqué ou indiqué comme non activé.

| Compte            | Connexion                          | Configuration                                  | Redirection à déclarer            |
| ----------------- | ---------------------------------- | ---------------------------------------------- | --------------------------------- |
| Steam             | OpenID                             | `STEAM_API_KEY`                                | aucune                            |
| Discord           | OAuth 2 + PKCE                     | `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`   | `{ORIGIN}/auth/discord/callback`  |
| Google            | OpenID Connect + PKCE              | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`     | `{ORIGIN}/auth/google/callback`   |
| Xbox              | Microsoft Entra + PKCE             | `XBOX_CLIENT_ID`, `XBOX_CLIENT_SECRET`         | `{ORIGIN}/auth/xbox/callback`     |
| PlayStation       | Identifiant PSN + code dans la bio | `PSN_SERVICE_NPSSO`                            | aucune                            |
| RetroAchievements | OpenID                             | `RETRO_API_KEY`                                | aucune                            |
| Epic              | OAuth 2 + PKCE                     | `EPIC_CLIENT_ID`, `EPIC_CLIENT_SECRET`         | `{ORIGIN}/auth/epic/callback`     |
| Blizzard          | OAuth 2                            | `BLIZZARD_CLIENT_ID`, `BLIZZARD_CLIENT_SECRET` | `{ORIGIN}/auth/blizzard/callback` |

Les comptes se synchronisent à la liaison, puis automatiquement toutes les 24 heures.

Les visites déclenchent aussi une synchronisation plus fréquente. Sur Steam, les jeux récents
sont relus même si leur temps de jeu n'a pas changé ; les autres sont revérifiés au moins toutes
les 24 heures lors d'une synchronisation. Le bouton d'actualisation applique la même sélection.
Seule une lecture réussie des succès repousse la prochaine vérification.

**Un profil, plusieurs comptes** : chaque compte lié ouvre le même profil. Lier un compte qui
appartient déjà à un autre profil propose de fusionner les deux, après confirmation. Un e-mail ou un
pseudo identique ne rattache jamais rien automatiquement.

**PlayStation** : Sony n'a pas d'API publique. Le site passe par l'API non officielle via `psn-api`
et un compte de service dédié, jamais par le NPSSO d'un joueur. Le joueur prouve qu'il possède le
profil avec un code temporaire dans sa bio. Ses trophées doivent être publics. Le NPSSO du compte de
service expire et doit être renouvelé à la main : Sony annonce 60 jours, mais il peut mourir avant.
Les administrateurs reçoivent une notification trois semaines avant l'échéance estimée, puis dès
que Sony le refuse. Pour le renouveler, se connecter au compte de service sur
`https://ca.account.sony.com/api/v1/ssocookie`, copier la valeur `npsso` et la coller dans
« Jeton PSN du site » sur `/moderation`. Sony la vérifie avant qu'elle remplace l'ancienne, sans
redémarrage.

**Xbox** : l'application Entra doit accepter les comptes Microsoft personnels. Microsoft peut exiger
une approbation pour l'accès à Xbox Live.

## Déployer

```bash
docker compose up -d --build
```

`docker-compose.yml` lit `POSTGRES_PASSWORD`, `ORIGIN`, `ENCRYPTION_KEY` et les clés des fournisseurs.
Les migrations s'appliquent au démarrage. Le serveur écoute sur le port 3000 et doit rester derrière
un proxy HTTPS. S'il est le seul proxy devant le site, définis aussi `ADDRESS_HEADER=X-Forwarded-For`
et `XFF_DEPTH=1` pour que les limites de débit voient la vraie adresse des visiteurs.

Le site tourne en **un seul processus** : limites de débit et événements temps réel vivent en mémoire.

### Rareté des cartes

Toutes les versions d'une même famille de jeux partagent une rareté. Le calcul prend le taux
du succès le plus rare de chaque liste, moyenne les listes d'une même plateforme, puis moyenne
les plateformes à poids égal. Les taux absents, nuls ou hors de 0–100 % sont exclus. S'il n'existe
aucun taux exploitable, le nombre moyen de succès par plateforme sert de recours. Les seuils
Bronze à Légendaire restent ceux de `src/lib/collection.ts`.

La rareté évolue avec les données de synchronisation, indépendamment des comptes liés par le
joueur. Terminer d'autres versions ajoute des exemplaires ×2, ×3 puis ×4 ; chaque jeu ne compte
qu'une fois au classement des collections. La modération peut séparer les éditions non
équivalentes : le calcul recalcule alors les deux familles.

Sur le TS-233, imports et maintenance partagent `BACKGROUND_CONCURRENCY=2` : deux traitements
lourds au plus, pour que les plateformes d'un même bouton avancent de front. Le suivi Steam en
direct a son propre créneau. Les imports passent avant la maintenance en attente, et rendent leur
créneau tous les vingt jeux. `SYNC_CONCURRENCY` et `SYNC_GAME_CONCURRENCY` valent `1` sur le NAS,
`STEAM_CONCURRENCY` vaut `4`.
`BLIZZARD_DETAILS_PER_RUN=50` borne le remplissage horaire des détails WoW.

Les logs `Charge serveur` indiquent la mémoire au début et à la fin des tâches, leur durée, puis
toutes les minutes le tas JavaScript, la mémoire résidente et le retard de la boucle Node. Le
niveau passe à `warn` au-delà de 80 % du tas ou d'une seconde de retard. La limite mémoire du
conteneur reste à 512 Mo et celle du tas à 320 Mo : ces mesures servent à vérifier les pics après
déploiement, avant d'envisager un worker séparé et son budget mémoire supplémentaire.

L'accueil, le classement, la saison et le classement global de la communauté partagent un cache
mémoire public de 15 secondes, limité à douze clés. Les écritures qui touchent des données
publiques, les synchronisations et les recalculs de rareté l'invalident ; les données
personnelles restent lues par requête. La bannière de progression utilise une requête dédiée
qui ne renvoie qu'un jeu. Après une synchro, les relectures ciblent `app:sync` et regroupent les
événements rapprochés. Les animations de cartes sont suspendues hors écran et dans les onglets
masqués. L'en-tête `Server-Timing` mesure la durée des pages ; les rendus dépassant 500 ms sont
journalisés avec leur route, sans paramètres ni identité du visiteur.

### Changer la clé de chiffrement

`ENCRYPTION_KEY` chiffre les jetons Xbox des joueurs et les secrets de webhook des partenaires.
Pour la remplacer sans rien perdre :

1. génère une nouvelle clé, mets-la dans `ENCRYPTION_KEY` et déplace l'ancienne dans
   `ENCRYPTION_KEY_PREVIOUS` (plusieurs anciennes clés se séparent par des virgules) ;
2. redéploie avec `bash scripts/deploy-nas.sh` : tout reste lisible, et le balayage horaire
   rechiffre ce qui était sous l'ancienne clé ;
3. quand le journal `Chiffrement` n'annonce plus rien « sous une ancienne clé », vide
   `ENCRYPTION_KEY_PREVIOUS` et redéploie.

La clé IndexNow du site est dérivée de `ENCRYPTION_KEY` : elle change avec elle, sans action.

### Sauvegardes surveillées

Le site lit le dossier des sauvegardes (`BACKUP_DIR`, monté en lecture seule sur le NAS). Si la
plus récente a plus de 36 heures, les administrateurs reçoivent une notification, une fois par
jour, et le journal `Sauvegarde` le signale.

### Formulaire de contact et email

`/contact` envoie chaque message par SMTP à `CONTACT_INBOX` (par défaut `SMTP_FROM`) avec l'adresse
du visiteur en `Reply-To`, pour pouvoir répondre directement. Trois messages par heure et par IP,
plus un champ piège contre les robots. Sans configuration SMTP, la page invite à écrire directement à
`contact@achievers.games`.

```dotenv
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=contact@achievers.games
SMTP_PASS=mot-de-passe-application
SMTP_FROM=contact@achievers.games
SMTP_FROM_NAME=Project Achievers
CONTACT_INBOX=contact@achievers.games
```

Avec Gmail, `SMTP_PASS` est un **mot de passe d'application** (compte Google avec validation en deux
étapes), pas le mot de passe du compte. Sur le NAS, `bash scripts/nas-smtp.sh` écrit ces valeurs dans
le `.env`.

### Déjà prêt pour l'ouverture publique

✅ `src/routes/confidentialite` est complet — toutes les sections (données, droits, traduction, etc.) sont traduites en 8 langues et affichent l'identité de l'éditeur (`contact@achievers.games`).

✅ Sauvegardes quotidiennes — sur le NAS, **Hybrid Backup Sync 3 (HBS 3)** écrit vers votre Google Drive ; 14 derniers dump sont conservés et restaurables avec `pg_restore`.

✅ Rôle moderator — votre compte `Basic` dispose déjà du rôle `MODERATOR` pour accéder à `/moderation`.

### Sur le NAS

La production tourne sur un QNAP TS-233 avec `docker-compose.nas.yml`, exposée par Cloudflare Tunnel
sans port ouvert. Le code, le fichier `.env` et les sauvegardes sont dans
`/share/CACHEDEV1_DATA/project-achievers`.

La CI publie une image ARM64 pour chaque commit de `main` qui passe les tests. Le workflow `Deploy`
se déclenche après la réussite de `CI` et contacte le NAS en SSH par le tunnel Cloudflare
`ssh.achievers.games`. `scripts/receive-image.sh` télécharge l'image identifiée par le SHA complet,
recrée uniquement le site, puis vérifie la version et les pages de production. Le NAS n'interroge
plus le registre en boucle : aucun service `deployer` n'est nécessaire.

La clé SSH de GitHub est limitée à cette commande de réception, sans shell ni redirection de ports.
Les secrets du dépôt sont `NAS_SSH_KEY`, `CF_ACCESS_CLIENT_ID` et `CF_ACCESS_CLIENT_SECRET`.
Le jeton Cloudflare « GitHub Actions Achievers » est autorisé par une politique Service Auth de
l'application « SSH Achievers » ; il doit être renouvelé avant son expiration annuelle.
Installer le script sur le NAS et la clé restreinte avant d'activer le workflow. L'adresse SSH et la
clé publique du serveur sont épinglées dans le workflow. Un verrou NAS sérialise les réceptions ;
le déploiement n'est pas interrompu si une nouvelle CI démarre.
La règle WAF de défi des hébergeurs cloud exclut uniquement `ssh.achievers.games` : les runners
GitHub ne peuvent pas résoudre ce défi navigateur. `scripts/nas-cloudflare-previews.sh` conserve
cette exception ; Cloudflare Access et l'authentification SSH restent nécessaires sur ce nom.

Pour mettre en ligne à la main — nécessaire pour un changement de ce fichier compose ou du `.env`,
que le déploiement automatique ne transporte pas — avec la clé SSH `~/.ssh/pa_nas` :

```bash
bash scripts/deploy-nas.sh
```

Le NAS doit avoir été autorisé une fois avec un jeton GitHub `read:packages`, par
`bash scripts/nas-ghcr-login.sh`. Pour tester du code non commité, ou si GitHub est indisponible,
`NAS_BUILD=1 bash scripts/deploy-nas.sh <ref>` reconstruit l'image sur le NAS.

`bash scripts/deploy-nas.sh <sha>` épingle une image plus ancienne : c'est le retour en arrière, que
le prochain commit de `main` remplacera. Le workflow `Deploy` peut aussi être lancé à la main avec
le SHA complet d'une image déjà publiée. Pour suspendre les déploiements automatiques, désactiver
le workflow `Deploy` dans GitHub Actions ; le site continue de fonctionner.

Une sauvegarde de la base est écrite chaque jour dans `backups/`, 14 jours sont conservés. Sur le NAS,
c'est **Hybrid Backup Sync 3 (HBS 3)** qui écrit vers votre Google Drive : les 14 derniers dump sont
conservés et peuvent être restaurés avec la commande `pg_restore` indiquée ci‑dessous.

```bash
docker exec -i project-achievers-db-1 pg_restore -U achievers -d achievers --clean --if-exists < backups/achievers-AAAA-MM-JJ.dump
```

## Migrations

Prisma applique les migrations dans l'ordre de leur nom. Celles du dépôt portent des dates en
avance sur le calendrier, une par jour (`20261203000000_…`) : une migration nommée à l'heure réelle
se classerait avant elles. Crée-les toujours avec `npm run db:migrate`, jamais avec
`prisma migrate dev` seul : le script `scripts/migration-order.mjs` renomme la nouvelle migration
au jour qui suit la dernière, avant de l'appliquer. Ne renomme jamais une migration déjà publiée :
la production retient les noms de celles qu'elle a appliquées.

## Structure

```
prisma/                    Schéma et migrations
src/hooks.server.ts        Sessions, limites de débit, en-têtes, démarrage des tâches
src/lib/server/providers/  Authentification Steam, Discord, Google, Xbox, PSN, Retro, Epic, Blizzard
src/lib/server/sync/       Synchronisation par plateforme et file de tâches
src/lib/server/queries/    Lectures partagées entre les pages
src/routes/                Pages et points d'accès
e2e/                       Tests Playwright
```
