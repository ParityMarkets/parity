// The foggy shoreline, drawn in WebGL. Light follows the New York session: fog at night, low sun at the open.
// Kept apart from React: one function that owns a canvas and returns a handle.

const FS = [
  "precision highp float;uniform vec2 r;uniform float t,fog,lit,dk,hz,band,mir,lx;",
  "float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}",
  "float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),f.x),f.y);}",
  "float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*noise(p);p=p*2.03+vec2(11.3,7.1);a*=.5;}return s;}",
  "vec3 am(){return mix(vec3(.985,.770,.440),vec3(.949,.663,.231),dk);}",
  "vec3 sky(vec2 uv,vec3 bg){float y=max(uv.y-hz,0.)/(1.-hz);",
  " vec3 lo=mix(vec3(.975,.962,.935),vec3(.100,.130,.220),dk);",
  " vec3 c=mix(lo,bg,smoothstep(0.,.72,y));",
  " float gx=exp(-pow((uv.x-lx)*1.5,2.));",
  " float g=lit*(.80*exp(-y*10.)*(.30+.70*gx)+.34*exp(-y*3.2)*gx);",
  " return mix(c,am(),clamp(g,0.,1.)*.88);}",
  "float land(vec2 p){float hh=band*(.07+.26*fbm(vec2(p.x*3.6+2.,3.)))*smoothstep(-.02,.10,p.x)*smoothstep(.50,.20,p.x);return smoothstep(hh,hh-.003,p.y-hz)*step(hz,p.y);}",
  "void main(){vec2 uv=gl_FragCoord.xy/r;if(mir>.5)uv.x=1.-uv.x;float asp=r.x/r.y;",
  " vec3 bg=mix(vec3(.957,.945,.918),vec3(.043,.063,.125),dk);",
  " vec3 landC=mix(vec3(.50,.53,.61),vec3(.060,.080,.150),dk);",
  " float d=hz-uv.y;vec3 col;float rip=0.;",
  " if(d<=0.){col=sky(uv,bg);col=mix(col,landC,land(uv)*(1.-fog*.78)*.9);}",
  " else{rip=(noise(vec2(uv.x*26.,d*340.-t*.22))-.5)*.016*smoothstep(0.,.08,d);",
  "  vec2 ru=vec2(uv.x+rip*.6,hz+d*.9+rip);col=sky(ru,bg);",
  "  col=mix(col,landC,land(ru)*(1.-fog*.78)*.6);",
  "  vec3 wt=mix(vec3(.770,.790,.825),vec3(.050,.070,.135),dk);",
  "  col=mix(col,wt,.34+.30*smoothstep(0.,band*1.6,d));}",
  " float pm=0.,px=1.5/r.y;",
  " for(int i=0;i<7;i++){float f=float(i)/6.;float s=1./(1.+f*5.);float sp=(s-.1667)/.8333;",
  "  float bx=.615+.285*sp;float by=hz-band*(.05+.70*sp);float ht=band*(.085+.50*sp);float w=band*(.007+.030*sp);",
  "  float hzf=1.-fog*(.30+.68*(1.-sp));",
  "  float dx=abs(uv.x-bx)*asp;",
  "  float m=smoothstep(w,w-px,dx)*step(by,uv.y)*smoothstep(by+ht,by+ht-px,uv.y);",
  "  float dx2=abs(uv.x+rip*2.2-bx)*asp;float yy=by-uv.y;",
  "  float mr=smoothstep(w,w-px*2.,dx2)*step(0.,yy)*smoothstep(ht*1.15,0.,yy)*.5;",
  "  pm=max(pm,max(m,mr)*hzf);}",
  " col=mix(col,mix(vec3(.170,.200,.285),vec3(.015,.022,.050),dk),pm);",
  " float n=fbm(vec2(uv.x*1.5*asp+t*.011,uv.y*5.-t*.004));float n2=fbm(vec2(uv.x*.9*asp-t*.007,uv.y*9.+3.));",
  " float bf=exp(-pow((uv.y-hz)/(band*.85+.035),2.));float low=smoothstep(hz+band*.2,hz-band*1.4,uv.y);",
  " float fa=fog*(bf*(.50+.70*n)+low*.42*(.45+n2));",
  " vec3 fc=mix(mix(vec3(.960,.950,.928),vec3(.118,.148,.240),dk),am(),lit*.10);",
  " col=mix(col,fc,clamp(fa,0.,.95));",
  " col=mix(col,bg,smoothstep(hz-band*.95,hz-band*2.7,uv.y)*.84);",
  " col=mix(col,bg,smoothstep(.09,0.,uv.y));",
  " col+=(hash(gl_FragCoord.xy+fract(t)*91.)-.5)*.020;",
  " gl_FragColor=vec4(col,1.);}",
].join("\n");

