/* ===== SUPABASE SETUP (optional) =====
 1) Fill SB_URL / SB_KEY below.
 2) SQL:  create table museums(id text primary key, owner uuid default auth.uid(), data jsonb, is_public bool default true);
          alter table museums enable row level security;
          create policy "read" on museums for select using (is_public or auth.uid()=owner);
          create policy "write" on museums for all using (auth.uid()=owner) with check (auth.uid()=owner);
          create function get_museum(mid text) returns table(data jsonb, owner uuid) language sql security definer as $$ select data, owner from museums where id=mid $$;
          grant execute on function get_museum(text) to anon, authenticated;
 3) Create a PUBLIC storage bucket named "memories". Add insert + delete policies for authenticated users
    on storage.objects where bucket_id = 'memories' and (storage.foldername(name))[1] = auth.uid()::text.
    Frame/photo associations live in each museum's `data.memories` array (slot, img URL, storage path, title, message). */

const SB_URL="https://wsjenuauqnlgxubcgzzq.supabase.co";
const SB_KEY="sb_publishable_dnB1__ra_pBfbgYIrJJq0w_mb_zB4b-";

const sb=(SB_URL&&window.supabase)?supabase.createClient(SB_URL,SB_KEY):null;
let user=null;
if(!sb){const l=document.getElementById('signin-link');if(l)l.style.display='none'}
const THEMES={romantic:["#f9d5e0","#b9814f"],vintage:["#e8d5b5","#7a4e2d"],dreamy:["#d8d0f5","#e4e0f0"],minimalist:["#f4f4f2","#d8d2c8"],pastel:["#cdeedd","#f2d9c4"]};
const $=id=>document.getElementById(id);
const TOUCH=matchMedia('(pointer:coarse)').matches;
const ALLOWED=['image/jpeg','image/png','image/webp'];
const ALLOWED_EXT=['jpg','jpeg','png','webp'];
const MAX_UPLOAD=20*1024*1024;
const WALK=5.2, PR=0.32;
const game={active:false,t:0,score:0,best:0};
const sitState={on:false,seat:null};
let holdLink=null;   // {with:remoteId} while holding hands

/* ---------- global game state ---------- */
let mode='landing';
let S=null,museum=null,slots=[],bobs=[],anim=[],obstacles=[],frameInfos=[],clickable=[];
let bounds={x:5,z:5};
const spawn=new THREE.Vector3(0,0,3);
const pos=new THREE.Vector3(0,0,3);
let yaw=0,pitch=0,firstP=false,camReady=false;
const keys={};
const joy={x:0,y:0,id:null};
let charObj=null,choice='male',pendingM=null,previewChar=null,lastNear=null;
let pendingSlot=null,pendingIm=null;
let jumpY=0,jumpV=0;   // jump height and vertical speed of your character

/* ---------- romance system state ---------- */
const FXS={sound:true,visual:true,music:false};   // user-toggleable effects
const ROM_HOLD={kiss:2.6,hug:3.0};
const rom={active:false,type:'',phase:'',t:0,p:0,p0:0,cine:0,heartT:0,
  mid:new THREE.Vector3(),a0:new THREE.Vector3(),b0:new THREE.Vector3(),
  aT:new THREE.Vector3(),bT:new THREE.Vector3(),rA0:0,rB0:0,rAT:0,rBT:0};
const partnerPos=new THREE.Vector3();
let partner=null, romLight=null, romUIKey='';
const hearts=[];let heartTex=null;

function show(id){
  document.querySelectorAll('.screen').forEach(s=>s.classList.toggle('on',s.id==id));
  $('c').style.pointerEvents='none';   // menus must receive clicks, not the 3D canvas
  try{hudOff()}catch(e){console.error(e)}
  mode=id=='chars'?'chars':'landing';
}
function hudOff(){
  $('hud').style.display='none';$('joy').style.display='none';$('jumpb').style.display='none';$('act').style.display='none';$('cross').style.display='none';
  $('romb').style.display='none';romUIKey='';
  exitLock();
}
function closeM(){document.querySelectorAll('.modal').forEach(m=>m.classList.remove('on'))}
function applyTheme(){const t=THEMES[$('f-theme').value];$('f-wall').value=t[0];$('f-floor').value=t[1]}
let toastT;
function toast(t,err){const el=$('toast');el.textContent=t;el.classList.toggle('err',!!err);el.style.display='block';clearTimeout(toastT);toastT=setTimeout(()=>el.style.display='none',3000)}

/* ---------- renderer ---------- */
const R=new THREE.WebGLRenderer({canvas:$('c'),antialias:!TOUCH,powerPreference:'high-performance'});
R.setPixelRatio(Math.min(devicePixelRatio,TOUCH?1.5:2));
R.shadowMap.enabled=false;
const cam=new THREE.PerspectiveCamera(60,1,.1,100);
function resize(){R.setSize(innerWidth,innerHeight);cam.aspect=innerWidth/innerHeight;cam.updateProjectionMatrix()}
addEventListener('resize',resize);resize();

/* ---------- landing scene (original design) ---------- */
const L=new THREE.Scene();L.background=new THREE.Color("#fbe4ee");L.fog=new THREE.Fog("#fbe4ee",8,30);
const lcam=new THREE.PerspectiveCamera(50,1,.1,100);
L.add(new THREE.HemisphereLight("#fff","#f7c6d9",1.1));const dl=new THREE.DirectionalLight("#ffe7d0",.8);dl.position.set(3,6,4);L.add(dl);
const mini=new THREE.Group();L.add(mini);
const M=(c)=>new THREE.MeshStandardMaterial({color:c,roughness:.7});
const body=new THREE.Mesh(new THREE.BoxGeometry(3,1.6,2),M("#fff3ea"));body.position.set(0,.8,0);mini.add(body);
const roof=new THREE.Mesh(new THREE.ConeGeometry(2.3,1,4),M("#e58aa9"));roof.position.y=2.1;roof.rotation.y=Math.PI/4;roof.scale.z=.75;mini.add(roof);
for(let i=-2;i<=2;i++){const c=new THREE.Mesh(new THREE.CylinderGeometry(.1,.1,1.5),M("#fff"));c.position.set(i*.6,.75,1.15);mini.add(c)}
const door=new THREE.Mesh(new THREE.BoxGeometry(.5,.9,.05),M("#c9955f"));door.position.set(0,.45,1.01);mini.add(door);
const heart=new THREE.Mesh(new THREE.SphereGeometry(.18,16,16),new THREE.MeshStandardMaterial({color:"#ff6f9c",emissive:"#ff6f9c",emissiveIntensity:.5}));heart.position.y=2.9;mini.add(heart);
const base=new THREE.Mesh(new THREE.CylinderGeometry(2.6,2.8,.2,40),M("#fdd"));base.position.y=-.1;mini.add(base);
const pg=new THREE.BufferGeometry(),NP=180,pp=new Float32Array(NP*3);for(let i=0;i<NP*3;i++)pp[i]=(Math.random()-.5)*16;pg.setAttribute('position',new THREE.BufferAttribute(pp,3));
const parts=new THREE.Points(pg,new THREE.PointsMaterial({color:"#ff9ac0",size:.12,transparent:true,opacity:.8}));L.add(parts);

/* ---------- character preview scene (character select) ---------- */
const PS=new THREE.Scene();PS.background=new THREE.Color("#fbe4ee");PS.fog=new THREE.Fog("#fbe4ee",6,20);
PS.add(new THREE.HemisphereLight("#fff","#f7c6d9",1.1));const pdl=new THREE.DirectionalLight("#ffe7d0",.8);pdl.position.set(2,5,4);PS.add(pdl);
const pfloor=new THREE.Mesh(new THREE.CircleGeometry(2.2,48),M("#f9d5e0"));pfloor.rotation.x=-Math.PI/2;PS.add(pfloor);
const pcam=new THREE.PerspectiveCamera(35,1,.1,50);

/* ---------- procedural 3D characters (lightweight, no external assets) ---------- */
const SKIN="#f5cdb4",BLUSH="#ff9fb9";
// Head is wrapped in a pivot group (hg) at neck height so it can tilt during romance animations.
function makeChar(kind){
  const F=kind=='female';const g=new THREE.Group();
  const hairC=F?"#a8643c":"#1c1816";
  const shirt=F?"#2e9e7a":"#8fb8e0",pants=F?"#a58ad6":"#4f7fb0";
  const mk=(geo,c,par=g)=>{const m=new THREE.Mesh(geo,new THREE.MeshStandardMaterial({color:c,roughness:.6,side:THREE.DoubleSide}));par.add(m);return m};
  const torso=mk(F?new THREE.CylinderGeometry(.22,.19,.62,16):new THREE.CylinderGeometry(.27,.21,.66,20),shirt);torso.position.y=1.12;
  if(F){const sk=mk(new THREE.CylinderGeometry(.22,.36,.55,20),"#fbf7f2");sk.position.y=.72}
  else{
    // denim shorts, cream crossbody bag and strap
    const sh=mk(new THREE.CylinderGeometry(.22,.21,.32,20),pants);sh.position.y=.7;
    const bag=mk(new THREE.BoxGeometry(.2,.17,.08),"#e8e0d2");bag.position.set(.12,.78,.24);
    const strap=mk(new THREE.BoxGeometry(.04,.75,.03),"#e8e0d2");strap.position.set(-.02,1.05,.22);strap.rotation.z=-.55}
  if(!F){const nk=mk(new THREE.CylinderGeometry(.09,.1,.2,12),SKIN);nk.position.y=1.42}
  const hg=new THREE.Group();hg.position.y=1.62;g.add(hg);
  mk(new THREE.SphereGeometry(.23,24,20),SKIN,hg);
  [-.09,.09].forEach(x=>{const e=mk(new THREE.SphereGeometry(.03,8,8),"#2b1d24",hg);e.position.set(x,.02,.225);const b=mk(new THREE.SphereGeometry(.04,8,8),BLUSH,hg);b.position.set(x*1.7,-.05,.2);b.scale.z=.4});
  const cap=mk(new THREE.SphereGeometry(.245,24,16,0,Math.PI*2,0,Math.PI*.55),hairC,hg);cap.position.y=.02;
  if(!F){const fr=mk(new THREE.BoxGeometry(.36,.09,.14),hairC,hg);fr.position.set(.02,.19,.17);fr.rotation.x=-.25;const sd=mk(new THREE.BoxGeometry(.05,.22,.2),hairC,hg);sd.position.set(-.2,.02,.02)}
  if(F){const back=mk(new THREE.CylinderGeometry(.25,.22,.72,20,1,true,Math.PI*.5,Math.PI),hairC,hg);back.position.set(0,-.24,-.02);
    // twin braids with green bobbles
    [-.24,.24].forEach(x=>{const b=mk(new THREE.CylinderGeometry(.065,.05,.5,10),hairC,hg);b.position.set(x,-.3,-.04);const k=mk(new THREE.SphereGeometry(.085,12,10),"#3fb37f",hg);k.position.set(x,-.52,-.04)});
    // yellow crossbody bag and strap
    const bag=mk(new THREE.BoxGeometry(.2,.17,.08),"#f7c948");bag.position.set(.12,.78,.24);
    const strap=mk(new THREE.BoxGeometry(.04,.75,.03),"#f7c948");strap.position.set(-.02,1.05,.22);strap.rotation.z=-.55}
  const arm=(x)=>{const p=new THREE.Group();p.position.set(x,1.36,0);const a=new THREE.Mesh(new THREE.CylinderGeometry(.065,.06,.55,12),new THREE.MeshStandardMaterial({color:shirt,roughness:.6}));a.position.y=-.27;p.add(a);const h=new THREE.Mesh(new THREE.SphereGeometry(.075,12,10),new THREE.MeshStandardMaterial({color:SKIN,roughness:.6}));h.position.y=-.58;p.add(h);g.add(p);return p};
  const armL=arm(-.3),armR=arm(.3);
  const leg=(x)=>{const p=new THREE.Group();p.position.set(x,.8,0);const l=new THREE.Mesh(new THREE.CylinderGeometry(.085,.08,.72,12),new THREE.MeshStandardMaterial({color:F?pants:SKIN,roughness:.6}));l.position.y=-.36;p.add(l);const s=new THREE.Mesh(new THREE.BoxGeometry(.2,.12,.32),new THREE.MeshStandardMaterial({color:F?"#f08a3c":"#f0ece8",roughness:.5}));s.position.set(0,-.74,.05);p.add(s);g.add(p);return p};
  const legL=leg(-.12),legR=leg(.12);
  return{g,head:hg,armL,armR,legL,legR,phase:0,walk:0,rw:0,rp:null};
}
const mix=(a,b,w)=>a+(b-a)*w;
function animChar(c,moving,t,dt){
  c.walk+=((moving?1:0)-c.walk)*Math.min(1,dt*10);
  if(moving)c.phase+=dt*7.5;
  const s=Math.sin(c.phase)*.7*c.walk;
  const idle=1-c.walk,br=Math.sin(t*1.8);
  const w=c.rw||0,P=c.rp;
  c.legL.rotation.x=s;c.legR.rotation.x=-s;
  const az=.06+idle*(.05+.02*br);
  c.armL.rotation.x=P?mix(-s*.8,P.lx,w):-s*.8;
  c.armR.rotation.x=P?mix(s*.8,P.rx,w):s*.8;
  c.armL.rotation.z=P?mix(-az,P.lz,w):-az;
  c.armR.rotation.z=P?mix(az,P.rz,w):az;
  c.head.rotation.x=P?P.hx*w:0;
  c.head.rotation.y=P?P.hy*w:0;
  c.head.rotation.z=P?P.hz*w:0;
  c.g.position.y=Math.abs(Math.sin(c.phase))*.04*c.walk+br*.012*idle;
}
function setPreview(k){if(previewChar)PS.remove(previewChar.g);previewChar=makeChar(k);PS.add(previewChar.g)}
function selChar(k){
  choice=k;setPreview(k);
  $('c-male').classList.toggle('sel',k=='male');$('c-female').classList.toggle('sel',k=='female');
}
function chooseCharacter(m){pendingM=m;show('chars');selChar(choice);}
function startMuseum(){if(pendingM)enter(pendingM)}

