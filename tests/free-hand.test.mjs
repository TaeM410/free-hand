import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
// Point DFF_REPO at a Daggerfall Forever checkout (npm ci already run there). Default: ../daggerfall-forever
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const dff=path.resolve(process.env.DFF_REPO??path.join(root,'..','daggerfall-forever'));
const R=pathToFileURL(path.join(dff,'src')).href+'/', M=root+path.sep;
await import(R+'systems/worldTick.js');
const reg=await import(R+'systems/mods/modRegistry.js');
const ldr=await import(R+'systems/mods/modPluginLoader.js');
const {setModApiContext,getModStatusChips}=await import(R+'systems/mods/modPluginApi.js');
const {emitModEvent}=await import(R+'systems/mods/modEventBus.js');
const {tellPlayerCast}=await import(R+'systems/playerCasts.js');
const {tellSpellLanded,spellPowerMult}=await import(R+'systems/spell/spellPower.js');
const {castSpeedModsPct}=await import(R+'systems/castSpeed.js');
const {calculateCastCost,effectSchool,EFFECT_COST_TABLE}=await import(R+'systems/spellcost.js');
const {weaponBlowMods}=await import(R+'systems/entityMods.js');
const {isSpellswordStance}=await import(R+'systems/racialOverhaul.js');
const ex=await import(R+'systems/spell/builtinExpandedSpells.js');
const {skillValue,tallySkill}=await import(R+'systems/skills.js');
const {getSkillDef}=await import(R+'systems/skills/skillRegistry.js');
const {calculateAttackDamage}=await import(R+'combat/formulas.js');
for(const k of Object.keys(ex)) if(/^(install|register)/.test(k)&&ex[k].length===0) ex[k]();

const files=Object.fromEntries(['plugin.js','locales.json'].map(f=>[f,fs.readFileSync(M+f,'utf8')]));
const manifest=JSON.parse(fs.readFileSync(M+'manifest.json','utf8'));
const S='free-hand:bladecasting';
let T=0; performance.now=()=>T;
const adv=(sec)=>{for(let i=0;i<sec;i++){T+=1000;emitModEvent('secondTick',{dt:1});}};
const W=(i)=>({group:'Weapons',templateIndex:i,material:1,currentCondition:50000,maxCondition:50000,condition:50000});
const mk=(o={})=>({isPlayer:true,raceId:1,level:5,health:50,maxHealth:50,magicka:80,maxMagicka:80,fatigue:9000,stats:{strength:60,intelligence:60,willpower:60,agility:80,endurance:50,personality:50,speed:50,luck:60},skills:Array(35).fill(60),skillUses:Array(35).fill(0),activeEffects:[],career:{advancementMultiplier:1,primarySkills:[],majorSkills:[],minorSkills:[]},items:[],reflexes:2,equip:{slots:Object.assign(Array(27).fill(null),{19:W(120)})},...o});
const foe=()=>({health:500,maxHealth:500,level:3,armor:Array(7).fill(100),stats:{strength:40,agility:30,luck:30,speed:40,willpower:40},skills:Array(35).fill(10),activeEffects:[],career:{},items:[]});
const fire={rangeType:2,element:0,effects:[{type:4,subType:0,magnitudeBaseLow:20,magnitudeBaseHigh:20,magnitudeLevelBase:0,magnitudeLevelHigh:0,magnitudePerLevel:1}]};
const touch={...fire,rangeType:1};
const heal={rangeType:0,effects:[{type:10,subType:8,magnitudeBaseLow:20,magnitudeBaseHigh:20,magnitudeLevelBase:0,magnitudeLevelHigh:0,magnitudePerLevel:1}]};
const set=(k,v)=>reg.setModSetting('free-hand',k,v);
const uses=(p)=>p.customSkills[S].uses;
async function boot(p){T+=1e6;await ldr.unloadModPlugins();reg.resetModSettings('free-hand');setModApiContext({player:p});await ldr.loadActiveModPlugins();assert.equal(ldr.getPluginError('free-hand')??null,null);return p;}
const hit=(p,o={})=>emitModEvent('combatAttackResolved',{attacker:p,target:foe(),weapon:p.equip.slots[19],hit:true,damage:10,...o});

