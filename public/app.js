// Crystal Ball 2027 — Client SPA (Vanilla ES Module, zero external runtime deps)

const BOGOTA_TZ = "America/Bogota";

const state = {
  seasons: [],
  activeSeason: 2027,
  data: null,
  adminAuth: false,
  adminData: null,
  activeTab: "leaderboard",
  adminSubTab: "oracle",
  leaderboardMode: "projected", // 'projected' | 'confirmed'
  qFilterCategory: "all",
  qFilterType: "all",
  qFilterStatus: "all",
  selectedPlayerId: null,
  tickerPaused: false,
  draft: {
    playerName: "",
    password: "",
    resumeCode: "",
    isSecret: false,
    answers: {}, // { [questionId]: { value, confidence?, locked? } }
  },
  countdownTimer: null,
  lastOracleResult: null,
};

function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeUrl(raw) {
  if (!raw || typeof raw !== "string") return "";
  try {
    const u = new URL(raw);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : "";
  } catch {
    return "";
  }
}

function fmtPts(value) {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return "0";
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, "");
}

function fmtValue(val, q) {
  if (val === null || val === undefined || String(val).trim() === "") return "—";
  if (q.questionType === "date") return String(val).slice(0, 10);
  if (q.questionType === "numeric") {
    const n = Number(val);
    if (!Number.isFinite(n)) return String(val);
    if (q.numericFormat === "currency_usd") return `$${Math.round(n).toLocaleString("en-US")}`;
    if (q.numericFormat === "currency_billions") return `$${fmtPts(n)}B`;
    if (q.numericFormat === "percent") return `${fmtPts(n)}%`;
    return n.toLocaleString("en-US");
  }
  return String(val);
}

function fmtBogota(iso) {
  if (!iso) return "—";
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return iso;
    return (
      new Intl.DateTimeFormat("en-US", {
        timeZone: BOGOTA_TZ,
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
      }).format(dt) + " COT"
    );
  } catch {
    return iso;
  }
}

function initialsOf(name) {
  const parts = String(name || "?")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function isCategorical(q) {
  return q.questionType === "yes_no" || q.questionType === "multiple_choice";
}

function toast(message, kind = "info") {
  const region = document.getElementById("status-region");
  if (!region) return;
  const el = document.createElement("div");
  el.className = `toast ${kind}`;
  el.textContent = message;
  region.appendChild(el);
  window.setTimeout(() => {
    el.remove();
  }, 4200);
}

// ==================== Native <dialog> Helper + Safari Fallback ====================
const dialogEl = document.getElementById("app-dialog");
const dialogTitleEl = document.getElementById("dialog-title");
const dialogBodyEl = document.getElementById("dialog-body");
const dialogFooterEl = document.getElementById("dialog-footer");

document.getElementById("dialog-close-btn")?.addEventListener("click", () => {
  dialogEl?.close();
});

if (dialogEl) {
  dialogEl.addEventListener("close", () => {
    dialogEl.returnValue = "";
  });

  // Progressive fallback for browsers lacking <dialog closedby="any"> (e.g. Safari)
  if (!("closedBy" in HTMLDialogElement.prototype)) {
    const isOutside = (e, d) => {
      const r = d.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    dialogEl.addEventListener("pointerdown", (e) => {
      pressedOutside = isOutside(e, dialogEl);
    });
    dialogEl.addEventListener("pointerup", (e) => {
      if (pressedOutside && isOutside(e, dialogEl)) dialogEl.close();
      pressedOutside = false;
    });
  }
}

function openDialog({ title, bodyHtml, footerHtml = "", onMount }) {
  if (!dialogEl) return;
  dialogTitleEl.textContent = title;
  dialogBodyEl.innerHTML = bodyHtml;
  dialogFooterEl.innerHTML = footerHtml || `<button type="button" class="btn btn-sm" id="dlg-ok-close">Close</button>`;
  dialogFooterEl.querySelector("#dlg-ok-close")?.addEventListener("click", () => dialogEl.close());
  if (!dialogEl.open) {
    dialogEl.showModal();
  }
  if (typeof onMount === "function") onMount(dialogEl, dialogBodyEl, dialogFooterEl);
}

function bindPasswordToggles(root) {
  root.querySelectorAll("[data-toggle-pw]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-toggle-pw");
      const input = root.querySelector(`#${CSS.escape(id)}`);
      if (!input) return;
      const showing = input.type === "text";
      input.type = showing ? "password" : "text";
      btn.setAttribute("aria-pressed", String(!showing));
      btn.textContent = showing ? "Show" : "Hide";
    });
  });
}

// ==================== API Helpers ====================
async function apiFetch(path, options = {}) {
  const res = await fetch(path, {
    credentials: "same-origin",
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(options.headers || {}),
    },
    ...options,
  });
  let payload = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }
  if (!res.ok) {
    const err = new Error(payload?.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.payload = payload;
    throw err;
  }
  return payload;
}

// ==================== Local Draft Persistence ====================
function draftKey(season) {
  return `crystalball_draft_${season}`;
}

function persistLocalDraft() {
  try {
    localStorage.setItem(
      draftKey(state.activeSeason),
      JSON.stringify({
        playerName: state.draft.playerName,
        resumeCode: state.draft.resumeCode,
        isSecret: state.draft.isSecret,
        answers: state.draft.answers,
      })
    );
  } catch {
    // ignore storage quota errors
  }
}

function loadLocalDraft() {
  try {
    const raw = localStorage.getItem(draftKey(state.activeSeason));
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      state.draft.playerName = typeof parsed.playerName === "string" ? parsed.playerName : "";
      state.draft.resumeCode = typeof parsed.resumeCode === "string" ? parsed.resumeCode : "";
      state.draft.isSecret = Boolean(parsed.isSecret);
      state.draft.answers = parsed.answers && typeof parsed.answers === "object" ? parsed.answers : {};
    }
  } catch {
    // ignore
  }
}

// ==================== Data Loading ====================
async function init() {
  bindShellEvents();
  try {
    const [seasonsResp, sessionResp] = await Promise.all([
      apiFetch("/api/seasons"),
      apiFetch("/api/admin/session").catch(() => ({ authenticated: false })),
    ]);
    state.seasons = seasonsResp.seasons || [];
    state.activeSeason = seasonsResp.activeSeason || 2027;
    state.adminAuth = Boolean(sessionResp.authenticated);

    const urlParams = new URLSearchParams(window.location.search);
    const tabParam = urlParams.get("tab");
    if (tabParam && ["entry", "leaderboard", "questions", "picks", "oracle", "rules", "admin"].includes(tabParam)) {
      state.activeTab = tabParam;
    }

    loadLocalDraft();
    renderSeasonPills();
    await loadSeason(state.activeSeason);

    // Default open Entry Portal when entries are still open and no tab param specified
    if (!tabParam && state.data?.settings && !state.data.settings.entriesLocked && (state.data.summary?.completeEntries ?? 0) === 0) {
      state.activeTab = "entry";
    }
    switchTab(state.activeTab, { updateUrl: false });
  } catch (err) {
    document.getElementById("view-leaderboard").innerHTML = `
      <div class="banner-error">
        <strong>Could not load season data.</strong> ${esc(err.message)}
      </div>`;
  }
}

async function loadSeason(year) {
  state.activeSeason = year;
  const data = await apiFetch(`/api/season/${year}`);
  state.data = data;

  document.getElementById("season-title").textContent = data.settings.title;
  document.getElementById("season-subtitle").textContent = data.settings.subtitle;
  document.title = `${data.settings.title} — Predictions Pool & Live Oracle`;

  renderSeasonPills();
  renderTicker();
  startCountdown();

  if (state.adminAuth) {
    state.adminData = await apiFetch(`/api/admin/season/${year}`).catch(() => null);
  }

  renderAllVisible();
}

function renderSeasonPills() {
  const wrap = document.getElementById("season-pills");
  if (!wrap) return;
  if (state.seasons.length <= 1) {
    wrap.innerHTML = "";
    return;
  }
  wrap.innerHTML = state.seasons
    .map(
      (s) =>
        `<button type="button" class="season-pill ${s.season === state.activeSeason ? "active" : ""}" data-season="${s.season}">${s.season}</button>`
    )
    .join("");
  wrap.querySelectorAll("[data-season]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const y = Number(btn.getAttribute("data-season"));
      if (y !== state.activeSeason) {
        state.draft = { playerName: "", password: "", resumeCode: "", isSecret: false, answers: {} };
        loadLocalDraft();
        loadSeason(y);
      }
    });
  });
}

function startCountdown() {
  if (state.countdownTimer) window.clearInterval(state.countdownTimer);
  const el = document.getElementById("countdown-value");
  const labelEl = document.querySelector("#header-countdown .countdown-label");
  if (!el || !state.data?.settings) return;

  const update = () => {
    const { entriesLocked, entryDeadlineIso, status } = state.data.settings;
    if (status === "finalized") {
      labelEl.textContent = "STATUS";
      el.textContent = "Finalized";
      return;
    }
    const deadlineMs = Date.parse(entryDeadlineIso);
    const diff = deadlineMs - Date.now();
    if (entriesLocked || diff <= 0) {
      labelEl.textContent = "STATUS";
      el.textContent = "Locked & Live";
      return;
    }
    labelEl.textContent = "LOCKS IN";
    const d = Math.floor(diff / 86400000);
    const h = Math.floor((diff % 86400000) / 3600000);
    const m = Math.floor((diff % 3600000) / 60000);
    const s = Math.floor((diff % 60000) / 1000);
    el.textContent = d > 0 ? `${d}d ${h}h ${m}m` : `${h}h ${m}m ${s}s`;
  };
  update();
  state.countdownTimer = window.setInterval(update, 1000);
}

function renderTicker() {
  const track = document.getElementById("ticker-track");
  if (!track || !state.data) return;
  const items = [];

  for (const q of state.data.questions || []) {
    if (q.status === "resolved" && q.resolvedValue) {
      items.push(`<span class="ticker-item"><strong>RESOLVED</strong> ${esc(q.title)}: ${esc(fmtValue(q.resolvedValue, q))}</span>`);
    } else if (q.questionType === "numeric" && q.currentValue) {
      items.push(`<span class="ticker-item"><strong>LIVE</strong> ${esc(q.title)}: ${esc(fmtValue(q.currentValue, q))}</span>`);
    } else if (q.questionType === "date" && q.currentValue) {
      items.push(`<span class="ticker-item"><strong>NET</strong> ${esc(q.title)}: ${esc(q.currentValue)}</span>`);
    } else if (isCategorical(q) && q.liveProbs) {
      const top = Object.entries(q.liveProbs).sort((a, b) => b[1] - a[1])[0];
      if (top) {
        items.push(`<span class="ticker-item"><strong>ODDS</strong> ${esc(q.title)}: ${esc(top[0])} ${Math.round(top[1] * 100)}%</span>`);
      }
    }
  }

  for (const ev of (state.data.oracleEvents || []).slice(0, 6)) {
    items.push(`<span class="ticker-item"><strong>ORACLE</strong> ${esc(ev.headline)}</span>`);
  }

  if (items.length === 0) {
    items.push(`<span class="ticker-item">Crystal Ball ${state.activeSeason} is open for submissions!</span>`);
  }

  // Duplicate track contents once for seamless CSS scroll loop
  const html = items.join("");
  track.innerHTML = html + html;
}

// ==================== Navigation & Shell Events ====================
function bindShellEvents() {
  document.querySelectorAll("[data-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      switchTab(btn.getAttribute("data-tab"));
    });
  });

  document.getElementById("brand-home")?.addEventListener("click", (e) => {
    e.preventDefault();
    switchTab("leaderboard");
  });

  document.getElementById("ticker-badge-btn")?.addEventListener("click", () => {
    switchTab("oracle");
  });

  document.getElementById("ticker-toggle-btn")?.addEventListener("click", (e) => {
    state.tickerPaused = !state.tickerPaused;
    document.getElementById("ticker-track")?.classList.toggle("paused", state.tickerPaused);
    const btn = e.currentTarget;
    btn.setAttribute("aria-pressed", String(state.tickerPaused));
    btn.setAttribute("aria-label", state.tickerPaused ? "Play live ticker" : "Pause live ticker");
    btn.textContent = state.tickerPaused ? "▶" : "❚❚";
  });

  document.getElementById("admin-nav-btn")?.addEventListener("click", () => {
    switchTab("admin");
  });
}