export interface Light {
  fog: number;
  lit: number;
  lx: number;
}
export interface SceneHandle {
  poke(): void;
  size(): void;
  destroy(): void;
}

export function makeScene(
  cv: HTMLCanvasElement,
  // `dark` pins the night palette: used where the scene is only ever shown in the dark theme, so it is already
  // navy on the first frame after a theme switch
  opts: { mirror?: boolean; dark?: boolean; geo: (w: number, h: number) => { hz: number; band: number }; target: () => Light },
): SceneHandle | null {
  const RM = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const root = document.documentElement;
  let gl: WebGLRenderingContext | null = null;
  try {
    gl = cv.getContext("webgl", { antialias: false, alpha: false, powerPreference: "low-power" });
  } catch {}
  if (!gl) {
    cv.style.display = "none";
    return null;
  }
  const g = gl;
  const sh = (type: number, src: string) => {
    const s = g.createShader(type)!;
    g.shaderSource(s, src);
    g.compileShader(s);
    return g.getShaderParameter(s, g.COMPILE_STATUS) ? s : null;
  };
  const vs = sh(g.VERTEX_SHADER, "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}");
  const fs = sh(g.FRAGMENT_SHADER, FS);
  if (!vs || !fs) {
    cv.style.display = "none";
    return null;
  }
  const pr = g.createProgram()!;
  g.attachShader(pr, vs);
  g.attachShader(pr, fs);
  g.linkProgram(pr);
  if (!g.getProgramParameter(pr, g.LINK_STATUS)) {
    cv.style.display = "none";
    return null;
  }
  g.useProgram(pr);
  const b = g.createBuffer();
  g.bindBuffer(g.ARRAY_BUFFER, b);
  g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW);
  const loc = g.getAttribLocation(pr, "p");
  g.enableVertexAttribArray(loc);
  g.vertexAttribPointer(loc, 2, g.FLOAT, false, 0, 0);
  const U: Record<string, WebGLUniformLocation | null> = {};
  for (const n of ["r", "t", "fog", "lit", "dk", "hz", "band", "mir", "lx"]) U[n] = g.getUniformLocation(pr, n);
  const isDark = () => (opts.dark || root.getAttribute("data-theme") === "dark" ? 1 : 0);
  const cur = { fog: 0.95, lit: 0, dk: isDark(), lx: 0.5 };
  let vis = true;
  let raf = 0;
  let last = 0;
  let T = Math.random() * 40;
  let geo = { hz: 0.5, band: 0.2 };
  let dead = false;

  function size() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = cv.clientWidth;
    const h = cv.clientHeight;
    if (!w || !h) return;
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    g.viewport(0, 0, cv.width, cv.height);
    geo = opts.geo(w, h);
  }
  function draw(now: number) {
    raf = 0;
    if (dead) return;
    const dt = Math.min(0.1, (now - last) / 1000 || 0);
    last = now;
    if (!RM) T += dt;
    const tg = { ...opts.target(), dk: isDark() };
    const k = RM ? 1 : 1 - Math.exp(-dt * 1.1);
    let moving = false;
    for (const n of ["fog", "lit", "dk", "lx"] as const) {
      cur[n] += (tg[n] - cur[n]) * k;
      if (Math.abs(tg[n] - cur[n]) > 0.002) moving = true;
    }
    g.uniform2f(U.r!, cv.width, cv.height);
    g.uniform1f(U.t!, T);
    g.uniform1f(U.fog!, cur.fog);
    g.uniform1f(U.lit!, cur.lit);
    g.uniform1f(U.dk!, cur.dk);
    g.uniform1f(U.hz!, geo.hz);
    g.uniform1f(U.band!, geo.band);
    g.uniform1f(U.mir!, opts.mirror ? 1 : 0);
    g.uniform1f(U.lx!, cur.lx);
    g.drawArrays(g.TRIANGLES, 0, 3);
    if (vis && (!RM || moving)) raf = requestAnimationFrame(draw);
  }
  function poke() {
    if (!raf && vis && !dead) {
      last = performance.now();
      raf = requestAnimationFrame(draw);
    }
  }
  const io = "IntersectionObserver" in window ? new IntersectionObserver((e) => { vis = e[0]!.isIntersecting; poke(); }) : null;
  io?.observe(cv);
  const ro = "ResizeObserver" in window ? new ResizeObserver(() => { size(); poke(); }) : null;
  ro?.observe(cv);
  const onVis = () => { if (!document.hidden) poke(); };
  document.addEventListener("visibilitychange", onVis);
  window.addEventListener("parity-theme", poke);
  size();
  poke();
  return {
    poke,
    size,
    destroy() {
      dead = true;
      if (raf) cancelAnimationFrame(raf);
      io?.disconnect();
      ro?.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("parity-theme", poke);
    },
  };
}
