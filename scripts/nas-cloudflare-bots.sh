#!/usr/bin/env bash
# Deux réglages WAF contre les robots qui font ramer le NAS (mesuré le 21/12/2026) :
# - un robot déguisé en Chrome 152-154 suivait ~23 000 fois par jour les liens « Se connecter
#   avec… » (/auth/*/start) : défi Cloudflare sur ces adresses quand on n'arrive pas d'une page du
#   site, sauf robots vérifiés (Google doit y lire le `noindex`). Un joueur qui clique sur le
#   bouton envoie l'origine du site (Referrer-Policy) et ne voit aucun défi ;
# - Amzn-SearchBot lisait ~8 600 pages par jour sans visiteur en retour : ajouté au blocage.
# Le jeton reste sur le NAS ; l'appel part du conteneur du site, qui a Node.
# Usage : bash scripts/nas-cloudflare-bots.sh
set -euo pipefail

DIR="${NAS_DIR:-/share/CACHEDEV1_DATA/project-achievers}"
if [ -n "${NAS_HOST:-}" ]; then
  SSH=(ssh -i "${NAS_KEY:-$HOME/.ssh/pa_nas}" -o IdentitiesOnly=yes "$NAS_HOST")
else
  SSH=(ssh nas-achievers)
fi

"${SSH[@]}" ". /etc/profile; cd '$DIR' && t=\$(grep '^CLOUDFLARE_API_TOKEN=' .env | tail -1 | cut -d= -f2-) && docker exec -i -e CF_TOKEN=\"\$t\" project-achievers-site-1 node --input-type=module -" <<'EOF'
const api = async (path, init = {}) => {
  const response = await fetch(`https://api.cloudflare.com/client/v4/${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${process.env.CF_TOKEN}`, 'Content-Type': 'application/json' },
  });
  const body = await response.json();
  if (!body.success) throw new Error(`${path} : ${JSON.stringify(body.errors)}`);
  return body.result;
};

const [zone] = await api('zones?name=achievers.games');
const ruleset = await api(`zones/${zone.id}/rulesets/phases/http_request_firewall_custom/entrypoint`);
const url = `zones/${zone.id}/rulesets/${ruleset.id}/rules`;

// 1. Amzn-SearchBot dans la règle de blocage des robots.
const block = ruleset.rules.find((r) => r.action === 'block');
if (!block) throw new Error('Règle de blocage des robots introuvable');
const amazon = '(lower(http.user_agent) contains "amzn-searchbot")';
if (block.expression.includes(amazon)) {
  console.log('Amzn-SearchBot : déjà bloqué.');
} else {
  await api(`${url}/${block.id}`, {
    method: 'PATCH',
    body: JSON.stringify({
      action: block.action,
      expression: `${block.expression} or ${amazon}`,
      description: block.description,
      enabled: block.enabled,
    }),
  });
  console.log('Amzn-SearchBot : ajouté au blocage.');
}

// 2. Défi sur les débuts de connexion venus d'ailleurs que du site, sauf robots vérifiés.
const LOGIN = 'Défi sur les débuts de connexion, sauf robots vérifiés';
const login =
  '(http.request.uri.path contains "/auth/" and ends_with(http.request.uri.path, "/start")' +
  ' and not starts_with(http.referer, "https://achievers.games/") and not cf.client.bot)';
const existing = ruleset.rules.find((r) => r.description === LOGIN);
const rule = { action: 'managed_challenge', expression: login, description: LOGIN, enabled: true };
if (existing && existing.expression === login) {
  console.log('Connexion : déjà en place.');
} else if (existing) {
  await api(`${url}/${existing.id}`, { method: 'PATCH', body: JSON.stringify(rule) });
  console.log('Connexion : règle mise à jour.');
} else {
  await api(url, { method: 'POST', body: JSON.stringify(rule) });
  console.log('Connexion : règle ajoutée.');
}
EOF