/* ---------- museum building ---------- */
const SZ={cozy:[34,34],hall:[26,60],grand:[48,48]};
const MAX_PHOTOS=20;
function tex(w,h,fn){const c=document.createElement('canvas');c.width=w;c.height=h;fn(c.getContext('2d'),w,h);const t=new THREE.CanvasTexture(c);t.anisotropy=4;return t}
function wrap(g,t,x,y,mw,lh){let l='';for(const w of t.split(' ')){if(g.measureText(l+w).width>mw){g.fillText(l,x,y);y+=lh;l=''}l+=w+' '}g.fillText(l,x,y)}
const tl=new THREE.TextureLoader();tl.setCrossOrigin('anonymous');
function frameBox(wd,ht,col){const g=new THREE.Group();const f=new THREE.Mesh(new THREE.BoxGeometry(wd+.34,ht+.34,.08),M(col));g.add(f);const mt=new THREE.Mesh(new THREE.BoxGeometry(wd+.12,ht+.12,.09),M("#fffaf3"));g.add(mt);return g}
function fitCover(t,fa){const im=t.image;const ia=im.width/im.height;
  if(ia>fa){t.repeat.set(fa/ia,1);t.offset.set((1-fa/ia)/2,0)}else{t.repeat.set(1,ia/fa);t.offset.set(0,(1-ia/fa)/2)}t.needsUpdate=true}

function addFrame(src,s,data,wd,ht,slot,kind){
  const g=frameBox(wd,ht,"#d4a24a");
  const mat=new THREE.MeshBasicMaterial({color:"#fff"});
  if(data&&data.video){const v=document.createElement('video');v.src=src;v.muted=true;v.loop=true;v.playsInline=true;v.crossOrigin='anonymous';v.onloadedmetadata=()=>{const vt=new THREE.VideoTexture(v);vt.minFilter=THREE.LinearFilter;fitCover(vt,wd/ht);mat.map=vt;mat.needsUpdate=true};v.play().catch(()=>{});v.onerror=()=>{mat.color.set("#f4d6e0")}}
  else tl.load(src,t=>{fitCover(t,wd/ht);mat.map=t;mat.needsUpdate=true},undefined,()=>{mat.color.set("#f4d6e0");toast('A photo could not be loaded',true)});
  const pl=new THREE.Mesh(new THREE.PlaneGeometry(wd,ht),mat);pl.position.z=.05;pl.userData={kind};g.add(pl);clickable.push(pl);
  g.position.copy(s.p);g.rotation.y=s.ry;S.add(g);
  frameInfos.push({kind,slot,mem:data,plane:pl,wx:s.p.x,wz:s.p.z});
  const lp=new THREE.Mesh(new THREE.BoxGeometry(wd*.6,.06,.12),new THREE.MeshBasicMaterial({color:"#ffe2a8"}));lp.position.set(0,ht/2+.32,.12);g.add(lp);
}
function addEmpty(s,i){
  if(!museum.mine)return;
  const g=frameBox(1.5,1.2,"#e8c9d4");
  const pl=new THREE.Mesh(new THREE.PlaneGeometry(1.5,1.2),new THREE.MeshBasicMaterial({map:tex(150,120,(c,a,b)=>{c.fillStyle="#fff6f9";c.fillRect(0,0,a,b);c.fillStyle="#e58aa9";c.font="60px sans-serif";c.textAlign="center";c.fillText("+",a/2,b/2+20)})}));
  pl.position.z=.05;pl.userData={kind:'empty'};g.add(pl);clickable.push(pl);
  g.position.copy(s.p);g.rotation.y=s.ry;S.add(g);
  frameInfos.push({kind:'empty',slot:i,plane:pl,wx:s.p.x,wz:s.p.z});
}

let dotTex=null;
function decor(w,d,H){
  dotTex=dotTex||tex(64,64,(g)=>{const r=g.createRadialGradient(32,32,0,32,32,32);r.addColorStop(0,'#fff');r.addColorStop(.35,'rgba(255,255,255,.6)');r.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=r;g.fillRect(0,0,64,64)});
  const gl=(c,e)=>new THREE.MeshStandardMaterial({color:c,emissive:c,emissiveIntensity:e,roughness:.4});
  const gold=M("#d4a24a");
  // wainscot panels, gold rail and crown moulding on every wall
  [[0,-d/2,0,w],[0,d/2,Math.PI,w],[-w/2,0,Math.PI/2,d],[w/2,0,-Math.PI/2,d]].forEach(([x,z,ry,len])=>{
    [[.9,.06,.55,.04,M("#fff")],[.22,.14,H-.11,.07,M("#fff")],[.05,.1,1.03,.08,gl("#ffd36e",.6)]].forEach(([hh,dd,y,tz,mat])=>{
      const b=new THREE.Mesh(new THREE.BoxGeometry(len,hh,dd),mat);b.position.set(x,y,z);b.rotation.y=ry;b.translateZ(tz);S.add(b)});
  });
  // glowing skylights
  const nsk=Math.max(1,Math.round(d/9));
  for(let i=0;i<nsk;i++){const sk=new THREE.Mesh(new THREE.PlaneGeometry(w*.5,2.2),new THREE.MeshBasicMaterial({color:"#fff7ea"}));sk.rotation.x=Math.PI/2;sk.position.set(0,H-.02,(i-(nsk-1)/2)*(d/nsk));S.add(sk)}
  // central fountain with a glowing, beating heart
  const pool=new THREE.Mesh(new THREE.CylinderGeometry(1.9,2,.3,48),M("#fff"));pool.position.y=.15;S.add(pool);
  const wm=new THREE.MeshStandardMaterial({color:"#ffc2d8",emissive:"#ff8fb8",emissiveIntensity:.35,roughness:.1});
  const wtr=new THREE.Mesh(new THREE.CircleGeometry(1.75,48),wm);wtr.rotation.x=-Math.PI/2;wtr.position.y=.31;S.add(wtr);
  const ped=new THREE.Mesh(new THREE.CylinderGeometry(.45,.6,1.2,24),M("#fff"));ped.position.y=.9;S.add(ped);
  const rp=[0,1,2].map(()=>{const r=new THREE.Mesh(new THREE.RingGeometry(.95,1,48),new THREE.MeshBasicMaterial({color:"#fff",transparent:true,side:THREE.DoubleSide,depthWrite:false}));r.rotation.x=-Math.PI/2;r.position.y=.33;S.add(r);return r});
  const sh=new THREE.Shape();sh.moveTo(0,-.5);sh.bezierCurveTo(-.2,-.3,-.7,-.05,-.7,.3);sh.bezierCurveTo(-.7,.7,-.2,.8,0,.5);sh.bezierCurveTo(.2,.8,.7,.7,.7,.3);sh.bezierCurveTo(.7,-.05,.2,-.3,0,-.5);
  const hm=gl("#ff5f93",.6),hg=new THREE.Mesh(new THREE.ExtrudeGeometry(sh,{depth:.25,bevelEnabled:true,bevelThickness:.08,bevelSize:.08,bevelSegments:4,curveSegments:20}),hm);
  hg.geometry.center();hg.position.y=2.7;S.add(hg);
  const hl=new THREE.PointLight("#ff9fc2",.9,10);hl.position.y=2.7;S.add(hl);
  const halos=[1.1,1.4].map((r,i)=>{const t=new THREE.Mesh(new THREE.TorusGeometry(r,.025,8,56),gl(i?"#ffd0e2":"#fff0c4",1));t.position.y=2.7;S.add(t);return t});
  anim.push(t=>{const b=Math.max(0,Math.sin(t*4.2));hg.rotation.y=t*.9;hg.scale.setScalar(1.3+.12*b*b);hg.position.y=2.7+Math.sin(t*1.4)*.12;hm.emissiveIntensity=.5+.5*b*b;hl.intensity=.7+.5*b*b;
    halos[0].rotation.set(t*.6,t*.4,0);halos[1].rotation.set(-t*.3,0,t*.5);wm.emissiveIntensity=.3+.15*Math.sin(t*2);
    rp.forEach((r,i)=>{const k=(t*.35+i/3)%1;r.scale.setScalar(.15+k*1.7);r.material.opacity=(1-k)*.6})});
  // swaying crystal chandelier
  const ch=new THREE.Group();
  const ring=new THREE.Mesh(new THREE.TorusGeometry(1.3,.06,8,40),gold);ring.rotation.x=Math.PI/2;ch.add(ring);
  for(let i=0;i<10;i++){const a=i/10*Math.PI*2,x=Math.cos(a)*1.3,z=Math.sin(a)*1.3;
    const bl=new THREE.Mesh(new THREE.SphereGeometry(.09,8,8),gl("#fff0c4",1));bl.position.set(x,.12,z);ch.add(bl);
    const cr=new THREE.Mesh(new THREE.OctahedronGeometry(.1),gl("#ffd0e2",.5));cr.position.set(x,-.3-(i%2)*.15,z);cr.scale.y=1.8;ch.add(cr)}
  const rod=new THREE.Mesh(new THREE.CylinderGeometry(.02,.02,1.4),gold);rod.position.y=.7;ch.add(rod);
  ch.position.y=H-1.3;S.add(ch);
  anim.push(t=>{ch.rotation.y=t*.2;ch.rotation.z=Math.sin(t*.7)*.015});
  // twinkling fairy lights strung across the ceiling
  const nz=Math.max(2,Math.round(d/6)),nb=Math.round(w*1.5),A=[[],[]];
  for(let j=0;j<nz;j++)for(let i=0;i<nb;i++){const u=i/(nb-1);A[i%2].push((u-.5)*(w-.6),H-.45-Math.sin(u*Math.PI)*.7,-d/2+(j+.5)*d/nz)}
  const tw=A.map((a,i)=>{const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(a,3));
    const m=new THREE.PointsMaterial({color:i?"#ffd0e2":"#fff0c4",size:.3,map:dotTex,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending});
    const pt=new THREE.Points(g,m);pt.frustumCulled=false;S.add(pt);return m});
  anim.push(t=>{tw[0].opacity=.55+.45*Math.sin(t*2.2);tw[1].opacity=.55+.45*Math.sin(t*2.2+Math.PI)});
  // drifting petals
  const NPT=TOUCH?60:150,pa=new Float32Array(NPT*3);
  for(let i=0;i<NPT;i++){pa[i*3]=(Math.random()-.5)*(w-1);pa[i*3+1]=Math.random()*H;pa[i*3+2]=(Math.random()-.5)*(d-1)}
  const pg2=new THREE.BufferGeometry();pg2.setAttribute('position',new THREE.BufferAttribute(pa,3));
  const pts=new THREE.Points(pg2,new THREE.PointsMaterial({color:"#ff9fc2",size:.16,map:dotTex,transparent:true,depthWrite:false}));pts.frustumCulled=false;S.add(pts);
  anim.push((t,dt)=>{for(let i=0;i<NPT;i++){pa[i*3+1]-=dt*.22;pa[i*3]+=Math.sin(t+i)*dt*.15;if(pa[i*3+1]<0)pa[i*3+1]=H}pg2.attributes.position.needsUpdate=true});
  // fluttering butterflies
  for(let i=0;i<(TOUCH?4:8);i++){
    const b=new THREE.Group(),wmat=new THREE.MeshBasicMaterial({color:["#ffb3d1","#ffd36e","#b9a6ff","#9fe0ff"][i%4],side:THREE.DoubleSide});
    const wl=new THREE.Mesh(new THREE.CircleGeometry(.1,10),wmat),wr=wl.clone();wl.position.x=-.1;wr.position.x=.1;
    const pl=new THREE.Group(),pr=new THREE.Group();pl.add(wl);pr.add(wr);b.add(pl,pr);S.add(b);
    const cx=(Math.random()-.5)*(w-8),cz=(Math.random()-.5)*(d-8),ph=Math.random()*9,sp=.25+Math.random()*.25;
    anim.push(t=>{const a=t*sp+ph;b.position.set(cx+Math.cos(a)*3,1.6+Math.sin(a*1.7)*.6,cz+Math.sin(a*1.3)*3);b.rotation.y=-a+Math.PI;const f=Math.sin(t*14+ph)*.9;pl.rotation.y=f;pr.rotation.y=-f});
  }
}

