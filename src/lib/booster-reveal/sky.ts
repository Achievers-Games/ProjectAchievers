/**
 * Le fond de l'ouverture : des facettes taillées comme le dos des cartes, des traits dans l'axe du
 * logo, et l'étoile du logo pour onde de choc.
 */
const FRAGMENT = `
  precision highp float;
  uniform vec2 taille,centre; uniform float phase,t,p,charge,onde,fond,trou,secousse; uniform vec3 teinte;
  float h(vec2 q){q=fract(q*vec2(123.34,456.21));q+=dot(q,q+45.32);return fract(q.x*q.y);}
  // facets : un pavage oblique coupé en triangles, chaque face a sa lumière
  float facets(vec2 q,float e){
    q*=e; vec2 s=vec2(q.x+q.y*.62,q.y*1.15-q.x*.30),i=floor(s),f=s-i; float d=step(f.x+f.y,1.);
    float g=h(i+d*17.3); return g*(.72+.28*sin(t*(.25+g*.5)+g*40.));
  }
  void main(){
    vec2 q=(gl_FragCoord.xy-centre*taille)/min(taille.x,taille.y*1.08)*2.;
    q+=secousse*.012*vec2(sin(t*71.),cos(t*83.));
    float r=length(q);
    vec3 c=vec3(.020,.026,.050);
    float a=facets(q+vec2(0.,phase*.02),1.15),b=facets(q*1.07+3.1+vec2(0.,phase*.05),2.9);
    float pres=exp(-r*(1.25-charge*.45));
    c+=mix(vec3(.10,.16,.30),teinte,.35+charge*.5)*(a*a*.55+b*b*b*.45)*(.16+pres*(.35+charge*1.5));
    // traits tranchants qui filent dans l'axe du A
    vec2 ax=normalize(vec2(.62,.78)),no=vec2(-ax.y,ax.x); float lo=dot(q,ax),la=dot(q,no);
    for(int i=0;i<2;i++){
      float fi=float(i),nb=9.+fi*13.,id=floor(la*nb),g=h(vec2(id,fi+3.)),x=fract(lo*.33+g*9.-phase*(.55+g*.8));
      float l=smoothstep(.0,.26,x)*smoothstep(.30,.27,x),w=abs(fract(la*nb)-.5);
      c+=mix(vec3(.75,.88,1.),teinte,.65)*l*smoothstep(.10*x/.28+.02,.0,w)*step(.60,g)*(.05+charge*.75)*smoothstep(.1,.8,r);
    }
    // au-delà de 100 % : éclats de lumière à bords francs, depuis l'étoile
    float an=atan(q.x,q.y)/6.2831853+.5;
    for(int i=0;i<2;i++){
      float fi=float(i),nb=14.+fi*9.,z=mod(an*nb+(fi-.5)*t*.35+nb,nb),id=floor(z),g=h(vec2(id,fi+8.)),w=abs(fract(z)-.5);
      c+=teinte*step(w,.12+.3*g)*step(.35,g)*max(0.,p-1.)*(.10+.12*g)*(.7+.3*sin(t*3.+g*30.))*exp(-r*.55)*smoothstep(.02,.35,r);
    }
    // l'étoile à quatre branches du logo
    vec2 m=abs(q)*vec2(1.14,1.); float et=pow(pow(m.x+.0001,.55)+pow(m.y+.0001,.55),1.818);
    c+=teinte*(charge*.20+max(0.,p-1.)*.05)*exp(-et*.9);
    float o=abs(et-onde*9.);
    c+=(teinte+.3)*.05/(o+.05)*smoothstep(1.,.1,onde);
    c*=1.-trou*smoothstep(2.6,.3,r);
    c*=1.-.14*r*r*.5;
    c=1.-exp(-max(c,0.)*1.5);
    gl_FragColor=vec4(c*fond+(h(gl_FragCoord.xy*.37+fract(t))-.5)*.012,1.);
  }`;

const NUMBERS = ['p', 'charge', 'onde', 'fond', 'trou', 'secousse'] as const;
const CALM = {
  /** Le chiffre du logo : 1 pour 100 %. Au-delà, des rayons sortent de l'étoile. */
  p: 0,
  /** L'énergie du fond, de 0 à 1 et un peu plus. */
  charge: 0,
  /** L'avancée de l'onde de choc, de 0 à 1 ; 9 la cache. */
  onde: 9,
  /** La lumière d'ensemble. */
  fond: 1,
  /** Le noir qui part du centre. */
  trou: 0,
  secousse: 0,
  teinte: [0.38, 0.65, 0.98] as [number, number, number],
  centre: [0.5, 0.5] as [number, number],
};

export function createSky(canvas: HTMLCanvasElement, light: boolean) {
  const state = structuredClone(CALM);
  const gl = canvas.getContext('webgl', { antialias: false, alpha: false });
  const program = gl && link(gl);
  // Sans WebGL, la scène se joue sur le fond uni de la page.
  if (!gl || !program) return { state, pause() {}, destroy() {} };

  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, 'a');
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
  const at = (name: string) => gl.getUniformLocation(program, name);
  const numbers = NUMBERS.map((name) => [name, at(name)] as const);
  const [size, center, tint, clock, drift] = ['taille', 'centre', 'teinte', 't', 'phase'].map(at);

  const start = performance.now();
  let phase = 0;
  let last = start;
  let active = true;
  let frame = requestAnimationFrame(draw);

  // La finesse s'adapte : si les images arrivent en retard, le fond se dessine en plus petit.
  let quality = 1;
  let spent = 0;
  let count = 0;
  function adapt(elapsed: number) {
    if (elapsed > 200) return;
    spent += elapsed;
    if (++count < 24) return;
    if (spent / count > 21) quality = Math.max(0.6, quality * 0.8);
    spent = count = 0;
  }

  function draw(now: number) {
    frame = requestAnimationFrame(draw);
    const elapsed = now - last;
    last = now;
    if (!gl || !active || document.hidden) return;
    adapt(elapsed);
    const ratio = Math.min(devicePixelRatio || 1, light ? 1.25 : 1.5) * quality;
    const width = Math.round(innerWidth * ratio);
    const height = Math.round(innerHeight * ratio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      gl.viewport(0, 0, width, height);
    }
    phase += (Math.min(100, elapsed) / 1000) * (0.05 + state.charge * 0.75);
    gl.uniform1f(drift!, phase);
    gl.uniform1f(clock!, (now - start) / 1000);
    gl.uniform2f(size!, width, height);
    gl.uniform2f(center!, ...state.centre);
    gl.uniform3f(tint!, ...state.teinte);
    for (const [name, location] of numbers) gl.uniform1f(location, state[name]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  return {
    state,
    /** À l'arrêt dès que le décor d'un jeu le recouvre : c'est l'effet le plus cher de la scène. */
    pause(value: boolean) {
      active = !value;
    },
    destroy() {
      cancelAnimationFrame(frame);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
export type Sky = ReturnType<typeof createSky>;

function link(gl: WebGLRenderingContext) {
  const program = gl.createProgram();
  const sources = [
    [gl.VERTEX_SHADER, 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}'],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const;
  for (const [type, source] of sources) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null;
}
