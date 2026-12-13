import { GlProgram } from 'pixi.js';

export const MAX_LIGHTS = 8;

const NOISE = `
float hash(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float s=0., a=.5; for(int i=0;i<4;i++){ s+=a*noise(p); p=p*2.03+17.1; a*=.5; } return s; }`;

/** Point lights: xy = position, z = height, w = range. */
const LIGHTS = `
uniform vec4 uLightPos[${MAX_LIGHTS}];
uniform vec4 uLightColor[${MAX_LIGHTS}];
uniform vec3 uAmbient;
void shade(vec2 p, vec3 n, float gloss, out vec3 diffuse, out vec3 spec){
  diffuse = uAmbient * (.62 + .38*n.z); spec = vec3(0.);
  for(int i=0;i<${MAX_LIGHTS};i++){
    if(uLightColor[i].a <= 0.) continue;
    vec3 d = vec3(uLightPos[i].xy - p, uLightPos[i].z);
    float r = length(d) / uLightPos[i].w;
    float fall = pow(clamp(1. - r*r*r*r, 0., 1.), 2.) / (1. + 5.*r*r);
    vec3 l = normalize(d);
    vec3 c = uLightColor[i].rgb * fall;
    diffuse += c * max(dot(n,l), 0.);
    spec += c * pow(max(dot(n, normalize(l + vec3(0.,0.,1.))), 0.), gloss);
  }
}`;

const VERT = `
in vec2 aPosition; in vec2 aUV;
out vec2 vUV; out vec2 vWorld;
uniform mat3 uProjectionMatrix; uniform mat3 uWorldTransformMatrix; uniform mat3 uTransformMatrix;
void main(){
  vUV = aUV; vWorld = aPosition;
  gl_Position = vec4((uProjectionMatrix*uWorldTransformMatrix*uTransformMatrix*vec3(aPosition,1.)).xy, 0., 1.);
}`;

/** Pieces: the pose is applied here so the light uses world coordinates. */
const PIECE_VERT = `
in vec2 aPosition; in vec2 aUV;
out vec2 vUV; out vec2 vWorld; out vec2 vTurn; out float vFade;
uniform vec4 uPose;
uniform mat3 uProjectionMatrix; uniform mat3 uWorldTransformMatrix; uniform mat3 uTransformMatrix;
void main(){
  vUV = aUV; vTurn = vec2(cos(uPose.z), sin(uPose.z)); vFade = 1.;
  vec2 q = aPosition * uPose.w;
  vWorld = uPose.xy + vec2(q.x*vTurn.x - q.y*vTurn.y, q.x*vTurn.y + q.y*vTurn.x);
  gl_Position = vec4((uProjectionMatrix*uWorldTransformMatrix*uTransformMatrix*vec3(vWorld,1.)).xy, 0., 1.);
}`;

/** Shards: each triangle flies, spins and vanishes on its own; all on the graphics card. */
const SHARD_VERT = `
in vec2 aPosition; in vec2 aUV; in vec2 aCenter; in vec4 aRand;
out vec2 vUV; out vec2 vWorld; out vec2 vTurn; out float vFade;
uniform vec4 uPose; uniform vec2 uPush; uniform float uAge;
uniform mat3 uProjectionMatrix; uniform mat3 uWorldTransformMatrix; uniform mat3 uTransformMatrix;
void main(){
  float life = .55 + aRand.w*.55;
  float k = clamp(uAge/life, 0., 1.);
  float drag = 1. - exp(-uAge*4.2);
  vec2 dir = normalize(aCenter + (aRand.xy-.5)*34. + vec2(.01));
  vec2 fly = dir*(46. + 120.*aRand.z)*drag + uPush*(.35 + aRand.x)*drag;
  float a = uPose.z + (aRand.y-.5)*11.*drag;
  vTurn = vec2(cos(a), sin(a));
  vec2 q = (aPosition-aCenter) * (1. - k*k) * uPose.w;
  vWorld = uPose.xy + aCenter*uPose.w + fly + vec2(q.x*vTurn.x - q.y*vTurn.y, q.x*vTurn.y + q.y*vTurn.x);
  vUV = aUV; vFade = 1. - k*k*k;
  gl_Position = vec4((uProjectionMatrix*uWorldTransformMatrix*uTransformMatrix*vec3(vWorld,1.)).xy, 0., 1.);
}`;