/* ---------- extras: ponds, hanging chairs, heart game, grand hall ---------- */
let PONDS=[],SWINGS=[],gameHearts=[];
function buildPond(x,z,r){
  const rim=new THREE.Mesh(new THREE.CylinderGeometry(r+.35,r+.45,.35,36),M("#e8dcc8"));
  rim.position.set(x,.17,z);S.add(rim);
  const water=new THREE.Mesh(new THREE.CircleGeometry(r,36),new THREE.MeshStandardMaterial({color:"#8fd6e8",roughness:.1,metalness:.2,transparent:true,opacity:.85}));
  water.rotation.x=-Math.PI/2;water.position.set(x,.36,z);S.add(water);
  const pads=[];
  for(let i=0;i<5;i++){
    const a=i*1.3,rr=r*.5;
    const pad=new THREE.Mesh(new THREE.CircleGeometry(.22,16),M("#7fc98f"));
    pad.rotation.x=-Math.PI/2;pad.position.set(x+Math.cos(a)*rr,.39,z+Math.sin(a)*rr);S.add(pad);pads.push(pad);
  }
  const ring=new THREE.Mesh(new THREE.RingGeometry(.2,.3,24),new THREE.MeshBasicMaterial({color:"#ffffff",transparent:true,opacity:.5,side:THREE.DoubleSide}));
  ring.rotation.x=-Math.PI/2;ring.position.set(x,.4,z);S.add(ring);
  PONDS.push({x,z,r});
  obstacles.push({x0:x-r-.4,x1:x+r+.4,z0:z-r-.4,z1:z+r+.4});
  anim.push(t=>{const k=(t*.5)%1;ring.scale.setScalar(1+k*2.5);ring.material.opacity=.5*(1-k);pads.forEach((p,i)=>p.rotation.z=t*.2+i)});
}
function buildSwing(x,z,H){
  // pivot at the ceiling; ropes hang down to a seat about half a metre above the floor
  const pv=new THREE.Group();pv.position.set(x,H-.1,z);S.add(pv);
  const L=H-.1-.5;
  const rope1=new THREE.Mesh(new THREE.CylinderGeometry(.02,.02,L,6),M("#8a5a44"));rope1.position.set(-.35,-L/2,0);pv.add(rope1);
  const rope2=rope1.clone();rope2.position.x=.35;pv.add(rope2);
  const seat=new THREE.Mesh(new THREE.TorusGeometry(.42,.07,8,28),M("#f6a7c1"));seat.rotation.x=Math.PI/2;seat.position.y=-L;pv.add(seat);
  const pad=new THREE.Mesh(new THREE.CircleGeometry(.4,28),M("#ffd0e2"));pad.rotation.x=-Math.PI/2;pad.position.y=-L+.02;pv.add(pad);
  const phase=Math.random()*6;
  SWINGS.push({x,z});
  anim.push(t=>{pv.rotation.z=Math.sin(t*.9+phase)*.04});
}
function buildGameZone(x,z){
  const board=new THREE.Mesh(new THREE.CylinderGeometry(1.4,1.4,.12,36),M("#fff0f6"));
  board.position.set(x,.08,z);S.add(board);
  const hint=new THREE.Mesh(new THREE.PlaneGeometry(2.4,.9),new THREE.MeshBasicMaterial({map:tex(512,192,(c,a,b)=>{c.fillStyle="#fff8fb";c.fillRect(0,0,a,b);c.fillStyle="#d9668f";c.font="bold 54px Quicksand, sans-serif";c.textAlign="center";c.fillText("Catch the hearts 💗",a/2,b/2+18)})}));
  hint.position.set(x,2.2,z-1.2);S.add(hint);
  PONDS.push({x,z,r:1.4,game:true});
}
function spawnGameHeart(){
  const gz=PONDS.find(p=>p.game);if(!gz)return;
  const h=new THREE.Mesh(new THREE.SphereGeometry(.18,12,10),new THREE.MeshBasicMaterial({color:"#ff5f93"}));
  const a=Math.random()*Math.PI*2,rr=Math.random()*1.2;
  h.position.set(gz.x+Math.cos(a)*rr,1+Math.random()*.6,gz.z+Math.sin(a)*rr);
  S.add(h);gameHearts.push({h,age:0});
}
function updGame(dt){
  if(!game.active)return;
  game.t-=dt;
  if(Math.random()<dt*1.4)spawnGameHeart();
  for(let i=gameHearts.length-1;i>=0;i--){
    const g=gameHearts[i];g.age+=dt;g.h.position.y+=Math.sin(g.age*4)*dt*.4;
    if(Math.hypot(g.h.position.x-pos.x,g.h.position.z-pos.z)<.6){
      S.remove(g.h);gameHearts.splice(i,1);game.score++;toast('+1 💗');continue;
    }
    if(g.age>5){S.remove(g.h);gameHearts.splice(i,1)}
  }
  if(game.t<=0){
    game.active=false;game.best=Math.max(game.best,game.score);
    toast('Game over! Score '+game.score+' · Best '+game.best);
    gameHearts.forEach(g=>S.remove(g.h));gameHearts=[];
  }
  $('hint').textContent='💗 Score '+game.score+' · Time '+Math.max(0,Math.ceil(game.t))+'s · Best '+game.best;
}
function startGame(){
  if(game.active)return;
  game.active=true;game.t=30;game.score=0;toast('Catch the hearts! 30 seconds 💗');
}
function toggleSit(){
  if(sitState.on){sitState.on=false;sitState.seat=null;toast('You stand up');return}
  const s=SWINGS.find(q=>Math.hypot(q.x-pos.x,q.z-pos.z)<1.6);
  if(!s)return toast('Walk up to a hanging chair to sit 🪑',true);
  sitState.on=true;sitState.seat=s;pos.set(s.x,0,s.z);
  toast('Sit back and relax 🪑');
}
function nearGame(){return PONDS.find(p=>p.game&&Math.hypot(p.x-pos.x,p.z-pos.z)<2.2)}

/* grand hall: glass dome, stone arch ribs, columns (replaces flat ceiling) */
function grandHall(w,d,H){
  const ceil=S.getObjectByName('ceiling');if(ceil)ceil.visible=false;
  const dh=Math.min(7,Math.max(w,d)*.22);
  const stone=M("#f3e6d8"), gold=M("#d4a24a");
  const glass=new THREE.MeshStandardMaterial({color:"#dff4ff",emissive:"#cfeaff",emissiveIntensity:.35,transparent:true,opacity:.28,roughness:.05,side:THREE.DoubleSide,depthWrite:false});
  const dome=new THREE.Mesh(new THREE.SphereGeometry(1,40,20,0,Math.PI*2,0,Math.PI/2),glass);
  dome.scale.set(w/2*.98,dh,d/2*.98);dome.position.y=H;S.add(dome);
  [-d/3,0,d/3].forEach(z=>{
    const rib=new THREE.Mesh(new THREE.TorusGeometry(1,.07,8,72,Math.PI),stone);
    rib.scale.set(w/2*.98,dh,1);rib.position.set(0,H,z);S.add(rib);
  });
  const crown=new THREE.Mesh(new THREE.TorusGeometry(1.2,.08,8,48),gold);
  crown.rotation.x=Math.PI/2;crown.position.y=H+dh;S.add(crown);
  for(let z=-d/2+4;z<=d/2-4;z+=6){
    [-1,1].forEach(sx=>{
      const cx=sx*(w/2-2.6);
      const col=new THREE.Mesh(new THREE.CylinderGeometry(.42,.5,H,20),stone);col.position.set(cx,H/2,z);S.add(col);
      const cap=new THREE.Mesh(new THREE.BoxGeometry(1.1,.25,1.1),stone);cap.position.set(cx,H-.1,z);S.add(cap);
      const base=new THREE.Mesh(new THREE.BoxGeometry(1.1,.25,1.1),stone);base.position.set(cx,.12,z);S.add(base);
      obstacles.push({x0:cx-.5,x1:cx+.5,z0:z-.5,z1:z+.5});
    });
  }
}

