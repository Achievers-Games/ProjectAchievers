-- Les guides de jeu déjà mis en forme : les refaire à chaque visite occupait le processeur du NAS
-- 0,2 à 0,4 s, pendant que les autres pages attendaient.
CREATE TABLE "GuideHtml" (
    "guideId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "html" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GuideHtml_pkey" PRIMARY KEY ("guideId", "key")
);

ALTER TABLE "GuideHtml" ADD CONSTRAINT "GuideHtml_guideId_fkey" FOREIGN KEY ("guideId") REFERENCES "Guide"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Un texte modifié ou supprimé ne laisse pas sa copie derrière lui, d'où que vienne l'écriture.
CREATE FUNCTION guide_html_forget() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM "GuideHtml" WHERE "guideId" = NEW.id;
  RETURN NULL;
END $$;

CREATE TRIGGER guide_html_forget AFTER UPDATE ON "Guide"
  FOR EACH ROW WHEN (OLD."contentMd" IS DISTINCT FROM NEW."contentMd")
  EXECUTE FUNCTION guide_html_forget();