/** What skins are made of, in the order of `SURFACES`. `q` is the piece's own space, so the pattern travels with it. */
const SURFACE = `
vec2 cell(vec2 p, out float edge){
  vec2 i = floor(p), f = fract(p), near = vec2(0.); float a = 9., b = 9.;
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
    vec2 g = vec2(float(x),float(y)), o = vec2(hash(i+g), hash(i+g+41.7));
    float d = length(g+o-f);
    if(d < a){ b = a; a = d; near = i+g; } else if(d < b) b = d;
  }
  edge = b - a; return near;
}
void surface(vec2 q, inout vec3 base, inout vec3 n, inout float shine, inout vec3 emit){
  float m = uMat.x, time = uMat.y, seed = uMat.w, k = uTone.a; vec3 tone = uTone.rgb;
  float slope = 1. - n.z;
  if(m < .5) return;
  if(m < 1.5){            // stone: grain and flecks
    float g = fbm(q*24.+seed);
    base = mix(base*(.66+.68*g), tone, smoothstep(.52,.70,fbm(mat2(.8,.6,-.6,.8)*q*27.-seed))*k);
    n.xy += (vec2(noise(q*66.), noise(q*66.+9.))-.5)*.26;
  } else if(m < 2.5){     // wood: growth rings cut along the trunk
    float w = fbm(vec2(q.x*4.+seed, q.y*1.3));
    float r = sin((q.x*2.2 + w*2.4)*26.);
    float pore = smoothstep(.55,.85,noise(vec2(q.x*190., q.y*9.+seed)));
    base = mix(base, tone, clamp(smoothstep(-.5,1.,r)*.62 + pore*.45, 0., 1.)*k);
    n.x += r*.05; shine *= .5 + .5*(1.-pore);
  } else if(m < 3.5){     // brushed metal: the reflection of a room that is not there
    float b = noise(vec2(q.x*7.+seed, q.y*230.)) + .5*noise(vec2(q.x*3., q.y*90.)) - .75;
    n.y += b*.22;
    float room = .5 + .5*sin(n.y*5.2 + n.x*2.6 + q.y*3.4 + .6);
    base = mix(base*.45, tone, room*room*k); shine *= .75 + .7*b;
  } else if(m < 4.5){     // marble: thin veins over clouds
    vec2 p = q*3.1 + seed; p += (vec2(fbm(p*1.7), fbm(p*1.7+5.2))-.5)*1.5;
    float v = abs(fbm(p*1.5)-.47), w = abs(fbm(p*3.4+11.)-.47);
    float vein = (1.-smoothstep(.0,.030,v)) + .4*(1.-smoothstep(.0,.018,w));
    base = mix(base*(.84+.3*fbm(p)), tone, clamp(vein,0.,1.)*k);
  } else if(m < 5.5){     // ice: light trapped at the edges, fractures inside
    float e; cell(q*5.5 + seed + fbm(q*7.)*.5, e);
    float crack = 1.-smoothstep(.0,.05,e), deep = fbm(q*6.+seed);
    base = mix(base*(.5+.8*deep), tone, (crack*.7 + smoothstep(.02,.45,slope)*.75)*k);
    emit += tone*(smoothstep(.05,.6,slope)*.10 + crack*.05)*k;
    n.xy += (vec2(noise(q*30.), noise(q*30.+7.))-.5)*.16;
  } else if(m < 6.5){     // prism: the color depends on which way the facet looks
    float h = n.x*.55 - n.y*.75 + q.y*.5 + q.x*.22 + seed*.1;
    vec3 hue = .5 + .5*cos(6.2832*(h + vec3(0.,.33,.67)));
    base = mix(base, tone*hue*1.5, k);
    emit += tone*hue*smoothstep(.03,.3,slope)*.10*k;
  } else if(m < 7.5){     // stained glass: panes held by lead
    float e; vec2 id = cell(q*vec2(6.2,5.)+seed, e); float r = hash(id+seed);
    vec3 pane = mix(tone, tone.gbr, step(.62,r)); pane = mix(pane, tone.brg, step(.84,r));
    float glass = smoothstep(.04,.09,e);
    base = mix(base, mix(base*.12, pane*(.35+.65*hash(id+3.))*(.4+base*1.6), glass), k);
    emit += pane*glass*(.035+.05*r)*k; n.xy *= mix(1., .75, glass);
  } else if(m < 8.5){     // magma: a crust that breathes over something hot
    vec2 p = q*4.4 + seed; p += (vec2(fbm(p), fbm(p+3.7))-.5)*.9;
    float e; cell(p, e);
    float heat = .55 + .45*sin(time*.9 + fbm(p*.8)*9.);
    float vein = (1.-smoothstep(.0,.085,e)), glow = (1.-smoothstep(.0,.34,e));
    base *= (.6+.75*fbm(q*22.+seed)) * (1.-.8*vein*k);
    emit += tone*(vein*(.45+.75*heat) + glow*glow*.16*heat)*k;
    n.xy += (vec2(noise(q*40.), noise(q*40.+5.))-.5)*.3;
  } else {                // stars: a night sky with a lit limb
    float cloud = fbm(q*5.+seed+time*.015), far = 0.;
    for(int i=0;i<2;i++){
      float s = i==0 ? 22. : 41.; vec2 p = q*s + seed*float(i+1), c = floor(p);
      float r = hash(c+float(i)*9.); vec2 o = vec2(hash(c+3.), hash(c+7.))*.6+.2;
      far += step(.80,r)*(1.-smoothstep(.03,.16,length(fract(p)-o)))*(.45+.55*sin(time*(1.+r*2.)+r*60.));
    }
    base = mix(base*(.78+.44*cloud), base*(.4+1.5*cloud)+vec3(.010,.004,.026)*cloud, k);
    emit += tone*max(far,0.)*.85*k + uRim.rgb*pow(smoothstep(.02,.62,slope),1.6)*.30;
  }
  n = normalize(n);
}`;