function switchTab(tab, opts = { updateUrl: true }) {
  state.activeTab = tab;
  const tabBtns = document.querySelectorAll("#main-tablist [role='tab']");
  tabBtns.forEach((btn) => {
    const active = btn.getAttribute("data-tab") === tab;
    btn.setAttribute("aria-selected", String(active));
    if (active) {
      btn.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  });

  document.getElementById("admin-nav-btn")?.classList.toggle("active", tab === "admin");

  for (const name of ["entry", "leaderboard", "questions", "picks", "oracle", "rules", "admin"]) {
    const panel = document.getElementById(`panel-${name}`);
    if (panel) panel.hidden = name !== tab;
  }

  if (opts.updateUrl) {
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.set("tab", tab);
    history.replaceState(null, "", nextUrl.toString());
  }

  renderActiveTab();
}

function renderAllVisible() {
  renderActiveTab();
}

function renderActiveTab() {
  if (!state.data && state.activeTab !== "admin") return;
  switch (state.activeTab) {
    case "entry":
      renderEntryView();
      break;
    case "leaderboard":
      renderLeaderboardView();
      break;
    case "questions":
      renderQuestionsView();
      break;
    case "picks":
      renderPicksView();
      break;
    case "oracle":
      renderOracleView();
      break;
    case "rules":
      renderRulesView();
      break;
    case "admin":
      renderAdminView();
      break;
  }
}

// ==================== ENTRY PORTAL ====================
function renderEntryView() {
  const host = document.getElementById("view-entry");
  if (!host || !state.data) return;

  const { settings, questions } = state.data;
  const activeQuestions = questions.filter((q) => q.status !== "void");
  const rankedQuestions = activeQuestions.filter((q) => !isCategorical(q));
  const catQuestions = activeQuestions.filter((q) => isCategorical(q));
  const maxConf = catQuestions.length;
  const maxLocks = settings.locksPerPlayer;

  if (settings.entriesLocked) {
    host.innerHTML = `
      <div class="hero-banner">
        <div>
          <h2>Entries Are Locked for ${settings.season}</h2>
          <p>The prediction window closed on ${esc(fmtBogota(settings.entryDeadlineIso))}. All ballots are now public and tracked daily by the Oracle.</p>
        </div>
        <button type="button" class="btn btn-primary" id="goto-lb-btn">View Live Leaderboard</button>
      </div>`;
    host.querySelector("#goto-lb-btn")?.addEventListener("click", () => switchTab("leaderboard"));
    return;
  }

  const computeHud = () => {
    let answered = 0;
    let locks = 0;
    const usedConfs = new Set();
    for (const q of activeQuestions) {
      const a = state.draft.answers[q.id];
      const hasVal = a && a.value !== undefined && a.value !== null && String(a.value).trim() !== "";
      if (hasVal && (!isCategorical(q) || (Number.isInteger(a.confidence) && a.confidence >= 1 && a.confidence <= maxConf))) {
        answered += 1;
      }
      if (a?.locked) locks += 1;
      if (isCategorical(q) && Number.isInteger(a?.confidence)) usedConfs.add(a.confidence);
    }
    return { answered, locks, usedConfs };
  };

  const hud = computeHud();
  const confOwner = {};
  for (const q of catQuestions) {
    const c = state.draft.answers[q.id]?.confidence;
    if (Number.isInteger(c)) confOwner[c] = q.id;
  }

  const renderBullseyeBadge = (q) => {
    if (q.bullseyeMode === "percent") return `<span class="chip chip-emerald">Bullseye +${q.bullseyePoints} (±${q.bullseyeTolerance}%)</span>`;
    if (q.bullseyeMode === "abs") {
      if (q.questionType === "date") return `<span class="chip chip-emerald">Bullseye +${q.bullseyePoints} (±${q.bullseyeTolerance}d)</span>`;
      return q.bullseyeTolerance === 0
        ? `<span class="chip chip-emerald">Bullseye +${q.bullseyePoints} (Exact)</span>`
        : `<span class="chip chip-emerald">Bullseye +${q.bullseyePoints} (±${q.bullseyeTolerance})</span>`;
    }
    return "";
  };

  const renderQuestionCard = (q) => {
    const a = state.draft.answers[q.id] || { value: "", locked: false };
    const isLocked = Boolean(a.locked);
    const hasVal = a.value !== undefined && a.value !== null && String(a.value).trim() !== "";
    const isDone = hasVal && (!isCategorical(q) || Number.isInteger(a.confidence));

    let inputHtml = "";
    if (q.questionType === "numeric") {
      const step = q.numericFormat === "integer" || q.numericFormat === "currency_usd" ? "1" : "any";
      const minAttr = q.minValue !== null ? `min="${q.minValue}"` : "";
      const maxAttr = q.maxValue !== null ? `max="${q.maxValue}"` : "";
      inputHtml = `
        <div class="field" style="max-width: 320px;">
          <label for="ans-${esc(q.id)}">Your Prediction ${q.unitLabel ? `(${esc(q.unitLabel)})` : ""}</label>
          <input type="number" id="ans-${esc(q.id)}" data-q-input="${esc(q.id)}" value="${esc(a.value ?? "")}" step="${step}" ${minAttr} ${maxAttr} inputmode="decimal" placeholder="Enter your number" />
        </div>`;
    } else if (q.questionType === "date") {
      inputHtml = `
        <div class="field" style="max-width: 280px;">
          <label for="ans-${esc(q.id)}">Predicted Date (UTC)</label>
          <input type="date" id="ans-${esc(q.id)}" data-q-input="${esc(q.id)}" value="${esc(a.value ?? "")}" min="${settings.season}-01-01" max="${settings.season}-12-31" />
        </div>`;
    } else {
      inputHtml = `
        <div class="option-grid" role="radiogroup" aria-label="${esc(q.title)} options">
          ${q.options
            .map((opt, idx) => {
              const selected = String(a.value ?? "").toLowerCase() === opt.toLowerCase();
              const prob = q.liveProbs && typeof q.liveProbs[opt] === "number" ? Math.round(q.liveProbs[opt] * 100) : null;
              return `
                <label class="option-pill ${selected ? "selected" : ""}">
                  <span style="display:flex;align-items:center;gap:0.5rem;">
                    <input type="radio" name="opt-${esc(q.id)}" value="${esc(opt)}" data-q-radio="${esc(q.id)}" ${selected ? "checked" : ""} id="opt-${esc(q.id)}-${idx}" />
                    <span>${esc(opt)}</span>
                  </span>
                  ${prob !== null ? `<span class="option-odds">${prob}%</span>` : ""}
                </label>`;
            })
            .join("")}
        </div>
        <div class="conf-picker" role="group" aria-label="Confidence weight for ${esc(q.title)}">
          <span class="conf-picker-label">Confidence:</span>
          ${Array.from({ length: maxConf }, (_, i) => i + 1)
            .map((n) => {
              const isSel = a.confidence === n;
              const isTaken = Boolean(confOwner[n] && confOwner[n] !== q.id);
              return `<button type="button" class="conf-btn ${isSel ? "selected" : isTaken ? "taken" : ""}" data-conf-q="${esc(q.id)}" data-conf-val="${n}" aria-pressed="${isSel}" title="${isTaken ? `Currently on another question (click to move here)` : `Assign ${n} confidence points`}">${n}</button>`;
            })
            .join("")}
        </div>`;
    }

    const srcHref = safeUrl(q.sourceUrl);
    return `
      <article class="q-card ${isLocked ? "locked-double" : ""} ${isDone ? "answered" : ""}" data-q-card="${esc(q.id)}">
        <div class="q-head">
          <div style="display:flex;flex-direction:column;gap:0.35rem;flex:1;min-width:220px;">
            <div style="display:flex;align-items:center;gap:0.45rem;flex-wrap:wrap;">
              <span class="q-num">Q${q.sortOrder}</span>
              <span class="chip chip-indigo">${esc(q.category)}</span>
              ${isCategorical(q) ? `<span class="chip">1–${maxConf} Confidence</span>` : `<span class="chip chip-gold">Podium 15 / 10 / 5</span>`}
              ${renderBullseyeBadge(q)}
              ${q.sourceName ? (srcHref ? `<a href="${esc(srcHref)}" target="_blank" rel="noopener noreferrer" class="chip chip-sky">${esc(q.sourceName)} ↗</a>` : `<span class="chip chip-sky">${esc(q.sourceName)}</span>`) : ""}
            </div>
            <h3 class="q-title">${esc(q.title)}</h3>
            <p class="q-prompt">${esc(q.prompt)}</p>
          </div>
          <button type="button" class="lock-toggle" data-lock-q="${esc(q.id)}" aria-pressed="${isLocked}">
            ${isLocked ? "★ 2× DOUBLE-DOWN" : "☆ Lock 2×"}
          </button>
        </div>
        ${q.baselineNote ? `<div class="q-baseline">${esc(q.baselineNote)}</div>` : ""}
        ${inputHtml}
        ${q.resolutionCriteria ? `<details class="criteria-details"><summary>Resolution rules</summary><p>${esc(q.resolutionCriteria)}</p></details>` : ""}
      </article>`;
  };

  host.innerHTML = `
    <div class="hero-banner">
      <div>
        <h2>${settings.season} Entry Portal</h2>
        <p>Submit all ${activeQuestions.length} predictions before <strong>${esc(fmtBogota(settings.entryDeadlineIso))}</strong>. Assign each Confidence weight <strong>1–${maxConf}</strong> once on Part 2, and choose up to <strong>${maxLocks} Double-Down (2×) locks</strong> anywhere on the board.</p>
      </div>
      <div style="display:flex;gap:0.6rem;flex-wrap:wrap;">
        <button type="button" class="btn btn-indigo" id="open-resume-btn">Resume Draft / Edit Entry</button>
      </div>
    </div>

    <form id="entry-form" novalidate>
      <div class="card" style="margin-bottom:1.1rem;">
        <div class="form-grid">
          <div class="field">
            <label for="entry-player-name">Player Name <span aria-hidden="true">*</span></label>
            <input type="text" id="entry-player-name" name="playerName" autocomplete="name" required minlength="2" maxlength="48" value="${esc(state.draft.playerName)}" placeholder="e.g. Nostradamus" />
            <span class="field-hint">Displayed on the leaderboard. Save drafts anytime with a resume code.</span>
          </div>
          <div class="field">
            <label for="entry-password">Edit Password (Optional)</label>
            <div class="password-wrap">
              <input type="password" id="entry-password" name="password" autocomplete="new-password" minlength="4" value="${esc(state.draft.password)}" placeholder="Min 4 chars to lock edits" />
              <button type="button" class="password-toggle" data-toggle-pw="entry-password" aria-pressed="false" aria-label="Show password">Show</button>
            </div>
            <span class="field-hint">Prevents others from editing your ballot before the deadline.</span>
          </div>
        </div>
        <label class="checkbox-row" style="margin-top:0.9rem;" for="entry-secret">
          <input type="checkbox" id="entry-secret" name="isSecret" ${state.draft.isSecret ? "checked" : ""} />
          <span>
            <strong>Keep my picks secret until the Jan 7 midnight lock</strong><br />
            <span class="field-hint">Your name appears on the roster, while your answers stay hidden from everyone (and excluded from live rankings) until entries lock.</span>
          </span>
        </label>
        ${state.draft.resumeCode ? `<p class="field-hint" style="margin:0.75rem 0 0;">Active resume code: <strong class="mono" style="color:var(--gold);">${esc(state.draft.resumeCode)}</strong></p>` : ""}
      </div>

      <div class="entry-hud" id="entry-hud">
        <div class="hud-group">
          <span class="chip chip-indigo mono" id="hud-answered">${hud.answered} / ${activeQuestions.length} Ready</span>
          <span class="chip ${hud.locks === maxLocks ? "chip-gold" : ""} mono" id="hud-locks">★ ${hud.locks} / ${maxLocks} Locks</span>
        </div>
        <div class="hud-group">
          <span class="field-hint" style="font-size:0.72rem;text-transform:uppercase;letter-spacing:0.06em;">1–${maxConf}:</span>
          <div class="conf-tracker" id="hud-conf-tracker">
            ${Array.from({ length: maxConf }, (_, i) => i + 1)
              .map((n) => `<span class="conf-pip ${hud.usedConfs.has(n) ? "used" : ""}">${n}</span>`)
              .join("")}
          </div>
        </div>
        <div class="hud-group">
          <button type="button" class="btn btn-sm" id="btn-save-draft-top">Save Draft</button>
          <button type="submit" class="btn btn-primary btn-sm">Submit Ballot</button>
        </div>
      </div>

      <div id="entry-error-box" style="margin-top:1rem;" hidden></div>

      <div class="section-head" style="margin:1.5rem 0 0.75rem;">
        <div>
          <h3 class="section-title">Part 1 — Ranked Podium Pool (${rankedQuestions.length})</h3>
          <p class="section-sub">Closest guess wins 15 pts, 2nd wins 10 pts, 3rd wins 5 pts (ties share full rank points) + Bullseye +5 pts.</p>
        </div>
      </div>
      <div class="question-list">
        ${rankedQuestions.map(renderQuestionCard).join("")}
      </div>

      <div class="section-head" style="margin:1.75rem 0 0.75rem;">
        <div>
          <h3 class="section-title">Part 2 — Confidence Pool (${catQuestions.length})</h3>
          <p class="section-sub">Assign every number from 1 to ${maxConf} exactly once. Live market odds are shown for reference.</p>
        </div>
      </div>
      <div class="question-list">
        ${catQuestions.map(renderQuestionCard).join("")}
      </div>

      <div class="submit-bar" style="margin-top:1.4rem;">
        <span class="field-hint">Tip: You can edit your submitted ballot anytime before ${esc(fmtBogota(settings.entryDeadlineIso))}.</span>
        <div style="display:flex;gap:0.65rem;flex-wrap:wrap;">
          <button type="button" class="btn" id="btn-save-draft-bottom">Save Draft &amp; Get Code</button>
          <button type="submit" class="btn btn-primary" id="btn-submit-final">Submit Final Predictions</button>
        </div>
      </div>
    </form>
  `;

  bindPasswordToggles(host);

  const form = host.querySelector("#entry-form");
  const nameInput = host.querySelector("#entry-player-name");
  const pwInput = host.querySelector("#entry-password");
  const secretInput = host.querySelector("#entry-secret");

  nameInput?.addEventListener("input", () => {
    state.draft.playerName = nameInput.value;
    persistLocalDraft();
  });
  pwInput?.addEventListener("input", () => {
    state.draft.password = pwInput.value;
  });
  secretInput?.addEventListener("change", () => {
    state.draft.isSecret = secretInput.checked;
    persistLocalDraft();
  });

  const refreshEntryHud = () => {
    const h = computeHud();
    const ansChip = host.querySelector("#hud-answered");
    const lockChip = host.querySelector("#hud-locks");
    const tracker = host.querySelector("#hud-conf-tracker");
    if (ansChip) ansChip.textContent = `${h.answered} / ${activeQuestions.length} Ready`;
    if (lockChip) {
      lockChip.textContent = `★ ${h.locks} / ${maxLocks} Locks`;
      lockChip.className = `chip ${h.locks === maxLocks ? "chip-gold" : ""} mono`;
    }
    if (tracker) {
      tracker.innerHTML = Array.from({ length: maxConf }, (_, i) => i + 1)
        .map((n) => `<span class="conf-pip ${h.usedConfs.has(n) ? "used" : ""}">${n}</span>`)
        .join("");
    }
    // Refresh taken/selected state on confidence buttons and card classes
    const owners = {};
    for (const q of catQuestions) {
      const c = state.draft.answers[q.id]?.confidence;
      if (Number.isInteger(c)) owners[c] = q.id;
    }
    host.querySelectorAll("[data-conf-q]").forEach((btn) => {
      const qId = btn.getAttribute("data-conf-q");
      const val = Number(btn.getAttribute("data-conf-val"));
      const sel = state.draft.answers[qId]?.confidence === val;
      const taken = Boolean(owners[val] && owners[val] !== qId);
      btn.classList.toggle("selected", sel);
      btn.classList.toggle("taken", !sel && taken);
      btn.setAttribute("aria-pressed", String(sel));
    });
    for (const q of activeQuestions) {
      const card = host.querySelector(`[data-q-card="${CSS.escape(q.id)}"]`);
      if (!card) continue;
      const a = state.draft.answers[q.id];
      const hasVal = a && a.value !== undefined && a.value !== null && String(a.value).trim() !== "";
      const done = hasVal && (!isCategorical(q) || Number.isInteger(a.confidence));
      card.classList.toggle("answered", done);
      card.classList.toggle("locked-double", Boolean(a?.locked));
    }
  };

  host.querySelectorAll("[data-q-input]").forEach((input) => {
    input.addEventListener("input", () => {
      const qId = input.getAttribute("data-q-input");
      state.draft.answers[qId] = {
        ...(state.draft.answers[qId] || {}),
        value: input.value,
      };
      persistLocalDraft();
      refreshEntryHud();
    });
  });

  host.querySelectorAll("[data-q-radio]").forEach((radio) => {
    radio.addEventListener("change", () => {
      const qId = radio.getAttribute("data-q-radio");
      state.draft.answers[qId] = {
        ...(state.draft.answers[qId] || {}),
        value: radio.value,
      };
      // Update pill selected styles
      const group = radio.closest(".option-grid");
      group?.querySelectorAll(".option-pill").forEach((pill) => {
        const r = pill.querySelector("input[type='radio']");
        pill.classList.toggle("selected", Boolean(r?.checked));
      });
      persistLocalDraft();
      refreshEntryHud();
    });
  });

  host.querySelectorAll("[data-conf-q]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const qId = btn.getAttribute("data-conf-q");
      const val = Number(btn.getAttribute("data-conf-val"));
      const current = state.draft.answers[qId]?.confidence;

      if (current === val) {
        delete state.draft.answers[qId].confidence;
      } else {
        // Auto-release conflict from any other question
        for (const otherQ of catQuestions) {
          if (otherQ.id !== qId && state.draft.answers[otherQ.id]?.confidence === val) {
            delete state.draft.answers[otherQ.id].confidence;
            toast(`Moved confidence ${val} from Q${otherQ.sortOrder} to Q${catQuestions.find((x) => x.id === qId)?.sortOrder}.`);
          }
        }
        state.draft.answers[qId] = {
          ...(state.draft.answers[qId] || { value: "" }),
          confidence: val,
        };
      }
      persistLocalDraft();
      refreshEntryHud();
    });
  });

  host.querySelectorAll("[data-lock-q]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const qId = btn.getAttribute("data-lock-q");
      const cur = Boolean(state.draft.answers[qId]?.locked);
      if (!cur) {
        const currentLocks = Object.values(state.draft.answers).filter((a) => a?.locked).length;
        if (currentLocks >= maxLocks) {
          toast(`Maximum ${maxLocks} Double-Down locks reached. Unlock one first.`, "error");
          return;
        }
      }
      state.draft.answers[qId] = {
        ...(state.draft.answers[qId] || { value: "" }),
        locked: !cur,
      };
      btn.setAttribute("aria-pressed", String(!cur));
      btn.textContent = !cur ? "★ 2× DOUBLE-DOWN" : "☆ Lock 2×";
      persistLocalDraft();
      refreshEntryHud();
    });
  });

  host.querySelector("#open-resume-btn")?.addEventListener("click", openResumeDialog);

  const submitToServer = async (isDraftOnly) => {
    const errorBox = host.querySelector("#entry-error-box");
    errorBox.hidden = true;
    errorBox.innerHTML = "";

    const playerName = state.draft.playerName.trim();
    if (playerName.length < 2) {
      errorBox.hidden = false;
      errorBox.innerHTML = `<div class="banner-error">Please enter your Player Name (at least 2 characters).</div>`;
      nameInput?.focus();
      return;
    }

    const endpoint = isDraftOnly ? "/api/entries/draft" : "/api/entries";
    try {
      const resp = await apiFetch(endpoint, {
        method: "POST",
        body: JSON.stringify({
          season: state.activeSeason,
          playerName,
          password: state.draft.password || "",
          resumeCode: state.draft.resumeCode || "",
          isSecret: state.draft.isSecret,
          answers: state.draft.answers,
        }),
      });
      state.draft.resumeCode = resp.entry.resumeCode || state.draft.resumeCode;
      persistLocalDraft();
      await loadSeason(state.activeSeason);

      openDialog({
        title: isDraftOnly ? "Draft Saved!" : "Predictions Locked In!",
        bodyHtml: `
          <p>${isDraftOnly ? "Your progress is saved on the server." : `All predictions for <strong>${esc(resp.entry.playerName)}</strong> are saved for Crystal Ball ${state.activeSeason}.`}</p>
          <p>Keep this resume code to return or edit before <strong>${esc(fmtBogota(settings.entryDeadlineIso))}</strong>:</p>
          <div style="text-align:center;margin:0.5rem 0;">
            <span class="resume-code-box" id="saved-resume-code">${esc(resp.entry.resumeCode)}</span>
          </div>
          ${resp.entry.isSecret ? `<div class="banner-note">Your picks are <strong>secret</strong> and hidden from everyone until the deadline lock.</div>` : ""}
        `,
        footerHtml: `
          <button type="button" class="btn btn-sm" id="copy-code-btn">Copy Code</button>
          <button type="button" class="btn btn-primary btn-sm" id="dlg-go-lb">${isDraftOnly ? "Keep Editing" : "View Leaderboard"}</button>
        `,
        onMount: (dlg) => {
          dlg.querySelector("#copy-code-btn")?.addEventListener("click", async () => {
            try {
              await navigator.clipboard.writeText(resp.entry.resumeCode);
              toast("Resume code copied!", "success");
            } catch {
              toast(`Code: ${resp.entry.resumeCode}`);
            }
          });
          dlg.querySelector("#dlg-go-lb")?.addEventListener("click", () => {
            dlg.close();
            if (!isDraftOnly) switchTab("leaderboard");
          });
        },
      });
    } catch (err) {
      errorBox.hidden = false;
      const list = Array.isArray(err.payload?.errors) && err.payload.errors.length > 1
        ? `<ul style="margin:0.4rem 0 0;padding-left:1.2rem;">${err.payload.errors.slice(0, 8).map((e) => `<li>${esc(e)}</li>`).join("")}</ul>`
        : "";
      errorBox.innerHTML = `<div class="banner-error"><strong>${esc(err.message)}</strong>${list}</div>`;
      errorBox.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  host.querySelector("#btn-save-draft-top")?.addEventListener("click", () => submitToServer(true));
  host.querySelector("#btn-save-draft-bottom")?.addEventListener("click", () => submitToServer(true));

  form?.addEventListener("submit", (e) => {
    e.preventDefault();
    const lockCount = Object.values(state.draft.answers).filter((a) => a?.locked).length;
    if (lockCount < maxLocks) {
      openDialog({
        title: `Only ${lockCount} of ${maxLocks} Double-Down Locks Used`,
        bodyHtml: `<p>Double-Down locks give <strong>2× points with zero downside</strong> if wrong. You still have <strong>${maxLocks - lockCount}</strong> unused lock(s). Submit anyway or go back to pick them?</p>`,
        footerHtml: `
          <button type="button" class="btn btn-sm" id="dlg-lock-back" autofocus>Pick Locks</button>
          <button type="button" class="btn btn-primary btn-sm" id="dlg-lock-submit">Submit Anyway</button>
        `,
        onMount: (dlg) => {
          dlg.querySelector("#dlg-lock-back")?.addEventListener("click", () => dlg.close());
          dlg.querySelector("#dlg-lock-submit")?.addEventListener("click", () => {
            dlg.close();
            submitToServer(false);
          });
        },
      });
      return;
    }
    submitToServer(false);
  });
}

function openResumeDialog() {
  openDialog({
    title: "Resume Draft or Edit Entry",
    bodyHtml: `
      <form id="resume-form" style="display:flex;flex-direction:column;gap:0.85rem;">
        <div class="field">
          <label for="res-code">6-Character Resume Code</label>
          <input type="text" id="res-code" maxlength="10" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="e.g. K7M2P9" />
          <span class="field-hint">Required for secret ballots without a password.</span>
        </div>
        <div style="text-align:center;color:var(--text-muted);font-size:0.78rem;">— OR —</div>
        <div class="field">
          <label for="res-name">Player Name</label>
          <input type="text" id="res-name" autocomplete="name" placeholder="Your submitted name" />
        </div>
        <div class="field">
          <label for="res-pw">Password (if set)</label>
          <div class="password-wrap">
            <input type="password" id="res-pw" autocomplete="current-password" placeholder="Leave blank if none" />
            <button type="button" class="password-toggle" data-toggle-pw="res-pw" aria-pressed="false">Show</button>
          </div>
        </div>
        <div id="res-err" class="banner-error" hidden></div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn btn-sm" id="res-cancel">Cancel</button>
      <button type="button" class="btn btn-primary btn-sm" id="res-submit">Load Entry</button>
    `,
    onMount: (dlg, body, footer) => {
      bindPasswordToggles(body);
      footer.querySelector("#res-cancel")?.addEventListener("click", () => dlg.close());
      footer.querySelector("#res-submit")?.addEventListener("click", async () => {
        const errBox = body.querySelector("#res-err");
        errBox.hidden = true;
        try {
          const resp = await apiFetch("/api/entries/resume", {
            method: "POST",
            body: JSON.stringify({
              season: state.activeSeason,
              resumeCode: body.querySelector("#res-code").value.trim(),
              playerName: body.querySelector("#res-name").value.trim(),
              password: body.querySelector("#res-pw").value,
            }),
          });
          state.draft = {
            playerName: resp.entry.playerName,
            password: body.querySelector("#res-pw").value,
            resumeCode: resp.entry.resumeCode || "",
            isSecret: Boolean(resp.entry.isSecret),
            answers: resp.entry.answers || {},
          };
          persistLocalDraft();
          dlg.close();
          toast(`Loaded ballot for ${resp.entry.playerName}!`, "success");
          renderEntryView();
        } catch (err) {
          errBox.textContent = err.message;
          errBox.hidden = false;
        }
      });
    },
  });
}

// ==================== LEADERBOARD ====================
function renderLeaderboardView() {
  const host = document.getElementById("view-leaderboard");
  if (!host || !state.data) return;

  const { settings, summary, standingsProjected, standingsConfirmed, entries, lastOracleRun } = state.data;
  const rows = state.leaderboardMode === "confirmed" ? standingsConfirmed : standingsProjected;
  const maxScore = Math.max(
    1,
    ...standingsProjected.map((r) => r.projectedTotal),
    ...standingsConfirmed.map((r) => r.confirmedPoints)
  );

  const sealedEntries = entries.filter((e) => e.isComplete && e.answersRedacted);
  const draftEntries = entries.filter((e) => !e.isComplete);

  const leaderDisplay =
    state.leaderboardMode === "confirmed"
      ? summary.confirmedLeaders.length > 0
        ? summary.confirmedLeaders.join(", ")
        : "No results yet"
      : summary.projectedLeaders.length > 0
        ? summary.projectedLeaders.join(", ")
        : "Awaiting entries";

  host.innerHTML = `
    <div class="section-head">
      <div>
        <h2 class="section-title">${settings.season} Standings</h2>
        <p class="section-sub">
          ${state.leaderboardMode === "projected"
            ? "Live Projected = Confirmed points + Estimated EV / Podium points based on today’s live prices, counts & Polymarket/Kalshi odds."
            : "Confirmed Only = Official settled results only."}
        </p>
      </div>
      <div class="segmented" role="group" aria-label="Leaderboard scoring mode">
        <button type="button" class="${state.leaderboardMode === "projected" ? "active" : ""}" data-lb-mode="projected">Live Projected</button>
        <button type="button" class="${state.leaderboardMode === "confirmed" ? "active" : ""}" data-lb-mode="confirmed">Confirmed Only</button>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card">
        <span class="kpi-label">${state.leaderboardMode === "projected" ? "Projected Leader" : "Confirmed Leader"}</span>
        <span class="kpi-val gold" style="font-size:1.15rem;">${esc(leaderDisplay)}</span>
        <span class="kpi-note">${rows.length > 0 ? `${fmtPts(state.leaderboardMode === "projected" ? rows[0].projectedTotal : rows[0].confirmedPoints)} pts` : "Open for players"}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Complete Ballots</span>
        <span class="kpi-val">${summary.completeEntries}</span>
        <span class="kpi-note">${summary.secretCount > 0 && !settings.entriesLocked ? `${summary.secretCount} sealed until lock` : `${summary.draftCount} draft(s) in progress`}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Questions Resolved</span>
        <span class="kpi-val emerald">${summary.resolvedCount} / ${summary.totalQuestions}</span>
        <span class="kpi-note">${summary.liveTrackedCount} live-tracked today</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Last Oracle Run</span>
        <span class="kpi-val sky" style="font-size:0.95rem;">${lastOracleRun ? esc(fmtBogota(lastOracleRun.finished_at || lastOracleRun.started_at)) : "Pending"}</span>
        <span class="kpi-note">Auto-runs daily at 2:00 AM COT</span>
      </div>
    </div>

    ${sealedEntries.length > 0 && !settings.entriesLocked ? `
      <div class="banner-note">
        <strong>Sealed Ballots (${sealedEntries.length}):</strong> ${sealedEntries.map((e) => esc(e.playerName)).join(", ")} ${sealedEntries.length === 1 ? "has" : "have"} locked picks hidden until <strong>${esc(fmtBogota(settings.entryDeadlineIso))}</strong>. They join the live rankings automatically once entries lock.
      </div>` : ""}

    ${rows.length === 0 ? `
      <div class="card card-gold" style="text-align:center;padding:2.5rem 1.5rem;">
        <h3 style="font-family:var(--font-display);color:var(--gold);margin:0 0 0.5rem;">No Public Entries Ranked Yet</h3>
        <p style="color:var(--text-secondary);margin:0 0 1.2rem;">
          ${sealedEntries.length > 0 ? `${sealedEntries.length} sealed ballot(s) are already in! ` : ""}Be the first to submit your 20 predictions for ${settings.season}.
        </p>
        ${!settings.entriesLocked ? `<button type="button" class="btn btn-primary" id="lb-enter-cta">Open Entry Portal</button>` : ""}
      </div>
    ` : `
      <div class="table-wrapper" tabindex="0" role="region" aria-label="Crystal Ball ${settings.season} Leaderboard">
        <table class="data-table leaderboard-table">
          <caption>Click any player row to inspect their complete 20-prediction scorecard.</caption>
          <thead>
            <tr>
              <th>Rank</th>
              <th>Player</th>
              <th class="num-col">${state.leaderboardMode === "projected" ? "Projected" : "Confirmed"}</th>
              <th style="min-width:150px;">Confirmed vs. Est.</th>
              <th class="num-col">Confirmed</th>
              <th class="num-col">Est. Live</th>
              <th class="num-col">Bullseyes</th>
              <th class="num-col">2× Locks</th>
            </tr>
          </thead>
          <tbody>
            ${rows
              .map((r) => {
                const cPct = Math.min(100, (r.confirmedPoints / maxScore) * 100);
                const ePct = Math.min(100 - cPct, (r.estimatedPoints / maxScore) * 100);
                const primary = state.leaderboardMode === "projected" ? r.projectedTotal : r.confirmedPoints;
                return `
                  <tr data-open-player="${esc(r.entryId)}" tabindex="0">
                    <td data-label="Rank"><span class="rank-badge ${r.rank <= 3 ? `rank-${r.rank}` : ""}">${r.rank}</span></td>
                    <th>${esc(r.playerName)}${r.isSecret ? ` <span class="chip chip-indigo" style="margin-left:0.35rem;">Sealed</span>` : ""}</th>
                    <td class="num-col" data-label="${state.leaderboardMode === "projected" ? "Projected" : "Confirmed"}" style="color:var(--gold);font-weight:700;font-size:1rem;">${fmtPts(primary)}</td>
                    <td data-label="Breakdown">
                      <div class="score-bar-track" title="Confirmed: ${fmtPts(r.confirmedPoints)} • Estimated: ${fmtPts(r.estimatedPoints)}">
                        <span class="score-bar-confirmed" style="width:${cPct.toFixed(1)}%"></span>
                        <span class="score-bar-estimated" style="width:${ePct.toFixed(1)}%"></span>
                      </div>
                    </td>
                    <td class="num-col" data-label="Confirmed" style="color:var(--emerald);">${fmtPts(r.confirmedPoints)}</td>
                    <td class="num-col" data-label="Est. Live" style="color:var(--sky);">+${fmtPts(r.estimatedPoints)}</td>
                    <td class="num-col" data-label="Bullseyes">${r.bullseyeCount > 0 ? `🎯 ${r.bullseyeCount}` : "0"}</td>
                    <td class="num-col" data-label="2× Locks">★ ${r.locksUsed}</td>
                  </tr>`;
              })
              .join("")}
          </tbody>
        </table>
      </div>
    `}

    ${draftEntries.length > 0 && !settings.entriesLocked ? `
      <p class="field-hint">Drafts in progress: ${draftEntries.map((d) => esc(d.playerName)).join(", ")}</p>` : ""}
  `;

  host.querySelectorAll("[data-lb-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.leaderboardMode = btn.getAttribute("data-lb-mode");
      renderLeaderboardView();
    });
  });

  host.querySelector("#lb-enter-cta")?.addEventListener("click", () => switchTab("entry"));

  host.querySelectorAll("[data-open-player]").forEach((row) => {
    const open = () => openPlayerScorecard(row.getAttribute("data-open-player"));
    row.addEventListener("click", open);
    row.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        open();
      }
    });
  });
}

