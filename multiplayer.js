/* ===== MULTIPLAYER (Supabase Realtime) =====
   Needs SB_URL / SB_KEY filled in script.js. No extra SQL: it uses Realtime Broadcast + Presence on
   one channel per museum ("museum:<id>"). In Supabase → Realtime → Settings, keep "Allow public access" ON.
   Without Supabase configured, the museum keeps the single-player companion character. */
const MP=(()=>{
  const me={id:Math.random().toString(36).slice(2,10),name:'Guest'};
  const remotes=new Map();            // id -> {id,name,g,char,p:Vector3,tx,tz,ry}
  let ch=null,joined=false,mid=null,partnerId=null,lastSend=0,lastX=1e9,lastZ=1e9,lastR=1e9;
  let pendingAsk=null,incoming=null,incT=null,syncT=null;
  let lastKn=0;
  const MAXP=8;

  const enabled=()=>!!sb;
  const send=(event,payload)=>{if(ch&&joined)ch.send({type:'broadcast',event,payload:{...payload,from:me.id}})};

  function nameSprite(txt){
    const t=tex(256,64,(g,w,h)=>{
      g.font='600 30px Quicksand, sans-serif';g.textAlign='center';g.textBaseline='middle';
      const tw=Math.min(w-8,g.measureText(txt).width+28);
      g.fillStyle='rgba(255,250,247,.9)';g.beginPath();g.roundRect((w-tw)/2,10,tw,44,22);g.fill();
      g.fillStyle='#d9668f';g.fillText(txt,w/2,33,w-24);
    });
    const s=new THREE.Sprite(new THREE.SpriteMaterial({map:t,transparent:true,depthWrite:false}));
    s.scale.set(1.1,.275,1);s.position.y=2.1;return s;
  }
  function addRemote(meta){
    if(remotes.has(meta.id)||remotes.size>=MAXP)return;
    const char=makeChar(meta.g==='female'?'female':'male');
    const name=String(meta.name||'Guest').slice(0,18);
    char.g.add(nameSprite(name));
    const r={id:meta.id,name,char,p:new THREE.Vector3(spawn.x+(Math.random()-.5)*2,0,spawn.z),tx:0,tz:0,ry:0};
    r.tx=r.p.x;r.tz=r.p.z;char.g.position.copy(r.p);
    remotes.set(meta.id,r);if(S)S.add(char.g);
    toast(name+' joined 💗');
  }
  function dropRemote(id){
    const r=remotes.get(id);if(!r)return;
    if(S)S.remove(r.char.g);
    remotes.delete(id);
    if(partner===r.char){if(rom.active)romEnd();partner=null;partnerId=null}
    hideIncoming(id);if(pendingAsk&&pendingAsk.to===id)pendingAsk=null;
    toast(r.name+' left');
  }
  function onSync(){
    const st=ch.presenceState(),seen=new Set();
    for(const k in st){
      const m=st[k][0];
      if(m&&m.sb){try{Secret.applyMask(m.sb)}catch(e){console.error('secret sync',e)}}
      if(m&&m.id&&m.id!==me.id){seen.add(m.id);if(!remotes.has(m.id)){addRemote(m);sendPos(true)}}
    }
    for(const id of [...remotes.keys()])if(!seen.has(id))dropRemote(id);
    updCount();
  }
  function updCount(){const el=$('online');if(el)el.textContent='👥 '+(remotes.size+1)+' here'}

  function join(m){
    leave();
    if(!enabled()||!m||!m.id)return;
    mid=m.id;me.name=user&&user.email?user.email.split('@')[0]:'Guest '+me.id.slice(0,3);
    ch=sb.channel('museum:'+mid,{config:{presence:{key:me.id},broadcast:{self:false}}});
    ch.on('presence',{event:'sync'},onSync)
      .on('broadcast',{event:'pos'},({payload:p})=>{
        const r=remotes.get(p.from);if(!r)return;
        r.tx=p.x;r.tz=p.z;r.ry=p.r;r.kneel=!!p.k;
      })
      .on('broadcast',{event:'req'},({payload:p})=>{if(p.to===me.id)onRequest(p)})
      .on('broadcast',{event:'ans'},({payload:p})=>{if(p.to===me.id)onAnswer(p)})
      .on('broadcast',{event:'hold'},({payload:p})=>{if(p.to===me.id)onHold(p)})
      .on('broadcast',{event:'holdans'},({payload:p})=>{if(p.to===me.id)onHoldAns(p)})
      .on('broadcast',{event:'holdend'},({payload:p})=>{if(p.to===me.id&&holdLink&&holdLink.with===p.from){holdLink=null;toast('Your partner let go 🖐')}})
      .on('broadcast',{event:'stop'},({payload:p})=>{if(p.to===me.id&&rom.active&&p.from===partnerId)romCancel(true)})
      .on('broadcast',{event:'sync'},()=>{clearTimeout(syncT);syncT=setTimeout(pullMuseum,400)})
      .on('broadcast',{event:'chat'},({payload:p})=>{const r=remotes.get(p.from);if(!r)return;addChatLine(r.name,p.text);setBub(r.char,'',p.text)})
      .on('broadcast',{event:'typing'},({payload:p})=>{const r=remotes.get(p.from);if(r)setBub(r.char,p.text||'')})
      .on('broadcast',{event:'propend'},({payload:p})=>{if(p.to===me.id)onPropEnd(p)})
      .subscribe(async status=>{
        if(status==='SUBSCRIBED'){
          joined=true;
          await ch.track({id:me.id,g:choice,name:me.name,sb:Secret.mask()});
          sendPos(true);
        }else if(status==='CHANNEL_ERROR'||status==='TIMED_OUT'){
          toast('Multiplayer could not connect. Check Realtime settings.',true);
        }
      });
    updCount();
  }
  function leave(){
    if(ch){try{sb.removeChannel(ch)}catch(e){}}
    ch=null;joined=false;partnerId=null;pendingAsk=null;hideIncoming();
    remotes.forEach(r=>{if(S)S.remove(r.char.g)});remotes.clear();
    if(partner&&enabled())partner=null;
  }
  function reattach(){remotes.forEach(r=>S.add(r.char.g))}

  function sendPos(force){
    if(!joined||!charObj)return;
    const now=performance.now(),r=charObj.g.rotation.y;
    const kk=charObj.kneeling?1:0;
    const moved=Math.hypot(pos.x-lastX,pos.z-lastZ)>.01||Math.abs(r-lastR)>.02||kk!==lastKn;
    if(!force&&!(moved&&now-lastSend>100)&&now-lastSend<1500)return;
    lastSend=now;lastX=pos.x;lastZ=pos.z;lastR=r;lastKn=kk;
    send('pos',{x:+pos.x.toFixed(2),z:+pos.z.toFixed(2),r:+r.toFixed(2),k:kk});
  }

  // called every frame, after romUpdate()
  function tick(dt,t){
    const k=Math.min(1,dt*10);
    remotes.forEach(r=>{tickSay(r.char,dt);if(r.kneel){r.char.kneeling=true;if(!r.char.given)ringInHand(r.char)}else if(r.char.kneeling)kneelStop(r.char);
      const inRom=rom.active&&r.char===partner;
      if(inRom){
        r.p.set(partnerPos.x,0,partnerPos.z);
        r.char.g.position.x=partnerPos.x;r.char.g.position.z=partnerPos.z;
        animChar(r.char,false,t,dt);return;
      }
      const dx=r.tx-r.p.x,dz=r.tz-r.p.z;
      r.p.x+=dx*k;r.p.z+=dz*k;
      const mv=Math.hypot(dx,dz)>.04;
      r.char.g.rotation.y=lerpAng(r.char.g.rotation.y,r.ry,Math.min(1,dt*12));
      r.char.g.position.x=r.p.x;r.char.g.position.z=r.p.z;
      animChar(r.char,mv,t,dt);kneelUpdate(r.char,dt);
    });
    if(!rom.active){
      let best=null,bd=6;
      remotes.forEach(r=>{const d=Math.hypot(r.p.x-pos.x,r.p.z-pos.z);if(d<bd){bd=d;best=r}});
      if(best){partner=best.char;partnerId=best.id;partnerPos.copy(best.p)}else{partner=null;partnerId=null}
    }
    sendPos(false);
  }

  /* ---- kiss / hug: both people must agree ---- */
  const remoteById=id=>remotes.get(id);
  function ask(type){
    if(rom.active||pendingAsk||mode!='museum')return;
    const r=remoteById(partnerId);
    if(!r||!partnerNear())return toast('Walk up to someone first 💕');
    pendingAsk={to:r.id,type};
    send('req',{to:r.id,type,name:me.name});
    toast('Asked '+r.name+' for a '+type+' 💌');
    setTimeout(()=>{if(pendingAsk&&pendingAsk.to===r.id){pendingAsk=null;toast(r.name+' didn’t answer',true)}},12000);
  }
  function onRequest(p){
    const r=remoteById(p.from);if(!r)return;
    if(rom.active||incoming||document.querySelector('.modal.on')){send('ans',{to:p.from,ok:false});return}
    incoming={from:p.from,type:p.type};
    if(p.type=='propose'){r.kneel=true;kneelStart(r.char);$('rreq-t').textContent='💍 '+r.name+' is kneeling to propose. Will you say yes?'}
    else $('rreq-t').textContent=(p.type=='kiss'?'💋 ':'❤️ ')+r.name+' would like a '+p.type;
    $('rreq').style.display='flex';
    clearTimeout(incT);incT=setTimeout(()=>answer(false),12000);
  }
  function hideIncoming(id){
    if(incoming&&(!id||incoming.from===id)){incoming=null;clearTimeout(incT);$('rreq').style.display='none'}
  }
  function answer(ok){
    if(!incoming)return;
    if(incoming.type==='propose'){
      const inc=incoming;hideIncoming();const r=remoteById(inc.from);
      if(r)r.kneel=false;
      if(ok&&r){send('ans',{to:inc.from,ok:true});giveRing(r.char,charObj)}
      else{if(r)kneelStop(r.char);send('ans',{to:inc.from,ok:false})}
      return;
    }
    if(incoming.type==='hold'){
      const inc=incoming;hideIncoming();
      const r=remoteById(inc.from);
      if(ok&&r&&Math.hypot(r.p.x-pos.x,r.p.z-pos.z)<=2.6){holdLink={with:r.id};send('holdans',{to:inc.from,ok:true});toast('Holding hands with '+r.name+' 🤝')}
      else send('holdans',{to:inc.from,ok:false});
      return;
    }
    const inc=incoming;hideIncoming();
    const r=remoteById(inc.from);
    if(ok&&r&&!rom.active&&Math.hypot(r.p.x-pos.x,r.p.z-pos.z)<=2.6){
      partner=r.char;partnerId=r.id;partnerPos.copy(r.p);
      send('ans',{to:inc.from,ok:true});
      romStart(inc.type,true);
    }else{
      send('ans',{to:inc.from,ok:false});
      if(ok)toast('You’re too far apart now',true);
    }
  }
  function onAnswer(p){
    if(!pendingAsk||pendingAsk.to!==p.from)return;
    const a=pendingAsk;pendingAsk=null;
    if(a.type==='propose'){const r=remoteById(p.from);if(p.ok&&r)giveRing(charObj,r.char);else{kneelStop(charObj);if(r)toast(r.name+' said not now 💗')}return}
    const r=remoteById(p.from);
    if(p.ok&&r&&!rom.active&&Math.hypot(r.p.x-pos.x,r.p.z-pos.z)<=2.6){
      partner=r.char;partnerId=r.id;partnerPos.copy(r.p);
      romStart(a.type,true);
    }else if(r)toast(r.name+' said not now 💗');
  }
  function stopped(){if(partnerId)send('stop',{to:partnerId})}

  /* ---- live museum updates: owner adds/removes a photo → everyone sees it ---- */
  /* ---- kneel & propose ---- */
  function propose(){
    if(!enabled()||!joined||rom.active||pendingAsk||mode!='museum'||charObj.kneeling||holdLink)return;
    const r=remoteById(partnerId);
    if(!r||!partnerNear())return toast('Walk up to someone first 💍',true);
    pendingAsk={to:r.id,type:'propose'};
    kneelStart(charObj);
    send('req',{to:r.id,type:'propose',name:me.name});
    toast('Kneeling… asking '+r.name+' 💍');
    setTimeout(()=>{if(pendingAsk&&pendingAsk.type==='propose'&&pendingAsk.to===r.id){propStop();toast(r.name+' didn’t answer',true)}},25000);
  }
  function propStop(){
    if(!pendingAsk||pendingAsk.type!=='propose')return;
    const to=pendingAsk.to;pendingAsk=null;kneelStop(charObj);send('propend',{to});
  }
  function onPropEnd(p){
    const r=remoteById(p.from);if(r){r.kneel=false;kneelStop(r.char)}
    if(incoming&&incoming.type==='propose'&&incoming.from===p.from)hideIncoming(p.from);
  }
  function announceChange(){send('sync',{})}
  function secretChanged(){if(joined&&ch)ch.track({id:me.id,g:choice,name:me.name,sb:Secret.mask()})}
  async function pullMuseum(){
    if(!museum||museum.mine||!sb)return;
    try{
      const {data}=await sb.rpc('get_museum',{mid:museum.id});
      if(data&&data[0]){museum.memories=data[0].data.memories||[];rebuild();toast('The museum was updated ✨')}
    }catch(e){}
  }

  /* ---- hold hands ---- */
  let pendingHold=null;
  function holdAsk(){
    if(holdLink)return toast('You are already holding hands 🤝');
    const r=remoteById(partnerId);
    if(!r||!partnerNear())return toast('Walk up to someone first 🤝',true);
    pendingHold={to:r.id};
    send('hold',{to:r.id,name:me.name});
    toast('Asked '+r.name+' to hold hands 🤝');
    setTimeout(()=>{if(pendingHold&&pendingHold.to===r.id){pendingHold=null;toast(r.name+' didn’t answer',true)}},12000);
  }
  function onHold(p){
    const r=remoteById(p.from);if(!r)return;
    if(rom.active||holdLink||incoming||document.querySelector('.modal.on')){send('holdans',{to:p.from,ok:false});return}
    incoming={from:p.from,type:'hold'};
    $('rreq-t').textContent='🤝 '+r.name+' would like to hold hands';
    $('rreq').style.display='flex';
    clearTimeout(incT);incT=setTimeout(()=>answer(false),12000);
  }
  function onHoldAns(p){
    if(!pendingHold||pendingHold.to!==p.from)return;
    pendingHold=null;
    const r=remoteById(p.from);
    if(p.ok&&r){holdLink={with:r.id};toast('Holding hands with '+r.name+' 🤝')}
    else if(r)toast(r.name+' said not now 💗');
  }
  function letGo(){
    if(!holdLink)return;
    send('holdend',{to:holdLink.with});
    holdLink=null;toast('You let go 🖐');
  }

  return{secretChanged,groups:()=>[...remotes.values()].map(r=>r.char.g),remote:id=>remotes.get(id),propose,propStop,say:t=>send('chat',{text:t,name:me.name}),typing:t=>send('typing',{text:t}),get on(){return enabled()},enabled,join,leave,reattach,tick,ask,answer,stopped,announceChange,holdAsk,letGo,get count(){return remotes.size+1}};
})();