/**
 * A halftone print. `uSkin` and `uTone` are the paper and the ink, in the order that makes the side pale or dark.
 * The shading belongs to the print, so it ignores the lights of the stage; those fall on flat paper.
 */
const COLLAGE = `
float collage(vec4 t, vec2 q, inout vec3 base, inout vec3 n){
  bool dark = uSkin.g < uTone.g;
  vec3 paper = dark ? uTone.rgb : uSkin.rgb, ink = dark ? uSkin.rgb : uTone.rgb;
  float px = (fwidth(q.x)+fwidth(q.y))*.5, deep = (t.b-.5)*16., aa = max(px*110., .12);
  vec2 nn = t.rg*2.-1.; vec3 m = vec3(nn, sqrt(max(0.,1.-dot(nn,nn))));
  float lit = dot(m, normalize(vec3(-.62,-.42,.66)));
  lit += (fbm(q*13.+uMat.w)-.5)*.30 + (noise(vec2(q.x*70.+q.y*30., q.y*9.))-.5)*.10;
  float tone = dark ? smoothstep(.30,1.12,lit)*.80 : .50+.56*smoothstep(-.05,.72,lit);
  vec2 g = mat2(.7071,.7071,-.7071,.7071)*q*25.; float w = clamp(px*25.*2.2, .05, .5);
  float screen = .5+.25*(cos(6.2832*g.x)+cos(6.2832*g.y));
  float dots = smoothstep(1.-tone-w, 1.-tone+w, screen)*smoothstep(0.,.06,tone);
  vec3 print = mix(ink, paper, dots);
  print = mix(ink, print, smoothstep(1.4-aa*.6, 1.4+aa*.6, deep + (noise(q*60.)-.5)*.5));
  float margin = 1.-smoothstep(-aa, min(aa,.6), deep);
  float fibre = .90+.16*fbm(q*34.+uMat.w) - .10*noise(q*130.);
  base = mix(print, paper*1.08, margin)*fibre;
  n = normalize(vec3((vec2(noise(q*36.+uMat.w), noise(q*36.+8.))-.5)*.10, 1.));
  return margin;
}
/** A drawing made by hand, once for each side; the hollow parts burn like a candle when their turn comes. */
vec3 drawing(vec4 t, vec2 q, inout vec3 base, inout vec3 n){
  bool dark = uSkin.g < uTone.g;
  float v = dark ? t.g : t.r;
  base = (dark ? uTone.rgb : uSkin.rgb)*pow(v, 2.2)*1.1;
  n = normalize(vec3((vec2(noise(q*36.+uMat.w), noise(q*36.+8.))-.5)*.08, 1.));
  return vec3(1.,.42,.10)*1.5*t.b*max(uInner.r, max(uInner.g, uInner.b));
}`;

