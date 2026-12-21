import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const nodes = new Map();
function node(selector) {
  if (!nodes.has(selector)) nodes.set(selector,{ value:'',innerHTML:'',textContent:'',style:{}, dataset:{},className:'',disabled:false,required:false, classList:{add(){},remove(){},toggle(){}},querySelectorAll(){return [];},addEventListener(){},focus(){},reset(){},scrollIntoView(){},setAttribute(){} });
  return nodes.get(selector);
}
const context = vm.createContext({console,structuredClone,Map,Set,Date,setTimeout,clearTimeout,document:{querySelector:node,querySelectorAll(){return [];}},localStorage:{getItem(){return null;}},confirm:()=>true});
const app = readFileSync('app.js','utf8').split("$$('.tab').forEach")[0];
vm.runInContext(app,context);
const run = code => vm.runInContext(code,context);
run(`globalThis.realRender = render; persist = async () => true; showToast = message => {globalThis.lastToast=message;}; render = () => {}; adminMode = true;`);
function fixture(count) {
  run(`state = defaultState(); state.matchDate = "2026-10-07"; state.players = Array.from({length:${count}},(_,i)=>({id:"p"+i,name:"Jogador "+i,rating:1+i%5,available:true,team:null,stats:emptyStats()}));`);
}
fixture(14); assert.equal(run('activeTeamKeys().length'),2); run('autoBalance()'); assert.equal(run('teamPlayers("A").length'),7); assert.equal(run('teamPlayers("C").length'),0);
for (const n of [15,16,17,18,21]) {
  fixture(n); run('state.players[0].fixedGoalkeeper = true; state.players[1].fixedGoalkeeper = true; state.players[2].fixedGoalkeeper = true; autoBalance();');
  assert.equal(run('activeTeamKeys().length'),3);
  assert.ok(run('Math.max(...activeTeamKeys().map(k=>teamPlayers(k).length))-Math.min(...activeTeamKeys().map(k=>teamPlayers(k).length))<=1'));
  assert.ok(run('activeTeamKeys().every(k=>teamPlayers(k).filter(p=>p.fixedGoalkeeper).length===1)'));
}
// Manual swaps support every pair, including selecting C first or second.
for (const [first,second] of [['A','B'],['B','A'],['A','C'],['C','A'],['B','C'],['C','B']]) {
  fixture(15); run('autoBalance(); selectedSwapId=null;');
  const a=run(`teamPlayers("${first}")[0].id`), b=run(`teamPlayers("${second}")[0].id`);
  run(`selectSwap("${a}"); selectSwap("${b}");`);
  assert.equal(run(`state.players.find(p=>p.id==="${a}").team`),second);
  assert.equal(run(`state.players.find(p=>p.id==="${b}").team`),first);
  assert.equal(run('selectedSwapId'),null);
}
fixture(15); run('autoBalance(); selectedSwapId=null;');
const cancelId=run('teamPlayers("C")[0].id'); run(`selectSwap("${cancelId}"); selectSwap("${cancelId}");`);
assert.equal(run('selectedSwapId'),null,'C selection can be cancelled');
// Prevent a swap that would put two fixed keepers together.
fixture(15); run('state.players[0].fixedGoalkeeper=true; state.players[1].fixedGoalkeeper=true; autoBalance(); selectedSwapId=null;');
const keeperTeam=run('state.players[0].team'), otherTeam=run('state.players[1].team');
const outfieldId=run(`teamPlayers("${otherTeam}").find(p=>!p.fixedGoalkeeper).id`);
run(`selectSwap("p0"); selectSwap("${outfieldId}");`);
assert.equal(run('state.players[0].team'),keeperTeam);
assert.equal(run(`state.players.find(p=>p.id==="${outfieldId}").team`),otherTeam);
// A single goalkeeper gets weight 5 regardless of their outfield rating.
fixture(15);
run('state.players[0].rating=1; state.players[0].fixedGoalkeeper=true; autoBalance();');
assert.equal(run('balanceWeight(state.players[0])'),5);
assert.equal(run('state.players[0].rating'),1,'outfield rating is unchanged');
assert.equal(run('teamTotal(state.players[0].team)'),run('teamPlayers(state.players[0].team).reduce((sum,p)=>sum+(p.fixedGoalkeeper?5:p.rating),0)'));
run('state.players[1].fixedGoalkeeper=true; autoBalance();');
assert.equal(run('balanceWeight(state.players[0])'),0,'multiple keepers retain previous handling');
// Reproduce the supplied roster: old sums were 12, 15, 15 excluding Cris.
fixture(15);
run('const ratings=[5,2,3,2,3,5,4,2,1,3,4,5,2,1,3]; state.players.forEach((p,i)=>p.rating=ratings[i]); state.players[2].fixedGoalkeeper=true; autoBalance();');
assert.equal(run('balanceWeight(state.players[2])'),5);
assert.ok(run('Math.max(...activeTeamKeys().map(teamTotal))-Math.min(...activeTeamKeys().map(teamTotal))<=2'));
fixture(15); run('state.players[0].fixedGoalkeeper = true; autoBalance(); globalThis.round = ensureRound();');
assert.equal(run('new Set(Object.values(round.teams).flat()).size'),15);
run(`roundSchedule.forEach((pair,index)=>{ const [a,b]=pair.split('-'); state.matches.push({id:'m'+index,date:round.date,roundId:round.id,scheduleIndex:index,teamAKey:a,teamBKey:b,teamAName:round.names[a],teamBName:round.names[b],teamA:round.teams[a].slice(),teamB:round.teams[b].slice(),goalkeeperAId:round.keepers[a],goalkeeperBId:round.keepers[b],scoreA:a==='A'?2:1,scoreB:b==='A'?2:1,contributions:{}}); });`);
assert.ok(run('roundStandings(round).every(row=>row.games===6)'));
assert.equal(run('roundStandings(round)[0].key'),'A'); assert.equal(run('roundStandings(round)[0].points'),18);
assert.equal(run('rankingStatsForMatches(state.matches).get("p0").games'),0,'unclosed day stays out of ranking');
run(`Object.values(round.teams).flat().forEach(id=>round.contributions[id]={goals:0,assists:0}); const scorer=round.teams.A.find(id=>id!==round.keepers.A); globalThis.scorer=scorer; round.contributions[scorer]={goals:4,assists:2}; round.contributions.p0={goals:1,assists:1}; round.mvpPlayerId=scorer; round.bolaMurchaPlayerId=round.teams.B[0]; round.championTeam='A'; round.closed=true;`);
assert.equal(run('rankingStatsForMatches(state.matches).get(scorer).goals'),4);
assert.equal(run('rankingStatsForMatches(state.matches).get(scorer).assists'),2);
assert.equal(run('rankingStatsForMatches(state.matches).get(scorer).wins'),1);
assert.equal(run('rankingStatsForMatches(state.matches).get(scorer).games'),1);
assert.equal(run('rankingStatsForMatches(state.matches).get(round.teams.B[0]).losses'),1);
assert.equal(run('rankingStatsForMatches(state.matches).get(round.teams.B[0]).wins'),0);
assert.equal(run('rankingStatsForMatches(state.matches).get(scorer).mvps'),1);
assert.equal(run('rankingStatsForMatches(state.matches).get("p0").goalkeeperGames'),1);
assert.equal(run('rankingStatsForMatches(state.matches).get("p0").goalkeeperConceded'),6);
assert.equal(run('rankingStatsForMatches(state.matches).get("p0").lineGames'),0);
assert.equal(run('rankingStatsForMatches(state.matches).get("p0").lineGoals'),0);
assert.equal(run('rankingStatsForMatches(state.matches).get("p0").goals'),1,'general totals include keeper goals but line averages exclude them');
run('rebuildStats()'); assert.equal(run('state.players.find(p=>p.id===scorer).stats.goals'),4);
// A month filtered to other matches must not inherit round contributions.
assert.equal(run('rankingStatsForMatches([]).get(scorer).goals'),0);
// Old two-team history still counts normally.
run(`state.matches.push({id:'old',date:'2026-09-01',teamAName:'A',teamBName:'B',teamA:['p0'],teamB:[scorer],scoreA:1,scoreB:0,contributions:{p0:{goals:1,assists:0}},mvpPlayerId:'p0',bolaMurchaPlayerId:scorer});`);
assert.equal(run('rankingStatsForMatches(state.matches.filter(m=>m.id==="old")).get("p0").goals'),1);
assert.equal(run('rankingStatsForMatches(state.matches.filter(m=>m.id==="old")).get("p0").lineGames'),1);
// Backend checks saved snapshots, schedule indexes, final champion and no double counting.
let worker = readFileSync('server/worker.template.mjs','utf8').replace('__HTML_CONTENT__','""').replace('__CSS_CONTENT__','""').replace('__APP_CONTENT__','""').replace('export default {','const worker = {');
const backend = vm.createContext({console}); vm.runInContext(worker,backend);
const valid = data => {backend.sample = structuredClone(data); return vm.runInContext('validState(sample)',backend);};
const sample = run('structuredClone(state)'); assert.ok(valid(sample));
const mutate = change => {const data=structuredClone(sample); change(data); return data;};
assert.equal(valid(mutate(s=>s.rounds[0].championTeam='B')),false,'nonleader cannot be champion');
assert.equal(valid(mutate(s=>s.matches[0].scheduleIndex=s.matches[1].scheduleIndex)),false);
assert.equal(valid(mutate(s=>s.matches[0].contributions={p0:{goals:1,assists:0}})),false,'match-level contributions forbidden for aggregated round');
assert.equal(valid(mutate(s=>s.matches.pop())),true,'old ordinary game independent of round');
assert.equal(valid(mutate(s=>s.matches.shift())),false,'closed round must have all nine');
assert.equal(valid(mutate(s=>s.rounds[0].contributions.p0.goals=99)),false);
assert.ok(valid(mutate(s=>{s.rounds[0].mvpPlayerId='fora';s.rounds[0].bolaMurchaPlayerId='fora';s.matches.find(m=>m.id==='old').bolaMurchaPlayerId='fora';})),'awards may go to someone outside the lineup');
assert.equal(valid(mutate(s=>{s.rounds[0].bolaMurchaPlayerId='id inválido';})),false);
assert.equal(valid(mutate(s=>{s.rounds[0].mvpPlayerId=null;})),true,'closed round can await voting');
backend.sample=sample; const pub=vm.runInContext('publicState(sample)',backend); assert.equal(pub.players[0].rating,undefined); assert.equal(pub.matches[0].roundId,sample.rounds[0].id);
// Draws leave a tie; only one chosen tied team is champion.
const drawDay = mutate(s=>{s.matches.filter(m=>m.roundId).forEach(m=>{m.scoreA=2;m.scoreB=2;});s.rounds[0].championTeam='C';}); assert.ok(valid(drawDay));
// Reopening removes stats and awards; changing rosters after save doesn't rewrite participants.
run('round.closed=false; round.championTeam=null; state.players.forEach(p=>p.team="B");');
assert.equal(run('rankingStatsForMatches(state.matches.filter(m=>m.roundId)).get(scorer).goals'),0);
assert.equal(run('entryPlayers("A").length'),5);
run('state.matches = state.matches.filter(m=>m.roundId);');
// Smoke render both public/admin round panel against DOM contract.
run('renderRound(); adminMode=false; renderRound();');
assert.ok(node('#roundPanel').innerHTML.includes('9 jogos de 10 minutos'));
assert.ok(!node('#roundPanel').innerHTML.includes('<th>Pontos</th>'));
assert.ok(node('#roundStandingsFooter').innerHTML.includes('<th>Pontos</th>'));
assert.ok(node('#roundStandingsFooter').innerHTML.includes('Vitória 3 · empate 1 · derrota 0'));
assert.ok(!node('#roundStandingsFooter').innerHTML.includes('standings-champion'));
assert.ok(!node('#roundPanel').innerHTML.includes('data-round-game="0" class="round-game"><input'));
node('#annualRankingSort').value = 'goals';
run('adminMode=true; realRender(); adminMode=false; realRender();');
// Close a tied day, reject missing tiebreak winner, and count only one title.
run('adminMode=true; state.matches.forEach(m=>{m.scoreA=2;m.scoreB=2;});');
// The Bagre may be someone outside the lineup (confirmed in the UI).
run('state.players.push({id:"p99",name:"Visitante",rating:3,available:false,team:null,stats:emptyStats()});');
run('round.mvpPlayerId=null; round.bolaMurchaPlayerId=null');
node('#roundChampion').value = '';
await run('closeRound()'); assert.equal(run('currentRound().closed'),false);
node('#roundChampion').value = 'C';
await run('closeRound()'); assert.equal(run('currentRound().closed'),true);
assert.equal(run('currentRound().championTeam'),'C');
assert.equal(run('rankingStatsForMatches(state.matches).get(currentRound().teams.C[0]).wins'),1);
assert.equal(run('rankingStatsForMatches(state.matches).get(currentRound().teams.A[0]).wins'),0);
assert.ok(valid(run('structuredClone(state)')));
assert.equal(run('currentRound().bolaMurchaPlayerId') ?? null,null,'round can close before voting');
run('currentRound().bolaMurchaPlayerId="p99"');
assert.equal(run('rankingStatsForMatches(state.matches).get("p99").bolaMurchas'),1,'historical awards are counted');
// Renaming changes the active round's nine fixtures and champion name only.
const savedScores = run('JSON.stringify(state.matches.map(m=>[m.scoreA,m.scoreB]))');
run('updateTeamName("A","Equipe Quinha"); updateTeamName("B","Equipe Cão"); updateTeamName("C","Amarelo");');
assert.equal(run('currentRound().names.A'),'Equipe Quinha');
assert.equal(run('currentRound().names.B'),'Equipe Cão');
assert.ok(run('roundMatches(currentRound()).every(m=>m.teamAName===currentRound().names[m.teamAKey]&&m.teamBName===currentRound().names[m.teamBKey])'));
assert.equal(run('JSON.stringify(state.matches.map(m=>[m.scoreA,m.scoreB]))'),savedScores);
assert.ok(valid(run('structuredClone(state)')));
assert.ok(node('#roundPanel').innerHTML.includes('Equipe Quinha'));
assert.ok(node('#roundPanel').innerHTML.includes('Equipe Cão'));
const oldNames = run('JSON.stringify(currentRound().names)');
run('state.matchDate="2026-10-08"; updateTeamName("A","Outro dia");');
assert.equal(run('JSON.stringify(state.rounds[0].names)'),oldNames,'other days keep their historical names');
assert.ok(node('#roundPanel').innerHTML.includes('Outro dia'));
// Unsaved scores survive a name edit.
node('#roundPanel').querySelectorAll = () => [{dataset:{roundGame:'0'},elements:{scoreA:{value:'3'},scoreB:{value:'2'}}}];
run('updateTeamName("C","Novo nome");');
assert.ok(node('#roundPanel').innerHTML.includes('name="scoreA" min="0" max="99" required value="3"'));
assert.ok(node('#roundPanel').innerHTML.includes('name="scoreB" min="0" max="99" required value="2"'));
node('#roundPanel').querySelectorAll = () => [];
run('adminMode=false; updateTeamName("A","Sem acesso");');
assert.equal(run('state.teamAName'),'Outro dia');
// No accidental element IDs introduced in code that are absent from HTML.
const html = readFileSync('index.html','utf8');
for (const id of ['teamCName','teamCList','teamCEmpty','teamCTotal','teamCCard','roundPanel','roundStandingsFooter','scoreFormTitle','scoreFormHelp']) assert.ok(html.includes(`id="${id}"`),id);
console.log('Passed: 2/3 teams, 15+ balancing, goalkeeper exclusion, 9-game schedule, day totals once, single champion/tie, reopening, legacy history, backend validation, public projection and render smoke.');

