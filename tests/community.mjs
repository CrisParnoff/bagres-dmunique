import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const backend=vm.createContext({Response,Request,URL,console,TextEncoder,crypto:globalThis.crypto});
vm.runInContext(readFileSync('dist/server/index.js','utf8').replace('export default {','const worker = {').replace('const isAdmin = signedSession;', 'let isAdmin = signedSession;'),backend);
vm.runInContext('isAdmin=async request=>request.headers.get("X-Test-Admin")==="yes";',backend);
let version=1;
let state={players:['a','b','c'].map(id=>({id,name:id,rating:3,stats:{}})),matches:[{id:'m',date:'2026-11-12',teamA:['a'],teamB:['b','c'],scoreA:2,scoreB:1,teamAName:'A',teamBName:'B'}],rounds:[],teamAName:'A',teamBName:'B',matchDate:'2026-11-12',aiSettings:{key:'secret'}};
const env={DB:{prepare(sql){let args;return {bind(...values){args=values;return this;},async first(){return {data:JSON.stringify(state),version};},async run(){if(args[1]!==version)return {meta:{changes:0}};state=JSON.parse(args[0]);version++;return {meta:{changes:1}};}};}}};
backend.env=env;
async function req(action,extra={},admin=false,origin='https://test.example'){
 const request=new Request('https://test.example/api/voting',{method:'POST',headers:{'Content-Type':'application/json',Origin:origin,...(admin?{'X-Test-Admin':'yes'}:{})},body:JSON.stringify({action,date:'2026-11-12',...extra})});backend.request=request;return vm.runInContext('worker.fetch(request,env)',backend);
}
assert.equal((await req('open')).status,403);
assert.equal((await req('open',{},true)).status,200);
assert.equal((await req('vote',{voter:'outside',mvp:'a',bagre:'b'})).status,400);
assert.equal((await req('vote',{voter:'a',mvp:'a',bagre:'b'},false,'https://evil.example')).status,403);
assert.equal((await req('vote',{voter:'a',mvp:'a',bagre:'b'})).status,400);
assert.equal((await req('vote',{voter:'a',mvp:'b',bagre:'a'})).status,400);
const concurrent=await Promise.all([req('vote',{voter:'a',mvp:'b',bagre:'c'}),req('vote',{voter:'b',mvp:'a',bagre:'c'})]);
assert.ok(concurrent.every(r=>r.status===200));assert.equal(Object.keys(state.voting['2026-11-12'].ballots).length,2);
assert.equal((await req('vote',{voter:'a',mvp:'c',bagre:'b'})).status,409);
backend.request=new Request('https://test.example/api/voting');let view=await (await vm.runInContext('worker.fetch(request,env)',backend)).json();assert.equal(view.total,2);assert.equal(view.results.length,0);assert.equal(view.leaders.bagre.length,0);assert.equal(view.ballots,undefined);
backend.sample=state;assert.equal(vm.runInContext('withoutPrivate(sample).voting',backend),undefined);assert.equal(vm.runInContext('publicState(sample).voting',backend),undefined);
assert.equal((await req('remove',{voter:'a'})).status,403);
assert.equal((await req('remove',{voter:'a'},true)).status,200);assert.equal(Object.keys(state.voting['2026-11-12'].ballots).length,1);
assert.equal((await req('vote',{voter:'a',mvp:'c',bagre:'b'})).status,200);
assert.equal((await req('close',{},true)).status,200);assert.equal((await req('vote',{voter:'c',mvp:'a',bagre:'b'})).status,409);
assert.equal((await req('open',{},true)).status,200);assert.equal(Object.keys(state.voting['2026-11-12'].ballots).length,2);
backend.request=new Request('https://test.example/api/state',{method:'PUT',headers:{'Content-Type':'application/json',Origin:'https://test.example','X-Test-Admin':'yes'},body:JSON.stringify({expectedVersion:version,state:{...state,voting:{}}})});
assert.equal((await vm.runInContext('worker.fetch(request,env)',backend)).status,200);assert.equal(Object.keys(state.voting['2026-11-12'].ballots).length,2);
await vm.runInContext('saveAiSettings(env,{prompt:"new"})',backend);assert.equal(Object.keys(state.voting['2026-11-12'].ballots).length,2);assert.equal(state.aiSettings.key,'secret');
// Daily records group appearances and exclude open rounds.
const front=vm.createContext({console,Date,Map,Set,document:{querySelector:()=>null,querySelectorAll:()=>[]}});
vm.runInContext(readFileSync('app.js','utf8').split("$$('.tab').forEach")[0],front);
vm.runInContext(`state=defaultState();state.players=[{id:'a',name:'A'}];state.matches=[
{date:'2026-11-01',teamA:['a'],teamB:['b'],scoreA:2,scoreB:0,contributions:{a:{goals:2,assists:1}}},
{date:'2026-11-08',teamA:['a'],teamB:['b'],scoreA:1,scoreB:1,contributions:{a:{goals:1}}},
{date:'2026-11-12',teamA:['a'],teamB:['b'],scoreA:0,scoreB:1,contributions:{}},
{date:'2026-11-19',roundId:'open',teamA:['a'],teamB:['b'],scoreA:9,scoreB:0,contributions:{a:{goals:9}}}];`,front);
let stats=vm.runInContext('playerRunStats("a")',front);assert.equal(stats.best.unbeaten,2);assert.equal(stats.current.unbeaten,0);assert.equal(stats.best.goals,2);assert.equal(stats.maxGoals,2);assert.equal(stats.lastDate,'2026-11-12');
vm.runInContext(`state.rounds=[{id:'open',date:'2026-11-19',closed:true,championTeam:'A',teams:{A:['a'],B:['b'],C:['c']},keepers:{},contributions:{a:{goals:5,assists:3}}}];`,front);
stats=vm.runInContext('playerRunStats("a")',front);assert.equal(stats.current.win,1);assert.equal(stats.maxGoals,5);assert.equal(stats.maxAssists,3);
console.log('Passed: voting permissions, duplicates, concurrent writes, partial privacy, removal/revote, close/reopen, preservation and daily streaks/records.');

