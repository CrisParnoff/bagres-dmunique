const STORAGE_KEY = "fut-quinta-amigos-v1";
const emptyStats = () => ({ games: 0, wins: 0, draws: 0, losses: 0, points: 0, goals: 0, assists: 0, gf: 0, ga: 0 });

// Nomes padrão das equipes: A vermelha, B branca, C preta.
const TEAM_DEFAULTS = { A: "Equipe Roca", B: "Equipe Quinha", C: "Equipe Cão" };
// Nomes de fábrica antigos que ainda podem estar salvos como nome atual.
const LEGACY_TEAM_NAMES = { A: "Time Azul", B: "Time Branco", C: "Time Verde" };
function applyTeamDefaults(target) {
  for (const key of ["A", "B", "C"]) {
    const field = `team${key}Name`;
    if (!target[field] || target[field] === LEGACY_TEAM_NAMES[key]) target[field] = TEAM_DEFAULTS[key];
  }
  return target;
}

const defaultState = () => ({
  players: [],
  matches: [],
  rounds: [],
  monthlyMembers: {},
  monthlyPayments: {},
  teamCName: TEAM_DEFAULTS.C,
  teamAName: TEAM_DEFAULTS.A,
  teamBName: TEAM_DEFAULTS.B,
  matchDate: new Date().toISOString().slice(0, 10)
});

let state = defaultState();
let toastTimer;
let adminMode = false;
let dataVersion = 0;
let serverEmpty = false;
let saveQueue = Promise.resolve();
let selectedSwapId = null;
let playerCardTab = "stats";
let technicalRole = "line";
let editingTechnicalPlayerId = null;
let technicalEditorSaving = false;

const TECHNICAL_ATTRIBUTES = {
  line: [["speed", "Velocidade"], ["finishing", "Finalização"], ["dribbling", "Drible"], ["passing", "Passe"], ["physical", "Físico"], ["marking", "Marcação"]],
  goalkeeper: [["reflexes", "Reflexos"], ["saves", "Defesas"], ["positioning", "Posicionamento"], ["distribution", "Reposição"], ["physical", "Físico"], ["rushing", "Saída do gol"]]
};
const TECHNICAL_ROLES = { line: "Linha", goalkeeper: "Goleiro" };
const TECHNICAL_PLAY_STYLES = {
  line: ["Finalizador", "Armador", "Driblador", "Veloz", "Marcador", "Físico", "Inteligência tática", "Versátil", "Líder", "Parede"],
  goalkeeper: ["Muralha", "Reflexos rápidos", "Goleiro-linha", "Boa reposição", "Especialista no mano a mano", "Organizador da defesa", "Saída de gol"]
};
const MAX_TECHNICAL_STYLES = 3;

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const escapeHtml = (value) => String(value).replace(/[&<>'"]/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[char]);
const initials = (name) => name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase();
const photoUrl = (player) => player.photoKey ? `/player-photos/${player.photoKey.split("/").map(encodeURIComponent).join("/")}` : "";
function playerAvatar(player, className = "avatar") {
  const content = player.photoKey
    ? `<img src="${photoUrl(player)}" alt="Foto de ${escapeHtml(player.name)}" loading="lazy" />`
    : escapeHtml(initials(player.name));
  return `<span class="${className}" aria-label="${escapeHtml(player.name)}">${content}</span>`;
}

function readLocalBackup() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (stored?.players && Array.isArray(stored.players) && Array.isArray(stored.matches)) {
      stored.rounds ??= []; applyTeamDefaults(stored);
      stored.players.forEach(player => { player.stats = { ...emptyStats(), ...player.stats }; });
      return stored;
    }
  } catch (_) {}
  return null;
}

function persist() {
  if (!adminMode) return;
  const snapshot = structuredClone(state);
  saveQueue = saveQueue.then(async () => {
    const response = await fetch("/api/state", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ state: snapshot, expectedVersion: dataVersion })
    });
    if (!response.ok) throw new Error(response.status === 409 ? "Os dados mudaram em outro dispositivo. Recarregue a página." : "Não foi possível salvar. Recarregue e tente novamente.");
    const result = await response.json();
    dataVersion = result.version;
    serverEmpty = false;
    $("#importNote").classList.add("hidden");
    return true;
  }).catch(error => { showToast(error.message); return false; });
  return saveQueue;
}

async function loadRemote() {
  try {
    const response = await fetch("/api/state", { cache: "no-store" });
    if (!response.ok) throw new Error("Dados indisponíveis. Recarregue a página.");
    const result = await response.json();
    dataVersion = result.version;
    serverEmpty = result.version === 0;
    state = result.state || defaultState();
    $("#contributions").innerHTML = "";

    state.monthlyMembers ??= {};
    state.rounds ??= [];
    applyTeamDefaults(state);
    selectedSwapId = null;
    state.players.forEach(player => {
      player.stats = { ...emptyStats(), ...player.stats };
      player.manualStats = { ...emptyStats(), ...player.manualStats };
      player.manualStatsByYear = player.manualStatsByYear || {};
    });
    render();
    $("#importNote").classList.toggle("hidden", !adminMode || !serverEmpty || !readLocalBackup());
  } catch (error) {
    $("#accessNote").textContent = error.message;
  }
}

async function toggleAdmin() {
  if (adminMode) {
    await fetch("/api/admin/logout", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }).catch(() => {});
    adminMode = false;
    document.body.classList.remove("admin-mode");
    if ($("#jogadores").classList.contains("active")) setTab("inicio");
    $("#adminToggle").textContent = "Entrar como admin";
    $("#accessNote").textContent = "Modo de visualização. Entre como admin para editar jogadores e resultados.";
    $("#statsForm").classList.add("hidden");
    $("#passwordForm").classList.add("hidden");
    closeDialog($("#aiSettingsDialog"));
    closeDialog($("#aiAlertDialog"));
    closeDialog($("#technicalProfileDialog"));
    setAiNote("");
    await loadRemote();
    return;
  }
  $("#passwordForm").classList.remove("hidden");
  $("#adminPassword").focus();
}

async function enterAdmin() {
  adminMode = true;
  $("#passwordForm").classList.add("hidden");
  document.body.classList.add("admin-mode");
  $("#adminToggle").textContent = "Sair do admin";
  $("#accessNote").textContent = "Admin ativo: você pode editar jogadores, níveis e estatísticas.";
  $("#importNote").classList.toggle("hidden", !serverEmpty || !readLocalBackup());
  await loadRemote();
}

function showToast(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2300);
}

async function uploadPlayerPhoto(id, file) {
  const form = new FormData();
  form.set("id", id);
  form.set("photo", file);
  const response = await fetch("/api/player-photo", { method: "POST", body: form });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Não foi possível enviar a foto");
  return result.photoKey;
}

async function deletePlayerPhoto(id, photoKey) {
  if (!photoKey) return;
  await fetch("/api/player-photo/delete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, photoKey })
  });
}

function setTab(tabId) {
  if (tabId === "jogadores" && !adminMode) tabId = "inicio";
  if (tabId === "inicio") renderHome();
  if (tabId === "votacao") loadVoting();
  if (tabId === "transparencia") loadCashLedger();
  $$(".tab").forEach(tab => tab.classList.toggle("active", tab.dataset.tab === tabId));
  $$(".view").forEach(view => view.classList.toggle("active", view.id === tabId));
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function teamPlayers(team) {
  return state.players.filter(player => player.available !== false && player.team === team);
}

function availablePlayers() {
  return state.players.filter(player => player.available !== false);
}

function goalkeeperRating(player) {
  return Number.isInteger(player.goalkeeperRating) && player.goalkeeperRating >= 1 && player.goalkeeperRating <= 5 ? player.goalkeeperRating : 3;
}

function balanceWeight(player) {
  if (!player.fixedGoalkeeper) return Number(player.rating || 0);
  const count = availablePlayers().filter(item => item.fixedGoalkeeper).length;
  if (count === activeTeamKeys().length) return goalkeeperRating(player);
  return count === 1 ? 5 : 0;
}

function goalkeeperBalanceLabel(player) {
  const complete = availablePlayers().filter(item => item.fixedGoalkeeper).length === activeTeamKeys().length;
  return complete ? `GK ${goalkeeperRating(player)}` : balanceWeight(player) === 5 ? 'GK 5' : 'GK';
}

function teamTotal(team) {
  return teamPlayers(team).reduce((total, player) => total + balanceWeight(player), 0);
}

function render() {
  $("#teamAName").value = currentRound()?.names.A || state.teamAName;
  $("#teamCName").value = currentRound()?.names.C || state.teamCName || TEAM_DEFAULTS.C;
  $("#teamCName").disabled = !adminMode;
  $("#teamBName").value = currentRound()?.names.B || state.teamBName;
  $("#matchDate").value = state.matchDate;
  $("#teamAName").disabled = !adminMode;
  $("#teamBName").disabled = !adminMode;
  $("#playerCount").textContent = availablePlayers().length;
  $("#rosterCount").textContent = `${state.players.length} ${state.players.length === 1 ? "jogador" : "jogadores"}`;
  $("#emptySquad").classList.toggle("hidden", state.players.length > 0);
  renderTeams();
  renderSquad();
  renderRoster();
  renderAnnualRanking();
  renderHighlights();
  renderPlayerStats();
  renderRivalry();
  renderMatches();
  renderHome();
  renderRound();
  renderMonthlyMembers();
  renderVoting();
}

function recordedGameCount(matches) {
  return matches.filter(match => !match.roundId).length + new Set(matches.filter(match => match.roundId).map(match => match.roundId)).size;
}
// ---------- Início ----------
const homeDate = (value, options) => new Date(`${value}T12:00:00`).toLocaleDateString("pt-BR", options);
const homeWeekday = value => homeDate(value, { weekday: "long" }).replace("-feira", "");
const homeDayLabel = value => {
  const sameYear = value.slice(0, 4) === currentYearValue();
  return `${homeWeekday(value)}, ${homeDate(value, sameYear ? { day: "numeric", month: "long" } : { day: "numeric", month: "long", year: "numeric" })}`;
};
const homeCount = (value, singular, plural) => `${value} ${value === 1 ? singular : plural}`;
const homePlayer = id => state.players.find(player => player.id === id) || { id, name: "Jogador removido" };
const homeKitKey = key => ["A", "B", "C"].includes(key) ? key.toLowerCase() : "a";

// Craque e Bagre do dia de jogo mais recente que já tem os dois escolhidos.
function homeAwardDays() {
  const days = [];
  for (const round of state.rounds || []) {
    if (!round.closed || !round.mvpPlayerId || !round.bolaMurchaPlayerId) continue;
    days.push({
      date: round.date, mvpId: round.mvpPlayerId, bagreId: round.bolaMurchaPlayerId,
      line: id => ({ goals: Number(round.contributions?.[id]?.goals) || 0, assists: Number(round.contributions?.[id]?.assists) || 0 }),
      team: id => round.names[["A", "B", "C"].find(key => round.teams[key]?.includes(id))] || ""
    });
  }
  const byDate = new Map();
  state.matches.forEach(match => {
    if (match.roundId || !match.date) return;
    if (!byDate.has(match.date)) byDate.set(match.date, []);
    byDate.get(match.date).push(match);
  });
  for (const [date, matches] of byDate) {
    // Com mais de uma partida no dia, vale quem foi escolhido mais vezes; no empate, a mais recente.
    const pick = field => {
      const counts = new Map();
      matches.forEach(match => { if (match[field]) counts.set(match[field], (counts.get(match[field]) || 0) + 1); });
      return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
    };
    const mvpId = pick("mvpPlayerId"), bagreId = pick("bolaMurchaPlayerId");
    if (!mvpId || !bagreId) continue;
    days.push({
      date, mvpId, bagreId,
      line: id => matches.reduce((sum, match) => ({ goals: sum.goals + (Number(match.contributions?.[id]?.goals) || 0), assists: sum.assists + (Number(match.contributions?.[id]?.assists) || 0) }), { goals: 0, assists: 0 }),
      team: id => { const match = matches.find(item => item.teamA.includes(id) || item.teamB.includes(id)); return match ? (match.teamA.includes(id) ? match.teamAName : match.teamBName) : ""; }
    });
  }
  return days.sort((a, b) => b.date.localeCompare(a.date));
}

function homeAwardPhoto(player) {
  return player.photoKey
    ? `<img src="${photoUrl(player)}" alt="Foto de ${escapeHtml(player.name)}" decoding="async" />`
    : `<span class="award-initials" aria-hidden="true">${escapeHtml(initials(player.name))}</span>`;
}

function homeAwardFigure(kind, playerId, day) {
  const player = homePlayer(playerId);
  const { goals, assists } = day.line(playerId);
  const numbers = [goals && homeCount(goals, "gol", "gols"), assists && homeCount(assists, "assistência", "assistências")].filter(Boolean);
  const team = day.team(playerId);
  const detail = numbers.length ? numbers.join(" · ") : !team ? "Fora da escalação" : kind === "craque" ? "Escolhido o melhor em campo" : "Passou em branco";
  const title = kind === "craque" ? "Craque da semana" : "Bagre da semana";
  return `<figure class="award award-${kind}">
    <div class="award-photo">${homeAwardPhoto(player)}${kind === "bagre" ? '<span class="award-stamp" aria-hidden="true">Bagre</span>' : ""}</div>
    <figcaption>
      <span class="award-title"><svg class="icon" aria-hidden="true"><use href="#i-${kind === "craque" ? "crown" : "catfish"}" /></svg>${title}</span>
      <strong class="award-name">${escapeHtml(player.name)}</strong>
      <span class="award-detail">${detail}</span>
      ${team ? `<span class="award-team">${escapeHtml(team)}</span>` : ""}
    </figcaption>
  </figure>`;
}

function homeMatchHighlightFigures(awardDate) {
  const completed = historyEntries().filter(({ date, round }) => date && (!round || round.closed));
  const date = completed[0]?.date;
  if (!date) return "";

  const matches = completed.filter(entry => entry.date === date).flatMap(entry => entry.matches);
  const totals = rankingStatsForMatches(matches);
  const players = state.players.slice().sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  const rows = players.map(player => ({ player, stats: totals.get(player.id) }));
  const mostInvolvements = Math.max(0, ...rows.map(({ stats }) => stats.goals + stats.assists));
  const attackers = rows.filter(({ stats }) => mostInvolvements > 0 && stats.goals + stats.assists === mostInvolvements);
  const keepers = rows.filter(({ stats }) => stats.goalkeeperGames > 0).sort((a, b) => goalkeeperOrder(a.stats, b.stats));
  const leastConceded = keepers.filter(({ stats }) => goalkeeperOrder(stats, keepers[0].stats) === 0);
  const multipleGames = keepers.some(({ stats }) => stats.goalkeeperGames > 1);

  const dateLabel = date !== awardDate ? `<time class="award-team" datetime="${escapeHtml(date)}">${homeDayLabel(date)}</time>` : "";
  const highlight = (title, icon, leaders, detail, empty) => {
    const shared = leaders.length > 1;
    const photo = shared
      ? leaders.slice(0, 4).map(({ player }) => `<div>${homeAwardPhoto(player)}</div>`).join("")
      : leaders.length ? homeAwardPhoto(leaders[0].player) : `<svg class="icon" aria-hidden="true"><use href="#i-${icon}" /></svg>`;
    return `<figure class="award award-highlight${shared ? " is-shared" : ""}${leaders.length ? "" : " is-vacant"}">
      <div class="award-photo${shared ? " award-photo-shared" : ""}">${photo}</div>
      <figcaption>
        <span class="award-title"><svg class="icon" aria-hidden="true"><use href="#i-${icon}" /></svg>${title}</span>
        ${leaders.length ? leaders.map(({ player, stats }) => `<div class="award-leader">
          <strong class="award-name">${escapeHtml(player.name)}</strong>
          <span class="award-detail">${detail(stats)}</span>
        </div>`).join("") : `<span class="award-detail">${empty}</span>`}
        ${dateLabel}
      </figcaption>
    </figure>`;
  };
  return highlight("Mais participações em gols", "ball", attackers,
    stats => `${homeCount(mostInvolvements, "participação", "participações")} · ${homeCount(stats.goals, "gol", "gols")} + ${homeCount(stats.assists, "assistência", "assistências")}`,
    "Nenhuma participação em gol registrada.")
    + highlight("Goleiro menos vazado", "glove", leastConceded,
      stats => `${homeCount(stats.goalkeeperConceded, "gol sofrido", "gols sofridos")}${multipleGames ? ` · média de ${goalkeeperAverage(stats)} por jogo` : ""}`,
      "Nenhum goleiro fixo registrado.");
}

function renderHomeAwards() {
  const day = homeAwardDays()[0];
  $("#homeAwardsDate").textContent = day ? `Jogo de ${homeDayLabel(day.date)}` : "";
  const awards = day
    ? homeAwardFigure("craque", day.mvpId, day) + homeAwardFigure("bagre", day.bagreId, day)
    : ["craque", "bagre"].map(kind => `<figure class="award award-${kind} is-vacant">
      <div class="award-photo"><span class="award-initials" aria-hidden="true">?</span></div>
      <figcaption>
        <span class="award-title"><svg class="icon" aria-hidden="true"><use href="#i-${kind === "craque" ? "crown" : "catfish"}" /></svg>${kind === "craque" ? "Craque" : "Bagre"} da semana</span>
        <strong class="award-name">Ainda sem dono</strong>
        <span class="award-team">Sai junto com o primeiro placar registrado.</span>
      </figcaption>
    </figure>`).join("");
  $("#homeAwards").innerHTML = awards + homeMatchHighlightFigures(day?.date);
}

function renderHomePodium(field, target, singular, plural, monthName, stats) {
  const keepers = field === 'goalkeeperAverage';
  const compare = (a,b) => keepers ? goalkeeperOrder(a.stats,b.stats) : b.value - a.value;
  const sorted = state.players
    .map(player => ({ player, stats: stats.get(player.id), value: keepers ? goalkeeperAverage(stats.get(player.id) || {}) : stats.get(player.id)?.[field] || 0 }))
    .filter(entry => keepers ? entry.stats?.goalkeeperGames >= 1 : entry.value > 0)
    .sort((a, b) => compare(a,b) || a.player.name.localeCompare(b.player.name, "pt-BR"));
  let rank = 0;
  const ranked = sorted.map((entry, index) => { if (!index || compare(entry, sorted[index - 1]) !== 0) rank = index + 1; return { ...entry, rank }; }).filter(entry => entry.rank <= 3);
  if (!ranked.length) {
    $(target).innerHTML = `<li class="podium-empty">${field === "goals" ? "Ninguém balançou a rede" : keepers ? "Nenhum goleiro com jogo registrado" : "Ninguém deu assistência"} em ${monthName} ainda.</li>`;
    return;
  }
  const steps = [0, 1, 2].map(slot => {
    const entry = ranked[slot];
    if (!entry) return `<li class="podium-step slot-${slot + 1} rank-${slot + 1} is-vacant" aria-hidden="true"><span class="podium-block">${slot + 1}</span></li>`;
    const { player, value } = entry;
    return `<li class="podium-step slot-${slot + 1} rank-${entry.rank}">
      ${playerAvatar(player, "podium-face")}
      <b class="podium-name">${escapeHtml(player.name)}</b>
      <span class="podium-value"><strong>${value}</strong> ${value === 1 ? singular : plural}</span>
      <span class="podium-block" aria-hidden="true">${entry.rank}</span>
      <span class="visually-hidden">${entry.rank}º lugar</span>
    </li>`;
  });
  const extra = ranked.length - 3;
  $(target).innerHTML = steps.join("") + (extra > 0 ? `<li class="podium-more">E mais ${homeCount(extra, "empatado", "empatados")} com ${keepers ? `${ranked[2].value} ${plural}` : homeCount(ranked[2].value, singular, plural)}.</li>` : "");
}

function renderHomeLineup() {
  $("#homeMatchDate").textContent = state.matchDate ? homeDayLabel(state.matchDate) : "";
  const teams = activeTeamKeys().map(key => ({ key, name: currentRound()?.names[key] || state[`team${key}Name`] || TEAM_DEFAULTS[key], players: entryPlayers(key) }));
  if (teams.some(team => team.players.length)) {
    $("#homeTeams").innerHTML = `<div class="lineup-grid teams-${teams.length}">${teams.map(team => `<article class="sheet sheet-${homeKitKey(team.key)}">
      <header class="sheet-head"><b>${escapeHtml(team.name)}</b><span>${homeCount(team.players.length, "jogador", "jogadores")}</span></header>
      ${team.players.length
        ? `<ul class="sheet-list">${team.players.map(player => `<li>${playerAvatar(player)}<span class="sheet-player">${escapeHtml(player.name)}</span>${player.fixedGoalkeeper ? '<span class="sheet-keeper">Goleiro</span>' : ""}</li>`).join("")}</ul>`
        : '<p class="sheet-empty">Aguardando escalação</p>'}
    </article>`).join("")}</div>`;
    return;
  }
  const confirmed = availablePlayers();
  $("#homeTeams").innerHTML = confirmed.length
    ? `<p class="lineup-note">${homeCount(confirmed.length, "confirmado", "confirmados")}. Os times ainda não foram montados.</p><ul class="confirmed-list">${confirmed.map(player => `<li>${playerAvatar(player)}<span>${escapeHtml(player.name)}</span></li>`).join("")}</ul>`
    : '<p class="lineup-note">Ninguém confirmado ainda. Os times aparecem aqui quando a diretoria montar a escalação.</p>';
}

function renderHomeResults() {
  const latest = state.matches.reduce((max, match) => (match.date || "") > max ? match.date : max, "");
  $("#homeResultsDate").textContent = latest ? homeDayLabel(latest) : "";
  if (!latest) {
    $("#homeMatches").innerHTML = '<p class="results-empty">Os placares aparecem aqui quando a primeira partida for registrada.</p>';
    return;
  }
  const round = (state.rounds || []).find(item => item.date === latest);
  const matches = state.matches
    .map((match, index) => ({ match, index }))
    .filter(({ match }) => match.date === latest)
    // Rodada: ordem da tabela de jogos. Dois times: mais antiga primeiro.
    .sort((a, b) => (a.match.scheduleIndex ?? -a.index) - (b.match.scheduleIndex ?? -b.index))
    .map(({ match }) => match);
  const rows = matches.map(match => {
    const a = Number(match.scoreA), b = Number(match.scoreB);
    const outcome = (mine, theirs) => mine > theirs ? "won" : mine < theirs ? "lost" : "";
    return `<li class="score-row">
      ${match.roundId ? `<span class="score-game"><span class="visually-hidden">Jogo </span>${match.scheduleIndex + 1}</span>` : ""}
      <span class="score-team home ${outcome(a, b)}"><span>${escapeHtml(match.teamAName)}</span><i class="kit kit-${homeKitKey(match.teamAKey || "A")}" aria-hidden="true"></i></span>
      <span class="score-box">${a}<span class="score-x" aria-hidden="true">×</span><span class="visually-hidden"> a </span>${b}</span>
      <span class="score-team away ${outcome(b, a)}"><i class="kit kit-${homeKitKey(match.teamBKey || "B")}" aria-hidden="true"></i><span>${escapeHtml(match.teamBName)}</span></span>
    </li>`;
  }).join("");
  let aside;
  if (round) {
    const standings = roundStandings(round);
    aside = `<div class="day-aside"><h4>${round.closed ? "Classificação do dia" : "Rodada em andamento"}</h4><ol class="day-standings">${standings.map((row, index) => {
      const champion = round.closed && round.championTeam === row.key;
      return `<li class="${champion ? "is-champion" : ""}"><span class="day-pos">${index + 1}</span><i class="kit kit-${homeKitKey(row.key)}" aria-hidden="true"></i><b>${escapeHtml(row.name)}</b>${champion ? '<span class="day-champion"><svg class="icon" aria-hidden="true"><use href="#i-trophy" /></svg>Campeão</span>' : ""}<span class="day-points"><strong>${row.points}</strong> pts</span></li>`;
    }).join("")}</ol><p class="day-foot">${homeCount(roundMatches(round).length, "jogo", "jogos")} de 10 minutos</p></div>`;
  } else {
    const totals = new Map();
    matches.forEach(match => Object.entries(match.contributions || {}).forEach(([id, line]) => {
      const sum = totals.get(id) || { goals: 0, assists: 0 };
      sum.goals += Number(line.goals) || 0; sum.assists += Number(line.assists) || 0;
      totals.set(id, sum);
    }));
    const scorers = [...totals].filter(([, line]) => line.goals || line.assists).sort((a, b) => b[1].goals - a[1].goals || b[1].assists - a[1].assists || homePlayer(a[0]).name.localeCompare(homePlayer(b[0]).name, "pt-BR"));
    aside = `<div class="day-aside"><h4>Quem decidiu</h4>${scorers.length
      ? `<ul class="day-scorers">${scorers.map(([id, line]) => { const player = homePlayer(id); return `<li>${playerAvatar(player)}<b>${escapeHtml(player.name)}</b><span>${[line.goals && homeCount(line.goals, "gol", "gols"), line.assists && homeCount(line.assists, "assist.", "assist.")].filter(Boolean).join(" · ")}</span></li>`; }).join("")}</ul>`
      : '<p class="day-foot">Sem gols ou assistências individuais registrados.</p>'}</div>`;
  }
  $("#homeMatches").innerHTML = `<div class="results-body"><ol class="scoreboard ${round ? "is-round" : matches.length === 1 ? "is-single" : ""}">${rows}</ol>${aside}</div>`;
}

// Placa do mês: jogos e gols do mês corrente e confirmados da próxima escalação.
function renderHomeMonth(monthName, monthlyMatches) {
  const games = recordedGameCount(monthlyMatches);
  const goals = monthlyMatches.reduce((sum, match) => sum + Number(match.scoreA) + Number(match.scoreB), 0);
  const confirmed = availablePlayers().length;
  const lastDate = monthlyMatches.reduce((max, match) => (match.date || "") > max ? match.date : max, "");
  const shortDate = value => homeDate(value, { day: "numeric", month: "numeric" });
  const average = games ? (goals / games).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) : "";
  const stats = [
    ["calendar", games, games === 1 ? "jogo" : "jogos", games ? `o último em ${shortDate(lastDate)}` : "a bola ainda não rolou"],
    ["ball", goals, goals === 1 ? "gol" : "gols", games ? `média de ${average} por jogo` : "ninguém marcou ainda"],
    ["users", confirmed, confirmed === 1 ? "confirmado" : "confirmados", `de ${state.players.length} no elenco${state.matchDate ? ` · ${homeWeekday(state.matchDate)}, ${shortDate(state.matchDate)}` : ""}`]
  ];
  $("#homeMonthName").textContent = monthName;
  $("#homeSummary").innerHTML = stats.map(([icon, value, label, note]) => `<li class="month-stat">
    <span class="month-stat-icon" aria-hidden="true"><svg class="icon"><use href="#i-${icon}" /></svg></span>
    <strong class="month-stat-value">${value}</strong>
    <span class="month-stat-label">${label}</span>
    <span class="month-stat-note">${note}</span>
  </li>`).join("");
}