// Stats period filtering and chart agree with the existing rankings, without
// duplicating the aggregate contribution across nine games.
context.chartFixture = sample;
run('state=structuredClone(chartFixture);');
assert.equal(run('statsMatchesForPeriod("month","2026","2026-10").length'),9);
assert.equal(run('statsMatchesForPeriod("month","2026","2026-09").length'),1);
assert.equal(run('statsMatchesForPeriod("year","2025","2026-10").length'),0);
assert.equal(run('statsMatchesForPeriod("all","2025","2026-10").length'),10);
assert.equal(run('playerStatsTimeline(scorer,statsMatchesForPeriod("month","2026","2026-10")).length'),1);
assert.equal(run('playerStatsTimeline(scorer,statsMatchesForPeriod("month","2026","2026-10"))[0].goals'),4);
assert.equal(run('playerStatsTimeline(scorer,statsMatchesForPeriod("month","2026","2026-10"))[0].assists'),2);
assert.equal(run('playerStatsTimeline(scorer,statsMatchesForPeriod("month","2026","2026-10"))[0].games'),1);
assert.equal(run('playerStatsTimeline("absent",state.matches).length'),0);
run('state.rounds[0].closed=false;');
assert.equal(run('playerStatsTimeline(scorer,statsMatchesForPeriod("month","2026","2026-10")).length'),0);
run('state.rounds[0].closed=true; state.matches.push({id:"zero",date:"2026-10-09",teamA:[scorer],teamB:["p0"],scoreA:0,scoreB:0,contributions:{}});');
assert.equal(run('playerStatsTimeline(scorer,state.matches).at(-1).goals'),0);
assert.equal(run('playerStatsTimeline(scorer,state.matches).at(-1).assists'),0);
assert.equal(run('playerStatsTimeline(scorer,state.matches)[0].date'),'2026-09-01');
run('renderStatsChart(state.players.find(p=>p.id===scorer),statsMatchesForPeriod("month","2026","2026-10"));');
assert.ok(node('#playerStatsChart').innerHTML.includes('<svg'));
assert.ok(node('#playerStatsChart').innerHTML.includes('Ver números por data'));
assert.ok(node('#playerStatsChart').innerHTML.includes('tabindex="0" role="button"'));
run('renderStatsChart(state.players[0],[]);');
assert.ok(!node('#playerStatsChart').innerHTML.includes('<svg'));
run('adminMode=true;');
node('#playerStatsSelect').value=run('scorer');
node('#playerStatsPeriod').value='month'; node('#playerStatsMonth').value='2026-10';
run('renderPlayerStats();');
assert.ok(node('#playerStatsProfile').innerHTML.includes('outubro de 2026'));
assert.ok(node('#playerStatsChart').innerHTML.includes('<svg'));
node('#playerStatsPeriod').value='all';run('renderPlayerStats();');
assert.ok(node('#playerStatsProfile').innerHTML.includes('Histórico completo'));
console.log('Passed: month/year/all filters, chronological player series, closed day totals once, zero-goal dates, no-data chart, keyboard points and synchronized stats rendering.');