function openPlayerScorecard(entryId) {
  const row = state.data?.standingsProjected.find((r) => r.entryId === entryId);
  if (!row) return;
  const questions = state.data.questions;

  const listHtml = questions
    .map((q) => {
      const s = row.perQuestion[q.id];
      if (!s) return "";
      const valStr = fmtValue(s.rawValue, q);
      const ptsStr =
        q.status === "resolved"
          ? `<span style="color:var(--emerald);font-weight:700;">${fmtPts(s.confirmedPoints)} pts</span>`
          : s.estimatedPoints > 0
            ? `<span style="color:var(--sky);">~${fmtPts(s.estimatedPoints)} est</span>`
            : `<span style="color:var(--text-muted);">0</span>`;

      const badges = [
        s.confidence ? `<span class="chip chip-indigo mono">C${s.confidence}</span>` : "",
        s.locked ? `<span class="chip chip-gold">2×</span>` : "",
        s.podiumPlace ? `<span class="chip chip-gold">#${s.podiumPlace}</span>` : "",
        s.isBullseye ? `<span class="chip chip-emerald">🎯 +5</span>` : "",
      ].join("");

      return `
        <div class="mini-rank-row" style="align-items:flex-start;flex-wrap:wrap;">
          <div style="flex:1;min-width:190px;">
            <div style="font-weight:600;color:var(--text-primary);">Q${q.sortOrder}. ${esc(q.title)}</div>
            <div style="font-size:0.78rem;color:var(--text-muted);margin-top:0.15rem;">
              Pick: <strong style="color:var(--text-secondary);">${esc(valStr)}</strong>
              ${s.distanceLabel ? ` • ${esc(s.distanceLabel)}` : ""}
              ${s.probUsed !== null ? ` • Odds ${Math.round(s.probUsed * 100)}%` : ""}
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:0.35rem;flex-wrap:wrap;">
            ${badges}
            <span class="mono" style="min-width:72px;text-align:right;">${ptsStr}</span>
          </div>
        </div>`;
    })
    .join("");

  openDialog({
    title: `${row.playerName} — Scorecard`,
    bodyHtml: `
      <div class="kpi-grid" style="grid-template-columns:repeat(3,minmax(0,1fr));">
        <div class="kpi-card">
          <span class="kpi-label">Projected</span>
          <span class="kpi-val gold">${fmtPts(row.projectedTotal)}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Confirmed</span>
          <span class="kpi-val emerald">${fmtPts(row.confirmedPoints)}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Est. Live</span>
          <span class="kpi-val sky">+${fmtPts(row.estimatedPoints)}</span>
        </div>
      </div>
      <div class="mini-rank-list">${listHtml}</div>
    `,
    footerHtml: `
      <button type="button" class="btn btn-sm" id="dlg-view-full-picks">Open in Player Picks</button>
      <button type="button" class="btn btn-primary btn-sm" id="dlg-ok-close">Done</button>
    `,
    onMount: (dlg) => {
      dlg.querySelector("#dlg-view-full-picks")?.addEventListener("click", () => {
        state.selectedPlayerId = row.entryId;
        dlg.close();
        switchTab("picks");
      });
    },
  });
}