// Compare the full history before and after the latest completed matchday.
function recentAchievements() {
  const closedRounds = (state.rounds || []).filter(round=>round.closed);
  const closedIds = new Set(closedRounds.map(round=>round.id));
  const completed = state.matches.filter(match=>!match.roundId || closedIds.has(match.roundId));
  const date = [...completed.map(match=>match.date),...closedRounds.map(round=>round.date)].filter(Boolean).sort().at(-1);
  if (!date) return {date:null, items:[]};
  const history = before => ({
    matches: completed.filter(match=>before ? match.date < date : match.date <= date),
    rounds: closedRounds.filter(round=>before ? round.date < date : round.date <= date)
  });
  const previous = history(true), current = history(false);
  const items = [];
  for (const player of state.players.slice().sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'))) {
    const previousBadges = new Map(playerAchievements(player.id,previous).map(badge=>[badge.key,badge]));
    for (const badge of playerAchievements(player.id,current)) {
      if (!badge.unlocked) continue;
      const earlier = previousBadges.get(badge.key);
      if (badge.opponentIds) {
        const priorOpponents = new Set(earlier?.opponentIds || []);
        const newOpponents = badge.opponentIds.filter(id=>!priorOpponents.has(id));
        if (newOpponents.length) items.push({player,badge:{...badge,extra:`Contra: ${newOpponents.map(id=>state.players.find(person=>person.id===id)?.name || 'Jogador removido').join(', ')}`}});
      } else if (!earlier?.unlocked) items.push({player,badge});
    }
  }
  return {date,items};
}
function renderHomeAchievements() {
  const {date,items} = recentAchievements();
  $('#homeAchievementsDate').textContent = date ? homeDate(date,{day:'2-digit',month:'2-digit',year:'numeric'}) : '';
  $('#homeAchievements').innerHTML = items.length ? `<div class="home-achievements-grid">${items.map(({player,badge})=>`<article class="home-achievement"><div class="home-achievement-player">${playerAvatar(player)}<strong>${escapeHtml(player.name)}</strong></div><div class="home-achievement-title"><span aria-hidden="true">${badge.icon}</span><h4>${escapeHtml(badge.name)}</h4></div><p>${escapeHtml(badge.detail)}</p>${badge.extra?`<p class="small">${escapeHtml(badge.extra)}</p>`:''}</article>`).join('')}</div>` : `<p class="results-empty">${date?'Nenhuma nova conquista foi desbloqueada no último dia de jogo.':'As conquistas recentes vão aparecer após o primeiro jogo encerrado.'}</p>`;
}

function renderHome() {
  const month = currentMonthValue();
  const monthName = homeDate(`${month}-01`, { month: "long" });
  const monthlyMatches = state.matches.filter(match => match.date?.startsWith(month));
  const stats = rankingStatsForMatches(monthlyMatches);
  renderHomeAwards();
  $$("[data-home-month]").forEach(element => { element.textContent = `de ${monthName}`; });
  renderHomePodium("goals", "#homeGoals", "gol", "gols", monthName, stats);
  renderHomePodium("assists", "#homeAssists", "assistência", "assistências", monthName, stats);
  renderHomePodium("goalkeeperAverage", "#homeKeepers", "GS/jogo", "GS/jogo", monthName, stats);
  renderHomeMonth(monthName, monthlyMatches);
  renderHomeLineup();
  renderHomeResults();
  renderHomeAchievements();
}

function currentMonthValue() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function currentYearValue() {
  return String(new Date().getFullYear());
}

const minimumAnnualGoalkeeperGames = 4;

function renderHighlights() {
  const annual = $("#highlightsPeriod").value === "year";
  const monthInput = $("#highlightsMonth");
  if (!monthInput.value) monthInput.value = currentMonthValue();
  $("#highlightsMonthLabel").classList.toggle("hidden", annual);
  $("#highlightsYearLabel").classList.toggle("hidden", !annual);
  const year = annual ? renderYearOptions($("#highlightsYear")) : null;
  $("#highlights-title").textContent = annual ? `Destaques de ${year}` : "Quem está em alta?";
  const suffix = annual ? "do ano" : "do mês";
  $$("[data-highlight-title]").forEach(heading => { heading.textContent = `${heading.dataset.highlightTitle} ${suffix}`; });
  const playersById = new Map(state.players.map(player => [player.id, player]));
  const totals = annual
    ? annualRankingTotals(year)
    : rankingStatsForMatches(statsMatchesForPeriod("month", null, monthInput.value));

  const renderList = (field, listSelector, emptySelector) => {
    const ranked = [...totals.entries()]
      .filter(([, stats]) => stats[field] > 0)
      .map(([id, stats]) => ({ player: playersById.get(id), value: stats[field] }))
      .filter(entry => entry.player)
      .sort((a, b) => b.value - a.value || a.player.name.localeCompare(b.player.name, "pt-BR"));
    const topThree = [];
    let position = 0;
    let previousValue = null;
    ranked.forEach((entry, index) => {
      if (entry.value !== previousValue) position = index + 1;
      if (position <= 3) topThree.push({ ...entry, position });
      previousValue = entry.value;
    });
    $(listSelector).innerHTML = topThree.map(entry => `
      <li class="monthly-row">
        <span class="monthly-position">${entry.position}º</span>
        <span class="monthly-player">${playerAvatar(entry.player)}<span>${escapeHtml(entry.player.name)}</span></span>
        <strong>${entry.value}</strong>
      </li>`).join("");
    $(emptySelector).classList.toggle("hidden", topThree.length > 0);
  };

  renderList("goals", "#monthlyGoals", "#monthlyGoalsEmpty");
  renderList("assists", "#monthlyAssists", "#monthlyAssistsEmpty");
  renderList("wins", "#monthlyWins", "#monthlyWinsEmpty");
  renderList("mvps", "#monthlyMvps", "#monthlyMvpsEmpty");
  renderList("bolaMurchas", "#monthlyBolaMurchas", "#monthlyBolaMurchasEmpty");
  const minimum = annual ? minimumAnnualGoalkeeperGames : 1;
  const keepers = state.players.filter(player => totals.get(player.id).goalkeeperGames >= minimum)
    .sort((a, b) => goalkeeperOrder(totals.get(a.id), totals.get(b.id)) || a.name.localeCompare(b.name, "pt-BR"));
  let keeperPosition = 0;
  const highlighted = keepers.map((player, index) => {
    if (!index || goalkeeperOrder(totals.get(player.id), totals.get(keepers[index - 1].id)) !== 0) keeperPosition = index + 1;
    return { player, position: keeperPosition, stats: totals.get(player.id) };
  }).filter(entry => entry.position <= 3);
  $("#monthlyGoalkeepers").innerHTML = highlighted.map(({player, position, stats}) => `<li class="monthly-row"><span class="monthly-position">${position}º</span><span class="monthly-player">${playerAvatar(player)}<span>${escapeHtml(player.name)}<small>${stats.goalkeeperGames} ${stats.goalkeeperGames === 1 ? "jogo" : "jogos"} · ${stats.goalkeeperConceded} GS</small></span></span><strong>${goalkeeperAverage(stats)}</strong></li>`).join("");
  $("#monthlyGoalkeepersEmpty").classList.toggle("hidden", highlighted.length > 0);
  $("#monthlyGoalkeepersEmpty").textContent = annual
    ? `Nenhum goleiro com ${minimum} partidas completas no gol neste ano.`
    : "Nenhuma partida com goleiro fixo registrada neste mês.";
  $("#highlightsKeeperNote").textContent = `Menor média de gols sofridos por jogo. Mínimo de ${minimum} ${minimum === 1 ? "partida completa" : "partidas completas"} como goleiro fixo ${annual ? "no ano" : "no mês"}.`;
}

function statsMatchesForPeriod(period, year, month) {
  return state.matches.filter(match => period === "all" || (typeof match.date === "string" && match.date.startsWith(period === "month" ? month : `${year}-`)));
}
function playerStatsTimeline(playerId, matches) {
  const days = new Map();
  for (const match of matches) {
    if (![...(match.teamA || []), ...(match.teamB || [])].includes(playerId)) continue;
    if (match.roundId && !(state.rounds || []).some(round => round.id === match.roundId && round.closed)) continue;
    if (!days.has(match.date)) days.set(match.date, []);
    days.get(match.date).push(match);
  }
  return [...days.entries()].sort(([a],[b]) => a.localeCompare(b)).map(([date, dayMatches]) => {
    const stats = rankingStatsForMatches(dayMatches).get(playerId) || emptyStats();
    return {date, goals:stats.goals, assists:stats.assists, games:stats.games};
  });
}
function renderStatsChart(player, matches) {
  const target = $("#playerStatsChart");
  const rows = playerStatsTimeline(player.id, matches);
  if (!rows.length) {
    target.innerHTML = '<p class="empty-state">O gráfico aparecerá quando houver uma partida ou rodada encerrada deste jogador no período.</p>';
    return;
  }
  const width = Math.max(640, rows.length * 66 + 100), height = 280;
  const left = 42, right = width - 30, top = 22, bottom = 225;
  const maximum = Math.max(1,...rows.flatMap(row => [row.goals,row.assists]));
  const step = Math.max(1,Math.ceil(maximum / 4)), scale = Math.ceil(maximum / step) * step;
  const x = index => rows.length === 1 ? (left+right)/2 : left + index * (right-left)/(rows.length-1);
  const y = value => bottom - value / scale * (bottom-top);
  const label = date => new Date(`${date}T12:00:00`).toLocaleDateString("pt-BR",{day:"2-digit",month:"2-digit"});
  const reading = index => { const row = rows[index]; return `${new Date(`${row.date}T12:00:00`).toLocaleDateString("pt-BR")}: ${row.goals} ${row.goals === 1 ? "gol" : "gols"} · ${row.assists} ${row.assists === 1 ? "assistência" : "assistências"}`; };
  const series = [["goals","Gols","#62baff"],["assists","Assistências","#e6c768"]];
  const svg = `<svg viewBox="0 0 ${width} ${height}" role="group" aria-label="Evolução de gols e assistências de ${escapeHtml(player.name)} por data"><title>Gols e assistências por dia</title>${Array.from({length:scale/step+1},(_,i) => { const value=i*step; return `<line x1="${left}" x2="${right}" y1="${y(value)}" y2="${y(value)}" class="stats-chart-grid"/><text x="${left-12}" y="${y(value)+5}" text-anchor="end" class="stats-chart-label">${value}</text>`; }).join("")}${rows.map((row,i) => `<text x="${x(i)}" y="${bottom+28}" text-anchor="middle" class="stats-chart-label">${label(row.date)}</text>`).join("")}${series.map(([field,name,color]) => `<polyline points="${rows.map((row,i)=>`${x(i)},${y(row[field])}`).join(" ")}" fill="none" stroke="${color}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>${rows.map((row,i)=>`<circle cx="${x(i)}" cy="${y(row[field])}" r="6" fill="${color}" stroke="var(--surface)" stroke-width="2" tabindex="0" role="button" data-stats-point="${i}" aria-label="${escapeHtml(reading(i))} · ${name}"><title>${escapeHtml(reading(i))}</title></circle>`).join("")}`).join("")}</svg>`;
  target.innerHTML = `<div class="stats-chart-legend"><span><i class="stats-goals-color"></i>Gols</span><span><i class="stats-assists-color"></i>Assistências</span><span class="muted">${rows.length} ${rows.length === 1 ? "data registrada" : "datas registradas"}</span></div><div class="stats-chart-scroll" tabindex="0" aria-label="Gráfico de desempenho; deslize para ver todas as datas"><div class="stats-chart-canvas" style="min-width:${width}px">${svg}</div></div><p id="statsChartReading" class="stats-chart-reading" aria-live="polite">${escapeHtml(reading(rows.length-1))}</p><p class="muted small">Cada ponto mostra os totais daquele dia. ${rows.length === 1 ? "Com mais jogos, as linhas vão mostrar sua evolução." : "Toque em um ponto para consultar os números."}</p><details class="stats-chart-data"><summary>Ver números por data</summary><div class="table-scroll"><table><thead><tr><th>Data</th><th>Gols</th><th>Assistências</th></tr></thead><tbody>${rows.map(row=>`<tr><td>${new Date(`${row.date}T12:00:00`).toLocaleDateString("pt-BR")}</td><td>${row.goals}</td><td>${row.assists}</td></tr>`).join("")}</tbody></table></div></details>`;
  $$('[data-stats-point]').forEach(point => {
    const show = () => { $("#statsChartReading").textContent = reading(Number(point.dataset.statsPoint)); };
    point.addEventListener("click",show); point.addEventListener("focus",show);
    point.addEventListener("keydown",event => { if (["Enter"," "].includes(event.key)) { event.preventDefault(); show(); } });
  });
}