function build(m){
  S=new THREE.Scene();S.background=new THREE.Color("#2a1a24");S.fog=new THREE.Fog(m.wall,30,100);
  clickable.length=0;slots=[];bobs=[];obstacles=[];frameInfos=[];hearts.length=0;
  const [w,d]=SZ[m.layout];bounds={x:w/2-.8,z:d/2-.8};const H=6;
  spawn.set(0,0,d/2-2);
  S.add(new THREE.HemisphereLight("#fff4ee","#d9a6b8",.95));
  // soft pink romance light (intensity animated during kiss/hug)
  romLight=new THREE.PointLight("#ff8fb8",0,9);romLight.position.set(0,2.6,0);S.add(romLight);
  const ft=tex(512,512,(g,a,b)=>{g.fillStyle="#fff";g.fillRect(0,0,a,b);g.fillStyle="rgba(0,0,0,.12)";g.fillRect(0,0,256,256);g.fillRect(256,256,256,256);g.fillStyle="rgba(0,0,0,.18)";g.fillRect(0,0,a,3);g.fillRect(0,256,a,3);g.fillRect(0,0,3,b);g.fillRect(256,0,3,b);for(let i=0;i<40;i++){g.fillStyle=`rgba(255,255,255,${Math.random()*.12})`;g.fillRect(Math.random()*a,Math.random()*b,60,2)}});ft.wrapS=ft.wrapT=THREE.RepeatWrapping;ft.repeat.set(w/3,d/3);
  const fl=new THREE.Mesh(new THREE.PlaneGeometry(w,d),new THREE.MeshStandardMaterial({color:m.floor,map:ft,roughness:.35}));fl.rotation.x=-Math.PI/2;S.add(fl);
  const wm=new THREE.MeshStandardMaterial({color:m.wall,roughness:.9});
  const ce=new THREE.Mesh(new THREE.PlaneGeometry(w,d),new THREE.MeshStandardMaterial({color:"#fff8f4"}));ce.rotation.x=Math.PI/2;ce.position.y=H;ce.name='ceiling';S.add(ce);
  const wallsDef=[[0,-d/2,0,w],[0,d/2,Math.PI,w],[-w/2,0,Math.PI/2,d],[w/2,0,-Math.PI/2,d]];
  wallsDef.forEach(([x,z,ry,len],wi)=>{
    const wl=new THREE.Mesh(new THREE.PlaneGeometry(len,H),wm);wl.position.set(x,H/2,z);wl.rotation.y=ry;S.add(wl);
    const tr=new THREE.Mesh(new THREE.BoxGeometry(len,.15,.1),M("#fff"));tr.position.set(x,.08,z);tr.rotation.y=ry;tr.translateZ(.05);S.add(tr);
    const n=Math.max(1,Math.floor(len/3));
    for(let i=0;i<n;i++){
      
      const o=(i-(n-1)/2)*3;if(wi==0&&Math.abs(o)<5)continue;
      slots.push({ry,o,x,z,wall:wi});
    }
  });
  slots.forEach(s=>{const dir=new THREE.Vector3(Math.cos(s.ry),0,-Math.sin(s.ry));s.p=new THREE.Vector3(s.x,2.4,s.z).addScaledVector(dir,s.o).add(new THREE.Vector3(Math.sin(s.ry),0,Math.cos(s.ry)).multiplyScalar(.06))});
  // main sign
  const sign=new THREE.Mesh(new THREE.PlaneGeometry(5,2.86),new THREE.MeshBasicMaterial({map:tex(1024,584,(g,a,b)=>{g.fillStyle="#fffaf5";g.fillRect(0,0,a,b);g.strokeStyle="#d9668f";g.lineWidth=10;g.strokeRect(14,14,a-28,b-28);g.textAlign="center";g.fillStyle="#d9668f";g.font="italic 70px Georgia";g.fillText(m.name.slice(0,26),a/2,130);g.fillStyle="#5b3a4a";g.font="34px sans-serif";wrap(g,m.desc,a/2,200,820,46);g.font="50px serif";g.fillText("💗",a/2,b-60)})}));
  sign.position.set(m.cover?-2.7:0,2.8,-d/2+.06);S.add(sign);
  if(m.cover)addFrame(m.cover,{p:new THREE.Vector3(2.4,2.8,-d/2+.08),ry:0},{title:m.name,msg:m.desc,img:m.cover},2.4,2.4,null,'cover');
  // photo frames: one per slot, independent
  slots.forEach((s,i)=>{const mem=m.memories.find(x=>x.slot==i);if(mem)addFrame(mem.img,s,mem,1.5,1.2,i,'photo');else addEmpty(s,i)});
  // lights
  [[-w/4,-d/4],[w/4,-d/4],[-w/4,d/4],[w/4,d/4],[0,0]].forEach(([x,z])=>{const l=new THREE.PointLight("#ffd9a8",1.1,22);l.position.set(x,H-.8,z);S.add(l);
    const b=new THREE.Mesh(new THREE.SphereGeometry(.14),new THREE.MeshBasicMaterial({color:"#ffe9c4"}));b.position.copy(l.position);S.add(b);
    const ch=new THREE.Mesh(new THREE.CylinderGeometry(.01,.01,.6),M("#444"));ch.position.set(x,H-.35,z);S.add(ch)});
  // rug, bench, plants
  const rug=new THREE.Mesh(new THREE.CircleGeometry(3.6,56),M("#e58aa9"));rug.rotation.x=-Math.PI/2;rug.position.y=.01;S.add(rug);
  const bench=new THREE.Group();const sd=new THREE.Mesh(new THREE.BoxGeometry(2,.15,.7),M("#8a5a44"));sd.position.y=.5;bench.add(sd);
  [-.85,.85].forEach(x=>{const l=new THREE.Mesh(new THREE.BoxGeometry(.1,.5,.6),M("#6b4433"));l.position.set(x,.25,0);bench.add(l)});
  const cu=new THREE.Mesh(new THREE.BoxGeometry(1.8,.12,.6),M("#f6a7c1"));cu.position.y=.62;bench.add(cu);bench.position.set(-4.4,0,0);bench.rotation.y=Math.PI/2;S.add(bench);const b2=bench.clone();b2.position.x=4.4;S.add(b2);
  obstacles.push({x0:-4.8,x1:-4,z0:-1.05,z1:1.05},{x0:4,x1:4.8,z0:-1.05,z1:1.05},{x0:-1.9,x1:1.9,z0:-1.9,z1:1.9});
  const cor=[[-1,-1],[1,-1],[-1,1],[1,1]];
  cor.forEach(([a,b],i)=>{const g=new THREE.Group();const pot=new THREE.Mesh(new THREE.CylinderGeometry(.3,.22,.5),M("#fff"));pot.position.y=.25;g.add(pot);
    for(let k=0;k<7;k++){const lf=new THREE.Mesh(new THREE.SphereGeometry(.28+Math.random()*.1,10,8),M(i%2?"#8fcf9f":"#6fb98a"));lf.position.set((Math.random()-.5)*.4,.8+Math.random()*.7,(Math.random()-.5)*.4);g.add(lf)}
    if(i%2==0)for(let k=0;k<5;k++){const f=new THREE.Mesh(new THREE.SphereGeometry(.09),M(["#ff9ac0","#fff","#ffd36e"][k%3]));f.position.set((Math.random()-.5)*.6,1+Math.random()*.7,.3);g.add(f)}
    const cx=a*(w/2-1),cz=b*(d/2-1);g.position.set(cx,0,cz);S.add(g);
    obstacles.push({x0:cx-.5,x1:cx+.5,z0:cz-.5,z1:cz+.5});
  });
  // floating hearts (fewer on phones for performance)
  const nh=TOUCH?30:90;
  for(let i=0;i<nh;i++){const h=new THREE.Mesh(new THREE.SphereGeometry(.05),new THREE.MeshBasicMaterial({color:"#ffb3cf"}));h.position.set((Math.random()-.5)*w,Math.random()*4.8,(Math.random()-.5)*d);h.userData.s=Math.random()*6;h.userData.y0=h.position.y;S.add(h);bobs.push(h)}
  PONDS=[];SWINGS=[];gameHearts=[];game.active=false;
  buildPond(-w/3,-d/6,2.2);buildPond(w/3,d/6,2.2);
  buildGameZone(0,d/3);
  for(let i=0;i<5;i++){buildSwing(-w/2+5+i*(w-10)/4,(i%2?-d/3:d/3),H)}
  for(let i=0;i<14;i++){const h=new THREE.Mesh(new THREE.SphereGeometry(.12,10,8),new THREE.MeshBasicMaterial({color:["#ffd36e","#ffb3d1","#b9a6ff"][i%3]}));h.position.set((Math.random()-.5)*(w-4),.4,(Math.random()-.5)*(d-4));S.add(h);const y0=.4;anim.push(t=>{h.position.y=y0+Math.sin(t*2+i)*.1})}
  decor(w,d,H);
  grandHall(w,d,H);
  Secret.build(S,{halfW:w/2,halfD:d/2,floor:fl});
}
// rebuild without moving the player (after adding/removing photos)
function rebuild(){
  const p=pos.clone(),y=yaw,pt=pitch;
  build(museum);
  if(charObj)S.add(charObj.g);
  if(partner){S.add(partner.g);partner.g.position.copy(partnerPos)}
  MP.reattach();
  pos.copy(p);yaw=y;pitch=pt;
}

/* ---------- audio (generated, no external files) ---------- */
let AC,gain,mt;
const SC=[[261.6,329.6,392,523.3,392,329.6],[220,277.2,329.6,440,329.6,277.2],[523.3,659.3,784,659.3,523.3,392]];
function music(i){stopMusic();if(i<0)return;AC=AC||new AudioContext();gain=AC.createGain();gain.gain.value=.07;gain.connect(AC.destination);let n=0;
  mt=setInterval(()=>{const o=AC.createOscillator(),e=AC.createGain();o.type=i==1?"sine":i==2?"triangle":"sine";o.frequency.value=SC[i][n++%6]*(n%12>5?1.5:1);e.gain.setValueAtTime(0,AC.currentTime);e.gain.linearRampToValueAtTime(1,AC.currentTime+.05);e.gain.exponentialRampToValueAtTime(.001,AC.currentTime+(i==1?2.5:1.4));o.connect(e);e.connect(gain);o.start();o.stop(AC.currentTime+2.6)},i==1?900:600)}
function stopMusic(){clearInterval(mt)}

// soft romantic chime for kiss / hug
function romSfx(kind){
  if(!FXS.sound)return;
  AC=AC||new AudioContext();if(AC.state=='suspended')AC.resume();
  const notes=kind=='kiss'?[659.3,784,987.8]:[261.6,329.6,392,523.3];
  const step=kind=='kiss'?.16:.22;
  notes.forEach((f,i)=>{
    const o=AC.createOscillator(),e=AC.createGain();o.type='sine';o.frequency.value=f;
    const t0=AC.currentTime+i*step;
    e.gain.setValueAtTime(0,t0);e.gain.linearRampToValueAtTime(.12,t0+.08);e.gain.exponentialRampToValueAtTime(.001,t0+1.6);
    o.connect(e);e.connect(AC.destination);o.start(t0);o.stop(t0+1.7);
  });
}
// optional gentle pad that plays during romance
let padNodes=null;
function romPad(on){
  if(!on){
    if(padNodes&&AC){const pn=padNodes;padNodes=null;pn.g.gain.linearRampToValueAtTime(0,AC.currentTime+.8);setTimeout(()=>pn.os.forEach(o=>{try{o.stop()}catch(e){}}),900)}
    return;
  }
  if(!FXS.music||padNodes)return;
  AC=AC||new AudioContext();if(AC.state=='suspended')AC.resume();
  const g=AC.createGain();g.gain.setValueAtTime(0,AC.currentTime);g.gain.linearRampToValueAtTime(.05,AC.currentTime+1.2);g.connect(AC.destination);
  const os=[261.6,329.6,392].map(f=>{const o=AC.createOscillator();o.type='triangle';o.frequency.value=f;o.connect(g);o.start();return o});
  padNodes={g,os};
}

