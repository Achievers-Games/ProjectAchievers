// Star Wars Jedi: Fallen Order, Vivante : une passe WebGL2 sur les pixels du library hero, découpés en plans
// (fond, personnages, Cal), en pièces rigides et en tissus. Contrat du site : mount(canvas, niveau) rend l'arrêt.
// Fabriqué par tools/cards-v3/flow-jedi-build.py puis flow-jedi-layers.py (images) ; ce fichier est la source.
(() => {
  const folder = new URL('.', document.currentScript.src);
  const W = 1292,
    H = 604,
    LOOP = 48,
    TAU = Math.PI * 2;
  const vs = `#version 300 es
in vec2 p; out vec2 uv; void main(){ uv = p * .5 + .5; uv.y = 1. - uv.y; gl_Position = vec4(p, 0, 1); }`;
  const fs = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o;
uniform sampler2D motion, flow, calp, parts, fg, ring, tie, back, mid, zmap, pieces, pid;
uniform vec3 PT[8];   // pièces rigides : angle, décalage x, y
const vec2 PV[8] = vec2[8](vec2(418.0,140.0),vec2(808.0,420.0),vec2(682.0,172.0),vec2(468.0,334.0),vec2(770.0,250.0),vec2(835.0,282.0),vec2(752.0,326.0),vec2(752.0,326.0));
uniform float sh, el, head, flare, wake, chest, gust;
uniform vec4 EY[6]; uniform vec2 EA[6];   // yeux : centre, demi-axes de l'ouverture ; angle, fermeture (0 ouvert … 1 fermé)
uniform float sisH, cereL, greezA, trpS, bdH, bdT, cereB, greezB, ship, walk, holo;
uniform float t, light; uniform vec2 ptr, cam; uniform vec2 res;
// Tirs : segment du trait dans son plan (début, bout), couleur et largeur, plan de parallaxe, groupe
// (0 : plan des TIE, derrière les personnages ; 1 : plan des personnages du fond), éclair au canon.
uniform vec4 BA[8]; uniform vec4 BK[8]; uniform vec4 BF[8]; uniform vec2 BM[8]; uniform vec2 BU[8]; uniform vec3 BC[8]; uniform vec2 RC; uniform float shake; uniform vec4 SP; uniform vec4 SR;   // SR : direction du rebond, axe de la lame ; étincelle de déviation : point (plan de Cal), force, âge
const float TAU = 6.2831853;
const vec3 GA[141] = vec3[141](__GA__);
const vec3 GB[141] = vec3[141](__GB__);
const vec2 TIES[6] = vec2[6](__TIES__);
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float flick(float s){ return .5*sin(TAU*(5.*t/8.+s)) + .3*sin(TAU*(13.*t/8.+2.1*s)) + .2*sin(TAU*(29.*t/8.+.7*s)); }
vec2 rot(vec2 p, vec2 c, float a){ float co = cos(a), si = sin(a); p -= c; return c + vec2(p.x*co - p.y*si, p.x*si + p.y*co); }
// Pivot rigide dans une ellipse, raccord doux au-delà : pas de coupe, pas de bord.
float zone(vec2 p, vec2 c, vec2 r, float f){ return 1. - smoothstep(1., f, length((p - c) / r)); }
vec2 swivel(vec2 p, vec2 pv, vec2 c, vec2 r, float a){ return rot(p, pv, -a * zone(p, c, r, 1.5)); }
const vec2 S = vec2(615., 400.), E = vec2(632., 492.);
vec2 armInv(vec2 p){ vec2 u = rot(p, S, -sh); vec2 f = rot(u, E, -el); float w = smoothstep(655., 600., f.x); return mix(u, f, w); }
vec2 armFwd(vec2 p){ return rot(rot(p, E, el), S, sh); }
float beyondFade(vec2 p, vec2 a, vec2 b){ vec2 d = b - a; float L = length(d); float k = dot(p - a, d) / L; return exp(-(max(-k, 0.) + max(k - L, 0.)) / 14.); }
float segd(vec2 p, vec2 a, vec2 b){ vec2 d = b - a; float k = clamp(dot(p - a, d) / dot(d, d), 0., 1.); return length(p - a - k * d); }
// La lueur : un fondu vers la couleur de la lame, a(d) * fond + b(d), le profil mesuré sur la peinture.
// GA : côté gauche de la lame, GB : côté droit (profils mesurés séparément).
vec3 glowS(float d, float side){ float x = clamp(d, 0., 139.999); int i = int(x); return mix(mix(GA[i], GA[i + 1], fract(x)), mix(GB[i], GB[i + 1], fract(x)), side); }
float sideOf(vec2 p, vec2 a, vec2 b){ vec2 u = normalize(b - a); return clamp((dot(p - a, vec2(-u.y, u.x)) + 2.) / 4., 0., 1.); }
const vec2 TIP = vec2(200.76, 154.35), END = vec2(453.96, 424.59);
// Cadre élargi des plans (40 px de marge à gauche et à droite, 8 en haut et en bas).
vec2 P(vec2 p){ return (p + vec2(40., 8.)) / vec2(1372., 620.); }
// Clignement : les paupières sont la peau juste au-dessus et au-dessous de l'ouverture de l'œil, qui glisse
// sur l'ouverture en suivant sa courbe (la supérieure descend, l'inférieure remonte à peine). Rien ne bouge autour.
vec3 lidAt(sampler2D tx, bool pad, vec2 w){ return texture(tx, pad ? P(w) : w / res).rgb; }
vec3 lid(sampler2D tx, bool pad, vec3 col, vec2 p, vec4 E, vec2 A){
  float k = A.y;
  if (k < .002) return col;
  k = 1. - pow(1. - k, 1.6);                          // fermeture visible dès le début, répartie
  vec2 q = rot(p, E.xy, -A.x) - E.xy;
  float u = q.x / E.z;
  if (abs(u) >= 1.) return col;
  // L'ouverture seule (un demi-pixel de marge en haut pour emporter le trait de cils) : le sourcil au-dessus ne bouge jamais.
  float hc = E.w * sqrt(1. - u * u), top = -hc - .9, bot = hc + .6, H = bot - top;
  float yl = top + k * H * .82, yb = bot - k * H * .18;
  // Teinte : la peau de la joue juste sous l'œil, à la même abscisse (garde le dégradé gauche-droite et le grain),
  // un peu assombrie vers le pli ; jamais plus sombre que 1,35 fois le trait de cils (l'œil dans l'ombre reste lisible).
  vec3 lo = lidAt(tx, pad, rot(E.xy + vec2(q.x, bot + 2.2 + .4 * (yl - q.y)), E.xy, A.x));
  vec3 lo2 = lidAt(tx, pad, rot(E.xy + vec2(q.x * .9, bot + 3.4), E.xy, A.x));
  vec3 skin = mix(lo, lo2, .4) * mix(.8, .96, smoothstep(top, top + 2.2, q.y));
  skin = max(skin, vec3(.11, .07, .07));
  float side = smoothstep(1., .82, abs(u));
  float mu = smoothstep(top - .5, top + .5, q.y) * (1. - smoothstep(yl - .5, yl + .5, q.y)) * side;
  float ml = smoothstep(yb - .5, yb + .5, q.y) * (1. - smoothstep(bot - .5, bot + .5, q.y)) * side;
  col = mix(col, skin, mu);
  col = mix(col, lo, ml);
  // Cils : une ligne courbe fine au bord de la paupière qui descend, nette surtout une fois fermée.
  float lash = (1. - smoothstep(0., .9, abs(q.y - yl))) * smoothstep(.35, .85, k) * side;
  return col * (1. - .55 * lash);
}
// Décalage de parallaxe d'un plan : m px pour le pointeur au bord, 40 % en vertical.
vec2 PS(float m){ return cam * vec2(m, .4 * m); }
// L'étincelle au contact d'un tir dévié, par-dessus la lame, en photo (aucun contour) : un cœur blanc surexposé
// de 9 px au bord orangé doux, un halo orange et rose serré mélangé normalement (visible sur ciel clair), et
// 12 étincelles fines comme des cheveux, en éventail vers le ciel, freinées et qui tombent un peu.
vec3 sparkAt(vec3 col, vec2 V){
  float age = SP.w;
  if (SP.z <= 0. || age > .6) return col;
  vec2 e = V - PS(10.) - SP.xy;
  float r = length(e);
  vec2 ax = normalize(SR.zw), nx = vec2(-ax.y, ax.x), ro = normalize(SR.xy);
  float al = dot(e, ax), ac = dot(e, nx);
  // fumée pâle, très légère, qui gonfle et monte en 400 ms
  float sa = clamp(age / .4, 0., 1.);
  vec2 sc = e - vec2(-6., -22.) * sa;
  col = mix(col, vec3(.88, .86, .84), exp(-dot(sc, sc) / (2. * pow(8. + 26. * sa, 2.))) * .22 * (1. - sa) * smoothstep(0., .05, age));
  // la lame s'embrase : un renflement lumineux qui court de 60 px de chaque côté en 120 ms
  float run = 8. + 60. * clamp(age / .12, 0., 1.);
  float bulge = exp(-abs(ac) / (1.6 + 1.8 * exp(-age / .06))) * (1. - smoothstep(run * .5, run, abs(al))) * exp(-age / .14);
  col = mix(col, vec3(1., .98, .95), clamp(bulge * 1.3, 0., 1.));
  // impact : 70 ms d'image forte, cœur blanc surexposé ~26 px, bord orangé, halo serré
  float hit = 1. - smoothstep(.05, .1, age);
  float halo = exp(-r * r / (2. * 13. * 13.)) * (1. - smoothstep(.05, .18, age));
  col = mix(col, vec3(1., .55, .3), halo * .6);
  col += vec3(1., .45, .2) * exp(-r / 10.) * .45 * hit;
  col = mix(col, vec3(1., .72, .4), (1. - smoothstep(5., 19., r)) * hit);   // dégradés larges : pas de cerne
  col = mix(col, vec3(1.), (1. - smoothstep(3., 12., r)) * hit);
  // 32 étincelles : 1 px à la tête presque blanche, effilées jusqu'à rien, queue orange qui s'éteint, longueur
  // proportionnelle à la vitesse, directions toutes différentes (réparties puis décalées), léger scintillement.
  // 5 retombent le long de la lame.
  for (int i = 0; i < 32; i++) {
    float fi = float(i);
    float lane = step(27., fi);
    float an = atan(ro.y, ro.x) + ((fi + .3 + .4 * h(vec2(fi, 9.))) / 27. - .5) * 2.6;
    vec2 u = mix(vec2(cos(an), sin(an)), normalize(ax + nx * ((fi - 29.) * .07)), lane);
    float sp = mix(140. + 880. * h(vec2(fi * 1.7, 4.)), 50. + 25. * (fi - 27.), lane);
    float dr = 5. + 5. * h(vec2(fi, 5.));
    float life = .25 + .35 * h(vec2(fi, 8.));
    float ta = min(age, life);
    float dist = sp * (1. - exp(-dr * ta)) / dr;
    vec2 head = u * (6. + dist) + vec2(0., 260. * ta * ta);
    float vel = sp * exp(-dr * ta);
    float len = min(clamp(vel * .055, 6., 45.), dist + 1.);   // la traînée naît avec l'étincelle
    vec2 tail = head - normalize(u * vel + vec2(0., 520. * ta)) * len;
    float fade = 1. - smoothstep(life * .55, life, age);
    float tw = .75 + .25 * sin(age * 95. + fi * 2.3);
    vec2 d = tail - head; float k = clamp(dot(e - head, d) / dot(d, d), 0., 1.);
    float dd = length(e - head - k * d);
    float w = .55 * (1. - k);                                  // effilée : 1 px à la tête, rien à la queue
    float line = (1. - smoothstep(w, w + .7, dd)) * (1. - k) * fade * tw * step(dot(e - head, d), dot(d, d));
    vec3 c0 = mix(vec3(1., .98, .88), vec3(1., .7, .3), clamp(age / life, 0., 1.));
    col = mix(col, mix(c0, vec3(.9, .32, .05), smoothstep(.1, .8, k)), clamp(line, 0., 1.));
  }
  return col;
}
// Un trait de blaster : cœur presque blanc, bord coloré, lueur serrée qui n'éclaire pas le décor ;
// la queue s'efface. Éclair au canon : un point chaud bref, quelques px.
vec3 bolts(vec3 col, vec2 V, float grp){
  for (int i = 0; i < 8; i++) {
    vec4 K = BK[i], F = BF[i];
    if (K.a <= 0. || F.y != grp) continue;
    vec2 q = V - PS(F.x);
    vec2 a = BA[i].xy, b = BA[i].zw, d = b - a;
    float L2 = dot(d, d);
    if (L2 > .01) {
      float k = clamp(dot(q - a, d) / L2, 0., 1.);
      float dd = length(q - a - k * d), w = K.a;
      float tail = smoothstep(0., .45, k);
      float edge = (1. - smoothstep(w * .7, w * 1.7, dd)) * tail;
      float core = (1. - smoothstep(w * .2, w * .7, dd)) * tail;
      col = mix(col, K.rgb, edge * .92);
      col = mix(col, BC[i], core);
      col += K.rgb * exp(-dd / (w * 2.2)) * .3 * tail;
    }
    if (F.z > 0.) {                                      // éclair au canon
      float r = length(q - BM[i]);
      // étoile courte dans l'axe de l'arme (branche longue devant, croix courte), point chaud au centre
      float fs = F.w > 0. ? F.w : 1.;
      vec2 e = q - BM[i], ax = BU[i], nx = vec2(-ax.y, ax.x);
      float al = dot(e, ax), ac = dot(e, nx);
      float star = exp(-abs(ac) / (1.3 * fs)) * exp(-max(al, 0.) / (5. * fs) - max(-al, 0.) / (3. * fs))
                 + .6 * exp(-abs(al) / (1.2 * fs)) * exp(-abs(ac) / (3. * fs));
      star *= exp(-r / (7. * fs));                          // branches courtes : rien ne dépasse avant le trait
      float hot = exp(-r / (4. * fs));
      col = mix(col, BC[i], clamp(star * F.z, 0., 1.));
      col += K.rgb * (hot * .9 + exp(-r / (9. * fs)) * .25) * F.z;
    }
  }
  return col;
}
vec2 shift2(vec2 p, vec2 c, vec2 r, vec2 d){ return p - d * zone(p, c, r, 1.8); }
// Une pièce rigide (casque, arme, droïde, vaisseau) : tournée et déplacée d'un bloc, jamais déformée.
vec4 pieceAt(int i, vec2 p){
  vec3 T = PT[i]; vec2 q = rot(p - T.yz, PV[i], -T.x);
  vec4 c = texture(pieces, P(q));
  float id = texture(pid, P(q)).r * 255. / 20.;
  return vec4(c.rgb, c.a * step(abs(id - float(i + 1)), .4));
}
void main(){
  vec2 px = vec2(646., 302.) + (uv * res - vec2(646., 302.)) / 1.02;
  vec2 V = px;
  float env = .5 - .5 * cos(TAU * t / 8.), env3 = clamp(env * 3., 0., 1.);

  // ===== Plan du fond : ciel (-11), lune et épave (-8), marcheurs (-5), anneau (-2), sabre rouge (+2) =====
  float zb = texture(zmap, P(px - PS(-11.))).r * 16. - 12.;
  zb = texture(zmap, P(px - PS(zb))).r * 16. - 12.;
  vec2 b = px - PS(zb);
  vec3 col = texture(back, P(b)).rgb;
  for (int i = 0; i < 2; i++) { vec4 pc = pieceAt(i, b); col = mix(col, pc.rgb, pc.a); }
  // L'anneau de runes : il tourne, sa lumière peinte reste fixe.
  vec2 rp = px - PS(-2.);
  vec4 here = texture(parts, rp / res);
  vec2 cp0 = px - PS(10.);                         // repère de Cal (parallaxe réduite de 12 à 10 : moins de décor découvert derrière la tête)
  float brth = 1.8 * (1. - cos(TAU * t / 4.)) * .5;   // respiration de Cal : le bras la suit avec le torse
  vec2 ta = armFwd(TIP) - vec2(0., brth), ha = armFwd(END) - vec2(0., brth);
  if (here.g > .002) {
    vec2 e = vec2(rp.x - 565., (rp.y - 327.) / 1.16);
    float rr = length(e), th = atan(e.y, e.x);
    float a = fract((th - TAU * .25 * t / 48.) / TAU), rn = (rr - 172.) / 54.;
    float ln = texture(ring, vec2(a, rn)).r * step(0., rn) * step(rn, 1.);
    col += ln * here.g * .44 * vec3(.95, 1., 1.05);   // la lame n'éclaire pas l'anneau : le décor reste identique
  }
  // Les TIE (plan de la lune).
  vec2 tp = px - PS(-8.);
  for (int k = 0; k < 6; k++) {
    vec2 c0 = TIES[k]; float fk = float(k);
    vec2 v = vec2(-22. - 8. * fk, -6. + 3. * fk);
    float T = k == 0 ? 24. : (k % 2 == 0 ? 16. : 12.);
    float u = fract(t / T);
    for (int cpy = 0; cpy < 2; cpy++) {
      float sc, fa; vec2 o2;
      if (k == 0) {
        if (cpy == 0) { float w = clamp(u / .5, 0., 1.); w = w * w; o2 = vec2(-170., -150.) * w; sc = 1. + .3 * w; fa = 1. - step(.5, u); }
        else { float w = clamp((u - .55) / .45, 0., 1.); o2 = vec2(0.); sc = mix(.15, 1., w * w * (3. - 2. * w)); fa = smoothstep(.55, .66, u); }
      } else {
        // Les petits TIE restent en formation : une dérive lente en huit (aucune copie superposée).
        sc = 1.; fa = cpy == 0 ? 1. : 0.;
        o2 = vec2(5. * sin(TAU * u + fk), 2.5 * sin(2. * TAU * u + fk * 1.7)) - vec2(5. * sin(fk), 2.5 * sin(fk * 1.7));
      }
      vec2 src = c0 + (tp - c0 - o2) / sc;
      vec4 tt = texture(tie, src / res);
      float idm = step(abs(texture(parts, src / res).b * 255. / 20. - fk - 1.), .4);
      col = mix(col, tt.rgb, tt.a * idm * fa);
    }
  }
  col = bolts(col, V, 0.);   // tirs des TIE, derrière tout ce qui est devant eux
  // Brume au pied des AT-AT.
  { vec2 g = b / vec2(120., 40.) + vec2(t / 8., 0.);
    vec2 i0 = floor(g), fg2 = fract(g); fg2 = fg2 * fg2 * (3. - 2. * fg2);
    float hn = mix(mix(h(i0), h(i0 + vec2(1,0)), fg2.x), mix(h(i0 + vec2(0,1)), h(i0 + vec2(1,1)), fg2.x), fg2.y);
    float fz = smoothstep(520., 590., b.y) * smoothstep(250., 320., b.x) * (1. - smoothstep(470., 540., b.x)) * smoothstep(.4, .9, hn);
    col = mix(col, vec3(.8, .84, .9), fz * .25 * env3); }

  // ===== Plan des personnages derrière Cal (+3) : chacun son geste, têtes et armes rigides, cou et épaules souples =====
  vec2 m = px - PS(3.);
  m = shift2(m, vec2(838., 330.), vec2(50., 42.), RC);   // recul du fusil du trooper
  // Cere : la tête suit l'holocron (chair et cheveux : souple au cou seulement).
  m = swivel(m, vec2(518., 198.), vec2(518., 165.), vec2(24., 32.), .06 * cereL);
  // Respirations.
  vec2 mq = m;
  mq.y += cereB * 1.5 * zone(m, vec2(520., 240.), vec2(40., 45.), 1.5) + greezB * 1.5 * zone(m, vec2(500., 345.), vec2(45., 40.), 1.5);
  vec4 mid4 = texture(mid, P(mq));
  for (int i = 2; i < 6; i++) mid4.rgb = lid(mid, true, mid4.rgb, mq, EY[i], EA[i]);   // Cere, Greez
  col = mix(col, mid4.rgb, mid4.a);
  for (int i = 2; i < 6; i++) { vec4 pc = pieceAt(i, m); col = mix(col, pc.rgb, pc.a); mid4.a = max(mid4.a, pc.a); }
  // BD-1, accroché au dos de Cal : sur son plan (+12), il suit sa respiration ; sa tête garde son petit mouvement.
  vec2 bq = cp0 + vec2(0., 1.8 * (1. - cos(TAU * t / 4.)) * .5 + chest);
  for (int i = 7; i >= 6; i--) { vec4 pc = pieceAt(i, bq); col = mix(col, pc.rgb, pc.a); mid4.a = max(mid4.a, pc.a); }

  col = bolts(col, V, 1.);   // tirs des troopers et de Greez, sur leur plan, derrière Cal
  // ===== Cal (+12) : tête, cape, bras et lame =====
  px = cp0;
  float hz = zone(px, vec2(598., 268.), vec2(62., 84.), 1.55) * (1. - smoothstep(350., 384., px.y));
  px = rot(px, vec2(602., 356.), -head * hz);
  vec2 uv2 = px / res;
  vec4 mo = texture(motion, uv2);
  vec4 f = texture(flow, uv2);
  float free = 1. - mo.a;
  vec2 off = vec2(0);
  float ph = px.y / 70. - px.x / 260.;
  float w1 = sin(TAU * (ph - t * 3. / 8.)) - sin(TAU * ph);
  float w2 = sin(TAU * (ph * 1.7 + t / 4.)) - sin(TAU * ph * 1.7);
  float amp = (2.0 + 2.5 * wake) * (1. - smoothstep(540., 590., px.y));
  off.x += mo.r * (amp * w1 + amp * .35 * w2);
  off.y += mo.r * .3 * amp * w1;
  off.y -= mo.b * (1.8 * (1. - cos(TAU * t / 4.)) * .5 + chest);
  vec2 pa = armInv(px + vec2(0., brth));
  // Le torse ne suit jamais le bras : seul l'avant-bras (pièce fg) tourne autour du coude ; le haut du bras
  // reste dans le torse, immobile. Plus aucune déformation partagée entre bras et torse.
  vec2 qp = px - off * free;
  vec3 cc = texture(calp, qp / res).rgb;
  if (mo.g > .002) {
    vec2 dir = (f.rg * 2. - 1.) * 14.;
    float p1 = fract(t / 8.), p2 = fract(t / 8. + .5);
    vec3 a1 = texture(calp, (px - off - dir * (p1 - .5)) / res).rgb;
    vec3 b1 = texture(calp, (px - off - dir * (p2 - .5)) / res).rgb;
    float wb = 1. - abs(2. * p1 - 1.);
    cc = mix(cc, mix(b1, a1, wb), mo.g);
  }
  cc = lid(calp, false, cc, qp, EY[0], EA[0]); cc = lid(calp, false, cc, qp, EY[1], EA[1]);   // yeux de Cal
  float ca = texture(zmap, P(qp)).g;
  vec4 pc = texture(fg, pa / res);
  // La manche droite glisse derrière le pan de veste : là où le torse est devant (flow.a), sa prolongation reste cachée.
  pc.a *= 1. - texture(zmap, P(pa)).b * texture(flow, qp / res).a;
  cc = mix(cc, pc.rgb, pc.a);
  ca = max(ca, pc.a);
  col = mix(col, cc, ca);
  vec2 pp = cp0;
  float db = segd(pp, ta, ha);
  // La lueur de la lame, autour de la lame mobile.
  // Seule la partie serrée (≈ 20 px) suit la lame : au-delà, le ciel ne s'éclaircit jamais quand elle passe.
  col += glowS(db, sideOf(pp, ta, ha)) * beyondFade(pp, ta, ha) * (1. - smoothstep(9., 20., db));
  col = bolts(col, V, 2.);   // le tir dévié par Cal, sur son plan (+10), sous la lame reposée ensuite

  // ===== Lumières =====
  float chr = max(ca, mid4.a);
  float dr = min(segd(V - PS(2.), vec2(486,100), vec2(592,202)), segd(V - PS(2.), vec2(770,380), vec2(962,572)));
  float lb = exp(-db / 70.) * chr, lr = exp(-dr / 60.) * chr;
  float fb = flick(.13) - (.5*sin(TAU*.13) + .3*sin(TAU*2.1*.13) + .2*sin(TAU*.7*.13));
  float fr = flick(.61) - (.5*sin(TAU*.61) + .3*sin(TAU*2.1*.61) + .2*sin(TAU*.7*.61));
  fb *= light; fr *= light;
  float lumi = dot(col, vec3(.3,.5,.2));
  col += vec3(.25, .65, 1.) * lb * (fb * .09 + flare * .25) * (.4 + lumi);
  col += vec3(1., .2, .15) * lr * fr * .08 * (.4 + lumi);
  // Éclat du sabre au sommet du geste : serré sur la lame (quelques px), pas un halo.
  float coreb = exp(-db / 2.5) * beyondFade(pp, ta, ha);
  col += vec3(.6, .9, 1.) * coreb * (max(fb, 0.) * .04 + flare * .22);
  // Étincelles au sommet du geste.
  { float k = 0.;
    for (int i = 0; i < 12; i++) { float fi = float(i); float an = h(vec2(fi, 3.)) * TAU; float sp = 30. + 90. * h(vec2(fi, 7.));
      vec2 s2 = ta + vec2(cos(an), sin(an)) * sp * flare * 1.3 + vec2(0, 26. * flare * flare);
      k += smoothstep(1.8, 0., length(pp - s2)) * flare; }
    col += vec3(.75, .92, 1.) * k; }
  // Lumières des personnages : visière de la Sœur, visières des troopers, holocron, œil de BD-1.
  { float red = smoothstep(.06, .5, col.r - max(col.g, col.b)) * mid4.a;   // seuil doux : pas d'escalier sur le rouge
    vec2 ms = V - PS(3.);
    col += vec3(1., .15, .1) * red * zone(ms, vec2(690., 140.), vec2(50., 45.), 1.3) * (sisH * .22 + flare * .25);
    float vf = .5 + .5 * sin(TAU * (t * 9. / 8.)) * sin(TAU * (t * 2. / 8.));
    col += vec3(1., .15, .1) * red * (zone(ms, vec2(762., 218.), vec2(22., 18.), 1.3) + zone(ms, vec2(832., 266.), vec2(18., 15.), 1.3)) * (vf * .35 * env3 + abs(trpS) * .4);
    float blue = smoothstep(.1, .35, col.b - col.r) * mid4.a;
    vec2 hc = vec2(507., 268.) + vec2(-2., -8.) * cereL;
    col += vec3(.2, .7, 1.) * (blue * zone(ms, hc, vec2(14., 14.), 1.4) * (.6 + cereL * .8) + exp(-length(ms - hc) / 22.) * mid4.a * (.18 + .3 * cereL)) * holo;
    float hi = smoothstep(.55, .8, dot(col, vec3(.3,.5,.2)));
    col += vec3(.5, .8, 1.) * hi * zone(V - PS(10.), vec2(742., 288.), vec2(26., 16.), 1.3) * bdT * 1.2 * mid4.a; }
  // La lame elle-même, reposée par-dessus les lueurs et les lumières : son cœur blanc reste stable,
  // seule sa lueur autour varie (8,5 px = bord de la lame, comme dans build.py).
  float bladeM = pc.a * (1. - smoothstep(8.5, 10., db));
  col = mix(col, pc.rgb, bladeM);
  col = sparkAt(col, V);
  // Reflet au pointeur.
  float band = exp(-pow((dot(pp / res, normalize(vec2(1., .6))) - .55 - cam.x * .35 - cam.y * .15) / .07, 2.));
  col += f.b * band * length(ptr) * .22 * vec3(.9, .95, 1.);
  // Braises (plan de devant, +20).
  vec2 ep = V - PS(20.);
  for (int i = 0; i < 2; i++) {
    float fi = float(i), cell = 30. + fi * 24.;
    vec2 g = ep / cell; g.y += t * (1.2 - fi * .4); g.x -= gust * .6 + t * .12;
    vec2 id = floor(g), fp = fract(g) - .5;
    float r = h(id + fi * 7.), r2 = h(id + 2.3 + fi);
    vec2 jit = vec2(h(id + 3.1), h(id + 5.7)) - .5;
    vec2 v = normalize(vec2(-.15 - gust * .6, -1.));
    vec2 dv = fp - jit * .5 - vec2(sin(TAU * (t / 4. + r)) * .15, 0.);
    float along = dot(dv, v), across = dot(dv, vec2(-v.y, v.x));
    float rad = mix(.025, .07, r2 * r2 * r2);
    float e = 1. - smoothstep(rad * .6, rad, length(vec2(along / (1.6 + gust), across)));
    float zn = smoothstep(440., 604., ep.y) * (smoothstep(590., 640., ep.x) * (1. - smoothstep(760., 800., ep.x)) + smoothstep(960., 1060., ep.x));
    float tw = .55 + .45 * sin(TAU * (t / 1.7 + r));
    col += mix(vec3(1., .42, .1), vec3(1., .75, .35), r2) * e * zn * step(.8, r) * tw * 1.4 * env3;
  }
  // Poussière dans la lumière de la lame.
  { float cell = 18.;
    vec2 g = pp / cell + vec2(t / 8. * 2., -t / 8.);
    vec2 id = floor(g), fp = fract(g) - .5;
    float r = h(id + 11.);
    vec2 jit = vec2(h(id + 1.3), h(id + 9.1)) - .5;
    float e = smoothstep(.08, 0., length(fp - jit * .7));
    float tw = .5 + .5 * sin(TAU * (t / 3. + r));
    col += vec3(.7, .9, 1.) * e * exp(-db / 40.) * step(.86, r) * tw * env3; }
  o = vec4(col, 1);
}`
    .replace(
      '__GA__',
      `vec3(-0.1487,0.1019,0.0907),vec3(-0.1487,0.1019,0.0907),vec3(-0.1487,0.1019,0.0907),vec3(-0.1487,0.1019,0.0907),vec3(-0.1487,0.1019,0.0907),vec3(-0.1487,0.1019,0.0907),vec3(-0.1487,0.1019,0.0907),vec3(-0.1487,0.1019,0.0907),vec3(-0.1487,0.1019,0.0907),vec3(-0.1251,0.1021,0.0911),vec3(-0.0995,0.1024,0.0914),vec3(-0.0731,0.1028,0.0914),vec3(-0.0471,0.1033,0.0911),vec3(-0.0226,0.1038,0.0905),vec3(-0.0003,0.1044,0.0896),vec3(0.0192,0.1049,0.0885),vec3(0.0359,0.1052,0.0872),vec3(0.0498,0.1054,0.0857),vec3(0.0612,0.1054,0.0840),vec3(0.0705,0.1051,0.0823),vec3(0.0782,0.1046,0.0805),vec3(0.0843,0.1039,0.0786),vec3(0.0894,0.1030,0.0767),vec3(0.0934,0.1019,0.0748),vec3(0.0967,0.1008,0.0729),vec3(0.0992,0.0998,0.0710),vec3(0.1010,0.0987,0.0693),vec3(0.1023,0.0977,0.0678),vec3(0.1031,0.0969,0.0664),vec3(0.1035,0.0961,0.0653),vec3(0.1036,0.0954,0.0644),vec3(0.1035,0.0947,0.0637),vec3(0.1031,0.0939,0.0630),vec3(0.1026,0.0931,0.0624),vec3(0.1018,0.0921,0.0618),vec3(0.1008,0.0909,0.0611),vec3(0.0996,0.0896,0.0604),vec3(0.0982,0.0882,0.0596),vec3(0.0965,0.0867,0.0589),vec3(0.0948,0.0852,0.0582),vec3(0.0929,0.0836,0.0575),vec3(0.0911,0.0821,0.0569),vec3(0.0893,0.0806,0.0563),vec3(0.0875,0.0792,0.0557),vec3(0.0857,0.0778,0.0551),vec3(0.0840,0.0764,0.0544),vec3(0.0824,0.0750,0.0537),vec3(0.0808,0.0737,0.0530),vec3(0.0793,0.0725,0.0522),vec3(0.0780,0.0714,0.0515),vec3(0.0769,0.0704,0.0509),vec3(0.0760,0.0696,0.0504),vec3(0.0754,0.0690,0.0502),vec3(0.0752,0.0687,0.0502),vec3(0.0754,0.0687,0.0504),vec3(0.0759,0.0688,0.0507),vec3(0.0767,0.0690,0.0511),vec3(0.0775,0.0692,0.0515),vec3(0.0783,0.0694,0.0517),vec3(0.0789,0.0693,0.0517),vec3(0.0791,0.0689,0.0514),vec3(0.0787,0.0681,0.0509),vec3(0.0777,0.0669,0.0501),vec3(0.0762,0.0653,0.0491),vec3(0.0741,0.0635,0.0481),vec3(0.0716,0.0614,0.0469),vec3(0.0689,0.0592,0.0459),vec3(0.0661,0.0571,0.0449),vec3(0.0634,0.0551,0.0440),vec3(0.0609,0.0533,0.0434),vec3(0.0588,0.0518,0.0430),vec3(0.0569,0.0506,0.0427),vec3(0.0554,0.0497,0.0427),vec3(0.0542,0.0490,0.0427),vec3(0.0532,0.0484,0.0427),vec3(0.0522,0.0479,0.0427),vec3(0.0513,0.0472,0.0426),vec3(0.0502,0.0464,0.0422),vec3(0.0488,0.0454,0.0414),vec3(0.0472,0.0440,0.0404),vec3(0.0452,0.0423,0.0389),vec3(0.0427,0.0402,0.0371),vec3(0.0399,0.0378,0.0349),vec3(0.0367,0.0351,0.0325),vec3(0.0332,0.0321,0.0299),vec3(0.0294,0.0289,0.0272),vec3(0.0254,0.0256,0.0244),vec3(0.0213,0.0222,0.0217),vec3(0.0173,0.0187,0.0190),vec3(0.0135,0.0153,0.0165),vec3(0.0099,0.0121,0.0142),vec3(0.0068,0.0092,0.0121),vec3(0.0042,0.0065,0.0103),vec3(0.0021,0.0043,0.0088),vec3(0.0005,0.0025,0.0077),vec3(-0.0004,0.0012,0.0068),vec3(-0.0009,0.0004,0.0062),vec3(-0.0008,0.0001,0.0059),vec3(-0.0004,0.0001,0.0058),vec3(0.0004,0.0004,0.0060),vec3(0.0014,0.0011,0.0063),vec3(0.0026,0.0018,0.0067),vec3(0.0038,0.0027,0.0072),vec3(0.0051,0.0037,0.0078),vec3(0.0064,0.0047,0.0083),vec3(0.0076,0.0057,0.0088),vec3(0.0087,0.0067,0.0092),vec3(0.0098,0.0076,0.0095),vec3(0.0109,0.0085,0.0098),vec3(0.0118,0.0093,0.0099),vec3(0.0126,0.0100,0.0099),vec3(0.0132,0.0104,0.0097),vec3(0.0135,0.0107,0.0094),vec3(0.0136,0.0107,0.0090),vec3(0.0135,0.0106,0.0084),vec3(0.0130,0.0102,0.0077),vec3(0.0124,0.0097,0.0070),vec3(0.0115,0.0092,0.0062),vec3(0.0105,0.0085,0.0054),vec3(0.0094,0.0078,0.0047),vec3(0.0082,0.0070,0.0039),vec3(0.0071,0.0062,0.0032),vec3(0.0059,0.0053,0.0025),vec3(0.0048,0.0044,0.0019),vec3(0.0038,0.0036,0.0013),vec3(0.0029,0.0028,0.0007),vec3(0.0022,0.0021,0.0003),vec3(0.0016,0.0015,-0.0001),vec3(0.0011,0.0011,-0.0003),vec3(0.0008,0.0008,-0.0005),vec3(0.0005,0.0005,-0.0005),vec3(0.0004,0.0004,-0.0005),vec3(0.0003,0.0003,-0.0004),vec3(0.0003,0.0002,-0.0003),vec3(0.0002,0.0002,-0.0002),vec3(0.0002,0.0002,-0.0002),vec3(0.0002,0.0002,-0.0001),vec3(0.0002,0.0001,-0.0001),vec3(0.0001,0.0001,-0.0001),vec3(0.0001,0.0001,-0.0001),vec3(0.0001,0.0001,-0.0001)`,
    )
    .replace(
      '__GB__',
      `vec3(-0.1487,0.1019,0.0907),vec3(-0.1487,0.1019,0.0907),vec3(-0.1487,0.1019,0.0907),vec3(-0.1487,0.1019,0.0907),vec3(-0.1487,0.1019,0.0907),vec3(-0.1487,0.1019,0.0907),vec3(-0.1487,0.1019,0.0907),vec3(-0.1487,0.1019,0.0907),vec3(-0.1487,0.1019,0.0907),vec3(-0.1251,0.1021,0.0911),vec3(-0.0995,0.1024,0.0914),vec3(-0.0731,0.1028,0.0914),vec3(-0.0471,0.1033,0.0911),vec3(-0.0226,0.1038,0.0905),vec3(-0.0003,0.1044,0.0896),vec3(0.0192,0.1049,0.0885),vec3(0.0359,0.1052,0.0872),vec3(0.0498,0.1054,0.0857),vec3(0.0612,0.1054,0.0840),vec3(0.0705,0.1051,0.0823),vec3(0.0782,0.1046,0.0805),vec3(0.0843,0.1039,0.0786),vec3(0.0894,0.1030,0.0767),vec3(0.0934,0.1019,0.0748),vec3(0.0967,0.1008,0.0729),vec3(0.0992,0.0998,0.0710),vec3(0.1010,0.0987,0.0693),vec3(0.1023,0.0977,0.0678),vec3(0.1031,0.0969,0.0664),vec3(0.1035,0.0961,0.0653),vec3(0.1036,0.0954,0.0644),vec3(0.1035,0.0947,0.0637),vec3(0.1031,0.0939,0.0630),vec3(0.1026,0.0931,0.0624),vec3(0.1018,0.0921,0.0618),vec3(0.1008,0.0909,0.0611),vec3(0.0996,0.0896,0.0604),vec3(0.0982,0.0882,0.0596),vec3(0.0965,0.0867,0.0589),vec3(0.0948,0.0852,0.0582),vec3(0.0929,0.0836,0.0575),vec3(0.0911,0.0821,0.0569),vec3(0.0893,0.0806,0.0563),vec3(0.0875,0.0792,0.0557),vec3(0.0857,0.0778,0.0551),vec3(0.0840,0.0764,0.0544),vec3(0.0824,0.0750,0.0537),vec3(0.0808,0.0737,0.0530),vec3(0.0793,0.0725,0.0522),vec3(0.0780,0.0714,0.0515),vec3(0.0769,0.0704,0.0509),vec3(0.0760,0.0696,0.0504),vec3(0.0754,0.0690,0.0502),vec3(0.0752,0.0687,0.0502),vec3(0.0754,0.0687,0.0504),vec3(0.0759,0.0688,0.0507),vec3(0.0767,0.0690,0.0511),vec3(0.0775,0.0692,0.0515),vec3(0.0783,0.0694,0.0517),vec3(0.0789,0.0693,0.0517),vec3(0.0791,0.0689,0.0514),vec3(0.0787,0.0681,0.0509),vec3(0.0777,0.0669,0.0501),vec3(0.0762,0.0653,0.0491),vec3(0.0741,0.0635,0.0481),vec3(0.0716,0.0614,0.0469),vec3(0.0689,0.0592,0.0459),vec3(0.0661,0.0571,0.0449),vec3(0.0634,0.0551,0.0440),vec3(0.0609,0.0533,0.0434),vec3(0.0588,0.0518,0.0430),vec3(0.0569,0.0506,0.0427),vec3(0.0554,0.0497,0.0427),vec3(0.0542,0.0490,0.0427),vec3(0.0532,0.0484,0.0427),vec3(0.0522,0.0479,0.0427),vec3(0.0513,0.0472,0.0426),vec3(0.0502,0.0464,0.0422),vec3(0.0488,0.0454,0.0414),vec3(0.0472,0.0440,0.0404),vec3(0.0452,0.0423,0.0389),vec3(0.0427,0.0402,0.0371),vec3(0.0399,0.0378,0.0349),vec3(0.0367,0.0351,0.0325),vec3(0.0332,0.0321,0.0299),vec3(0.0294,0.0289,0.0272),vec3(0.0254,0.0256,0.0244),vec3(0.0213,0.0222,0.0217),vec3(0.0173,0.0187,0.0190),vec3(0.0135,0.0153,0.0165),vec3(0.0099,0.0121,0.0142),vec3(0.0068,0.0092,0.0121),vec3(0.0042,0.0065,0.0103),vec3(0.0021,0.0043,0.0088),vec3(0.0005,0.0025,0.0077),vec3(-0.0004,0.0012,0.0068),vec3(-0.0009,0.0004,0.0062),vec3(-0.0008,0.0001,0.0059),vec3(-0.0004,0.0001,0.0058),vec3(0.0004,0.0004,0.0060),vec3(0.0014,0.0011,0.0063),vec3(0.0026,0.0018,0.0067),vec3(0.0038,0.0027,0.0072),vec3(0.0051,0.0037,0.0078),vec3(0.0064,0.0047,0.0083),vec3(0.0076,0.0057,0.0088),vec3(0.0087,0.0067,0.0092),vec3(0.0098,0.0076,0.0095),vec3(0.0109,0.0085,0.0098),vec3(0.0118,0.0093,0.0099),vec3(0.0126,0.0100,0.0099),vec3(0.0132,0.0104,0.0097),vec3(0.0135,0.0107,0.0094),vec3(0.0136,0.0107,0.0090),vec3(0.0135,0.0106,0.0084),vec3(0.0130,0.0102,0.0077),vec3(0.0124,0.0097,0.0070),vec3(0.0115,0.0092,0.0062),vec3(0.0105,0.0085,0.0054),vec3(0.0094,0.0078,0.0047),vec3(0.0082,0.0070,0.0039),vec3(0.0071,0.0062,0.0032),vec3(0.0059,0.0053,0.0025),vec3(0.0048,0.0044,0.0019),vec3(0.0038,0.0036,0.0013),vec3(0.0029,0.0028,0.0007),vec3(0.0022,0.0021,0.0003),vec3(0.0016,0.0015,-0.0001),vec3(0.0011,0.0011,-0.0003),vec3(0.0008,0.0008,-0.0005),vec3(0.0005,0.0005,-0.0005),vec3(0.0004,0.0004,-0.0005),vec3(0.0003,0.0003,-0.0004),vec3(0.0003,0.0002,-0.0003),vec3(0.0002,0.0002,-0.0002),vec3(0.0002,0.0002,-0.0002),vec3(0.0002,0.0002,-0.0001),vec3(0.0002,0.0001,-0.0001),vec3(0.0001,0.0001,-0.0001),vec3(0.0001,0.0001,-0.0001),vec3(0.0001,0.0001,-0.0001)`,
    )
    .replace(
      '__TIES__',
      `vec2(909.2,111.7),vec2(838.4,136.1),vec2(870.1,142.7),vec2(162.1,434.3),vec2(190.9,453.1),vec2(197.9,479.1)`,
    );

  // Yeux visibles (coordonnées de la vue) : ouverture elliptique, angle de l'axe. Casqués (Sœur, troopers) : aucun.
  const EYES = [
    { who: 'cal', c: [572, 284.3], r: [11.5, 2.8], a: -0.09 }, // œil dans la lumière
    { who: 'cal', c: [606, 276.6], r: [8.5, 2.3], a: -0.3 }, // œil dans l'ombre
    { who: 'cere', c: [526, 158.2], r: [3.2, 1.3], a: 0.05 },
    { who: 'cere', c: [541, 158.5], r: [2.6, 1.2], a: 0 },
    // Greez : ses yeux sont déjà des fentes sombres plissées ; les fermer donnait une bande grise (essayé, retiré).
    // Greez : ses yeux sont des fentes sombres plissées ; une paupière de sa peau y faisait encore une bande claire (essayé deux fois, retiré).
    { who: 'none', c: [0, 0], r: [1, 1], a: 0 },
    { who: 'none', c: [0, 0], r: [1, 1], a: 0 },
  ];
  const BLINKS = {
    cal: [5.2, 11.8, 15.4, 15.75, 19.6, 23.5, 29.1, 35.6, 39.8, 44.4, 47.4], // 15,4 / 15,75 : double clignement
    cere: [2.7, 8.9, 13.4, 19.9, 25.2, 31.6, 36.1, 42.8, 46.5],
    greez: [4.1, 10.3, 17.2, 21.6, 27.9, 33.4, 38.7, 44.9],
    none: [],
  };
  // Tirs : chaque tireur, son canon (coordonnées de son plan), l'axe de son arme, ses salves dans la boucle
  // de 48 s (courtes, irrégulières, jamais plus de 2 ou 3 traits à la fois). Rouge pour l'Empire, ambre pour
  // le blaster de Greez. Portée limitée pour les TIE : leurs traits ne vont jamais jusqu'aux visages.
  const SHOOTERS = [
    // Axes pris au CENTRE du tube, sur deux points (original ×10) : trooper du haut, milieu du tube clair avant la main
    // (846, 277.6) → centre de l'embout noir (871, 266.9), 23° au-dessus de l'horizontale ; Greez, milieu de l'arrière
    // (457, 296) → centre de la bouche (443, 267), 64° vers le haut à gauche, tourné avec sa pièce au moment du tir.
    // Le trooper du bas tient son arme baissée : il ne tire pas. Les TIE sont vus de face : pas d'axe crédible, pas de tir.
    {
      id: 'trooperB',
      muzzle: [871, 266.9],
      dir: [25, -10.7],
      plane: 3,
      grp: 1,
      col: [1, 0.14, 0.08],
      core: [1, 0.86, 0.82],
      v: 2000,
      len: 150,
      w: 2.4,
      range: 900,
      at: [
        2.3, 2.43, 2.58, 9.3, 9.45, 13.1, 13.24, 18.6, 18.73, 18.89, 26.4, 26.55, 31.0, 31.13, 43.5,
        43.65, 43.78,
      ],
    },
    {
      id: 'greez',
      muzzle: [443, 267],
      dir: [-14, -29],
      plane: 3,
      grp: 1,
      col: [0.93, 0.42, 0.04],
      core: [1, 0.95, 0.62],
      v: 2000,
      len: 140,
      w: 3.0,
      range: 700,
      at: [5.45, 5.6, 21.5, 21.63, 21.79, 37.35, 37.5],
      greez: true,
    },
  ];
  const DEFLECT = [1.2, 9.6, 17.2, 17.36, 26.1, 33.2, 41.5, 41.64]; // toutes les 8 à 10 s, parfois deux tirs rapprochés
  // La lame de Cal (repère de son plan) au temps tq : même calcul que le shader (armFwd, respiration).
  const sm0 = (a, b, x) => {
    const k = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return k * k * (3 - 2 * k);
  };
  const elAt = (tq) => {
    const g = tq % 8,
      ov = (a, b, x) =>
        sm0(a, b, x) + 0.14 * sm0(b - 0.08, b + 0.12, x) * (1 - sm0(b + 0.12, b + 0.6, x));
    const ant = sm0(0.55, 0.85, g) * (1 - sm0(0.85, 1.1, g));
    return 0.088 * ov(0.95, 1.5, g) * (1 - sm0(2.85, 4.0, g)) - 0.005 * ant;
  };
  // Secousse de la lame après un tir dévié (≈ 1,8°, poignets compris), amortie.
  const shakeAt = (tq) => {
    let a = 0;
    for (const tc of DEFLECT) {
      const age = (tq % 48) - tc;
      if (age >= 0 && age < 0.8) a += 0.032 * Math.exp(-age / 0.12) * Math.sin(age * 42);
    }
    return a;
  };
  function bladeAt(tq, f, withShake) {
    const el = elAt(tq) + (withShake ? shakeAt(tq) : 0),
      brth = 1.8 * (1 - Math.cos((TAU * tq) / 4)) * 0.5;
    const fw = (p) => rot2(p, [632, 492], el);
    const a = fw([200.76, 154.35]),
      b = fw([453.96, 424.59]);
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f - brth];
  }
  const TIEC = [
    [909.2, 111.7],
    [838.4, 136.1],
    [870.1, 142.7],
    [162.1, 434.3],
    [190.9, 453.1],
    [197.9, 479.1],
  ];
  const rot2 = (p, c, a) => {
    const co = Math.cos(a),
      si = Math.sin(a),
      x = p[0] - c[0],
      y = p[1] - c[1];
    return [c[0] + x * co - y * si, c[1] + x * si + y * co];
  };
  // Le canon au temps t (il suit le geste de son porteur) et l'axe de l'arme.
  function muzzleAt(s, t, gz) {
    if (s.greez) return { m: rot2(s.muzzle, [468, 334], gz), d: rot2(s.dir, [0, 0], gz) };
    if (s.tie !== undefined) {
      const k = s.tie,
        u = (t / (k % 2 === 0 ? 16 : 12)) % 1,
        c0 = TIEC[k];
      const o = [
        5 * Math.sin(TAU * u + k) - 5 * Math.sin(k),
        2.5 * Math.sin(2 * TAU * u + k) - 2.5 * Math.sin(k * 1.7),
      ];
      return { m: [c0[0] + o[0] + s.nose[0], c0[1] + o[1] + s.nose[1]], d: s.dir };
    }
    return { m: s.muzzle, d: s.dir };
  }
  function shots(t, gzAt) {
    const out = [];
    let recoil = 0,
      greezRecoil = 0;
    const tt = t % 48;
    for (const s of SHOOTERS)
      for (const t0 of s.at) {
        const age = tt - t0;
        if (age < 0 || age > 1.2) continue;
        const { m, d } = muzzleAt(s, t0, gzAt(t0));
        const n = Math.hypot(d[0], d[1]),
          u = [d[0] / n, d[1] / n];
        const head = Math.min(s.v * age, s.range),
          tail = Math.max(0, head - s.len);
        const fade = s.v * age > s.range ? 0 : 1;
        const flash = age < 0.08 ? 1 - (age / 0.08) ** 2 : 0;
        // recul : coup sec puis retour amorti
        const kick = age < 0.4 ? (1 - Math.exp(-age / 0.012)) * Math.exp(-age / 0.09) * 1.6 : 0;
        if (s.recoil) recoil = Math.max(recoil, kick);
        if (s.greez) greezRecoil = Math.max(greezRecoil, kick);
        const now = muzzleAt(s, t, gzAt(t)).m; // l'éclair reste collé au canon qui bouge
        if (fade || flash)
          out.push({
            a: [m[0] + u[0] * tail, m[1] + u[1] * tail],
            b: [m[0] + u[0] * head, m[1] + u[1] * head],
            col: s.col,
            core: s.core,
            w: fade ? s.w : 0,
            fsize: s.tie !== undefined ? 0.45 : 2.2,
            plane: s.plane,
            grp: s.grp,
            flash,
            fm: now,
            u,
          });
      }
    // Tir dévié : un trooper hors champ à gauche ; le trait touche le tiers haut de la lame telle qu'elle est
    // à l'instant du contact, étincelle 100 ms, et repart vers le haut à gauche. Tout reste dans le ciel de gauche.
    // Tir dévié : un trooper hors champ à gauche, tir qui monte de 20° ; il touche le tiers haut de la lame telle
    // qu'elle est au contact, s'arrête net, et repart selon un vrai rebond (symétrique de l'arrivée par rapport à la lame).
    let shake = 0,
      sparkInfo = [0, 0, 0, 0],
      sr = [0, 0, 0, 0];
    const defl = [];
    for (const tc of DEFLECT) {
      const age = tt - tc;
      if (age < -0.3 || age > 0.6) continue;
      const c = bladeAt(tc, 0.22),
        b0 = bladeAt(tc, 0),
        b1 = bladeAt(tc, 1);
      let bu = [b1[0] - b0[0], b1[1] - b0[1]];
      const bl = Math.hypot(bu[0], bu[1]);
      bu = [bu[0] / bl, bu[1] / bl];
      const di = [Math.cos(0.35), -Math.sin(0.35)]; // arrivée : vers la droite en montant de 20°
      const dd = di[0] * bu[0] + di[1] * bu[1],
        ro = [2 * dd * bu[0] - di[0], 2 * dd * bu[1] - di[1]];
      const din = (c[0] + 60) / di[0],
        from = [c[0] - di[0] * din, c[1] - di[1] * din];
      const v = 2000,
        len = 150,
        s0 = v * age; // s0 : distance parcourue depuis le contact
      if (s0 < 0) {
        const hd = din + s0 - 2.5;
        defl.push({
          a: [from[0] + di[0] * Math.max(0, hd - len), from[1] + di[1] * Math.max(0, hd - len)],
          b: [from[0] + di[0] * hd, from[1] + di[1] * hd],
          col: [1, 0.14, 0.08],
          core: [1, 0.86, 0.82],
          w: 2.4,
          fsize: 1.6,
          plane: 10,
          grp: 2,
          flash: 0,
          fm: c,
          u: di,
        });
      } else if (s0 < 700) {
        const tl = Math.max(0, s0 - len),
          cq = bladeAt(tt, 0.22, true);
        defl.push({
          a: [cq[0] + ro[0] * tl, cq[1] + ro[1] * tl],
          b: [cq[0] + ro[0] * s0, cq[1] + ro[1] * s0],
          col: [1, 0.14, 0.08],
          core: [1, 0.86, 0.82],
          w: 2.4,
          fsize: 1.6,
          plane: 10,
          grp: 2,
          flash: 0,
          fm: c,
          u: ro,
        });
      }
      if (age >= 0 && age < 0.6) {
        // l'impact reste accroché à la lame affichée (geste, secousse, respiration)
        const cn = bladeAt(tt, 0.22, true),
          n0 = bladeAt(tt, 0, true),
          n1 = bladeAt(tt, 1, true);
        let nu = [n1[0] - n0[0], n1[1] - n0[1]];
        const nl = Math.hypot(nu[0], nu[1]);
        nu = [nu[0] / nl, nu[1] / nl];
        sparkInfo = [cn[0], cn[1], 1, age];
        sr = [ro[0], ro[1], nu[0], nu[1]];
      }
      if (age >= 0) shake = Math.max(shake, Math.exp(-age / 0.09) * Math.sin(age * 60));
    }
    out.unshift(...defl);
    return { list: out.slice(0, 3), recoil, greezRecoil, shake, spark: sparkInfo, sr };
  }
  // Fermeture 80 ms, fermé 40 ms, ouverture 150 ms, amortis.
  function blink(t, times) {
    const tt = t % 48;
    let k = 0;
    for (const b of times) {
      const d = tt - b;
      if (d < 0 || d > 0.27) continue;
      const e = (x) => x * x * (3 - 2 * x);
      k = Math.max(k, d < 0.08 ? e(d / 0.08) : d < 0.12 ? 1 : 1 - e((d - 0.12) / 0.15));
    }
    return k;
  }
  async function mount(canvas, level = 3) {
    const gl = canvas.getContext('webgl2', {
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
    });
    if (!gl) throw new Error('WebGL2 indisponible');
    const shaders = [];
    function sh(type, src) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      shaders.push(s);
      return s;
    }
    const pr = gl.createProgram();
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, vs));
    gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(pr);
    gl.useProgram(pr);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(pr, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const U = (n) => gl.getUniformLocation(pr, n);
    const textures = [];
    const tex = (i, url, name, wrap, nearest) =>
      new Promise((ok, ko) => {
        const im = new Image();
        im.onerror = () => ko(new Error('image manquante : ' + url));
        im.onload = () => {
          const t = gl.createTexture();
          textures.push(t);
          gl.activeTexture(gl.TEXTURE0 + i);
          gl.bindTexture(gl.TEXTURE_2D, t);
          gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im);
          const f = nearest ? gl.NEAREST : gl.LINEAR;
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap ? gl.REPEAT : gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          gl.uniform1i(U(name), i);
          ok();
        };
        im.src = new URL(url, folder).href;
      });
    await Promise.all([
      tex(0, 'motion.png', 'motion'),
      tex(1, 'flow.png', 'flow'),
      tex(2, 'calp.jpg', 'calp'),
      tex(3, 'parts.png', 'parts'),
      tex(4, 'fg.png', 'fg'),
      tex(5, 'ring.png', 'ring', true),
      tex(6, 'tie.png', 'tie'),
      tex(7, 'back.jpg', 'back'),
      tex(8, 'mid.png', 'mid'),
      tex(9, 'zmap.png', 'zmap'),
      tex(10, 'pieces.png', 'pieces'),
      tex(11, 'pid.png', 'pid', false, true),
    ]);

    // Pointeur : la surface de la carte (ou le mouvement envoyé par le site), avec inertie.
    const surface = canvas.closest('[data-card-motion]') ?? canvas.parentElement ?? canvas;
    const ptr = [0, 0],
      target = [0, 0],
      vel = [0, 0];
    const move = (e) => {
      const r = surface.getBoundingClientRect();
      target[0] = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1));
      target[1] = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height) * 2 - 1));
    };
    const leave = () => {
      target[0] = target[1] = 0;
    };
    const cardMove = ({ detail }) => {
      target[0] = detail.x;
      target[1] = detail.y;
    };
    const external = surface.hasAttribute?.('data-card-motion');
    if (external) surface.addEventListener('achievers:card-motion', cardMove);
    else {
      surface.addEventListener('pointermove', move);
      surface.addEventListener('pointerleave', leave);
    }
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const animated = level >= 3; // Relief (2) : la parallaxe seule, image de repos
    let raf = 0,
      clock = 0,
      last = performance.now();

    function frame(now) {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (document.hidden || canvas.closest('[data-card-suspended]')) return;
      // Taille : la surface affichée, au plus la résolution source.
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cw = Math.max(1, Math.min(W, Math.round(canvas.clientWidth * dpr))),
        ch = Math.round((cw * H) / W);
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }
      gl.viewport(0, 0, canvas.width, canvas.height);
      if (animated && !reduced.matches) clock = (clock + dt) % LOOP;
      const forced = canvas.dataset.cardTime ?? canvas.dataset.time,
        fp = canvas.dataset.cardPointer ?? canvas.dataset.pointer;
      const t = forced !== undefined ? Number(forced) % LOOP : clock;
      if (fp !== undefined) {
        const [x, y] = fp.split(',').map(Number);
        ptr[0] = x;
        ptr[1] = y;
      } else
        for (let i = 0; i < 2; i++) {
          vel[i] = vel[i] * 0.86 + (target[i] - ptr[i]) * 0.018;
          ptr[i] += vel[i];
        }
      const sm = (a, b, x) => {
        const k = Math.max(0, Math.min(1, (x - a) / (b - a)));
        return k * k * (3 - 2 * k);
      };
      // Le geste revient toutes les 8 s ; le fond suit ses propres rythmes sur la boucle de 48 s.
      const g = t % 8;
      const ov = (a, b, x) =>
        sm(a, b, x) + 0.14 * sm(b - 0.08, b + 0.12, x) * (1 - sm(b + 0.12, b + 0.6, x));
      const ant = sm(0.55, 0.85, g) * (1 - sm(0.85, 1.1, g));
      const elA = 0.088 * ov(0.95, 1.5, g) * (1 - sm(2.85, 4.0, g)) - 0.005 * ant;
      const headA = -0.035 * sm(0.55, 1.15, g) * (1 - sm(2.4, 3.6, g));
      const flareA = sm(1.4, 1.55, g) * (1 - sm(1.55, 2.4, g));
      const wakeA = sm(1.0, 1.9, g) * (1 - sm(3.2, 5.5, g));
      const gustA = sm(1.2, 1.8, g) * (1 - sm(2.0, 3.6, g));
      const c = (T, ph = 0) =>
        0.5 - 0.5 * Math.cos(TAU * (t / T + ph)) - (0.5 - 0.5 * Math.cos(TAU * ph)); // nul à t = 0
      // Les personnages du fond : un geste toutes les 1,5 à 2,5 s, certains en réaction à l'éclat du sabre (g = 1,45).
      const cyc = Math.floor(t / 8) % 2;
      // Secousse de la lame au contact d'un tir dévié (1 degré au plus), amortie.
      const fxOn =
        animated &&
        !reduced.matches &&
        canvas.dataset.light !== 'off' &&
        canvas.dataset.cardEffects !== 'off';
      let shakeA = 0;
      if (fxOn) shakeA = shakeAt(t); // secousse ≈ 1,8°, poignets compris
      const U2 = {
        sh: 0,
        el: elA + shakeA,
        head: headA,
        flare: flareA,
        wake: wakeA,
        chest: 0,
        gust: gustA,
        bdH:
          sm(1.55, 1.8, g) * (1 - sm(1.8, 2.2, g)) +
          0.35 * sm(2.2, 2.35, g) * (1 - sm(2.35, 2.6, g)),
        bdT: sm(1.6, 2.0, g) * (1 - sm(3.6, 4.3, g)) * (cyc ? -0.8 : 1),
        sisH: sm(1.7, 2.6, g) * (1 - sm(5.0, 6.0, g)),
        trpS: (sm(3.0, 3.9, g) - sm(4.6, 5.6, g) * 1.6 + sm(6.3, 7.1, g) * 0.6) * (cyc ? -1 : 1),
        greezA: sm(4.2, 4.9, g) * (1 - sm(7.1, 7.9, g)),
        cereL: sm(5.4, 6.3, g) * (1 - sm(7.0, 7.9, g)),
        cereB: c((5.3 * 48) / 48.76),
        greezB: c(6),
        ship: Math.sin((TAU * t) / 16),
        walk: 0.06 * Math.sin((TAU * t) / 48) * Math.sin((TAU * t) / 24),
        holo: 0.5 - 0.5 * Math.cos((TAU * t) / 3),
      };
      for (const k in U2) gl.uniform1f(U(k), U2[k]);
      // Clignements : instants dans la boucle de 48 s, propres à chacun (Cal jamais au sommet de son geste).
      const ey = [],
        ea = [];
      for (const e of EYES) {
        const k = blink(t, BLINKS[e.who]);
        ey.push(e.c[0], e.c[1], e.r[0], e.r[1]);
        ea.push(e.a, k);
      }
      gl.uniform4fv(U('EY'), ey);
      gl.uniform2fv(U('EA'), ea);
      // Pièces rigides, dans l'ordre de pieces.json : [angle, dx, dy].
      const fire0 = fxOn;
      const gzAt = (tq) => {
        const gq = tq % 8;
        return (
          sm(4.2, 4.9, gq) * (1 - sm(7.1, 7.9, gq)) * (-0.2 + 0.04 * Math.sin((TAU * tq) / 1.2))
        );
      };
      const gz = U2.greezA * (-0.2 + 0.04 * Math.sin((TAU * t) / 1.2));
      const fire = fire0 ? shots(t, gzAt) : { list: [], recoil: 0, greezRecoil: 0, shake: 0 };
      {
        const ba = new Float32Array(32),
          bk = new Float32Array(32),
          bf = new Float32Array(32),
          bm = new Float32Array(16);
        const bu = new Float32Array(16),
          bc = new Float32Array(24);
        fire.list.forEach((s, i) => {
          ba.set([...s.a, ...s.b], i * 4);
          bk.set([...s.col, s.w || 0.0001], i * 4);
          bf.set([s.plane, s.grp, s.flash, s.fsize], i * 4);
          bm.set(s.fm, i * 2);
          bu.set(s.u, i * 2);
          bc.set(s.core, i * 3);
        });
        gl.uniform4fv(U('BA'), ba);
        gl.uniform4fv(U('BK'), bk);
        gl.uniform4fv(U('BF'), bf);
        gl.uniform2fv(U('BM'), bm);
        gl.uniform2fv(U('BU'), bu);
        gl.uniform3fv(U('BC'), bc);
        gl.uniform4fv(U('SP'), fire.spark ?? [0, 0, 0, 0]);
        gl.uniform4fv(U('SR'), fire.sr ?? [0, 0, 0, 0]);
        gl.uniform2f(U('RC'), -2.2 * fire.recoil * 0.76, -2.2 * fire.recoil * 0.65);
      }
      gl.uniform3fv(U('PT'), [
        0,
        0,
        0, // vaisseau : immobile dans son plan (voir pieces.json)
        U2.walk,
        0,
        0, // tête de l'AT-ST
        0.09 * U2.sisH,
        -2 * U2.sisH,
        1 * U2.sisH, // casque de la Seconde Sœur, vers Cal
        gz,
        2.2 * fire.greezRecoil * 0.31,
        2.2 * fire.greezRecoil * 0.95, // blaster de Greez, levé et pointé ; recul au tir
        0.14 * U2.trpS,
        0,
        0, // casque du premier trooper
        -0.12 * U2.trpS,
        0,
        0, // casque du second
        0.2 * U2.bdT,
        0,
        -5 * U2.bdH, // BD-1 : sursaut, tête penchée
        0,
        0,
        0, // corps de BD-1 : suit Cal
      ]);
      gl.uniform1f(U('t'), t);
      gl.uniform1f(
        U('light'),
        canvas.dataset.light === 'off' || canvas.dataset.cardEffects === 'off' ? 0 : 1,
      );
      gl.uniform2f(U('ptr'), ptr[0], ptr[1]);
      // Dérive lente de la caméra (un tiers de l'amplitude), nulle à t = 0 et bouclée sur 48 s.
      const dx = 0.33 * Math.sin((TAU * t) / 16),
        dy = 0.25 * Math.sin((TAU * t) / 24);
      gl.uniform2f(
        U('cam'),
        Math.max(-1.3, Math.min(1.3, ptr[0] + dx)),
        Math.max(-1.3, Math.min(1.3, ptr[1] + dy)),
      );
      gl.uniform2f(U('res'), W, H);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      surface.removeEventListener('pointermove', move);
      surface.removeEventListener('pointerleave', leave);
      surface.removeEventListener('achievers:card-motion', cardMove);
      textures.forEach((t) => gl.deleteTexture(t));
      gl.deleteBuffer(buf);
      shaders.forEach((s) => gl.deleteShader(s));
      gl.deleteProgram(pr);
    };
  }

  (window.AchieversCards ??= {})['jedi-fallen-order'] = { mount };
})();
