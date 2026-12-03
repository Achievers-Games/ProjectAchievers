/* Finish Them: textured liquid, one-shot impact, then a seamless four-second idle. */
(() => {
  const TAU = Math.PI * 2;
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const ease = (a, b, x) => {
    const p = clamp((x - a) / (b - a));
    return p * p * (3 - 2 * p);
  };
  const random = (n) => {
    const x = Math.sin(n * 127.1 + 13.7) * 43758.5453;
    return x - Math.floor(x);
  };
  const load = (src) =>
    new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  const vertex = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
  const fragment = `precision highp float;
uniform sampler2D blood;uniform vec2 resolution;uniform float clock;uniform float reveal;uniform float impact;uniform float appear;
const float PI=3.14159265359;
void main(){
 vec2 p=gl_FragCoord.xy/resolution-.5;
 float r=length(p);float a=atan(p.y,p.x);float phase=clock*1.57079632679;
 float breath=sin(phase)*.0015;
 float outer=.485+impact*.035;
 float inner=mix(.025,.408,reveal)+breath;
 float flow=sin(a*9.+phase)*.0017+sin(a*17.-phase*2.)*.0007;
 float radial=(r-inner-flow)/(outer-inner);
 float sourceRadius=.318+radial*.187;
 float angle=a+sin(a*5.+phase)*.009+sin(a*13.-phase)*.003+impact*.15*(1.-radial);
 vec2 uv=.5+vec2(cos(angle),sin(angle))*sourceRadius;
 vec4 c=texture2D(blood,uv);
 c.a*=smoothstep(inner-.002,inner+.003,r)*(1.-smoothstep(outer,outer+.009,r));
 c.a*=appear;
 c.rgb*=.79+impact*.55+sin(a*7.+phase)*.07;
 if(radial<-.03||radial>1.08)c=vec4(0.);
 gl_FragColor=c;
}`;

  async function create(canvas, options) {
    const [image, portrait] = await Promise.all([
      load(options.texture),
      options.portrait ? load(options.portrait) : Promise.resolve(null),
    ]);
    const gpu = document.createElement('canvas');
    gpu.width = gpu.height = 512;
    const gl = gpu.getContext('webgl', {
      alpha: true,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
    });
    if (!gl) throw new Error('WebGL unavailable');
    const shader = (type, text) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, text);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const program = gl.createProgram();
    gl.attachShader(program, shader(gl.VERTEX_SHADER, vertex));
    gl.attachShader(program, shader(gl.FRAGMENT_SHADER, fragment));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw new Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW,
    );
    const loc = gl.getAttribLocation(program, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const uniforms = Object.fromEntries(
      ['clock', 'reveal', 'impact', 'appear'].map((k) => [k, gl.getUniformLocation(program, k)]),
    );
    gl.uniform2f(gl.getUniformLocation(program, 'resolution'), 512, 512);
    const ctx = canvas.getContext('2d');
    const drop = (x, y, r, stretch = 1, angle = 0, opacity = 1) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.scale(1, stretch);
      ctx.globalAlpha *= opacity;
      const gradient = ctx.createRadialGradient(-r * 0.38, -r * 0.4, 0.1, 0, 0, r);
      gradient.addColorStop(0, '#ffb5a9');
      gradient.addColorStop(0.14, '#dc2834');
      gradient.addColorStop(0.45, '#9b061d');
      gradient.addColorStop(1, '#240009');
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.ellipse(0, 0, r, r, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    };
    const slash = (t, delay, rotation, width) => {
      const u = (t - delay) / 0.18;
      if (u <= 0 || u >= 1) return;
      ctx.save();
      ctx.translate(256, 256);
      ctx.rotate(rotation);
      ctx.globalAlpha = Math.sin(u * Math.PI);
      ctx.shadowBlur = 22;
      ctx.shadowColor = '#f2192a';
      ctx.fillStyle = '#a90a23';
      const x = -330 + u * 720;
      ctx.beginPath();
      ctx.moveTo(x - 180, -width);
      ctx.lineTo(x + 140, 0);
      ctx.lineTo(x - 180, width);
      ctx.lineTo(x - 230, 0);
      ctx.closePath();
      ctx.fill();
      ctx.shadowBlur = 8;
      ctx.fillStyle = '#fff0db';
      ctx.beginPath();
      ctx.moveTo(x - 160, -1.5);
      ctx.lineTo(x + 140, 0);
      ctx.lineTo(x - 160, 1.5);
      ctx.fill();
      ctx.restore();
    };
    function render(seconds, mode = 'auto') {
      const intro = mode === 'intro' || (mode === 'auto' && seconds < 2.1);
      const t = intro ? seconds : 10;
      const clock = intro ? seconds : (((mode === 'idle' ? seconds : seconds - 2.1) % 4) + 4) % 4;
      const reveal = intro ? ease(0.64, 1.62, t) : 1;
      const impact = intro ? Math.exp(-Math.max(0, t - 0.42) * 5) * ease(0.33, 0.44, t) : 0;
      const appear = intro ? ease(0.3, 0.48, t) : 1;
      ctx.setTransform(canvas.width / 512, 0, 0, canvas.height / 512, 0, 0);
      ctx.clearRect(0, 0, 512, 512);
      if (portrait) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(256, 256, 209.84, 0, TAU);
        ctx.clip();
        ctx.drawImage(portrait, 46, 46, 420, 420);
        ctx.restore();
      }
      if (intro && reveal < 1) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(256, 256, 210, 0, TAU);
        ctx.clip();
        const cover = ctx.createRadialGradient(256, 256, 0, 256, 256, 245);
        cover.addColorStop(0, '#100307');
        cover.addColorStop(0.75, '#080207');
        cover.addColorStop(1, '#3b0312');
        ctx.fillStyle = cover;
        ctx.globalAlpha = 1 - reveal;
        ctx.fillRect(0, 0, 512, 512);
        const aperture = 210 * reveal;
        if (aperture > 0) {
          ctx.globalCompositeOperation = portrait ? 'source-over' : 'destination-out';
          ctx.globalAlpha = 1;
          if (!portrait) {
            ctx.beginPath();
            ctx.arc(256, 256, aperture, 0, TAU);
            ctx.fill();
          } else {
            ctx.save();
            ctx.beginPath();
            ctx.arc(256, 256, aperture, 0, TAU);
            ctx.clip();
            ctx.drawImage(portrait, 46, 46, 420, 420);
            ctx.restore();
          }
        }
        ctx.restore();
      }
      // The texture actually flows; the avatar and the complete ring never rotate.
      gl.uniform1f(uniforms.clock, clock);
      gl.uniform1f(uniforms.reveal, reveal);
      gl.uniform1f(uniforms.impact, impact);
      gl.uniform1f(uniforms.appear, appear);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      ctx.save();
      if (impact > 0.02)
        ctx.translate(Math.sin(t * 147) * impact * 4, Math.cos(t * 193) * impact * 3);
      ctx.drawImage(gpu, 0, 0);
      ctx.restore();
      if (intro) {
        slash(t, 0.14, -0.48, 10);
        slash(t, 0.3, 0.49, 15);
        const u = t - 0.4;
        if (u > 0 && u < 1.6) {
          const opacity = 1 - ease(0.75, 1.6, u);
          for (let i = 0; i < 115; i++) {
            const a = random(i + 4) * TAU,
              speed = 85 + random(i + 19) * 290;
            const dist = 18 + speed * (1 - Math.exp(-u * 2.7));
            const x = 256 + Math.cos(a) * dist,
              y = 256 + Math.sin(a) * dist + u * u * 45;
            if (x < 8 || x > 504 || y < 8 || y > 504) continue;
            drop(
              x,
              y,
              1 + random(i + 91) * 4.5,
              1.1 + random(i + 31) * 1.6,
              a - Math.PI / 2,
              opacity * (0.4 + random(i) * 0.6),
            );
          }
          ctx.save();
          ctx.strokeStyle = `rgba(211,15,37,${Math.max(0, (1 - u * 2) * 0.7)})`;
          ctx.lineWidth = 1 + impact * 3;
          ctx.shadowColor = '#ee2137';
          ctx.shadowBlur = 16;
          ctx.beginPath();
          ctx.arc(256, 256, 80 + u * 390, 0, TAU);
          ctx.stroke();
          ctx.restore();
        }
      }
      // Sparse falling drops and viscous threads: deterministic 4 s seamless loop.
      if (reveal > 0.9) {
        for (let i = 0; i < 5; i++) {
          const angle = [0.88, 1.12, 1.91, 2.18, 2.6][i];
          const phase = (clock / 4 + i * 0.231) % 1;
          const x = 256 + Math.cos(angle) * 216,
            y = 256 + Math.sin(angle) * 216;
          const h = 7 + (Math.sin(phase * TAU) * 0.5 + 0.5) * (10 + i * 2);
          ctx.save();
          ctx.fillStyle = '#8c091d';
          ctx.beginPath();
          ctx.moveTo(x - 2.5, y - 3);
          ctx.bezierCurveTo(x - 1, y + 7, x - 2, y + h, x, y + h);
          ctx.bezierCurveTo(x + 3, y + h + 3, x + 1, y + 4, x + 3, y - 3);
          ctx.fill();
          ctx.strokeStyle = '#e4797d';
          ctx.globalAlpha = 0.55;
          ctx.lineWidth = 0.6;
          ctx.beginPath();
          ctx.moveTo(x - 0.5, y);
          ctx.lineTo(x, y + h - 2);
          ctx.stroke();
          ctx.restore();
          const fall = clamp((phase - 0.4) / 0.6);
          if (fall > 0)
            drop(x + Math.sin(i) * 2, y + h + fall * 22, 1.8, 1.6, 0, Math.sin(fall * Math.PI));
        }
      }
    }
    return {
      render,
      dispose: () => {
        gl.deleteTexture(texture);
        gl.deleteBuffer(buffer);
        gl.deleteProgram(program);
      },
    };
  }
  window.BloodFrame = { create };
})();