// Attack totals separate the player's historic role and respect period filters.
run('state=structuredClone(chartFixture); adminMode=true;');
node('#playerStatsSelect').value='p0'; node('#playerStatsPeriod').value='month'; node('#playerStatsMonth').value='2026-10';
run('renderPlayerStats();');
let grid=node('#playerStatsGrid').innerHTML;
let line=grid.split('<h4>NA LINHA</h4>')[1].split('</article>')[0];
let keeper=grid.split('<h4>COMO GOLEIRO FIXO</h4>')[1].split('</article>')[0];
assert.ok(line.includes('<dt>Gols</dt><dd>0</dd>'));
assert.ok(line.includes('<dt>Assistências</dt><dd>0</dd>'));
assert.ok(keeper.includes('<dt>Gols feitos</dt><dd>1</dd>'));
assert.ok(keeper.includes('<dt>Assistências</dt><dd>1</dd>'));
node('#playerStatsMonth').value='2026-09';run('renderPlayerStats();');
grid=node('#playerStatsGrid').innerHTML;
line=grid.split('<h4>NA LINHA</h4>')[1].split('</article>')[0];
keeper=grid.split('<h4>COMO GOLEIRO FIXO</h4>')[1].split('</article>')[0];
assert.ok(line.includes('<dt>Gols</dt><dd>1</dd>'));
assert.ok(keeper.includes('<dt>Gols feitos</dt><dd>0</dd>'));
console.log('Passed: line/goalkeeper goal and assist totals by period, preserving existing averages.');
// Monthly membership persists independently of availability and previous months.
run('state=structuredClone(chartFixture); state.monthlyMembers={}; adminMode=true; persist=async()=>true;');
node('#monthlyMembersMonth').value='2026-10';
assert.equal(await run('setMonthlyMember("p0",true,"2026-10")'),true);
assert.equal(await run('setMonthlyMember("p1",true,"2026-10")'),true);
assert.equal(await run('setMonthlyMember("p1",true,"2026-11")'),true);
assert.equal(run('state.monthlyMembers["2026-10"].length'),2);
assert.equal(run('state.monthlyMembers["2026-11"].length'),1);
assert.equal(await run('setMonthlyMember("p0",false,"2026-10")'),true);
assert.equal(run('state.monthlyMembers["2026-10"][0]'),'p1');
assert.equal(run('state.monthlyMembers["2026-11"].length'),1);
assert.equal(await run('setMonthlyMember("missing",true,"2026-10")'),false);
run('persist=async()=>false;');
assert.equal(await run('setMonthlyMember("p0",true,"2026-10")'),false);
assert.equal(run('state.monthlyMembers["2026-10"].length'),1,'failed save rolls back only that month');
assert.equal(await run('setMonthlyMember("p0",true,"2026-12")'),false);
assert.equal(run('Object.hasOwn(state.monthlyMembers,"2026-12")'),false);
run('renderMonthlyMembers();');assert.ok(node('#monthlyMembersList').innerHTML.includes('data-monthly-member'));
const memberships=run('JSON.stringify(state.monthlyMembers)');
run('adminMode=false; renderMonthlyMembers();');
assert.ok(!node('#monthlyMembersList').innerHTML.includes('data-monthly-member'));
assert.ok(node('#monthlyMembersList').innerHTML.includes('Não mensalista'));
assert.equal(await run('setMonthlyMember("p0",true,"2026-10")'),false);
assert.equal(run('JSON.stringify(state.monthlyMembers)'),memberships);
const membershipState=run('structuredClone(state)');assert.ok(valid(membershipState));
for(const invalid of [{'2026-13':['p0']},{'2026-10':['p0','p0']},{'2026-10':'p0'},{'2026-10':[null]}])assert.equal(valid({...membershipState,monthlyMembers:invalid}),false);
backend.sample=membershipState;
assert.equal(vm.runInContext('publicState(sample).monthlyMembers["2026-10"][0]',backend),'p1');
console.log('Passed: per-month membership, admin-only edits, public status, backend validation and failed-save rollback.');