/* ---------- data & persistence ---------- */
const store={
  get(){try{return JSON.parse(localStorage.getItem('lm')||'[]')}catch(e){return[]}},
  set(a){try{localStorage.setItem('lm',JSON.stringify(a));return true}catch(e){toast('Storage is full. Try a smaller photo or remove one.',true);return false}}
};
function loadImage(file){return new Promise((res,rej)=>{const u=URL.createObjectURL(file);const im=new Image();im.onload=()=>res({im,u});im.onerror=()=>{URL.revokeObjectURL(u);rej(new Error('Could not read this image. It may be corrupted.'))};im.src=u})}
function toJpeg(im,max){
  const k=Math.min(1,max/Math.max(im.width,im.height));
  const c=document.createElement('canvas');c.width=Math.max(1,Math.round(im.width*k));c.height=Math.max(1,Math.round(im.height*k));
  const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.drawImage(im,0,0,c.width,c.height);
  return new Promise(r=>c.toBlob(r,'image/jpeg',.86));
}
const b2d=b=>new Promise(r=>{const f=new FileReader();f.onload=()=>r(f.result);f.readAsDataURL(b)});
function validateFile(f){
  if(!f)return 'Please choose a photo first.';
  const ext=(f.name.split('.').pop()||'').toLowerCase();
  const typeOk=ALLOWED.includes(f.type)||(!f.type&&ALLOWED_EXT.includes(ext));
  if(!typeOk)return 'Unsupported file. Please use JPG, JPEG, PNG or WEBP.';
  if(f.size>MAX_UPLOAD)return 'That image is too large (max 20 MB).';
  return null;
}
// Stores a processed photo: Supabase Storage when signed in, otherwise a data URL in localStorage.
async function storePhoto(blob,mid,slot,ext='jpg',type='image/jpeg'){
  if(sb&&user){
    const path=`${user.id}/${mid}/${slot}-${Date.now()}.${ext}`;
    const {error}=await sb.storage.from('memories').upload(path,blob,{contentType:type,upsert:false});
    if(error)throw new Error('Upload failed: '+error.message);
    return{img:sb.storage.from('memories').getPublicUrl(path).data.publicUrl,path};
  }
  return{img:await b2d(blob),path:null};
}
async function saveMuseum(quiet,mm=museum){
  const a=store.get().filter(x=>x.id!=mm.id);a.push(mm);
  const ok=store.set(a);
  if(sb&&user){
    const {error}=await sb.from('museums').upsert({id:mm.id,owner:user.id,data:mm,is_public:mm.isPublic!==false});
    if(error)return toast('Cloud save failed: '+error.message,true);
  }
  if(ok&&!quiet)toast('Saved 💾');
}
async function createMuseum(){
  if(sb&&!user){$('m-auth').classList.add('on');toast('Please sign in first so your photos are saved online 💗',true);return}
  const id='m'+Date.now();
  let cover=null;const file=$('f-cover').files[0];
  if(file){
    const bad=validateFile(file);if(bad)return toast(bad,true);
    toast('Preparing your cover… ✨');
    try{const {im,u}=await loadImage(file);const blob=await toJpeg(im,1400);URL.revokeObjectURL(u);cover=(await storePhoto(blob,id,'cover')).img}
    catch(e){return toast(e.message,true)}
  }
  const m={isPublic:$('f-public').value=='1',id,name:$('f-name').value||'Little Museum',desc:$('f-desc').value,theme:$('f-theme').value,layout:$('f-layout').value,wall:$('f-wall').value,floor:$('f-floor').value,music:+$('f-music').value,cover,memories:[],mine:true};
  await saveMuseum(true,m);
  chooseCharacter(m);
}
async function openExplore(){
  const list=$('exlist');list.innerHTML='';let all=store.get();
  if(sb){const {data}=await sb.from('museums').select('data,owner');(data||[]).forEach(r=>{if(!all.find(x=>x.id==r.data.id))all.push({...r.data,mine:!!user&&r.owner==user.id})})}
  if(!all.length)list.innerHTML='<p>No museums yet — create the first one 💗</p>';
  all.forEach(m=>{
    const d=document.createElement('div');d.className='item';
    d.innerHTML=`<img src="${m.cover||''}"><div style="flex:1;min-width:0"><b></b><br><small></small></div>`;
    d.querySelector('b').textContent=m.name;d.querySelector('small').textContent=m.desc;
    d.onclick=()=>{closeM();chooseCharacter(m)};
    if(m.mine){
      const x=document.createElement('button');x.className='alt del';x.textContent='🗑';x.title='Delete this museum';
      x.onclick=e=>{e.stopPropagation();deleteMuseum(m)};d.appendChild(x);
    }
    list.appendChild(d);
  });
  $('m-ex').classList.add('on');
}
// Deletes a museum you own: its photos (Supabase Storage), its cloud row and its local copy.
async function deleteMuseum(m){
  if(!confirm('Delete "'+m.name+'" and all its photos? This cannot be undone.'))return;
  try{
    if(sb&&user){
      const paths=(m.memories||[]).map(x=>x.path).filter(Boolean);
      if(paths.length){const {error:se}=await sb.storage.from('memories').remove(paths);if(se)throw new Error(se.message)}
      const {error}=await sb.from('museums').delete().eq('id',m.id);
      if(error)throw new Error(error.message);
    }
    store.set(store.get().filter(x=>x.id!=m.id));
    toast('Museum deleted 🗑️');
    openExplore();
  }catch(e){toast('Delete failed: '+(e.message||'try again'),true)}
}
function authModal(){if(!sb){toast('Add your Supabase URL and key in the script to enable accounts & cloud storage.',true);return}$('m-auth').classList.add('on')}
async function auth(){const c={email:$('u-mail').value,password:$('u-pass').value};const {data,error}=await sb.auth.signInWithPassword(c);$('u-msg').textContent=error?error.message:'Welcome back 💗';if(data&&data.user){user=data.user;$('who').textContent=user.email;setTimeout(closeM,700)}}
async function loadShared(){const id=(location.hash.match(/museum=([\w-]+)/)||[])[1];if(!id||!sb)return;const {data}=await sb.rpc('get_museum',{mid:id});if(data&&data[0]){chooseCharacter({...data[0].data,mine:!!user&&data[0].owner==user.id})}else toast('That museum could not be found.',true)}
function shareLink(){
  if(!sb){const u=location.origin+location.pathname;try{navigator.clipboard?.writeText(u)}catch(e){}toast('Site link copied 💗 Your photos stay on this device only.');return}
  if(!(user&&museum.mine))return toast('Sign in and save your museum to get a share link.',true);
  saveMuseum(true).then(()=>{const u=location.origin+location.pathname+'#museum='+museum.id;try{navigator.clipboard?.writeText(u)}catch(e){}prompt('Share this link (copied):',u)})
}
(sb?sb.auth.getSession().then(({data})=>{if(data.session){user=data.session.user;$('who').textContent=user.email}}):Promise.resolve()).then(loadShared);
addEventListener('hashchange',loadShared);

/* ---------- entering / leaving ---------- */
function enter(m){
  $('c').style.pointerEvents='auto';   // museum needs the canvas for looking and clicking
  undergroundOn=false;
  sitState.on=false;sitState.seat=null;
  closeM();document.querySelectorAll('.screen').forEach(s=>s.classList.remove('on'));
  museum=m;mode='museum';build(m);
  charObj=makeChar(choice);S.add(charObj.g);
  // companion character: the opposite gender, standing in the museum for romance interactions
  // (with multiplayer on, real visitors take the companion's place)
  if(MP.on){partner=null}
  else{
    partner=makeChar(choice=='male'?'female':'male');S.add(partner.g);
    partnerPos.set(spawn.x+2.6,0,spawn.z);partner.g.position.copy(partnerPos);partner.g.rotation.y=-Math.PI/2;
  }
  rom.active=false;rom.phase='';rom.p=0;rom.cine=0;romUIKey='';
  pos.copy(spawn);if(MP.on){pos.x+=(Math.random()-.5)*6;pos.z-=Math.random()*1.5}   // spread joiners so no one spawns on top of someone
  yaw=0;pitch=0;camReady=false;
  $('hud').style.display='flex';
  $('addbtn').style.display=m.mine?'':'none';
  $('joy').style.display=TOUCH?'block':'none';
  $('jumpb').style.display=TOUCH?'block':'none';jumpY=0;jumpV=0;
  $('act').style.display='none';
  $('cross').style.display=TOUCH?'none':'block';
  $('hint').textContent=TOUCH?'Left: move · Right side: look':'Click to look · WASD to move · E/K/H to interact';
  if(MP.on)$('hint').textContent+=' · share the link to invite someone';
  $('g-txt').innerHTML=TOUCH
    ?'• <b>Joystick</b> (bottom-left) walks your character.<br>• <b>Drag the right side</b> of the screen to look around.<br>• Walk up to a frame and tap <b>＋ Add photo</b> or <b>👁 View</b>.<br>• Walk up to your partner to see <b>💋 Kiss</b> and <b>❤️ Hug</b> buttons.<br>• <b>👁 First person</b> switches camera view. <b>⛶</b> goes fullscreen.'
    :'• <b>WASD</b> walks, hold <b>Shift</b> to run.<br>• <b>Click</b> the museum to lock the mouse and look around. <b>Esc</b> releases it.<br>• Walk up to a frame and press <b>E</b> (or click it) to add or view a photo.<br>• Walk up to your partner: press <b>K</b> to kiss or <b>H</b> to hug. <b>Esc</b>, <b>X</b> or <b>Stop</b> cancels.<br>• <b>Space</b> jumps. <b>V</b> toggles first-person view.';
  $('guide').classList.add('on');
  music(m.music);
  fxUI();
  $('online').style.display=MP.on?'':'none';
  MP.join(m);
}
function closeGuide(){$('guide').classList.remove('on');if(!TOUCH)lockPointer()}
function leave(){MP.leave();if(rom.active)romEnd();exitLock();stopMusic();hudOff();closeM();show('landing')}
function exitLock(){if(document.pointerLockElement)document.exitPointerLock()}
function lockPointer(){if(TOUCH)return;const p=$('c').requestPointerLock();p&&p.catch&&p.catch(()=>{})}
function toggleView(){firstP=!firstP;$('viewbtn').textContent=firstP?'👁 Third person':'👁 First person';toast(firstP?'First-person view':'Third-person view')}
function toggleFS(){
  const d=document;
  if(!d.fullscreenElement){
    const r=d.documentElement.requestFullscreen;
    if(r)r.call(d.documentElement).catch(()=>toast('Full screen is not available here. On iPhone, use Share → Add to Home Screen.',true));
    else toast('Full screen is not supported on this device.',true);
    setTimeout(()=>{try{screen.orientation.lock('landscape').catch(()=>{})}catch(e){}},300);
  }else if(d.exitFullscreen)d.exitFullscreen();
}
// effect toggles (sound / visuals / romance music)
function toggleFx(k){
  FXS[k]=!FXS[k];fxUI();
  if(k=='music'){if(FXS.music&&rom.active)romPad(true);else romPad(false)}
  if(k=='visual'&&!FXS.visual)clearHearts();
  toast((FXS[k]?'On: ':'Off: ')+({sound:'sound effects',visual:'visual effects',music:'romance music'})[k]);
}
function fxUI(){
  $('fxs').textContent=FXS.sound?'🔊 Sound on':'🔇 Sound off';
  $('fxv').textContent=FXS.visual?'✨ Effects on':'✨ Effects off';
  $('fxm').textContent=FXS.music?'🎶 Romance music on':'🎶 Romance music off';
}