const PIECE_FRAG = `
in vec2 vUV; in vec2 vWorld; in vec2 vTurn; in float vFade;
out vec4 finalColor;
uniform sampler2D uRelief;
uniform vec4 uSkin;      // rgb = color, a = specular shine
uniform vec4 uRim;       // rgb = rim light, a = opacity
uniform vec4 uTone;      // rgb = second color of the surface, a = how present it is
uniform vec4 uMat;       // surface, time, gloss, seed
uniform vec3 uInner;     // light coming out of the cuts
uniform vec4 uFlash;     // rgb = color, a = how much it covers the piece
uniform vec4 uDissolve;  // rgb = edge color, a = 0 whole .. 1 dissolved
uniform vec2 uBlur;      // blur offset in uv
${LIGHTS}${NOISE}${SURFACE}${COLLAGE}
void main(){
  vec4 t = texture(uRelief, vUV);
  if(dot(uBlur,uBlur) > 1e-6){
    t = vec4(0.);
    for(int i=0;i<9;i++) t += texture(uRelief, vUV + uBlur*(float(i)/8.-.5));
    t /= 9.;
  }
  float a = t.a;
  if(a < .004) discard;
  vec2 nn = (t.rg*2.-1.);
  nn = vec2(nn.x*vTurn.x - nn.y*vTurn.y, nn.x*vTurn.y + nn.y*vTurn.x);
  vec3 n = vec3(nn, sqrt(max(0., 1.-dot(nn,nn))));
  vec3 base = uSkin.rgb, emit = vec3(0.); float shine = uSkin.a, slope = 1.-n.z;
  float slit = t.b; vec3 glow = uInner*t.b;
  if(uMat.x > 10.5){ glow = drawing(t, vUV, base, n); slit = 0.; slope = 0.; }
  else if(uMat.x > 9.5){ glow = uInner*collage(t, vUV, base, n)*.30; slit = 0.; slope = 0.; }
  else surface(vUV, base, n, shine, emit);
  vec3 diffuse, spec;
  shade(vWorld, n, uMat.z, diffuse, spec);
  vec3 c = base*diffuse + spec*shine + emit;
  c += uRim.rgb * smoothstep(.04,.5,slope) * (.35 + .65*clamp(-nn.y*1.4+.3,0.,1.)) * (uAmbient.g*2.2 + dot(diffuse,vec3(.12)));
  c = mix(c, uSkin.rgb*.045, slit);
  c += glow;
  c = mix(c, uFlash.rgb, uFlash.a);
  if(uDissolve.a > 0.){
    float m = fbm(vUV*9.)*.75 + (1.-vUV.y)*.35;
    float cut = uDissolve.a*1.25 - .05;
    a *= smoothstep(cut, cut+.02, m);
    c += uDissolve.rgb * (1.-smoothstep(cut, cut+.13, m)) * 3.5;
  }
  a *= uRim.a*vFade;
  finalColor = vec4(c*a, a);
}`;

const SHADOW_FRAG = `
in vec2 vUV; in float vFade;
out vec4 finalColor;
uniform sampler2D uShadow; uniform float uDark;
void main(){ finalColor = vec4(0.,0.,0., texture(uShadow, vUV).r*uDark*vFade); }`;

