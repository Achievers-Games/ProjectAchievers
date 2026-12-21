-- Les succès d'un joueur par classe de rareté, rangés à côté de chaque jeu possédé. Le score se
-- calculait à chaque lecture en parcourant tout le catalogue de succès (0,6 s pour un joueur sur
-- le NAS, 1,7 s pour le podium) ; il ne reste qu'à additionner ces colonnes.
--
-- La base les tient à jour elle-même : une synchronisation, un taux qui change, un compte délié,
-- une fusion de profils ou une décision de modération passent tous par ces déclencheurs.
ALTER TABLE "UserGame"
  ADD COLUMN "unlockedCommon" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "unlockedUncommon" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "unlockedRare" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "unlockedEpic" INTEGER NOT NULL DEFAULT 0;

-- Les seuils de `rarityClassOf` (`src/lib/score.ts`) : un test vérifie que les deux s'accordent.
CREATE FUNCTION achievement_rarity_class(rarity double precision) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE
    WHEN rarity IS NULL OR rarity <= 0 THEN 'uncommon'
    WHEN rarity > 50 THEN 'common'
    WHEN rarity >= 20 THEN 'uncommon'
    WHEN rarity >= 5 THEN 'rare'
    ELSE 'epic'
  END
$$;

-- Recompte des couples joueur et jeu, donnés en deux tableaux parallèles. Un recompte, pas une
-- addition : le résultat reste juste quel que soit l'ordre des écritures.
CREATE FUNCTION recount_user_games(users text[], games text[]) RETURNS void
LANGUAGE sql AS $$
  UPDATE "UserGame" ug
  SET "unlockedCommon" = c.common, "unlockedUncommon" = c.uncommon,
      "unlockedRare" = c.rare, "unlockedEpic" = c.epic
  FROM (
    SELECT k.user_id, k.game_id,
      count(*) FILTER (WHERE r.class = 'common')::int AS common,
      count(*) FILTER (WHERE r.class = 'uncommon')::int AS uncommon,
      count(*) FILTER (WHERE r.class = 'rare')::int AS rare,
      count(*) FILTER (WHERE r.class = 'epic')::int AS epic
    FROM unnest(users, games) AS k(user_id, game_id)
    LEFT JOIN LATERAL (
      SELECT achievement_rarity_class(a."globalRarity") AS class
      FROM "Achievement" a
      JOIN "UserAchievement" ua ON ua."achievementId" = a.id AND ua."userId" = k.user_id
      WHERE a."gameId" = k.game_id
    ) r ON true
    GROUP BY 1, 2
  ) c
  WHERE ug."userId" = c.user_id AND ug."gameId" = c.game_id
    AND (ug."unlockedCommon", ug."unlockedUncommon", ug."unlockedRare", ug."unlockedEpic")
      IS DISTINCT FROM (c.common, c.uncommon, c.rare, c.epic)
$$;

-- Un succès gagné, retiré, ou passé d'un profil à l'autre.
CREATE FUNCTION user_achievement_counts() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  users text[];
  games text[];
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT array_agg(p.u), array_agg(p.g) INTO users, games FROM (
      SELECT DISTINCT r."userId" AS u, a."gameId" AS g
      FROM after_rows r JOIN "Achievement" a ON a.id = r."achievementId"
    ) p;
  ELSIF TG_OP = 'DELETE' THEN
    SELECT array_agg(p.u), array_agg(p.g) INTO users, games FROM (
      SELECT DISTINCT r."userId" AS u, a."gameId" AS g
      FROM before_rows r JOIN "Achievement" a ON a.id = r."achievementId"
    ) p;
  ELSE
    -- Une date corrigée ou un succès fêté ne change aucun compte.
    SELECT array_agg(p.u), array_agg(p.g) INTO users, games FROM (
      SELECT DISTINCT r."userId" AS u, a."gameId" AS g
      FROM (
        (SELECT "userId", "achievementId" FROM after_rows
         EXCEPT SELECT "userId", "achievementId" FROM before_rows)
        UNION ALL
        (SELECT "userId", "achievementId" FROM before_rows
         EXCEPT SELECT "userId", "achievementId" FROM after_rows)
      ) r JOIN "Achievement" a ON a.id = r."achievementId"
    ) p;
  END IF;
  IF users IS NOT NULL THEN PERFORM recount_user_games(users, games); END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER user_achievement_counts_insert AFTER INSERT ON "UserAchievement"
  REFERENCING NEW TABLE AS after_rows
  FOR EACH STATEMENT EXECUTE FUNCTION user_achievement_counts();