// Monthly squad marker follows match month; preselection can be manually overridden.
run('state=structuredClone(chartFixture); adminMode=true; state.monthlyMembers={"2026-10":["p0"]}; state.matchDate="2026-10-22"; state.players.forEach(p=>{p.available=false;});');
assert.equal(run('selectMatchMonthlyMembers()'),1);
assert.equal(run('state.players.find(p=>p.id==="p0").available'),true);
run('state.players.find(p=>p.id==="p0").available=false; renderSquad();');
assert.equal(run('state.players.find(p=>p.id==="p0").available'),false);
assert.ok(node('#squadList').innerHTML.includes('Mensalista no mês da partida'));
run('state.matchDate="2026-11-05"; renderSquad();');
assert.ok(!node('#squadList').innerHTML.includes('Mensalista no mês da partida'));
assert.equal(run('selectMatchMonthlyMembers()'),0);
console.log('Passed: monthly squad markers, period selection and manual absence override.');

// Home counts one ordinary game plus a nine-match day as two games.
assert.equal(run('recordedGameCount([{id:"ordinary"}, ...Array.from({length:9},(_,i)=>({id:`game-${i}`,roundId:"day1"}))])'),2);
assert.equal(run('recordedGameCount([{id:"a"},{id:"b"},{roundId:"day1"},{roundId:"day1"},{roundId:"day2"}])'),4);
assert.equal(run('recordedGameCount([])'),0);
console.log('Passed: home game count groups each three-team round once.');
// Achievements use completed days, strict conceded thresholds and saved partnerships.
fixture(3);
run(`state.players[0].name='Guardião'; state.players[1].name='Parceiro'; state.matches=Array.from({length:5},(_,i)=>({id:'badge'+i,date:'2026-10-'+String(i+1).padStart(2,'0'),teamA:['p0','p1'],teamB:['p2'],scoreA:9,scoreB:7,goalkeeperAId:'p0',contributions:{p0:{goals:1,assists:1}},mvpPlayerId:'p0'}));`);
assert.equal(run('playerAchievements("p0").find(b=>b.key==="duo-win").unlocked'),true);
assert.ok(run('playerAchievements("p0").find(b=>b.key==="duo-win").extra').includes('Parceiro'));
assert.equal(run('playerAchievements("p0").find(b=>b.key==="keeper-conceded-8").unlocked'),true);
assert.equal(run('playerAchievements("p0").find(b=>b.key==="keeper-conceded-6").unlocked'),false);
assert.equal(run('playerAchievements("p0").find(b=>b.key==="keeper-goals-5").unlocked'),true);
assert.equal(run('playerAchievements("p0").find(b=>b.key==="line-goals-1").unlocked'),false);
node('#playerStatsSelect').value='p0'; node('#playerStatsPeriod').value='all'; run('renderPlayerStats();');
assert.ok(node('#playerStatsProfile').innerHTML.includes('Guardião da meta'));
assert.ok(node('#playerStatsChart').innerHTML.includes('Gols sofridos por data'));
assert.ok(node('#playerAchievements').innerHTML.includes('Dupla de respeito'));
run('state.matches[0].scoreB=20; state.matches[0].scoreA=0;');
assert.equal(run('playerAchievements("p0").find(b=>b.key==="duo-win").unlocked'),false,'correction relocks a medal');
run('state.matches.forEach(m=>{m.scoreA=0;m.scoreB=20;});');
assert.equal(run('playerAchievements("p0").find(b=>b.key==="duo-loss").unlocked'),true);
assert.equal(run('playerAchievements("p0").find(b=>b.key==="keeper-conceded-20").unlocked'),false,'less than means strictly below');
run('state=structuredClone(chartFixture);');
const badgeRoundPlayer=run('state.rounds[0].teams.A[0]');
context.badgeRoundPlayer=badgeRoundPlayer;
assert.equal(run('playerDayEntries(badgeRoundPlayer).filter(e=>e.date===state.rounds[0].date).length'),1,'nine games count once');
run('state.rounds[0].closed=false;');
assert.equal(run('playerDayEntries(badgeRoundPlayer).filter(e=>e.date===state.rounds[0].date).length'),0,'reopened rounds excluded');
console.log('Passed: keeper focus, chart, milestones, partners, strict thresholds, correction and single-day rounds.');

// Keeper ratings are independent of line ratings, private, and used only with full coverage.
for (const n of [10,15]) {
  fixture(n);
  run(`state.players.forEach((p,i)=>{p.rating=i===0?5:1+i%5;p.fixedGoalkeeper=i<activeTeamKeys().length;p.goalkeeperRating=i===0?1:i===1?5:3;}); autoBalance();`);
  assert.equal(run('balanceWeight(state.players[0])'),1);
  assert.equal(run('balanceWeight(state.players[1])'),5);
  assert.equal(run('state.players[0].rating'),5);
  assert.ok(run('activeTeamKeys().every(k=>teamPlayers(k).filter(p=>p.fixedGoalkeeper).length===1)'));
  assert.ok(run('activeTeamKeys().every(k=>teamTotal(k)===teamPlayers(k).reduce((sum,p)=>sum+(p.fixedGoalkeeper?goalkeeperRating(p):p.rating),0))'));
  assert.equal(run('goalkeeperBalanceLabel(state.players[0])'),'GK 1');
  run(`delete state.players[0].goalkeeperRating;`);
  assert.equal(run('balanceWeight(state.players[0])'),3,'legacy keeper defaults to three');
  run(`startEdit('p1');`);
  assert.equal(Number(nodes.get('#playerGoalkeeperRating').value),5);
  run('cancelEdit();');
  assert.equal(Number(nodes.get('#playerGoalkeeperRating').value),3);
  run(`state.players[0].fixedGoalkeeper=false;`);
  assert.equal(run('balanceWeight(state.players[0])'),5,'line mode uses line rating');
}
fixture(15); run('state.players[0].fixedGoalkeeper=true;state.players[0].goalkeeperRating=1;');
assert.equal(run('balanceWeight(state.players[0])'),5,'single keeper rule retained');
run('state.players[1].fixedGoalkeeper=true;');
assert.equal(run('balanceWeight(state.players[0])'),0,'two keepers for three teams retain neutral weight');
for (const value of [0,6,2.5,'3']) assert.equal(valid(mutate(s=>s.players[0].goalkeeperRating=value)),false);
assert.ok(valid(mutate(s=>s.players[0].goalkeeperRating=5)));
backend.sample=mutate(s=>s.players[0].goalkeeperRating=5);
assert.equal(vm.runInContext('publicState(sample).players[0].goalkeeperRating',backend),undefined,'keeper rating stays admin-only');
assert.match(vm.runInContext('balancePrompt({teams:["A","B"],names:{A:"A",B:"B"},players:[{name:"Keeper",rating:5,keeper:true}]},"","")',backend),/Keeper \| nível 5 \| goleiro fixo · nível no gol/);
console.log('Passed: independent keeper rating, full two/three-team coverage, defaults, editor, backend validation, private projection and AI prompt.');