/** Floor, frame and squares in a single drawing; marks and glows come from two 8x8 textures. */
const BOARD_FRAG = `
in vec2 vUV; in vec2 vWorld;
out vec4 finalColor;
uniform sampler2D uGlow;   // rgb = glow of the square, a = last-move mark
uniform sampler2D uHints;  // r = free destination, g = capture, b = cursor, a = selection
uniform float uGround; uniform vec3 uHintInk;
${LIGHTS}${NOISE}
float box(vec2 p, float r){ vec2 d=abs(p)-r; return length(max(d,0.)) + min(max(d.x,d.y),0.); }
void main(){
  vec2 p = vWorld;
  float edge = max(abs(p.x),abs(p.y));
  float px = fwidth(p.x)+fwidth(p.y);
  float grain = fbm(p*.045);
  float speck = noise(p*.9);

  // Floor: dark stone with engraved orbits that only show where the light hits.
  float rad = length(p);
  float ring = rad/118.;
  float line = abs(fract(ring+.5)-.5)*118.;
  float groove = 1.-smoothstep(1.1, 1.1+px*1.4+.6, line);
  float ticks = step(.94, fract(atan(p.y,p.x)*36./6.2831853*(1.+floor(ring+.5)*.25)))*(1.-smoothstep(5.,7.,line));
  vec2 outDir = p/max(rad,1.);
  vec3 nG = normalize(vec3(outDir*groove*.75*sign(fract(ring+.5)-.5) + (vec2(grain,speck)-.5)*.10, 1.));
  vec3 base = vec3(.021,.022,.027)*(.65+.7*grain) * (1.-.45*groove);
  vec3 n = nG; float gloss = 22.; float shine = .10 + .30*groove + .16*ticks;
  float onBoard = 1.-smoothstep(-px*.5, px*.5, edge-432.);

  vec3 emit = vec3(0.);
  if(edge < 440.){
    vec2 c = (p+400.)/100.; vec2 id = floor(c); vec2 q = (c-id-.5)*100.;
    vec3 nB; vec3 bB; float shB;
    if(edge > 400.){
      float t = (edge-400.)/32.;
      vec2 d = abs(p.x)>abs(p.y) ? vec2(sign(p.x),0.) : vec2(0.,sign(p.y));
      nB = normalize(vec3(d*(smoothstep(.82,1.,t)*.9 - smoothstep(.16,0.,t)*.9), 1.));
      bB = vec3(.030,.031,.037)*(.8+.4*grain); shB = .35;
    } else {
      float odd = mod(id.x+id.y, 2.);
      float e = box(q, 48.6);
      vec2 d = abs(q.x)>abs(q.y) ? vec2(sign(q.x),0.) : vec2(0.,sign(q.y));
      float bev = smoothstep(-2.6,-.2,e);
      nB = normalize(vec3(d*bev*.8 + (vec2(speck,noise(p.yx*.9))-.5)*.07, 1.));
      vec3 pale = vec3(.235,.220,.194)*(.86+.26*fbm(p*vec2(.012,.06)+id*7.));
      vec3 deep = vec3(.050,.053,.064)*(.80+.40*fbm(p*vec2(.05,.012)+id*3.));
      bB = mix(pale, deep, odd) * (1.-.72*smoothstep(-.4,.5,e));
      shB = mix(.05,.07,odd);

      vec4 g = texture(uGlow, (id+.5)/8.); g.rgb = g.rgb*g.rgb*4.;
      vec4 h = texture(uHints, (id+.5)/8.);
      float inner = .42 + .58*smoothstep(-50.,-4.,e);
      emit += g.rgb * inner * (.85+.15*speck);
      // A lit square swaps its own color for the light's, instead of adding up to white.
      bB *= 1. - .86*min(1., max(g.r,max(g.g,g.b))*1.4);

      // Last-move mark: stencil corner brackets in ivory.
      vec2 aq = abs(q);
      float frame = 1.-smoothstep(1.1,1.1+px, abs(box(q,43.)));
      float corner = smoothstep(21.,21.+px, min(aq.x,aq.y));
      emit += vec3(1.,.82,.56)*(frame*corner*.62 + .035)*g.a;

      // Hints, cursor and selection.
      float dotR = abs(q.x)+abs(q.y);
      float dotM = (1.-smoothstep(13.,13.+px*1.4,dotR)) * smoothstep(3.4,3.4+px,abs(q.x));
      emit += uHintInk*dotM*h.r*.9;
      float tri = smoothstep(72.,72.+px*1.5, dotR)*(1.-smoothstep(-5.,-5.+px,e));
      emit += uHintInk*tri*h.g*.85;
      emit += vec3(1.,.86,.62)*(.05 + frame*.35)*h.b;
      emit += vec3(1.,.80,.50)*(.16*inner + frame*.9)*h.a;
    }
    base = mix(base, bB, onBoard); n = normalize(mix(n, nB, onBoard)); shine = mix(shine, shB, onBoard);
    gloss = mix(gloss, 34., onBoard); emit *= onBoard;
  } else {
    base *= 1. - .75*exp(-max(edge-432.,0.)/46.);   // contact shadow of the frame
  }

  // Glow leaking from the squares to their neighbours and to the frame.
  vec4 spill = texture(uGlow, (p+400.)/800.); spill.rgb = spill.rgb*spill.rgb*4.;
  emit += spill.rgb * (edge<432. ? .22 : .10*exp(-(edge-432.)/40.)) * (.4+base*5.);

  vec3 diffuse, spec;
  shade(p, n, gloss, diffuse, spec);
  float dim = edge<432. ? 1. : uGround;
  finalColor = vec4((base*diffuse + spec*shine*.5)*dim + emit, 1.);
}`;

