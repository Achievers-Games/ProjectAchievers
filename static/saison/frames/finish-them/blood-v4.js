/* Moving liquid volumes, rendered as a smooth density surface. No polar texture remap. */
(() => {
  const W = 768,
    C = 384,
    R = 210,
    TAU = Math.PI * 2,
    INTRO = 3.2;
  const clamp = (x) => Math.max(0, Math.min(1, x));
  const smooth = (a, b, t) => {
    const x = clamp((t - a) / (b - a));
    return x * x * (3 - 2 * x);
  };
  const rand = (n) => {
    const x = Math.sin(n * 127.1 + 47.2) * 43758.5453;
    return x - Math.floor(x);
  };
  const mix = (a, b, t) => a + (b - a) * t;
  const image = (src) =>
    new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = src;
    });
  function cubic(a, b, c, d, t) {
    const u = 1 - t;
    return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
  }
  const particles = Array.from({ length: 390 }, (_, i) => {
    const group = i % 2,
      index = Math.floor(i / 2),
      f = index / 194;
    const a = group ? mix(-0.12, 1.64, f) : mix(3.04, 4.81, f);
    const width = (rand(i + 8) - 0.5) * (8 + 26 * Math.pow(Math.sin(f * TAU * 1.5), 4));
    const radial = 226 + width + 7 * Math.sin(f * 11);
    let x = C + Math.cos(a) * radial,
      y = C + Math.sin(a) * radial;
    // Tangential tails make a broken, asymmetric silhouette instead of a ring.
    if (f < 0.13) {
      x += (0.13 - f) * (group ? 270 : -245);
      y += (0.13 - f) * (group ? -290 : 220);
    }
    if (f > 0.88) {
      x += (f - 0.88) * (group ? 210 : 260);
      y += (f - 0.88) * (group ? 220 : -180);
    }
    return { i, group, f, a, x, y, r: 9.5 + rand(i + 31) * 5.5, delay: rand(i + 79) * 0.08 };
  });
  const vertexDensity = `attribute vec4 particle;uniform float size;uniform float targetScale;varying float weight;
void main(){gl_Position=vec4(particle.x/size*2.-1.,1.-particle.y/size*2.,0.,1.);gl_PointSize=particle.z*2.*targetScale;weight=particle.w;}`;
  const fragDensity = `precision mediump float;varying float weight;void main(){vec2 p=gl_PointCoord*2.-1.;float d=dot(p,p);if(d>1.)discard;float k=pow(1.-d,2.)*weight;gl_FragColor=vec4(k,k,k,k);}`;
  const vertexSurface =
    'attribute vec2 p;varying vec2 uv;void main(){uv=p*.5+.5;gl_Position=vec4(p,0.,1.);}';
  const fragSurface = `precision highp float;uniform sampler2D field;uniform sampler2D material;uniform float size;uniform float clock;varying vec2 uv;
float d(vec2 p){return texture2D(field,p).r;}
void main(){
 float v=d(uv);float alpha=smoothstep(.035,.055,v);if(alpha<.005)discard;
 vec2 e=vec2(1./size,0.);float dx=d(uv+e.xy)-d(uv-e.xy);float dy=d(uv+e.yx)-d(uv-e.yx);
 vec3 n=normalize(vec3(-dx*12.*size/768.,-dy*12.*size/768.,.3));vec3 eye=vec3(0.,0.,1.);
 vec3 light=normalize(vec3(-.7,1.3,4.));vec3 halfv=normalize(light+eye);
 float dif=max(0.,dot(n,light));float spec=pow(max(0.,dot(n,halfv)),42.);
 float strip=pow(max(0.,dot(n,normalize(vec3(.35,.15,1.)))),110.);
 float fres=pow(1.-max(0.,n.z),2.);
 vec3 deep=vec3(.13,.0015,.012);vec3 red=vec3(.38,.003,.022);
 vec3 color=mix(red,deep,smoothstep(.19,.85,v))*(.35+dif*.65);
 vec2 drift=vec2(sin(clock*1.5707963),cos(clock*1.5707963))*.014;
 vec3 detail=texture2D(material,fract(uv*.78+.12+n.xy*.06+drift)).rgb;
 color=color*.38+detail*(.7+dif*.5)+vec3(.12,.001,.005)*fres;
 color+=vec3(1.,.76,.7)*spec*.3+vec3(.8,.32,.29)*strip*.18;
 gl_FragColor=vec4(color,alpha*.99);
}`;

  async function create(canvas, options = {}) {
    const [portrait, materialImage] = await Promise.all([
      options.portrait ? image(options.portrait) : null,
      image(options.texture || 'liquid-material-v4.png'),
    ]);
    const G = Math.min(W, canvas.width);
    const gpu = document.createElement('canvas');
    gpu.width = gpu.height = G;
    const gl = gpu.getContext('webgl', {
      alpha: true,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
    });
    if (!gl) throw new Error('WebGL unavailable');
    function program(v, f) {
      const p = gl.createProgram();
      for (const [type, source] of [
        [gl.VERTEX_SHADER, v],
        [gl.FRAGMENT_SHADER, f],
      ]) {
        const s = gl.createShader(type);
        gl.shaderSource(s, source);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
        gl.attachShader(p, s);
      }
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      return p;
    }
    const densityProgram = program(vertexDensity, fragDensity),
      surfaceProgram = program(vertexSurface, fragSurface);
    const dataBuffer = gl.createBuffer(),
      quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW,
    );
    const density = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, density);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, G, G, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    const material = gl.createTexture();
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, material);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, materialImage);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    gl.activeTexture(gl.TEXTURE0);
    const target = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, density, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
      throw new Error('Liquid framebuffer incomplete');
    const ctx = canvas.getContext('2d');
    const data = [];
    function add(x, y, r, weight = 0.06) {
      if (r > 0.05) data.push(x, y, r, weight);
    }
    function positions(t, intro) {
      data.length = 0;
      const local = intro ? mix(0, 4, t / INTRO) : ((t % 4) + 4) % 4;
      for (const p of particles) {
        const phase = (local / 4) * TAU;
        const breathing = Math.sin(phase + p.f * TAU) * 1.6;
        const idleX = p.x + Math.cos(p.a) * breathing + Math.sin(phase * 2 + p.f * 9) * 0.8;
        const idleY = p.y + Math.sin(p.a) * breathing + Math.cos(phase + p.f * 11) * 0.8;
        if (!intro) {
          add(idleX, idleY, p.r);
          continue;
        }
        const age = t - 0.18 - p.delay - p.f * 0.12;
        if (age < 0) continue;
        // The entire stream travels through the canvas. Its volume never scales.
        const flight = clamp(age / 0.75);
        const startX = p.group ? W + 70 : -70;
        const startY = p.group ? 240 + p.f * 130 : 180 + p.f * 120;
        const endX = p.group ? 100 + rand(p.i + 7) * 90 : 625 + rand(p.i + 7) * 90;
        const endY = p.group ? 575 + rand(p.i + 10) * 50 : 490 + rand(p.i + 10) * 90;
        let x = cubic(startX, p.group ? 590 : 180, p.group ? 330 : 490, endX, flight);
        let y = cubic(startY, p.group ? 170 : 270, p.group ? 480 : 420, endY, flight);
        const membrane = Math.sin(flight * Math.PI) * (rand(p.i + 300) - 0.5) * 96;
        x += membrane * 0.3;
        y += membrane;
        // Capillary return follows bent paths and retains velocity, rather than contracting radially.
        const returnT = smooth(0.82 + p.delay, 2.65 + p.delay, t);
        const curve = Math.sin(returnT * Math.PI) * (p.group ? 1 : -1);
        x = mix(x, idleX, returnT) + curve * (45 + rand(p.i + 12) * 80);
        y = mix(y, idleY, returnT) - Math.sin(returnT * Math.PI) * (35 + rand(p.i + 13) * 55);
        const cohesion = smooth(0.15, 0.55, age);
        const spray = (1 - returnT) * (1 - cohesion) * 4;
        x += (rand(p.i + 51) - 0.5) * spray;
        y += (rand(p.i + 52) - 0.5) * spray;
        add(x, y, p.r);
      }
      // Neck formation, pinch-off and ballistic fall. Each droplet keeps its mass.
      for (let j = 0; j < 4; j++) {
        const phase = (((local / 4 + j * 0.237) % 1) + 1) % 1;
        const x = [395, 489, 567, 130][j],
          y = [622, 590, 518, 429][j];
        const grow = smooth(0, 0.65, phase),
          fall = smooth(0.67, 1, phase);
        const tipY = y + grow * 21 + fall * 75;
        const available = intro ? smooth(1.7, 2.7, t) : 1;
        if (available < 0.01) continue;
        for (let k = 0; k < 8; k++) {
          const f = k / 7;
          const neck = phase < 0.67 ? 1 : 1 - smooth(0.67, 0.79, phase) * Math.sin(f * Math.PI);
          const radius = (4.5 - 2 * f) * neck * available;
          add(x + Math.sin(f * 2.7 + j) * 1.5, y + f * grow * 21, radius, 0.25);
        }
        const alpha = 1 - smooth(0.92, 1, phase);
        add(x, tipY, (3.7 + grow * 0.6) * available * alpha, 0.3);
      }
      // Satellite drops fly past the face and leave the frame under gravity.
      if (intro)
        for (let i = 0; i < 80; i++) {
          const u = t - 0.45 - rand(i + 100) * 0.3;
          if (u < 0 || u > 2.2) continue;
          const a = rand(i + 3) * TAU,
            v = 110 + rand(i + 14) * 260;
          const x = C + Math.cos(a) * v * u,
            y = C + Math.sin(a) * v * u + 160 * u * u;
          add(x, y, (2 + rand(i + 28) * 4) * (1 - smooth(1.8, 2.2, u)), 0.3);
        }
    }
    function liquid(clock) {
      gl.viewport(0, 0, G, G);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(densityProgram);
      gl.uniform1f(gl.getUniformLocation(densityProgram, 'size'), W);
      gl.uniform1f(gl.getUniformLocation(densityProgram, 'targetScale'), G / W);
      gl.bindBuffer(gl.ARRAY_BUFFER, dataBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW);
      const attr = gl.getAttribLocation(densityProgram, 'particle');
      gl.enableVertexAttribArray(attr);
      gl.vertexAttribPointer(attr, 4, gl.FLOAT, false, 0, 0);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.drawArrays(gl.POINTS, 0, data.length / 4);
      gl.disable(gl.BLEND);
      gl.disableVertexAttribArray(attr);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(surfaceProgram);
      gl.bindBuffer(gl.ARRAY_BUFFER, quad);
      const p = gl.getAttribLocation(surfaceProgram, 'p');
      gl.enableVertexAttribArray(p);
      gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
      gl.bindTexture(gl.TEXTURE_2D, density);
      gl.uniform1i(gl.getUniformLocation(surfaceProgram, 'material'), 1);
      gl.uniform1f(gl.getUniformLocation(surfaceProgram, 'size'), G);
      gl.uniform1f(gl.getUniformLocation(surfaceProgram, 'clock'), clock);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      gl.disableVertexAttribArray(p);
    }
    function rails(opacity) {
      ctx.save();
      ctx.globalAlpha = opacity;
      const g = ctx.createLinearGradient(170, 170, 600, 610);
      g.addColorStop(0, '#646069');
      g.addColorStop(0.15, '#1d1b20');
      g.addColorStop(0.48, '#07070b');
      g.addColorStop(0.8, '#161017');
      g.addColorStop(1, '#562332');
      ctx.fillStyle = g;
      ctx.strokeStyle = '#5e1b30';
      ctx.lineWidth = 1;
      for (const points of [
        [
          [146, 375],
          [201, 219],
          [371, 150],
          [217, 235],
          [169, 372],
        ],
        [
          [395, 614],
          [590, 569],
          [628, 397],
          [573, 550],
          [399, 591],
        ],
      ]) {
        ctx.beginPath();
        points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }
    function slash(t, start, angle, offset) {
      const u = (t - start) / 0.26;
      if (u <= 0 || u >= 1) return;
      ctx.save();
      ctx.translate(C, C + offset);
      ctx.rotate(angle);
      const head = -610 + u * 1370;
      ctx.globalAlpha = Math.sin(u * Math.PI);
      ctx.fillStyle = '#80091f';
      ctx.shadowColor = '#d9133b';
      ctx.shadowBlur = 16;
      ctx.beginPath();
      ctx.moveTo(head - 420, -14);
      ctx.lineTo(head + 50, 0);
      ctx.lineTo(head - 360, 19);
      ctx.lineTo(head - 470, 2);
      ctx.fill();
      ctx.fillStyle = '#ffe2dd';
      ctx.shadowBlur = 6;
      ctx.beginPath();
      ctx.moveTo(head - 330, -1);
      ctx.lineTo(head + 70, 0);
      ctx.lineTo(head - 290, 2);
      ctx.fill();
      ctx.restore();
    }
    function render(seconds, mode = 'auto') {
      const intro = mode === 'intro' || (mode === 'auto' && seconds < INTRO);
      const t = intro ? seconds : mode === 'idle' ? seconds : seconds - INTRO;
      positions(t, intro);
      liquid(intro ? (t / INTRO) * 4 : t);
      ctx.setTransform(canvas.width / W, 0, 0, canvas.height / W, 0, 0);
      ctx.clearRect(0, 0, W, W);
      if (portrait) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(C, C, R, 0, TAU);
        ctx.clip();
        ctx.drawImage(portrait, C - R, C - R, R * 2, R * 2);
        ctx.restore();
      }
      if (intro && t < 1.6) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(C, C, R, 0, TAU);
        ctx.clip();
        ctx.translate(C, C);
        ctx.rotate(-0.43);
        ctx.fillStyle = '#09030a';
        const width = 520 * (1 - smooth(0.72, 1.6, t));
        ctx.fillRect(-260, -260, width, 520);
        ctx.restore();
      }
      rails(intro ? smooth(1.05, 2.55, t) : 1);
      // Stable avatar and camera; velocity belongs to individual fluid volumes.
      ctx.drawImage(gpu, 0, 0, W, W);
      if (intro) {
        slash(t, 0.06, -0.43, -30);
        slash(t, 0.23, -0.5, 35);
        slash(t, 0.52, 0.45, 8);
      }
    }
    return {
      render,
      dispose: () => {
        gl.deleteFramebuffer(target);
        gl.deleteTexture(density);
        gl.deleteTexture(material);
        gl.deleteBuffer(dataBuffer);
        gl.deleteBuffer(quad);
        gl.deleteProgram(densityProgram);
        gl.deleteProgram(surfaceProgram);
      },
    };
  }
  window.BloodFrame = { create };
})();