// Award publication is atomic, admin-only and validates leaders on the server.
state.matches[0].mvpPlayerId=null;state.matches[0].bolaMurchaPlayerId=null;
state.voting['2026-11-12']={status:'open',participants:state.players.map(({id,name})=>({id,name})),ballots:{a:{mvp:'b',bagre:'c'},b:{mvp:'b',bagre:'c'}}};
assert.equal((await req('close')).status,403);
assert.equal((await req('close',{},true)).status,200);
assert.equal(state.matches[0].mvpPlayerId,'b');assert.equal(state.matches[0].bolaMurchaPlayerId,'c');
assert.equal((await req('awards',{mvp:'a',bagre:'c'},true)).status,409);
await req('open',{},true);state.voting['2026-11-12'].ballots.b={mvp:'a',bagre:'c'};
await req('close',{},true);assert.equal(state.voting['2026-11-12'].awards,undefined);
assert.equal((await req('awards',{mvp:'a',bagre:'c'})).status,403);
assert.equal((await req('awards',{mvp:'a',bagre:'c'},true)).status,200);
assert.equal(state.matches[0].mvpPlayerId,'a');assert.equal(state.matches[0].bolaMurchaPlayerId,'c');
state.rounds=[{id:'r',date:'2026-11-12',closed:true,teams:{A:['a'],B:['b'],C:['c']}}];state.matches[0].roundId='r';
assert.equal((await req('awards',{mvp:'b',bagre:'c'},true)).status,200);
assert.equal(state.rounds[0].mvpPlayerId,'b');assert.equal(state.rounds[0].bolaMurchaPlayerId,'c');
assert.equal(state.matches[0].mvpPlayerId,'a','round games must not get individual awards');
console.log('Passed: automatic awards, tied leader selection, admin checks, invalid winner rejection and three-team award placement.');

// The commission gets one editable ballot in addition to participants' ballots.
state.voting['2026-11-12']={status:'open',participants:state.players.map(({id,name})=>({id,name})),ballots:{}};
const choice={mvp:'b',bagre:'c'};
assert.equal((await req('commission',choice)).status,403);
assert.equal((await req('vote',{voter:'commission',...choice})).status,400);
assert.equal((await req('commission',{mvp:'outside',bagre:'c'},true)).status,400);
assert.equal((await req('vote',{voter:'a',...choice})).status,200);
assert.equal((await req('vote',{voter:'b',mvp:'a',bagre:'a'})).status,200);
view=await (await req('commission',choice,true)).json();
assert.equal(view.total,3);
assert.deepEqual(view.voted,['a','b']);
assert.equal(view.commissionVoted,true);
assert.equal(view.commissionBallot,undefined);
assert.deepEqual(view.leaders,{mvp:[],bagre:[]});
assert.deepEqual(view.results,[]);
assert.equal((await req('remove-commission')).status,403);
view=await (await req('remove-commission',{},true)).json();
assert.equal(view.total,2);
assert.equal(view.commissionVoted,false);
await req('commission',choice,true);
view=await (await req('commission',{mvp:'a',bagre:'a'},true)).json();
assert.equal(view.total,3,'replacing the commission ballot must not add a vote');
view=await (await req('close',{},true)).json();
assert.deepEqual(view.awards,{mvp:'a',bagre:'a'});
assert.deepEqual(view.results.find(row=>row.id==='a'),{id:'a',name:'a',mvp:2,bagre:2});
assert.equal((await req('commission',choice,true)).status,409);
assert.equal((await req('remove-commission',{},true)).status,409);
console.log('Passed: commission ballot permissions, replacement, removal, privacy and counting.');