const PARTICLE_VERT = `
in vec2 aPosition; in vec2 aUV; in vec4 aColor;
out vec2 vUV; out vec4 vColor;
uniform mat3 uProjectionMatrix; uniform mat3 uWorldTransformMatrix; uniform mat3 uTransformMatrix;
void main(){ vUV=aUV; vColor=aColor; gl_Position = vec4((uProjectionMatrix*uWorldTransformMatrix*uTransformMatrix*vec3(aPosition,1.)).xy,0.,1.); }`;
const PARTICLE_FRAG = `
in vec2 vUV; in vec4 vColor; out vec4 finalColor;
void main(){ float d = length(vUV); float g = pow(max(0.,1.-d),2.2) + 1.6*smoothstep(.34,.0,d); finalColor = vec4(vColor.rgb*vColor.a*g, 0.); }`;

/** Beam: vUV.x along the path, vUV.y from -1 to 1 across. */
const BEAM_FRAG = `
in vec2 vUV; out vec4 finalColor;
uniform vec3 uInk; uniform float uHead; uniform float uTail; uniform float uPower; uniform float uLength; uniform float uTime;
${NOISE}
void main(){
  float x = vUV.x, y = abs(vUV.y);
  float body = smoothstep(uTail-.001, uTail+.25*max(.2,uHead-uTail), x) * (1.-smoothstep(uHead-12./uLength, uHead, x));
  float flow = fbm(vec2(x*uLength*.018 - uTime*5., vUV.y*2.2));
  float core = exp(-y*y*90.)*1.6 + exp(-y*y*9.)*.42*(.45+flow);
  float tip = exp(-pow((x-uHead)*uLength/26.,2.))*exp(-y*y*14.)*2.2*step(uTail,x);
  finalColor = vec4(uInk*(core*body + tip)*uPower, 0.);
}`;

/** Arrows, marked squares and premove: exact shapes, with the edge softened right here. */
const SKETCH_FRAG = `
in vec2 vWorld; out vec4 finalColor;
uniform vec2 uA; uniform vec2 uB; uniform vec2 uC; uniform vec4 uInk; uniform float uKind;
const float W = 11., HEAD = 38., WING = 27., GAP = 5.;
float bar(vec2 p, vec2 a, vec2 d, float n){
  vec2 q = p - a; return max(abs(dot(q,d) - n*.5) - n*.5, abs(dot(q,vec2(-d.y,d.x))) - W);
}
void main(){
  vec2 p = vWorld; float px = length(dFdx(p))*.75, cover;
  if(uKind < .5){
    vec2 d1 = normalize(uB-uA), d2 = normalize(uC-uB), base = uC - d2*HEAD;
    float bent = step(.01, 1. - dot(d1,d2));
    float s = min(bar(p, uA, d1, length(uB-uA) + max(2., W*bent)), bar(p, uB, d2, max(0., length(uC-uB) - HEAD)));
    float u = dot(p-base, d2), v = abs(dot(p-base, vec2(-d2.y,d2.x)));
    s = max(s, u + GAP);
    float head = max(-u, dot(vec2(u-HEAD, v), normalize(vec2(WING, HEAD))));
    cover = 1. - smoothstep(-px, px, min(s, head));
  } else if(uKind < 1.5){
    cover = 1. - smoothstep(-px, px, abs(length(p-uA) - 42.) - 3.5);
  } else if(uKind > 2.5){
    vec2 q = abs(p-uA); cover = 1. - smoothstep(-px, px, max(q.x,q.y) - 49.);
  } else {
    vec2 q = abs(p-uA); float d = max(q.x,q.y) - 47.;
    cover = (1. - smoothstep(-px, px, d)) * mix(.34, 1., smoothstep(-4.-px, -4.+px, d));
  }
  float a = cover*uInk.a;
  finalColor = vec4(uInk.rgb*a, a);
}`;