// One result per closed matchday, retaining the saved roster and goalkeeper role.
function playerDayEntries(playerId, matches = state.matches, history = state) {
  const entries = [];
  for (const match of matches.filter(item => !item.roundId)) {
    const key = (match.teamA || []).includes(playerId) ? 'A' : (match.teamB || []).includes(playerId) ? 'B' : null;
    if (!key) continue;
    const own = Number(key === 'A' ? match.scoreA : match.scoreB), conceded = Number(key === 'A' ? match.scoreB : match.scoreA);
    entries.push({date:match.date, ids:key === 'A' ? match.teamA : match.teamB, keeper:(key === 'A' ? match.goalkeeperAId : match.goalkeeperBId) === playerId, conceded, result:own === conceded ? 'draw' : own > conceded ? 'win' : 'loss', goals:Number(match.contributions?.[playerId]?.goals)||0, assists:Number(match.contributions?.[playerId]?.assists)||0, mvp:match.mvpPlayerId === playerId, bagre:match.bolaMurchaPlayerId === playerId});
  }
  const included = new Set(matches.map(match=>match.roundId).filter(Boolean));
  for (const round of (history.rounds || []).filter(item=>item.closed && included.has(item.id))) {
    const key = ['A','B','C'].find(team=>(round.teams[team] || []).includes(playerId));
    if (!key) continue;
    const conceded = matches.filter(match=>match.roundId === round.id).filter(match=>match.teamAKey === key || match.teamBKey === key).reduce((sum,match)=>sum + Number(match.teamAKey === key ? match.scoreB : match.scoreA),0);
    entries.push({date:round.date, ids:round.teams[key], keeper:round.keepers[key] === playerId, conceded, result:round.championTeam === key ? 'win' : 'loss', goals:Number(round.contributions?.[playerId]?.goals)||0, assists:Number(round.contributions?.[playerId]?.assists)||0, mvp:round.mvpPlayerId === playerId, bagre:round.bolaMurchaPlayerId === playerId});
  }
  return entries.sort((a,b)=>a.date.localeCompare(b.date));
}
function keeperDayTotals(entries) {
  const days = new Map();
  entries.filter(entry=>entry.keeper).forEach(entry=>days.set(entry.date,(days.get(entry.date)||0)+entry.conceded));
  return [...days].map(([date,conceded])=>({date,conceded}));
}
// A closed three-team round contributes one result per rival, using the day champion.
function playerRivalries(playerId, history = state) {
  const rivals = new Map();
  const results = history.matches.filter(match=>!match.roundId);
  for (const round of history.rounds || []) {
    if (!round.closed || !['A','B','C'].includes(round.championTeam)) continue;
    for (const key of ['A','B','C'].filter(key=>key!==round.championTeam)) {
      results.push({date:round.date,teamA:round.teams[round.championTeam] || [],teamB:round.teams[key] || [],scoreA:1,scoreB:0});
    }
  }
  const chronological = results.map((match,index)=>({match,index})).sort((a,b)=>
    (a.match.date || '').localeCompare(b.match.date || '') ||
    (a.match.scheduleIndex ?? -a.index) - (b.match.scheduleIndex ?? -b.index));
  for (const {match} of chronological) {
    if (match.roundId && !(history.rounds || []).some(round => round.id === match.roundId && round.closed)) continue;
    if (match.scoreA == null || match.scoreB == null || match.scoreA === '' || match.scoreB === '') continue;
    const scoreA = Number(match.scoreA), scoreB = Number(match.scoreB);
    if (!Number.isFinite(scoreA) || !Number.isFinite(scoreB)) continue;
    const inA = (match.teamA || []).includes(playerId), inB = (match.teamB || []).includes(playerId);
    if (inA === inB) continue;
    const own = inA ? scoreA : scoreB, other = inA ? scoreB : scoreA;
    const ownIds = new Set(inA ? match.teamA : match.teamB);
    for (const id of new Set(inA ? match.teamB || [] : match.teamA || [])) {
      if (ownIds.has(id)) continue;
      if (!rivals.has(id)) rivals.set(id, {id, wins:0, draws:0, losses:0, streak:0, bestStreak:0, lossStreak:0, bestLossStreak:0, revenge:false});
      const rival = rivals.get(id);
      const result = own === other ? 'draws' : own > other ? 'wins' : 'losses';
      rival[result]++;
      if (result === 'wins') {
        if (rival.lossStreak >= 3) rival.revenge = true;
        rival.streak++;
        rival.bestStreak = Math.max(rival.bestStreak,rival.streak);
      } else rival.streak = 0;
      rival.lossStreak = result === 'losses' ? rival.lossStreak+1 : 0;
      rival.bestLossStreak = Math.max(rival.bestLossStreak,rival.lossStreak);
    }
  }
  return [...rivals.values()].sort((a,b) => b.wins-a.wins || (a.losses-b.losses) || a.id.localeCompare(b.id));
}
function playerAchievements(playerId, history = state) {
  const entries = playerDayEntries(playerId, history.matches, history);
  const count = predicate => entries.filter(predicate).length;
  // MVP e Bagre contam mesmo para quem foi escolhido sem estar na escalação.
  const awards = field => history.matches.filter(match => !match.roundId && match[field] === playerId).length + (history.rounds || []).filter(round => round.closed && round[field] === playerId).length;
  const total = (field,keeper) => entries.filter(entry=>entry.keeper === keeper).reduce((sum,entry)=>sum+entry[field],0);
  const badges = [];
  const addSeries = (key,icon,names,goals,value,unit) => goals.forEach((goal,index)=>badges.push({key:`${key}-${goal}`,icon,name:names[index],goal,value,unlocked:value>=goal,detail:`${Math.min(value,goal)}/${goal} ${unit}`,progress:Math.min(100,value/goal*100)}));
  addSeries('line-goals','⚽',['Estreou a conta','Faro de gol','Pesadelo da defesa','Máquina de gols'],[1,10,25,50],total('goals',false),'gols na linha');
  addSeries('line-assists','🎯',['Passe com carinho','Garçom do Bagres','Mesa servida','Chef das assistências'],[1,10,25,50],total('assists',false),'assistências na linha');
  addSeries('wins','🏆',['Pegou gosto por vencer','Colecionador de quintas','Nasceu para ganhar'],[5,10,25],count(entry=>entry.result==='win'),'vitórias');
  addSeries('mvp','⭐',['Dia de protagonista','Respeita o protagonista','Craque de carteirinha'],[1,5,10],awards('mvpPlayerId'),'MVPs');
  addSeries('presence','📅',['Figurinha carimbada','Só falta morar na quadra','Patrimônio do Bagres'],[5,10,25],new Set(entries.map(entry=>entry.date)).size,'dias jogados');
  addSeries('keeper-days','🧤',['Assumiu a bronca','Dono da meta','Guardião do Bagres'],[5,10,25],new Set(entries.filter(entry=>entry.keeper).map(entry=>entry.date)).size,'dias no gol');
  addSeries('keeper-goals','⚽',['Até o goleiro deixou o dele','Saiu do gol para o abraço','Goleiro artilheiro','Luvas e chuteira quente'],[1,3,5,10],total('goals',true),'gols como goleiro');
  addSeries('keeper-assists','🎯',['De luva também serve','Reposição com endereço','Lançamento de respeito','Garçom de luvas'],[1,3,5,10],total('assists',true),'assistências como goleiro');
  addSeries('bagre','🐟',['Batismo de bagre'],[1],awards('bolaMurchaPlayerId'),'Bagre');
  const keeperDays = keeperDayTotals(entries);
  const best = keeperDays.length ? Math.min(...keeperDays.map(day=>day.conceded)) : null;
  [20,15,10,8,6].forEach((limit,index)=>{
    const unlocked = best !== null && best < limit;
    const day = keeperDays.find(day=>day.conceded < limit);
    badges.push({key:`keeper-conceded-${limit}`,icon:'🧤',name:['Segurou a onda','Fechou a torneira','Muralha em construção','Aqui não passa fácil','Hoje o gol ficou pequeno'][index],unlocked,detail:`Menos de ${limit} gols em um dia completo no gol`,extra:best === null ? 'Ainda sem dia registrado no gol' : `Melhor dia: ${best} gols sofridos${day ? ' · conquistada em '+new Date(day.date+'T12:00:00').toLocaleDateString('pt-BR') : ''}`,progress:unlocked?100:0});
  });
  const partners = new Map();
  for (const entry of entries) for (const id of new Set(entry.ids)) {
    if (id === playerId || !['win','loss'].includes(entry.result)) continue;
    if (!partners.has(id)) partners.set(id,{id,win:new Set(),loss:new Set()});
    partners.get(id)[entry.result].add(entry.date);
  }
  for (const [key,result,goal,name,icon] of [['duo-win','win',5,'Dupla de respeito','🤝'],['duo-loss','loss',5,'Dupla que não dá certo','💀'],['duo-win10','win',10,'Dupla de Elite','🔥']]) {
    const sorted = [...partners.values()].sort((a,b)=>b[result].size-a[result].size || a.id.localeCompare(b.id));
    const winners = sorted.filter(partner=>partner[result].size>=goal);
    const value = sorted[0]?.[result].size || 0;
    const person = id => state.players.find(player=>player.id===id)?.name || 'Jogador removido';
    const people = sorted.filter(partner=>partner[result].size>0 && partner[result].size===value).map(partner=>({id:partner.id,name:person(partner.id),detail:`${partner[result].size}/${goal} ${result==='win'?'vitórias':'derrotas'} juntos`,progress:Math.min(100,partner[result].size/goal*100),unlocked:partner[result].size>=goal}));
    badges.push({key,icon,name,people,unlocked:winners.length>0,progress:Math.min(100,value/goal*100),detail:`${Math.min(value,goal)}/${goal} ${result==='win'?'vitórias':'derrotas'} com a mesma pessoa`,extra:winners.length ? winners.map(partner=>`${person(partner.id)} · ${partner[result].size}`).join(' / ') : sorted.length ? `Parceria mais próxima: ${person(sorted[0].id)}` : 'Jogue no mesmo time para começar'});
  }
  const rivals = playerRivalries(playerId, history);
  const record = rival => `${state.players.find(player=>player.id===rival.id)?.name || 'Jogador removido'}: ${rival.wins}V · ${rival.draws}E · ${rival.losses}D`;
  for (const [index,goal] of [10,20,30].entries()) {
    const progress = rival => Math.min(100, rival.wins/goal*100, Math.max(0,rival.wins-rival.losses)/5*100);
    const qualified = rivals.filter(rival=>rival.wins>=goal && rival.wins-rival.losses>=5);
    const closest = [...rivals].sort((a,b)=>progress(b)-progress(a) || b.wins-a.wins)[0];
    const people = rivals.filter(rival=>rival.wins>0 && rival.wins === rivals[0]?.wins).sort((a,b)=>progress(b)-progress(a) || b.wins-a.wins || a.id.localeCompare(b.id)).map(rival=>({id:rival.id,name:state.players.find(player=>player.id===rival.id)?.name || 'Jogador removido',detail:`${rival.wins}V · ${rival.draws}E · ${rival.losses}D · vantagem ${rival.wins-rival.losses>=0?'+':''}${rival.wins-rival.losses}`,progress:progress(rival),unlocked:rival.wins>=goal && rival.wins-rival.losses>=5}));
    badges.push({key:`rivalry-${goal}`,people,icon:['🦆','🏡','📒'][index],name:['Meu Patinho','Freguês da Casa','Cliente Fidelidade'][index],unlocked:qualified.length>0,progress:closest?progress(closest):0,detail:`Vença o mesmo adversário ${goal} vezes, com pelo menos 5 vitórias de vantagem no confronto direto.`,extra:qualified.length?qualified.map(record).join(' / '):closest?`Mais próximo: ${record(closest)}`:'Jogue contra outros jogadores para começar'});
  }
  for (const [key,icon,name,detail,value,goal] of [
    ['rivalry-streak','😤','Pedra no Sapato','Vença 3 confrontos seguidos contra o mesmo adversário. Empates e derrotas interrompem a sequência.',rival=>rival.bestStreak,3],
    ['rivalry-revenge','🔥','Deu o Troco','Vença um adversário após perder os 3 confrontos anteriores contra ele.',rival=>rival.revenge?4:Math.min(3,rival.bestLossStreak),4]
  ]) {
    const qualified = rivals.filter(rival=>value(rival)>=goal);
    const best = Math.max(0,...rivals.map(value));
    badges.push({key,icon,name,detail,opponentIds:qualified.map(rival=>rival.id),unlocked:qualified.length>0,progress:Math.min(100,best/goal*100),extra:qualified.length ? `Contra: ${qualified.slice(0,4).map(rival=>state.players.find(player=>player.id===rival.id)?.name || 'Jogador removido').join(', ')}` : 'Conta apenas a sequência de confrontos contra a mesma pessoa.'});
  }
  return badges;
}
function achievementPeople(badge) {
  const people = (badge.people || []).slice(0,4);
  if (!people.length) return '';
  const names = people.map(person=>escapeHtml(person.name)).join(', ');
  const label = badge.unlocked ? 'Conquistada com' : people.length>1 ? 'Mais próximos' : 'Mais próximo';
  const record = badge.key.startsWith('rivalry-') ? `<span class="achievement-nearest-record">${escapeHtml(people[0].detail.split('V')[0]+' vitórias contra cada um')}</span>` : '';
  return `<p class="achievement-extra">${label}: ${names}${record}</p>`;
}
function renderAchievements(player) {
  const badges = playerAchievements(player.id);
  const earned = badges.filter(badge=>badge.unlocked);
  const card = badge => `<article class="achievement ${badge.unlocked?'is-unlocked':''}"><span class="achievement-icon" aria-hidden="true">${badge.icon}</span><div><span class="achievement-status">${badge.unlocked?'✓ Conquistada':'Próxima meta'}</span><h4>${escapeHtml(badge.name)}</h4><p>${escapeHtml(badge.detail)}</p>${badge.people?.length?achievementPeople(badge):badge.extra?`<p class="achievement-extra">${escapeHtml(badge.extra)}</p>`:''}${badge.unlocked?'':`<progress max="100" value="${badge.progress}" aria-label="Progresso: ${escapeHtml(badge.name)}"></progress>`}</div></article>`;
  const family = badge => badge.key.replace(/-\d+$/, '');
  const nextFamilies = new Set();
  const next = badges.filter(badge=>{
    if(badge.unlocked || nextFamilies.has(family(badge))) return false;
    nextFamilies.add(family(badge)); return true;
  }).sort((a,b)=>b.progress-a.progress).slice(0,3);
  const groups = [
    ['⚽','Jogador', badge=>!badge.key.startsWith('keeper-')&&!badge.key.startsWith('duo-')&&!badge.key.startsWith('rivalry-')],
    ['🧤','Goleiro', badge=>badge.key.startsWith('keeper-')],
    ['🤝','Duplas', badge=>badge.key.startsWith('duo-')],
    ['🦆','Rivalidades', badge=>badge.key.startsWith('rivalry-')]
  ];
  $('#playerAchievements').innerHTML = `<div class="section-heading"><div><h3>Conquistas</h3></div><span class="pill">${earned.length} de ${badges.length}</span></div><p class="muted achievement-help">Medalhas do histórico completo, independentemente do filtro dos Stats.</p><div class="achievement-showcase"><h4 class="achievement-section-title">🏅 Já conquistadas <span>${earned.length}</span></h4>${earned.length?`<div class="achievement-grid">${earned.map(card).join('')}</div>`:'<p class="achievement-empty">Suas primeiras medalhas vão aparecer aqui. Confira as próximas metas abaixo.</p>'}<h4 class="achievement-section-title">🎯 Próximas metas</h4><div class="achievement-grid">${next.map(card).join('')}</div></div><div class="achievement-catalog"><p class="achievement-catalog-label">Explore todas as conquistas</p>${groups.map(([icon,label,predicate])=>{const items=badges.filter(predicate);return `<details class="achievement-category"><summary><span>${icon} ${label}</span><span class="achievement-category-count">${items.filter(badge=>badge.unlocked).length}/${items.length} <span aria-hidden="true">⌄</span></span></summary><div class="achievement-grid">${items.map(card).join('')}</div></details>`;}).join('')}</div><details class="achievement-rules"><summary>Como funciona?</summary><p>Contamos apenas jogos e rodadas encerrados. Um dia com três times conta uma vez nas conquistas gerais e de duplas. Nas rivalidades, uma rodada de três times conta uma única vez por adversário: o campeão do dia vence os jogadores dos outros dois times. Os derrotados perdem para o campeão, sem resultado de rivalidade entre si. Os placares dos jogos curtos não entram nessa contagem; empates não somam vitórias e as metas de 10, 20 e 30 vitórias exigem pelo menos 5 vitórias a mais que derrotas contra o adversário. Nas conquistas de sequência, empates e derrotas interrompem as vitórias seguidas. Pedra no Sapato e Deu o Troco permanecem conquistadas após atingir a sequência, enquanto os resultados que deram origem a elas forem mantidos. As conquistas são recalculadas se os resultados forem corrigidos.</p></details>`;
}

function renderKeeperChart(player,matches) {
  const rows = keeperDayTotals(playerDayEntries(player.id,matches));
  const target = $('#playerStatsChart');
  if (!rows.length) { target.innerHTML='<p class="empty-state">Sem dias encerrados como goleiro neste período.</p>'; return; }
  const width=Math.max(640,rows.length*70+90), max=Math.max(1,...rows.map(row=>row.conceded));
  const x=i=>rows.length===1?width/2:45+i*(width-80)/(rows.length-1), y=n=>210-n/max*170;
  const date=value=>new Date(value+'T12:00:00').toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit'});
  target.innerHTML=`<p class="muted small">Gols sofridos por dia completo no gol. Menor é melhor; na rodada com três times, soma todos os confrontos do time.</p><div class="stats-chart-scroll"><svg class="keeper-chart" viewBox="0 0 ${width} 250" role="img" aria-label="Gols sofridos por data de ${escapeHtml(player.name)}"><line x1="45" y1="210" x2="${width-35}" y2="210" class="stats-chart-grid"/><polyline points="${rows.map((row,i)=>`${x(i)},${y(row.conceded)}`).join(' ')}" fill="none" stroke="#62baff" stroke-width="3"/>${rows.map((row,i)=>`<circle cx="${x(i)}" cy="${y(row.conceded)}" r="6" fill="#62baff"><title>${date(row.date)}: ${row.conceded} gols sofridos</title></circle><text x="${x(i)}" y="${y(row.conceded)-14}" text-anchor="middle" class="stats-chart-label">${row.conceded}</text><text x="${x(i)}" y="240" text-anchor="middle" class="stats-chart-label">${date(row.date)}</text>`).join('')}</svg></div><details class="stats-chart-data"><summary>Ver números por data</summary><div class="table-scroll"><table><thead><tr><th>Data</th><th>Gols sofridos no dia</th></tr></thead><tbody>${rows.map(row=>`<tr><td>${new Date(row.date+'T12:00:00').toLocaleDateString('pt-BR')}</td><td>${row.conceded}</td></tr>`).join('')}</tbody></table></div></details>`;
}

function rivalryBreakdown(a,b) {
  const days=[];
  for(const m of state.matches) if(!m.roundId && Number.isFinite(m.scoreA) && Number.isFinite(m.scoreB))
    days.push({date:m.date,teams:[m.teamA,m.teamB],winner:m.scoreA===m.scoreB?-1:m.scoreA>m.scoreB?0:1});
  for(const r of state.rounds || []) if(r.closed && ["A","B","C"].includes(r.championTeam))
    days.push({date:r.date,teams:[r.teams.A,r.teams.B,r.teams.C],winner:["A","B","C"].indexOf(r.championTeam)});
  days.sort((x,y)=>x.date.localeCompare(y.date));
  const result={versus:[0,0],draw:0,neither:0,together:[0,0,0],best:[0,0]};
  const streak=[0,0];
  for(const day of days){
    const x=day.teams.findIndex(t=>t?.includes(a)),y=day.teams.findIndex(t=>t?.includes(b));
    if(x<0||y<0)continue;
    if(x===y){result.together[day.winner<0?1:day.winner===x?0:2]++;continue;}
    const win=day.winner===x?0:day.winner===y?1:-1;
    if(win>=0)result.versus[win]++;
    else if(day.winner<0)result.draw++;
    else result.neither++;
    for(let i=0;i<2;i++){streak[i]=win===i?streak[i]+1:0;result.best[i]=Math.max(result.best[i],streak[i]);}
  }
  return result;
}
function renderRivalry(){
  const controls=[$("#rivalryFirst"),$("#rivalrySecond")],out=$("#rivalryResult");
  if(!out||controls.some(c=>!c))return;
  const players=[...state.players].sort((a,b)=>a.name.localeCompare(b.name,"pt-BR"));
  controls.forEach((c,i)=>{
    const previous=c.value;
    c.innerHTML='<option value="">Escolha um jogador</option>'+players.map(p=>'<option value="'+escapeHtml(p.id)+'">'+escapeHtml(p.name)+'</option>').join("");
    if(players.some(p=>p.id===previous))c.value=previous;
    c.disabled=players.length<2;
  });
  const [a,b]=controls.map(c=>players.find(p=>p.id===c.value));
  if(!a||!b||a.id===b.id){out.textContent=a&&b?"Escolha dois jogadores diferentes.":"Escolha dois jogadores para comparar.";return;}
  const r=rivalryBreakdown(a.id,b.id), names=[escapeHtml(a.name),escapeHtml(b.name)];
  const total=r.versus[0]+r.versus[1]+r.draw+r.neither, together=r.together.reduce((x,y)=>x+y,0);
  out.innerHTML='<div class="stats-group"><h4>Frente a frente · '+total+'</h4><p>'+names[0]+' <strong>'+r.versus[0]+' × '+r.versus[1]+'</strong> '+names[1]+'</p><p>Empates: '+r.draw+' · Terceiro time campeão: '+r.neither+'</p><p>Maior sequência de vitórias: '+names[0]+' '+r.best[0]+' · '+names[1]+' '+r.best[1]+'</p></div><div class="stats-group"><h4>No mesmo time · '+together+'</h4><p>'+r.together[0]+' vitórias · '+r.together[1]+' empates · '+r.together[2]+' derrotas</p></div>';
}

function technicalScore(value) {
  return Number.isInteger(value) && value >= 0 && value <= 99 ? value : null;
}

