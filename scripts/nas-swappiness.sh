#!/bin/sh
# Le NAS n'a que 2 Go de mémoire : à 60 (réglage d'usine), il envoie trop tôt les programmes sur
# le disque, et les relire fait ramer. À 10, il ne le fait que s'il manque vraiment de mémoire.
# Le réglage se perd au redémarrage : une tâche planifiée le remet toutes les heures.
# Le site et sa base ont déjà le leur (mem_swappiness, docker-compose.nas.yml).
# Usage, sur le NAS : sudo sh scripts/nas-swappiness.sh [valeur]   (60 remet le réglage d'usine)
set -eu

VALUE="${1:-10}"
TARGET="${SWAPPINESS_FILE:-/proc/sys/vm/swappiness}"
CRONTAB="${CRONTAB_FILE:-/etc/config/crontab}"

case "$VALUE" in
  '' | *[!0-9]*) echo "Valeur attendue entre 0 et 100." >&2; exit 1 ;;
esac
[ "$VALUE" -le 100 ] || { echo "Valeur attendue entre 0 et 100." >&2; exit 1; }

echo "Avant : $(cat "$TARGET")"
echo "$VALUE" > "$TARGET"

[ -e "$CRONTAB.avant-swappiness" ] || cp "$CRONTAB" "$CRONTAB.avant-swappiness"
sed -i '/vm\/swappiness/d' "$CRONTAB"
if [ "$VALUE" -ne 60 ]; then
  # Un fichier sans retour à la ligne final collerait la nouvelle tâche à la dernière.
  [ -z "$(tail -c 1 "$CRONTAB")" ] || echo >> "$CRONTAB"
  echo "0 * * * * echo $VALUE > /proc/sys/vm/swappiness" >> "$CRONTAB"
fi
# Ce que fait QTS lui-même pour relire ses tâches planifiées (/etc/init.d/crond.sh).
${CRONTAB_CMD:-/usr/bin/crontab} "$CRONTAB"

echo "Après : $(cat "$TARGET")"
grep 'vm/swappiness' "$CRONTAB" || echo "Aucune tâche planifiée : réglage d'usine."
