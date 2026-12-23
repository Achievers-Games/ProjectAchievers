/**
 * Les pages d'une longue liste à proposer depuis l'une d'elles : la première, la dernière, ses
 * voisines, et une sur dix. Chaque page est ainsi à deux liens de n'importe quelle autre, là où un
 * simple « suivant » demandait plus de cent étapes aux moteurs de recherche.
 */
export function pageLinks(current: number, total: number): number[] {
  return Array.from({ length: total }, (_, index) => index + 1).filter(
    (page) => page === 1 || page === total || page % 10 === 0 || Math.abs(page - current) <= 5,
  );
}