// ==================== QUESTIONS & ODDS (with Number-Line Plots) ====================
function renderQuestionsView() {
  const host = document.getElementById("view-questions");
  if (!host || !state.data) return;

  const { questions, questionBreakdowns } = state.data;
  const categories = Array.from(new Set(questions.map((q) => q.category)));

  const filtered = questions.filter((q) => {
    if (state.qFilterCategory !== "all" && q.category !== state.qFilterCategory) return false;
    if (state.qFilterType !== "all") {
      if (state.qFilterType === "ranked" && isCategorical(q)) return false;
      if (state.qFilterType === "categorical" && !isCategorical(q)) return false;
    }
    if (state.qFilterStatus !== "all" && q.status !== state.qFilterStatus) return false;
    return true;
  });

  const renderNumberLine = (q, bd) => {
    const valid = (bd?.scores || []).filter((s) => s.rawValue !== null);
    const targetStr = bd?.targetValue;

    if (valid.length === 0 && !targetStr) {
      return `<p class="field-hint">No live baseline or public guesses plotted yet.</p>`;
    }

    let toAxis = (v) => Number(v);
    let fmtAxis = (v) => fmtValue(v, q);

    if (q.questionType === "date") {
      toAxis = (v) => Date.parse(`${String(v).slice(0, 10)}T00:00:00Z`);
      fmtAxis = (ms) => new Date(ms).toISOString().slice(0, 10);
    }

    const pts = valid.map((s) => toAxis(s.rawValue)).filter((n) => Number.isFinite(n));
    const targetNum = targetStr ? toAxis(targetStr) : null;
    if (targetNum !== null && Number.isFinite(targetNum)) pts.push(targetNum);

    if (pts.length === 0) return "";
    let min = Math.min(...pts);
    let max = Math.max(...pts);
    if (min === max) {
      const pad = q.questionType === "date" ? 86400000 * 14 : Math.max(1, Math.abs(min) * 0.1 || 5);
      min -= pad;
      max += pad;
    } else {
      const pad = (max - min) * 0.08;
      min -= pad;
      max += pad;
    }
    const pct = (x) => Math.max(3, Math.min(97, ((x - min) / (max - min)) * 100));

    return `
      <div class="number-line-wrap">
        <div class="number-line-track">
          ${targetNum !== null && Number.isFinite(targetNum) ? `
            <div class="nl-target-marker" style="left:${pct(targetNum).toFixed(2)}%">
              <span class="nl-target-label">${bd.targetMode === "resolved" ? "FINAL" : "LIVE"} ${esc(fmtValue(targetStr, q))}</span>
              <span class="nl-target-line"></span>
            </div>` : ""}
          ${valid
            .map((s) => {
              const x = toAxis(s.rawValue);
              if (!Number.isFinite(x)) return "";
              const podiumCls = s.podiumPlace ? `podium-${s.podiumPlace}` : "";
              const tip = `${s.playerName}: ${fmtValue(s.rawValue, q)}${s.distanceLabel ? ` (${s.distanceLabel})` : ""}${s.locked ? " ★2×" : ""}`;
              return `<button type="button" class="nl-player-dot ${podiumCls}" style="left:${pct(x).toFixed(2)}%" title="${esc(tip)}" aria-label="${esc(tip)}" data-open-player="${esc(s.entryId)}">${esc(initialsOf(s.playerName))}</button>`;
            })
            .join("")}
        </div>
        <div class="nl-axis-labels">
          <span>${esc(fmtAxis(min))}</span>
          ${bd?.numericStats ? `<span>Median: ${esc(fmtValue(bd.numericStats.median, q))} • Mean: ${esc(fmtValue(bd.numericStats.mean, q))}</span>` : bd?.dateStats ? `<span>Median: ${esc(bd.dateStats.median)}</span>` : ""}
          <span>${esc(fmtAxis(max))}</span>
        </div>
      </div>
      ${valid.length > 0 ? `
        <div class="mini-rank-list">
          ${valid.slice(0, 5).map((s) => `
            <div class="mini-rank-row">
              <span>${s.rank ? `<strong>#${s.rank}</strong> ` : ""}${esc(s.playerName)}${s.locked ? ` <span class="chip chip-gold">2×</span>` : ""}${s.isBullseye ? ` <span class="chip chip-emerald">🎯</span>` : ""}</span>
              <span class="mono">${esc(fmtValue(s.rawValue, q))}${s.distanceLabel ? ` <span style="color:var(--text-muted);">(${esc(s.distanceLabel)})</span>` : ""}</span>
              <span class="mono" style="color:${bd.targetMode === "resolved" ? "var(--emerald)" : "var(--sky)"};">${fmtPts(s.totalPoints)} pts</span>
            </div>`).join("")}
        </div>` : ""}
    `;
  };

  host.innerHTML = `
    <div class="section-head">
      <div>
        <h2 class="section-title">Questions, Live Odds &amp; Distributions</h2>
        <p class="section-sub">Track every live market probability and player guess distribution across the year.</p>
      </div>
      <div class="filter-bar">
        <select id="qf-type" aria-label="Filter by pool" class="btn btn-sm">
          <option value="all" ${state.qFilterType === "all" ? "selected" : ""}>All Types</option>
          <option value="ranked" ${state.qFilterType === "ranked" ? "selected" : ""}>Numeric &amp; Date</option>
          <option value="categorical" ${state.qFilterType === "categorical" ? "selected" : ""}>Yes/No &amp; MC</option>
        </select>
        <select id="qf-cat" aria-label="Filter by category" class="btn btn-sm">
          <option value="all" ${state.qFilterCategory === "all" ? "selected" : ""}>All Categories</option>
          ${categories.map((c) => `<option value="${esc(c)}" ${state.qFilterCategory === c ? "selected" : ""}>${esc(c)}</option>`).join("")}
        </select>
        <select id="qf-status" aria-label="Filter by status" class="btn btn-sm">
          <option value="all" ${state.qFilterStatus === "all" ? "selected" : ""}>All Status</option>
          <option value="open" ${state.qFilterStatus === "open" ? "selected" : ""}>Open</option>
          <option value="resolved" ${state.qFilterStatus === "resolved" ? "selected" : ""}>Resolved</option>
        </select>
      </div>
    </div>

    <div class="question-list">
      ${filtered
        .map((q) => {
          const bd = questionBreakdowns[q.id];
          const srcHref = safeUrl(q.sourceUrl);
          const statusChip =
            q.status === "resolved"
              ? `<span class="chip chip-emerald">Resolved: ${esc(fmtValue(q.resolvedValue, q))}</span>`
              : q.status === "void"
                ? `<span class="chip chip-rose">Void</span>`
                : bd?.targetMode === "live"
                  ? `<span class="chip chip-sky">Live: ${esc(fmtValue(bd.targetValue, q))}</span>`
                  : `<span class="chip">Pending</span>`;

          let bodyHtml = "";
          if (isCategorical(q)) {
            const totalPicks = Math.max(
              1,
              Object.values(bd?.consensusCounts || {}).reduce((s, n) => s + n, 0)
            );
            bodyHtml = `
              <div style="display:flex;flex-direction:column;gap:0.45rem;">
                <div class="odds-bar-row" style="font-size:0.72rem;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.06em;">
                  <span>Option</span><span>Market / State</span><span class="num-col">Odds</span><span class="num-col">Picks</span>
                </div>
                ${q.options
                  .map((opt) => {
                    const prob = q.liveProbs && typeof q.liveProbs[opt] === "number" ? Math.round(q.liveProbs[opt] * 100) : null;
                    const count = bd?.consensusCounts?.[opt] ?? 0;
                    const pickPct = bd?.participantCount > 0 ? Math.round((count / totalPicks) * 100) : 0;
                    const isWinner = q.status === "resolved" && String(q.resolvedValue).toLowerCase() === opt.toLowerCase();
                    return `
                      <div class="odds-bar-row">
                        <span style="font-weight:${isWinner ? "700" : "500"};color:${isWinner ? "var(--emerald)" : "var(--text-primary)"};">${isWinner ? "✓ " : ""}${esc(opt)}</span>
                        <div class="odds-track"><div class="odds-fill" style="width:${prob !== null ? prob : pickPct}%;${isWinner ? "background:var(--emerald);" : ""}"></div></div>
                        <span class="num-col" style="color:var(--sky);">${prob !== null ? `${prob}%` : "—"}</span>
                        <span class="num-col" style="color:var(--text-muted);">${bd?.participantCount > 0 ? `${count} (${pickPct}%)` : "0"}</span>
                      </div>`;
                  })
                  .join("")}
              </div>`;
          } else {
            bodyHtml = renderNumberLine(q, bd);
          }

          return `
            <article class="card">
              <div class="q-head" style="margin-bottom:0.65rem;">
                <div style="display:flex;flex-direction:column;gap:0.32rem;">
                  <div style="display:flex;align-items:center;gap:0.42rem;flex-wrap:wrap;">
                    <span class="q-num">Q${q.sortOrder}</span>
                    <span class="chip chip-indigo">${esc(q.category)}</span>
                    ${statusChip}
                    ${q.lastFetchedAt ? `<span class="field-hint">Synced ${esc(fmtBogota(q.lastFetchedAt))}</span>` : ""}
                  </div>
                  <h3 class="q-title">${esc(q.title)}</h3>
                  <p class="q-prompt">${esc(q.prompt)}</p>
                </div>
                ${q.sourceName && srcHref ? `<a href="${esc(srcHref)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm">${esc(q.sourceName)} ↗</a>` : ""}
              </div>
              ${q.baselineNote ? `<div class="q-baseline" style="margin-bottom:0.65rem;">${esc(q.baselineNote)}</div>` : ""}
              ${bodyHtml}
            </article>`;
        })
        .join("")}
    </div>
  `;

  host.querySelector("#qf-type")?.addEventListener("change", (e) => {
    state.qFilterType = e.target.value;
    renderQuestionsView();
  });
  host.querySelector("#qf-cat")?.addEventListener("change", (e) => {
    state.qFilterCategory = e.target.value;
    renderQuestionsView();
  });
  host.querySelector("#qf-status")?.addEventListener("change", (e) => {
    state.qFilterStatus = e.target.value;
    renderQuestionsView();
  });
  host.querySelectorAll("[data-open-player]").forEach((dot) => {
    dot.addEventListener("click", () => openPlayerScorecard(dot.getAttribute("data-open-player")));
  });
}

// ==================== PLAYER PICKS ====================
function renderPicksView() {
  const host = document.getElementById("view-picks");
  if (!host || !state.data) return;

  const complete = (state.data.entries || []).filter((e) => e.isComplete);
  if (complete.length === 0) {
    host.innerHTML = `
      <div class="card" style="text-align:center;padding:2.5rem 1.5rem;">
        <h2 class="section-title" style="color:var(--gold);">No Complete Ballots Yet</h2>
        <p class="section-sub">Once players submit predictions, browse and compare everyone’s picks here.</p>
      </div>`;
    return;
  }

  if (!state.selectedPlayerId || !complete.some((e) => e.id === state.selectedPlayerId)) {
    state.selectedPlayerId = complete[0].id;
  }

  const activeEntry = complete.find((e) => e.id === state.selectedPlayerId);
  const standing = state.data.standingsProjected.find((r) => r.entryId === activeEntry.id);

  host.innerHTML = `
    <div class="section-head">
      <div>
        <h2 class="section-title">Player Picks</h2>
        <p class="section-sub">Inspect every ballot side-by-side (sealed entries reveal automatically after the Jan 7 lock).</p>
      </div>
      <div style="display:flex;gap:0.45rem;flex-wrap:wrap;">
        ${complete
          .map(
            (e) =>
              `<button type="button" class="btn btn-sm ${e.id === activeEntry.id ? "btn-primary" : ""}" data-pick-player="${esc(e.id)}">${esc(e.playerName)}${e.answersRedacted ? " 🔒" : ""}</button>`
          )
          .join("")}
      </div>
    </div>

    ${activeEntry.answersRedacted ? `
      <div class="card card-gold" style="text-align:center;padding:2.5rem 1.5rem;">
        <h3 style="font-family:var(--font-display);color:var(--gold);margin:0 0 0.45rem;">🔒 ${esc(activeEntry.playerName)}’s Ballot Is Sealed</h3>
        <p class="section-sub">Picks remain hidden until ${esc(fmtBogota(state.data.settings.entryDeadlineIso))}.</p>
      </div>
    ` : `
      <div class="card">
        <div class="section-head" style="margin-bottom:0.85rem;">
          <div>
            <h3 style="margin:0;font-family:var(--font-heading);color:var(--gold);">${esc(activeEntry.playerName)}</h3>
            <p class="field-hint" style="margin:0.2rem 0 0;">Submitted ${esc(fmtBogota(activeEntry.submittedAt))}</p>
          </div>
          ${standing ? `
            <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
              <span class="chip chip-gold mono">Rank #${standing.rank}</span>
              <span class="chip chip-emerald mono">Confirmed: ${fmtPts(standing.confirmedPoints)}</span>
              <span class="chip chip-sky mono">Est: +${fmtPts(standing.estimatedPoints)}</span>
              <span class="chip chip-indigo mono">Projected: ${fmtPts(standing.projectedTotal)}</span>
            </div>` : ""}
        </div>
        <div class="mini-rank-list">
          ${state.data.questions
            .map((q) => {
              const s = standing?.perQuestion[q.id];
              const ans = activeEntry.answers[q.id];
              return `
                <div class="mini-rank-row" style="align-items:flex-start;flex-wrap:wrap;">
                  <div style="flex:1;min-width:220px;">
                    <span class="q-num" style="margin-right:0.4rem;">Q${q.sortOrder}</span>
                    <strong>${esc(q.title)}</strong>
                    <div class="field-hint" style="margin-top:0.2rem;">
                      Pick: <strong style="color:var(--text-primary);">${esc(fmtValue(ans?.value, q))}</strong>
                      ${q.status === "resolved" ? ` • Outcome: <span style="color:var(--emerald);">${esc(fmtValue(q.resolvedValue, q))}</span>` : q.currentValue ? ` • Live: ${esc(fmtValue(q.currentValue, q))}` : ""}
                    </div>
                  </div>
                  <div style="display:flex;align-items:center;gap:0.35rem;flex-wrap:wrap;">
                    ${ans?.confidence ? `<span class="chip chip-indigo mono">C${ans.confidence}</span>` : ""}
                    ${ans?.locked ? `<span class="chip chip-gold">★ 2×</span>` : ""}
                    ${s?.podiumPlace ? `<span class="chip chip-gold">#${s.podiumPlace}</span>` : ""}
                    ${s?.isBullseye ? `<span class="chip chip-emerald">🎯 +5</span>` : ""}
                    <span class="mono" style="min-width:66px;text-align:right;color:${q.status === "resolved" ? "var(--emerald)" : "var(--sky)"};">
                      ${s ? (q.status === "resolved" ? `${fmtPts(s.confirmedPoints)} pts` : `~${fmtPts(s.estimatedPoints)}`) : "—"}
                    </span>
                  </div>
                </div>`;
            })
            .join("")}
        </div>
      </div>
    `}
  `;

  host.querySelectorAll("[data-pick-player]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.selectedPlayerId = btn.getAttribute("data-pick-player");
      renderPicksView();
    });
  });
}

// ==================== LIVE ORACLE FEED ====================
function renderOracleView() {
  const host = document.getElementById("view-oracle");
  if (!host || !state.data) return;

  const { oracleEvents, lastOracleRun } = state.data;

  host.innerHTML = `
    <div class="section-head">
      <div>
        <h2 class="section-title">Live Oracle Feed</h2>
        <p class="section-sub">Automated daily sync at <strong>2:00 AM America/Bogota</strong> across CoinGecko, USGS, Launch Library 2, Polymarket &amp; Kalshi.</p>
      </div>
    </div>

    ${lastOracleRun ? `
      <div class="card card-gold">
        <div class="section-head">
          <div>
            <span class="chip chip-emerald">${esc(lastOracleRun.status.toUpperCase())}</span>
            <h3 style="margin:0.45rem 0 0.2rem;font-family:var(--font-heading);">Latest Automated Check</h3>
            <p class="section-sub">${esc(lastOracleRun.summary || "Completed")}</p>
          </div>
          <span class="mono field-hint">${esc(fmtBogota(lastOracleRun.finished_at || lastOracleRun.started_at))}</span>
        </div>
      </div>` : ""}

    <div class="feed-list">
      ${(oracleEvents || []).length === 0 ? `<div class="card"><p class="section-sub">No Oracle events logged yet.</p></div>` : ""}
      ${(oracleEvents || [])
        .map((ev) => {
          const href = safeUrl(ev.source_url);
          const chipCls = ev.event_type === "resolved" ? "chip-emerald" : ev.event_type === "alert" ? "chip-gold" : "chip-indigo";
          return `
            <article class="feed-item ${esc(ev.event_type)}">
              <div class="feed-meta">
                <span class="chip ${chipCls}">${esc(ev.event_type.toUpperCase())}</span>
                <span class="mono">${esc(fmtBogota(ev.created_at))}</span>
              </div>
              <strong style="color:var(--text-primary);font-size:0.98rem;">${esc(ev.headline)}</strong>
              <p style="margin:0;color:var(--text-secondary);font-size:0.88rem;">${esc(ev.message)}</p>
              ${href ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer" style="font-size:0.8rem;margin-top:0.2rem;">Verify source ↗</a>` : ""}
            </article>`;
        })
        .join("")}
    </div>
  `;
}

// ==================== RULES ====================
function renderRulesView() {
  const host = document.getElementById("view-rules");
  if (!host || !state.data) return;
  const { settings, summary } = state.data;

  host.innerHTML = `
    <div class="hero-banner">
      <div>
        <h2>How Crystal Ball ${settings.season} Works</h2>
        <p>Submit ${summary.totalQuestions} predictions before <strong>${esc(fmtBogota(settings.entryDeadlineIso))}</strong>. Two simple scoring pools + 3 Double-Down locks keep the standings alive all year long.</p>
      </div>
    </div>

    <div class="rules-grid">
      <section class="card">
        <h3 class="q-title" style="color:var(--gold);margin-bottom:0.5rem;">1. Ranked Podium Pool (Numeric &amp; Date)</h3>
        <p class="q-prompt">Questions 1–${summary.rankedCount} ask for a specific number or calendar date. Closest absolute distance to the final answer wins:</p>
        <ul style="color:var(--text-secondary);padding-left:1.25rem;font-size:0.9rem;">
          <li><strong>1st Closest:</strong> 15 pts</li>
          <li><strong>2nd Closest:</strong> 10 pts</li>
          <li><strong>3rd Closest:</strong> 5 pts</li>
          <li><strong>Ties:</strong> Share the full points for that rank (e.g., two tied for 1st both earn 15, next place is 3rd and earns 5).</li>
          <li><strong>Bullseye Bonus (+5 pts flat):</strong> Earned if within tolerance (±1% on large numerics, ±1 day on dates, or exact/±1 on counts).</li>
        </ul>
      </section>

      <section class="card">
        <h3 class="q-title" style="color:var(--indigo);margin-bottom:0.5rem;">2. Confidence Pool (Yes/No &amp; Multiple Choice)</h3>
        <p class="q-prompt">Questions ${summary.rankedCount + 1}–${summary.totalQuestions} are categorical. Rank your certainty by assigning each whole number from <strong>1 to ${summary.categoricalCount}</strong> exactly once:</p>
        <ul style="color:var(--text-secondary);padding-left:1.25rem;font-size:0.9rem;">
          <li>Put <strong>10</strong> on the outcome you feel most certain about, down to <strong>1</strong> on your wildest guess.</li>
          <li>If right, earn your confidence weight. If wrong, earn 0.</li>
        </ul>
      </section>

      <section class="card">
        <h3 class="q-title" style="color:var(--gold);margin-bottom:0.5rem;">3. ${settings.locksPerPlayer} Double-Down Locks (2×)</h3>
        <p class="q-prompt">Pick up to <strong>${settings.locksPerPlayer} questions</strong> anywhere on your ballot as your Double-Down locks:</p>
        <ul style="color:var(--text-secondary);padding-left:1.25rem;font-size:0.9rem;">
          <li>Pure upside: earned base or podium points are <strong>doubled (2×)</strong>.</li>
          <li>Zero penalty if you miss.</li>
          <li>Bullseye (+5) stays a flat +5 bonus on top (never doubled).</li>
        </ul>
      </section>

      <section class="card">
        <h3 class="q-title" style="color:var(--sky);margin-bottom:0.5rem;">4. Live Projected Leaderboard</h3>
        <p class="q-prompt">See who’s winning in real time before December 31:</p>
        <ul style="color:var(--text-secondary);padding-left:1.25rem;font-size:0.9rem;">
          <li><strong>Numeric &amp; Date:</strong> Ranked against today’s live value (e.g., in June when Bitcoin is $100K, players closest to $100K hold the projected 15/10/5 pts!).</li>
          <li><strong>Yes/No &amp; MC:</strong> Expected Value = <em>Market Odds × Confidence × Lock</em>. Example: 66% Yes × 10 confidence = <strong>6.6 est. pts</strong>.</li>
          <li>Switch to <strong>Confirmed Only</strong> anytime to see locked-in official scores.</li>
        </ul>
      </section>
    </div>

    <section class="card">
      <h3 class="q-title" style="margin-bottom:0.45rem;">Drafts, Secret Ballots &amp; Deadline</h3>
      <p class="q-prompt">Save an incomplete ballot anytime and grab your 6-character resume code. Optionally set a password to lock edits, and check <strong>Keep my picks secret</strong> to hide your answers from the public until <strong>${esc(fmtBogota(settings.entryDeadlineIso))}</strong>.</p>
    </section>
  `;
}

// ==================== COMMISSIONER ADMIN PANEL ====================
async function renderAdminView() {
  const host = document.getElementById("view-admin");
  if (!host) return;

  if (!state.adminAuth) {
    host.innerHTML = `
      <div class="card card-gold" style="max-width:460px;margin:1.5rem auto;">
        <h2 class="section-title" style="color:var(--gold);margin-bottom:0.3rem;">Commissioner Login</h2>
        <p class="section-sub" style="margin-bottom:1.1rem;">Manage questions, live Oracle refreshes, resolutions, and entries.</p>
        <form id="admin-login-form" style="display:flex;flex-direction:column;gap:0.85rem;">
          <div class="field">
            <label for="admin-pw">Admin Password</label>
            <div class="password-wrap">
              <input type="password" id="admin-pw" autocomplete="current-password" required />
              <button type="button" class="password-toggle" data-toggle-pw="admin-pw" aria-pressed="false">Show</button>
            </div>
          </div>
          <div id="admin-login-err" class="banner-error" hidden></div>
          <button type="submit" class="btn btn-primary">Sign In</button>
        </form>
      </div>`;
    bindPasswordToggles(host);
    host.querySelector("#admin-login-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const errBox = host.querySelector("#admin-login-err");
      errBox.hidden = true;
      try {
        await apiFetch("/api/admin/login", {
          method: "POST",
          body: JSON.stringify({ password: host.querySelector("#admin-pw").value }),
        });
        state.adminAuth = true;
        state.adminData = await apiFetch(`/api/admin/season/${state.activeSeason}`);
        toast("Admin authenticated.", "success");
        renderAdminView();
      } catch (err) {
        errBox.textContent = err.message;
        errBox.hidden = false;
      }
    });
    return;
  }

  if (!state.adminData) {
    state.adminData = await apiFetch(`/api/admin/season/${state.activeSeason}`).catch(() => null);
  }
  const ad = state.adminData;
  if (!ad) {
    host.innerHTML = `<div class="banner-error">Unable to load admin data.</div>`;
    return;
  }

  host.innerHTML = `
    <div class="section-head">
      <div>
        <h2 class="section-title" style="color:var(--gold);">Commissioner Admin — ${ad.settings.season}</h2>
        <p class="section-sub">Edit or swap any question before the deadline, trigger live refreshes, and resolve outcomes.</p>
      </div>
      <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
        <a class="btn btn-sm" href="/api/admin/export/${ad.settings.season}" download>Export JSON</a>
        <button type="button" class="btn btn-sm btn-danger" id="admin-logout-btn">Sign Out</button>
      </div>
    </div>

    <div class="admin-tabs">
      <button type="button" class="btn btn-sm ${state.adminSubTab === "oracle" ? "btn-primary" : ""}" data-atab="oracle">Oracle &amp; Alerts</button>
      <button type="button" class="btn btn-sm ${state.adminSubTab === "questions" ? "btn-primary" : ""}" data-atab="questions">Questions (${ad.questions.length})</button>
      <button type="button" class="btn btn-sm ${state.adminSubTab === "entries" ? "btn-primary" : ""}" data-atab="entries">Entries (${ad.entries.length})</button>
      <button type="button" class="btn btn-sm ${state.adminSubTab === "settings" ? "btn-primary" : ""}" data-atab="settings">Season Settings</button>
    </div>

    <div id="admin-subtab-body"></div>
  `;

  host.querySelector("#admin-logout-btn")?.addEventListener("click", async () => {
    await apiFetch("/api/admin/logout", { method: "POST" });
    state.adminAuth = false;
    state.adminData = null;
    renderAdminView();
  });

  host.querySelectorAll("[data-atab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.adminSubTab = btn.getAttribute("data-atab");
      renderAdminView();
    });
  });

  const body = host.querySelector("#admin-subtab-body");

  if (state.adminSubTab === "oracle") {
    body.innerHTML = `
      <div class="card card-gold">
        <div class="section-head">
          <div>
            <h3 class="q-title">Automated Live Oracle</h3>
            <p class="section-sub">Daily cron runs automatically at <strong>2:00 AM America/Bogota (0 7 * * * UTC)</strong>. Trigger an instant pull below.</p>
          </div>
          <button type="button" class="btn btn-primary" id="admin-refresh-now">Refresh Live Data Now</button>
        </div>
        ${state.lastOracleResult ? `
          <div style="margin-top:0.9rem;">
            <p><strong>${esc(state.lastOracleResult.summary)}</strong></p>
            <div class="mini-rank-list">
              ${state.lastOracleResult.details.map((d) => `
                <div class="mini-rank-row">
                  <span>${esc(d.title)} <span class="chip">${esc(d.sourceType)}</span></span>
                  <span class="chip ${d.status === "updated" ? "chip-emerald" : d.status === "error" ? "chip-rose" : ""}">${esc(d.status)}${d.value ? `: ${esc(d.value)}` : ""}${d.message ? ` — ${esc(d.message)}` : ""}</span>
                </div>`).join("")}
            </div>
          </div>` : ""}
      </div>

      <div class="card">
        <h3 class="q-title" style="margin-bottom:0.75rem;">Publish Custom Ticker Alert</h3>
        <form id="admin-alert-form" style="display:flex;flex-direction:column;gap:0.75rem;">
          <div class="form-grid">
            <div class="field">
              <label for="al-head">Headline</label>
              <input type="text" id="al-head" required placeholder="e.g. Artemis III Launch Window Announced" />
            </div>
            <div class="field">
              <label for="al-url">Source URL (optional)</label>
              <input type="url" id="al-url" placeholder="https://…" />
            </div>
          </div>
          <div class="field">
            <label for="al-msg">Message</label>
            <textarea id="al-msg" required placeholder="Details for players…"></textarea>
          </div>
          <div><button type="submit" class="btn btn-indigo btn-sm">Post Alert</button></div>
        </form>
      </div>

      <div class="card">
        <h3 class="q-title" style="margin-bottom:0.65rem;">Recent Oracle Runs</h3>
        <div class="mini-rank-list">
          ${(ad.oracleRuns || []).map((r) => `
            <div class="mini-rank-row">
              <span><strong>${esc(r.trigger_source.toUpperCase())}</strong> • ${esc(r.summary || r.status)}</span>
              <span class="mono field-hint">${esc(fmtBogota(r.finished_at || r.started_at))}</span>
            </div>`).join("") || `<p class="field-hint">No runs yet.</p>`}
        </div>
      </div>
    `;

    body.querySelector("#admin-refresh-now")?.addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = "Refreshing…";
      try {
        const resp = await apiFetch("/api/admin/oracle/refresh", {
          method: "POST",
          body: JSON.stringify({ season: state.activeSeason }),
        });
        state.lastOracleResult = resp.result;
        toast(resp.result.summary, resp.result.errorCount > 0 ? "info" : "success");
        await loadSeason(state.activeSeason);
      } catch (err) {
        toast(err.message, "error");
      } finally {
        btn.disabled = false;
        btn.textContent = "Refresh Live Data Now";
      }
    });

    body.querySelector("#admin-alert-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await apiFetch("/api/admin/oracle/event", {
          method: "POST",
          body: JSON.stringify({
            season: state.activeSeason,
            headline: body.querySelector("#al-head").value.trim(),
            message: body.querySelector("#al-msg").value.trim(),
            sourceUrl: body.querySelector("#al-url").value.trim(),
          }),
        });
        toast("Alert published!", "success");
        await loadSeason(state.activeSeason);
      } catch (err) {
        toast(err.message, "error");
      }
    });
  } else if (state.adminSubTab === "questions") {
    body.innerHTML = `
      <div style="display:flex;justify-content:flex-end;margin-bottom:0.75rem;">
        <button type="button" class="btn btn-primary btn-sm" id="admin-add-q">+ Add Question</button>
      </div>
      <div class="question-list">
        ${ad.questions
          .map(
            (q) => `
          <div class="admin-q-row">
            <div style="flex:1;min-width:220px;">
              <div style="display:flex;gap:0.4rem;align-items:center;flex-wrap:wrap;margin-bottom:0.2rem;">
                <span class="q-num">Q${q.sortOrder}</span>
                <span class="chip">${esc(q.questionType)}</span>
                <span class="chip chip-indigo">${esc(q.sourceType)}</span>
                ${q.status === "resolved" ? `<span class="chip chip-emerald">Resolved: ${esc(q.resolvedValue)}</span>` : q.status === "void" ? `<span class="chip chip-rose">Void</span>` : `<span class="chip chip-sky">${q.currentValue ? `Live: ${esc(q.currentValue)}` : q.liveProbs ? "Live EV" : "Open"}</span>`}
                ${q.manualOverride ? `<span class="chip chip-gold">Manual Lock</span>` : ""}
              </div>
              <strong>${esc(q.title)}</strong>
            </div>
            <div style="display:flex;gap:0.4rem;flex-wrap:wrap;">
              <button type="button" class="btn btn-sm" data-edit-q="${esc(q.id)}">Edit</button>
              <button type="button" class="btn btn-sm btn-indigo" data-resolve-q="${esc(q.id)}">${q.status === "resolved" ? "Reopen / Update" : "Resolve"}</button>
              <button type="button" class="btn btn-sm btn-danger" data-del-q="${esc(q.id)}">Delete</button>
            </div>
          </div>`
          )
          .join("")}
      </div>
    `;

    body.querySelector("#admin-add-q")?.addEventListener("click", () => openQuestionEditorDialog(null));
    body.querySelectorAll("[data-edit-q]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const q = ad.questions.find((x) => x.id === btn.getAttribute("data-edit-q"));
        if (q) openQuestionEditorDialog(q);
      });
    });
    body.querySelectorAll("[data-resolve-q]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const q = ad.questions.find((x) => x.id === btn.getAttribute("data-resolve-q"));
        if (q) openResolveDialog(q);
      });
    });
    body.querySelectorAll("[data-del-q]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const qId = btn.getAttribute("data-del-q");
        openDialog({
          title: "Delete Question?",
          bodyHtml: `<p>Are you sure you want to remove <strong>${esc(qId)}</strong>? Player answers referencing it will stop counting.</p>`,
          footerHtml: `
            <button type="button" class="btn btn-sm" id="dlg-del-cancel" autofocus>Cancel</button>
            <button type="button" class="btn btn-sm btn-danger" id="dlg-del-confirm">Delete</button>
          `,
          onMount: (dlg) => {
            dlg.querySelector("#dlg-del-cancel")?.addEventListener("click", () => dlg.close());
            dlg.querySelector("#dlg-del-confirm")?.addEventListener("click", async () => {
              await apiFetch(`/api/admin/questions/${encodeURIComponent(qId)}`, { method: "DELETE" });
              dlg.close();
              toast("Question deleted.", "success");
              await loadSeason(state.activeSeason);
            });
          },
        });
      });
    });
  } else if (state.adminSubTab === "entries") {
    body.innerHTML = `
      <div class="question-list">
        ${ad.entries
          .map(
            (e) => `
          <div class="admin-q-row">
            <div style="flex:1;min-width:220px;">
              <div style="display:flex;gap:0.4rem;align-items:center;flex-wrap:wrap;">
                <strong>${esc(e.playerName)}</strong>
                <span class="chip ${e.isComplete ? "chip-emerald" : ""}">${e.isComplete ? "Complete" : "Draft"}</span>
                ${e.isSecret ? `<span class="chip chip-indigo">Secret</span>` : ""}
                ${e.hasPassword ? `<span class="chip chip-gold">PW Set</span>` : ""}
                <span class="chip mono">Code: ${esc(e.resumeCode || "—")}</span>
              </div>
              <div class="field-hint">${esc(fmtBogota(e.updatedAt))} • ${Object.keys(e.answers || {}).length} answers recorded</div>
            </div>
            <div style="display:flex;gap:0.4rem;">
              <button type="button" class="btn btn-sm btn-danger" data-del-entry="${esc(e.id)}" data-del-name="${esc(e.playerName)}">Delete</button>
            </div>
          </div>`
          )
          .join("") || `<div class="card"><p class="section-sub">No entries submitted yet.</p></div>`}
      </div>
    `;
    body.querySelectorAll("[data-del-entry]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.getAttribute("data-del-entry");
        const nm = btn.getAttribute("data-del-name");
        openDialog({
          title: `Delete Entry: ${nm}?`,
          bodyHtml: `<p>This permanently deletes ${esc(nm)}’s ballot from D1.</p>`,
          footerHtml: `
            <button type="button" class="btn btn-sm" id="dlg-e-cancel" autofocus>Cancel</button>
            <button type="button" class="btn btn-sm btn-danger" id="dlg-e-del">Delete Entry</button>
          `,
          onMount: (dlg) => {
            dlg.querySelector("#dlg-e-cancel")?.addEventListener("click", () => dlg.close());
            dlg.querySelector("#dlg-e-del")?.addEventListener("click", async () => {
              await apiFetch(`/api/admin/entries/${encodeURIComponent(id)}`, { method: "DELETE" });
              dlg.close();
              toast(`Deleted ${nm}.`, "success");
              await loadSeason(state.activeSeason);
            });
          },
        });
      });
    });
  } else if (state.adminSubTab === "settings") {
    body.innerHTML = `
      <div class="card">
        <form id="admin-settings-form" style="display:flex;flex-direction:column;gap:0.9rem;">
          <div class="form-grid">
            <div class="field">
              <label for="st-title">Season Title</label>
              <input type="text" id="st-title" value="${esc(ad.settings.title)}" required />
            </div>
            <div class="field">
              <label for="st-subtitle">Subtitle</label>
              <input type="text" id="st-subtitle" value="${esc(ad.settings.subtitle)}" />
            </div>
            <div class="field">
              <label for="st-status">Season Status</label>
              <select id="st-status">
                <option value="open" ${ad.settings.status === "open" ? "selected" : ""}>open</option>
                <option value="in_progress" ${ad.settings.status === "in_progress" ? "selected" : ""}>in_progress</option>
                <option value="finalized" ${ad.settings.status === "finalized" ? "selected" : ""}>finalized</option>
              </select>
            </div>
            <div class="field">
              <label for="st-deadline">Entry Deadline (ISO-8601)</label>
              <input type="text" id="st-deadline" value="${esc(ad.settings.entryDeadlineIso)}" required />
            </div>
            <div class="field">
              <label for="st-locks">Double-Down Locks per Player</label>
              <input type="number" id="st-locks" min="0" max="10" value="${ad.settings.locksPerPlayer}" />
            </div>
          </div>
          <label class="checkbox-row" for="st-locked">
            <input type="checkbox" id="st-locked" ${ad.rawEntriesLockedFlag ? "checked" : ""} />
            <span><strong>Manually Lock Entries &amp; Reveal All Secret Ballots</strong></span>
          </label>
          <div><button type="submit" class="btn btn-primary">Save Settings</button></div>
        </form>
      </div>
    `;

    body.querySelector("#admin-settings-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await apiFetch("/api/admin/settings", {
          method: "PATCH",
          body: JSON.stringify({
            season: state.activeSeason,
            title: body.querySelector("#st-title").value.trim(),
            subtitle: body.querySelector("#st-subtitle").value.trim(),
            status: body.querySelector("#st-status").value,
            entryDeadlineIso: body.querySelector("#st-deadline").value.trim(),
            locksPerPlayer: Number(body.querySelector("#st-locks").value),
            entriesLocked: body.querySelector("#st-locked").checked,
          }),
        });
        toast("Season settings saved.", "success");
        await loadSeason(state.activeSeason);
      } catch (err) {
        toast(err.message, "error");
      }
    });
  }
}