function technicalRadar(player, role) {
  const attributes = TECHNICAL_ATTRIBUTES[role].map(([key, label]) => ({
    label, score: technicalScore(player.technicalProfile?.[role]?.[key])
  }));
  const center = [240, 164], radius = 108;
  const point = (index, fraction = 1) => {
    const angle = index * Math.PI / 3 - Math.PI / 2;
    return [center[0] + Math.cos(angle) * radius * fraction, center[1] + Math.sin(angle) * radius * fraction];
  };
  const coordinate = ([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`;
  const polygon = fraction => attributes.map((_, i) => coordinate(point(i, fraction))).join(" ");
  const complete = attributes.every(attribute => attribute.score !== null);
  const filled = attributes.some(attribute => attribute.score !== null);
  const labels = [
    [240, 22, "middle"], [344, 104, "start"], [344, 216, "start"],
    [240, 292, "middle"], [136, 216, "end"], [136, 104, "end"]
  ];
  const description = attributes.map(({ label, score }) => `${label}: ${score ?? "sem avaliação"}`).join(". ");
  return `<svg class="technical-radar" viewBox="0 0 480 328" role="img" aria-label="${escapeHtml(description)}">
    <title>Atributos de ${escapeHtml(player.name)} · ${TECHNICAL_ROLES[role]}</title>
    ${[.25, .5, .75, 1].map(fraction => `<polygon class="technical-radar-grid${fraction === 1 ? " technical-radar-outer" : ""}" points="${polygon(fraction)}" />`).join("")}
    ${attributes.map((_, i) => { const [x, y] = point(i); return `<line class="technical-radar-axis" x1="${center[0]}" y1="${center[1]}" x2="${x}" y2="${y}" />`; }).join("")}
    ${complete ? `<polygon class="technical-radar-fill" points="${attributes.map(({ score }, i) => coordinate(point(i, score / 99))).join(" ")}" />` : ""}
    ${attributes.map(({ label, score }, i) => {
      const [x, y] = point(i, (score ?? 0) / 99);
      const [labelX, labelY, anchor] = labels[i];
      return `${score === null ? "" : `<circle class="technical-radar-dot" cx="${x}" cy="${y}" r="4.5"><title>${label}: ${score}</title></circle>`}
        <text x="${labelX}" y="${labelY}" text-anchor="${anchor}" class="technical-radar-label">${label}<tspan x="${labelX}" dy="22" class="technical-radar-value">${score ?? "—"}</tspan></text>`;
    }).join("")}
  </svg>${!filled ? '<p class="technical-radar-note">Avaliação ainda não cadastrada.</p>' : !complete ? '<p class="technical-radar-note">Avaliação em preenchimento.</p>' : ""}`;
}

function technicalRoleContent(player, role) {
  const styles = player.technicalProfile?.playStyles?.[role] || [];
  return `${styles.length ? `<ul class="technical-style-tags" aria-label="Estilos de jogo em ${TECHNICAL_ROLES[role]}">${styles.map(style => `<li>${escapeHtml(style)}</li>`).join("")}</ul>` : ""}
    ${technicalRadar(player, role)}`;
}

function technicalPanel(player) {
  const profile = player.technicalProfile || {};
  const metadata = [["Pé dominante", profile.dominantFoot], ["Posição", profile.position]];
  if (profile.playStyle) metadata.push(["Estilo cadastrado", profile.playStyle]);
  return `<section id="playerTechnicalPanel" class="player-technical-panel hidden" aria-label="Perfil técnico">
    <header class="technical-identity">
      ${playerAvatar(player, "technical-avatar")}
      <div class="technical-identity-info"><h3>${escapeHtml(player.name)}</h3>
        <dl>${metadata.map(([label, value]) => `<div><dt>${label}</dt><dd>${escapeHtml(value || "A definir")}</dd></div>`).join("")}</dl>
      </div>
      ${adminMode ? '<button type="button" class="button ghost technical-edit" data-technical-edit>Editar perfil</button>' : ""}
    </header>
    <div class="technical-role-tabs" role="group" aria-label="Posição avaliada">
      ${Object.entries(TECHNICAL_ROLES).map(([role, label]) => `<button type="button" data-technical-role="${role}" aria-pressed="${technicalRole === role}">${label}</button>`).join("")}
    </div>
    <div id="technicalRadarContent" class="technical-radar-content">${technicalRoleContent(player, technicalRole)}</div>
  </section>`;
}

function selectPlayerCardTab(tab) {
  playerCardTab = tab;
  const technical = tab === "technical";
  $("#playerStatsProfile").classList.toggle("technical-active", technical);
  $("#playerStatsProfile .player-card-photo").classList.toggle("hidden", technical);
  $("#playerStatsProfile .player-card-body").classList.toggle("hidden", technical);
  $("#playerTechnicalPanel").classList.toggle("hidden", !technical);
  $$("[data-player-card-tab]").forEach(button => button.setAttribute("aria-pressed", String(button.dataset.playerCardTab === tab)));
}

function openTechnicalEditor(playerId) {
  if (!adminMode || technicalEditorSaving) return;
  const player = state.players.find(item => item.id === playerId);
  if (!player) return;
  editingTechnicalPlayerId = playerId;
  const profile = player.technicalProfile || {};
  $("#technicalEditorTitle").textContent = `Perfil técnico · ${player.name}`;
  $("#technicalDominantFoot").value = profile.dominantFoot || "";
  $("#technicalPosition").value = profile.position || "";
  $("#technicalLegacyStyle").classList.toggle("hidden", !profile.playStyle);
  $("#technicalLegacyStyleName").textContent = profile.playStyle || "";
  $("#removeTechnicalLegacyStyle").checked = false;
  $("#technicalAttributeInputs").innerHTML = Object.entries(TECHNICAL_ATTRIBUTES).map(([role, fields]) => `
    <fieldset class="technical-attribute-group"><legend>${TECHNICAL_ROLES[role]}</legend>
      <div class="technical-attribute-grid">${fields.map(([key, label]) => `<label>${label}
        <input type="number" inputmode="numeric" min="0" max="99" step="1" placeholder="—" name="${role}.${key}" value="${technicalScore(profile[role]?.[key]) ?? ""}" />
      </label>`).join("")}</div>
      <div class="technical-style-options" role="group" aria-label="Estilos de jogo · ${TECHNICAL_ROLES[role]}">
        <p>Estilos de jogo <span>Até ${MAX_TECHNICAL_STYLES}</span></p>
        ${TECHNICAL_PLAY_STYLES[role].map(style => `<label class="technical-style-option">
          <input type="checkbox" name="${role}.styles" data-technical-style="${role}" value="${escapeHtml(style)}"${profile.playStyles?.[role]?.includes(style) ? " checked" : ""} />
          <span>${escapeHtml(style)}</span>
        </label>`).join("")}
      </div>
    </fieldset>`).join("");
  for (const role of Object.keys(TECHNICAL_ROLES)) updateTechnicalStyleOptions(role);
  $("#technicalEditorError").classList.add("hidden");
  openDialog($("#technicalProfileDialog"));
}

function updateTechnicalStyleOptions(role) {
  const choices = $$("[data-technical-style]").filter(choice => choice.dataset.technicalStyle === role);
  const atLimit = choices.filter(choice => choice.checked).length >= MAX_TECHNICAL_STYLES;
  choices.forEach(choice => { choice.disabled = atLimit && !choice.checked; });
}

async function saveTechnicalProfile(event) {
  event.preventDefault();
  if (!adminMode || technicalEditorSaving) return;
  const player = state.players.find(item => item.id === editingTechnicalPlayerId);
  if (!player) return;
  const form = event.currentTarget;
  const fields = new FormData(form);
  const profile = {};
  const priorStyle = player.technicalProfile?.playStyle;
  if (priorStyle && !fields.has("removeLegacyPlayStyle")) profile.playStyle = priorStyle;
  for (const key of ["dominantFoot", "position"]) {
    const value = String(fields.get(key) || "").trim();
    if (value) profile[key] = value;
  }
  const playStyles = {};
  for (const [role, attributes] of Object.entries(TECHNICAL_ATTRIBUTES)) {
    const picked = [...new Set(fields.getAll(`${role}.styles`))];
    if (picked.length > MAX_TECHNICAL_STYLES || picked.some(style => !TECHNICAL_PLAY_STYLES[role].includes(style))) return;
    if (picked.length) playStyles[role] = picked;
    const scores = {};
    for (const [key] of attributes) {
      const value = fields.get(`${role}.${key}`);
      if (value === "" || value == null) continue;
      const score = technicalScore(Number(value));
      if (score === null) return;
      scores[key] = score;
    }
    if (Object.keys(scores).length) profile[role] = scores;
  }
  if (Object.keys(playStyles).length) profile.playStyles = playStyles;
  const previous = player.technicalProfile;
  if (Object.keys(profile).length) player.technicalProfile = profile;
  else delete player.technicalProfile;
  technicalEditorSaving = true;
  $("#technicalEditorError").classList.add("hidden");
  $("#technicalEditorFields").disabled = true;
  form.querySelectorAll("button").forEach(button => button.disabled = true);
  try {
    if (!await persist()) {
      if (previous === undefined) delete player.technicalProfile;
      else player.technicalProfile = previous;
      $("#technicalEditorError").textContent = "Não foi possível salvar o perfil. Confira a conexão ou recarregue a página e tente novamente.";
      $("#technicalEditorError").classList.remove("hidden");
      return;
    }
    closeDialog($("#technicalProfileDialog"));
    renderPlayerStats();
    showToast("Perfil técnico atualizado");
  } finally {
    technicalEditorSaving = false;
    $("#technicalEditorFields").disabled = false;
    form.querySelectorAll("button").forEach(button => button.disabled = false);
  }
}

function renderPlayerStats() {
  const periodInput = $("#playerStatsPeriod");
  if (!["month","year","all"].includes(periodInput.value)) periodInput.value = "year";
  const period = periodInput.value;
  $("#playerStatsMonthLabel").classList.toggle("hidden", period !== "month");
  $("#playerStatsYearLabel").classList.toggle("hidden", period !== "year");
  if (!$("#playerStatsMonth").value) $("#playerStatsMonth").value = currentMonthValue();
  const playerSelect = $("#playerStatsSelect");
  const previousPlayer = playerSelect.value;
  const players = state.players.slice().sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  playerSelect.innerHTML = players.length
    ? players.map(player => `<option value="${escapeHtml(player.id)}">${escapeHtml(player.name)}</option>`).join("")
    : '<option value="">Nenhum jogador cadastrado</option>';
  playerSelect.disabled = players.length === 0;
  if (!players.length) {
    $("#playerStatsChart").innerHTML = '<p class="empty-state">Cadastre jogadores para acompanhar a evolução.</p>';
    $("#playerStatsProfile").innerHTML = "";
    $("#playerAchievements").innerHTML = "";
    $("#playerStatsGrid").innerHTML = '<div class="empty-state">Cadastre jogadores para consultar os stats.</div>';
    $("#playerStatsEmpty").classList.add("hidden");
    return;
  }
  playerSelect.value = players.some(player => player.id === previousPlayer) ? previousPlayer : players[0].id;

  const yearSelect = $("#playerStatsYear");
  const previousYear = yearSelect.value;
  const years = new Set([currentYearValue()]);
  state.matches.forEach(match => { if (/^\d{4}-\d{2}-\d{2}$/.test(match.date)) years.add(match.date.slice(0, 4)); });
  const sortedYears = [...years].sort((a, b) => Number(b) - Number(a));
  yearSelect.innerHTML = sortedYears.map(year => `<option value="${year}">${year}</option>`).join("");
  yearSelect.value = sortedYears.includes(previousYear) ? previousYear : currentYearValue();

  const player = players.find(item => item.id === playerSelect.value);
  const selectedYear = yearSelect.value;
  const selectedMonth = $("#playerStatsMonth").value;
  const matches = statsMatchesForPeriod(period,selectedYear,selectedMonth);
  const periodLabel = period === "all" ? "Histórico completo" : period === "month" ? new Date(`${selectedMonth}-01T12:00:00`).toLocaleDateString("pt-BR", {month:"long",year:"numeric"}) : `Temporada ${selectedYear}`;
  const stats = rankingStatsForMatches(matches).get(player.id) || emptyStats();
  const lineAverage = value => stats.lineGames ? (value / stats.lineGames).toFixed(2).replace(".", ",") : "—";
  const winRate = stats.games ? `${Math.round(stats.wins / stats.games * 100)}%` : "0%";
  let mainStats = [["Gols", stats.goals, "⚽", "blue"], ["Assistências", stats.assists, "↗", "red"], ["Vitórias", stats.wins, "🏆", "gold"], ["Partidas", stats.games, "▦", "silver"], ["MVPs", stats.mvps, "★", "gold"], ["Bagre", stats.bolaMurchas, "🐟", "blue"]];
  const history = playerDayEntries(player.id);
  const keeperFocus = new Set(history.filter(entry=>entry.keeper).map(entry=>entry.date)).size > new Set(history.filter(entry=>!entry.keeper).map(entry=>entry.date)).size;
  const periodEntries = playerDayEntries(player.id,matches);
  const keeperWins = periodEntries.filter(entry=>entry.keeper && entry.result==='win').length;
  if (keeperFocus) mainStats = [["Dias no gol", new Set(periodEntries.filter(entry=>entry.keeper).map(entry=>entry.date)).size, "🧤", "blue"], ["Gols sofridos", stats.goalkeeperConceded || 0, "🥅", "red"], ["Média por dia", stats.goalkeeperGames ? ((stats.goalkeeperConceded || 0)/new Set(periodEntries.filter(entry=>entry.keeper).map(entry=>entry.date)).size).toFixed(2).replace('.',',') : '—', "▦", "silver"], ["Vitórias no gol", keeperWins, "🏆", "gold"], ["Gols como goleiro", (stats.goals||0)-(stats.lineGoals||0), "⚽", "blue"], ["Assistências no gol", (stats.assists||0)-(stats.lineAssists||0), "↗", "red"]];
  const groups = [
    ["NA LINHA", [["Partidas na linha", stats.lineGames || 0], ["Gols", stats.lineGoals || 0], ["Assistências", stats.lineAssists || 0], ["Média de gols", lineAverage(stats.lineGoals)], ["Média de assistências", lineAverage(stats.lineAssists)]]],
    ["RESULTADOS", [["Partidas", stats.games], ["Taxa de vitória", winRate], ["Empates", stats.draws], ["Derrotas", stats.losses], ["Vitórias", stats.wins]]],
    ["PREMIAÇÕES", [["MVP", stats.mvps], ["Bagre", stats.bolaMurchas]]],
    ["COMO GOLEIRO FIXO", [["Partidas no gol", stats.goalkeeperGames || 0], ["Gols feitos", (stats.goals || 0) - (stats.lineGoals || 0)], ["Assistências", (stats.assists || 0) - (stats.lineAssists || 0)], ["Gols sofridos", stats.goalkeeperGames ? stats.goalkeeperConceded : "—"], ["Gols sofridos por jogo", goalkeeperAverage(stats)]]]
  ];
  const keeperStats = [["Partidas no gol", stats.goalkeeperGames || 0], ["Gols sofridos / jogo", goalkeeperAverage(stats)], ["Gols feitos", (stats.goals || 0) - (stats.lineGoals || 0)], ["Assistências", (stats.assists || 0) - (stats.lineAssists || 0)]];
  $("#playerStatsProfile").innerHTML = `
    <div class="player-card-tabs" role="group" aria-label="Informações do jogador">
      <button type="button" data-player-card-tab="stats" aria-pressed="${playerCardTab === "stats"}">Estatísticas</button>
      <button type="button" data-player-card-tab="technical" aria-pressed="${playerCardTab === "technical"}">Perfil técnico</button>
    </div>
    <div class="player-card-photo">${playerAvatar(player, "player-card-portrait")}</div>
    <div class="player-card-body"><header class="player-card-heading"><h3>${escapeHtml(player.name)}</h3>${keeperFocus ? '<p class="keeper-profile-caption">🧤 Guardião da meta</p>' : ""}<p class="player-card-period">${escapeHtml(periodLabel)}</p></header>
    <dl class="player-card-metrics">${mainStats.map(([label, value, icon, color]) => `<div class="player-card-metric metric-${color}"><span class="player-card-icon" aria-hidden="true">${icon}</span><div><dd>${value}</dd><dt>${label}</dt></div></div>`).join("")}</dl>
    <section class="player-card-keeper" aria-label="Estatísticas como goleiro fixo"><h4>NO GOL</h4><dl>${keeperStats.map(([label,value]) => `<div><dd>${value}</dd><dt>${label}</dt></div>`).join("")}</dl></section></div>
    ${technicalPanel(player)}`;
  selectPlayerCardTab(playerCardTab);
  $$("[data-player-card-tab]").forEach(button => button.addEventListener("click", () => selectPlayerCardTab(button.dataset.playerCardTab)));
  $$("[data-technical-role]").forEach(button => button.addEventListener("click", () => {
    technicalRole = button.dataset.technicalRole;
    $$("[data-technical-role]").forEach(control => control.setAttribute("aria-pressed", String(control === button)));
    $("#technicalRadarContent").innerHTML = technicalRoleContent(player, technicalRole);
  }));
  $("[data-technical-edit]")?.addEventListener("click", () => openTechnicalEditor(player.id));
  $("#playerStatsGrid").innerHTML = groups.map(([title, metrics]) => `<article class="stats-group"><h4>${title}</h4><dl>${metrics.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join("")}</dl></article>`).join("");
  $("#playerStatsEmpty").classList.toggle("hidden", stats.games > 0);
  $("#playerStatsEmpty").textContent = `${player.name} ainda não tem partidas registradas neste período.`;
  $("#stats-evolution-title").textContent = keeperFocus ? "Sua evolução no gol" : "Sua evolução";
  $("#statsChartPill").textContent = keeperFocus ? "Gols sofridos por dia" : "Gols + assistências";
  if (keeperFocus) renderKeeperChart(player,matches); else renderStatsChart(player,matches);
  $("#playerStatsGrid").innerHTML += personalRecordsMarkup(player);
  renderAchievements(player);
}

function renderTeams() {
  $("#matchDateLabel").textContent = state.matchDate ? new Date(`${state.matchDate}T12:00:00`).toLocaleDateString("pt-BR", { day: "2-digit", month: "short" }) : "";
  const drawTeam = (team, target) => {
    $(target).innerHTML = entryPlayers(team).sort((a, b) => Number(!!b.fixedGoalkeeper) - Number(!!a.fixedGoalkeeper)).map(player => `
      <div class="team-player ${selectedSwapId === player.id ? "swap-selected" : ""}">
        <span class="team-person">${playerAvatar(player)}<b>${escapeHtml(player.name)}${player.fixedGoalkeeper ? '<small class="keeper-badge">Goleiro fixo</small>' : ""}</b></span>
        ${adminMode ? `<span class="team-player-actions"><span class="rating" title="${player.fixedGoalkeeper ? (availablePlayers().filter(item=>item.fixedGoalkeeper).length === activeTeamKeys().length ? "Nota no gol usada no equilíbrio" : balanceWeight(player) === 5 ? "Goleiro único: peso 5 no equilíbrio dos times" : "Goleiros incompletos: nota desconsiderada") : "Nota na linha"}">${player.fixedGoalkeeper ? goalkeeperBalanceLabel(player) : player.rating || "—"}</span><button class="swap-button" type="button" data-swap="${escapeHtml(player.id)}" aria-pressed="${selectedSwapId === player.id}" aria-label="${selectedSwapId === player.id ? "Cancelar troca de" : "Selecionar para troca:"} ${escapeHtml(player.name)}">${selectedSwapId === player.id ? "Selecionado" : "Trocar"}</button></span>` : ""}
      </div>`).join("");
  };
  drawTeam("A", "#teamAList");
  drawTeam("B", "#teamBList");
  drawTeam("C", "#teamCList");
  $("#teamCCard").classList.toggle("hidden", activeTeamKeys().length < 3);
  $(".teams-grid").classList.toggle("three-teams", activeTeamKeys().length === 3);
  $("#teamCTotal").textContent = adminMode ? teamTotal("C") : "";
  $$("#teamAList [data-swap], #teamBList [data-swap], #teamCList [data-swap]").forEach(button =>
    button.addEventListener("click", () => selectSwap(button.dataset.swap)));
  if (adminMode) {
    const selected = state.players.find(player => player.id === selectedSwapId);
    $("#swapHint").textContent = selected
      ? `${selected.name} selecionado. Escolha um jogador do outro time para trocar, ou clique nele novamente para cancelar.`
      : "Para trocar, selecione um jogador de cada time.";
  }
  const totalA = teamTotal("A");
  const totalB = teamTotal("B");
  $("#teamATotal").textContent = adminMode ? totalA : "";
  $("#teamBTotal").textContent = adminMode ? totalB : "";
  $("#scoreATeamLabel").textContent = state.teamAName;
  $("#scoreBTeamLabel").textContent = state.teamBName;
  renderContributions();

  const strip = $("#balanceStrip");
  const label = $("#balanceLabel");
  const hint = $("#balanceHint");
  const countA = teamPlayers("A").length;
  const countB = teamPlayers("B").length;
  const difference = Math.abs(totalA - totalB);
  strip.className = "balance-strip";
  if (!adminMode) {
    label.textContent = countA && countB ? "Times da semana" : "Times ainda não montados";
    hint.textContent = countA && countB ? `${countA} × ${countB} jogadores` : "A escalação aparece aqui quando for montada.";
    return;
  }
  if (activeTeamKeys().length === 3) {
    label.textContent = "Rodada com três times";
    hint.textContent = activeTeamKeys().map(key => `${state[`team${key}Name`]}: ${teamPlayers(key).length} jogadores`).join(" · ");
  } else if (!countA || !countB) {
    label.textContent = "Times ainda não montados";
    hint.textContent = state.players.length ? "Escolha os jogadores ou use “Equilibrar times”." : "Cadastre os jogadores para começar.";
  } else if (difference <= 1 && Math.abs(countA - countB) <= 1) {
    strip.classList.add("good");
    label.textContent = "Confronto equilibrado";
    hint.textContent = `Diferença de ${difference} ${difference === 1 ? "ponto" : "pontos"}.`;
  } else {
    strip.classList.add("warn");
    label.textContent = "Vale ajustar os times";
    hint.textContent = `Diferença de ${difference} pontos entre as equipes.`;
  }
}

function selectSwap(id) {
  if (!adminMode || currentRound()) return;
  const player = state.players.find(item => item.id === id && item.available !== false && activeTeamKeys().includes(item.team));
  if (!player) return;
  if (selectedSwapId === id) {
    selectedSwapId = null;
  } else {
    const previous = state.players.find(item => item.id === selectedSwapId);
    if (previous && previous.available !== false && activeTeamKeys().includes(previous.team) && previous.team !== player.team) {
      const oldTeam = previous.team;
      previous.team = player.team;
      player.team = oldTeam;
      if (hasGoalkeeperConflict()) { player.team = previous.team; previous.team = oldTeam; selectedSwapId = null; renderTeams(); showToast("A troca deixaria dois goleiros fixos no mesmo time"); return; }
      selectedSwapId = null;
      persist();
      renderSquad();
      showToast(`${previous.name} e ${player.name} trocaram de time`);
    } else {
      selectedSwapId = id;
    }
  }
  renderTeams();
}

function renderContributions() {
  const target = $("#contributions");
  const previous = {};
  target.querySelectorAll('[data-goals], [data-assists]').forEach(input => {
    const id = input.dataset.goals || input.dataset.assists;
    previous[id] ??= {};
    previous[id][input.dataset.goals ? "goals" : "assists"] = input.value;
  });
  if (!teamPlayers("A").length || !teamPlayers("B").length) {
    target.innerHTML = '<p class="muted small">Monte os times para registrar gols e assistências por jogador.</p>';
    return;
  }
  target.innerHTML = activeTeamKeys().map(key => [key, currentRound()?.names[key] || state[`team${key}Name`]]).map(([team, name]) => `
    <div class="contribution-team kit-${team.toLowerCase()}">
      <h4>${escapeHtml(name)}</h4>
      ${entryPlayers(team).map(player => `
        <div class="contribution-row">
          <strong>${escapeHtml(player.name)}</strong>
          <label>Gols<input type="number" min="0" max="99" value="${escapeHtml(previous[player.id]?.goals ?? currentRound()?.contributions?.[player.id]?.goals ?? 0)}" required data-goals="${player.id}" aria-label="Gols de ${escapeHtml(player.name)}" /></label>
          <label>Assistências<input type="number" min="0" max="99" value="${escapeHtml(previous[player.id]?.assists ?? currentRound()?.contributions?.[player.id]?.assists ?? 0)}" required data-assists="${player.id}" aria-label="Assistências de ${escapeHtml(player.name)}" /></label>
        </div>`).join("")}
    </div>`).join("");
}

function matchMonthlyMembers() {
  return new Set(state.monthlyMembers?.[(state.matchDate || "").slice(0,7)] || []);
}
function selectMatchMonthlyMembers() {
  if (!adminMode || currentRound()) return 0;
  const members = matchMonthlyMembers();
  let count = 0;
  state.players.forEach(player => { if (members.has(player.id)) { player.available = true; count++; } });
  return count;
}
function renderSquad() {
  const selected = availablePlayers();
  const monthly = matchMonthlyMembers();
  $("#availableCount").textContent = `${selected.length} de ${state.players.length} confirmados`;
  $("#unassignedCount").textContent = `${selected.filter(player => !player.team).length} sem time`;
  $("#squadList").innerHTML = state.players
    .slice()
    .sort((a, b) => (a.available === false) - (b.available === false) || (adminMode ? b.rating - a.rating : 0) || a.name.localeCompare(b.name, "pt-BR"))
    .map(player => `
      <div class="squad-row ${player.available === false ? "unavailable" : ""}">
        <label class="availability-label"><input type="checkbox" data-available="${player.id}" ${player.available !== false ? "checked" : ""} ${!adminMode ? "disabled" : ""} /><span class="squad-person"><span>${escapeHtml(player.name)}${monthly.has(player.id) ? '<span class="squad-monthly-star" title="Mensalista no mês da partida" aria-label="Mensalista no mês da partida">*</span>' : ""}</span>${adminMode ? `<span class="rating">${player.fixedGoalkeeper ? goalkeeperBalanceLabel(player) : player.rating || "—"}</span>` : ""}</span></label>
        ${adminMode ? `<select data-assign="${player.id}" aria-label="Time de ${escapeHtml(player.name)}" ${player.available === false ? "disabled" : ""}>
          <option value="" ${!player.team ? "selected" : ""}>Sem time</option>
          <option value="A" ${player.team === "A" ? "selected" : ""}>${escapeHtml(state.teamAName)}</option>
          <option value="B" ${player.team === "B" ? "selected" : ""}>${escapeHtml(state.teamBName)}</option>
          ${activeTeamKeys().length === 3 ? `<option value="C" ${player.team === "C" ? "selected" : ""}>${escapeHtml(state.teamCName)}</option>` : ""}
        </select>` : `<span class="squad-team">${player.available === false ? "Fora" : player.team === "A" ? escapeHtml(state.teamAName) : player.team === "B" ? escapeHtml(state.teamBName) : player.team === "C" ? escapeHtml(state.teamCName) : "Sem time"}</span>`}
        ${adminMode ? `<label class="keeper-choice"><input type="checkbox" data-keeper="${player.id}" ${player.fixedGoalkeeper ? "checked" : ""} ${player.available === false ? "disabled" : ""} />Goleiro fixo neste jogo</label>` : player.fixedGoalkeeper && player.available !== false ? '<span class="keeper-badge">Goleiro fixo</span>' : ""}
      </div>`).join("");
  $$('[data-keeper]').forEach(input => input.addEventListener("change", event => {
    const player = state.players.find(item => item.id === event.target.dataset.keeper);
    if (!player || !adminMode) return;
    player.fixedGoalkeeper = event.target.checked;
    if (availablePlayers().filter(item => item.fixedGoalkeeper).length > activeTeamKeys().length || hasGoalkeeperConflict()) {
      player.fixedGoalkeeper = false;
      showToast("Marque no máximo um goleiro fixo por time");
    } else persist();
    render();
  }));
  $$('[data-assign]').forEach(select => select.addEventListener("change", event => {
    const player = state.players.find(item => item.id === event.target.dataset.assign);
    if (player) {
      const previousTeam = player.team;
      player.team = event.target.value || null;
      if (hasGoalkeeperConflict()) { player.team = previousTeam; showToast("Esse time já tem um goleiro fixo"); renderSquad(); return; }
    }
    persist();
    render();
  }));
  $$('[data-available]').forEach(input => input.addEventListener("change", event => {
    const player = state.players.find(item => item.id === event.target.dataset.available);
    if (!player) return;
    player.available = event.target.checked;
    if (!player.available) { player.team = null; player.fixedGoalkeeper = false; }
    persist(); render();
  }));
}

function renderRoster() {
  const target = $("#rosterList");
  if (!state.players.length) {
    target.innerHTML = '<div class="empty-state">Ainda não há jogadores cadastrados.</div>';
    return;
  }
  target.innerHTML = state.players
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))
    .map(player => `
      <div class="roster-row">
        <div class="roster-person">${playerAvatar(player, "roster-avatar")}<div class="roster-info"><b>${escapeHtml(player.name)}</b><span>${adminMode ? `Linha ${player.rating} · Gol ${goalkeeperRating(player)}${player.goalkeeperRating == null ? " (padrão)" : ""} · ` : ""}${player.stats.games} jogos</span></div></div>
        <div class="row-actions admin-only">
          <button class="mini-button" data-edit="${player.id}" title="Editar ${escapeHtml(player.name)}">✎</button>
          <button class="mini-button danger" data-delete="${player.id}" title="Excluir ${escapeHtml(player.name)}">×</button>
        </div>
        ${adminMode ? `<button type="button" class="roster-technical-button" data-roster-technical="${escapeHtml(player.id)}">Perfil técnico</button>` : ""}
      </div>`).join("");
  $$("[data-roster-technical]").forEach(button => button.addEventListener("click", () => openTechnicalEditor(button.dataset.rosterTechnical)));
  $$('[data-edit]').forEach(button => button.addEventListener("click", () => startEdit(button.dataset.edit)));
  $$('[data-delete]').forEach(button => button.addEventListener("click", () => deletePlayer(button.dataset.delete)));
}

function rankingStatsForMatches(matches) {
  const totals = new Map(state.players.map(player => [player.id, { ...emptyStats(), mvps: 0, bolaMurchas: 0, goalkeeperGames: 0, goalkeeperConceded: 0, lineGames: 0, lineGoals: 0, lineAssists: 0 }]));
  matches.filter(match => !match.roundId).forEach(match => {
    const draw = match.scoreA === match.scoreB;
    const winner = draw ? null : match.scoreA > match.scoreB ? "A" : "B";
    [["A", match.teamA], ["B", match.teamB]].forEach(([team, ids]) => {
      (ids || []).forEach(id => {
        const stats = totals.get(id);
        if (!stats) return;
        stats.games += 1;
        const isFixedGoalkeeper = (team === "A" ? match.goalkeeperAId : match.goalkeeperBId) === id;
        if (!isFixedGoalkeeper) {
          stats.lineGames += 1;
          stats.lineGoals += Number(match.contributions?.[id]?.goals) || 0;
          stats.lineAssists += Number(match.contributions?.[id]?.assists) || 0;
        }
        stats.gf += team === "A" ? match.scoreA : match.scoreB;
        stats.ga += team === "A" ? match.scoreB : match.scoreA;
        stats.goals += Number(match.contributions?.[id]?.goals) || 0;
        stats.assists += Number(match.contributions?.[id]?.assists) || 0;
        if (draw) { stats.draws += 1; stats.points += 1; }
        else if (winner === team) { stats.wins += 1; stats.points += 3; }
        else stats.losses += 1;
      });
    });
    for (const [id, conceded] of [[match.goalkeeperAId, match.scoreB], [match.goalkeeperBId, match.scoreA]]) {
      const keeper = totals.get(id);
      if (keeper) { keeper.goalkeeperGames += 1; keeper.goalkeeperConceded += conceded; }
    }
    const mvp = totals.get(match.mvpPlayerId);
    if (mvp) mvp.mvps += 1;
    const bolaMurcha = totals.get(match.bolaMurchaPlayerId);
    if (bolaMurcha) bolaMurcha.bolaMurchas += 1;
  });
  const roundIds = new Set(matches.map(match => match.roundId).filter(Boolean));
  (state.rounds || []).filter(round => round.closed && roundIds.has(round.id)).forEach(round => {
    const games = roundMatches(round);
    for (const key of ["A","B","C"]) for (const id of round.teams[key]) {
      const stats = totals.get(id); if (!stats) continue;
      stats.games++;
      if (key === round.championTeam) { stats.wins++; stats.points += 3; } else stats.losses++;
      const keeper = round.keepers[key] === id;
      if (keeper) stats.goalkeeperGames++; else stats.lineGames++;
      for (const match of games) {
        const isA = match.teamAKey === key, isB = match.teamBKey === key;
        if (!isA && !isB) continue;
        stats.gf += isA ? match.scoreA : match.scoreB;
        stats.ga += isA ? match.scoreB : match.scoreA;
        if (keeper) stats.goalkeeperConceded += isA ? match.scoreB : match.scoreA;
      }
    }
    Object.entries(round.contributions || {}).forEach(([id, contribution]) => {
      const stats = totals.get(id);
      if (!stats) return;
      stats.goals += contribution.goals; stats.assists += contribution.assists;
      if (!Object.values(round.keepers).includes(id)) { stats.lineGoals += contribution.goals; stats.lineAssists += contribution.assists; }
    });
    if (totals.has(round.mvpPlayerId)) totals.get(round.mvpPlayerId).mvps++;
    if (totals.has(round.bolaMurchaPlayerId)) totals.get(round.bolaMurchaPlayerId).bolaMurchas++;
  });
  return totals;
}

function goalkeeperAverage(stats) {
  return stats?.goalkeeperGames ? (stats.goalkeeperConceded / stats.goalkeeperGames).toFixed(2).replace(".", ",") : "—";
}
function goalkeeperOrder(a, b) {
  return a.goalkeeperConceded * b.goalkeeperGames - b.goalkeeperConceded * a.goalkeeperGames;
}
function hasGoalkeeperConflict() {
  return activeTeamKeys().some(team => teamPlayers(team).filter(player => player.fixedGoalkeeper).length > 1);
}

function manualStatsForYear(player, year) {
  const byYear = player.manualStatsByYear || {};
  if (byYear[String(year)]) return { ...emptyStats(), ...byYear[String(year)] };
  return String(year) === currentYearValue() ? { ...emptyStats(), ...player.manualStats } : emptyStats();
}

function renderRankingTable(bodySelector, emptySelector, sortBy, totals, editable = false) {
  const rankingValue = (player, key) => {
    const stats = totals.get(player.id);
    if (key === "winRate") return stats?.games > 0 ? (stats.wins || 0) / stats.games : 0;
    return stats?.[key] || 0;
  };
  const tieBreakers = {
    goals: ["goals", "assists", "wins", "games"],
    assists: ["assists", "goals", "wins", "games"],
    wins: ["wins", "winRate", "draws", "goals", "assists"],
    games: ["games", "goals", "assists", "wins"],
    mvps: ["mvps", "goals", "assists", "wins"],
    bolaMurchas: ["bolaMurchas", "wins", "games", "goals"]
  };
  const hasStats = [...totals.values()].some(stats => Object.values(stats).some(value => Number(value) > 0));
  $(emptySelector).classList.toggle("hidden", hasStats);
  const sortedPlayers = state.players.filter(player => sortBy !== "goalkeeperAverage" || totals.get(player.id)?.goalkeeperGames >= minimumAnnualGoalkeeperGames).sort((a, b) =>
    (sortBy === "goalkeeperAverage"
      ? goalkeeperOrder(totals.get(a.id), totals.get(b.id)) || totals.get(b.id).goalkeeperGames - totals.get(a.id).goalkeeperGames
      : tieBreakers[sortBy].reduce((difference, key) => difference || rankingValue(b, key) - rankingValue(a, key), 0))
      || a.name.localeCompare(b.name, "pt-BR"));
  if (sortBy === "goalkeeperAverage") {
    $(emptySelector).classList.toggle("hidden", sortedPlayers.length > 0);
    $(emptySelector).textContent = `Nenhum goleiro com pelo menos ${minimumAnnualGoalkeeperGames} partidas completas no gol neste período.`;
  } else $(emptySelector).textContent = "Nenhuma partida registrada neste período.";
  const metricLabel = { goals: "gols", assists: "assistências", wins: "vitórias", games: "partidas", mvps: "MVPs", bolaMurchas: "Bagres", goalkeeperAverage: "gols sofridos / jogo" }[sortBy];
  const table = $(bodySelector).closest?.("table");
  if (table) table.dataset.sort = sortBy;
  $(bodySelector.replace("Body", "Podium")).innerHTML = hasStats ? sortedPlayers.slice(0, 3).map((player, index) => `<article class="podium-player podium-${index + 1}"><span class="podium-position">${index + 1}º</span>${playerAvatar(player, "podium-avatar")}<b>${escapeHtml(player.name)}</b><strong>${sortBy === "goalkeeperAverage" ? goalkeeperAverage(totals.get(player.id)) : totals.get(player.id)?.[sortBy] || 0} <span>${metricLabel}</span></strong></article>`).join("") : "";
  $(bodySelector).innerHTML = hasStats ? sortedPlayers.map((player, index) => {
    const stats = totals.get(player.id) || emptyStats();
    return `<tr class="${index === 0 ? "leader" : ""}">
      <td class="position">${index + 1}</td>
      <td><span class="ranking-name">${playerAvatar(player)}${escapeHtml(player.name)}</span></td>
      <td>${stats.games}</td><td>${stats.wins}</td><td>${stats.draws}</td><td>${stats.losses}</td><td>${stats.goals}</td><td>${stats.assists}</td><td>${stats.mvps}</td><td>${stats.bolaMurchas}</td><td>${stats.goalkeeperGames || "—"}</td><td>${stats.goalkeeperGames ? stats.goalkeeperConceded : "—"}</td><td>${goalkeeperAverage(stats)}</td>${editable ? `<td><button class="mini-button" type="button" data-edit-stats="${escapeHtml(player.id)}" aria-label="Editar estatísticas de ${escapeHtml(player.name)}">✎</button></td>` : ""}
    </tr>`;
  }).join("") : "";
  if (editable && adminMode) {
    $$(`${bodySelector} [data-edit-stats]`).forEach(button => button.addEventListener("click", () => startStatsEdit(button.dataset.editStats)));
  }
}

function renderYearOptions(yearSelect) {
  const previousYear = yearSelect.value;
  const years = new Set([currentYearValue()]);
  state.matches.forEach(match => { if (/^\d{4}-\d{2}-\d{2}$/.test(match.date)) years.add(match.date.slice(0, 4)); });
  const sortedYears = [...years].sort((a, b) => Number(b) - Number(a));
  yearSelect.innerHTML = sortedYears.map(year => `<option value="${year}">${year}</option>`).join("");
  yearSelect.value = sortedYears.includes(previousYear) ? previousYear : currentYearValue();
  return yearSelect.value;
}

function annualRankingTotals(year) {
  const totals = rankingStatsForMatches(statsMatchesForPeriod("year", year));
  state.players.forEach(player => {
    const stats = totals.get(player.id);
    const manual = manualStatsForYear(player, year);
    ["games", "wins", "draws", "losses", "points", "goals", "assists", "gf", "ga"].forEach(key => { stats[key] += Number(manual[key]) || 0; });
  });
  return totals;
}

function renderAnnualRanking() {
  const year = renderYearOptions($("#annualRankingYear"));
  renderRankingTable("#annualRankingBody", "#annualRankingEmpty", $("#annualRankingSort").value, annualRankingTotals(year), adminMode);
}

function historyEntries() {
  const rounds = (state.rounds || []).map(round => ({
    id: `round-${round.id}`, date: round.date, round, matches: roundMatches(round)
  })).filter(entry => entry.matches.length || entry.round.closed);
  const roundIds = new Set(rounds.map(entry => entry.round.id));
  const matches = state.matches.filter(match => !roundIds.has(match.roundId)).map(match => ({
    id: `match-${match.id}`, date: match.date, matches: [match]
  }));
  return [...rounds, ...matches].sort((a, b) => b.date.localeCompare(a.date));
}

function historyLineup(name, ids, keeperId, contributions) {
  const players = [...(ids || [])].sort((a, b) => Number(b === keeperId) - Number(a === keeperId));
  return `<section class="match-contribution-team history-team">
    <h4>${escapeHtml(name)}</h4>
    <div class="match-contribution-head"><span>Jogador</span><span>Gols</span><span>Ass.</span></div>
    ${players.map(id => {
      const player = homePlayer(id);
      const line = contributions?.[id];
      return `<div class="match-contribution-player"><span>${playerAvatar(player)}<b>${escapeHtml(player.name)}${id === keeperId ? '<small class="keeper-badge">Goleiro</small>' : ''}</b></span><strong>${line ? Number(line.goals) || 0 : '—'}</strong><strong>${line ? Number(line.assists) || 0 : '—'}</strong></div>`;
    }).join("")}
  </section>`;
}

function historyScore(match) {
  return `<span class="history-score"><b>${escapeHtml(match.teamAName)}</b><strong>${match.scoreA} × ${match.scoreB}</strong><b>${escapeHtml(match.teamBName)}</b></span>`;
}

function historyDeleteButton(match) {
  return adminMode ? `<button type="button" class="mini-button danger admin-only" data-delete-match="${escapeHtml(match.id)}" title="Excluir partida" aria-label="Excluir partida">×</button>` : '';
}

function historyCard(entry, opened) {
  const {round, matches} = entry;
  const match = matches[0];
  const record = round || match;
  const awards = awardSummary(record).replace(/^ · /, '');
  let result, details;
  if (round) {
    const rows = roundStandings(round);
    result = round.closed
      ? `<strong class="history-champion">🏆 ${escapeHtml(round.names[round.championTeam])}</strong><span class="muted small">${rows.find(row => row.key === round.championTeam)?.points || 0} pontos</span>`
      : '<strong>Rodada em andamento</strong>';
    details = `<h4>Classificação do dia</h4><ol class="history-standings">${rows.map(row => `<li><b>${escapeHtml(row.name)}${round.closed && row.key === round.championTeam ? ' 🏆' : ''}</b><span>${row.wins}V · ${row.draws}E · ${row.losses}D</span><strong>${row.points} pts</strong></li>`).join("")}</ol>
      <h4>Placares</h4><div class="history-games">${matches.slice().sort((a,b) => a.scheduleIndex - b.scheduleIndex).map(game => `<div class="history-game"><small>Jogo ${game.scheduleIndex + 1}</small>${historyScore(game)}${historyDeleteButton(game)}</div>`).join("")}</div>
      <h4>Escalações e estatísticas do dia</h4><div class="match-contribution-grid history-lineups">${["A","B","C"].map(key => historyLineup(round.names[key], round.teams[key], round.keepers?.[key], round.contributions)).join("")}</div>`;
  } else {
    result = historyScore(match);
    details = `<h4>Escalações e estatísticas</h4><div class="match-contribution-grid history-lineups">${historyLineup(match.teamAName, match.teamA, match.goalkeeperAId, match.contributions)}${historyLineup(match.teamBName, match.teamB, match.goalkeeperBId, match.contributions)}</div>
      ${adminMode ? `<div class="history-admin">Excluir partida ${historyDeleteButton(match)}</div>` : ''}`;
  }
  return `<details class="card history-entry" data-history-entry="${escapeHtml(entry.id)}" ${opened ? "open" : ""}>
    <summary><span class="history-date"><b>${homeDate(entry.date, {day:"2-digit",month:"2-digit",year:"numeric"})}</b><span class="muted small">${round ? `3 times · ${matches.length}/${roundScheduleFor(round.date).length} jogos` : '2 times'}</span></span>
      <span class="history-result">${result}</span>
      ${awards ? `<span class="history-awards">${awards}</span>` : ''}
      <span class="history-chevron" aria-hidden="true">⌄</span>
    </summary>
    <div class="history-details">${details}</div>
  </details>`;
}

function renderMatches() {
  const entries = historyEntries();
  const filter = $("#historyMonth");
  const previous = filter.value;
  const months = [...new Set(entries.map(entry => entry.date.slice(0,7)))];
  filter.innerHTML = '<option value="all">Todos os meses</option>' + months.map(month => `<option value="${escapeHtml(month)}">${escapeHtml(homeDate(month + "-01", {month:"long",year:"numeric"}))}</option>`).join("");
  filter.value = months.includes(previous) ? previous : "all";
  const visible = entries.filter(entry => filter.value === "all" || entry.date.startsWith(filter.value));
  const expanded = new Set($$("#matchesList [data-history-entry][open]").map(item => item.dataset.historyEntry));
  $("#matchesCount").textContent = homeCount(visible.length, "registro", "registros");
  $("#matchesEmpty").style.display = visible.length ? "none" : "block";
  $("#matchesList").innerHTML = visible.map(entry => historyCard(entry, expanded.has(entry.id))).join("");
  $$('[data-delete-match]').forEach(button => button.addEventListener("click", () => deleteMatch(button.dataset.deleteMatch)));
}

function awardSummary(match) {
  const mvp = state.players.find(player => player.id === match.mvpPlayerId);
  const bolaMurcha = state.players.find(player => player.id === match.bolaMurchaPlayerId);
  const goalkeeperNotes = [[match.goalkeeperAId, match.scoreB], [match.goalkeeperBId, match.scoreA]].map(([id, conceded]) => {
    const player = state.players.find(item => item.id === id);
    return player ? `Goleiro: ${escapeHtml(player.name)} (${conceded} GS)` : null;
  });
  const awards = [...goalkeeperNotes, mvp && `MVP: ${escapeHtml(mvp.name)}`, bolaMurcha && `Bagre: ${escapeHtml(bolaMurcha.name)}`].filter(Boolean);
  return awards.length ? ` · ${awards.join(" · ")}` : "";
}

function autoBalance() {
  if (availablePlayers().length < 2) { showToast("Selecione pelo menos dois jogadores para esta partida"); return; }
  selectedSwapId = null;
  if (currentRound()) { showToast("A escalação desta rodada já está salva. Escolha outra data para montar novos times."); return; }
  const keys = activeTeamKeys();
  const keepers = availablePlayers().filter(player => player.fixedGoalkeeper).sort(() => Math.random() - .5);
  if (keepers.length > keys.length) { showToast("Selecione no máximo um goleiro fixo por time"); return; }
  availablePlayers().forEach(player => { player.team = null; });
  keepers.forEach((player, index) => { player.team = keys[index]; });
  const ordered = availablePlayers().filter(player => !player.fixedGoalkeeper).sort((a, b) => b.rating - a.rating || Math.random() - .5);
  ordered.forEach(player => {
    player.team = keys.slice().sort((a,b) => teamPlayers(a).length - teamPlayers(b).length || teamTotal(a) - teamTotal(b))[0];
  });
  persist();
  render();
  showToast("Times equilibrados automaticamente");
}

// ---------- IA dos times (Gemini) ----------
// A chave e o prompt ficam só no servidor; o navegador manda a lista de
// confirmados e recebe os times, que são conferidos de novo antes de aplicar.
let aiBusy = false;
const AI_PROBLEMS = {
  quota: ["Limite do Gemini atingido", "A chave Gemini usada para montar os times chegou ao limite de uso. Um admin precisa trocar a chave na engrenagem desta tela. Enquanto isso, use “Equilibrar times”.", "Trocar chave"],
  invalid_key: ["Chave Gemini recusada", "O Google não aceitou a chave salva. Confira se ela foi copiada inteira, ou gere uma nova e salve na engrenagem desta tela.", "Trocar chave"],
  no_key: ["Falta configurar a IA", "Antes de montar os times com IA, um admin precisa salvar a chave Gemini e o prompt da diretoria na engrenagem desta tela.", "Configurar"],
  model: ["Modelo do Gemini indisponível", "O Google desativou os modelos que o site usa. É preciso atualizar o site; até lá, use “Equilibrar times”.", ""]
};

function openDialog(dialog) {
  if (typeof dialog.showModal === "function") { if (!dialog.open) dialog.showModal(); }
  else dialog.setAttribute("open", "");
}
function closeDialog(dialog) {
  if (!dialog) return;
  if (typeof dialog.close === "function") dialog.close();
  else dialog.removeAttribute("open");
}

function showAiProblem(code, message) {
  const problem = AI_PROBLEMS[code];
  if (!problem) { showToast(message || "Não foi possível montar os times com IA agora."); return; }
  const [title, text, action] = problem;
  $("#aiAlertTitle").textContent = title;
  $("#aiAlertMessage").textContent = text;
  $("#aiAlertAction").textContent = action;
  $("#aiAlertAction").classList.toggle("hidden", !action);
  $("#aiAlertDialog").dataset.code = code;
  openDialog($("#aiAlertDialog"));
}

function updateAiPromptCount() {
  $("#aiPromptCount").textContent = $("#aiPrompt").value.length.toLocaleString("pt-BR");
}
function showAiSettingsError(message) {
  $("#aiSettingsError").textContent = message;
  $("#aiSettingsError").classList.toggle("hidden", !message);
}
function showAiKeyStatus(settings) {
  $("#aiKeyStatus").textContent = settings.hasKey
    ? `Chave salva, terminada em ${settings.keyHint}. Para trocar, cole a nova chave; deixando em branco, a atual continua.`
    : "Nenhuma chave salva ainda.";
}

async function openAiSettings() {
  if (!adminMode) return;
  showAiSettingsError("");
  $("#aiKey").value = "";
  $("#aiKeyStatus").textContent = "Carregando configuração…";
  $("#aiSettingsSave").disabled = true;
  openDialog($("#aiSettingsDialog"));
  try {
    const response = await fetch("/api/ai/settings", { cache: "no-store" });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(response.status === 403 ? "Sua sessão de admin expirou. Entre de novo." : result.error || "Não foi possível carregar a configuração.");
    $("#aiPrompt").value = result.prompt;
    showAiKeyStatus(result);
    updateAiPromptCount();
    $("#aiSettingsSave").disabled = false;
  } catch (error) {
    $("#aiKeyStatus").textContent = "";
    showAiSettingsError(error.message);
  }
}

async function saveAiSettings(event) {
  event.preventDefault();
  if (!adminMode) return;
  const key = $("#aiKey").value.trim();
  const payload = { prompt: $("#aiPrompt").value, ...(key ? { key } : {}) };
  $("#aiSettingsSave").disabled = true;
  showAiSettingsError("");
  // Entra na mesma fila do salvamento do estado para as versões não se cruzarem.
  const task = saveQueue.then(async () => {
    const response = await fetch("/api/ai/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(response.status === 403 ? "Sua sessão de admin expirou. Entre de novo." : result.error || "Não foi possível salvar.");
    dataVersion = result.version;
    return result;
  });
  saveQueue = task.catch(() => false);
  try {
    const result = await task;
    showAiKeyStatus(result);
    closeDialog($("#aiSettingsDialog"));
    showToast(key ? "Chave e prompt da IA salvos" : "Prompt da IA salvo");
  } catch (error) {
    showAiSettingsError(error.message);
  } finally {
    $("#aiSettingsSave").disabled = false;
  }
}

function setAiNote(text) {
  $("#aiNote").textContent = text || "";
  $("#aiNote").classList.toggle("hidden", !text);
}

async function aiBalance() {
  if (!adminMode || aiBusy) return;
  if (currentRound()) { showToast("A escalação desta rodada já está salva. Escolha outra data para montar novos times."); return; }
  const keys = activeTeamKeys();
  const players = availablePlayers();
  if (players.length < Math.max(2, keys.length)) { showToast("Selecione pelo menos dois jogadores para esta partida"); return; }
  if (players.filter(player => player.fixedGoalkeeper).length > keys.length) { showToast("Selecione no máximo um goleiro fixo por time"); return; }
  const button = $("#aiBalance");
  aiBusy = true;
  button.disabled = true;
  button.classList.add("is-loading");
  button.querySelector("span").textContent = "Montando times…";
  try {
    const response = await fetch("/api/ai/balance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        teams: keys,
        names: Object.fromEntries(keys.map(key => [key, String(state[`team${key}Name`] || TEAM_DEFAULTS[key]).slice(0, 30)])),
        players: players.map(player => ({ id: player.id, name: player.name, rating: Math.min(5, Math.max(1, Math.round(Number(player.fixedGoalkeeper ? goalkeeperRating(player) : player.rating) || 3))), keeper: Boolean(player.fixedGoalkeeper) }))
      })
    });
    const result = await response.json().catch(() => ({}));
    if (response.status === 403) { showToast("Sua sessão de admin expirou. Entre de novo."); return; }
    if (!response.ok) { showAiProblem(result.code, result.error); return; }
    const assigned = new Map();
    keys.forEach(key => (result.teams?.[key] || []).forEach(id => assigned.set(id, key)));
    if (assigned.size !== players.length || players.some(player => !assigned.has(player.id))) { showAiProblem("bad_output", "A IA devolveu times incompletos. Tente de novo ou use “Equilibrar times”."); return; }
    selectedSwapId = null;
    players.forEach(player => { player.team = assigned.get(player.id); });
    persist();
    render();
    setAiNote(result.explanation ? `Critério da IA: ${result.explanation}` : "Times montados pela IA.");
    document.dispatchEvent(new CustomEvent("bagres:teams-rebuilt"));
    showToast("Times montados com IA");
  } catch (_) {
    showToast("Não foi possível falar com o servidor agora. Tente de novo.");
  } finally {
    aiBusy = false;
    button.classList.remove("is-loading");
    button.querySelector("span").textContent = "Montar com IA";
    button.disabled = !adminMode || !!currentRound();
  }
}

function startEdit(id) {
  const player = state.players.find(item => item.id === id);
  if (!player) return;
  $("#editingId").value = player.id;
  $("#playerName").value = player.name;
  $("#playerRating").value = player.rating;
  $("#playerGoalkeeperRating").value = goalkeeperRating(player);
  $("#playerPhoto").value = "";
  $("#playerSubmit").textContent = "Salvar alterações";
  $("#cancelEdit").classList.remove("hidden");
  $("#removePlayerPhoto").classList.toggle("hidden", !player.photoKey);
  $("#playerName").focus();
}

function startStatsEdit(id) {
  if (!adminMode) return;
  const player = state.players.find(item => item.id === id);
  if (!player) return;
  const year = $("#annualRankingYear").value || currentYearValue();
  const matches = state.matches.filter(match => typeof match.date === "string" && match.date.startsWith(`${year}-`));
  const recorded = rankingStatsForMatches(matches).get(id) || emptyStats();
  const manual = manualStatsForYear(player, year);
  $("#statsPlayerId").value = id;
  $("#statsTitle").textContent = `Estatísticas de ${player.name} — ${year}`;
  for (const [key, field] of [["games", "statGames"], ["wins", "statWins"], ["draws", "statDraws"], ["losses", "statLosses"], ["goals", "statGoals"], ["assists", "statAssists"]]) {
    $(`#${field}`).value = recorded[key] + (Number(manual[key]) || 0);
  }
  $("#statsForm").classList.remove("hidden");
  $("#statsForm").scrollIntoView({ behavior: "smooth", block: "center" });
}

function cancelEdit() {
  $("#playerForm").reset();
  $("#playerRating").value = 3;
  $("#playerGoalkeeperRating").value = 3;
  $("#editingId").value = "";
  $("#playerSubmit").textContent = "Adicionar jogador";
  $("#cancelEdit").classList.add("hidden");
  $("#removePlayerPhoto").classList.add("hidden");
}

function deletePlayer(id) {
  const player = state.players.find(item => item.id === id);
  if (!player || !confirm(`Excluir ${player.name} do elenco? A pessoa não aparecerá mais no ranking.`)) return;
  state.players = state.players.filter(item => item.id !== id);
  persist();
  render();
  showToast("Jogador excluído");
}

function rebuildStats() {
  state.players.forEach(player => {
    const byYear = { ...(player.manualStatsByYear || {}) };
    if (player.manualStats && !byYear[currentYearValue()]) byYear[currentYearValue()] = player.manualStats;
    player.stats = Object.values(byYear).reduce((totals, yearStats) => {
      Object.keys(totals).forEach(key => { totals[key] += Number(yearStats?.[key]) || 0; });
      return totals;
    }, emptyStats());
  });
  const recorded = rankingStatsForMatches(state.matches);
  state.players.forEach(player => Object.keys(emptyStats()).forEach(key => { player.stats[key] += recorded.get(player.id)[key]; }));
}

function applyMatchStats(match) {
  const draw = match.scoreA === match.scoreB;
  const winner = draw ? null : match.scoreA > match.scoreB ? "A" : "B";
  [["A", match.teamA], ["B", match.teamB]].forEach(([team, ids]) => {
    ids.forEach(id => {
      const player = state.players.find(item => item.id === id);
      if (!player) return;
      player.stats.games += 1;
      player.stats.gf += team === "A" ? match.scoreA : match.scoreB;
      player.stats.ga += team === "A" ? match.scoreB : match.scoreA;
      player.stats.goals += match.contributions?.[id]?.goals || 0;
      player.stats.assists += match.contributions?.[id]?.assists || 0;
      if (draw) { player.stats.draws += 1; player.stats.points += 1; }
      else if (winner === team) { player.stats.wins += 1; player.stats.points += 3; }
      else player.stats.losses += 1;
    });
  });
}

function deleteMatch(id) {
  if (!confirm("Excluir esta partida e recalcular o ranking?")) return;
  const match = state.matches.find(match => match.id === id);
  const round = state.rounds?.find(round => round.id === match?.roundId);
  if (round) { round.closed = false; round.championTeam = null; }
  state.matches = state.matches.filter(match => match.id !== id);
  rebuildStats();
  persist();
  render();
  showToast("Partida removida e ranking recalculado");
}

// Three-team rounds keep a roster snapshot. Sunday 20/12 has one extra rotation.
const roundSchedule = ["A-C", "A-B", "C-B", "C-A", "B-A", "B-C", "A-C", "A-B", "C-B"];
const sundayRoundSchedule = [...roundSchedule, "C-A", "B-A", "B-C"];
function roundScheduleFor(date) { return date === "2026-12-20" ? sundayRoundSchedule : roundSchedule; }
function currentRound() { return (state.rounds || []).find(round => round.date === state.matchDate); }
function activeTeamKeys() { return currentRound() || availablePlayers().length >= 15 ? ["A", "B", "C"] : ["A", "B"]; }
function entryPlayers(key) {
  const round = currentRound();
  return round ? round.teams[key].map(id => ({ ...(state.players.find(player => player.id === id) || { id, name: "Jogador removido" }), team: key, fixedGoalkeeper: round.keepers[key] === id })) : teamPlayers(key);
}
function roundMatches(round) { return state.matches.filter(match => match.roundId === round.id); }
function roundStandings(round) {
  const rows = ["A","B","C"].map(key => ({ key, name: round.names[key], games: 0, wins: 0, draws: 0, losses: 0, points: 0, gf: 0, ga: 0 }));
  roundMatches(round).forEach(match => {
    for (const [key, scored, conceded] of [[match.teamAKey,match.scoreA,match.scoreB],[match.teamBKey,match.scoreB,match.scoreA]]) {
      const row = rows.find(row => row.key === key);
      row.games++; row.gf += scored; row.ga += conceded;
      if (scored > conceded) { row.wins++; row.points += 3; }
      else if (scored === conceded) { row.draws++; row.points++; }
      else row.losses++;
    }
  });
  return rows.sort((a,b) => b.points - a.points || a.key.localeCompare(b.key));
}
function ensureRound() {
  if (currentRound()) return currentRound();
  const keys = ["A","B","C"];
  if (availablePlayers().length < 15 || availablePlayers().some(player => !keys.includes(player.team)) || keys.some(key => !teamPlayers(key).length) || hasGoalkeeperConflict()) throw new Error("Distribua todos os confirmados entre os três times, com no máximo um goleiro fixo por time.");
  const counts = keys.map(key => teamPlayers(key).length);
  if (Math.max(...counts) - Math.min(...counts) > 1) throw new Error("Deixe os três times com quantidades iguais ou com diferença de apenas um jogador.");
  if (state.matches.some(match => match.date === state.matchDate && !match.roundId)) throw new Error("Esta data já tem partidas no formato de dois times. Use outra data para a rodada de três times.");
  const round = { id: `r-${Date.now()}`, date: state.matchDate, closed: false, championTeam: null, contributions: {}, teams: {}, names: {}, keepers: {} };
  keys.forEach(key => { round.teams[key] = teamPlayers(key).map(player => player.id); round.names[key] = state[`team${key}Name`]; round.keepers[key] = teamPlayers(key).find(player => player.fixedGoalkeeper)?.id || null; });
  state.rounds ??= []; state.rounds.push(round);
  return round;
}
function updateTeamName(key, value) {
  if (!adminMode || !["A","B","C"].includes(key)) return;
  const name = value.slice(0,18) || `Equipe ${key}`;
  state[`team${key}Name`] = name;
  const round = currentRound();
  if (round) {
    round.names[key] = name;
    roundMatches(round).forEach(match => {
      if (match.teamAKey === key) match.teamAName = name;
      if (match.teamBKey === key) match.teamBName = name;
    });
  }
  renderSquad(); renderTeams(); renderRound({preserveScores:true}); renderHome(); renderMatches();
}
function renderRound({preserveScores = false} = {}) {
  const three = activeTeamKeys().length === 3;
  const panel = $("#roundPanel");
  const standingsFooter = $("#roundStandingsFooter");
  const scoreDraft = new Map();
  const championDraft = preserveScores ? $("#roundChampion")?.value : null;
  if (preserveScores) panel.querySelectorAll("[data-round-game]").forEach(form => {
    if (form.elements.scoreA && form.elements.scoreB) scoreDraft.set(Number(form.dataset.roundGame), { scoreA:form.elements.scoreA.value, scoreB:form.elements.scoreB.value });
  });
  const round = currentRound();
  const schedule = roundScheduleFor(round?.date ?? state.matchDate);
  const gameCount = schedule.length;
  const duration = gameCount === 9 ? " de 10 minutos" : "";
  panel.classList.toggle("hidden", !three);
  standingsFooter.classList.toggle("hidden", !three);
  $("#scoreForm .score-inputs").classList.toggle("hidden", three);
  for (const id of ["scoreA","scoreB"]) { $(`#${id}`).required = !three; $(`#${id}`).disabled = three; }
  $("#scoreFormTitle").textContent = three ? "Gols e assistências do dia" : "Registrar placar";
  $("#scoreFormHelp").textContent = three ? `Lance os totais gerais do dia. Feche após os ${gameCount} placares. Depois, abra a votação. No ranking, cada jogador conta uma rodada e só o campeão recebe a vitória.` : "O resultado atualiza jogos, vitórias, empates e derrotas. Informe os gols e assistências de cada jogador abaixo.";
  $("#scoreForm button[type=submit]").textContent = three ? "Fechar rodada e atualizar rankings" : "Salvar resultado";
  $("#saveRoundDraft").classList.toggle("hidden", !three);
  $("#saveRoundDraft").disabled = !round || round.closed;
  $("#scoreForm button[type=submit]").disabled = three && (!round || round.closed || roundMatches(round).length !== gameCount);
  $$("#scoreForm [data-goals], #scoreForm [data-assists]").forEach(input => input.disabled = !!round?.closed);
  $$("#squadList input, #squadList select, #selectAll, #selectNone, #selectMonthly, #clearTeams, #autoBalance, #aiBalance, [data-swap]").forEach(input => input.disabled = !adminMode || !!round || (input.id === "aiBalance" && aiBusy));
  ["A","B","C"].forEach(key => $(`#team${key}Name`).disabled = !adminMode);
  if (!three) { panel.innerHTML = ""; standingsFooter.innerHTML = ""; return; }
  const names = round?.names || Object.fromEntries(["A","B","C"].map(key => [key,state[`team${key}Name`]]));
  const matches = round ? roundMatches(round) : [];
  const rows = round ? roundStandings(round) : [];
  const leaders = rows.filter(row => row.points === rows[0]?.points);
  const standings = rows.length ? rows : ["A","B","C"].map(key => ({key,name:names[key],games:0,wins:0,draws:0,losses:0,points:0}));
  standingsFooter.innerHTML = `<h3>Pontuação do dia</h3><p class="muted small">Vitória 3 · empate 1 · derrota 0</p><div class="table-scroll"><table aria-label="Classificação dos times no dia"><thead><tr><th>Time</th><th>J</th><th>V</th><th>E</th><th>D</th><th>Pontos</th></tr></thead><tbody>${standings.map(row => `<tr><td>${escapeHtml(row.name)}${round?.closed && round.championTeam === row.key ? '<span class="standings-champion">Campeão</span>' : ''}</td><td>${row.games}</td><td>${row.wins}</td><td>${row.draws}</td><td>${row.losses}</td><td><b>${row.points}</b></td></tr>`).join("")}</tbody></table></div>`;

  panel.innerHTML = `<div class="section-heading"><div><h3>Rodada do dia <small>3 times · ${gameCount} jogos${duration}</small></h3></div><span class="pill">${matches.length}/${gameCount} jogos</span></div><p class="muted small">Cada time joga ${gameCount * 2 / 3} partidas. No ranking: uma rodada por jogador, com uma vitória para o campeão e uma derrota para os demais. Na tabela do dia, vitória: 3 pontos · empate: 1 ponto · derrota: 0. Um único campeão pela pontuação final.</p>${round?.closed ? `<p class="round-champion">🏆 Campeão do dia: <strong>${escapeHtml(names[round.championTeam])}</strong></p>` : '<p class="muted small">Rodada em andamento: os rankings serão atualizados no fechamento.</p>'}<div class="round-schedule">${schedule.map((pair,index) => {
    const [a,b] = pair.split("-"); const match = matches.find(match => match.scheduleIndex === index);
    return `<form data-round-game="${index}" class="round-game"><span class="round-game-number">${index+1}º${duration ? " <small>10 min</small>" : ""}</span><b>${escapeHtml(names[a])}</b>${adminMode && !round?.closed ? `<input aria-label="Gols de ${escapeHtml(names[a])} no jogo ${index+1}" type="number" name="scoreA" min="0" max="99" required value="${escapeHtml(scoreDraft.get(index)?.scoreA ?? match?.scoreA ?? '')}"/>` : `<strong>${match?.scoreA ?? '—'}</strong>`}<span>×</span>${adminMode && !round?.closed ? `<input aria-label="Gols de ${escapeHtml(names[b])} no jogo ${index+1}" type="number" name="scoreB" min="0" max="99" required value="${escapeHtml(scoreDraft.get(index)?.scoreB ?? match?.scoreB ?? '')}"/>` : `<strong>${match?.scoreB ?? '—'}</strong>`}<b>${escapeHtml(names[b])}</b>${adminMode && !round?.closed ? `<button type="submit" class="button secondary">${match ? 'Atualizar' : 'Salvar'}</button>` : ''}</form>`;
  }).join("")}</div>${adminMode && matches.length === gameCount && !round.closed && leaders.length > 1 ? `<label class="round-tie">Empate em pontos: vencedor do desempate<select id="roundChampion" required><option value="">Escolha o único campeão</option>${leaders.map(row => `<option value="${row.key}">${escapeHtml(row.name)}</option>`).join("")}</select></label>` : ''}${adminMode && round ? `<div class="round-actions">${round.closed ? '<button id="reopenRound" class="button secondary" type="button">Reabrir rodada para corrigir</button>' : ''}<button id="removeRound" class="text-button" type="button">Excluir rodada do dia</button></div>` : ''}`;
  if (championDraft && $("#roundChampion")) $("#roundChampion").value = championDraft;
  $$('[data-round-game]').forEach(form => form.addEventListener('submit', async event => {
    event.preventDefault(); if (!adminMode) return;
    const snapshot = structuredClone(state);
    try {
      const scoreA = Number(form.elements.scoreA.value), scoreB = Number(form.elements.scoreB.value);
      if (![scoreA,scoreB].every(n => Number.isInteger(n) && n >= 0 && n <= 99) || !form.elements.scoreA.value || !form.elements.scoreB.value) return;
      const savedRound = ensureRound();
      if (savedRound.closed) return;
      captureRoundEntries(savedRound);
      const index = Number(form.dataset.roundGame); const [a,b] = roundScheduleFor(savedRound.date)[index].split('-');
      const existing = roundMatches(savedRound).find(match => match.scheduleIndex === index);
      const match = { id: existing?.id || `m-${savedRound.id}-${index}`, roundId: savedRound.id, scheduleIndex: index, date: savedRound.date, teamAKey: a, teamBKey: b, teamAName: savedRound.names[a], teamBName: savedRound.names[b], teamA: savedRound.teams[a].slice(), teamB: savedRound.teams[b].slice(), goalkeeperAId: savedRound.keepers[a], goalkeeperBId: savedRound.keepers[b], scoreA, scoreB, contributions: {} };
      if (existing) Object.assign(existing,match); else state.matches.unshift(match);
      const saved = await persist(); if (!saved) state = snapshot;
      render(); showToast(saved ? 'Placar salvo na rodada' : 'Placar não salvo. Recarregue antes de tentar novamente.');
    } catch(error) { state = snapshot; showToast(error.message); }
  }));
  $("#reopenRound")?.addEventListener("click", async () => {
    if (!confirm("Reabrir a rodada? Ela sai temporariamente dos rankings até ser fechada novamente.")) return;
    const before = structuredClone(state); round.closed = false; round.championTeam = null; rebuildStats();
    if (!await persist()) state = before;
    render();
  });
  $("#removeRound")?.addEventListener("click", async () => {
    if (!confirm("Excluir os jogos e os totais desta rodada?")) return;
    const before = structuredClone(state); state.matches = state.matches.filter(match => match.roundId !== round.id); state.rounds = state.rounds.filter(item => item.id !== round.id); rebuildStats();
    if (!await persist()) state = before;
    $("#contributions").innerHTML = ""; $("#scoreForm").reset(); render();
  });
}
function captureRoundEntries(round) {
  for (const id of Object.values(round.teams).flat()) {
    const goals = Number(document.querySelector(`[data-goals="${id}"]`)?.value || 0);
    const assists = Number(document.querySelector(`[data-assists="${id}"]`)?.value || 0);
    if (![goals,assists].every(n => Number.isInteger(n) && n >= 0 && n <= 99)) throw new Error("Informe gols e assistências inteiros entre 0 e 99.");
    round.contributions[id] = {goals,assists};
  }

}
async function closeRound() {
  const round = currentRound();
  const gameCount = roundScheduleFor(round?.date ?? state.matchDate).length;
  if (!round || round.closed || roundMatches(round).length !== gameCount) { showToast(`Salve os ${gameCount} placares antes de fechar a rodada.`); return; }
  const before = structuredClone(state);
  try {
    captureRoundEntries(round);
    const rows = roundStandings(round), leaders = rows.filter(row => row.points === rows[0].points);
    const champion = leaders.length === 1 ? leaders[0].key : $("#roundChampion")?.value;
    if (!leaders.some(row => row.key === champion)) throw new Error("Indique o único vencedor do desempate em pontos.");
    for (const row of rows) {
      for (const field of ['goals','assists']) {
        if (round.teams[row.key].reduce((sum,id) => sum + round.contributions[id][field],0) > row.gf) throw new Error(`${row.name}: o total de ${field === 'goals' ? 'gols' : 'assistências'} não pode superar os gols do time na rodada.`);
      }
    }
    round.championTeam = champion; round.closed = true; rebuildStats();
    const saved = await persist(); if (!saved) state = before;
    render(); showToast(saved ? `Rodada fechada! Campeão: ${round.names[champion]}` : 'Não foi possível fechar a rodada.');
  } catch(error) { state = before; showToast(error.message); }
}

let monthlySaving = false;
let cashPaymentSaving = false;
// ---------- Transparência: resumo do caixa ----------
// Lê a planilha oficial pelo servidor (/api/transparency) e cruza os
// pagamentos de mensalidade do mês com os mensalistas marcados no site.
let cashLedger = null, cashError = "", cashLoading = false, cashLoadedAt = 0;
const brl = value => Math.abs(value).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const signedBrl = value => `${value < 0 ? "−" : value > 0 ? "+" : ""}${brl(value)}`;
const plainText = value => String(value ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

async function loadCashLedger(force = false) {
  if (cashLoading || (!force && cashLedger && Date.now() - cashLoadedAt < 120000)) return;
  cashLoading = true;
  cashError = "";
  renderCashInsights();
  try {
    const response = await fetch(`/api/transparency${force ? `?t=${Date.now()}` : ""}`);
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !Array.isArray(result.entries)) throw new Error(result.error || "Não foi possível ler a planilha agora.");
    cashLedger = result;
    cashLoadedAt = Date.now();
  } catch (error) {
    cashError = error.message;
  } finally {
    cashLoading = false;
    renderCashInsights();
  }
}

// Nomes na planilha nem sempre batem com o site ("Gi" x "Giovanni"): compara o primeiro nome.
function cashPaid(player, payments) {
  const full = plainText(player.name);
  const first = full.split(/\s+/)[0];
  return payments.some(entry => {
    const description = plainText(entry.description);
    if (description === full || description.includes(full)) return true;
    return first.length >= 2 && description.split(/[^a-z0-9]+/).some(token => token && (token === first || token.startsWith(first) || (token.length >= 3 && first.startsWith(token))));
  });
}

function cashPaymentPaid(player, month, payments) {
  const manual = state.monthlyPayments?.[month]?.[player.id];
  return typeof manual === "boolean" ? manual : cashPaid(player, payments);
}
function cashPaymentSection(month = currentMonthValue()) {
  const monthName = homeDate(month+"-01", {month:"long",year:"numeric"});
  const members = (state.monthlyMembers?.[month] || []).map(id=>state.players.find(player=>player.id===id)).filter(Boolean);
  const payments = (cashLedger?.entries || []).filter(entry=>entry.date.startsWith(month) && entry.value>0 && plainText(entry.category).includes("mensal"));
  const pending = members.filter(player=>!cashPaymentPaid(player,month,payments));
  const shown = adminMode ? [...members].sort((a,b)=>Number(cashPaymentPaid(a,month,payments))-Number(cashPaymentPaid(b,month,payments)) || a.name.localeCompare(b.name,"pt-BR")) : pending;
  const people = shown.map(player=>{
    const paid = cashPaymentPaid(player,month,payments);
    return `<li>${playerAvatar(player)}<span>${escapeHtml(player.name)}</span>${adminMode ? `<span class="cash-payment-status ${paid?"is-paid":""}">${paid?"Pago":"Pendente"}</span><button type="button" class="cash-payment-button" data-cash-payment="${escapeHtml(player.id)}" data-payment-month="${month}" data-payment-paid="${!paid}" ${cashPaymentSaving?"disabled":""} aria-label="Marcar ${escapeHtml(player.name)} como ${paid?"pendente":"pago"}">${paid?"Marcar pendente":"Marcar pago"}</button>` : ""}</li>`;
  }).join("");
  const body = !members.length ? '<p class="cash-empty">Marque os mensalistas deste mês mais abaixo para acompanhar os pagamentos.</p>' : shown.length ? `<ul class="confirmed-list cash-people ${adminMode?"cash-payment-controls":""}">${people}</ul>` : `<p class="cash-all-paid">Todos os ${members.length} mensalistas de ${monthName} já pagaram.</p>`;
  return `<section class="cash-pending" aria-labelledby="cash-pending-title"><div class="cash-pending-head"><h3 id="cash-pending-title">${adminMode?"Controle de pagamentos":"Pagantes pendentes"}</h3>${members.length?`<span class="cash-count">${pending.length}</span>`:""}</div><p class="cash-sub">Mensalistas de ${monthName} · ${members.length-pending.length} de ${members.length} já pagaram</p>${body}${adminMode?'<p class="cash-sub">A marcação organiza os pagamentos do mês. O saldo e os lançamentos vêm da planilha.</p>':""}<p class="cash-payment-saving" role="status" aria-live="polite">${cashPaymentSaving?"Salvando pagamento…":""}</p></section>`;
}
function bindCashPaymentButtons() {
  $$("[data-cash-payment]").forEach(button=>button.addEventListener("click",()=>setCashPayment(button.dataset.cashPayment,button.dataset.paymentPaid==="true",button.dataset.paymentMonth)));
}
async function setCashPayment(playerId, paid, month) {
  if (!adminMode || cashPaymentSaving || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || typeof paid!=="boolean" || !state.players.some(player=>player.id===playerId) || !(state.monthlyMembers?.[month] || []).includes(playerId)) return false;
  state.monthlyPayments ??= {};
  const previous = state.monthlyPayments[month] ? {...state.monthlyPayments[month]} : undefined;
  state.monthlyPayments[month] = {...previous,[playerId]:paid};
  cashPaymentSaving = true;
  renderCashInsights();
  const rollback = () => { if(previous===undefined)delete state.monthlyPayments[month];else state.monthlyPayments[month]=previous; };
  try {
    if (!await persist()) { rollback(); showToast("O pagamento não foi salvo. Tente novamente."); return false; }
    showToast(paid?"Pagamento marcado como pago":"Pagamento marcado como pendente");
    return true;
  } catch (_) {
    rollback(); showToast("O pagamento não foi salvo. Tente novamente."); return false;
  } finally { cashPaymentSaving=false; renderCashInsights(); }
}

function cashLedgerList(title, entries, empty) {
  return `<section class="cash-ledger" aria-label="${title}">
    <h3>${title}</h3>
    ${entries.length ? `<ol class="ledger">${entries.map(entry => `<li>
      <span class="ledger-date">${homeDate(entry.date, { day: "2-digit", month: "2-digit" })}</span>
      <span class="ledger-what"><b>${escapeHtml(entry.description || "Sem descrição")}</b><small>${escapeHtml([entry.category, entry.type].filter(Boolean).join(" · "))}</small></span>
      <span class="ledger-value ${entry.value < 0 ? "money-out" : "money-in"}">${signedBrl(entry.value)}</span>
    </li>`).join("")}</ol>` : `<p class="cash-empty">${empty}</p>`}
  </section>`;
}

function renderCashInsights() {
  const target = $("#cashInsights");
  if (!target) return;
  target.setAttribute("aria-busy", String(cashLoading && !cashLedger));
  if (!cashLedger) {
    target.innerHTML = cashError
      ? `<div class="cash-error"><p>${escapeHtml(cashError)} A planilha continua disponível logo abaixo.</p><button type="button" class="button ghost" id="cashRetry">Tentar de novo</button></div>`
      : '<div class="cash-skeleton" aria-label="Carregando o resumo do caixa"><span></span><span></span><span></span><span></span></div>';
    target.innerHTML += cashPaymentSection();
    bindCashPaymentButtons();
    $("#cashRetry")?.addEventListener("click", () => loadCashLedger(true));
    return;
  }
  const month = currentMonthValue();
  const monthName = homeDate(`${month}-01`, { month: "long" });
  const monthEntries = cashLedger.entries.filter(entry => entry.date.startsWith(month));
  const inflow = monthEntries.filter(entry => entry.value > 0).reduce((sum, entry) => sum + entry.value, 0);
  const outflow = monthEntries.filter(entry => entry.value < 0).reduce((sum, entry) => sum - entry.value, 0);
  const ordered = cashLedger.entries.map((entry, index) => ({ ...entry, index })).sort((a, b) => b.date.localeCompare(a.date) || b.index - a.index);
  const balance = Number(cashLedger.balance) || 0;
  const readAt = cashLedger.fetchedAt ? new Date(cashLedger.fetchedAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "";
  target.innerHTML = `<div class="cash-top">
      <section class="cash-balance" aria-labelledby="cash-balance-title">
        <h3 id="cash-balance-title">Saldo do clube</h3>
        <strong class="cash-balance-value ${balance < 0 ? "money-out" : "money-in"}">${balance < 0 ? "−" : ""}${brl(balance)}</strong>
        <p class="cash-balance-month">Em ${monthName}, entraram <b class="money-in">${brl(inflow)}</b> e saíram <b class="money-out">${brl(outflow)}</b>.</p>
        <p class="cash-source">Conforme a planilha oficial${readAt ? ` · lida às ${readAt}` : ""}</p>
      </section>
      ${cashPaymentSection(month)}
    </div>
    <div class="cash-lists">
      ${cashLedgerList("Últimas entradas", ordered.filter(entry => entry.value > 0).slice(0, 5), "Nenhuma entrada lançada ainda.")}
      ${cashLedgerList("Últimas saídas", ordered.filter(entry => entry.value < 0).slice(0, 5), "Nenhuma saída lançada ainda.")}
    </div>`;
  bindCashPaymentButtons();
}

function renderMonthlyMembers() {
  const monthInput = $("#monthlyMembersMonth");
  if (!monthInput.value) monthInput.value = currentMonthValue();
  const month = monthInput.value;
  const members = new Set(state.monthlyMembers?.[month] || []);
  const informed = Object.hasOwn(state.monthlyMembers || {},month);
  const players = state.players.slice().sort((a,b)=>a.name.localeCompare(b.name,"pt-BR"));
  const count = players.filter(player=>members.has(player.id)).length;
  $("#monthlyMembersCount").textContent = `${count} ${count === 1 ? "mensalista" : "mensalistas"}`;
  $("#monthlyMembersStatus").textContent = monthlySaving ? "Salvando…" : informed ? `Mensalistas de ${new Date(`${month}-01T12:00:00`).toLocaleDateString("pt-BR",{month:"long",year:"numeric"})}.` : "Nenhum mensalista informado para este mês.";
  $("#monthlyMembersList").innerHTML = players.length ? players.map(player=>{
    const active = members.has(player.id);
    return `<div class="monthly-member-row ${active ? "is-monthly" : ""}"><span class="monthly-member-person">${playerAvatar(player)}<b>${escapeHtml(player.name)}</b></span>${adminMode ? `<label class="monthly-member-choice"><input type="checkbox" data-monthly-member="${player.id}" ${active ? "checked" : ""} ${monthlySaving ? "disabled" : ""} />Mensalista</label>` : `<span class="monthly-member-badge">${active ? "Mensalista" : informed ? "Não mensalista" : "Não informado"}</span>`}</div>`;
  }).join("") : '<p class="empty-state">Cadastre os jogadores para marcar os mensalistas.</p>';
  monthInput.disabled = monthlySaving;
  $$('[data-monthly-member]').forEach(input=>input.addEventListener("change",()=>setMonthlyMember(input.dataset.monthlyMember,input.checked,month)));
  renderCashInsights();
}
async function setMonthlyMember(playerId, active, month) {
  if (!adminMode || monthlySaving || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || !state.players.some(player=>player.id===playerId) || typeof active !== "boolean") return false;
  state.monthlyMembers ??= {};
  const existed = Object.hasOwn(state.monthlyMembers,month);
  const previous = (state.monthlyMembers[month] || []).slice();
  const members = new Set(previous);
  if (active) members.add(playerId); else members.delete(playerId);
  state.monthlyMembers[month] = [...members];
  monthlySaving = true; renderMonthlyMembers();
  try {
    const saved = await persist();
    if (!saved) {
      if (existed) state.monthlyMembers[month] = previous; else delete state.monthlyMembers[month];
      showToast("A alteração de mensalista não foi salva. Recarregue e tente novamente.");
    }
    return !!saved;
  } finally { monthlySaving = false; renderMonthlyMembers(); }
}

// ---------- Teste: sequências, recordes e votação ----------
function playerRunStats(playerId) {
  const days=new Map();
  for(const entry of playerDayEntries(playerId)) {
    const day=days.get(entry.date)||{date:entry.date,goals:0,assists:0,win:true,unbeaten:true};
    day.goals+=entry.goals;day.assists+=entry.assists;
    day.win&&=entry.result==='win';day.unbeaten&&=entry.result!=='loss';days.set(entry.date,day);
  }
  const rows=[...days.values()].sort((a,b)=>a.date.localeCompare(b.date));
  const current={win:0,unbeaten:0,goals:0,assists:0},best={win:0,unbeaten:0,goals:0,assists:0};
  for(const row of rows)for(const key of Object.keys(current)) {current[key]=row[key]?current[key]+1:0;best[key]=Math.max(best[key],current[key]);}
  return {current,best,lastDate:rows.at(-1)?.date,maxGoals:Math.max(0,...rows.map(r=>r.goals)),maxAssists:Math.max(0,...rows.map(r=>r.assists))};
}
function personalRecordsMarkup(player) {
  const r=playerRunStats(player.id);
  return `<article class="stats-group"><h4>RECORDES PESSOAIS · HISTÓRICO</h4><dl>${[['Vitórias seguidas',r.best.win],['Rodadas sem perder',r.best.unbeaten],['Rodadas seguidas marcando',r.best.goals],['Rodadas seguidas com assistência',r.best.assists],['Gols em uma rodada',r.maxGoals],['Assistências em uma rodada',r.maxAssists]].map(([label,value])=>`<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl><p class="muted small">Rodadas em que participou. Dias com três times contam uma vez. Usa os jogos registrados, sem totais inseridos manualmente.</p></article>`;
}
let votingData=null, votingBusy=false, votingLoading=false, votingRequest=0;
async function loadVoting(date=$('#votingDate')?.value||'') {
  if(votingBusy)return;
  const request=++votingRequest;votingLoading=true;
  if(votingData && date && date!==votingData.date){votingData=null;renderVoting();}
  try {
    const response=await fetch('/api/voting'+(date?'?date='+encodeURIComponent(date):''),{cache:'no-store'});
    const result=await response.json();if(!response.ok)throw Error(result.error||'Não foi possível carregar a votação');
    if(request!==votingRequest)return;
    votingData=result;renderVoting();$('#votingMessage').textContent='';
  }catch(error){if(request===votingRequest)$('#votingMessage').textContent=error.message;}
  finally{if(request===votingRequest)votingLoading=false;}
}
function renderVoting() {
  const target=$('#votingContent');if(!target)return;
  if(!votingData){target.innerHTML='<p class="muted">Abra esta aba para carregar as votações.</p>';return;}
  const d=votingData,selected={};
  for(const id of ['votingPerson','votingMvp','votingBagre','voteAwardmvp','voteAwardbagre','commissionMvp','commissionBagre'])selected[id]=$('#'+id)?.value||'';
  $('#votingDate').innerHTML=d.days.map(date=>`<option value="${date}">${homeDate(date,{day:'2-digit',month:'2-digit',year:'numeric'})}</option>`).join('');
  $('#votingDate').value=d.date||'';$('#votingDate').disabled=votingBusy;
  if(!d.date){target.innerHTML='<p class="empty-state">Registre uma partida ou encerre uma rodada para abrir a votação.</p>';return;}
  const labels={open:'Votação aberta',closed:'Votação encerrada','not-open':'Aguardando abertura pelo admin'};
  const options=(voter=false)=>'<option value="">'+(voter?'Selecione seu nome':'Selecione o jogador')+'</option>'+d.participants.map(p=>`<option value="${escapeHtml(p.id)}" ${voter&&d.voted.includes(p.id)?'disabled':''}>${escapeHtml(p.name)}${voter&&d.voted.includes(p.id)?' — já votou':''}</option>`).join('');
  const partial=(key,title)=>`<article class="card vote-results"><h3>${title}</h3>${d.results.slice().sort((a,b)=>b[key]-a[key]||a.name.localeCompare(b.name,'pt-BR')).map(p=>`<div class="vote-result"><div><b>${escapeHtml(p.name)}</b><span>${p[key]} ${p[key]===1?'voto':'votos'}</span></div><progress max="${Math.max(1,d.total)}" value="${p[key]}" aria-label="${escapeHtml(p.name)}: ${p[key]} votos"></progress></div>`).join('')}</article>`;
  target.innerHTML=`<div class="vote-status"><strong>${labels[d.status]}</strong><span>${d.voted.length} de ${d.participants.length} participantes votaram</span></div>
    ${adminMode?`<div class="card vote-admin"><h3>Controle da votação</h3><button type="button" class="button" data-vote-action="${d.status==='open'?'close':'open'}" ${votingBusy?'disabled':''}>${d.status==='open'?'Encerrar votação':d.status==='closed'?'Reabrir votação':'Abrir votação'}</button><p class="muted small">Ao encerrar, os líderes únicos viram MVP e Bagre da rodada. Em caso de empate, escolha abaixo para confirmar os dois prêmios. Isso substitui as escolhas anteriores dessa rodada.</p><h4>Participantes que já votaram</h4>${d.voted.length?d.participants.filter(p=>d.voted.includes(p.id)).map(p=>`<div class="vote-admin-row"><b>${escapeHtml(p.name)}</b><button type="button" class="mini-button danger" data-vote-remove="${escapeHtml(p.id)}" ${votingBusy?'disabled':''}>Remover voto e liberar novamente</button></div>`).join(''):'<p class="muted">Ninguém votou ainda.</p>'}</div>`:''}
    ${adminMode&&d.status==='open'?`<form id="commissionVotingForm" class="card vote-form">
      <h3>Voto da comissão</h3>
      <p class="muted">A comissão tem um voto de MVP e um de Bagre por rodada.</p>
      ${d.commissionVoted?'<p>Voto registrado. Você pode substituí-lo enquanto a votação estiver aberta.</p>':''}
      <div class="vote-fields">
        <label>MVP da comissão<select id="commissionMvp" required ${votingBusy?'disabled':''}>${options()}</select></label>
        <label>Bagre da comissão<select id="commissionBagre" required ${votingBusy?'disabled':''}>${options()}</select></label>
      </div>
      <button type="submit" class="button primary" ${votingBusy?'disabled':''}>${d.commissionVoted?'Substituir voto da comissão':'Registrar voto da comissão'}</button>
      ${d.commissionVoted?`<button type="button" class="button ghost" data-vote-action="remove-commission" ${votingBusy?'disabled':''}>Remover voto da comissão</button>`:''}
    </form>`:''}
    ${adminMode&&d.status==='closed'&&d.total?`<form id="voteAwardsForm" class="card vote-form"><h3>Definir MVP e Bagre</h3><p class="muted">${d.awards?'Prêmios registrados. Você pode confirmar outra escolha entre os empatados.':'Escolha entre os mais votados para resolver o empate e publicar os prêmios.'}</p><div class="vote-fields">${[['mvp','MVP'],['bagre','Bagre']].map(([key,label])=>`<label>${label}<select id="voteAward${key}" required ${votingBusy?'disabled':''}>${d.leaders[key].length>1?'<option value="">Escolha o vencedor do empate</option>':''}${d.participants.filter(p=>d.leaders[key].includes(p.id)).map(p=>`<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`).join('')}</select></label>`).join('')}</div><button class="button primary" type="submit" ${votingBusy?'disabled':''}>Confirmar prêmios da rodada</button></form>`:''}
    ${d.status==='open'?`<form id="votingForm" class="card vote-form"><header class="ballot-hero"><span>VOTAÇÃO DA RODADA</span><h3>É hora de votar!</h3><p>Escolha quem brilhou e quem levou o Bagre.</p></header>
    <div class="ballot-person"><label for="votingPerson"><span class="ballot-step">1</span> Quem é você?</label><select id="votingPerson" required ${votingBusy?'disabled':''}>${options(true)}</select><small>Nome já usado? Fale com o admin.</small></div>
    <fieldset class="ballot-picks" id="ballotPicks" disabled><legend><span class="ballot-step">2</span> Escolha seus destaques</legend>
      <div class="vote-fields"><label class="ballot-choice ballot-craque"><span class="ballot-icon" aria-hidden="true">⭐</span><strong>Craque da rodada</strong><small>Quem jogou mais?</small><select id="votingMvp" aria-label="Craque da rodada" required>${options()}</select></label>
      <label class="ballot-choice ballot-bagre"><span class="ballot-icon" aria-hidden="true">🐟</span><strong>Bagre da rodada</strong><small>Quem teve a pior atuação?</small><select id="votingBagre" aria-label="Bagre da rodada" required>${options()}</select></label></div>
    </fieldset>
    <footer class="ballot-footer"><div><p id="ballotHint" role="status">Escolha seu nome para começar.</p><small>Seus votos individuais não são exibidos.</small></div><button id="ballotSubmit" class="button primary" type="submit" disabled>${votingBusy?'Salvando…':'Confirmar meus votos'}</button></footer></form>`:''}
    ${d.status==='closed'?`<div class="section-heading"><h3>Resultado da votação</h3></div><div class="vote-results-grid">${partial('mvp','⭐ MVP')}${partial('bagre','🐟 Bagre')}</div>`:d.status==='open'?'<p class="muted">O resultado aparece após o encerramento da votação.</p>':''}`;
  for(const id of Object.keys(selected)){const input=$('#'+id);if(input&&selected[id])input.value=selected[id];}
  $('#voteAwardsForm')?.addEventListener('submit',event=>{event.preventDefault();submitVoting({action:'awards',mvp:$('#voteAwardmvp').value,bagre:$('#voteAwardbagre').value});});
  const voterSelect = $('#votingPerson');
  const excludeSelf = () => {
    for (const target of [$('#votingMvp'), $('#votingBagre')]) {
      if (!target) continue;
      for (const option of target.options) option.disabled = Boolean(option.value && option.value === voterSelect.value);
      if (voterSelect.value && target.value === voterSelect.value) target.value = '';
    }
  };
  if (voterSelect) {
    const mvp = $('#votingMvp'), bagre = $('#votingBagre');
    const updateBallot = () => {
      excludeSelf();
      const identified = Boolean(voterSelect.value && !voterSelect.selectedOptions[0]?.disabled);
      const picks = Number(Boolean(mvp.value)) + Number(Boolean(bagre.value));
      $('#ballotPicks').disabled = votingBusy || !identified;
      $('#ballotSubmit').disabled = votingBusy || !identified || picks !== 2;
      $('#ballotHint').textContent = !identified ? 'Escolha seu nome para começar.' : picks === 2 ? 'Tudo pronto! Confirme seus votos.' : picks + ' de 2 escolhas feitas · Você não pode votar em si.';
    };
    for (const select of [voterSelect, mvp, bagre]) select.addEventListener('change', updateBallot);
    updateBallot();
  }
  $('#commissionVotingForm')?.addEventListener('submit',event=>{
    event.preventDefault();
    submitVoting({action:'commission',mvp:$('#commissionMvp').value,bagre:$('#commissionBagre').value});
  });
  $('#votingForm')?.addEventListener('submit',event=>{event.preventDefault();submitVoting({action:'vote',voter:$('#votingPerson').value,mvp:$('#votingMvp').value,bagre:$('#votingBagre').value});});
  $$('[data-vote-action]').forEach(button=>button.addEventListener('click',()=>submitVoting({action:button.dataset.voteAction})));
  $$('[data-vote-remove]').forEach(button=>button.addEventListener('click',()=>{if(confirm('Remover os votos de MVP e Bagre deste participante? Ele poderá votar novamente se a votação estiver aberta.'))submitVoting({action:'remove',voter:button.dataset.voteRemove});}));
}
async function submitVoting(payload) {
  if(votingBusy||!votingData?.date)return;
  if(payload.action==='vote'&&(!payload.voter||!payload.mvp||!payload.bagre))return;
  votingBusy=true;++votingRequest;renderVoting();$('#votingMessage').textContent='Salvando…';
  try {
    const response=await fetch('/api/voting',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...payload,date:votingData.date})});
    const result=await response.json();if(!response.ok)throw Error(result.error||'Não foi possível salvar');
    votingData=result;$('#votingMessage').textContent=payload.action==='vote'?'Votos registrados!':payload.action==='commission'?'Voto da comissão registrado.':payload.action==='remove-commission'?'Voto da comissão removido.':payload.action==='remove'?'Votos removidos. O nome foi liberado.':result.awards&&(payload.action==='close'||payload.action==='awards')?'MVP e Bagre salvos na rodada!':payload.action==='close'&&result.total?'Votação encerrada. Resolva o empate abaixo.':'Votação atualizada.';
    if(adminMode)await loadRemote();
  }catch(error){$('#votingMessage').textContent=error.message;}
  finally{votingBusy=false;renderVoting();}
}

$$('.tab').forEach(tab => tab.addEventListener("click", () => setTab(tab.dataset.tab)));
$("#adminToggle").addEventListener("click", toggleAdmin);
$("#cancelPassword").addEventListener("click", () => { $("#passwordForm").classList.add("hidden"); $("#adminPassword").value = ""; });
$("#passwordForm").addEventListener("submit", async event => {
  event.preventDefault();
  const password = $("#adminPassword").value;
  try {
    const response = await fetch("/api/admin/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) });
    $("#adminPassword").value = "";
    if (!response.ok) { showToast(response.status === 429 ? "Muitas tentativas. Aguarde 15 minutos." : "Senha incorreta ou acesso não autorizado"); return; }
    await enterAdmin();
  } catch (_) { $("#adminPassword").value = ""; showToast("Não foi possível entrar agora"); }
});
$("#importLocal").addEventListener("click", () => {
  if (!adminMode || !serverEmpty || !confirm("Importar os dados antigos deste navegador para o site?")) return;
  const backup = readLocalBackup();
  if (!backup) return;
  state = backup;
  state.players.forEach(player => { player.manualStats = emptyStats(); });
  persist(); render();
  showToast("Dados antigos enviados para o site");
});
$("#annualRankingSort").addEventListener("change", renderAnnualRanking);
$("#annualRankingYear").addEventListener("change", renderAnnualRanking);
$("#rivalryFirst").addEventListener("change", renderRivalry);
$("#rivalrySecond").addEventListener("change", renderRivalry);
$("#historyMonth").addEventListener("change", renderMatches);
$("#technicalProfileForm").addEventListener("submit", saveTechnicalProfile);
$("#technicalAttributeInputs").addEventListener("change", event => {
  const role = event.target.dataset.technicalStyle;
  if (role) updateTechnicalStyleOptions(role);
});
$("#technicalProfileDialog").addEventListener("cancel", event => { if (technicalEditorSaving) event.preventDefault(); });
$("#playerStatsSelect").addEventListener("change", renderPlayerStats);
$("#playerStatsYear").addEventListener("change", renderPlayerStats);
$("#playerStatsPeriod").addEventListener("change", renderPlayerStats);
$("#playerStatsMonth").addEventListener("change", renderPlayerStats);
$("#highlightsMonth").addEventListener("input", renderHighlights);
$("#highlightsPeriod").addEventListener("change", renderHighlights);
$("#highlightsYear").addEventListener("change", renderHighlights);
$("#closeStats").addEventListener("click", () => $("#statsForm").classList.add("hidden"));
$("#statsForm").addEventListener("submit", event => {
  event.preventDefault();
  if (!adminMode) return;
  const player = state.players.find(item => item.id === $("#statsPlayerId").value);
  if (!player) return;
  const fields = { games: "statGames", wins: "statWins", draws: "statDraws", losses: "statLosses", goals: "statGoals", assists: "statAssists" };
  const totals = Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, Number($(`#${field}`).value)]));
  if (Object.values(totals).some(value => !Number.isInteger(value) || value < 0 || value > 999)) return;
  if (totals.wins + totals.draws + totals.losses !== totals.games) { showToast("Jogos devem somar vitórias, empates e derrotas"); return; }
  const year = $("#annualRankingYear").value || currentYearValue();
  const yearMatches = state.matches.filter(match => typeof match.date === "string" && match.date.startsWith(`${year}-`));
  const recorded = rankingStatsForMatches(yearMatches).get(player.id) || emptyStats();
  const updates = {};
  for (const key of Object.keys(fields)) {
    updates[key] = totals[key] - (recorded[key] || 0);
    if (updates[key] < 0) { showToast("Para reduzir dados de um jogo registrado, exclua essa partida no histórico"); return; }
  }
  player.manualStatsByYear ??= {};
  player.manualStatsByYear[year] = { ...emptyStats(), ...updates, points: 3 * updates.wins + updates.draws };
  rebuildStats(); persist(); render();
  $("#statsForm").classList.add("hidden");
  showToast("Estatísticas individuais atualizadas");
});

$("#autoBalance").addEventListener("click", () => { setAiNote(""); autoBalance(); });
$("#aiBalance").addEventListener("click", aiBalance);
$("#aiSettingsOpen").addEventListener("click", openAiSettings);
$("#aiSettingsForm").addEventListener("submit", saveAiSettings);
$("#aiPrompt").addEventListener("input", updateAiPromptCount);
$("#aiAlertAction").addEventListener("click", () => { closeDialog($("#aiAlertDialog")); openAiSettings(); });
$$("[data-close-dialog]").forEach(button => button.addEventListener("click", () => closeDialog(button.closest("dialog"))));
$$("dialog.app-dialog").forEach(dialog => dialog.addEventListener("click", event => { if (event.target === dialog) closeDialog(dialog); }));
$("#addFirstPlayer").addEventListener("click", () => { setTab("jogadores"); $("#playerName").focus(); });
$("#selectMonthly").addEventListener("click", async () => {
  if (!adminMode || currentRound()) return;
  const before = structuredClone(state);
  const count = selectMatchMonthlyMembers();
  if (!count) { showToast("Nenhum mensalista cadastrado para o mês da partida. Confira a aba Transparência."); return; }
  const saved = await persist();
  if (!saved) state = before;
  render(); showToast(saved ? "Mensalistas selecionados. Você pode desmarcar quem não vai jogar." : "Não foi possível salvar a seleção.");
});
$("#selectAll").addEventListener("click", () => {
  if (!adminMode || currentRound()) return;
  state.players.forEach(player => { player.available = true; });
  persist(); render();
});
$("#selectNone").addEventListener("click", () => {
  if (!adminMode || currentRound()) return;
  state.players.forEach(player => { player.available = false; player.team = null; player.fixedGoalkeeper = false; });
  persist(); render();
});
$("#clearTeams").addEventListener("click", () => {
  setAiNote("");
  if (!adminMode || currentRound()) return;
  selectedSwapId = null;
  state.players.forEach(player => { player.team = null; });
  persist(); render(); showToast("Escalação limpa");
});

["A","B","C"].forEach(key => {
  $(`#team${key}Name`).addEventListener("input", event => updateTeamName(key,event.target.value));
  $(`#team${key}Name`).addEventListener("change", () => { if (adminMode) persist(); });
});
$("#matchDate").addEventListener("change", async event => {
  if (!adminMode) return;
  const before = structuredClone(state);
  const changed = state.matchDate !== event.target.value;
  state.matchDate = event.target.value;
  if (changed) selectMatchMonthlyMembers();
  $("#contributions").innerHTML = "";
  if (!await persist()) state = before;
  render();
});

$("#playerForm").addEventListener("submit", event => {
  event.preventDefault();
  const name = $("#playerName").value.trim();
  const rating = Number($("#playerRating").value);
  const keeperRating = Number($("#playerGoalkeeperRating").value);
  const editingId = $("#editingId").value;
  if (!name || !Number.isInteger(rating) || rating < 1 || rating > 5 || !Number.isInteger(keeperRating) || keeperRating < 1 || keeperRating > 5) return;
  const duplicate = state.players.some(player => player.name.toLocaleLowerCase("pt-BR") === name.toLocaleLowerCase("pt-BR") && player.id !== editingId);
  if (duplicate) { showToast("Já existe um jogador com esse nome"); return; }
  const file = $("#playerPhoto").files[0];
  if (file && (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 2 * 1024 * 1024)) {
    showToast("Escolha uma imagem JPG, PNG ou WebP de até 2 MB");
    return;
  }
  let player;
  let oldPhotoKey = null;
  if (editingId) {
    player = state.players.find(item => item.id === editingId);
    if (player) { oldPhotoKey = player.photoKey || null; player.name = name; player.rating = rating; player.goalkeeperRating = keeperRating; }
  } else {
    player = { id: `p-${Date.now()}-${Math.random().toString(16).slice(2)}`, name, rating, goalkeeperRating: keeperRating, available: true, team: null, stats: emptyStats() };
    state.players.push(player);
  }
  (async () => {
    if (file) {
      try { player.photoKey = await uploadPlayerPhoto(player.id, file); }
      catch (error) { showToast(error.message); }
    }
    const saved = await persist();
    if (saved && file && oldPhotoKey && player.photoKey !== oldPhotoKey) await deletePlayerPhoto(player.id, oldPhotoKey);
    cancelEdit();
    render();
    if (!file || player.photoKey) showToast(editingId ? "Jogador atualizado" : "Jogador adicionado");
  })();
});
$("#cancelEdit").addEventListener("click", cancelEdit);
$("#removePlayerPhoto").addEventListener("click", async () => {
  const player = state.players.find(item => item.id === $("#editingId").value);
  if (!player?.photoKey) return;
  const oldPhotoKey = player.photoKey;
  player.photoKey = null;
  if (await persist()) {
    await deletePlayerPhoto(player.id, oldPhotoKey);
    $("#removePlayerPhoto").classList.add("hidden");
    render();
    showToast("Foto removida");
  } else player.photoKey = oldPhotoKey;
});

$("#scoreForm").addEventListener("submit", event => {
  event.preventDefault();
  if (!adminMode) return;
  if (activeTeamKeys().length === 3) { closeRound(); return; }
  const teamA = teamPlayers("A");
  const teamB = teamPlayers("B");
  if (!teamA.length || !teamB.length) { showToast("Monte as duas equipes antes de salvar"); return; }
  if (hasGoalkeeperConflict()) { showToast("Cada time pode ter apenas um goleiro fixo"); return; }
  const scoreA = Number($("#scoreA").value);
  const scoreB = Number($("#scoreB").value);
  if (!Number.isInteger(scoreA) || !Number.isInteger(scoreB) || scoreA < 0 || scoreB < 0) return;
  const contributions = {};
  for (const player of [...teamA, ...teamB]) {
    const goals = Number(document.querySelector(`[data-goals="${player.id}"]`).value);
    const assists = Number(document.querySelector(`[data-assists="${player.id}"]`).value);
    if (![goals, assists].every(value => Number.isInteger(value) && value >= 0 && value <= 99)) return;
    contributions[player.id] = { goals, assists };
  }
  for (const [team, score] of [[teamA, scoreA], [teamB, scoreB]]) {
    if (team.reduce((sum, player) => sum + contributions[player.id].goals, 0) > score) { showToast("Gols individuais não podem passar do placar do time"); return; }
    if (team.reduce((sum, player) => sum + contributions[player.id].assists, 0) > score) { showToast("Assistências não podem passar do placar do time"); return; }
  }
  const match = {
    id: `m-${Date.now()}`,
    date: state.matchDate,
    teamAName: state.teamAName,
    teamBName: state.teamBName,
    scoreA,
    scoreB,
    teamA: teamA.map(player => player.id),
    teamB: teamB.map(player => player.id),
    goalkeeperAId: teamA.find(player => player.fixedGoalkeeper)?.id || null,
    goalkeeperBId: teamB.find(player => player.fixedGoalkeeper)?.id || null,
    contributions,
    mvpPlayerId: null,
    bolaMurchaPlayerId: null
  };
  state.matches.unshift(match);
  applyMatchStats(match);
  persist();
  $("#scoreForm").reset();
  $("#contributions").innerHTML = "";
  render();
  showToast("Placar salvo e ranking atualizado");
});

$("#resetData").addEventListener("click", async () => {
  if (!confirm("Restaurar a lista inicial? Todas as alterações e partidas salvas no site serão apagadas.")) return;
  const response = await fetch("/api/seed");
  if (!response.ok) { showToast("Não foi possível restaurar agora"); return; }
  state = await response.json();
  persist();
  cancelEdit();
  $("#scoreForm").reset();
  $("#contributions").innerHTML = "";
  render();
  showToast("Lista inicial restaurada");
});

$$("[data-home-tab]").forEach(button => button.addEventListener("click", () => {
  setTab(button.dataset.homeTab);
}));

render();
fetch("/api/session").then(response => response.json()).then(session => {
  if (session.admin) return enterAdmin();
  return loadRemote();
}).catch(() => loadRemote());



$("#saveRoundDraft").addEventListener("click", async () => {
  const round = currentRound(); if (!adminMode || !round || round.closed) return;
  const before = structuredClone(state);
  try {
    captureRoundEntries(round);
    if (!await persist()) { state = before; showToast("Não foi possível salvar os totais."); return; }
    showToast("Totais parciais salvos. Rankings atualizam ao fechar a rodada.");
  } catch(error) { state = before; showToast(error.message); }
});

$("#refreshTransparency").addEventListener("click", () => {
  const frame = $("#transparencySheet");
  frame.src = frame.getAttribute("src");
  loadCashLedger(true);
});

let artworkObjectUrl = null;
$("#toggleArtwork").addEventListener("click", () => {
  if (!adminMode) return;
  $("#artworkPanel").classList.toggle("hidden");
});
$("#generateArtwork").addEventListener("click", async () => {
  if (!adminMode) return;
  const button=$("#generateArtwork"); button.disabled=true;
  $("#downloadArtwork").classList.add("hidden");
  $("#artworkStatus").textContent="Carregando as fotos e montando a arte…";
  try {
    const data=artworkData();
    const photos=new Map();
    const logoUrl=$(".brand-logo").src;
    const logo=await loadArtworkImage(logoUrl);
    await Promise.all(data.teams.flatMap(team=>team.players).filter(player=>player.photoUrl).map(async player=>{photos.set(player.id,await loadArtworkImage(player.photoUrl));}));
    if(!adminMode)return;
    const canvas=document.createElement("canvas");canvas.width=1080;canvas.height=1920;
    drawTeamArtwork(canvas.getContext("2d"),data,{logo,photos});
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/png"));
    if(!blob)throw new Error("Não foi possível preparar o PNG. Tente novamente.");
    if(artworkObjectUrl)URL.revokeObjectURL(artworkObjectUrl);
    artworkObjectUrl=URL.createObjectURL(blob);
    $("#artworkPreview").src=artworkObjectUrl;$("#artworkPreview").classList.remove("hidden");
    const link=$("#downloadArtwork");link.href=artworkObjectUrl;link.download=`fc-bagres-times-${data.date}.png`;link.classList.remove("hidden");
    $("#artworkStatus").textContent="Arte pronta. Baixe o PNG em resolução original para postar.";
  }catch(error){$("#artworkStatus").textContent=error.message;showToast(error.message);}
  finally{button.disabled=false;}
});

$("#monthlyMembersMonth").addEventListener("change", renderMonthlyMembers);

$("#votingDate").addEventListener("change",()=>loadVoting());
$("#refreshVoting").addEventListener("click",()=>loadVoting());
setInterval(()=>{if(document.visibilityState!=="hidden" && $("#votacao")?.classList.contains("active") && !votingBusy && !votingLoading)loadVoting();},20000);