CREATE TRIGGER user_achievement_counts_delete AFTER DELETE ON "UserAchievement"
  REFERENCING OLD TABLE AS before_rows
  FOR EACH STATEMENT EXECUTE FUNCTION user_achievement_counts();
CREATE TRIGGER user_achievement_counts_update AFTER UPDATE ON "UserAchievement"
  REFERENCING OLD TABLE AS before_rows NEW TABLE AS after_rows
  FOR EACH STATEMENT EXECUTE FUNCTION user_achievement_counts();

-- Un taux qui change de classe, un succès qui change de jeu ou que la plateforme supprime.
CREATE FUNCTION achievement_counts() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  users text[];
  games text[];
BEGIN
  IF TG_OP = 'DELETE' THEN
    SELECT array_agg(ug."userId"), array_agg(ug."gameId") INTO users, games
    FROM "UserGame" ug
    WHERE ug."gameId" IN (SELECT DISTINCT "gameId" FROM before_rows);
  ELSE
    SELECT array_agg(ug."userId"), array_agg(ug."gameId") INTO users, games
    FROM "UserGame" ug
    WHERE ug."gameId" IN (
      SELECT moved.game FROM before_rows b
      JOIN after_rows n ON n.id = b.id
      CROSS JOIN LATERAL (VALUES (b."gameId"), (n."gameId")) AS moved(game)
      WHERE n."gameId" <> b."gameId"
        OR achievement_rarity_class(n."globalRarity") <> achievement_rarity_class(b."globalRarity")
    );
  END IF;
  IF users IS NOT NULL THEN PERFORM recount_user_games(users, games); END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER achievement_counts_delete AFTER DELETE ON "Achievement"
  REFERENCING OLD TABLE AS before_rows
  FOR EACH STATEMENT EXECUTE FUNCTION achievement_counts();
CREATE TRIGGER achievement_counts_update AFTER UPDATE ON "Achievement"
  REFERENCING OLD TABLE AS before_rows NEW TABLE AS after_rows
  FOR EACH STATEMENT EXECUTE FUNCTION achievement_counts();

-- Un jeu qui entre dans la bibliothèque après ses succès (l'ordre d'une synchronisation), ou qui
-- change de profil.
CREATE FUNCTION user_game_counts() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  SELECT count(*) FILTER (WHERE r.class = 'common'), count(*) FILTER (WHERE r.class = 'uncommon'),
    count(*) FILTER (WHERE r.class = 'rare'), count(*) FILTER (WHERE r.class = 'epic')
  INTO NEW."unlockedCommon", NEW."unlockedUncommon", NEW."unlockedRare", NEW."unlockedEpic"
  FROM (
    SELECT achievement_rarity_class(a."globalRarity") AS class
    FROM "Achievement" a
    JOIN "UserAchievement" ua ON ua."achievementId" = a.id AND ua."userId" = NEW."userId"
    WHERE a."gameId" = NEW."gameId"
  ) r;
  RETURN NEW;
END $$;

CREATE TRIGGER user_game_counts BEFORE INSERT OR UPDATE OF "userId", "gameId" ON "UserGame"
  FOR EACH ROW EXECUTE FUNCTION user_game_counts();

-- L'existant, en une passe.
UPDATE "UserGame" ug
SET "unlockedCommon" = c.common, "unlockedUncommon" = c.uncommon,
    "unlockedRare" = c.rare, "unlockedEpic" = c.epic
FROM (
  SELECT ua."userId", a."gameId",
    count(*) FILTER (WHERE achievement_rarity_class(a."globalRarity") = 'common')::int AS common,
    count(*) FILTER (WHERE achievement_rarity_class(a."globalRarity") = 'uncommon')::int AS uncommon,
    count(*) FILTER (WHERE achievement_rarity_class(a."globalRarity") = 'rare')::int AS rare,
    count(*) FILTER (WHERE achievement_rarity_class(a."globalRarity") = 'epic')::int AS epic
  FROM "UserAchievement" ua
  JOIN "Achievement" a ON a.id = ua."achievementId"
  GROUP BY 1, 2
) c
WHERE ug."userId" = c."userId" AND ug."gameId" = c."gameId";