const RING_FRAG = `
in vec2 vUV; out vec4 finalColor;
uniform vec3 uInk; uniform float uRadius; uniform float uWidth; uniform float uPower;
${NOISE}
void main(){
  float d = length(vUV);
  float a = atan(vUV.y,vUV.x);
  float w = uWidth*(.6+.8*noise(vec2(a*3.,uRadius*4.)));
  float r = exp(-pow((d-uRadius)/w,2.)) + .22*smoothstep(uRadius-.34,uRadius,d)*step(d,uRadius);
  finalColor = vec4(uInk*r*uPower*smoothstep(1.,.9,d), 0.);
}`;

/** Eclipse: opaque disc with a solar corona around it. */
const CORONA_FRAG = `
in vec2 vUV; out vec4 finalColor;
uniform vec3 uInk; uniform float uOpen; uniform float uPower; uniform float uTime;
${NOISE}
void main(){
  float d = length(vUV)*3.2;
  float a = atan(vUV.y,vUV.x);
  vec2 dir = vec2(cos(a),sin(a));
  float rays = fbm(dir*2.6 + uTime*.12)*.65 + fbm(dir*7. - uTime*.2)*.55;
  float off = max(d-uOpen,0.);
  float limb = exp(-off*26.)*2.6;
  float halo = exp(-off*(2.4+3.6*(1.-rays)))*rays*1.15;
  float outside = smoothstep(uOpen-.015,uOpen+.015,d);
  float gem = exp(-dot(vUV*3.2-vec2(.707,-.707)*uOpen, vUV*3.2-vec2(.707,-.707)*uOpen)*60.)*4.;
  float fade = smoothstep(3.2,1.2,d);
  vec3 c = uInk*((limb+halo)*outside + gem)*fade*uPower;
  finalColor = vec4(c, (1.-outside)*.88*min(uPower*1.6,1.));
}`;

const POST_VERT = `
in vec2 aPosition; in vec2 aUV; out vec2 vUV;
void main(){ vUV = aUV; gl_Position = vec4(aPosition, 0., 1.); }`;

const DOWN_FRAG = `
in vec2 vUV; out vec4 finalColor; uniform sampler2D uSrc; uniform vec2 uTexel; uniform float uThreshold;
vec3 tap(vec2 o){ vec3 c = min(texture(uSrc, vUV+o*uTexel).rgb, vec3(24.));
  if(uThreshold>0.){ float l=max(c.r,max(c.g,c.b)); c *= smoothstep(uThreshold*.6,uThreshold*1.5,l); } return c; }
void main(){
  vec3 c = tap(vec2(0.))*.25 + (tap(vec2(-1.,-1.))+tap(vec2(1.,-1.))+tap(vec2(-1.,1.))+tap(vec2(1.,1.)))*.125
    + (tap(vec2(-2.,0.))+tap(vec2(2.,0.))+tap(vec2(0.,-2.))+tap(vec2(0.,2.)))*.0625;
  finalColor = vec4(c,1.);
}`;

const UP_FRAG = `
in vec2 vUV; out vec4 finalColor; uniform sampler2D uSrc; uniform sampler2D uBase; uniform vec2 uTexel; uniform float uSpread;
void main(){
  vec3 c = texture(uSrc,vUV).rgb*4.;
  c += (texture(uSrc,vUV+vec2(uTexel.x,0.)).rgb+texture(uSrc,vUV-vec2(uTexel.x,0.)).rgb
      + texture(uSrc,vUV+vec2(0.,uTexel.y)).rgb+texture(uSrc,vUV-vec2(0.,uTexel.y)).rgb)*2.;
  c += texture(uSrc,vUV+uTexel).rgb+texture(uSrc,vUV-uTexel).rgb
     + texture(uSrc,vUV+vec2(uTexel.x,-uTexel.y)).rgb+texture(uSrc,vUV+vec2(-uTexel.x,uTexel.y)).rgb;
  finalColor = vec4(texture(uBase,vUV).rgb + c/16.*uSpread, 1.);
}`;

