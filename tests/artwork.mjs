import vm from 'node:vm';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const nodes=new Map();
const context=vm.createContext({Date,Map,setTimeout,clearTimeout,document:{querySelector(selector){return nodes.get(selector);},querySelectorAll(){return [];}},console});
vm.runInContext(readFileSync('artwork.js','utf8')+'\n'+readFileSync('app.js','utf8').split("$$('.tab').forEach")[0],context);
const run=s=>vm.runInContext(s,context);
run('state=defaultState(); state.matchDate="2026-10-08"; state.players=Array.from({length:15},(_,i)=>({id:"p"+i,name:"Jogador "+i,rating:3,available:true,team:["A","B","C"][i%3]}));');
for(const [selector,value] of [['#artStart','21:30'],['#artEnd','23:00'],['#artVenue','GOL Esportes'],['#artAddress','Rua Cerro Azul, 3']])nodes.set(selector,{value});
const data=run('artworkData()');assert.equal(data.date,'2026-10-08');assert.equal(data.teams.length,3);assert.equal(data.teams[0].players.length,5);
run('state.players[0].team=null;');assert.throws(()=>run('artworkData()'),/Distribua/);run('state.players[0].team="A";state.players[0].fixedGoalkeeper=true;state.players[0].photoKey="players/p0/photo";');
const photoData=run('artworkData()');assert.equal(photoData.teams[0].players[0].photoUrl,'/player-photos/players/p0/photo');assert.equal(photoData.teams[0].players[0].fixedGoalkeeper,true);
const logo={width:500,height:500}, portrait={width:600,height:900}, landscape={width:1200,height:600}, square={width:500,height:500};
const drawn=[],texts=[];
const gradient={addColorStop(){}};
context.ctx={createLinearGradient:()=>gradient,createRadialGradient:()=>gradient,beginPath(){},roundRect(){},fill(){},stroke(){},fillRect(){},save(){},restore(){},translate(){},rotate(){},measureText(value){return {width:value.length*8};},fillText(value){texts.push(value);},drawImage(...args){drawn.push(args);}};
context.poster=photoData;context.images={logo,photos:new Map([['p0',portrait],['p3',landscape],['p6',square]])};
run('drawTeamArtwork(ctx,poster,images);');
assert.deepEqual(drawn,[
  [logo,62,78,180,180],
  [portrait,69,788,44,66],
  [landscape,58,910.5,66,33],
  [square,58,1000,66,66]
],'preserves the entire photograph and centers it inside the square frame');
assert.ok(texts.includes('J9'),'initials replace missing photos');
assert.ok(texts.includes('GOLEIRO FIXO'));assert.ok(texts.includes('08/10/2026'));assert.ok(texts.includes('21:30 ÀS 23:00'));assert.ok(texts.includes('3 TIMES · 9 JOGOS DE 10 MINUTOS'));
assert.equal(context.ctx.imageSmoothingQuality,'high');
console.log('Passed: active roster/date, assigned teams validation, square framing of full photos, goalkeeper label, metadata and high quality image scaling.');
texts.length=0;
context.poster={...photoData,date:'2026-12-20'};
run('drawTeamArtwork(ctx,poster,images);');
assert.ok(texts.includes('3 TIMES · 12 JOGOS'));
assert.ok(!texts.some(text=>text.includes('10 MINUTOS')));