fixture(6); run('state.players.forEach((p,i)=>{p.rating=[3,3,5,4,2,1][i];p.fixedGoalkeeper=i<2;p.goalkeeperRating=i===0?1:5;});autoBalance();');
assert.equal(run('Math.abs(teamTotal("A")-teamTotal("B"))'),2,'outfield allocation compensates different keeper strengths');

// Monthly highlights accept one full appearance; the annual ranking requires four.
run("\nstate=defaultState();\nstate.players=['Um jogo','Dois jogos','Tres jogos','Linha'].map((name,i)=>({id:'p'+i,name,stats:emptyStats()}));\nstate.matches=[];state.rounds=[];\nfor(const [keeper,date,conceded] of [['p0','2026-10-01',1],['p0','2026-09-01',1],['p1','2026-10-01',12],['p1','2026-10-08',19],['p2','2026-10-01',10],['p2','2026-10-08',15],['p2','2026-10-15',20]]) state.matches.push({date,teamA:[keeper],teamB:['p3'],scoreA:20,scoreB:conceded,goalkeeperAId:keeper,contributions:{}});\n$('#highlightsMonth').value='2026-10';renderHighlights();\nif(!$('#monthlyGoalkeepers').innerHTML.includes('Um jogo') || !$('#monthlyGoalkeepers').innerHTML.includes('Dois jogos'))throw Error('monthly highlight must include one and two appearances');\nif(!$('#monthlyGoalkeepers').innerHTML.includes('Tres jogos') || !$('#monthlyGoalkeepers').innerHTML.includes('15,00'))throw Error('three appearances excluded or wrong average');\n$('#annualRankingYear').value='2026';$('#annualRankingSort').value='goalkeeperAverage';adminMode=false;renderAnnualRanking();\nif($('#annualRankingBody').innerHTML.includes('Dois jogos') || $('#annualRankingPodium').innerHTML.includes('Um jogo'))throw Error('ranking minimum not enforced');\nif($('#annualRankingBody').innerHTML.includes('Tres jogos') || $('#annualRankingPodium').innerHTML.includes('Tres jogos'))throw Error('three games do not qualify for the annual ranking');\nstate.matches.push({date:'2026-11-05',teamA:['p2'],teamB:['p3'],scoreA:20,scoreB:14,goalkeeperAId:'p2',contributions:{}});renderAnnualRanking();\nif(!$('#annualRankingBody').innerHTML.includes('Tres jogos') || !$('#annualRankingPodium').innerHTML.includes('Tres jogos'))throw Error('four games must qualify for the annual ranking');\nstate.matches=state.matches.filter(m=>m.date!=='2026-11-05');renderHighlights();renderAnnualRanking();\nif($('#monthlyGoalkeepers').innerHTML==='' || $('#annualRankingBody').innerHTML!=='' || $('#annualRankingPodium').innerHTML!=='')throw Error('under four must leave table and podium empty');\nstate.matches=[];state.rounds=[{id:'day',date:'2026-10-20',closed:true,championTeam:'A',teams:{A:['p2'],B:['p0'],C:['p1']},keepers:{A:'p2',B:'p0',C:'p1'},contributions:{}}];\nfor(let i=0;i<9;i++)state.matches.push({roundId:'day',date:'2026-10-20',teamA:['p2'],teamB:['p0'],teamAKey:'A',teamBKey:'B',scoreA:1,scoreB:1});\nrenderHighlights();renderAnnualRanking();\nif(rankingStatsForMatches(state.matches).get('p2').goalkeeperGames!==1 || $('#monthlyGoalkeepers').innerHTML==='' || $('#annualRankingBody').innerHTML!=='')throw Error('short games counted instead of full round');\nstate.matches=[];state.rounds=[];renderHighlights();if($('#monthlyGoalkeepers').innerHTML!=='')throw Error('empty month must have no highlighted keeper');\n");
console.log('Passed: one monthly appearance, four annual appearances, rounds counted once and empty month.');

// The annual ranking is public, preserves annual adjustments, and only admins edit.
run("\nstate=defaultState();\nstate.players=[{id:'p',name:'Gabriel',stats:emptyStats(),manualStatsByYear:{'2026':{goals:2}}},{id:'q',name:'Arthur',stats:emptyStats()}];\nstate.matches=[\n{date:'2026-10-01',teamA:['p'],teamB:['q'],scoreA:2,scoreB:1,contributions:{p:{goals:2,assists:0}}},\n{date:'2026-11-01',teamA:['p'],teamB:['q'],scoreA:3,scoreB:1,contributions:{p:{goals:3,assists:0}}},\n{date:'2025-11-01',teamA:['p'],teamB:['q'],scoreA:90,scoreB:1,contributions:{p:{goals:90,assists:0}}}\n];\n$('#annualRankingYear').value='2026';$('#annualRankingSort').value='goals';adminMode=false;\nrenderAnnualRanking();\nconst pub=$('#annualRankingBody').innerHTML;\nif(!pub.includes('<td>7</td>'))throw Error('annual public total omitted games or manual stats');\nif(pub.includes('data-edit-stats'))throw Error('public edit button leaked');\nadminMode=true;renderAnnualRanking();\nif(!$('#annualRankingBody').innerHTML.includes('data-edit-stats'))throw Error('admin editing unavailable');\nadminMode=false;$('#annualRankingYear').value='2025';renderAnnualRanking();\nif(!$('#annualRankingBody').innerHTML.includes('<td>90</td>'))throw Error('year selection failed');\n$('#highlightsMonth').value='2026-11';renderHighlights();\nif(!$('#monthlyGoals').innerHTML.includes('<strong>3</strong>'))throw Error('highlights stopped using selected month');\n\n");
backend.sample={rounds:[],matches:[],players:[{id:'p',name:'Gabriel',rating:5,goalkeeperRating:4,stats:{},manualStats:{goals:1},manualStatsByYear:{'2026':{goals:2}}}]};
assert.equal(vm.runInContext('publicState(sample).players[0].manualStatsByYear["2026"].goals',backend),2);
assert.equal(vm.runInContext('publicState(sample).players[0].rating',backend),undefined);
assert.equal(vm.runInContext('publicState(sample).players[0].goalkeeperRating',backend),undefined);
console.log('Passed: public annual ranking, year selection, manual totals, admin editing, monthly highlights and private ratings.');

