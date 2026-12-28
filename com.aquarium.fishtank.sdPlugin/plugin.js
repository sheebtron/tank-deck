'use strict';
// One simulation per device. Coordinates are measured in key widths/heights.
const tanks = new Map(), keys = new Map(), pendingStorePresses = new Map(), lastImages = new Map();
const fs = require('node:fs'), path = require('node:path');
let socket, settingsReady = false, persisted = { devices: {} };
const species = [
  {name:'GOLD', color:'#ffae62'}, {name:'AQUA', color:'#65d4d0'},
  {name:'SUNNY', color:'#ffd76a'}, {name:'CORAL', color:'#ef7c82'},
  {name:'VIOLET', color:'#b7a5f5'}, {name:'LIME', color:'#a9e58a'},
  {name:'PEARL', color:'#ffca9e'},
  {name:'ORANGE NEMO', color:'#f48055', sprite:'orange_galaxy_nemo_blue_ring'},
  {name:'TOKYO', color:'#a64555', sprite:'tokyo_blue_ring'},
  {name:'RED KOI', color:'#e8687d', sprite:'red_galaxy_koi_blue_ring'},
  {name:'NEMO KOI', color:'#fda45a', sprite:'galaxy_nemo_koi_blue_ring'},
  {name:'BRISTLENOSE', color:'#9b7e5c', pleco:true, plecoSprite:'Bristlenose-Pleco'},
  {name:'SMOOTH PLECO', color:'#ab8c87', pleco:true, plecoSprite:'Smooth-Snout-Pleco'}
];
const freshwaterCatalog=JSON.parse(fs.readFileSync(path.join(__dirname,'images','freshwater','sprites.json'),'utf8'));
for(const fish of freshwaterCatalog.fish) species.push({name:fish.name.toUpperCase(),color:'#71c8ce',sprite:fish.id,spriteFolder:'freshwater'});
for(const folder of ['reef','deepsea','marine']) {
  const catalog=JSON.parse(fs.readFileSync(path.join(__dirname,'images',folder,'sprites.json'),'utf8'));
  for(const fish of catalog.fish) species.push({name:fish.name.toUpperCase(),color:'#71c8ce',sprite:fish.id,spriteFolder:folder,pulse:fish.animation==='pulse',movement:fish.animation});
}
const sharkCatalog=JSON.parse(fs.readFileSync(path.join(__dirname,'images','sharks','sprites.json'),'utf8'));
for(const shark of sharkCatalog.species) species.push({name:shark.name.toUpperCase(),spriteFolder:'sharks',shark:true,predator:!!shark.eat,sharkId:shark.id,sharkData:shark});
const dolphinCatalog=JSON.parse(fs.readFileSync(path.join(__dirname,'images','dolphin','sprites.json'),'utf8'));
const dolphinSizeMultiplier=.85*sharkCatalog.species.find(s=>s.id==='great_white').swim.width/dolphinCatalog.frameWidth;
species.push({name:'DOLPHIN',spriteFolder:'dolphin',dolphin:true});
const turtleCatalog=JSON.parse(fs.readFileSync(path.join(__dirname,'images','turtles','sprites.json'),'utf8'));
for(const turtle of turtleCatalog.species) species.push({name:turtle.name.toUpperCase(),spriteFolder:'turtles',turtle:true,turtleId:turtle.id,turtleData:turtle});
const readFrame=(folder,name)=>'data:image/png;base64,'+fs.readFileSync(path.join(__dirname,'images',folder,name)).toString('base64');
const sharkFrames=new Map(sharkCatalog.species.map(s=>[s.id,{swim:Array.from({length:s.swim.frames},(_,i)=>readFrame('sharks',`${s.id}-swim-${i}.png`)),eat:s.eat?Array.from({length:s.eat.frames},(_,i)=>readFrame('sharks',`${s.id}-eat-${i}.png`)):[]} ]));
const dolphinFrames=Object.fromEntries(Object.entries(dolphinCatalog.actions).map(([name,clip])=>[name,Array.from({length:clip.frames},(_,i)=>readFrame('dolphin',`${name}-${i}.png`))]));
const dolphinFocusFrames=Object.fromEntries(Object.entries(dolphinCatalog.actions).map(([name,clip])=>[name,Array.from({length:clip.frames},(_,i)=>readFrame('dolphin-focus',`${name}-${i}.png`))]));
const turtleFrames=new Map(turtleCatalog.species.map(t=>[t.id,Array.from({length:t.swim.frames},(_,i)=>readFrame('turtles',`${t.id}-swim-${i}.png`))]));
const spriteFrames = new Map(species.filter(s=>s.sprite).map(s=>[s.sprite, Array.from({length:6},(_,i)=>'data:image/png;base64,'+fs.readFileSync(path.join(__dirname,'images',s.spriteFolder||'bettas',`${s.sprite}-${i}.png`)).toString('base64'))]));
const glassSnailFrames = new Map(species.filter(s=>s.spriteFolder==='marine'&&s.sprite.endsWith('_snail')).map(s=>[s.sprite,Array.from({length:4},(_,i)=>'data:image/png;base64,'+fs.readFileSync(path.join(__dirname,'images','glass-snails',`${s.sprite}-${i}.png`)).toString('base64'))]));
const plecoFrames = new Map(species.filter(s=>s.plecoSprite).map(s=>[s.plecoSprite,Array.from({length:4},(_,i)=>'data:image/png;base64,'+fs.readFileSync(path.join(__dirname,'images','plecos',`${s.plecoSprite}-${i}.png`)).toString('base64'))]));
const plecoSequence=[0,0,1,2,3,2,1,0,0,1,2,3,2,1,0,0];
const storeIds = Array.from({length:species.length-7},(_,i)=>i+7);
const backgrounds=[{name:'OCEAN',top:'#087e97',bottom:'#06354f'},{name:'LAGOON',top:'#42a88e',bottom:'#0b504d',scene:'plants'},{name:'SUNSET',top:'#d68070',bottom:'#49385d',scene:'sunsetCoral'},{name:'SAND',top:'#83b9b1',bottom:'#a98958'},{name:'MIDNIGHT',top:'#304879',bottom:'#101b3f'},{name:'DEEP OCEAN',top:'#000000',bottom:'#000000'},{name:'DAY REEF',top:'#43c2d0',bottom:'#146484',scene:'dayCoral'}];
const defaults = () => [7,8,9,10];
function freshFish(t, id) { const sp=species[id]; return {id,x:Math.random()*t.w,y:.35+Math.random()*Math.max(.1,t.h-.7),dir:Math.random()<.5?1:-1,speed:.24+Math.random()*.35,phase:Math.random()*6.28,scale:.55+Math.random()*.4,color:sp.color,fear:0}; }
function stateFor(device) {
  if (!persisted.devices[device]) persisted.devices[device] = {active:0, slots:[defaults(),[],[],[]], backgrounds:[0,0,0,0], eggs:[[],[],[],[]], babies:[[],[],[],[]], dirt:Array.from({length:4},()=>({level:0,updated:Date.now(),cells:{}}))};
  return persisted.devices[device];
}
// Four fish reach a fully dirty tank in one hour. Every saved tank ages independently.
function advanceDirt(state, now=Date.now()) {
  for(let i=0;i<4;i++) { const d=state.dirt[i], elapsed=Math.max(0,now-d.updated), increase=elapsed*state.slots[i].length/(4*3600000); d.level=Math.min(1,d.level+increase); for(const cell of Object.keys(d.cells)) d.cells[cell]=Math.min(1,d.cells[cell]+increase); d.updated=now; }
}
function cellId(row,col) {return `${row},${col}`;}
function ensureCell(d,row,col) {const id=cellId(row,col); if(!(id in d.cells)) d.cells[id]=d.level; return id;}
function tankDirt(t,state) {const d=state.dirt[state.active], water=waterKeys(t.device); if(!water.length)return d.level; return water.reduce((sum,k)=>sum+d.cells[ensureCell(d,k.row,k.col)],0)/water.length;}
function applySlot(device) { const t=tanks.get(device); if (!t) return; const state=stateFor(device); t.fish=state.slots[state.active].map(id=>freshFish(t,id)); const used=new Set();for(const baby of state.babies[state.active])for(let i=t.fish.length-1;i>=0;i--)if(!used.has(i)&&t.fish[i].id===baby.species){used.add(i);t.fish[i].babyStarted=baby.bornAt;t.fish[i].babyId=baby.id;t.fish[i].adultScale=t.fish[i].scale;t.fish[i].scale=.3;break;} t.pellets=[]; t.scareUntil=0; t.breeding=null; t.nextBreedAt=Date.now()+20000; }
function changeFishCount(device,id,remove,now=Date.now()) {
  const t=tanks.get(device), state=stateFor(device), slot=state.slots[state.active], count=slot.filter(f=>f===id).length;
  if(remove) {if(!count)return; for(let i=slot.length-1;i>=0;i--)if(slot[i]===id)slot.splice(i,1);state.babies[state.active]=state.babies[state.active].filter(b=>b.species!==id);}
  else if(count>=10 || slot.length>=15) {t.storeNotice={id,text:count>=10?'MAX 10':'TANK FULL',until:now+1700};return;}
  else slot.push(id);
  t.storeNotice=null; applySlot(device); save();
}
function save() { if(settingsReady && socket?.readyState===1) socket.send(JSON.stringify({event:'setGlobalSettings',context:args['-pluginUUID'],payload:persisted})); }
function waterKeys(device) { return [...keys.values()].filter(k=>k.device===device && k.kind==='water').sort((a,b)=>a.row-b.row || a.col-b.col); }
function menuIndex(key) { return waterKeys(key.device).indexOf(key); }
const categories=[{id:'fresh',label:'FRESH'},{id:'reef',label:'SALT'},{id:'deepsea',label:'DEEP SEA'}];
function storeUsesLeftColumn(t) {const all=[...keys.values()].filter(k=>k.device===t.device); return t.w>=3&&t.h>=3&&categories.every((_,row)=>all.some(k=>k.col===0&&k.row===row&&k.kind==='water'))&&all.some(k=>k.kind==='clean')&&all.some(k=>k.kind==='tanks');}
function storeWaterKeys(t) {return waterKeys(t.device).filter(k=>!storeUsesLeftColumn(t)||!(k.col===0&&k.row<3));}
function storeLayout(t) {const right=storeUsesLeftColumn(t),count=(right?storeWaterKeys(t):waterKeys(t.device)).length, controls=[...keys.values()].filter(k=>k.device===t.device), controlArrows=controls.some(k=>k.kind==='clean')&&controls.some(k=>k.kind==='tanks'), categoryKeys=!right&&t.storeSection==='fish' && controlArrows && count>=4?3:0, categorized=right||categoryKeys>0, ids=categorized?storeIds.filter(id=>t.storeCategory==='fresh'?!species[id].spriteFolder||species[id].spriteFolder==='bettas'||species[id].spriteFolder==='freshwater':t.storeCategory==='reef'?['reef','marine','sharks','dolphin','turtles'].includes(species[id].spriteFolder):species[id].spriteFolder===t.storeCategory):storeIds, itemCount=t.storeSection==='background'?backgrounds.length:ids.length, available=count-categoryKeys, paged=!controlArrows && available>=3 && itemCount>available, pageSize=paged?available-2:available, pages=pageSize?Math.ceil(itemCount/pageSize):1; t.storePage=((t.storePage||0)%pages+pages)%pages; return {count,paged,pageSize,pages,controlArrows,categoryKeys,ids,right};}
function waterCells(t) { return waterKeys(t.device).map(k=>({x:k.col+.5,y:k.row+.5})); }
function nearestCell(cells,x,y) { return cells.reduce((best,c)=>!best || Math.hypot(c.x-x,c.y-y)<Math.hypot(best.x-x,best.y-y)?c:best,null); }
function plecoPath(t,fish) {
  const cells=waterCells(t), start=nearestCell(cells,fish.x,fish.y); if(!start) return [];
  const id=c=>`${c.x},${c.y}`, paths=new Map([[id(start),[start]]]), queue=[start];
  const has=(x,y)=>cells.some(c=>c.x===x && c.y===y);
  for(let i=0;i<queue.length;i++) for(const next of [...cells].sort(()=>Math.random()-.5)) {
    const dx=Math.abs(next.x-queue[i].x),dy=Math.abs(next.y-queue[i].y);
    if(dx>1 || dy>1 || dx+dy===0 || paths.has(id(next))) continue;
    // A diagonal is safe only when both bordering keys also show aquarium water.
    if(dx===1 && dy===1 && (!has(next.x,queue[i].y)||!has(queue[i].x,next.y))) continue;
    paths.set(id(next),[...paths.get(id(queue[i])),next]); queue.push(next);
  }
  const candidates=queue.filter(c=>id(c)!==id(start));
  if(!candidates.length) return [start];
  if(!fish.visited) fish.visited=[id(start)];
  let unused=candidates.filter(c=>!fish.visited.includes(id(c)));
  if(!unused.length) { fish.visited=[id(start)]; unused=candidates; }
  const nearby=unused.filter(c=>paths.get(id(c)).length===2);
  const distant=unused.filter(c=>paths.get(id(c)).length>2);
  const pool=nearby.length && distant.length ? (Math.random()<.5?nearby:distant) : unused;
  const target=pool[Math.floor(Math.random()*pool.length)];
  fish.visited.push(id(target));
  return paths.get(id(target));
}
function isSharkPrey(f) {const sp=species[f.id];return !!sp&&!sp.shark&&!sp.dolphin&&!sp.turtle&&!sp.pulse&&!(sp.spriteFolder==='marine'&&sp.movement!=='hover');}
function consumeFish(t,prey) {const state=stateFor(t.device),slot=state.slots[state.active],index=t.fish.indexOf(prey);if(index<0||slot[index]!==prey.id)return false;t.fish.splice(index,1);slot.splice(index,1);if(prey.babyId)state.babies[state.active]=state.babies[state.active].filter(b=>b.id!==prey.babyId);if(t.breeding?.parents.includes(prey)){t.breeding=null;t.nextBreedAt=Date.now()+20000;}save();return true;}
function clipFrame(durations,elapsed) {let left=Math.max(0,elapsed);for(let i=0;i<durations.length;i++){if(left<durations[i])return i;left-=durations[i];}return durations.length-1;}
function dolphinFrame(f,now) {if(!f.glance)return {action:'swim',index:Math.floor(now/120)%dolphinFrames.swim.length};let elapsed=now-f.glance.started;for(const action of ['turn_to_glass',f.glance.heart?'heart_bubble':'bubble','turn_away']){const duration=dolphinCatalog.actions[action].frameDurationsMs.reduce((a,b)=>a+b,0);if(elapsed<duration)return {action,index:clipFrame(dolphinCatalog.actions[action].frameDurationsMs,elapsed)};elapsed-=duration;}return {action:'swim',index:Math.floor(now/120)%dolphinFrames.swim.length};}
const args = {}; for (let i=2; i<process.argv.length; i+=2) args[process.argv[i]] = process.argv[i+1];
let info = {}; try { info = JSON.parse(args['-info'] || '{}'); } catch {}
const sizes = new Map((info.devices || []).map(d => [d.id, d.size]));
function tankFor(device) {
  if (!tanks.has(device)) {
    const size = sizes.get(device) || {columns:5, rows:3};
    const t = {device,w:size.columns, h:size.rows, feeding:false, pellets:[], fish:[], scareUntil:0, scrubs:{}, presses:{}, storePage:0, storeSection:'fish', storeCategory:'fresh', breeding:null, nextBreedAt:Date.now()+20000, last:Date.now()};
    t.mode='tank';
    tanks.set(device,t);
    applySlot(device);
  }
  return tanks.get(device);
}
function update(t, dt, now) {
  const state=stateFor(t.device), currentSlot=state.slots[state.active], reef=['sunsetCoral','dayCoral'].includes(backgrounds[state.backgrounds[state.active]]?.scene);
  const eligible=t.mode==='tank' && reef && now>=t.scareUntil && state.eggs[state.active].length===0 && currentSlot.length<15;
  if(!eligible){if(t.breeding)t.breeding=null;t.nextBreedAt=now+20000;}
  else if(!t.breeding && now>=t.nextBreedAt){
    const clowns=t.fish.filter(f=>f.babyStarted===undefined && ['ocellaris_clownfish','black_ocellaris'].includes(species[f.id]?.sprite) && currentSlot.filter(id=>id===f.id).length<10);
    if(clowns.length>=2)t.breeding={started:now,parents:clowns.slice(0,2),offspring:clowns[0].id}; else t.nextBreedAt=now+10000;
  }
  if(t.breeding && (!t.breeding.parents.every(f=>t.fish.includes(f)) || currentSlot.filter(id=>id===t.breeding.offspring).length>=10)) {t.breeding=null;t.nextBreedAt=now+20000;}
  if(t.breeding && now-t.breeding.started>=9000){const roll=Math.random()*101, count=roll<90?1:roll<98?2:4;state.eggs[state.active].push({species:t.breeding.offspring,hatchAt:now+30000,count});t.breeding=null;t.nextBreedAt=now+30000;save();}
  for (const p of t.pellets) p.y += .38*dt;
  for (const f of [...t.fish]) {
    if(!t.fish.includes(f))continue;
    f.phase += dt*(2+f.speed*3);
    if(f.babyStarted!==undefined) {const age=Math.max(0,Math.min(1,(now-f.babyStarted)/600000));f.scale=.3+(f.adultScale-.3)*age;if(age===1)delete f.babyStarted;}
    if (species[f.id]?.pleco) {
      const cells=waterCells(t);
      if(!cells.length) continue;
      if (f.move) {
        if(f.move.path.some(p=>!cells.some(c=>c.x===p.x&&c.y===p.y))) { f.move=null; const cell=nearestCell(cells,f.x,f.y); f.x=cell.x; f.y=cell.y; continue; }
        const progress=Math.max(0,Math.min(1,(now-f.move.started)/f.move.duration));
        const segmentProgress=progress*(f.move.path.length-1), segment=Math.min(f.move.path.length-2,Math.floor(segmentProgress));
        const from=f.move.path[segment], to=f.move.path[segment+1], p=Math.min(1,segmentProgress-segment);
        f.x=from.x+(to.x-from.x)*p; f.y=from.y+(to.y-from.y)*p; f.dir=to.x===from.x?f.dir:(to.x>from.x?1:-1);
        if (progress===1) f.move=null;
      } else {const cell=nearestCell(cells,f.x,f.y); f.x=cell.x; f.y=cell.y;
        if(t.mode==='tank' || t.mode==='clean') { const state=stateFor(t.device), d=state.dirt[state.active], id=ensureCell(d,Math.floor(f.y),Math.floor(f.x)); d.cells[id]=Math.max(0,d.cells[id]-dt/50); }
      }
      continue;
    }
    if(species[f.id]?.dolphin && now>=t.scareUntil && (t.mode==='tank'||t.mode==='clean')) {
      if(f.dolphinBiteStarted!==undefined){if(now-f.dolphinBiteStarted<600)continue;delete f.dolphinBiteStarted;}
      if(f.glance){const cellStillVisible=waterKeys(t.device).some(k=>k.col===f.glance.column&&k.row===f.glance.row),elapsed=now-f.glance.started,total=['turn_to_glass',f.glance.heart?'heart_bubble':'bubble','turn_away'].reduce((sum,name)=>sum+dolphinCatalog.actions[name].frameDurationsMs.reduce((a,b)=>a+b,0),0);if(cellStillVisible&&elapsed<total)continue;f.glance=null;f.dir*=-1;f.nextGlanceAt=now+12000+Math.random()*13000;}
      if(f.nextGlanceAt===undefined)f.nextGlanceAt=now+12000+Math.random()*13000;
      if(now>=f.nextGlanceAt && !f.glanceApproach){const reserved=t.fish.filter(other=>other!==f&&species[other.id]?.dolphin).map(other=>other.glance?{x:other.glance.column+.5,y:other.glance.row+.5}:other.glanceApproach).filter(Boolean),available=waterCells(t).filter(cell=>!reserved.some(r=>r.x===cell.x&&r.y===cell.y)),cell=nearestCell(available,f.x,f.y);if(cell)f.glanceApproach=cell;else f.nextGlanceAt=now+5000;}
      if(f.glanceApproach){const cells=waterCells(t),target=f.glanceApproach;if(!cells.some(c=>c.x===target.x&&c.y===target.y)){f.glanceApproach=null;f.nextGlanceAt=now+5000;continue;}const dx=target.x-f.x,dy=target.y-f.y,d=Math.hypot(dx,dy);if(d<=.03){f.x=target.x;f.y=target.y;f.glance={started:now,heart:Math.random()<.05,row:Math.floor(target.y),column:Math.floor(target.x)};f.glanceApproach=null;}else {const step=Math.min(d,dt*.8);f.x+=dx/d*step;f.y+=dy/d*step;if(Math.abs(dx)>.02)f.dir=dx>0?1:-1;}continue;}
    }
    if((species[f.id]?.predator||species[f.id]?.dolphin||species[f.id]?.turtle) && now>=t.scareUntil && (t.mode==='tank'||t.mode==='clean')) {
      const duration=sharkCatalog.eatFrameMs.reduce((a,b)=>a+b,0);
      if(f.eatStarted!==undefined){if(now-f.eatStarted<duration)continue;delete f.eatStarted;}
      if(f.turtleBiteStarted!==undefined){if(now-f.turtleBiteStarted<600)continue;delete f.turtleBiteStarted;}
      // Count a fish once per pass, not once per animation frame. Hysteresis
      // requires it to leave the area before it can count as another pass.
      if(!f.preyNearby)f.preyNearby=new Set();
      for(const p of f.preyNearby)if(!t.fish.includes(p)||Math.hypot(p.x-f.x,p.y-f.y)>1.55)f.preyNearby.delete(p);
      if(f.huntTarget&&(!t.fish.includes(f.huntTarget)||Math.hypot(f.huntTarget.x-f.x,f.huntTarget.y-f.y)>3))f.huntTarget=null;
      if(!f.huntTarget)for(const p of t.fish){const eligible=species[f.id]?.turtle?!!species[p.id]?.pulse:isSharkPrey(p);if(p===f||!eligible||f.preyNearby.has(p)||Math.hypot(p.x-f.x,p.y-f.y)>=1.25)continue;f.preyNearby.add(p);f.preyPasses=(f.preyPasses||0)+1;if(f.preyPasses>=(species[f.id]?.dolphin?10:4)){f.preyPasses=0;f.huntTarget=p;break;}}
      if(f.huntTarget){const dx=f.huntTarget.x-f.x,dy=f.huntTarget.y-f.y,d=Math.hypot(dx,dy);if(Math.abs(dx)>.01)f.dir=dx>0?1:-1;
        if(d<.38){if(consumeFish(t,f.huntTarget)){if(species[f.id]?.dolphin)f.dolphinBiteStarted=now;else if(species[f.id]?.turtle)f.turtleBiteStarted=now;else f.eatStarted=now;}f.huntTarget=null;continue;}
        f.x+=dx/d*Math.min(d,dt*.85);f.y+=dy/d*Math.min(d,dt*.85);continue;}
    }
    if(species[f.id]?.spriteFolder==='marine' && species[f.id]?.sprite?.endsWith('_snail') && now>=t.scareUntil) {
      // Marine snails crawl across aquarium keys and slowly clean the glass underneath.
      const cells=waterCells(t);if(!cells.length)continue;
      if(f.snailMove && f.snailMove.path.some(p=>!cells.some(c=>c.x===p.x&&c.y===p.y)))f.snailMove=null;
      if(!f.snailMove){const cell=nearestCell(cells,f.x,f.y);f.x=cell.x;f.y=cell.y;if(f.snailNextMoveAt===undefined)f.snailNextMoveAt=now+8000+Math.random()*4000;
        if(now>=f.snailNextMoveAt){const path=plecoPath(t,f);if(path.length>1)f.snailMove={started:now,path,duration:(path.length-1)*9000};else f.snailNextMoveAt=now+10000;}}
      if(f.snailMove){const move=f.snailMove,progress=Math.max(0,Math.min(1,(now-move.started)/move.duration)),along=progress*(move.path.length-1),segment=Math.min(move.path.length-2,Math.floor(along)),from=move.path[segment],to=move.path[segment+1],part=Math.min(1,along-segment);f.x=from.x+(to.x-from.x)*part;f.y=from.y+(to.y-from.y)*part;f.snailAngle=Math.atan2(to.y-from.y,to.x-from.x)*180/Math.PI+90;if(to.x!==from.x)f.dir=to.x>from.x?1:-1;if(progress===1){f.snailMove=null;f.snailNextMoveAt=now+8000+Math.random()*4000;}}
      if(t.mode==='tank'||t.mode==='clean'){const dirt=state.dirt[state.active],id=ensureCell(dirt,Math.floor(f.y),Math.floor(f.x));dirt.cells[id]=Math.max(0,dirt.cells[id]-dt/90);}f.fear=0;continue;
    }
    if(species[f.id]?.movement==='crawl' && now>=t.scareUntil) {
      // The sea bunny crawls along the bottom.
      f.x+=f.dir*(.055+f.speed*.08)*dt;f.y+=Math.max(-.16*dt,Math.min(.16*dt,(t.h-.42)-f.y));
      if(f.x<.3){f.x=.3;f.dir=1;}if(f.x>t.w-.3){f.x=t.w-.3;f.dir=-1;}f.fear=0;continue;
    }
    if((species[f.id]?.pulse||species[f.id]?.movement==='hover') && now>=t.scareUntil) {
      // Jellies and seahorses drift gently between points.
      if(!f.driftTarget || f.fear || Math.hypot(f.driftTarget.x-f.x,f.driftTarget.y-f.y)<.2) {
        f.driftTarget={x:.35+Math.random()*Math.max(0,t.w-.7),y:.35+Math.random()*Math.max(0,t.h-.7)}; f.fear=0;
      }
      const dx=f.driftTarget.x-f.x,dy=f.driftTarget.y-f.y,d=Math.hypot(dx,dy)||1, speed=(.18+f.speed*.25)*(species[f.id]?.movement==='hover'?.55:1);
      const blend=1-Math.exp(-dt*1.5); f.driftVx=(f.driftVx||0)+(dx/d*speed-(f.driftVx||0))*blend; f.driftVy=(f.driftVy||0)+(dy/d*speed-(f.driftVy||0))*blend;
      f.x+=f.driftVx*dt; f.y+=f.driftVy*dt;
      f.x=Math.max(.35,Math.min(t.w-.35,f.x)); f.y=Math.max(.35,Math.min(t.h-.35,f.y));
      continue;
    }
    if (now < t.scareUntil) {
      f.x += f.dir * dt * (1.8 + f.speed); f.y += Math.sin(f.phase)*dt*.12;
      if (f.x < -1.1 || f.x > t.w+1.1) f.fear = 1;
    } else {
      if (f.fear) { f.x = f.dir > 0 ? -.45 : t.w+.45; f.fear=0; }
      // Only nearby fish notice food; food can fall through the bottom uneaten.
      const p = t.pellets.filter(p => Math.hypot(p.x-f.x,p.y-f.y)<1.35).sort((a,b)=>Math.hypot(a.x-f.x,a.y-f.y)-Math.hypot(b.x-f.x,b.y-f.y))[0];
      if (p) {
        const dx=p.x-f.x, dy=p.y-f.y, d=Math.hypot(dx,dy);
        if (d<.18) t.pellets.splice(t.pellets.indexOf(p),1);
        else { f.dir=dx>=0?1:-1; f.x+=dx/d*dt*.85; f.y+=dy/d*dt*.85; }
      } else if(f.babyStarted===undefined && ['ocellaris_clownfish','black_ocellaris'].includes(species[f.id]?.sprite) && ['sunsetCoral','dayCoral'].includes(backgrounds[stateFor(t.device).backgrounds[stateFor(t.device).active]]?.scene)) {
        // Clownfish home in on the anemone, then weave gently among its tentacles.
        const ax=Math.min(.5,t.w/2), ay=Math.max(.35,t.h-.8), targetX=ax+Math.sin(f.phase*.55)*.23, targetY=ay+Math.cos(f.phase*.42)*.16;
        const dx=targetX-f.x,dy=targetY-f.y,d=Math.hypot(dx,dy),step=Math.min(d,dt*(f.speed+.17));
        if(d>.001){f.x+=dx/d*step;f.y+=dy/d*step;if(Math.abs(dx)>.025)f.dir=dx>0?1:-1;}
      } else { f.x+=f.dir*f.speed*dt*(species[f.id]?.movement==='undulate'?.65:1); f.y+=Math.sin(f.phase)*dt*.12; }
      if (f.x < -.65) {f.x=-.65; f.dir=1;} if(f.x>t.w+.65){f.x=t.w+.65;f.dir=-1;}
    }
    f.y=Math.max(.25,Math.min(t.h-.25,f.y));
  }
  t.pellets=t.pellets.filter(p=>p.y<t.h+.15);
}
// The supplied mouth frames are animated throughout; body and tail move while swimming.
function plecoArt(x,y,scale,variant,now=Date.now(),motion='rest',motionStart=0) {
  const frame=plecoSequence[Math.floor(now/110)%plecoSequence.length], src=plecoFrames.get(variant)[frame];
  const angle=motion==='wiggle'?Math.sin((now-motionStart)/55)*10:motion==='swim'?Math.sin((now-motionStart)/100)*5:0;
  const tail=motion==='wiggle'?Math.sin((now-motionStart)/55)*14:motion==='swim'?Math.sin((now-motionStart)/100)*16:0;
  const img=`href="${src}" xmlns:xlink="http://www.w3.org/1999/xlink" xlink:href="${src}" image-rendering="pixelated"`;
  return `<g transform="translate(${x} ${y}) scale(${scale}) rotate(${angle.toFixed(2)})"><defs><clipPath id="plecoBody"><rect x="-22.5" y="-37.5" width="45" height="45"/></clipPath><clipPath id="plecoTail"><rect x="-22.5" y="0" width="45" height="30"/></clipPath></defs><image x="-22.5" y="-37.5" width="45" height="75" clip-path="url(#plecoBody)" ${img}/><g transform="translate(0 7.5) rotate(${tail.toFixed(2)})"><image x="-22.5" y="-45" width="45" height="75" clip-path="url(#plecoTail)" ${img}/></g></g>`;
}
function glassSnailArt(x,y,scale,variant,now,angle=0){const src=glassSnailFrames.get(variant)[Math.floor(now/110)%4];return `<g transform="translate(${x} ${y}) rotate(${angle.toFixed(1)}) scale(${scale})"><image x="-22.5" y="-37.5" width="45" height="75" href="${src}" xmlns:xlink="http://www.w3.org/1999/xlink" xlink:href="${src}" image-rendering="pixelated"/></g>`;}
function fishSvg(f,now) {
  const x=f.x*100, y=f.y*100, s=f.scale*(.92+.08*Math.sin(f.phase*.6)), tail= Math.sin(f.phase*2)*5;
  const sp=species[f.id];
  if (sp?.pleco) {const wiggle=now<(f.wiggleUntil||0), motion=wiggle?'wiggle':f.move?'swim':'rest';return plecoArt(x.toFixed(1),y.toFixed(1),f.scale.toFixed(2),sp.plecoSprite,now,motion,wiggle?f.wiggleUntil-450:f.move?.started||now);}
  if (glassSnailFrames.has(sp?.sprite)) return glassSnailArt(x.toFixed(1),y.toFixed(1),f.scale.toFixed(2),sp.sprite,now,f.snailAngle||0);
  if(sp?.shark){const eat=sp.predator&&f.eatStarted!==undefined&&now-f.eatStarted<sharkCatalog.eatFrameMs.reduce((a,b)=>a+b,0), clip=eat?sp.sharkData.eat:sp.sharkData.swim, frames=sharkFrames.get(sp.sharkId)[eat?'eat':'swim'], index=eat?clipFrame(sharkCatalog.eatFrameMs,now-f.eatStarted):Math.floor(now/sharkCatalog.swimFrameMs)%frames.length,src=frames[index],px=-(sp.sharkData.swim.width/2+(eat?clip.anchor[0]-sp.sharkData.swim.anchor[0]:0))*3,py=-clip.anchor[1]*3;return `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${(-f.dir*f.scale).toFixed(2)} ${f.scale.toFixed(2)})"><image x="${px}" y="${py}" width="${clip.width*3}" height="${clip.height*3}" xmlns:xlink="http://www.w3.org/1999/xlink" xlink:href="${src}" image-rendering="pixelated"/></g>`;}
  if(sp?.dolphin){const frame=dolphinFrame(f,now),src=dolphinFrames[frame.action][frame.index],scale=f.scale*dolphinSizeMultiplier,bite=f.dolphinBiteStarted!==undefined&&now-f.dolphinBiteStarted<600?`<g data-dolphin-bite="true" fill="#d7f9ff"><circle cx="-67" cy="-8" r="5"/><circle cx="-81" cy="-19" r="3"/><circle cx="-89" cy="1" r="2"/></g>`:'';return `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${(-f.dir*scale).toFixed(2)} ${scale.toFixed(2)})"><image x="${-dolphinCatalog.anchor[0]*3}" y="${-dolphinCatalog.anchor[1]*3}" width="${dolphinCatalog.frameWidth*3}" height="${dolphinCatalog.frameHeight*3}" xmlns:xlink="http://www.w3.org/1999/xlink" xlink:href="${src}" image-rendering="pixelated"/>${bite}</g>`;}
  if(sp?.turtle){const clip=sp.turtleData.swim,cycle=turtleCatalog.frameDurationsMs.reduce((a,b)=>a+b,0),frame=clipFrame(turtleCatalog.frameDurationsMs,now%cycle),src=turtleFrames.get(sp.turtleId)[frame],bite=f.turtleBiteStarted!==undefined&&now-f.turtleBiteStarted<600?`<g data-turtle-bite="true" fill="#d7f9ff"><circle cx="${-clip.anchor[0]*3+10}" cy="-5" r="5"/><circle cx="${-clip.anchor[0]*3-5}" cy="-15" r="3"/></g>`:'';return `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${(-f.dir*f.scale).toFixed(2)} ${f.scale.toFixed(2)})"><image x="${-clip.anchor[0]*3}" y="${-clip.anchor[1]*3}" width="${clip.width*3}" height="${clip.height*3}" xmlns:xlink="http://www.w3.org/1999/xlink" xlink:href="${src}" image-rendering="pixelated"/>${bite}</g>`;}
  if (sp?.sprite) {
    const frame=Math.floor(Date.now()/125)%6, src=spriteFrames.get(sp.sprite)[frame];
    return `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${(sp.pulse?s:-f.dir*s).toFixed(2)} ${s.toFixed(2)})"><image x="-48" y="-36" width="96" height="72" preserveAspectRatio="none" href="${src}" xmlns:xlink="http://www.w3.org/1999/xlink" xlink:href="${src}" image-rendering="pixelated"/></g>`;
  }
  return `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${(f.dir*s).toFixed(2)} ${s.toFixed(2)})"><path d="M -24 0 L ${-43+tail} -19 L ${-43+tail} 19 Z" fill="${f.color}"/><path d="M -4 -13 Q 0 -29 16 -20 L 16 -11" fill="${f.color}" opacity=".8"/><ellipse rx="30" ry="16" fill="${f.color}"/><path d="M -9 -13 Q 0 0 -9 13 M 2 -15 Q 11 0 2 15" fill="none" stroke="#ffffff" opacity=".3" stroke-width="2"/><circle cx="19" cy="-4" r="3.2" fill="#123d4a"/><circle cx="20" cy="-5" r="1" fill="white"/></g>`;
}
function backgroundScenery(t,background,now) {
  const width=t.w*100, floor=t.h*100;
  if(background.scene==='plants') {
    return Array.from({length:Math.max(3,Math.floor(t.w*2))},(_,i)=>{const px=15+(i+.35)*width/(Math.max(3,Math.floor(t.w*2))),h=48+(i%3)*18,sway=Math.sin(now/1700+i)*5;return `<g transform="translate(${px.toFixed(1)} ${floor})"><path d="M 0 0 Q ${(-10+sway).toFixed(1)} ${(-h*.48).toFixed(1)} ${sway.toFixed(1)} ${-h} Q ${(12+sway).toFixed(1)} ${(-h*.5).toFixed(1)} 7 0Z" fill="${i%2?'#147a55':'#57bb77'}" opacity=".9"/><path d="M 3 0 Q ${sway.toFixed(1)} ${(-h*.6).toFixed(1)} ${sway.toFixed(1)} ${-h}" stroke="#a0dca1" stroke-width="2" fill="none" opacity=".55"/></g>`;}).join('');
  }
  if(background.scene==='sunsetCoral'||background.scene==='dayCoral') {
    const day=background.scene==='dayCoral', palette=day?['#ffad85','#ed7b86','#ebc770','#8fd8c4']:['#e8a178','#d86d81','#b56e9b','#d5aa83'];
    const bed=`<path d="M 0 ${floor-11} Q ${width*.25} ${floor-22} ${width*.5} ${floor-10} T ${width} ${floor-13} V ${floor} H 0Z" fill="${day?'#dac792':'#9e7d84'}"/>`;
    const coral=Array.from({length:Math.max(8,t.w*3)},(_,i)=>{const px=20+(i+.4)*width/Math.max(8,t.w*3),h=30+(i%4)*12,c=palette[i%palette.length],kind=i%4;let shape;
      if(kind===0)shape=`<g fill="none" stroke="${c}" stroke-width="7" stroke-linecap="square"><path d="M 0 0 V ${-h} M 0 ${-h*.4} L -14 ${-h*.57} V ${-h*.78} M 0 ${-h*.6} L 14 ${-h*.73} V ${-h*.93}"/></g>`;
      else if(kind===1)shape=`<g fill="${c}" stroke="#f5d1a9" stroke-width="2"><path d="M -20 0 Q -25 ${-h*.8} 0 ${-h*.72} Q 25 ${-h*.8} 20 0Z"/><path d="M -11 -4 Q -17 ${-h*.35} -8 ${-h*.57} M 0 -4 Q -7 ${-h*.35} 1 ${-h*.65} M 10 -4 Q 5 ${-h*.35} 12 ${-h*.55}" fill="none"/></g>`;
      else if(kind===2)shape=`<g fill="none" stroke="${c}" stroke-width="5" stroke-linecap="round"><path d="M 0 0 V ${-h*.4} M 0 ${-h*.4} L -22 ${-h*.85} M 0 ${-h*.4} L -10 ${-h} M 0 ${-h*.4} L 4 ${-h} M 0 ${-h*.4} L 18 ${-h*.9} M 0 ${-h*.4} L 25 ${-h*.7}"/></g>`;
      else shape=`<g fill="${c}" stroke="#f3c6a2" stroke-width="2"><rect x="-18" y="${-h*.6}" width="9" height="${h*.6}" rx="3"/><rect x="-5" y="${-h}" width="10" height="${h}" rx="3"/><rect x="9" y="${-h*.75}" width="9" height="${h*.75}" rx="3"/><path d="M -17 ${-h*.6} h 7 M -4 ${-h} h 8 M 10 ${-h*.75} h 7" stroke="#6a5060"/></g>`;
      return `<g data-coral="${['branch','brain','fan','tube'][kind]}" transform="translate(${px.toFixed(1)} ${floor-8})">${shape}</g>`;}).join('');
    const sway=Math.sin(now/1200)*5, anemoneX=Math.min(50,width/2), base=floor-6;
    const tentacles=Array.from({length:9},(_,i)=>{const dx=(i-4)*7,tip=base-48-(i%3)*10, bend=sway*Math.cos(i);return `<path d="M ${anemoneX+dx*.55} ${base-6} Q ${anemoneX+dx+bend} ${base-35} ${anemoneX+dx+bend} ${tip}" fill="none" stroke="${i%2?'#f2a9c8':'#bc7fb1'}" stroke-width="6" stroke-linecap="round"/><circle cx="${anemoneX+dx+bend}" cy="${tip}" r="3" fill="#ffe1c9"/>`;}).join('');
    return `${bed}${coral}<g data-anemone="true"><ellipse cx="${anemoneX}" cy="${base}" rx="36" ry="13" fill="#866394"/>${tentacles}</g>`;
  }
  return '';
}
function breedingArt(t,key,now) {
  const state=stateFor(t.device), eggs=state.eggs[state.active], reef=['sunsetCoral','dayCoral'].includes(backgrounds[state.backgrounds[state.active]]?.scene);
  let art='';
  const visible=(x,y,margin=35)=>x>=key.col*100-margin&&x<=(key.col+1)*100+margin&&y>=key.row*100-margin&&y<=(key.row+1)*100+margin;
  const heart=(x,y,size,opacity=1)=>`<path d="M 0 3 C -8 -5 -13 2 -12 7 C -11 12 -5 16 0 20 C 5 16 11 12 12 7 C 13 2 8 -5 0 3Z" fill="#ff77b0" stroke="#ffd5e5" stroke-width="1.5" opacity="${opacity}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${size})"/>`;
  if(reef && eggs.length){const x=Math.min(50,t.w*50),y=t.h*100-46,egg=eggs[0],count=egg.count||1,remaining=Math.max(0,Math.ceil((egg.hatchAt-now)/1000)),full=state.slots[state.active].length+count>15||state.slots[state.active].filter(id=>id===egg.species).length+count>10;const shapes=Array.from({length:count},(_,i)=>`<ellipse cx="${x+(i-(count-1)/2)*9}" cy="${y+7-(i%2)*3}" rx="4" ry="5"/>`).join('');if(visible(x,y,55)) art+=`<g data-eggs="true"><ellipse cx="${x}" cy="${y+13}" rx="24" ry="10" fill="#d68fa8" opacity=".8"/><g fill="#fff0ca" stroke="#c98491" stroke-width="1">${shapes}</g><rect x="${x-32}" y="${y+21}" width="64" height="16" rx="5" fill="#2b3552" fill-opacity=".9"/><text x="${x}" y="${y+33}" text-anchor="middle" fill="white" font-family="Arial" font-weight="bold" font-size="10">${full&&remaining===0?'NEED ROOM':`HATCH ${remaining}s`}</text></g>`;}
  if(t.breeding){const elapsed=now-t.breeding.started,[first,second]=t.breeding.parents;if(elapsed<2000){const x=first.x*100,y=first.y*100-32;if(visible(x,y))art+=`<g data-breed-eye="true"><ellipse cx="${x}" cy="${y}" rx="9" ry="6" fill="white" stroke="#283b49" stroke-width="2"/><circle cx="${x+(second.x>=first.x?2:-2)}" cy="${y}" r="3" fill="#263946"/></g>`;}
    else if(elapsed<6000){const count=elapsed<4000?1:2;for(let i=0;i<count;i++){const x=(first.x+second.x)*50+(i-(count-1)/2)*20,y=(first.y+second.y)*50-30-((elapsed-2000)%1600)/100;if(visible(x,y))art+=heart(x,y,.7);}}
    else {for(const f of [first,second])for(let i=0;i<9;i++){const x=f.x*100+(i%3-1)*17+Math.sin(now/250+i)*3,y=f.y*100+(Math.floor(i/3)-1)*12-((now/110+i*5)%13);if(visible(x,y))art+=heart(x,y,.55,.95);}}
  }
  return art;
}
function storeName(name,x,y) {const words=name.split(' ');let lines=[name];if(name.length>16&&words.length>1){let best=1;for(let i=1;i<words.length;i++)if(Math.abs(words.slice(0,i).join(' ').length-name.length/2)<Math.abs(words.slice(0,best).join(' ').length-name.length/2))best=i;lines=[words.slice(0,best).join(' '),words.slice(best).join(' ')];}const escape=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');return lines.map((line,i)=>`<text x="${x}" y="${y+(lines.length===1?65:60+i*10)}" text-anchor="middle" fill="white" font-family="Arial" font-size="${lines.length===1?(name.length>9?10:13):9}" font-weight="bold">${escape(line)}</text>`).join('');}
function image(t,key,now) {
  const x=key.col*100,y=key.row*100;
  const menu=t.mode==='store'||t.mode==='tanks';
  const bubbles=menu?'':Array.from({length:Math.max(12,t.w*4)},(_,i)=>{let bx=(i*79+27)%(t.w*100)+Math.sin(now/900+i)*3; let by=((i*67-now*(.012+(i%4)*.003))%(t.h*100)+t.h*100)%(t.h*100);if(bx<x-5||bx>x+105||by<y-5||by>y+105)return '';return `<circle cx="${bx.toFixed(1)}" cy="${by.toFixed(1)}" r="${2+i%3}" fill="none" stroke="#b5f3f3" stroke-opacity=".38"/><circle cx="${(bx-1).toFixed(1)}" cy="${(by-1).toFixed(1)}" r=".8" fill="#e7ffff" fill-opacity=".42"/>`;}).join('');
  const fish=menu?'':t.fish.filter(f=>{const sp=species[f.id];if(sp?.dolphin&&f.glance)return false;const rx=sp?.shark?2.8:sp?.dolphin||sp?.turtle?2.2:1.15,ry=sp?.shark?1.6:sp?.dolphin?2.1:sp?.turtle?1.4:1.1;return Math.abs(f.x-(key.col+.5))<rx&&Math.abs(f.y-(key.row+.5))<ry;}).map(f=>fishSvg(f,now)).join('');
  const pellets=menu?'':t.pellets.filter(p=>Math.abs(p.x-(key.col+.5))<.55&&Math.abs(p.y-(key.row+.5))<.55).map(p=>`<circle cx="${(p.x*100).toFixed(1)}" cy="${(p.y*100).toFixed(1)}" r="4" fill="#d49a4a" stroke="#ffe0a1" stroke-width="1"/>`).join('');
  const badge=key.kind==='food' && t.mode!=='store'?`<rect x="${x+6}" y="${y+59}" width="88" height="32" rx="12" fill="${t.feeding?'#dc8c32':'#123d4a'}" fill-opacity=".94"/><text x="${x+50}" y="${y+81}" text-anchor="middle" fill="white" font-family="Arial" font-size="16" font-weight="bold">${t.feeding?'FEED ON':'FEED OFF'}</text>`:'';
  let overlay='';
  if (key.kind==='store' || key.kind==='tanks') { const label=key.kind==='store'?'STORE':'TANKS'; const selected=t.mode===key.kind; overlay=`<rect x="${x+6}" y="${y+59}" width="88" height="32" rx="12" fill="${selected?'#dc8c32':'#123d4a'}" fill-opacity=".94"/><text x="${x+50}" y="${y+81}" text-anchor="middle" fill="white" font-family="Arial" font-size="16" font-weight="bold">${label}</text>`; }
  if (key.kind==='water' && (t.mode==='store' || t.mode==='tanks')) {
    const index=t.mode==='store'&&storeUsesLeftColumn(t)?storeWaterKeys(t).indexOf(key):menuIndex(key), state=stateFor(key.device);
    const layout=storeLayout(t), optionIndex=index-(t.mode==='store'?layout.categoryKeys:0), selectedIndex=t.storePage*layout.pageSize+optionIndex;
    if(t.mode==='store' && t.storeSection==='fish' && index>=0 && index<layout.categoryKeys) {const category=categories[index], active=category.id===t.storeCategory; overlay=`<rect x="${x+3}" y="${y+3}" width="94" height="94" rx="12" fill="${active?'#d38a37':'#123d4a'}"/><text x="${x+50}" y="${y+46}" text-anchor="middle" fill="white" font-family="Arial" font-size="15" font-weight="bold">${category.label}</text><text x="${x+50}" y="${y+68}" text-anchor="middle" fill="#d9efed" font-family="Arial" font-size="11">${active?'SELECTED':'BROWSE'}</text>`;}
    else if(t.mode==='store' && t.storeSection==='background' && optionIndex>=0 && optionIndex<layout.pageSize && selectedIndex<backgrounds.length) { const bg=backgrounds[selectedIndex], chosen=state.backgrounds[state.active]===selectedIndex; overlay=`<defs><linearGradient id="bgPreview" x2="0" y2="1"><stop stop-color="${bg.top}"/><stop offset="1" stop-color="${bg.bottom}"/></linearGradient></defs><rect x="${x+3}" y="${y+3}" width="94" height="94" rx="12" fill="url(#bgPreview)"/><text x="${x+50}" y="${y+51}" text-anchor="middle" fill="white" font-family="Arial" font-size="14" font-weight="bold">${bg.name}</text><text x="${x+50}" y="${y+80}" text-anchor="middle" fill="white" font-family="Arial" font-size="12">${chosen?'SELECTED':'CHOOSE'}</text>`; }
    else if(t.mode==='store' && t.storeSection!=='background' && optionIndex>=0 && optionIndex<layout.pageSize && selectedIndex<layout.ids.length) { const id=layout.ids[selectedIndex], sp=species[id], slot=state.slots[state.active], count=slot.filter(f=>f===id).length, notice=t.storeNotice?.id===id && now<t.storeNotice.until?t.storeNotice.text:null; const art=(sp.shark||sp.dolphin||sp.turtle)?`<image x="${x+7}" y="${y+2}" width="86" height="55" preserveAspectRatio="xMidYMid meet" xmlns:xlink="http://www.w3.org/1999/xlink" xlink:href="${sp.shark?sharkFrames.get(sp.sharkId).swim[Math.floor(now/120)%6]:sp.dolphin?dolphinFrames.swim[Math.floor(now/120)%dolphinFrames.swim.length]:turtleFrames.get(sp.turtleId)[clipFrame(turtleCatalog.frameDurationsMs,now%turtleCatalog.frameDurationsMs.reduce((a,b)=>a+b,0))]}" image-rendering="pixelated"/>`:sp.pleco?plecoArt(x+50,y+30,.65,sp.plecoSprite,now):glassSnailFrames.has(sp.sprite)?glassSnailArt(x+50,y+30,.65,sp.sprite,now):sp.sprite?`<image x="${x+10}" y="${y+1}" width="80" height="60" href="${spriteFrames.get(sp.sprite)[Math.floor(now/125)%6]}" xmlns:xlink="http://www.w3.org/1999/xlink" xlink:href="${spriteFrames.get(sp.sprite)[Math.floor(now/125)%6]}" image-rendering="pixelated"/>`:`<ellipse cx="${x+50}" cy="${y+38}" rx="23" ry="13" fill="${sp.color}"/>`; overlay=`<rect x="${x+3}" y="${y+3}" width="94" height="94" rx="12" fill="#063c50"/>${art}${storeName(sp.name,x+50,y)}<text x="${x+50}" y="${y+79}" text-anchor="middle" fill="${notice?'#ffb1a1':'#7df4b0'}" font-family="Arial" font-size="11">${notice||`${count}/10`}</text><text x="${x+50}" y="${y+92}" text-anchor="middle" fill="#b6cdd0" font-family="Arial" font-size="9">${count?'HOLD 1S: CLEAR':'TAP: ADD'}</text>`; }
    else if(t.mode==='store' && layout.paged && optionIndex>=layout.pageSize) { const prev=optionIndex===layout.pageSize, label=prev?'PREV':'NEXT'; overlay=`<rect x="${x+3}" y="${y+3}" width="94" height="94" rx="12" fill="#123d4a"/><text x="${x+50}" y="${y+39}" text-anchor="middle" fill="white" font-family="Arial" font-size="22" font-weight="bold">${prev?'&lt;':'&gt;'}</text><text x="${x+50}" y="${y+62}" text-anchor="middle" fill="white" font-family="Arial" font-size="14">${label}</text><text x="${x+50}" y="${y+82}" text-anchor="middle" fill="#bfe3df" font-family="Arial" font-size="12">${t.storePage+1} / ${layout.pages}</text>`; }
    else if(t.mode==='tanks' && index<4) { const active=index===state.active; overlay=`<rect x="${x+3}" y="${y+3}" width="94" height="94" rx="12" fill="${active?'#b8772e':'#063c50'}"/><text x="${x+50}" y="${y+43}" text-anchor="middle" fill="white" font-family="Arial" font-size="17" font-weight="bold">TANK ${index+1}</text><text x="${x+50}" y="${y+68}" text-anchor="middle" fill="#ddf4ec" font-family="Arial" font-size="12">${state.slots[index].length} FISH</text><text x="${x+50}" y="${y+86}" text-anchor="middle" fill="white" font-family="Arial" font-size="11">${active?'CURRENT':'SELECT'}</text>`; }
    else overlay=`<rect x="${x+3}" y="${y+3}" width="94" height="94" rx="12" fill="#063c50" fill-opacity=".85"/>`;
  }
  if(t.mode==='store' && key.kind!=='water') {
    const layout=storeLayout(t), arrows=layout.controlArrows, isArrow=arrows&&(key.kind==='clean'||key.kind==='tanks'), prev=key.kind==='clean';
    overlay=`<rect x="${x}" y="${y}" width="100" height="100" fill="#063c50"/>`;
    if(isArrow) overlay+=`<text x="${x+50}" y="${y+48}" text-anchor="middle" fill="white" font-family="Arial" font-size="32" font-weight="bold">${prev?'&lt;':'&gt;'}</text><text x="${x+50}" y="${y+70}" text-anchor="middle" fill="#bfe3df" font-family="Arial" font-size="12">${t.storePage+1} / ${layout.pages}</text>`;
    else if(key.kind==='food') overlay+=`<rect x="${x+6}" y="${y+24}" width="88" height="52" rx="10" fill="#315d69"/><text x="${x+50}" y="${y+46}" text-anchor="middle" fill="white" font-family="Arial" font-size="12" font-weight="bold">${t.storeSection==='fish'?'BACKGROUND':'FISH'}</text><text x="${x+50}" y="${y+64}" text-anchor="middle" fill="#bfe3df" font-family="Arial" font-size="11">${t.storeSection==='fish'?'PICK STYLE':'PICK FISH'}</text>`;
    else if(key.kind==='store') overlay+=`<rect x="${x+8}" y="${y+19}" width="84" height="62" rx="10" fill="#dc8c32"/><text x="${x+50}" y="${y+39}" text-anchor="middle" fill="white" font-family="Arial" font-size="15" font-weight="bold">LEAVE</text><text x="${x+50}" y="${y+55}" text-anchor="middle" fill="white" font-family="Arial" font-size="13">STORE</text><text x="${x+50}" y="${y+72}" text-anchor="middle" fill="white" font-family="Arial" font-size="12">${stateFor(key.device).slots[stateFor(key.device).active].length}/15 FISH</text>`;
  }
  if(t.mode==='store' && storeUsesLeftColumn(t)) {
    if(key.col===0 && key.row<3) {const category=categories[key.row],active=t.storeSection==='fish'&&t.storeCategory===category.id; overlay=`<rect x="${x+3}" y="${y+3}" width="94" height="94" rx="12" fill="${active?'#d38a37':'#123d4a'}"/><text x="${x+50}" y="${y+46}" text-anchor="middle" fill="white" font-family="Arial" font-size="15" font-weight="bold">${category.label}</text><text x="${x+50}" y="${y+68}" text-anchor="middle" fill="#d9efed" font-family="Arial" font-size="11">${active?'SELECTED':'BROWSE'}</text>`;}
  }
  const state=stateFor(key.device), background=backgrounds[state.backgrounds[state.active]], dirtyState=state.dirt[state.active], dirt=key.kind==='water'?dirtyState.cells[ensureCell(dirtyState,key.row,key.col)]:0, average=tankDirt(t,state);
  const grime=`<rect x="${x}" y="${y}" width="100" height="100" fill="#63582a" opacity="${(dirt*.42).toFixed(3)}"/>`+Array.from({length:12},(_,i)=>`<circle cx="${x+(i*47+13)%100}" cy="${y+(i*71+9)%100}" r="${2+i%4}" fill="#7d8039" opacity="${(dirt*.65).toFixed(3)}"/>`).join('');
  const clean=key.kind==='clean' && t.mode!=='store'?`<rect x="${x+5}" y="${y+57}" width="90" height="35" rx="12" fill="${t.mode==='clean'?'#dc8c32':'#123d4a'}" fill-opacity=".94"/><text x="${x+50}" y="${y+72}" text-anchor="middle" fill="white" font-family="Arial" font-size="15" font-weight="bold">${t.mode==='clean'?'CLEAN ON':'CLEAN'}</text><text x="${x+50}" y="${y+87}" text-anchor="middle" fill="#bfe3df" font-family="Arial" font-size="12">${Math.round(average*100)}% DIRTY</text>`:'';
  let sponge=''; const started=t.scrubs[cellId(key.row,key.col)];
  if(key.kind==='water' && started!==undefined && now-started<1200 && now>=started) {const p=(now-started)/1200, sx=x+12+Math.round((.5+.5*Math.sin(p*Math.PI*5))*42/4)*4, sy=y+10+Math.round(p*52/4)*4; sponge=`<g shape-rendering="crispEdges"><rect x="${sx-3}" y="${sy+4}" width="39" height="25" fill="#4b755b"/><rect x="${sx}" y="${sy}" width="34" height="23" fill="#efc958"/><rect x="${sx}" y="${sy+16}" width="34" height="7" fill="#c48f38"/><rect x="${sx+5}" y="${sy+4}" width="5" height="4" fill="#d69d38"/><rect x="${sx+23}" y="${sy+8}" width="4" height="4" fill="#d69d38"/><rect x="${sx-5}" y="${sy-7}" width="7" height="7" fill="#c7f2e9"/><rect x="${sx+30}" y="${sy-9}" width="6" height="6" fill="#e8ffff"/></g>`;}
  let press=''; const pressedAt=t.presses[key.context];
  if(pressedAt!==undefined && now>=pressedAt && now-pressedAt<500) {const progress=(now-pressedAt)/500,opacity=(1-progress).toFixed(2),inset=3+Math.round(progress*6);press=`<g data-press="true" opacity="${opacity}" shape-rendering="crispEdges"><rect x="${x+inset}" y="${y+inset}" width="${100-inset*2}" height="${100-inset*2}" rx="8" fill="#e9ffff" fill-opacity=".12" stroke="#b8fff2" stroke-width="4"/><rect x="${x+10}" y="${y+10}" width="8" height="3" fill="white"/><rect x="${x+10}" y="${y+10}" width="3" height="8" fill="white"/><rect x="${x+82}" y="${y+82}" width="8" height="3" fill="white"/><rect x="${x+87}" y="${y+77}" width="3" height="8" fill="white"/></g>`;}
  const focus=menu||key.kind!=='water'?'':t.fish.filter(f=>species[f.id]?.dolphin&&f.glance&&f.glance.row===key.row&&f.glance.column===key.col).map(f=>{const frame=dolphinFrame(f,now),turning=frame.action==='turn_to_glass'||frame.action==='turn_away',src=turning?dolphinFocusFrames.turn_to_glass[2]:dolphinFocusFrames[frame.action][frame.index];return `<image data-dolphin-face="true" x="${x+4}" y="${y+10}" width="92" height="80" preserveAspectRatio="xMidYMid meet" xmlns:xlink="http://www.w3.org/1999/xlink" xlink:href="${src}" image-rendering="pixelated"/>`;}).join('');
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="${x} ${y} 100 100"><defs><linearGradient id="sea" x2="0" y2="1"><stop stop-color="${background.top}"/><stop offset="1" stop-color="${background.bottom}"/></linearGradient></defs><rect width="${t.w*100}" height="${t.h*100}" fill="url(#sea)"/>${menu?'':backgroundScenery(t,background,now)}${bubbles}${fish}${menu?'':breedingArt(t,key,now)}${pellets}${grime}${sponge}${focus}${badge}${clean}${overlay}${press}</svg>`;
  return 'data:image/svg+xml;base64,'+Buffer.from(svg).toString('base64');
}
function onEvent(e) {
  if(e.event==='didReceiveGlobalSettings' && !settingsReady) {
    const saved=e.payload?.settings; persisted={devices:{}};
    if(saved && saved.devices && typeof saved.devices==='object') for(const [id,v] of Object.entries(saved.devices)) {
      if(!v || !Array.isArray(v.slots)) continue;
      const slots=Array.from({length:4},(_,i)=>{const result=[],counts=new Map();for(const n of Array.isArray(v.slots[i])?v.slots[i]:[]){if(!Number.isInteger(n)||!storeIds.includes(n)||(counts.get(n)||0)>=10||result.length>=15)continue;result.push(n);counts.set(n,(counts.get(n)||0)+1);}return result;});
      const now=Date.now(); const dirt=Array.from({length:4},(_,i)=>({level:Math.max(0,Math.min(1,Number(v.dirt?.[i]?.level)||0)),updated:Number.isFinite(v.dirt?.[i]?.updated)?Math.min(now,v.dirt[i].updated):now,cells:Object.fromEntries(Object.entries(v.dirt?.[i]?.cells||{}).filter(([key,value])=>/^\d+,\d+$/.test(key)&&Number.isFinite(value)).map(([key,value])=>[key,Math.max(0,Math.min(1,value))]))}));
      const selectedBackgrounds=Array.from({length:4},(_,i)=>Number.isInteger(v.backgrounds?.[i])&&v.backgrounds[i]>=0&&v.backgrounds[i]<backgrounds.length?v.backgrounds[i]:0);
      const eggs=Array.from({length:4},(_,i)=>(Array.isArray(v.eggs?.[i])?v.eggs[i]:[]).filter(e=>e&&Number.isInteger(e.species)&&['ocellaris_clownfish','black_ocellaris'].includes(species[e.species]?.sprite)&&Number.isFinite(e.hatchAt)).slice(0,1).map(e=>({species:e.species,hatchAt:e.hatchAt,count:[1,2,4].includes(e.count)?e.count:1})));
      const babies=Array.from({length:4},(_,i)=>{const used=new Map();return (Array.isArray(v.babies?.[i])?v.babies[i]:[]).filter(b=>{if(!b||typeof b.id!=='string'||!Number.isFinite(b.bornAt)||!['ocellaris_clownfish','black_ocellaris'].includes(species[b.species]?.sprite))return false;const n=used.get(b.species)||0,limit=slots[i].filter(id=>id===b.species).length;if(n>=limit)return false;used.set(b.species,n+1);return true;}).map(b=>({id:b.id,species:b.species,bornAt:Math.min(now,b.bornAt)}));});
      persisted.devices[id]={active:Number.isInteger(v.active)&&v.active>=0&&v.active<4?v.active:0,slots,dirt,backgrounds:selectedBackgrounds,eggs,babies}; advanceDirt(persisted.devices[id],now);
    }
    settingsReady=true; for(const device of tanks.keys()) applySlot(device); save();
  }
  if(e.event==='deviceDidConnect' && e.device && e.payload?.size) sizes.set(e.device,e.payload.size);
  if(e.event==='deviceDidDisconnect') {tanks.delete(e.device); for(const [id,k] of keys) if(k.device===e.device) keys.delete(id);}
  if(e.event==='willAppear' && e.payload?.coordinates) {const c=e.payload.coordinates; keys.set(e.context,{context:e.context,device:e.device,row:c.row,col:c.column,kind:e.action.split('.').pop()});tankFor(e.device);}
  if(e.event==='willDisappear') {const k=keys.get(e.context);if(k&&tanks.has(k.device))delete tanks.get(k.device).presses[e.context];keys.delete(e.context);pendingStorePresses.delete(e.context);lastImages.delete(e.context);}
  if(e.event==='keyUp' && pendingStorePresses.has(e.context)) {const p=pendingStorePresses.get(e.context);pendingStorePresses.delete(e.context);const t=tanks.get(p.device),state=stateFor(p.device);if(t?.mode==='store'&&t.storeSection==='fish'&&state.active===p.active) {advanceDirt(state);changeFishCount(p.device,p.id,Date.now()-p.started>=1000);}return;}
  if(e.event==='keyDown') {const k=keys.get(e.context); if(!k)return; const t=tankFor(k.device);
    t.presses[e.context]=Date.now();
    if(!settingsReady && socket) return;
    advanceDirt(stateFor(k.device));
    if(t.mode==='store' && storeUsesLeftColumn(t)) {if(k.col===0 && k.row<3){t.storeCategory=categories[k.row].id;t.storeSection='fish';t.storePage=0;return;}}
    if(t.mode==='store' && k.kind!=='water') {const layout=storeLayout(t); if(k.kind==='store')t.mode='tank';else if(k.kind==='food'){t.storeSection=t.storeSection==='fish'?'background':'fish';t.storePage=0;}else if(layout.controlArrows&&(k.kind==='clean'||k.kind==='tanks'))t.storePage=(t.storePage+(k.kind==='clean'?-1:1)+layout.pages)%layout.pages;return;}
    if(k.kind==='clean') { t.mode=t.mode==='clean'?'tank':'clean'; t.feeding=false; return; }
    if(k.kind==='store' || k.kind==='tanks') {t.mode=t.mode===k.kind?'tank':k.kind; return;}
    if(k.kind==='food') {if(t.mode!=='tank') t.mode='tank'; else t.feeding=!t.feeding; return;}
    if(t.mode==='store') {const layout=storeLayout(t),index=layout.right?storeWaterKeys(t).indexOf(k):menuIndex(k); if(t.storeSection==='fish' && index>=0 && index<layout.categoryKeys){t.storeCategory=categories[index].id;t.storePage=0;return;} const optionIndex=index-layout.categoryKeys; if(layout.paged && optionIndex>=layout.pageSize && index<layout.count) {t.storePage=(t.storePage+(optionIndex===layout.pageSize?-1:1)+layout.pages)%layout.pages;return;} const selected=t.storePage*layout.pageSize+optionIndex; if(t.storeSection==='background') {if(optionIndex>=0 && optionIndex<layout.pageSize && selected<backgrounds.length){const state=stateFor(k.device);state.backgrounds[state.active]=selected;save();}return;} if(optionIndex>=0 && optionIndex<layout.pageSize && selected<layout.ids.length) {pendingStorePresses.set(e.context,{device:k.device,id:layout.ids[selected],active:stateFor(k.device).active,started:Date.now()});} return;}
    if(t.mode==='tanks') {const i=menuIndex(k); if(i>=0 && i<4) {stateFor(k.device).active=i; applySlot(k.device); save(); t.mode='tank';} return;}
    if(t.mode==='clean') {const d=stateFor(k.device).dirt[stateFor(k.device).active], id=ensureCell(d,k.row,k.col);d.cells[id]=0;t.scrubs[id]=Date.now();save();return;}
    if(t.feeding) t.pellets.push({x:k.col+.5,y:k.row+.25});
    else {const now=Date.now(); t.scareUntil=now+3000; t.pellets=[]; for(const f of t.fish){
      if(species[f.id]?.pleco) {
        const path=plecoPath(t,f); if(path.length) {f.x=path[0].x;f.y=path[0].y;}
        const speeds=[1.1,1.7,2.4,3.2].filter(speed=>speed!==f.lastSpeed);
        const speed=speeds[Math.floor(Math.random()*speeds.length)]; f.lastSpeed=speed;
        f.wiggleUntil=now+450;
        f.move=path.length>1?{started:f.wiggleUntil,path,duration:Math.max(900,(path.length-1)*1000/speed)}:null;
      } else {f.dir=f.x<k.col+.5?-1:1;f.fear=0;if(species[f.id]?.dolphin){f.glance=null;f.glanceApproach=null;}if(species[f.id]?.predator||species[f.id]?.dolphin||species[f.id]?.turtle)f.huntTarget=null;if(species[f.id]?.sprite?.endsWith('_snail')){f.snailMove=null;delete f.snailNextMoveAt;}}
    } }
  }
}
let lastDirtSave=0;
function hatchEggs(now=Date.now()) {let changed=false;for(const [device,state] of Object.entries(persisted.devices))for(let i=0;i<4;i++){const slot=state.slots[i],eggs=state.eggs[i];for(let e=eggs.length-1;e>=0;e--){const egg=eggs[e],count=egg.count||1;if(now<egg.hatchAt||slot.length+count>15||slot.filter(id=>id===egg.species).length+count>10)continue;eggs.splice(e,1);changed=true;const t=tanks.get(device);for(let n=0;n<count;n++){slot.push(egg.species);const babyInfo={id:require('node:crypto').randomUUID(),species:egg.species,bornAt:now};state.babies[i].push(babyInfo);if(t&&state.active===i){const baby=freshFish(t,egg.species);baby.x=Math.min(t.w-.35,Math.max(.35,.5+(n-(count-1)/2)*.1));baby.y=Math.max(.35,t.h-.8);baby.adultScale=baby.scale;baby.scale=.3;baby.babyStarted=now;baby.babyId=babyInfo.id;t.fish.push(baby);}}}}if(changed)save();return changed;}
function matureBabies(now=Date.now()) {let changed=false;for(const state of Object.values(persisted.devices))for(let i=0;i<4;i++){const remaining=state.babies[i].filter(b=>now-b.bornAt<600000);if(remaining.length!==state.babies[i].length){state.babies[i]=remaining;changed=true;}}if(changed)save();}
function renderKey(context,k,now) {const t=tanks.get(k.device);if(!t||socket?.readyState!==1)return;const frame=image(t,k,now);if(lastImages.get(context)===frame)return;socket.send(JSON.stringify({event:'setImage',context,payload:{image:frame,target:0}}));lastImages.set(context,frame);}
function refreshAfterInput(e,previousMode) {const key=keys.get(e.context);if(!key||socket?.readyState!==1)return;const now=Date.now(),t=tanks.get(key.device);renderKey(e.context,key,now);if(key.kind!=='water'||t.mode==='store'||t.mode==='tanks'||previousMode==='store'||previousMode==='tanks')for(const [context,k] of keys)if(k.device===key.device&&context!==e.context)renderKey(context,k,now);}
function tick() {const now=Date.now(); if(settingsReady) {for(const state of Object.values(persisted.devices)) advanceDirt(state,now);hatchEggs(now);matureBabies(now);} for(const t of tanks.values()){const dt=Math.min(.2,(now-t.last)/1000);t.last=now;update(t,dt,now);} if(settingsReady && now-lastDirtSave>=15000){lastDirtSave=now;save();} if(socket?.readyState===1 && (socket.bufferedAmount||0)<262144) for(const [context,k] of keys)renderKey(context,k,now);}
if (args['-port'] && args['-pluginUUID'] && args['-registerEvent']) {
  socket = new WebSocket(`ws://127.0.0.1:${args['-port']}`);
  socket.addEventListener('open',()=>{socket.send(JSON.stringify({event:args['-registerEvent'],uuid:args['-pluginUUID']})); socket.send(JSON.stringify({event:'getGlobalSettings',context:args['-pluginUUID']}));});
  socket.addEventListener('message',e=>{try{const event=JSON.parse(e.data),key=keys.get(event.context),previousMode=key?tanks.get(key.device)?.mode:undefined;onEvent(event);if(event.event==='keyDown'||event.event==='keyUp')refreshAfterInput(event,previousMode);}catch(err){console.error(err);}});
  socket.addEventListener('close',()=>process.exit(0));
  setInterval(tick,125);
} else if (require.main === module) console.error('This plugin is launched by Stream Deck.');
module.exports={tankFor,update,image,onEvent,tanks,keys,stateFor,species,advanceDirt,hatchEggs,matureBabies};