function openQuestionEditorDialog(q) {
  const isNew = !q;
  openDialog({
    title: isNew ? "Add New Question" : `Edit Q${q.sortOrder}: ${q.title}`,
    bodyHtml: `
      <form id="q-edit-form" style="display:flex;flex-direction:column;gap:0.75rem;">
        <div class="form-grid">
          <div class="field">
            <label for="qe-order">Order #</label>
            <input type="number" id="qe-order" value="${q?.sortOrder ?? 21}" />
          </div>
          <div class="field">
            <label for="qe-type">Type</label>
            <select id="qe-type">
              ${["numeric", "date", "multiple_choice", "yes_no"].map((t) => `<option value="${t}" ${q?.questionType === t ? "selected" : ""}>${t}</option>`).join("")}
            </select>
          </div>
          <div class="field">
            <label for="qe-cat">Category</label>
            <input type="text" id="qe-cat" value="${esc(q?.category ?? "Wildcards")}" />
          </div>
          <div class="field">
            <label for="qe-src">Oracle Source Type</label>
            <select id="qe-src">
              ${["manual", "coingecko_btc", "coingecko_gold", "usgs_m7", "spacex_launches", "artemis3_date", "polymarket_event", "kalshi_market", "kalshi_event"].map((s) => `<option value="${s}" ${q?.sourceType === s ? "selected" : ""}>${s}</option>`).join("")}
            </select>
          </div>
        </div>
        <div class="field"><label for="qe-title">Title</label><input type="text" id="qe-title" value="${esc(q?.title ?? "")}" required /></div>
        <div class="field"><label for="qe-prompt">Prompt</label><textarea id="qe-prompt" required>${esc(q?.prompt ?? "")}</textarea></div>
        <div class="field"><label for="qe-opts">Options (comma-separated, for multiple_choice)</label><input type="text" id="qe-opts" value="${esc((q?.options || []).join(", "))}" /></div>
        <div class="form-grid">
          <div class="field"><label for="qe-cur">Live Current Value (or Leaning)</label><input type="text" id="qe-cur" value="${esc(q?.currentValue ?? "")}" /></div>
          <div class="field"><label for="qe-bmode">Bullseye Mode</label><select id="qe-bmode">${["none", "percent", "abs"].map((m) => `<option value="${m}" ${q?.bullseyeMode === m ? "selected" : ""}>${m}</option>`).join("")}</select></div>
          <div class="field"><label for="qe-btol">Bullseye Tolerance</label><input type="number" step="any" id="qe-btol" value="${q?.bullseyeTolerance ?? 0}" /></div>
          <div class="field"><label for="qe-cfg">Source Config JSON (slug / ticker)</label><input type="text" id="qe-cfg" value="${esc(q?.sourceConfig ? JSON.stringify(q.sourceConfig) : "")}" placeholder='{"slug":"..."}' /></div>
        </div>
        <div class="field"><label for="qe-probs">Manual Live Odds JSON (optional)</label><textarea id="qe-probs" placeholder='{"Yes":0.6,"No":0.4}'>${esc(q?.liveProbs ? JSON.stringify(q.liveProbs) : "")}</textarea></div>
        <div class="field"><label for="qe-base">Baseline Note</label><input type="text" id="qe-base" value="${esc(q?.baselineNote ?? "")}" /></div>
        <div class="field"><label for="qe-crit">Resolution Criteria</label><textarea id="qe-crit">${esc(q?.resolutionCriteria ?? "")}</textarea></div>
        <label class="checkbox-row" for="qe-ov">
          <input type="checkbox" id="qe-ov" ${q?.manualOverride ? "checked" : ""} />
          <span><strong>Manual Override</strong> (prevent daily Oracle from overwriting current value / odds)</span>
        </label>
        <div id="qe-err" class="banner-error" hidden></div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn btn-sm" id="qe-cancel">Cancel</button>
      <button type="button" class="btn btn-primary btn-sm" id="qe-save">${isNew ? "Create" : "Save Changes"}</button>
    `,
    onMount: (dlg, body, footer) => {
      footer.querySelector("#qe-cancel")?.addEventListener("click", () => dlg.close());
      footer.querySelector("#qe-save")?.addEventListener("click", async () => {
        const errBox = body.querySelector("#qe-err");
        errBox.hidden = true;
        try {
          const cfgRaw = body.querySelector("#qe-cfg").value.trim();
          const probsRaw = body.querySelector("#qe-probs").value.trim();
          const payload = {
            season: state.activeSeason,
            sortOrder: Number(body.querySelector("#qe-order").value),
            questionType: body.querySelector("#qe-type").value,
            category: body.querySelector("#qe-cat").value.trim(),
            sourceType: body.querySelector("#qe-src").value,
            title: body.querySelector("#qe-title").value.trim(),
            prompt: body.querySelector("#qe-prompt").value.trim(),
            options: body.querySelector("#qe-opts").value.split(",").map((s) => s.trim()).filter(Boolean),
            currentValue: body.querySelector("#qe-cur").value.trim() || null,
            bullseyeMode: body.querySelector("#qe-bmode").value,
            bullseyeTolerance: Number(body.querySelector("#qe-btol").value),
            sourceConfig: cfgRaw ? JSON.parse(cfgRaw) : null,
            liveProbs: probsRaw ? JSON.parse(probsRaw) : null,
            baselineNote: body.querySelector("#qe-base").value.trim() || null,
            resolutionCriteria: body.querySelector("#qe-crit").value.trim() || null,
            manualOverride: body.querySelector("#qe-ov").checked,
          };
          if (isNew) {
            await apiFetch("/api/admin/questions", { method: "POST", body: JSON.stringify(payload) });
          } else {
            await apiFetch(`/api/admin/questions/${encodeURIComponent(q.id)}`, { method: "PUT", body: JSON.stringify(payload) });
          }
          dlg.close();
          toast(isNew ? "Question added!" : "Question updated!", "success");
          await loadSeason(state.activeSeason);
        } catch (err) {
          errBox.textContent = err.message;
          errBox.hidden = false;
        }
      });
    },
  });
}