/* ---------- frames: add / view / replace / delete ---------- */
function nearestFrame(){let best=null,bd=2.4;for(const f of frameInfos){const d=Math.hypot(f.wx-pos.x,f.wz-pos.z);if(d<bd){bd=d;best=f}}return best}
function updatePrompt(f){
  if(!TOUCH){$('hint').textContent=f?(f.kind=='empty'?'Press E to add a photo':'Press E to view this frame'):'WASD move · mouse look · V view · E/K/H interact';return}
  const a=$('act');a.style.display=f?'block':'none';
  if(f)a.textContent=f.kind=='empty'?'＋ Add photo':'👁 View';
}
// Jump: only from the ground, and not during a kiss/hug or while a window is open.
function jump(){
  if(mode!='museum'||rom.active||!charObj||jumpY>0||jumpV!==0||document.querySelector('.modal.on'))return;
  jumpV=6.4;
}
function interact(){
  if(mode!='museum'||document.querySelector('.modal.on'))return;
  const f=nearestFrame();if(!f)return;
  interactInfo(f);
}
function interactInfo(f){
  if(f.kind=='empty')openFrame(f.slot);
  else viewFrame(f);
}
function addMemory(){
  const used=museum.memories.map(x=>x.slot);
  const free=slots.findIndex((_,i)=>!used.includes(i));
  if(free<0)return toast('The museum is full!',true);
  openFrame(free);
}
function openFrame(slot){
  if(!museum||!museum.mine)return;
  pendingSlot=slot;pendingIm=null;
  const ex=museum.memories.find(x=>x.slot==slot);
  $('a-h').textContent=ex?'Replace photo 🔄':'Add a memory 📷';
  $('a-title').value=ex?ex.title||'':'';
  $('a-msg').value=ex?ex.msg||'':'';
  $('a-img').value='';$('a-err').textContent='';$('a-clip').style.display='none';pendingVid=null;
  $('a-prevwrap').style.display='none';
  $('a-ok').disabled=true;setBusy(false);
  exitLock();
  $('m-add').classList.add('on');
}
function viewFrame(f){
  const m=f.mem;
  if(m.video){$('v-img').style.display='none';$('v-vid').style.display='block';$('v-vid').src=m.img}else{$('v-img').style.display='';$('v-vid').style.display='none';$('v-vid').removeAttribute('src');$('v-img').src=m.img}
  $('v-title').textContent=m.title||'';$('v-msg').textContent=m.msg||'';
  const own=!!museum.mine&&f.kind=='photo';
  $('v-rep').style.display=own?'':'none';$('v-del').style.display=own?'':'none';
  $('v-rep').onclick=()=>{closeM();openFrame(f.slot)};
  $('v-del').onclick=()=>deleteFrame(f.slot);
  exitLock();
  $('m-view').classList.add('on');
}
function setBusy(on,msg){
  $('a-busy').classList.toggle('on',on);
  if(msg)$('a-busy').querySelector('span').textContent=msg;
  $('a-ok').disabled=on||!(pendingIm||(pendingVid&&pendingVid.ready));
  $('a-img').disabled=on;
}
$('a-img').addEventListener('change',async e=>{
  const f=e.target.files[0];
  if(f&&/^video\//.test(f.type)){pendingIm=null;$('a-prevwrap').style.display='none';$('a-err').textContent='';loadVideoEditor(f);return}
  $('a-err').textContent='';pendingIm=null;$('a-ok').disabled=true;$('a-prevwrap').style.display='none';
  if(!f)return;
  const bad=validateFile(f);
  if(bad){$('a-err').textContent=bad;e.target.value='';return}
  setBusy(true,'Preparing preview…');
  try{const {im,u}=await loadImage(f);pendingIm=im;$('a-prev').src=u;$('a-prevwrap').style.display='block';$('a-ok').disabled=false}
  catch(err){$('a-err').textContent=err.message;e.target.value=''}
  finally{setBusy(false)}
});
/* ---------- video clips: pick any video, cut a short clip (max 15 s) to hang on a frame ---------- */
const MAX_CLIP=15;
let pendingVid=null,clipping=false;
function clipInfo(msg){$('a-clipinfo').textContent=msg}
function loadVideoEditor(f){
  if(pendingVid&&pendingVid.url)URL.revokeObjectURL(pendingVid.url);
  const url=URL.createObjectURL(f);
  pendingVid={url,ready:false,blob:null};
  const v=$('a-vid');v.src=url;v.muted=true;
  $('a-clip').style.display='block';$('a-ok').disabled=true;
  clipInfo('Loading video…');
  v.onloadedmetadata=()=>{
    const d=v.duration;
    if(!isFinite(d)||d<=0){clipInfo('This video could not be read. Try MP4 or WEBM.');return}
    const st=$('a-start'),en=$('a-end');
    st.dataset.d=d;st.max=d;en.max=d;st.value=0;en.value=Math.min(d,MAX_CLIP);
    updClip('end');
  };
  v.onerror=()=>clipInfo('This video format is not supported here. Try MP4 or WEBM.');
  v.ontimeupdate=()=>{
    if(clipping)return;
    const s=+$('a-start').value,e=+$('a-end').value;
    if(v.currentTime>=e)v.currentTime=s;
  };
}
function updClip(which){
  const st=$('a-start'),en=$('a-end'),d=+st.dataset.d||0;
  let s=+st.value,e=+en.value;
  if(which=='start'){if(e-s>MAX_CLIP)e=s+MAX_CLIP;if(e-s<.5)e=Math.min(d,s+.5)}
  else{if(e-s>MAX_CLIP)s=e-MAX_CLIP;if(e-s<.5)s=Math.max(0,e-.5)}
  st.value=s;en.value=e;
  $('a-st').textContent=s.toFixed(1);$('a-en').textContent=e.toFixed(1);
  clipInfo('Clip length: '+(e-s).toFixed(1)+' s (max '+MAX_CLIP+' s)');
  if(pendingVid){pendingVid.ready=false;$('a-ok').disabled=true}
  const v=$('a-vid');if(!clipping&&(v.currentTime<s||v.currentTime>e))v.currentTime=s;
}
$('a-start').addEventListener('input',()=>updClip('start'));
$('a-end').addEventListener('input',()=>updClip('end'));
async function makeClip(){
  if(!pendingVid)return;
  const v=$('a-vid'),s=+$('a-start').value,e=+$('a-end').value;
  $('a-clipbtn').disabled=true;$('a-ok').disabled=true;
  clipInfo('Cutting your clip… this takes about '+Math.round(e-s)+' seconds');
  try{
    pendingVid.blob=await recordClip(v,s,e);
    pendingVid.ready=true;
    clipInfo('Clip ready ✓ ('+(pendingVid.blob.size/1048576).toFixed(1)+' MB). Tap Hang it up.');
    $('a-ok').disabled=false;
  }catch(err){clipInfo('Could not cut the clip: '+(err.message||err))}
  finally{$('a-clipbtn').disabled=false}
}
// plays the chosen part once and records it (real time: a 15 s clip takes 15 s to cut)
function recordClip(v,s,e){
  return new Promise(async(res,rej)=>{
    try{
      const k=Math.min(1,640/v.videoWidth);
      const cw=Math.max(2,Math.round(v.videoWidth*k/2)*2),ch=Math.max(2,Math.round(v.videoHeight*k/2)*2);
      const cnv=document.createElement('canvas');cnv.width=cw;cnv.height=ch;
      const cx=cnv.getContext('2d');
      const stream=cnv.captureStream(30);
      const cap=v.captureStream||v.mozCaptureStream;
      if(cap){try{cap.call(v).getAudioTracks().forEach(t=>stream.addTrack(t))}catch(_){}}
      const mime=['video/webm;codecs=vp8,opus','video/webm'].find(m=>window.MediaRecorder&&MediaRecorder.isTypeSupported(m));
      if(!mime)throw new Error('your browser cannot record clips. Try Chrome or Edge.');
      const rec=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:1500000});
      const chunks=[];rec.ondataavailable=ev=>{if(ev.data.size)chunks.push(ev.data)};
      rec.onstop=()=>res(new Blob(chunks,{type:'video/webm'}));
      clipping=true;v.muted=false;v.pause();
      await new Promise(r=>{v.onseeked=()=>{v.onseeked=null;r()};v.currentTime=s});
      let raf;
      const done=()=>{cancelAnimationFrame(raf);v.pause();v.muted=true;clipping=false;if(rec.state!='inactive')rec.stop()};
      const draw=()=>{
        cx.drawImage(v,0,0,cw,ch);
        if(v.currentTime>=e||v.ended){done();return}
        raf=requestAnimationFrame(draw);
      };
      rec.start(250);
      await v.play();
      draw();
    }catch(err){clipping=false;rej(err)}
  });
}
async function saveMemory(){
  const isVid=!!(pendingVid&&pendingVid.ready);
  if((!pendingIm&&!isVid)||pendingSlot==null)return;
  setBusy(true,isVid?'Uploading your clip…':'Uploading your photo…');
  try{
    const blob=isVid?pendingVid.blob:await toJpeg(pendingIm,sb&&user?1600:1100);
    const {img,path}=await storePhoto(blob,museum.id,pendingSlot,isVid?'webm':'jpg',isVid?'video/webm':'image/jpeg');
    const old=museum.memories.find(x=>x.slot==pendingSlot);
    museum.memories=museum.memories.filter(x=>x.slot!=pendingSlot);
    museum.memories.push({slot:pendingSlot,img,path,video:isVid||undefined,title:$('a-title').value.trim(),msg:$('a-msg').value.trim()});
    if(old&&old.path&&sb&&user){try{await sb.storage.from('memories').remove([old.path])}catch(e){}}
    await saveMuseum(true);
    closeM();rebuild();MP.announceChange();
    toast('Photo hung up 💗');
  }catch(err){toast(err.message||'Upload failed. Please try again.',true)}
  finally{setBusy(false)}
}
async function deleteFrame(slot){
  if(!confirm('Remove this photo from the frame?'))return;
  const m=museum.memories.find(x=>x.slot==slot);
  museum.memories=museum.memories.filter(x=>x.slot!=slot);
  closeM();rebuild();toast('Photo removed');
  if(m&&m.path&&sb&&user){try{await sb.storage.from('memories').remove([m.path])}catch(e){}}
  await saveMuseum(true);MP.announceChange();
}

/* ---------- romance: kiss & hug ---------- */
const lerpN=(a,b,k)=>a+(b-a)*k;
const lerpAng=(a,b,k)=>a+Math.atan2(Math.sin(b-a),Math.cos(b-a))*k;
const easeIO=k=>k<.5?2*k*k:1-Math.pow(-2*k+2,2)/2;
const partnerDist=()=>partner?Math.hypot(partnerPos.x-pos.x,partnerPos.z-pos.z):99;
const partnerNear=()=>partnerDist()<2.2;