/** The scene texture has its origin at the top; the screen, at the bottom. */
const FINAL_VERT = `
in vec2 aPosition; in vec2 aUV; out vec2 vUV;
void main(){ vUV = vec2(aUV.x, 1.-aUV.y); gl_Position = vec4(aPosition, 0., 1.); }`;

const FINAL_FRAG = `
in vec2 vUV; out vec4 finalColor;
uniform sampler2D uScene; uniform sampler2D uBloom;
uniform vec4 uShock[3];    // center in uv, radius and strength (units of screen height)
uniform vec4 uInvert;      // center in uv, radius, amount
uniform vec3 uTint;
uniform vec4 uGrade;       // exposure, desaturation, vignette, aberration
uniform vec4 uMisc;        // screen ratio, time, grain, glow
${NOISE}
vec3 tone(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
void main(){
  vec2 asp = vec2(uMisc.x,1.);
  vec2 uv = vUV; float press = 0.;
  for(int i=0;i<3;i++){
    if(uShock[i].w <= 0.) continue;
    vec2 d = (vUV-uShock[i].xy)*asp; float r = length(d);
    float w = exp(-pow((r-uShock[i].z)/.045,2.))*uShock[i].w;
    uv -= d/max(r,1e-4)/asp*w; press += w;
  }
  vec2 cd = (vUV-.5)*(uGrade.w + press*1.6);
  vec3 s = vec3(texture(uScene,uv-cd).r, texture(uScene,uv).g, texture(uScene,uv+cd).b);
  s += texture(uBloom,uv).rgb*uMisc.w;
  vec2 vg = (vUV-.5)*vec2(min(asp.x,1.5),1.);
  s *= uGrade.x*(1. - uGrade.z*smoothstep(.22,.95,length(vg)));
  float l = dot(s,vec3(.2126,.7152,.0722));
  s = mix(s, vec3(l), uGrade.y);
  s += l*uTint;
  s = pow(tone(s), vec3(1./2.2));
  if(uInvert.w > 0.){
    float d = length((vUV-uInvert.xy)*asp);
    float m = (1.-smoothstep(uInvert.z-.012,uInvert.z,d))*uInvert.w;
    float g = dot(s,vec3(.3,.59,.11));
    vec3 neg = mix(vec3(.93,.96,1.), vec3(.02,.05,.38), smoothstep(.02,.72,g));
    s = mix(s, neg, m);
    s += vec3(.25,.45,1.)*exp(-pow((d-uInvert.z)/.010,2.))*uInvert.w;
  }
  s += (hash(vUV*vec2(1931.,1077.)+fract(uMisc.y)*7.)-.5)*uMisc.z;
  finalColor = vec4(s,1.);
}`;

const program = (name: string, vertex: string, fragment: string) => GlProgram.from({
  name, vertex: `#version 300 es\n${vertex}`, fragment: `#version 300 es\n${fragment}`, preferredFragmentPrecision: 'highp',
});
export const PROGRAMS = {
  board: program('board', VERT, BOARD_FRAG),
  piece: program('piece', PIECE_VERT, PIECE_FRAG),
  shadow: program('shadow', PIECE_VERT, SHADOW_FRAG),
  shards: program('shards', SHARD_VERT, PIECE_FRAG),
  particles: program('particles', PARTICLE_VERT, PARTICLE_FRAG),
  beam: program('beam', VERT, BEAM_FRAG),
  sketch: program('sketch', VERT, SKETCH_FRAG),
  ring: program('ring', VERT, RING_FRAG),
  corona: program('corona', VERT, CORONA_FRAG),
  down: program('down', POST_VERT, DOWN_FRAG),
  up: program('up', POST_VERT, UP_FRAG),
  final: program('final', FINAL_VERT, FINAL_FRAG),
};