function openResolveDialog(q) {
  openDialog({
    title: `Resolve Q${q.sortOrder}: ${q.title}`,
    bodyHtml: `
      <div class="field">
        <label for="rz-status">Status</label>
        <select id="rz-status">
          <option value="resolved" ${q.status === "resolved" ? "selected" : ""}>resolved (official outcome)</option>
          <option value="open" ${q.status === "open" ? "selected" : ""}>open (reopen question)</option>
          <option value="void" ${q.status === "void" ? "selected" : ""}>void (0 pts for all)</option>
        </select>
      </div>
      <div class="field">
        <label for="rz-val">Official Outcome</label>
        ${isCategorical(q)
          ? `<select id="rz-val"><option value="">Select outcome…</option>${q.options.map((o) => `<option value="${esc(o)}" ${q.resolvedValue === o ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>`
          : `<input type="${q.questionType === "date" ? "date" : "number"}" step="any" id="rz-val" value="${esc(q.resolvedValue ?? q.currentValue ?? "")}" />`}
      </div>
      <div id="rz-err" class="banner-error" hidden></div>
    `,
    footerHtml: `
      <button type="button" class="btn btn-sm" id="rz-cancel">Cancel</button>
      <button type="button" class="btn btn-primary btn-sm" id="rz-save">Save Outcome</button>
    `,
    onMount: (dlg, body, footer) => {
      footer.querySelector("#rz-cancel")?.addEventListener("click", () => dlg.close());
      footer.querySelector("#rz-save")?.addEventListener("click", async () => {
        const errBox = body.querySelector("#rz-err");
        errBox.hidden = true;
        const status = body.querySelector("#rz-status").value;
        const val = body.querySelector("#rz-val").value.trim();
        if (status === "resolved" && !val) {
          errBox.textContent = "Please provide the official outcome.";
          errBox.hidden = false;
          return;
        }
        try {
          await apiFetch(`/api/admin/questions/${encodeURIComponent(q.id)}`, {
            method: "PUT",
            body: JSON.stringify({ status, resolvedValue: status === "resolved" ? val : null }),
          });
          dlg.close();
          toast(status === "resolved" ? `Resolved Q${q.sortOrder}!` : `Updated Q${q.sortOrder} status.`, "success");
          await loadSeason(state.activeSeason);
        } catch (err) {
          errBox.textContent = err.message;
          errBox.hidden = false;
        }
      });
    },
  });
}

init();