// Admin monthly payment controls, overrides and persistence failures.
await run("(async()=>{\nstate=defaultState();\nstate.players=[{id:\"p1\",name:\"Mota\",stats:emptyStats()},{id:\"p2\",name:\"Kauê\",stats:emptyStats()}];\nstate.monthlyMembers={\"2026-11\":[\"p1\",\"p2\"],\"2026-12\":[\"p1\"]};\ncurrentMonthValue=()=>\"2026-11\";\ncashLedger={balance:100,entries:[{date:\"2026-11-02\",description:\"Mota\",category:\"Mensalidade\",value:100}]};\nconst check=(ok,message)=>{if(!ok)throw Error(message);};\nadminMode=false;\ncheck(cashPaymentPaid(state.players[0],\"2026-11\",cashLedger.entries),\"spreadsheet recognition\");\ncheck(!cashPaymentSection().includes(\"data-cash-payment\"),\"public buttons hidden\");\ncheck(!await setCashPayment(\"p2\",true,\"2026-11\"),\"public mutation denied\");\nadminMode=true;\ncheck(cashPaymentSection().includes('data-cash-payment=\"p1\"'),\"admin buttons\");\npersist=async()=>true;showToast=()=>{};\ncheck(await setCashPayment(\"p2\",true,\"2026-11\"),\"save paid\");\ncheck(state.monthlyPayments[\"2026-11\"].p2===true,\"paid flag\");\ncheck(await setCashPayment(\"p1\",false,\"2026-11\"),\"mark spreadsheet payer pending\");\ncheck(!cashPaymentPaid(state.players[0],\"2026-11\",cashLedger.entries),\"manual pending overrides spreadsheet\");\ncheck(!cashPaymentPaid(state.players[1],\"2026-12\",[]),\"month isolation\");\ncheck(!await setCashPayment(\"p2\",true,\"2026-12\"),\"nonmember denied\");\ncheck(!await setCashPayment(\"p1\",true,\"2026-13\"),\"bad month denied\");\nconst saved=JSON.stringify(state.monthlyPayments);\npersist=async()=>false;\ncheck(!await setCashPayment(\"p1\",true,\"2026-11\"),\"failed save result\");\ncheck(JSON.stringify(state.monthlyPayments)===saved,\"rollback preserves month\");\npersist=async()=>{throw Error(\"offline\");};\ncheck(!await setCashPayment(\"p1\",true,\"2026-12\"),\"throw result\");\ncheck(JSON.stringify(state.monthlyPayments)===saved,\"rollback new month\");\npersist=async()=>true;cashLedger=null;\nrenderCashInsights();\ncheck($(\"#cashInsights\").innerHTML.includes('data-cash-payment=\"p1\"'),\"controls without ledger\");\nlet finishSave;persist=()=>new Promise(resolve=>{finishSave=resolve;});\nconst saving=setCashPayment(\"p1\",true,\"2026-11\");\ncheck(cashPaymentSaving,\"saving guard\");\ncheck($(\"#cashInsights\").innerHTML.includes(\"disabled\"),\"saving buttons disabled\");\ncheck(!await setCashPayment(\"p2\",false,\"2026-11\"),\"duplicate save blocked\");\nfinishSave(true);await saving;\ncheck(!cashPaymentSaving,\"saving finished\");\nadminMode=false;\ncheck(cashPaymentSection().includes(\"Todos os 2\"),\"public all paid\");\ncheck(!cashPaymentSection().includes(\"Marcar pago\"),\"public controls absent after admin\");\n})()");
vm.runInContext("\nconst paymentSample=initialState(); if(!validState(paymentSample))throw Error(\"legacy initial state\");\npaymentSample.monthlyPayments={\"2026-11\":{p1:true,p2:false}};if(!validState(paymentSample))throw Error(\"valid payments\");\nif(publicState(paymentSample).monthlyPayments[\"2026-11\"].p2!==false)throw Error(\"public payment status\");\nfor(const invalid of [[],{\"2026-13\":{p1:true}},{\"2026-11\":null},{\"2026-11\":[]},{\"2026-11\":{p1:\"paid\"}},{\"2026-11\":{\"bad id\":true}}]){\npaymentSample.monthlyPayments=invalid;if(validState(paymentSample))throw Error(\"invalid payment map accepted \"+JSON.stringify(invalid));\n}\n",backend);
console.log("Passed: monthly payment controls, admin guard, spreadsheet overrides, validation, rollback and month isolation.");

// Wins stay primary; fewer games decide tied wins, before draws or goals.
run(`
state=defaultState();
state.players=[
 {id:'volume',name:'Volume',manualStatsByYear:{'2026':{games:12,wins:5,draws:7,goals:99}}},
 {id:'efficient',name:'Eficiente',manualStatsByYear:{'2026':{games:6,wins:5,draws:0,goals:1}}},
 {id:'leader',name:'Lider',manualStatsByYear:{'2026':{games:20,wins:6}}},
 {id:'empty',name:'Sem jogos',manualStatsByYear:{'2026':{games:0,wins:0}}}
];
currentYearValue=()=>'2026';
$('#annualRankingYear').value='2026';$('#annualRankingSort').value='wins';
adminMode=false;renderAnnualRanking();
`);
const winsOrder = selector => {
  const html=run(`$('${selector}').innerHTML`);
  assert.ok(html.indexOf('Lider') < html.indexOf('Eficiente'),'total wins must remain primary');
  assert.ok(html.indexOf('Eficiente') < html.indexOf('Volume'),'win rate must precede draws and goals');
};
winsOrder('#annualRankingBody');winsOrder('#annualRankingPodium');
assert.ok(!run("$('#annualRankingBody').innerHTML").includes('NaN'),'zero games handled');
run(`state.players[1].manualStatsByYear['2026'].games=12;renderAnnualRanking();`);
assert.ok(run("$('#annualRankingBody').innerHTML").indexOf('Volume') < run("$('#annualRankingBody').innerHTML").indexOf('Eficiente'),'existing fallbacks remain when rates match');
run(`$('#annualRankingSort').value='goals';renderAnnualRanking();`);
assert.ok(run("$('#annualRankingPodium').innerHTML").indexOf('Volume') < run("$('#annualRankingPodium').innerHTML").indexOf('Eficiente'),'other rankings unchanged');
console.log('Passed: wins ranking primary metric, win-rate tie-break, podium, equal-rate fallback and zero games.');

