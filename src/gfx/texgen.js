// GPU procedural PBR texture synthesis.
// Every surface in the game is painted here at load time: each definition provides a
// height function H(uv) and a material function M(uv, h) and is baked into
// albedo / normal / ORM(+height) maps that tile seamlessly.
import * as THREE from 'three';

const COMMON = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform int uMode; uniform float uPx; uniform float uBump;
#define PI 3.14159265
#define sat(x) clamp(x,0.,1.)
float h11(float n){ return fract(sin(n*127.1+3.7)*43758.5453); }
float h21(vec2 p){ vec3 p3=fract(vec3(p.xyx)*.1031); p3+=dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
vec2 h22(vec2 p){ vec3 p3=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); p3+=dot(p3,p3.yzx+33.33); return fract((p3.xx+p3.yz)*p3.zy); }
// periodic gradient noise, ~[0,1]
float gn(vec2 p, vec2 per){
  vec2 i=floor(p), f=fract(p); vec2 u=f*f*f*(f*(f*6.-15.)+10.);
  vec2 a=h22(mod(i,per))*2.-1., b=h22(mod(i+vec2(1,0),per))*2.-1., c=h22(mod(i+vec2(0,1),per))*2.-1., d=h22(mod(i+vec2(1,1),per))*2.-1.;
  return mix(mix(dot(a,f),dot(b,f-vec2(1,0)),u.x), mix(dot(c,f-vec2(0,1)),dot(d,f-vec2(1,1)),u.x), u.y)*0.75+0.5;
}
float fbm(vec2 uv, vec2 per, int oct){
  float a=.5, s=0., n=0.;
  for(int i=0;i<8;i++){ if(i>=oct)break; s+=a*gn(uv*per+float(i)*7.31, per); n+=a; per*=2.; a*=.5; }
  return s/n;
}
float ridge(vec2 uv, vec2 per, int oct){
  float a=.5, s=0., n=0.;
  for(int i=0;i<8;i++){ if(i>=oct)break; s+=a*(1.-abs(2.*gn(uv*per+float(i)*3.17, per)-1.)); n+=a; per*=2.; a*=.5; }
  return s/n;
}
// periodic voronoi: x=F1, y=F2, z=cell id
vec3 vor(vec2 p, vec2 per){
  vec2 n=floor(p), f=fract(p); float d1=8., d2=8.; vec2 id=vec2(0.);
  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){
    vec2 g=vec2(float(i),float(j)); vec2 c=mod(n+g,per); vec2 o=h22(c+.5); vec2 r=g+o-f; float d=dot(r,r);
    if(d<d1){ d2=d1; d1=d; id=c; } else if(d<d2){ d2=d; }
  }
  return vec3(sqrt(d1), sqrt(d2), h21(id+7.7));
}
`;

const MAIN = /* glsl */ `
void main(){
  vec2 uv=vUv; float h=H(uv);
  if(uMode==1){
    float hx=H(uv+vec2(uPx,0.))-H(uv-vec2(uPx,0.));
    float hy=H(uv+vec2(0.,uPx))-H(uv-vec2(0.,uPx));
    vec3 n=normalize(vec3(-hx*uBump,-hy*uBump,1.));
    gl_FragColor=vec4(n*.5+.5,1.); return;
  }
  vec4 col; vec3 orm; M(uv,h,col,orm);
  if(uMode==0) gl_FragColor=col; else gl_FragColor=vec4(orm,h);
}`;

const DEFS = {};

// ---- tree bark -------------------------------------------------------------
DEFS.bark = { bump: 5.0, glsl: /* glsl */ `
float H(vec2 uv){
  float w=fbm(uv,vec2(3.,2.),3);
  vec2 p=vec2(uv.x+(w-.5)*.09, uv.y);
  float r1=1.-abs(2.*gn(vec2(p.x*7.,p.y*1.),vec2(7.,1.))-1.);
  float r2=1.-abs(2.*gn(vec2(p.x*15.+3.3,p.y*3.),vec2(15.,3.))-1.);
  float plates=pow(r1,1.4)*.6+pow(r2,2.)*.28;
  float fine=fbm(p,vec2(28.,6.),4);
  float h=plates*.85+fine*.28;
  return sat(smoothstep(.12,.95,h));
}
void M(vec2 uv,float h,out vec4 col,out vec3 orm){
  float lo=fbm(uv,vec2(2.,2.),3), md=fbm(uv+.3,vec2(9.,5.),3);
  vec3 c=mix(vec3(.07,.035,.03),vec3(.47,.27,.13),smoothstep(.1,.95,h));
  c=mix(c,vec3(.50,.38,.25),smoothstep(.6,1.,h)*md*.6);
  c=mix(c,vec3(.34,.20,.13),smoothstep(.45,.7,lo)*.35);
  float moss=smoothstep(.56,.72,fbm(uv+.7,vec2(4.,3.),4))*smoothstep(.75,.25,h);
  c=mix(c,vec3(.13,.20,.06),moss*.75);
  col=vec4(c,1.);
  orm=vec3(mix(.35,1.,smoothstep(0.,.6,h)), mix(.96,.78,h), 0.);
}`};

// ---- natural rock ----------------------------------------------------------
DEFS.rock = { bump: 6.0, glsl: /* glsl */ `
float H(vec2 uv){
  vec2 w=vec2(fbm(uv,vec2(4.),4),fbm(uv+.37,vec2(4.),4))-.5;
  vec2 p=uv+w*.11;
  float base=fbm(p,vec2(3.),6);
  float rd=ridge(p,vec2(5.),5);
  vec2 w2=vec2(fbm(uv+.11,vec2(7.),3),fbm(uv+.83,vec2(7.),3))-.5;
  vec3 v=vor((p+w2*.09)*3.,vec2(3.));
  float crack=smoothstep(.0,.03,v.y-v.x);
  vec3 v2=vor((p+w2*.05)*9.,vec2(9.));
  float fine=smoothstep(.0,.035,v2.y-v2.x);
  float h=base*.55+rd*.38+v.z*.14;
  h*=mix(.5,1.,crack)*mix(.86,1.,fine);
  return sat(h*1.2);
}
void M(vec2 uv,float h,out vec4 col,out vec3 orm){
  float lo=fbm(uv,vec2(2.),4), md=fbm(uv+.5,vec2(11.),4);
  vec3 c=mix(vec3(.20,.19,.19),vec3(.52,.49,.44),smoothstep(.2,.85,h));
  c=mix(c,vec3(.44,.38,.30),smoothstep(.4,.7,lo)*.5);
  c=mix(c,vec3(.30,.33,.38),smoothstep(.55,.35,lo)*.35);
  c*=.85+.3*md;
  vec3 v=vor(uv*13.,vec2(13.));
  float lichen=step(.9,v.z)*smoothstep(.34,.16,v.x+md*.2);
  c=mix(c,mix(vec3(.50,.55,.30),vec3(.62,.60,.44),h21(vec2(v.z,1.))),lichen*.8);
  col=vec4(c,1.);
  orm=vec3(mix(.4,1.,smoothstep(.05,.55,h)), mix(.95,.72,h), 0.);
}`};

// ---- cavern rock: slate blues, wet, mineral veins --------------------------
DEFS.caveRock = { bump: 6.0, glsl: /* glsl */ `
float H(vec2 uv){
  vec2 w=vec2(fbm(uv,vec2(3.),4),fbm(uv+.61,vec2(3.),4))-.5;
  vec2 p=uv+w*.14;
  float strata=.5+.5*sin((p.y+w.x*.25)*PI*2.*7.);
  float base=fbm(p,vec2(4.),6);
  float rd=ridge(p,vec2(4.,7.),5);
  vec3 v=vor(p*5.,vec2(5.));
  float crack=smoothstep(.0,.05,v.y-v.x);
  float h=base*.45+rd*.3+strata*.12+v.z*.16;
  return sat(h*mix(.5,1.,crack)*1.2);
}
void M(vec2 uv,float h,out vec4 col,out vec3 orm){
  float lo=fbm(uv,vec2(2.),4), md=fbm(uv+.5,vec2(13.),4);
  vec3 c=mix(vec3(.07,.075,.11),vec3(.30,.31,.40),smoothstep(.15,.9,h));
  c=mix(c,vec3(.24,.20,.32),smoothstep(.45,.7,lo)*.5);
  c=mix(c,vec3(.14,.25,.28),smoothstep(.5,.3,lo)*.35);
  c*=.82+.36*md;
  vec2 w=vec2(fbm(uv,vec2(5.),3),fbm(uv+.2,vec2(5.),3))-.5;
  vec3 v=vor((uv+w*.1)*4.,vec2(4.));
  float vein=smoothstep(.03,.0,v.y-v.x)*smoothstep(.4,.6,md);
  c=mix(c,vec3(.55,.80,.90),vein*.7);
  col=vec4(c,1.);
  orm=vec3(mix(.4,1.,smoothstep(.05,.55,h)), mix(.75,.42,h)-vein*.2, 0.);
}`};

// ---- castle masonry --------------------------------------------------------
DEFS.bricks = { bump: 7.0, glsl: /* glsl */ `
// returns: x = brick mask (0 mortar .. 1 face), y = id, z = id2, w = bevel zone
vec4 brick(vec2 uv){
  float rows=8.; float y=uv.y*rows; float r=floor(y);
  float n=3.+floor(h11(r+1.7)*2.99);
  float x=uv.x*n+h11(r*3.1+.5);
  float c=mod(floor(x),n);
  vec2 f=vec2(fract(x),fract(y));
  vec2 size=vec2(1./n,1./rows);
  float id=h21(vec2(c,r)+.5), id2=h21(vec2(c,r)+9.5);
  vec2 p=(f-.5)*size; float rad=.012+.01*id2;
  vec2 q=abs(p)-size*.5+rad;
  float d=length(max(q,0.))+min(max(q.x,q.y),0.)-rad;
  float chip=(fbm(uv,vec2(24.),3)-.5)*.014+(fbm(uv,vec2(6.),2)-.5)*.008;
  float e=-d+chip;
  float mask=smoothstep(.004,.017,e);
  float bev=smoothstep(.004,.012,e)*(1.-smoothstep(.014,.034,e));
  return vec4(mask,id,id2,bev);
}
float H(vec2 uv){
  vec4 b=brick(uv);
  float surf=fbm(uv,vec2(20.),5);
  float pits=smoothstep(.60,.72,fbm(uv+.21,vec2(40.),3));
  float mortar=.12+.10*fbm(uv,vec2(64.),3);
  float face=.55+.32*b.y+surf*.22-pits*.12;
  return sat(mix(mortar,face,b.x));
}
void M(vec2 uv,float h,out vec4 col,out vec3 orm){
  vec4 b=brick(uv);
  float lo=fbm(uv,vec2(2.),3), md=fbm(uv+.4,vec2(14.),4);
  vec3 warm=vec3(.50,.45,.38), cool=vec3(.38,.40,.43), ochre=vec3(.58,.47,.31), dark=vec3(.29,.28,.28);
  vec3 c=mix(warm,cool,smoothstep(.2,.8,b.y));
  c=mix(c,ochre,step(.78,b.z)*.8);
  c=mix(c,dark,step(b.z,.12)*.7);
  c*=.80+.4*md;
  c=mix(c,c*1.28+.03,b.w*.6);
  c=mix(c,c*vec3(.72,.70,.66),smoothstep(.55,.75,lo)*.5);
  vec3 mortar=vec3(.27,.245,.21)*(.8+.4*md);
  float mossM=smoothstep(.5,.68,fbm(uv+.9,vec2(3.),4));
  mortar=mix(mortar,vec3(.14,.20,.07),mossM*.8);
  c=mix(c,vec3(.17,.24,.09),mossM*b.w*.5);
  c=mix(mortar,c,b.x);
  col=vec4(c,1.);
  orm=vec3(mix(.45,1.,b.x), mix(.97,.82,b.x)-md*.08, 0.);
}`};

// ---- flagstone paving ------------------------------------------------------
DEFS.flagstone = { bump: 6.0, glsl: /* glsl */ `
vec4 flag(vec2 uv){
  vec2 w=vec2(fbm(uv,vec2(6.),3),fbm(uv+.5,vec2(6.),3))-.5;
  vec3 v=vor((uv+w*.035)*5.,vec2(5.));
  float e=v.y-v.x+(fbm(uv,vec2(32.),3)-.5)*.05;
  return vec4(smoothstep(.035,.11,e), v.z, v.x, smoothstep(.035,.07,e)*(1.-smoothstep(.09,.2,e)));
}
float H(vec2 uv){
  vec4 f=flag(uv);
  float surf=fbm(uv,vec2(22.),5);
  return sat(mix(.08+.1*fbm(uv,vec2(60.),2), .58+.25*f.y+surf*.2-.07*smoothstep(.5,.1,f.z), f.x));
}
void M(vec2 uv,float h,out vec4 col,out vec3 orm){
  vec4 f=flag(uv);
  float md=fbm(uv+.4,vec2(14.),4), lo=fbm(uv,vec2(2.),3);
  vec3 c=mix(vec3(.46,.42,.36),vec3(.36,.38,.42),smoothstep(.25,.75,f.y));
  c=mix(c,vec3(.52,.44,.34),step(.8,fract(f.y*7.3))*.7);
  c*=.8+.4*md;
  c=mix(c,c*1.22,f.w*.5);
  vec3 gap=mix(vec3(.12,.09,.06),vec3(.14,.22,.07),smoothstep(.4,.6,lo));
  c=mix(gap,c,f.x);
  c=mix(c,vec3(.17,.25,.09),smoothstep(.62,.78,fbm(uv+.2,vec2(5.),4))*.45*f.x);
  col=vec4(c,1.);
  orm=vec3(mix(.4,1.,f.x), mix(.96,.74,f.x)-md*.1, 0.);
}`};

// ---- mossy forest floor ----------------------------------------------------
DEFS.grass = { bump: 3.5, glsl: /* glsl */ `
float H(vec2 uv){
  vec3 v=vor(uv*11.,vec2(11.));
  return sat((1.-smoothstep(0.,.75,v.x))*.5+fbm(uv,vec2(18.),5)*.55);
}
void M(vec2 uv,float h,out vec4 col,out vec3 orm){
  float lo=fbm(uv,vec2(3.),3), md=fbm(uv+.3,vec2(24.),3);
  vec3 c=mix(vec3(.035,.085,.022),vec3(.17,.32,.065),smoothstep(.2,.9,h));
  c=mix(c,vec3(.30,.40,.085),smoothstep(.52,.75,lo)*.55);
  c=mix(c,vec3(.06,.16,.09),smoothstep(.5,.3,lo)*.4);
  c*=.8+.45*md;
  for(int i=0;i<9;i++){
    vec2 ce=h22(vec2(float(i)*3.7,1.3)); float a=h11(float(i)+.3)*6.28;
    vec2 d=fract(uv-ce+.5)-.5; d=mat2(cos(a),-sin(a),sin(a),cos(a))*d;
    float lf=1.-smoothstep(.8,1.,length(d/vec2(.035,.016)));
    vec3 lc=mix(vec3(.42,.22,.05),vec3(.50,.40,.09),h11(float(i)*1.7));
    c=mix(c,lc*(.8+.4*md),lf*.85);
  }
  col=vec4(c,1.);
  orm=vec3(mix(.55,1.,h), .93, 0.);
}`};

// ---- dirt path with embedded pebbles ---------------------------------------
DEFS.dirt = { bump: 5.0, glsl: /* glsl */ `
vec3 peb(vec2 uv){ vec3 v=vor(uv*13.,vec2(13.)); float is=step(.86,v.z); float r=.16+.2*fract(v.z*13.7); return vec3(is*smoothstep(r,r*.3,v.x), v.z, is); }
float H(vec2 uv){
  float soil=fbm(uv,vec2(6.),6);
  vec3 p=peb(uv);
  return sat(soil*.55+p.x*.5);
}
void M(vec2 uv,float h,out vec4 col,out vec3 orm){
  float soil=fbm(uv,vec2(6.),6), md=fbm(uv+.4,vec2(20.),3), lo=fbm(uv,vec2(2.),3);
  vec3 c=mix(vec3(.13,.085,.05),vec3(.40,.29,.18),smoothstep(.25,.8,soil));
  c=mix(c,vec3(.33,.27,.20),smoothstep(.5,.7,lo)*.5);
  c*=.8+.4*md;
  vec3 p=peb(uv);
  vec3 pc=mix(vec3(.20,.17,.14),vec3(.36,.31,.24),fract(p.y*9.1));
  c=mix(c,pc*(.8+.4*md),smoothstep(.15,.5,p.x)*.75);
  col=vec4(c,1.);
  orm=vec3(mix(.5,1.,h), mix(.97,.8,p.x), 0.);
}`};

// ---- weathered wooden planks (grain along v) -------------------------------
DEFS.wood = { bump: 4.5, glsl: /* glsl */ `
vec4 plank(vec2 uv){
  float n=4.; float x=uv.x*n; float id=floor(x); float fx=fract(x);
  float off=h11(id+3.1);
  float e=min(fx,1.-fx)/n;
  float cut=abs(fract(uv.y+off)-.5);
  float mask=smoothstep(.0025,.007,e)*smoothstep(.0015,.005,cut);
  return vec4(mask,id,off,fx);
}
float grain(vec2 uv, vec4 p){
  float y=uv.y+p.z*5.;
  float g=fbm(vec2(uv.x,y),vec2(40.,3.),4);
  vec2 k=vec2(p.w-.3-.4*h11(p.y+7.), fract(uv.y+p.z*.7)-.5);
  float kd=length(k*vec2(1.,3.5));
  float rings=.5+.5*sin((uv.x*40.+g*5.+ .9*exp(-kd*kd*30.)*6.)*PI);
  return mix(g,rings,.45)-.5*smoothstep(.09,.02,kd);
}
float H(vec2 uv){
  vec4 p=plank(uv);
  float g=grain(uv,p);
  return sat((.5+.3*g+.12*h11(p.y+.9))*p.x);
}
void M(vec2 uv,float h,out vec4 col,out vec3 orm){
  vec4 p=plank(uv);
  float g=grain(uv,p), md=fbm(uv,vec2(8.,24.),3);
  vec3 c=mix(vec3(.17,.10,.06),vec3(.50,.35,.21),smoothstep(.0,.9,g));
  c*=.78+.4*h11(p.y+2.2);
  c=mix(c,vec3(.42,.39,.34),smoothstep(.5,.8,md)*.45);
  c=mix(vec3(.04,.03,.02),c,p.x);
  col=vec4(c,1.);
  orm=vec3(mix(.3,1.,p.x), .68+.2*md, 0.);
}`};

// ---- slate roof shingles ---------------------------------------------------
DEFS.shingles = { bump: 7.0, glsl: /* glsl */ `
vec4 shingle(vec2 uv){
  float rows=8., cols=6.; float y=uv.y*rows; float r=floor(y);
  float x=uv.x*cols+.5*mod(r,2.); float c=mod(floor(x),cols);
  vec2 f=vec2(fract(x),fract(y));
  float t=2.*f.x-1.;
  float yb=.38*(1.-sqrt(max(0.,1.-t*t*.96)));
  float inside=smoothstep(-.02,.05,f.y-yb);
  float id=h21(vec2(c,r)+.5);
  return vec4(inside,id,f.y-yb,f.x);
}
float H(vec2 uv){
  vec4 s=shingle(uv);
  float body=1.-s.z*.62+(s.y-.5)*.14;
  float h=mix(.22,body,s.x);
  h-=.06*smoothstep(.05,.0,min(s.w,1.-s.w))*s.x;
  return sat(h+(fbm(uv,vec2(40.),3)-.5)*.1);
}
void M(vec2 uv,float h,out vec4 col,out vec3 orm){
  vec4 s=shingle(uv);
  float md=fbm(uv,vec2(18.),4), lo=fbm(uv+.2,vec2(3.),3);
  vec3 c=mix(vec3(.13,.19,.28),vec3(.23,.30,.40),s.y);
  c=mix(c,vec3(.26,.20,.33),step(.72,fract(s.y*5.3))*.75);
  c=mix(c,vec3(.15,.29,.27),step(.82,fract(s.y*11.7))*.7);
  c*=.78+.45*md;
  c=mix(c,c*1.35,smoothstep(.12,.0,s.z)*s.x*.6);
  c=mix(c,vec3(.14,.22,.08),smoothstep(.58,.75,lo)*.5);
  c=mix(vec3(.03,.035,.05),c,mix(.35,1.,s.x));
  col=vec4(c,1.);
  orm=vec3(mix(.35,1.,s.x), .62+.25*md, 0.);
}`};

// ---- woven fabric (neutral; tinted by material colour) ---------------------
DEFS.fabric = { bump: 2.2, glsl: /* glsl */ `
float H(vec2 uv){
  float N=56.; vec2 g=uv*N; float over=mod(floor(g.x)+floor(g.y),2.);
  float a=sin(fract(g.x)*PI), b=sin(fract(g.y)*PI);
  return sat(mix(a*.7+.15*b,b*.7+.15*a,over)*.8+fbm(uv,vec2(10.),3)*.25);
}
void M(vec2 uv,float h,out vec4 col,out vec3 orm){
  float lo=fbm(uv,vec2(4.),4);
  col=vec4(vec3(.74+.26*h)*(.86+.2*lo),1.);
  orm=vec3(.75+.25*h, .88, 0.);
}`};

// ---- leather ---------------------------------------------------------------
DEFS.leather = { bump: 2.6, glsl: /* glsl */ `
float H(vec2 uv){
  vec2 w=vec2(fbm(uv,vec2(8.),3),fbm(uv+.4,vec2(8.),3))-.5;
  vec3 v=vor((uv+w*.03)*26.,vec2(26.));
  return sat(smoothstep(0.,.28,v.y-v.x)*.6+fbm(uv,vec2(12.),4)*.4);
}
void M(vec2 uv,float h,out vec4 col,out vec3 orm){
  float lo=fbm(uv,vec2(3.),4);
  col=vec4(vec3(.70+.30*h)*(.8+.3*lo),1.);
  orm=vec3(.7+.3*h, .50+.25*(1.-h)+.1*lo, 0.);
}`};

// ---- hammered / worn metal (neutral) ---------------------------------------
DEFS.metal = { bump: 2.5, glsl: /* glsl */ `
float H(vec2 uv){
  vec3 v=vor(uv*9.,vec2(9.));
  return sat(.35+.4*smoothstep(0.,.7,v.x)+fbm(uv,vec2(64.,6.),3)*.18+fbm(uv,vec2(5.),3)*.15);
}
void M(vec2 uv,float h,out vec4 col,out vec3 orm){
  float lo=fbm(uv,vec2(4.),5), md=fbm(uv+.3,vec2(20.),3);
  float tarn=smoothstep(.45,.75,lo);
  col=vec4(vec3(.92-.38*tarn)*(.88+.2*md),1.);
  orm=vec3(.8+.2*h, .30+.38*tarn+.12*md, 1.);
}`};

// ---- moss ------------------------------------------------------------------
DEFS.moss = { bump: 3.0, glsl: /* glsl */ `
float H(vec2 uv){ vec3 v=vor(uv*26.,vec2(26.)); return sat(fbm(uv,vec2(22.),4)*.6+(1.-v.x)*.45); }
void M(vec2 uv,float h,out vec4 col,out vec3 orm){
  float lo=fbm(uv,vec2(3.),4);
  vec3 c=mix(vec3(.05,.11,.02),vec3(.27,.42,.085),smoothstep(.25,.95,h));
  c=mix(c,vec3(.40,.46,.10),smoothstep(.55,.8,lo)*.5);
  col=vec4(c,1.);
  orm=vec3(mix(.5,1.,h), .95, 0.);
}`};

// ---- plaster / carved pale stone for statues and trims ---------------------
DEFS.carved = { bump: 3.5, glsl: /* glsl */ `
float H(vec2 uv){
  float base=fbm(uv,vec2(6.),6);
  float pits=smoothstep(.62,.72,fbm(uv+.3,vec2(34.),3));
  vec2 w=vec2(fbm(uv,vec2(4.),3),fbm(uv+.5,vec2(4.),3))-.5;
  vec3 v=vor((uv+w*.12)*3.,vec2(3.));
  float crack=smoothstep(.0,.018,v.y-v.x);
  return sat((.5+base*.4-pits*.15)*mix(.55,1.,crack));
}
void M(vec2 uv,float h,out vec4 col,out vec3 orm){
  float lo=fbm(uv,vec2(2.),4), md=fbm(uv+.4,vec2(16.),4);
  vec3 c=mix(vec3(.42,.40,.36),vec3(.66,.62,.54),smoothstep(.2,.8,h));
  c=mix(c,vec3(.50,.47,.48),smoothstep(.45,.7,lo)*.5);
  c*=.85+.3*md;
  col=vec4(c,1.);
  orm=vec3(mix(.5,1.,smoothstep(.1,.5,h)), .8-md*.12, 0.);
}`};

// ---- foliage card atlas (2x2: sprig, fern frond, hanging vine, broad leaves)
DEFS.leaves = { bump: 3.0, clamp: true, alpha: true, size: 1024, glsl: /* glsl */ `
// leaf along +y from 0..1 with half width w. returns >0 inside
float leafS(vec2 p, float w){ if(p.y<0.||p.y>1.) return -1.; return sin(PI*pow(p.y,.72))*w-abs(p.x); }
void leaf(vec2 q, vec2 base, float ang, float len, float w, float shade, inout vec4 acc, inout float hh){
  vec2 d=q-base; float c=cos(ang), s=sin(ang);
  vec2 p=vec2(d.x*c-d.y*s, d.x*s+d.y*c)/len;
  float sd=leafS(p,w);
  if(sd>0.){
    float a=smoothstep(0.,.035,sd);
    float rib=smoothstep(.022,.0,abs(p.x))*.5+smoothstep(.03,.0,abs(fract((p.y+abs(p.x)*1.3)*7.)-.5)-.44)*.18;
    vec3 col=vec3(.80,.88,.74)*shade; col=mix(col,vec3(1.,1.,.78),p.y*.35); col+=rib*.14; col*=.78+.3*sat(sd/w*1.6);
    acc=mix(acc,vec4(col,1.),a); acc.a=max(acc.a,a);
    hh=mix(hh,.35+.5*sat(sd/w)+.1*rib+shade*.1,a);
  }
}
vec4 tile(vec2 uv, out float hh){
  vec2 t=floor(uv*2.); vec2 q=fract(uv*2.); vec4 acc=vec4(.62,.70,.55,0.); hh=0.;
  float id=t.x+t.y*2.;
  if(q.x<.02||q.x>.98||q.y<.02||q.y>.98) return acc;
  if(id<.5){ // sprig: leaves radiating from the centre
    for(int i=0;i<15;i++){ float fi=float(i);
      float a=fi*2.399+h11(fi)*.7; float len=.30+.17*h11(fi+5.); vec2 b=vec2(.5)+.07*(h22(vec2(fi,2.))-.5);
      leaf(q,b,a,len,.24+.1*h11(fi+9.),.72+.34*h11(fi+3.),acc,hh); }
  } else if(id<1.5){ // fern frond along +y
    for(int i=0;i<15;i++){ float fi=float(i); float ty=.06+fi*.058; float l=.36*sin(PI*pow(ty,.55))*(1.-ty*.35)+.03;
      float sh=.75+.3*h11(fi);
      leaf(q,vec2(.5,ty),-1.05,l,.17,sh,acc,hh); leaf(q,vec2(.5,ty),1.05,l,.17,sh*.95,acc,hh); }
    float st=smoothstep(.012,.004,abs(q.x-.5))*step(.03,q.y)*step(q.y,.95);
    acc=mix(acc,vec4(.42,.52,.28,1.),st); acc.a=max(acc.a,st); hh=max(hh,st*.6);
  } else if(id<2.5){ // hanging vine: stem top->bottom with small leaves
    float sx=.5+.06*sin(q.y*11.);
    for(int i=0;i<11;i++){ float fi=float(i); float ty=.94-fi*.085; float bx=.5+.06*sin(ty*11.);
      float side=mod(fi,2.)*2.-1.; leaf(q,vec2(bx,ty),PI+side*(.9+.4*h11(fi)),.22+.1*h11(fi+4.),.36,.72+.34*h11(fi+2.),acc,hh); }
    float st=smoothstep(.010,.003,abs(q.x-sx))*step(.06,q.y);
    acc=mix(acc,vec4(.34,.42,.22,1.),st); acc.a=max(acc.a,st); hh=max(hh,st*.5);
  } else { // broad ivy-like leaves
    for(int i=0;i<7;i++){ float fi=float(i); vec2 b=vec2(.2+.6*h11(fi+1.),.2+.6*h11(fi+8.)); float a=h11(fi+4.)*6.28; float l=.27+.1*h11(fi+2.); float sh=.72+.34*h11(fi+6.);
      leaf(q,b,a+.75,l*.8,.42,sh,acc,hh); leaf(q,b,a-.75,l*.8,.42,sh,acc,hh); leaf(q,b,a,l,.44,sh*1.05,acc,hh); }
  }
  return acc;
}
float H(vec2 uv){ float hh; tile(uv,hh); return hh; }
void M(vec2 uv,float h,out vec4 col,out vec3 orm){ float hh; col=tile(uv,hh); orm=vec3(.6+.4*hh,.62,0.); }`};

// ---- water ripple normals ------------------------------------------------------
DEFS.water = { bump: 2.2, size: 512, glsl: /* glsl */ `
float H(vec2 uv){
  vec2 w=vec2(fbm(uv,vec2(4.),3),fbm(uv+.5,vec2(4.),3))-.5;
  return ridge(uv+w*.08,vec2(5.),4)*.6+fbm(uv+w*.05,vec2(9.),4)*.5;
}
void M(vec2 uv,float h,out vec4 col,out vec3 orm){ col=vec4(vec3(h),1.); orm=vec3(1.,.1,0.); }`};

// ---- runtime noise lookup (linear): R=low fbm, G=fine fbm, B=cells, A=ridged
DEFS.noise = { bump: 1.0, linear: true, size: 256, albedoOnly: true, glsl: /* glsl */ `
float H(vec2 uv){ return 0.; }
void M(vec2 uv,float h,out vec4 col,out vec3 orm){
  col=vec4(fbm(uv,vec2(4.),5), fbm(uv+.5,vec2(16.),4), vor(uv*8.,vec2(8.)).x, ridge(uv,vec2(6.),4));
  orm=vec3(1.);
}`};

const VERT = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';

/**
 * Bakes all texture sets. Returns { name: { map, normalMap, orm } }.
 * `onStep` is awaited between bakes so the loading screen can repaint.
 */
export async function generateTextures(renderer, onStep, size = 1024) {
  const out = {};
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  const scene = new THREE.Scene(); scene.add(quad);
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const names = Object.keys(DEFS);
  let i = 0;
  for (const name of names) {
    const def = DEFS[name];
    const s = def.size || size;
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: COMMON + def.glsl + MAIN,
      uniforms: { uMode: { value: 0 }, uPx: { value: 1 / s }, uBump: { value: def.bump * s / 512 } },
      depthTest: false, depthWrite: false,
    });
    quad.material = mat;
    const mk = (srgb) => {
      const rt = new THREE.WebGLRenderTarget(s, s, {
        depthBuffer: false, generateMipmaps: true,
        minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
        wrapS: def.clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping,
        wrapT: def.clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping,
        colorSpace: srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace,
      });
      rt.texture.anisotropy = aniso;
      return rt;
    };
    const set = {};
    const modes = def.albedoOnly ? [['map', 0, !def.linear]] : [['map', 0, !def.linear], ['normalMap', 1, false], ['orm', 2, false]];
    for (const [key, mode, srgb] of modes) {
      const rt = mk(srgb);
      mat.uniforms.uMode.value = mode;
      renderer.setRenderTarget(rt);
      renderer.render(scene, cam);
      set[key] = rt.texture;
      set[key].name = `${name}.${key}`;
    }
    renderer.setRenderTarget(null);
    mat.dispose();
    out[name] = set;
    i++;
    if (onStep) await onStep(i / names.length, name);
  }
  quad.geometry.dispose();
  return out;
}