function spawnHeartAt(c){
  if(!FXS.visual||!S||hearts.length>60)return;
  heartTex=heartTex||tex(64,64,(g,a,b)=>{g.font='46px sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillStyle='#ff6f9c';g.fillText('♥',a/2,b/2)});
  const s=new THREE.Sprite(new THREE.SpriteMaterial({map:heartTex,transparent:true,depthWrite:false}));
  s.scale.set(.3,.3,1);
  s.position.set(c.x+(Math.random()-.5)*.6,1.4+Math.random()*.5,c.z+(Math.random()-.5)*.6);
  S.add(s);
  hearts.push({s,vx:(Math.random()-.5)*.25,vy:.45+Math.random()*.35,age:0,life:1.9});
}
function updHearts(dt){
  for(let i=hearts.length-1;i>=0;i--){
    const h=hearts[i];h.age+=dt;
    h.s.position.x+=h.vx*dt;h.s.position.y+=h.vy*dt;
    h.s.material.opacity=Math.max(0,1-h.age/h.life);
    if(h.age>=h.life){S&&S.remove(h.s);h.s.material.dispose();hearts.splice(i,1)}
  }
}
function clearHearts(){hearts.forEach(h=>{S&&S.remove(h.s);h.s.material.dispose()});hearts.length=0}

function romStart(type,net){
  if(MP.on&&!net)return MP.ask(type);
  if(rom.active||!partner||mode!='museum'||!charObj||document.querySelector('.modal.on'))return;
  if(partnerDist()>2.2)return toast('Walk up to your partner first 💕');
  const A=pos.clone(),B=partnerPos.clone();
  const d=new THREE.Vector3(B.x-A.x,0,B.z-A.z);
  if(d.lengthSq()<1e-4)d.set(0,0,1);d.normalize();
  const gap=type=='kiss'?.46:.62;               // closer for a kiss, arms-length for a hug
  rom.mid.copy(A).add(B).multiplyScalar(.5);rom.mid.y=0;
  rom.a0.copy(A);rom.b0.copy(B);
  rom.aT.copy(rom.mid).addScaledVector(d,-gap/2);
  rom.bT.copy(rom.mid).addScaledVector(d,gap/2);
  rom.rA0=charObj.g.rotation.y;rom.rB0=partner.g.rotation.y;
  rom.rAT=Math.atan2(d.x,d.z);rom.rBT=Math.atan2(-d.x,-d.z);   // face each other
  rom.type=type;rom.phase='in';rom.t=0;rom.p=0;rom.active=true;
}
function romHoldStart(){
  romSfx(rom.type);
  if(FXS.music)romPad(true);
  if(FXS.visual)for(let i=0;i<6;i++)spawnHeartAt(rom.mid);
  rom.heartT=.2;
}
function romCancel(net){
  if(!rom.active){if(MP.on)MP.propStop();return}
  if(!net&&MP.on)MP.stopped();
  if(rom.phase!='out'){rom.phase='out';rom.t=0;rom.p0=rom.p}
}
function romEnd(){
  rom.active=false;rom.phase='';rom.p=0;
  if(charObj){charObj.rp=null;charObj.rw=0}
  if(partner){partner.rp=null;partner.rw=0}
  romPad(false);clearHearts();
}
// Drives the whole interaction: approach → hold → release, blending poses in and out.
function romUpdate(dt){
  if(rom.active){
    rom.t+=dt;
    if(rom.phase=='in'){
      const k=Math.min(1,rom.t/.9);rom.p=easeIO(k);
      if(k>=1){rom.phase='hold';rom.t=0;romHoldStart()}
    }else if(rom.phase=='hold'){
      rom.p=1;
      if(rom.t>=ROM_HOLD[rom.type]){rom.phase='out';rom.t=0;rom.p0=1}
      rom.heartT-=dt;
      if(FXS.visual&&rom.heartT<=0){rom.heartT=rom.type=='kiss'?.22:.4;spawnHeartAt(rom.mid)}
    }else if(rom.phase=='out'){
      const k=Math.min(1,rom.t/.8);rom.p=rom.p0*(1-easeIO(k));
      if(k>=1){romEnd();return}
    }
    const p=rom.p;
    pos.x=lerpN(rom.a0.x,rom.aT.x,p);pos.z=lerpN(rom.a0.z,rom.aT.z,p);
    partnerPos.x=lerpN(rom.b0.x,rom.bT.x,p);partnerPos.z=lerpN(rom.b0.z,rom.bT.z,p);
    charObj.g.rotation.y=lerpAng(rom.rA0,rom.rAT,p);
    partner.g.rotation.y=lerpAng(rom.rB0,rom.rBT,p);
    let pose;
    if(rom.type=='kiss'){
      const pulse=Math.sin(rom.t*3.2)*.5+.5;   // gentle rhythmic lean
      pose={lx:-.35,lz:.12,rx:-.35,rz:-.12,hx:.3+.07*pulse,hy:0,hz:.12};
    }else{
      const sway=Math.sin(rom.t*2.2);
      pose={lx:-1.35+.06*sway,lz:.5,rx:-1.35+.06*sway,rz:-.5,hx:.06,hy:0,hz:0};
    }
    charObj.rp=pose;partner.rp=pose;charObj.rw=p;partner.rw=p;
  }
}

// Shows Kiss / Hug buttons only when the companion is close; Stop while an interaction runs.
function updateRomUI(){
  const show=mode=='museum'&&!document.querySelector('.modal.on');
  const near=show&&!rom.active&&partner&&partnerNear();
  const vis=show&&(near||rom.active||holdLink||charObj.kneeling);
  const key=vis+','+near+','+rom.active+','+!!holdLink+','+!!charObj.kneeling;
  if(key===romUIKey)return;romUIKey=key;
  $('romb').style.display=vis?'flex':'none';
  $('kissbtn').style.display=near&&!holdLink&&!charObj.kneeling?'':'none';
  $('hugbtn').style.display=near&&!holdLink&&!charObj.kneeling?'':'none';
  $('holdbtn').style.display=near&&!holdLink&&!charObj.kneeling?'':'none';
  $('letgobtn').style.display=holdLink?'':'none';
  $('propbtn').style.display=near&&!holdLink&&!charObj.kneeling&&MP.on?'':'none';
  $('stopbtn').style.display=(rom.active||charObj.kneeling)?'':'none';
}

/* ---------- mouse, touch, keyboard controls ---------- */
function pick(ev){
  if(mode!='museum')return;
  const rc=new THREE.Raycaster();
  const locked=!!document.pointerLockElement;
  const v=locked?new THREE.Vector2(0,0):new THREE.Vector2(ev.clientX/innerWidth*2-1,-ev.clientY/innerHeight*2+1);
  rc.setFromCamera(v,cam);
  const h=rc.intersectObjects(clickable)[0];
  if(!h||h.distance>9)return;
  const info=frameInfos.find(f=>f.plane===h.object);
  if(info&&!document.querySelector('.modal.on'))interactInfo(info);
}
$('c').addEventListener('click',e=>{
  if(mode!='museum'||document.querySelector('.modal.on'))return;
  if(!TOUCH&&!document.pointerLockElement)lockPointer();
  pick(e);
});
document.addEventListener('pointerlockchange',()=>{});
function look(dx,dy){yaw-=dx;pitch=Math.max(-1.0,Math.min(1.0,pitch-dy))}
addEventListener('mousemove',e=>{if(!document.pointerLockElement||mode!='museum')return;look(e.movementX*.0022,e.movementY*.0022)});

// touch look: drag anywhere on the right side of the screen
const lookT={id:null,x:0,y:0};
$('c').addEventListener('pointerdown',e=>{
  if(mode!='museum'||e.pointerType=='mouse'||e.clientX<innerWidth*.42)return;
  lookT.id=e.pointerId;lookT.x=e.clientX;lookT.y=e.clientY;
});
addEventListener('pointermove',e=>{
  if(e.pointerId!==lookT.id)return;
  look((e.clientX-lookT.x)*.006,(e.clientY-lookT.y)*.006);
  lookT.x=e.clientX;lookT.y=e.clientY;
});
const endLook=e=>{if(e.pointerId===lookT.id)lookT.id=null};
addEventListener('pointerup',endLook);addEventListener('pointercancel',endLook);

// virtual joystick (bottom-left)
const joyEl=$('joy'),joyK=$('joyk');
function joyMove(e){
  const r=joyEl.getBoundingClientRect();
  const cx=r.left+r.width/2,cy=r.top+r.height/2;
  let dx=e.clientX-cx,dy=e.clientY-cy;
  const max=r.width/2-29;const d=Math.hypot(dx,dy);
  if(d>max){dx*=max/d;dy*=max/d}
  joy.x=dx/max;joy.y=-dy/max;
  joyK.style.transform=`translate(${dx}px,${dy}px)`;
}
joyEl.addEventListener('pointerdown',e=>{joy.id=e.pointerId;joyEl.setPointerCapture(e.pointerId);joyMove(e);e.preventDefault()});
joyEl.addEventListener('pointermove',e=>{if(e.pointerId===joy.id)joyMove(e)});
const joyEnd=e=>{if(e.pointerId===joy.id){joy.id=null;joy.x=0;joy.y=0;joyK.style.transform='translate(0,0)'}};
joyEl.addEventListener('pointerup',joyEnd);joyEl.addEventListener('pointercancel',joyEnd);

// keyboard
addEventListener('keydown',e=>{
  if(e.target.tagName=='INPUT'||e.target.tagName=='TEXTAREA')return;
  if(e.key=='Enter'&&mode=='museum'&&!document.querySelector('.modal.on')){e.preventDefault();chatIn.focus();return}
  const k=e.key.toLowerCase();keys[k]=1;
  // cancel an ongoing kiss/hug (Esc, X, Backspace)
  if(rom.active&&(k=='escape'||k=='x'||k=='backspace')){romCancel();return}
  if(mode=='museum'&&!document.querySelector('.modal.on')&&!e.repeat){
    if(k=='e'){if(Secret.press(pos.x,pos.z)){}else if(nearestFrame())interact();else if(nearGame())startGame();else if(partnerNear()&&!MP.on)romStart('kiss');else toggleSit()}
    if(k=='k')romStart('kiss');
    if(k=='h')MP.holdAsk();
    if(k=='p')MP.propose();
    if(k=='-'||k=='_')zoomBy(1.12);
    if(k=='='||k=='+')zoomBy(.89);
    if(k=='g')startGame();
    if(k=='v')toggleView();
    if(k==' '){e.preventDefault();jump()}
  }
});
addEventListener('keyup',e=>keys[e.key.toLowerCase()]=0);

// stop the page from scrolling/zooming while playing (modals keep their own scrolling)
addEventListener('touchmove',e=>{if((mode=='museum'||mode=='chars')&&!e.target.closest('.card,.list'))e.preventDefault()},{passive:false});
document.addEventListener('gesturestart',e=>e.preventDefault());

/* ---------- chat: left-corner box, Enter to type, text shows above your head ---------- */
function bubbleTex(txt,typing){
  return tex(384,96,(g,w,h)=>{
    g.font='600 26px Quicksand, sans-serif';g.textAlign='center';g.textBaseline='middle';
    const label=typing?txt+' ✏️':txt;
    let t=label;while(g.measureText(t).width>w-44&&t.length>4)t=t.slice(0,-2);
    if(t!==label)t+='…';
    const tw=Math.min(w-8,g.measureText(t).width+34);
    g.fillStyle=typing?'rgba(255,250,247,.7)':'rgba(255,250,247,.96)';
    g.beginPath();g.roundRect((w-tw)/2,8,tw,h-24,22);g.fill();
    g.fillStyle=typing?'#b5849a':'#5b3a4a';g.fillText(t,w/2,(h-16)/2+4);
  });
}
// char.say holds what is shown above the head: live typing, or the last sent message for 6 s
function setBub(char,typing,msg){
  if(!char)return;
  const st=char.say||(char.say={typing:'',msg:'',t:0});
  if(typing!==undefined)st.typing=typing;
  if(msg!==undefined){st.msg=msg;st.t=6}
  const txt=st.typing||st.msg,isT=!!st.typing;
  if(!txt){if(char.bub)char.bub.visible=false;return}
  if(!char.bub){
    char.bub=new THREE.Sprite(new THREE.SpriteMaterial({transparent:true,depthWrite:false}));
    char.bub.scale.set(1.9,.475,1);char.bub.position.y=2.55;char.g.add(char.bub);
  }
  char.bub.visible=true;
  const old=char.bub.material.map;char.bub.material.map=bubbleTex(txt,isT);char.bub.material.needsUpdate=true;if(old)old.dispose();
}
function tickSay(char,dt){
  const st=char&&char.say;if(!st||st.t<=0)return;
  st.t-=dt;if(st.t<=0){st.msg='';setBub(char)}
}
function addChatLine(name,text){
  const log=$('chatlog');const d=document.createElement('div');
  const b=document.createElement('b');b.textContent=name+': ';
  const s=document.createElement('span');s.textContent=text;
  d.append(b,s);log.appendChild(d);
  while(log.childElementCount>60)log.firstElementChild.remove();
  log.scrollTop=log.scrollHeight;
}
const chatIn=$('chatin');let lastTyp=0;
function sendChat(){
  const t=chatIn.value.trim().slice(0,140);chatIn.value='';
  if(!t){chatIn.blur();return}
  addChatLine('You',t);setBub(charObj,'',t);
  MP.say(t);MP.typing('');
  chatIn.blur();
}
chatIn.addEventListener('keydown',e=>{if(e.key=='Enter'){e.preventDefault();sendChat()}else if(e.key=='Escape'){chatIn.blur()}});
chatIn.addEventListener('input',()=>{
  const t=chatIn.value.slice(0,140);setBub(charObj,t.trim()?t:'');
  const now=performance.now();if(now-lastTyp>120){lastTyp=now;MP.typing(t)}
});
chatIn.addEventListener('blur',()=>{setBub(charObj,'');MP.typing('')});
chatIn.addEventListener('focus',()=>exitLock());
function updChat(){
  const show=mode=='museum'&&!document.querySelector('.modal.on');
  const el=$('chat'),v=show?'block':'none';if(el.style.display!==v)el.style.display=v;
}
/* ---------- proposals: kneel, show a ring, and give it if they say yes ---------- */
const ringGold=new THREE.MeshStandardMaterial({color:"#f5d27a",metalness:.8,roughness:.25});
const ringGem=new THREE.MeshStandardMaterial({color:"#9fe9ff",emissive:"#9fe9ff",emissiveIntensity:.6,roughness:.1});
function makeRing(){
  const g=new THREE.Group();
  const band=new THREE.Mesh(new THREE.TorusGeometry(.04,.012,8,20),ringGold);band.rotation.x=Math.PI/2;g.add(band);
  const gem=new THREE.Mesh(new THREE.OctahedronGeometry(.025),ringGem);gem.position.y=.05;g.add(gem);
  g.scale.setScalar(1.6);return g;
}
function ringInHand(c){
  if(c.given||c.ringHand)return;
  c.ringHand=makeRing();c.armR.add(c.ringHand);c.ringHand.position.set(0,-.58,.02);
}
function kneelStart(c){c.given=false;c.kneeling=true;ringInHand(c)}
function kneelStop(c){
  c.kneeling=false;
  if(c.ringHand){c.armR.remove(c.ringHand);c.ringHand=null}
}
// blends the kneel pose in and out: right leg forward, body lowered, ring arm presented
function kneelUpdate(c,dt){
  c.kneelK=(c.kneelK||0)+(((c.kneeling?1:0)-(c.kneelK||0))*Math.min(1,dt*5));
  const k=c.kneelK;if(k<.002)return;
  c.legR.rotation.x=mix(c.legR.rotation.x,-1.3,k);
  c.g.position.y-=k*.5;
  c.armR.rotation.x=mix(c.armR.rotation.x,-1.5,k);
  c.armR.rotation.z=mix(c.armR.rotation.z,.12,k);
}
// the ring flies from the proposer's hand to the accepting partner's left hand
function giveRing(from,to){
  if(!from||!to)return;
  const ring=from.ringHand||makeRing();
  kneelStop(from);from.given=true;
  const start=new THREE.Vector3(0,-.58,.02);from.armR.updateMatrixWorld(true);from.armR.localToWorld(start);
  ring.position.copy(start);S.add(ring);
  let k=0,done=false;
  anim.push((t,dt)=>{
    if(done)return;
    k=Math.min(1,k+dt/1.8);
    to.armL.updateMatrixWorld(true);
    const tg=new THREE.Vector3(0,-.58,.03);to.armL.localToWorld(tg);
    ring.position.lerpVectors(start,tg,easeIO(k));
    ring.position.y+=Math.sin(k*Math.PI)*.5;
    if(k>=1){done=true;S.remove(ring);to.armL.add(ring);ring.position.set(0,-.58,.03);ring.rotation.set(0,0,0);to.given=true;to.ring=ring}
  });
}
/* ---------- zoom: wheel, pinch, +/- keys, HUD buttons ---------- */
let zoomD=1;                      // 1 = normal; smaller = closer, larger = further
function zoomBy(f){zoomD=Math.max(.35,Math.min(2.2,zoomD*f))}
addEventListener('wheel',e=>{
  if(mode!='museum'||document.querySelector('.modal.on'))return;
  e.preventDefault();zoomBy(e.deltaY>0?1.1:.91);
},{passive:false});
let pinchD=0;
addEventListener('touchmove',e=>{
  if(mode!='museum'||e.touches.length!=2)return;
  const a=e.touches[0],b=e.touches[1],d=Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);
  if(pinchD)zoomBy(pinchD/d);
  pinchD=d;e.preventDefault();
},{passive:false});
addEventListener('touchend',e=>{if(e.touches.length<2)pinchD=0});
addEventListener('touchcancel',()=>{pinchD=0});
/* ---------- movement & collision ---------- */
const dead=v=>Math.abs(v)<.12?0:v;
function blocked(x,z){
  if(Math.abs(x)>bounds.x||Math.abs(z)>bounds.z)return true;
  return false;
}

/* ---------- loop ---------- */
const clk=new THREE.Clock();
let undergroundOn=false;
// While underground, hide the upper room (floor, walls, lights stay) so only the basement shows.
function setUpperVisible(v){
  const keep=new Set([charObj&&charObj.g,partner&&partner.g,...(MP.groups?MP.groups():[])]);
  S.children.forEach(c=>{if(c.isLight||keep.has(c)||Secret.owns(c))return;c.visible=v});
}
(function loop(){
  requestAnimationFrame(loop);
  const dt=Math.min(clk.getDelta(),.05),t=clk.elapsedTime;
  updChat();

  if(mode=='museum'&&S&&charObj&&(partner||MP.on)){
    if(Secret.opened)bounds.z=Secret.maxZ();
    const busy=!!document.querySelector('.modal.on')||rom.active||!!charObj.kneeling;
    let f=0,r=0;
    if(!busy){
      f=(keys.w||keys.arrowup?1:0)-(keys.s||keys.arrowdown?1:0)+dead(joy.y);
      r=(keys.d||keys.arrowright?1:0)-(keys.a||keys.arrowleft?1:0)+dead(joy.x);
    }
    const mag=Math.hypot(f,r);if(mag>1){f/=mag;r/=mag}
    const fx=-Math.sin(yaw),fz=-Math.cos(yaw),rx=Math.cos(yaw),rz=-Math.sin(yaw);
    const moving=!busy&&mag>.05&&!sitState.on;
    if(moving){
      const sp=WALK*(keys.shift?1.7:1)*dt;const dx=(fx*f+rx*r)*sp,dz=(fz*f+rz*r)*sp;
      if(!blocked(pos.x+dx,pos.z))pos.x+=dx;
      if(!blocked(pos.x,pos.z+dz))pos.z+=dz;
      let diff=Math.atan2(dx,dz)-charObj.g.rotation.y;
      diff=Math.atan2(Math.sin(diff),Math.cos(diff));
      charObj.g.rotation.y+=diff*Math.min(1,dt*12);
    }

    romUpdate(dt);
    updGame(dt);
    tickSay(charObj,dt);
    if(holdLink){
      const hr=MP.remote(holdLink.with);
      if(!hr){holdLink=null;toast('Your partner left 🖐')}
      else if(Math.hypot(hr.p.x-pos.x,hr.p.z-pos.z)>7){holdLink=null;toast('You let go 🖐 (too far apart)')}
    }   // hand-holding does not restrict movement; the link breaks if you walk far apart

    animChar(charObj,moving,t,dt);
    kneelUpdate(charObj,dt);
    charObj.g.position.x=pos.x;charObj.g.position.z=pos.z;
    pos.x=Math.max(-bounds.x,Math.min(bounds.x,pos.x));pos.z=Math.max(-bounds.z,Math.min(bounds.z,pos.z));
    if(sitState.on)charObj.g.position.y=.45;
    if(jumpY>0||jumpV!==0){jumpV-=18*dt;jumpY+=jumpV*dt;if(jumpY<=0){jumpY=0;jumpV=0}}
    charObj.g.position.y=(sitState.on?.45:Secret.groundAt(pos.x,pos.z,charObj.g.position.y))+jumpY;
    try{const under=Secret.isUnder(charObj.g.position.y);
    if(under!==undergroundOn){undergroundOn=under;setUpperVisible(!under)}}catch(e){console.error('secret underground',e)}
    const secretYaw=Secret.update(pos.x,pos.z,dt);
    if(secretYaw!==null)yaw=secretYaw;   // turn the view to face the room when entering
    const pb=document.getElementById('pressb');
    if(pb)pb.style.display=Secret.nearButton(pos.x,pos.z)?'block':'none';
    if(MP.on){try{MP.tick(dt,t)}catch(e){console.error('multiplayer tick',e)}}
    else if(partner){
    animChar(partner,false,t,dt);
    if(!rom.active){partner.g.rotation.y=lerpAng(partner.g.rotation.y,Math.atan2(pos.x-partnerPos.x,pos.z-partnerPos.z),Math.min(1,dt*2.5));if(partnerDist()<6){partner.armR.rotation.x=-2.7;partner.armR.rotation.z=.3+Math.sin(t*8)*.3}}
    partner.g.position.x=partnerPos.x;partner.g.position.z=partnerPos.z;
    }

    // cinematic zoom blends in during kiss/hug when visual effects are on
    rom.cine+=((rom.active&&FXS.visual?1:0)-rom.cine)*Math.min(1,dt*2.5);
    if(romLight)romLight.intensity=FXS.visual?rom.cine*1.3:0;
    updHearts(dt);

    // first-person zoom changes the lens (FOV); third-person zoom changes the distance
    const fovT=firstP&&!rom.active?Math.max(30,Math.min(100,60/zoomD)):60;
    if(Math.abs(cam.fov-fovT)>.05){cam.fov=fovT;cam.updateProjectionMatrix()}
    const fp=firstP&&!rom.active;   // first-person is paused during the cinematic
    charObj.g.visible=!fp;
    if(fp){
      const bob=moving?Math.sin(t*9)*.025:0;
      cam.position.set(pos.x,1.6+bob,pos.z);
      cam.rotation.set(pitch,yaw,0,'YXZ');
    }else{
      const D=(2.9-rom.cine*1.1)*zoomD,H=Math.min(3.2,Math.max(.3,1.5-pitch*.9));
      const want=new THREE.Vector3(pos.x-fx*D,H,pos.z-fz*D);
      want.x=Math.max(-bounds.x+.1,Math.min(bounds.x-.1,want.x));
      want.z=Math.max(-bounds.z+.1,Math.min(bounds.z-.1,want.z));
      if(!camReady){cam.position.copy(want);camReady=true}
      else cam.position.lerp(want,Math.min(1,dt*10));
      const lx=pos.x+(rom.mid.x-pos.x)*rom.cine,lz=pos.z+(rom.mid.z-pos.z)*rom.cine;
      cam.lookAt(lx,1.15+pitch*.4,lz);
    }

    bobs.forEach(h=>h.position.y=h.userData.y0+Math.sin(t+h.userData.s)*.25);anim.forEach(f=>f(t,dt));
    frameInfos.forEach(f=>{const g=f.plane.parent,k=Math.hypot(f.wx-pos.x,f.wz-pos.z)<2.4?1.07:1;g.scale.x+=(k-g.scale.x)*Math.min(1,dt*8);g.scale.y=g.scale.x});
    const nf=nearestFrame();
    if(nf!==lastNear){lastNear=nf;updatePrompt(nf)}
    updateRomUI();
    R.render(S,cam);
  }
  else if(mode=='chars'&&previewChar){
    previewChar.g.rotation.y+=dt*.5;
    animChar(previewChar,true,t,dt);
    pcam.aspect=innerWidth/innerHeight;pcam.updateProjectionMatrix();
    const portrait=innerWidth<700;
    pcam.position.set(0,portrait?1.5:1.35,portrait?5.2:4.1);
    pcam.lookAt(0,portrait?.9:.95,0);
    R.render(PS,pcam);
  }
  else{
    mini.rotation.y=t*.4;heart.position.y=2.9+Math.sin(t*2)*.12;parts.rotation.y=t*.03;
    const a=parts.geometry.attributes.position;
    for(let i=0;i<NP;i++){a.array[i*3+1]+=dt*.2;if(a.array[i*3+1]>8)a.array[i*3+1]=-8}
    a.needsUpdate=true;
    lcam.aspect=innerWidth/innerHeight;lcam.updateProjectionMatrix();
    lcam.position.set(0,2.2,innerWidth<700?11:8);lcam.lookAt(0,1.2,0);
    R.render(L,lcam);
  }
})();