// The history presents a three-team day once, with all its fixtures and roster.
fixture(6);
run(`
state.rounds=[{id:"day",date:"2026-12-10",closed:true,championTeam:"A",names:{A:"Campeão",B:"Branco",C:"Vermelho"},teams:{A:["p0","p1"],B:["p2","p3"],C:["p4","p5"]},keepers:{A:"p1"},contributions:{p0:{goals:3,assists:2}},mvpPlayerId:"p0",bolaMurchaPlayerId:"p3"}];
state.matches=Array.from({length:9},(_,i)=>{const [a,b]=roundSchedule[i].split("-");const r=state.rounds[0];return {id:"game"+i,date:r.date,roundId:r.id,scheduleIndex:i,teamAKey:a,teamBKey:b,teamAName:r.names[a],teamBName:r.names[b],teamA:r.teams[a],teamB:r.teams[b],scoreA:2,scoreB:1};});
state.matches.push({id:"old",date:"2026-11-12",teamAName:"Antigo A",teamBName:"Antigo B",teamA:["p0"],teamB:["p2"],scoreA:5,scoreB:4,contributions:{}});
adminMode=false;
$("#historyMonth").value="all";
renderMatches();
`);
assert.equal(run('historyEntries().length'),2);
assert.equal(run('historyEntries()[0].date'),'2026-12-10');
const historyMarkup = node('#matchesList').innerHTML;
assert.equal((historyMarkup.match(/data-history-entry=/g)||[]).length,2);
assert.equal((historyMarkup.match(/class="history-game"/g)||[]).length,9);
assert.ok(historyMarkup.includes('MVP: Jogador 0'));
assert.ok(historyMarkup.includes('Bagre: Jogador 3'));
assert.ok(historyMarkup.indexOf('Jogador 1',historyMarkup.indexOf('Escalações e estatísticas do dia')) < historyMarkup.indexOf('Jogador 0',historyMarkup.indexOf('Escalações e estatísticas do dia')));
assert.ok(!historyMarkup.includes('data-delete-match'),'public history does not include admin actions');
run('$("#historyMonth").value="2026-11";renderMatches();');
assert.ok(node('#matchesList').innerHTML.includes('Antigo A'));
assert.ok(!node('#matchesList').innerHTML.includes('data-history-entry="round-day"'));
run('adminMode=true;renderMatches();');
assert.ok(node('#matchesList').innerHTML.includes('data-delete-match="old"'));
console.log('Passed: chronological history, grouped rounds, filter, goalkeeper first, awards and admin actions.');

// Technical profiles remain optional, independent of team balance and public only as declared.
const technicalSample = {dominantFoot:'Direito',position:'Ala',playStyle:'Armador',line:{speed:0,finishing:99,dribbling:70,passing:80,physical:60,marking:67},goalkeeper:{reflexes:85}};
const technicalStyles = {line:['Parede','Marcador','Finalizador'],goalkeeper:['Muralha']};
assert.ok(valid(mutate(s => { s.players[0].technicalProfile = technicalSample; })), 'existing profiles with free-text styles stay valid');
const withTechnical = mutate(s => { s.players[0].technicalProfile = {...technicalSample,playStyles:technicalStyles}; });
assert.ok(valid(withTechnical));
backend.sample = withTechnical;
assert.deepEqual(JSON.parse(vm.runInContext('JSON.stringify(publicState(sample).players[0].technicalProfile)',backend)),{...technicalSample,playStyles:technicalStyles});
assert.equal(vm.runInContext('publicState(sample).players[0].rating',backend),undefined);
assert.equal(vm.runInContext('publicState(sample).players[0].goalkeeperRating',backend),undefined);
for (const invalid of [{playStyles:{line:["Muralha"]}},{playStyles:{goalkeeper:["Parede"]}},{playStyles:{line:["Parede","Parede"]}},{playStyles:{line:["Parede","Marcador","Finalizador","Líder"]}},{playStyles:{line:"Parede"}},{line:{speed:-1}},{goalkeeper:{reflexes:100}},{line:{speed:2.5}},{line:{speed:"80"}},{line:{overall:80}},{height:180},{dominantFoot:"Outro"},[],{playStyle:"x".repeat(61)}]) {
  assert.equal(valid(mutate(s => { s.players[0].technicalProfile = invalid; })),false);
}
fixture(2);
context.technicalFixture = technicalSample;
run('state.players[0].technicalProfile = technicalFixture; state.players[0].goalkeeperRating = 4; adminMode=false;');
const completeRadar = run('technicalRadar(state.players[0],"line")');
assert.match(completeRadar,/technical-radar-fill/);
assert.equal((completeRadar.match(/class="technical-radar-dot"/g)||[]).length,6);
assert.match(completeRadar,/Velocidade: 0/);
assert.match(completeRadar,/Finalização: 99/);
const keeperRadar = run('technicalRadar(state.players[0],"goalkeeper")');
assert.match(keeperRadar,/Reflexos: 85/);
assert.doesNotMatch(keeperRadar,/technical-radar-fill|Velocidade/);
assert.match(run('technicalRadar(state.players[1],"line")'),/Avaliação ainda não cadastrada/);
assert.doesNotMatch(run('technicalPanel(state.players[0])'),/data-technical-edit/);
assert.match(run('technicalPanel(state.players[0])'),/Armador/);
run('adminMode=true;openTechnicalEditor("p0");');
assert.equal(node('#technicalDominantFoot').value,'Direito');
assert.match(node('#technicalAttributeInputs').innerHTML,/name="line.speed" value="0"/);
assert.match(run('technicalPanel(state.players[0])'),/data-technical-edit/);
context.FormData = class {
  constructor(form){this.form=form;}
  get(key){return this.form.values[key] ?? null;}
  has(key){return Object.hasOwn(this.form.values,key);}
  getAll(key){return this.form.values[key] || [];}
};
node('#technicalProfileDialog').close = () => {};
context.technicalEvent = {preventDefault(){},currentTarget:{values:{dominantFoot:'Esquerdo',position:'Fixo','line.styles':technicalStyles.line,'goalkeeper.styles':technicalStyles.goalkeeper,'line.speed':'99','goalkeeper.reflexes':'0'},querySelectorAll(){return [];}}};
run('persist=async()=>true;');
await run('saveTechnicalProfile(technicalEvent)');
assert.equal(run('state.players[0].technicalProfile.line.speed'),99);
assert.equal(run('state.players[0].technicalProfile.goalkeeper.reflexes'),0);
assert.equal(run('state.players[0].technicalProfile.line.finishing'),undefined);
assert.equal(run('state.players[0].rating'),1);
assert.equal(run('state.players[0].goalkeeperRating'),4);
assert.equal(run('state.players[0].technicalProfile.playStyle'),'Armador','legacy style is retained when editing');
assert.equal(node('#technicalLegacyStyleName').textContent,'Armador');
assert.match(node('#technicalAttributeInputs').innerHTML,/name="line.styles" data-technical-style="line" value="Parede"/);
assert.match(run('technicalRoleContent(state.players[0],"line")'),/<li>Parede<\/li>/);
assert.doesNotMatch(run('technicalRoleContent(state.players[0],"goalkeeper")'),/<li>Parede<\/li>/);
assert.match(run('technicalRoleContent(state.players[0],"goalkeeper")'),/<li>Muralha<\/li>/);
run('openTechnicalEditor("p0");');
assert.match(node('#technicalAttributeInputs').innerHTML,/value="Parede" checked/);
const savedTechnical = run('JSON.stringify(state.players[0].technicalProfile)');
context.technicalEvent.currentTarget.values['line.speed']='30';
run('persist=async()=>false;');
await run('saveTechnicalProfile(technicalEvent)');
assert.equal(run('JSON.stringify(state.players[0].technicalProfile)'),savedTechnical);
run('adminMode=false;persist=async()=>true;');
await run('saveTechnicalProfile(technicalEvent)');
assert.equal(run('JSON.stringify(state.players[0].technicalProfile)'),savedTechnical);
console.log('Passed: technical profile validation, independent public attributes, empty/partial ratings, admin editor, save and rollback.');