reg.registerVirtualMod(manifest,files);
const near=(a,b,m)=>assert.ok(Math.abs(a-b)<1e-6,`${m??''} ${a} vs ${b}`);

test('loads through the real loader and registers Bladecasting at 5',async()=>{
  const p=await boot(mk());assert.equal(skillValue(p,S),5);assert.ok(getSkillDef(S));
  assert.equal(getSkillDef(S).getTooltipLines(100)[0],'Stance: +16% cast speed, -20% Destruction cost.');
});
test('stance rule matches DFF for 12000 weapons x both hands, off-hand and lights',async()=>{
  const p=await boot(mk());let n=0;
  const same=()=>{n++;assert.equal(castSpeedModsPct(p)>0,isSpellswordStance(p),JSON.stringify([p.equip.slots[19],p.equip.slots[21],p.lightSource]));};
  for(let i=0;i<12000;i++)for(const h of [19,21]){p.equip.slots[19]=p.equip.slots[21]=null;p.equip.slots[h]=W(i);same();}
  for(const off of [null,W(113),{group:'Armor',templateIndex:109}])for(const l of [null,{templateIndex:247},{templateIndex:248},{templateIndex:248,beltLantern:true}]){p.equip.slots[19]=W(120);p.equip.slots[21]=off;p.lightSource=l;same();}
  p.equip.slots[21]=null;p.lightSource={templateIndex:248};set('lanternBlocks',true);assert.equal(castSpeedModsPct(p),0);p.lightSource={templateIndex:248,beltLantern:true};assert.ok(castSpeedModsPct(p)>0);p.lightSource=null;
  p.equip.slots[19]=p.equip.slots[21]=null;same();console.log('stance comparisons',n);
});
test('Destruction list matches DFF price table and expanded spells',async()=>{
  const p=await boot(mk());let n=0;
  const cheaper=(e)=>{const s={rangeType:0,effects:[{durationBase:30,durationMod:0,durationPerLevel:1,chanceBase:30,chanceMod:0,chancePerLevel:1,magnitudeBaseLow:60,magnitudeBaseHigh:60,magnitudeLevelBase:0,magnitudeLevelHigh:0,magnitudePerLevel:1,...e}]};p.equip.slots[21]=W(113);const a=calculateCastCost(s,p).sp;p.equip.slots[21]=null;return [a,calculateCastCost(s,p).sp];};
  for(const k of [...Object.keys(EFFECT_COST_TABLE),...Object.values(ex.EXPANDED_EFFECT_KEYS)]){
    const e=k.includes(':')?{type:-1,subType:-1,key:k}:{type:+k.split(',')[0],subType:+k.split(',')[1]};
    if(k==='50,255'||k==='52,255')continue;
    const [a,b]=cheaper(e);n++;if(a<=5)continue;assert.equal(b<a,effectSchool(e)===22,`${k} ${a}->${b}`);}
  console.log('effects compared',n);
});
test('stance numbers and skill scaling',async()=>{
  const p=await boot(mk());near(castSpeedModsPct(p),8*1.05);
  p.customSkills[S].value=100;near(castSpeedModsPct(p),16);
  p.customSkills[S].value=150;near(castSpeedModsPct(p),16);
  p.equip.slots[21]=W(113);const full=calculateCastCost(fire,p).sp;p.equip.slots[21]=null;assert.equal(calculateCastCost(fire,p).sp,Math.round(full*.8));
  assert.equal(calculateCastCost(heal,p).sp,(p.equip.slots[21]=W(113),calculateCastCost(heal,p).sp));p.equip.slots[21]=null;
  set('skillScaling',false);near(castSpeedModsPct(p),8);
});
test('Dark Elf: base skipped, Flow kept, setting applies it',async()=>{
  const p=await boot(mk({raceId:4}));near(castSpeedModsPct(p),10);
  tellPlayerCast(p,fire,10);assert.equal(weaponBlowMods(W(120),20,p,foe()),22);
  set('darkElfMode','apply');near(castSpeedModsPct(p),18.4);
});
test('weapon after spell: +10%, expires, needs stance, paid cast, own weapon, real attack path',async()=>{
  const p=await boot(mk());const b=(w=W(120),a=p,t=foe())=>weaponBlowMods(w,20,a,t);
  assert.equal(b(),20);tellPlayerCast(p,fire,0);assert.equal(b(),20,'free cast');
  tellPlayerCast(p,fire,10);assert.equal(b(),22);assert.equal(weaponBlowMods(W(120),3,p,foe()),4,'min +1');
  assert.equal(b(null),20,'fist');assert.equal(b(W(122)),20,'2H');assert.equal(b(W(120),foe(),p),20,'enemy');assert.equal(b(W(120),p,{isPlayer:true}),20,'pvp');
  p.equip.slots[21]=W(113);assert.equal(b(),20,'off hand full');p.equip.slots[21]=null;
  T+=500;assert.equal(b(),22);adv(2);assert.equal(b(),22);adv(1);assert.equal(b(),20,'expired');
  // Roll each swing twice with identical dice, without and with Flow: every landed hit must be stronger.
  const dice=(x)=>()=>{x=(x+0x6D2B79F5)|0;let t=Math.imul(x^x>>>15,1|x);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};
  const sword=p.equip.slots[19],real=Math.random;
  const swing=(i,flow)=>{sword.currentCondition=50000;if(flow)tellPlayerCast(p,fire,10);else adv(4);Math.random=dice(i*7919);try{return calculateAttackDamage(p,foe(),{weapon:sword});}finally{Math.random=real;}};
  let hits=0,plain=0,flowed=0;const u0=uses(p);
  for(let i=1;i<=5000;i++){const d=swing(i,false);assert.equal(uses(p)-u0,hits);const f=swing(i,true);assert.equal(d>0,f>0);if(d>0){hits++;plain+=d;flowed+=f;assert.ok(f>d,`${d}->${f}`);}}
  console.log('landed hits',hits,'Flow ratio',(flowed/plain).toFixed(3));assert.ok(hits>1000);assert.equal(uses(p)-u0,hits);
});
test('spell after hit: touch, projectile in flight, area counts once',async()=>{
  const p=await boot(mk());const pow=()=>spellPowerMult(p,foe(),{school:22});
  const land=(cast,spell=fire)=>tellSpellLanded({caster:p,target:foe(),spell,r:{},self:false,cast});
  near(pow(),1);hit(p,{hit:false,damage:0});near(pow(),1);hit(p,{damage:0});near(pow(),1);hit(p);near(pow(),1.105);
  // touch lands before the cast event
  const u=uses(p);land({cost:10},touch);assert.equal(uses(p),u+1);tellPlayerCast(p,touch,10);
  adv(9);near(pow(),1);
  // projectile released in the window, lands after it closed
  hit(p);tellPlayerCast(p,fire,10);adv(3);near(pow(),1.105,'flight');const c={cost:10},u2=uses(p);land(c);land(c);land(c);assert.equal(uses(p),u2+1);near(pow(),1.105,'area');adv(2);near(pow(),1);
  // projectile released with no hit
  tellPlayerCast(p,fire,10);near(pow(),1);
  const u3=uses(p);land({cost:0});land(null);tellSpellLanded({caster:p,target:p,spell:heal,r:{},self:true,cast:{cost:9}});assert.equal(uses(p),u3);
});
const power=(p,t=foe())=>spellPowerMult(p,t,{school:22});
const landOn=(p,o={})=>tellSpellLanded({caster:p,target:foe(),spell:fire,r:{},self:false,cast:{cost:10},...o});
test('1.0.1 missed projectile: closes after 4s, ends with the stance, pays no skill to other spells',async()=>{
  const p=await boot(mk());hit(p);tellPlayerCast(p,fire,10);adv(3);const u=uses(p);
  landOn(p,{spell:touch});assert.equal(uses(p),u,'touch spell paid by a missed projectile');near(power(p),1.105,'a touch landing must not close the flight');
  p.equip.slots[21]=W(113);near(power(p),1,'shield raised');landOn(p);assert.equal(uses(p),u,'out of stance');p.equip.slots[21]=null;
  hit(p);tellPlayerCast(p,fire,10);adv(4);near(power(p),1,'still open after 4s');
});
test('1.0.1 self or touch cast does not strip a projectile in flight',async()=>{
  for(const other of [heal,touch]){const p=await boot(mk());hit(p);adv(2);tellPlayerCast(p,fire,10);adv(1);/* hit window closed, bolt still flying */tellPlayerCast(p,other,10);near(power(p),1.105);const u=uses(p);landOn(p);assert.equal(uses(p),u+1);}
});
test('1.0.1 reflected spells pay no skill',async()=>{
  const p=await boot(mk());hit(p);const u=uses(p);landOn(p,{r:{reflected:1}});assert.equal(uses(p),u);landOn(p);assert.equal(uses(p),u+1);
});
test('1.0.1 companions and summons give no Flow and no skill',async()=>{
  for(const k of ['team','mobileTeam']){const ally={...foe(),[k]:'PlayerAlly'};const p=await boot(mk());const u=uses(p);
  tellPlayerCast(p,fire,10);assert.equal(weaponBlowMods(W(120),20,p,ally),20);assert.equal(weaponBlowMods(W(120),20,p,foe()),22);
  hit(p,{target:ally});assert.equal(uses(p),u);near(power(p),1,'ally hit opened Flow');hit(p);const v=uses(p);near(power(p,ally),1);landOn(p,{target:ally});assert.equal(uses(p),v);}
});
test('1.0.1 Everflame Torch breaks the stance; Dwarven Pistolet keeps it',async()=>{
  const p=await boot(mk());for(const l of [{templateIndex:701},{templateIndex:9,esArtifact:'everflame-torch'}]){p.lightSource=l;assert.equal(castSpeedModsPct(p),0);}
  p.lightSource=null;p.equip.slots[19]=W(562);assert.ok(castSpeedModsPct(p)>0);
});
test('pausing cannot run out the window',async()=>{
  const p=await boot(mk());tellPlayerCast(p,fire,10);T+=600000;assert.equal(weaponBlowMods(W(120),20,p,foe()),22);
});
test('HUD chip follows stance, settings and unload; all hooks removed on unload',async()=>{
  const p=await boot(mk());assert.equal(getModStatusChips().length,1);hit(p);assert.match(JSON.stringify(getModStatusChips()),/Flow/);
  p.equip.slots[21]=W(113);adv(1);assert.equal(getModStatusChips().length,0);p.equip.slots[21]=null;adv(1);assert.equal(getModStatusChips().length,1);
  set('showChip',false);adv(1);assert.equal(getModStatusChips().length,0);set('showChip',true);adv(1);
  p.customSkills[S].value=42;tellPlayerCast(p,fire,10);await ldr.unloadModPlugins();
  near(castSpeedModsPct(p),0);assert.equal(weaponBlowMods(W(120),20,p,foe()),20);assert.equal(getModStatusChips().length,0);assert.equal(getSkillDef(S)??null,null);
  await ldr.loadActiveModPlugins();assert.equal(skillValue(p,S),42,'skill kept');
});
test('l10n: every key used exists and texts match',()=>{
  const en=JSON.parse(files['locales.json']).en;const used=new Set([...(files['plugin.js']+JSON.stringify(manifest)).matchAll(/fh\.[A-Za-z.]*[A-Za-z]/g)].map(m=>m[0]));
  assert.deepEqual([...used].sort(),Object.keys(en).sort());
});
