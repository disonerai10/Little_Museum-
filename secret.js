/* secret.js: hidden puzzle. Press the four glowing wall buttons with E (or the Press button on mobile).
   When all four are pressed, a staircase in the back-right corner opens and leads down to a basement.
   Shared with other players in the same museum via multiplayer presence.

   Hook-up (in script.js):
     1. After the museum is built:   Secret.build(S, {halfW: w/2, halfD: d/2, floor: floorMesh});
     2. Every frame:                 const ty = Secret.update(pos.x, pos.z, dt); if(ty!==null) yaw = ty;
     3. Where the height is set:     pos.y = Secret.groundAt(pos.x, pos.z, pos.y);
     4. In the E-key handler:        if (Secret.press(pos.x, pos.z)) {}
     5. Mobile button (see index.html) calls Secret.press(pos.x, pos.z) on tap.
   Needs globals: THREE, toast(). Optional: MP. */
const Secret=(()=>{
  const C={pillarH:3.2,stairW:2.2,steps:8,riser:.4,tread:.5,basementDepth:3.2,btnH:1.4,btnR:.28,reach:2.2};
  let root=null,halfW=6,halfD=6,buttons=[],opened=false,wasInside=false;
  let stairs=null,basement=null,hatch=null,sign=null,signT=0,roomFloor=null,holeFloor=null;

  const stairLen=()=>C.steps*C.tread;

  // Stair opening in the back-right corner. z0 is at the back wall (deepest), z1 is the room-side entry.
  function stairRect(){
    const x1=halfW-1.7,x0=x1-C.stairW,z0=-halfD+.5;
    return {x0,x1,z0,z1:z0+stairLen()};
  }

  function makeSignMaterial(text){
    const c=document.createElement('canvas');c.width=512;c.height=128;
    const g=c.getContext('2d');
    g.fillStyle='rgba(255,250,247,.95)';g.beginPath();g.roundRect(8,8,496,112,30);g.fill();
    g.font='600 40px Quicksand, sans-serif';g.textAlign='center';g.textBaseline='middle';
    g.fillStyle='#d9668f';g.fillText(text,256,64,480);
    return new THREE.SpriteMaterial({map:new THREE.CanvasTexture(c),transparent:true,depthWrite:false});
  }
  function showSign(text,x,z,ms=2600){
    if(!sign)return;
    if(sign.material.map)sign.material.map.dispose();
    sign.material=makeSignMaterial(text);
    sign.position.set(x,C.pillarH*.8,z);sign.visible=true;signT=ms/1000;
  }

  function build(scene,size){
    if(root)scene.remove(root);
    halfW=size.halfW;halfD=size.halfD;opened=false;buttons=[];wasInside=false;
    roomFloor=size.floor||null;holeFloor=null;
    root=new THREE.Group();scene.add(root);

    const stone=new THREE.MeshLambertMaterial({color:0xeadbe3});
    const pillarGeo=new THREE.CylinderGeometry(.35,.4,C.pillarH,12);
    const btnGeo=new THREE.SphereGeometry(C.btnR,16,12);

    [[-1,-1],[1,-1],[1,1],[-1,1]].forEach(([sx,sz])=>{
      const pillar=new THREE.Mesh(pillarGeo,stone);
      pillar.position.set(sx*(halfW-1.2),C.pillarH/2,sz*(halfD-1.2));root.add(pillar);

      const isStairCorner=sx===1&&sz===-1;
      const bx=isStairCorner?halfW-1.2:sx*(halfW-1.9);
      const bz=isStairCorner?-halfD+2.1:sz*(halfD-1.9);
      const mat=new THREE.MeshBasicMaterial({color:0xff7fb0});
      const mesh=new THREE.Mesh(btnGeo,mat);
      mesh.position.set(bx,C.btnH,bz);root.add(mesh);
      buttons.push({x:bx,z:bz,mesh,mat,done:false});
    });

    // Staircase: hidden until solved. Step 0 is at the room-side entry, the last step is at the back wall.
    const R=stairRect(),cx=(R.x0+R.x1)/2;
    stairs=new THREE.Group();stairs.visible=false;root.add(stairs);
    const slabGeo=new THREE.BoxGeometry(C.stairW,.1,C.tread);
    const slabMat=new THREE.MeshLambertMaterial({color:0xb08a6a});
    for(let k=0;k<C.steps;k++){
      const slab=new THREE.Mesh(slabGeo,slabMat);
      slab.position.set(cx,-(k+1)*C.riser,R.z1-(k+.5)*C.tread);
      stairs.add(slab);
    }

    // Basement: same footprint as the room, lit warmly, hidden until open.
    basement=new THREE.Group();basement.visible=false;root.add(basement);
    const bFloor=new THREE.Mesh(new THREE.PlaneGeometry(halfW*2,halfD*2),
      new THREE.MeshLambertMaterial({color:0x8a6a55,side:THREE.DoubleSide}));
    bFloor.rotation.x=-Math.PI/2;bFloor.position.y=-C.basementDepth;basement.add(bFloor);
    for(const [x,z] of [[-.5,-.5],[.5,-.5],[-.5,.5],[.5,.5]]){
      const pl=new THREE.PointLight(0xffe2b0,1.1,halfW*1.4);
      pl.position.set(x*halfW,-C.basementDepth+2.5,z*halfD);basement.add(pl);
    }

    // Hatch: a slightly darker patch over the stair spot until solved.
    hatch=new THREE.Mesh(new THREE.PlaneGeometry(R.x1-R.x0,stairLen()),
      new THREE.MeshLambertMaterial({color:0x9c7048}));
    hatch.rotation.x=-Math.PI/2;hatch.position.set(cx,.03,(R.z0+R.z1)/2);root.add(hatch);

    sign=new THREE.Sprite(makeSignMaterial(''));
    sign.scale.set(2.4,.6,1);sign.visible=false;root.add(sign);
  }

  // Swap the solid room floor for one with a hole where the stairs go down.
  function cutFloor(){
    if(!roomFloor||!root||holeFloor)return;
    roomFloor.visible=false;
    const R=stairRect();
    // ShapeGeometry is laid out in XY and rotated flat, so shape-y maps to -z.
    const shape=new THREE.Shape();
    shape.moveTo(-halfW,halfD);shape.lineTo(halfW,halfD);shape.lineTo(halfW,-halfD);shape.lineTo(-halfW,-halfD);shape.lineTo(-halfW,halfD);
    const hole=new THREE.Path();
    hole.moveTo(R.x0,-R.z0);hole.lineTo(R.x1,-R.z0);hole.lineTo(R.x1,-R.z1);hole.lineTo(R.x0,-R.z1);hole.lineTo(R.x0,-R.z0);
    shape.holes.push(hole);
    const mat=roomFloor.material.clone();mat.side=THREE.DoubleSide;
    holeFloor=new THREE.Mesh(new THREE.ShapeGeometry(shape),mat);
    holeFloor.rotation.x=-Math.PI/2;holeFloor.position.y=0;
    root.add(holeFloor);
  }

  function open(){
    if(opened)return;
    opened=true;
    if(hatch)hatch.visible=false;
    cutFloor();
    if(stairs)stairs.visible=true;
    if(basement)basement.visible=true;
    const R=stairRect();
    toast('The floor is opening... a staircase appeared 🕯️');
    showSign('A hidden way down ✨',(R.x0+R.x1)/2,(R.z0+R.z1)/2,4000);
  }

  // Nearest unpressed button within reach, or null.
  function nearest(x,z){
    let best=null,bd=C.reach;
    buttons.forEach(b=>{
      if(b.done)return;
      const d=Math.hypot(x-b.x,z-b.z);
      if(d<bd){bd=d;best=b}
    });
    return best;
  }
  function nearButton(x,z){return !opened&&!!nearest(x,z)}

  // Call on E or the mobile Press button. Returns true if a button was pressed.
  function press(x,z){
    if(opened)return false;
    const best=nearest(x,z);
    if(!best)return false;
    best.done=true;best.mat.color.set(0xffffff);
    const n=buttons.filter(b=>b.done).length;
    showSign(`${n} of 4 ✨`,best.x,best.z);
    toast(`Button ${n} of 4 pressed 💗`);
    if(typeof MP!=='undefined'&&MP.secretChanged)MP.secretChanged();
    if(n===4)open();
    return true;
  }

  // Bitmask of pressed buttons, shared through multiplayer presence.
  function mask(){return buttons.reduce((m,b,i)=>m|(b.done?1<<i:0),0)}

  // Apply buttons pressed by other players. Opens the room once all four are pressed.
  function applyMask(m){
    if(!m||!buttons.length)return;
    buttons.forEach((b,i)=>{
      if(((m>>i)&1)&&!b.done){b.done=true;b.mat.color.set(0xffffff)}
    });
    if(buttons.every(b=>b.done))open();
  }

  // Called every frame. Returns a yaw to turn the camera to when the player walks into the room, otherwise null.
  function update(x,z,dt){
    if(signT>0){signT-=dt;if(signT<=0&&sign)sign.visible=false}
    const inside=Math.abs(x)<halfW&&Math.abs(z)<halfD;
    let yaw=null;
    if(inside&&!wasInside)yaw=Math.atan2(x,z); // face the centre of the room
    wasInside=inside;
    return yaw;
  }

  function inStairs(x,z){
    const R=stairRect();
    return x>R.x0&&x<R.x1&&z>R.z0&&z<R.z1;
  }

  // Ground height. Pass the current y so the player keeps the right level underground.
  // On the stairs: step height. Stepping off the room end of the stairs: back up onto the floor.
  // Beside the stairs (still under the floor): follow the stair height.
  // Down in the basement: stay at basement depth until you walk back onto the stairs.
  function groundAt(x,z,y=0){
    if(!opened)return 0;
    const R=stairRect();
    const stepH=zz=>-(Math.max(0,Math.min(C.steps-1,Math.floor((R.z1-zz)/C.tread)))+1)*C.riser;
    if(inStairs(x,z))return stepH(z);
    if(!(Math.abs(x)<halfW&&Math.abs(z)<halfD))return 0;
    const inBasement=y<=-C.basementDepth+.5;
    if(inBasement)return -C.basementDepth;
    if(y<-.3){
      if(z>=R.z0&&z<=R.z1)return stepH(z);
      return z>R.z1?0:-C.basementDepth;
    }
    return 0;
  }

  function maxZ(){return halfD-.8}

  return{build,update,press,nearButton,groundAt,mask,applyMask,maxZ,holeRect:stairRect,isUnder:y=>y<-.3,owns:o=>o===root,get opened(){return opened}};
})();