// Resenha highlights come from the latest completed matchday, even while voting is pending.
fixture(6);
run(`
state.matches = [
  {id:"previous",date:"2026-12-10",teamA:["p4"],teamB:["p5"],scoreA:15,scoreB:1,goalkeeperAId:"p4",goalkeeperBId:"p5",contributions:{p4:{goals:15,assists:0}},mvpPlayerId:"p4",bolaMurchaPlayerId:"p5"},
  {id:"latest",date:"2026-12-17",teamA:["p0","p1"],teamB:["p2","p3"],scoreA:3,scoreB:2,goalkeeperAId:"p1",goalkeeperBId:"p3",contributions:{p0:{goals:1,assists:2},p2:{goals:2,assists:1}}},
  {id:"unfinished",date:"2026-12-24",roundId:"open",teamAKey:"A",teamBKey:"B",scoreA:10,scoreB:0}
];
state.rounds = [{id:"open",date:"2026-12-24",closed:false}];
renderHomeAwards();
`);
let weekly = node('#homeAwards').innerHTML;
assert.match(weekly,/award-craque[\s\S]*award-bagre[\s\S]*award-highlight is-shared[\s\S]*award-photo-shared/);
assert.match(weekly,/datetime="2026-12-17"/);
assert.match(weekly,/Jogador 0[\s\S]*3 participações · 1 gol \+ 2 assistências/);
assert.match(weekly,/Jogador 2[\s\S]*3 participações · 2 gols \+ 1 assistência/);
assert.match(weekly,/Jogador 1[\s\S]*2 gols sofridos/);
assert.doesNotMatch(weekly.slice(weekly.indexOf("award-highlight")),/Jogador [345]/);
assert.match(node('#homeAwards').innerHTML,/Jogador 4/);

run(`
state.rounds[0] = {id:"open",date:"2026-12-24",closed:true,
  teams:{A:["p0","p1"],B:["p2","p3"],C:["p4","p5"]}, keepers:{A:"p1",B:"p3",C:"p5"},
  contributions:{p4:{goals:3,assists:1}}};
state.matches = roundSchedule.map((pair,index)=>{
  const [teamAKey,teamBKey]=pair.split("-");
  return {id:"round"+index,date:"2026-12-24",roundId:"open",teamAKey,teamBKey,
    scoreA:teamBKey==="C"?0:1,scoreB:teamAKey==="C"?0:1};
});
renderHomeAwards();
`);
weekly = node('#homeAwards').innerHTML;
assert.match(weekly,/datetime="2026-12-24"/);
assert.match(weekly,/Jogador 4[\s\S]*4 participações · 3 gols \+ 1 assistência/);
assert.match(weekly,/Jogador 5[\s\S]*0 gols sofridos/);
assert.doesNotMatch(weekly.slice(weekly.indexOf("award-highlight")),/Jogador [0123]/);
run('state.rounds[0].keepers={};state.rounds[0].contributions={};renderHomeAwards();');
assert.match(node('#homeAwards').innerHTML,/Nenhuma participação em gol registrada/);
assert.match(node('#homeAwards').innerHTML,/Nenhum goleiro fixo registrado/);
console.log('Passed: latest completed matchday highlights, shared lead, voting independence, three-team totals and missing stats.');

// December 20 uses four balanced rotations while still counting as one round.
fixture(15);
run(`
state.matchDate = "2026-12-20";
adminMode = true;
autoBalance();
ensureRound();
renderRound();
`);
assert.equal((node('#roundPanel').innerHTML.match(/data-round-game=/g)||[]).length,12);
assert.match(node('#roundPanel').innerHTML,/0\/12 jogos/);
assert.match(node('#roundPanel').innerHTML,/Cada time joga 8 partidas/);
assert.doesNotMatch(node('#roundPanel').innerHTML,/10 min/);
run(`
const sunday = currentRound();
state.matches = roundScheduleFor(sunday.date).map((pair,index)=>{
  const [a,b] = pair.split("-");
  return {id:"sun"+index,roundId:sunday.id,date:sunday.date,scheduleIndex:index,
    teamAKey:a,teamBKey:b,teamAName:sunday.names[a],teamBName:sunday.names[b],
    teamA:sunday.teams[a],teamB:sunday.teams[b],goalkeeperAId:sunday.keepers[a],goalkeeperBId:sunday.keepers[b],
    scoreA:a==="A"?2:1,scoreB:b==="A"?2:1,contributions:{}};
});
const lastSundayMatch = state.matches.pop();
`);
await run('closeRound()');
assert.equal(run('currentRound().closed'),false,'eleven scores cannot close the Sunday round');
run('state.matches.push(lastSundayMatch);');
await run('closeRound()');
assert.ok(run('currentRound().closed'));
assert.ok(run('roundStandings(currentRound()).every(row=>row.games===8)'));
assert.equal(run('rankingStatsForMatches(state.matches).get(sunday.teams.A[0]).games'),1);
assert.match(run('historyCard(historyEntries()[0], true)'),/12\/12 jogos/);
const sundaySnapshot = run('structuredClone(state)');
assert.ok(valid(sundaySnapshot));
sundaySnapshot.matches.pop();
assert.equal(valid(sundaySnapshot),false,'server also requires all twelve matches');
assert.equal(run('roundScheduleFor("2026-12-24").length'),9);
console.log('Passed: Sunday twelve-game schedule, eight games per team, round closure, rankings and history.');

// Destaques can use the annual ranking totals or return to the selected month.
fixture(3);
run(`
state.players[0].manualStatsByYear = {"2026":{goals:2}};
state.matches = [
  {date:"2026-10-01",teamA:["p0"],teamB:["p1"],scoreA:3,scoreB:1,goalkeeperBId:"p1",contributions:{p0:{goals:3,assists:1}}},
  {date:"2026-12-10",teamA:["p0"],teamB:["p1"],scoreA:1,scoreB:0,goalkeeperBId:"p1",contributions:{p0:{goals:1,assists:0}}},
  {date:"2025-12-10",teamA:["p2"],teamB:["p1"],scoreA:9,scoreB:0,contributions:{p2:{goals:9,assists:0}}}
];
$("#highlightsMonth").value = "2026-12";
$("#highlightsPeriod").value = "year";
$("#highlightsYear").value = "2026";
renderHighlights();
`);
assert.match(node('#highlightsYear').innerHTML,/2025/);
assert.equal(node('#highlights-title').textContent,'Destaques de 2026');
assert.match(node('#monthlyGoals').innerHTML,/Jogador 0[\s\S]*<strong>6<\/strong>/);
assert.doesNotMatch(node('#monthlyGoals').innerHTML,/Jogador 2/);
assert.equal(node('#monthlyGoalkeepers').innerHTML,'');
assert.match(node('#monthlyGoalkeepersEmpty').textContent,/4 partidas/);
run('$("#highlightsYear").value = "2025"; renderHighlights();');
assert.match(node('#monthlyGoals').innerHTML,/Jogador 2[\s\S]*<strong>9<\/strong>/);
run('$("#highlightsPeriod").value = "month"; renderHighlights();');
assert.equal(node('#highlightsMonth').value,'2026-12');
assert.match(node('#monthlyGoals').innerHTML,/Jogador 0[\s\S]*<strong>1<\/strong>/);
assert.match(node('#monthlyGoalkeepers').innerHTML,/Jogador 1/);
console.log('Passed: annual highlights match the season totals, switch years and preserve the selected month.');
