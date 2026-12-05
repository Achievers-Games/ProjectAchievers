-- Les jeux de console sans version Steam repassent par la boutique : la plupart ont été lus
-- avant l'import des éditions Steam, et la recherche par nom échouait sur un tiret, un
-- deux-points ou ™ (« Test Drive Unlimited - Solar Crown »). La tâche des genres les relit
-- par lots et importe l'édition Steam retrouvée.
UPDATE "Game" g
SET "tagsCheckedAt" = NULL
WHERE g.platform <> 'STEAM'
  AND g."totalAchievements" > 0
  AND NOT EXISTS (
    SELECT 1 FROM "Game" s WHERE s.platform = 'STEAM' AND s."familyKey" = g."familyKey"
  );
