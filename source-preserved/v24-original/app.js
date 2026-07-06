(() => {
  "use strict";

  const ITEMS = [
    { id: "chick", name: "كتكوت", multiplier: 45, weight: 10, category: "meat" },
    { id: "tomato", name: "طماطم", multiplier: 5, weight: 90, category: "vegetable" },
    { id: "cow", name: "بقرة", multiplier: 15, weight: 30, category: "meat" },
    { id: "pepper", name: "فلفل", multiplier: 5, weight: 90, category: "vegetable" },
    { id: "fish", name: "سمكة", multiplier: 25, weight: 18, category: "meat" },
    { id: "carrot", name: "جزر", multiplier: 5, weight: 90, category: "vegetable" },
    { id: "shrimp", name: "جمبري", multiplier: 10, weight: 45, category: "meat" },
    { id: "corn", name: "ذرة", multiplier: 5, weight: 90, category: "vegetable" }
  ];

  const SPECIALS = {
    pizza: { id: "pizza", name: "البيتزا", category: "meat", description: "فئة اللحوم" },
    salad: { id: "salad", name: "السلطة", category: "vegetable", description: "فئة الخضار" }
  };

  const VISUAL_OUTCOMES = ITEMS.map((item) => item.id);
  const BET_MS = 13_000;
  const SHOW_MS = 5_000;
  const RESULT_MS = 3_000;
  const WINNER_LOCK_MS = 0;
  const CYCLE_MS = BET_MS + SHOW_MS + RESULT_MS;
  const BET_CLICK_COOLDOWN_MS = 0;
  const AUTO_ROUNDS_MAX = 9999;
  const DAILY_GRANT = 1_000_000;
  const HISTORY_LIMIT = 5000;
  const MAX_BET_ITEMS = 6;
  const STORE_KEY = "greedycat-pwa-v18";
  const COUPON_PENDING_KEY = "greedycat-coupon-pending-v23";
  const LEGACY_KEYS = ["greedycat-pwa-v17", "greedycat-fixed-v16", "greedycat-fixed-v11"];
  const GRANT_LOCK_PREFIX = "greedycat-daily-grant-v18:";

  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];

  const app = $("#app");
  const timer = $("#timer");
  const phaseLabel = $("#phaseLabel");
  const roundInput = $("#roundInput");
  const todayProfit = $("#todayProfit");
  const balanceValue = $("#balanceValue");
  const balanceBox = $("#balanceBox");
  const historyCount = $("#historyCount");
  const resultStrip = $("#resultStrip");
  const selectorArm = $("#selectorArm");
  const dailyCoinsButton = $("#dailyCoinsButton");
  const installAppButton = $("#installAppButton");
  const autoToggle = $("#autoToggle");
  const autoSettingsButton = $("#autoSettingsButton");
  const autoDialog = $("#autoDialog");
  const autoBetPreview = $("#autoBetPreview");
  const autoStartStop = $("#autoStartStop");
  const autoRoundsValue = $("#autoRoundsValue");
  const autoRoundsPlus = $("#autoRoundsPlus");
  const autoRoundsMinus = $("#autoRoundsMinus");
  const autoRoundPresetButtons = $$(`[data-auto-rounds]`);
  const repeatAutoBetButton = $("#repeatAutoBetButton");
  const historyPage = $("#historyPage");
  const historyDate = $("#historyDate");
  const historyList = $("#historyList");
  const historyDetailDialog = $("#historyDetailDialog");
  const detailRoundTitle = $("#detailRoundTitle");
  const detailSummaryPanel = $("#detailSummaryPanel");
  const detailBetsPanel = $("#detailBetsPanel");
  const resultPopup = $("#resultPopup");
  const resultPopupImage = $("#resultPopupImage");
  const resultPopupRound = $("#resultPopupRound");
  const resultPopupBet = $("#resultPopupBet");
  const resultPopupWin = $("#resultPopupWin");
  const resultPopupCountdown = $("#resultPopupCountdown");
  const dailyCoinsDialog = $("#dailyCoinsDialog");
  const closeDailyCoinsDialog = $("#closeDailyCoinsDialog");
  const dailyRewardCountdown = $("#dailyRewardCountdown");
  const openCouponDialogButton = $("#openCouponDialogButton");
  const couponDialog = $("#couponDialog");
  const closeCouponDialog = $("#closeCouponDialog");
  const couponCodeForm = $("#couponCodeForm");
  const couponCodeInput = $("#couponCodeInput");
  const validateCouponButton = $("#validateCouponButton");
  const couponStatus = $("#couponStatus");
  const betLimitBanner = $("#betLimitBanner");
  const toast = $("#toast");
  const pods = $$(".pod");
  const chips = $$(".chip");
  const specialBadges = $$(".special-badge");

  const memoryStorage = new Map();

  function storageGet(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (error) {
      return memoryStorage.has(key) ? memoryStorage.get(key) : null;
    }
  }

  function storageSet(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch (error) {
      memoryStorage.set(key, String(value));
    }
  }

  let state = loadState();
  let selectedChip = 30_000;
  let controlsLocked = false;
  let lastBetAt = 0;
  let betCooldownTimer = 0;
  let betRenderFrame = 0;
  let pendingSaveTimer = 0;
  let toastTimer = 0;
  let betLimitBannerTimer = 0;
  let activeCouponCode = "";
  let activeCouponId = "";
  let couponRequestBusy = false;
  let deferredInstallPrompt = null;
  let lastCycle = -1;
  let lastPhase = "";
  let lastDayRendered = "";

  normalizeState(false);
  const grantedOnStart = ensureDailyGrant(Date.now());
  selectedChip = state.selectedChip;
  setSelectedChip(selectedChip, false);
  historyDate.value = localDayKey();
  reconcile(Date.now());
  renderAll();
  updateDailyRewardCountdown();
  setInterval(updateDailyRewardCountdown, 1000);
  if (grantedOnStart) showToast("تمت إضافة المنحة اليومية: 1,000,000 كوينز");
  requestAnimationFrame(update);
  resumePendingCouponRedemption();

  function localDayKey(timestamp = Date.now()) {
    const date = new Date(timestamp);
    return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
  }

  function makeId() {
    const values = new Uint32Array(2);
    if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(values);
    else {
      values[0] = Math.floor(Math.random() * 0xffffffff);
      values[1] = Math.floor(Math.random() * 0xffffffff);
    }
    return `${Date.now().toString(36)}-${values[0].toString(36)}${values[1].toString(36)}`;
  }

  function randomUnit() {
    if (globalThis.crypto?.getRandomValues) {
      const values = new Uint32Array(1);
      globalThis.crypto.getRandomValues(values);
      return values[0] / 4294967296;
    }
    return Math.random();
  }

  function randomInt(min, max) {
    return Math.floor(randomUnit() * (max - min + 1)) + min;
  }

  function emptyBets() {
    return new Array(ITEMS.length).fill(0);
  }

  function defaultState() {
    return {
      version: 18,
      userId: makeId(),
      anchorMs: Date.now(),
      startRound: 761895,
      timelineId: makeId(),
      reconcileCycle: 0,
      balance: 0,
      selectedChip: 30_000,
      rounds: {},
      history: [],
      dailyStats: {},
      dailySpecials: {},
      specialLastRound: 0,
      grants: { lastDay: "", days: {} },
      couponRedemptions: {},
      auto: {
        enabled: false,
        template: emptyBets(),
        timelineId: "",
        startCycle: 0,
        lastAppliedKey: "",
        configuredRounds: 1,
        remainingRounds: 0,
        stopAfterKey: ""
      }
    };
  }

  function loadState() {
    const fallback = defaultState();
    try {
      const current = storageGet(STORE_KEY);
      if (current) return { ...fallback, ...JSON.parse(current) };
      for (const key of LEGACY_KEYS) {
        const raw = storageGet(key);
        if (!raw) continue;
        const legacy = JSON.parse(raw);
        return {
          ...fallback,
          ...legacy,
          version: 18,
          userId: legacy.userId || fallback.userId,
          dailySpecials: legacy.dailySpecials || {},
          grants: legacy.grants || { lastDay: "", days: {} },
          auto: { ...fallback.auto, ...(legacy.auto || {}) }
        };
      }
    } catch (error) {
      console.warn("تعذر قراءة البيانات المحفوظة", error);
    }
    return fallback;
  }

  function normalizeBets(values) {
    return emptyBets().map((_, index) => Math.max(0, Math.floor(Number(values?.[index]) || 0)));
  }

  function limitBetItems(values, maximum = MAX_BET_ITEMS) {
    const bets = normalizeBets(values);
    const selected = bets
      .map((amount, index) => ({ amount, index }))
      .filter((entry) => entry.amount > 0);
    if (selected.length <= maximum) return bets;

    // عند ترقية بيانات قديمة من V20 قد يحتوي قالب الرهان السابق على أكثر
    // من ستة عناصر. نحتفظ بأعلى ست قيم فقط، من دون تغيير السجل القديم.
    const allowed = new Set(selected
      .sort((left, right) => right.amount - left.amount || left.index - right.index)
      .slice(0, maximum)
      .map((entry) => entry.index));
    return bets.map((amount, index) => allowed.has(index) ? amount : 0);
  }

  function normalizeHistoryEntry(entry, index = 0) {
    const fallbackIndex = Number.isInteger(entry?.winnerIndex) ? entry.winnerIndex : ITEMS.findIndex((item) => item.id === entry?.id);
    const fallbackItem = ITEMS[fallbackIndex] || ITEMS[0];
    const outcomeId = entry?.outcomeId || entry?.id || fallbackItem.id;
    const outcome = outcomeById(outcomeId) || fallbackItem;
    const bets = normalizeBets(entry?.bets);
    const totalStake = Number.isFinite(Number(entry?.totalStake)) ? Number(entry.totalStake) : bets.reduce((sum, value) => sum + value, 0);
    const payout = Math.max(0, Number(entry?.payout) || 0);
    return {
      key: String(entry?.key || `legacy:${entry?.round || 0}:${index}`),
      round: Math.max(1, Math.floor(Number(entry?.round) || 1)),
      timelineId: String(entry?.timelineId || "legacy"),
      timestamp: Number(entry?.timestamp) || Date.now() - index * CYCLE_MS,
      outcomeId,
      winnerIndex: ITEMS.findIndex((item) => item.id === outcomeId),
      id: outcomeId,
      name: outcome.name,
      multiplier: "multiplier" in outcome ? outcome.multiplier : 1,
      bets,
      totalStake,
      winningStake: Math.max(0, Number(entry?.winningStake) || 0),
      payout,
      status: payout > 0 ? "win" : "loss"
    };
  }

  function normalizeState(save = true) {
    state.version = 18;
    state.userId = String(state.userId || makeId());
    state.anchorMs = Number(state.anchorMs) || Date.now();
    state.startRound = Math.max(1, Math.floor(Number(state.startRound) || 761895));
    state.timelineId = String(state.timelineId || makeId());
    state.reconcileCycle = Math.max(0, Math.floor(Number(state.reconcileCycle) || 0));
    state.balance = Number(state.balance);
    if (!Number.isFinite(state.balance) || state.balance < 0) state.balance = 0;
    state.selectedChip = [500, 3000, 30000, 100000, 200000, 300000].includes(Number(state.selectedChip)) ? Number(state.selectedChip) : 30_000;
    state.rounds = state.rounds && typeof state.rounds === "object" ? state.rounds : {};
    Object.values(state.rounds).forEach((entry) => {
      entry.bets = normalizeBets(entry.bets);
      if (!entry.outcomeId && Number.isInteger(entry.winnerIndex)) entry.outcomeId = ITEMS[entry.winnerIndex]?.id || "";
      entry.autoApplied = Boolean(entry.autoApplied);
      entry.settled = Boolean(entry.settled);
    });
    state.history = Array.isArray(state.history) ? state.history.slice(0, HISTORY_LIMIT).map(normalizeHistoryEntry) : [];
    state.dailyStats = state.dailyStats && typeof state.dailyStats === "object" ? state.dailyStats : {};
    state.dailySpecials = state.dailySpecials && typeof state.dailySpecials === "object" ? state.dailySpecials : {};
    state.specialLastRound = Math.max(0, Math.floor(Number(state.specialLastRound) || 0));
    state.grants = state.grants && typeof state.grants === "object" ? state.grants : {};
    state.grants.lastDay = String(state.grants.lastDay || "");
    state.grants.days = state.grants.days && typeof state.grants.days === "object" ? state.grants.days : {};
    state.couponRedemptions = state.couponRedemptions && typeof state.couponRedemptions === "object" ? state.couponRedemptions : {};
    state.auto = state.auto && typeof state.auto === "object" ? state.auto : {};
    state.auto.enabled = Boolean(state.auto.enabled);
    state.auto.template = limitBetItems(state.auto.template);
    state.auto.timelineId = String(state.auto.timelineId || "");
    state.auto.startCycle = Math.max(0, Math.floor(Number(state.auto.startCycle) || 0));
    state.auto.lastAppliedKey = String(state.auto.lastAppliedKey || "");
    state.auto.configuredRounds = Math.min(AUTO_ROUNDS_MAX, Math.max(1, Math.floor(Number(state.auto.configuredRounds) || 1)));
    const storedRemainingRounds = Number(state.auto.remainingRounds);
    state.auto.remainingRounds = Number.isFinite(storedRemainingRounds)
      ? Math.min(AUTO_ROUNDS_MAX, Math.max(0, Math.floor(storedRemainingRounds)))
      : (state.auto.enabled ? state.auto.configuredRounds : 0);
    state.auto.stopAfterKey = String(state.auto.stopAfterKey || "");
    pruneStoredDays();
    if (save) saveState();
  }

  function saveState() {
    clearTimeout(pendingSaveTimer);
    pendingSaveTimer = 0;
    try {
      storageSet(STORE_KEY, JSON.stringify(state));
    } catch (error) {
      console.warn("تعذر حفظ البيانات", error);
    }
  }

  function scheduleSaveState(delay = 70) {
    clearTimeout(pendingSaveTimer);
    pendingSaveTimer = setTimeout(saveState, delay);
  }

  function flushPendingSave() {
    if (pendingSaveTimer) saveState();
  }

  function ensureDailyGrant(now = Date.now()) {
    const day = localDayKey(now);
    if (state.grants.days[day] || state.grants.lastDay === day) return false;
    const lockKey = `${GRANT_LOCK_PREFIX}${day}`;
    const existingLock = storageGet(lockKey);
    if (existingLock === "done") {
      state.grants.days[day] = true;
      state.grants.lastDay = day;
      saveState();
      return false;
    }

    const marker = `pending:${state.userId}:${makeId()}`;
    storageSet(lockKey, marker);
    if (storageGet(lockKey) !== marker) return false;

    try {
      const latestRaw = storageGet(STORE_KEY);
      if (latestRaw) {
        const latest = JSON.parse(latestRaw);
        if (latest?.version === 18) {
          state = { ...state, ...latest, auto: { ...state.auto, ...(latest.auto || {}) } };
          normalizeState(false);
        }
      }
    } catch (error) {
      console.warn("تعذر مزامنة المنحة اليومية", error);
    }

    if (!state.grants.days[day] && state.grants.lastDay !== day) {
      state.balance += DAILY_GRANT;
      state.grants.days[day] = true;
      state.grants.lastDay = day;
      saveState();
      storageSet(lockKey, "done");
      return true;
    }

    storageSet(lockKey, "done");
    return false;
  }

  function pruneStoredDays() {
    const pruneObject = (object, keep = 45) => {
      Object.keys(object).sort().reverse().slice(keep).forEach((key) => delete object[key]);
    };
    pruneObject(state.dailyStats);
    pruneObject(state.dailySpecials);
    pruneObject(state.grants.days);
  }

  function formatNumber(value, signed = false) {
    const number = Math.round(Number(value) || 0);
    const formatted = Math.abs(number).toLocaleString("en-US");
    if (!signed) return number < 0 ? `-${formatted}` : formatted;
    if (number > 0) return `+${formatted}`;
    if (number < 0) return `-${formatted}`;
    return "0";
  }

  function formatCompact(value) {
    const number = Number(value) || 0;
    if (Math.abs(number) >= 1_000_000) return `${(number / 1_000_000).toFixed(number % 1_000_000 ? 3 : 0)}M`;
    if (Math.abs(number) >= 1_000) return `${(number / 1_000).toFixed(number % 1_000 ? 1 : 0)}k`;
    return formatNumber(number);
  }

  function recordDaily(type, amount, timestamp) {
    if (!amount) return;
    const day = localDayKey(timestamp);
    const stats = state.dailyStats[day] || { stakes: 0, payouts: 0 };
    stats[type] = (Number(stats[type]) || 0) + Number(amount);
    state.dailyStats[day] = stats;
  }

  function dailyNet(day = localDayKey()) {
    const stats = state.dailyStats[day] || { stakes: 0, payouts: 0 };
    return (Number(stats.payouts) || 0) - (Number(stats.stakes) || 0);
  }

  function currentInfo(now = Date.now()) {
    const elapsed = Math.max(0, now - state.anchorMs);
    const cycle = Math.floor(elapsed / CYCLE_MS);
    return {
      now,
      elapsed,
      cycle,
      phaseMs: elapsed % CYCLE_MS,
      round: state.startRound + cycle,
      startMs: state.anchorMs + cycle * CYCLE_MS
    };
  }

  function phaseOf(info) {
    if (info.phaseMs < BET_MS) return "betting";
    if (info.phaseMs < BET_MS + SHOW_MS) return "show";
    return "result";
  }

  function roundKey(round, timelineId = state.timelineId) {
    return `${timelineId}:${round}`;
  }

  function getRound(round, cycle, create = true) {
    const key = roundKey(round);
    let entry = state.rounds[key];
    if (!entry && create) {
      entry = {
        key,
        round,
        cycle,
        timelineId: state.timelineId,
        startMs: state.anchorMs + cycle * CYCLE_MS,
        bets: emptyBets(),
        outcomeId: "",
        winnerIndex: null,
        visualSeed: 0,
        outcomeChosenAt: 0,
        autoApplied: false,
        settled: false
      };
      state.rounds[key] = entry;
    }
    if (entry) {
      entry.bets = normalizeBets(entry.bets);
      entry.startMs = Number(entry.startMs) || state.anchorMs + cycle * CYCLE_MS;
      entry.cycle = Number.isInteger(entry.cycle) ? entry.cycle : cycle;
    }
    return entry;
  }

  function historyEntryByKey(key) {
    return state.history.find((entry) => entry.key === key) || null;
  }

  function outcomeById(id) {
    return ITEMS.find((item) => item.id === id) || SPECIALS[id] || null;
  }

  function outcomeImage(id) {
    return SPECIALS[id] ? `./assets/special-${id}.png` : `./assets/symbol-${id}.png`;
  }

  function outcomeDisplayName(id) {
    const outcome = outcomeById(id);
    if (!outcome) return "";
    return SPECIALS[id] ? `${outcome.name} — ${outcome.description}` : `${outcome.name} ×${outcome.multiplier}`;
  }

  function chooseWeightedItemId() {
    const total = ITEMS.reduce((sum, item) => sum + item.weight, 0);
    let roll = randomUnit() * total;
    for (const item of ITEMS) {
      roll -= item.weight;
      if (roll < 0) return item.id;
    }
    return ITEMS[ITEMS.length - 1].id;
  }

  function getDailySpecialPlan(day, baseRound) {
    let plan = state.dailySpecials[day];
    if (!plan || typeof plan !== "object") {
      const early = randomInt(3, 12);
      const late = randomInt(16, 42);
      const pizzaFirst = randomUnit() < 0.5;
      plan = {
        baseRound,
        pizzaTarget: baseRound + (pizzaFirst ? early : late),
        saladTarget: baseRound + (pizzaFirst ? late : early),
        used: { pizza: false, salad: false }
      };
      state.dailySpecials[day] = plan;
    }
    plan.baseRound = Math.max(1, Math.floor(Number(plan.baseRound) || baseRound));
    plan.pizzaTarget = Math.max(plan.baseRound + 1, Math.floor(Number(plan.pizzaTarget) || plan.baseRound + randomInt(3, 12)));
    plan.saladTarget = Math.max(plan.baseRound + 1, Math.floor(Number(plan.saladTarget) || plan.baseRound + randomInt(16, 42)));
    plan.used = plan.used && typeof plan.used === "object" ? plan.used : { pizza: false, salad: false };
    plan.used.pizza = Boolean(plan.used.pizza);
    plan.used.salad = Boolean(plan.used.salad);
    return plan;
  }

  function ensureOutcome(roundEntry, chosenAt) {
    if (outcomeById(roundEntry.outcomeId)) return false;
    const day = localDayKey(roundEntry.startMs);
    const plan = getDailySpecialPlan(day, roundEntry.round);
    const canUseSpecial = roundEntry.round > state.specialLastRound + 1;
    const due = canUseSpecial
      ? ["pizza", "salad"].filter((id) => !plan.used[id] && roundEntry.round >= plan[`${id}Target`])
      : [];

    let outcomeId = "";
    if (due.length === 1) outcomeId = due[0];
    else if (due.length > 1) {
      const pizzaDue = plan.pizzaTarget;
      const saladDue = plan.saladTarget;
      if (pizzaDue === saladDue) outcomeId = due[Math.floor(randomUnit() * due.length)];
      else outcomeId = pizzaDue < saladDue ? "pizza" : "salad";
    }

    if (outcomeId) {
      plan.used[outcomeId] = true;
      state.specialLastRound = roundEntry.round;
    } else {
      outcomeId = chooseWeightedItemId();
    }

    roundEntry.outcomeId = outcomeId;
    roundEntry.winnerIndex = ITEMS.findIndex((item) => item.id === outcomeId);
    roundEntry.visualSeed = Math.floor(randomUnit() * 0x7fffffff);
    roundEntry.outcomeChosenAt = chosenAt;
    return true;
  }

  function autoEligibleForCycle(cycle) {
    return state.auto.enabled
      && state.auto.remainingRounds > 0
      && state.auto.timelineId === state.timelineId
      && cycle >= state.auto.startCycle;
  }

  function applyAutoToRound(roundEntry, appliedAt) {
    if (!autoEligibleForCycle(roundEntry.cycle) || roundEntry.autoApplied) return false;
    const template = limitBetItems(state.auto.template);
    const selectedAfterMerge = roundEntry.bets.filter((value, index) => value > 0 || template[index] > 0).length;
    if (selectedAfterMerge > MAX_BET_ITEMS) {
      stopAuto(false, `تم إيقاف الرهان التلقائي لأن الحد الأقصى ${MAX_BET_ITEMS} عناصر`);
      showBetLimitBanner();
      return true;
    }
    const total = template.reduce((sum, value) => sum + value, 0);
    if (!total) {
      stopAuto(false, "تم إيقاف الرهان التلقائي لعدم وجود رهان سابق محفوظ");
      return true;
    }
    if (state.balance < total) {
      stopAuto(false, "تم إيقاف الرهان التلقائي لأن الرصيد غير كافٍ");
      flashBalance();
      return true;
    }

    roundEntry.bets = roundEntry.bets.map((value, index) => value + template[index]);
    roundEntry.autoApplied = true;
    state.auto.lastAppliedKey = roundEntry.key;
    state.auto.remainingRounds = Math.max(0, state.auto.remainingRounds - 1);
    if (state.auto.remainingRounds === 0) state.auto.stopAfterKey = roundEntry.key;
    state.balance -= total;
    recordDaily("stakes", total, appliedAt);
    return true;
  }

  function settleRound(roundEntry) {
    const existing = historyEntryByKey(roundEntry.key);
    if (existing) {
      roundEntry.settled = true;
      delete state.rounds[roundEntry.key];
      return existing;
    }

    if (!outcomeById(roundEntry.outcomeId)) ensureOutcome(roundEntry, roundEntry.startMs + BET_MS);
    const outcome = outcomeById(roundEntry.outcomeId) || ITEMS[0];
    const bets = normalizeBets(roundEntry.bets);
    const totalStake = bets.reduce((sum, value) => sum + value, 0);
    let winningStake = 0;
    let payout = 0;

    if (SPECIALS[roundEntry.outcomeId]) {
      winningStake = bets.reduce((sum, value, index) => sum + (ITEMS[index].category === outcome.category ? value : 0), 0);
      payout = bets.reduce((sum, value, index) => {
        if (ITEMS[index].category !== outcome.category) return sum;
        return sum + value * ITEMS[index].multiplier;
      }, 0);
    } else {
      const winnerIndex = ITEMS.findIndex((item) => item.id === roundEntry.outcomeId);
      winningStake = bets[winnerIndex] || 0;
      payout = winningStake * outcome.multiplier;
    }

    const timestamp = roundEntry.startMs + BET_MS + SHOW_MS;

    // "متابعة الجولة السابقة" تعتمد دائمًا على آخر توزيع نهائي مكتمل.
    // إذا عدّل المستخدم رهان الجولة أثناء تشغيل الوضع التلقائي، يصبح هذا
    // التوزيع هو القالب الذي سيعاد في الجولة التالية دون مضاعفة أو تكرار.
    if (state.auto.enabled && bets.some((value) => value > 0)) {
      state.auto.template = limitBetItems(bets);
    }

    const autoFinished = state.auto.enabled && state.auto.stopAfterKey === roundEntry.key;
    if (autoFinished) {
      state.auto.enabled = false;
      state.auto.remainingRounds = 0;
      state.auto.stopAfterKey = "";
      state.auto.lastAppliedKey = "";
    }

    state.balance += payout;
    recordDaily("payouts", payout, timestamp);

    const entry = {
      key: roundEntry.key,
      round: roundEntry.round,
      timelineId: roundEntry.timelineId,
      timestamp,
      outcomeId: roundEntry.outcomeId,
      winnerIndex: ITEMS.findIndex((item) => item.id === roundEntry.outcomeId),
      id: roundEntry.outcomeId,
      name: outcome.name,
      multiplier: "multiplier" in outcome ? outcome.multiplier : 1,
      bets,
      totalStake,
      winningStake,
      payout,
      status: payout > 0 ? "win" : "loss"
    };

    roundEntry.settled = true;
    state.history.unshift(entry);
    state.history = state.history.slice(0, HISTORY_LIMIT);
    delete state.rounds[roundEntry.key];
    if (autoFinished) {
      setTimeout(() => {
        renderAutoControls();
        showToast("اكتمل عدد جولات الرهان التلقائي");
      }, 0);
    }
    return entry;
  }

  function reconcile(now = Date.now()) {
    flushPendingSave();
    const grantAdded = ensureDailyGrant(now);
    const info = currentInfo(now);
    let changed = grantAdded;
    const firstCycle = Math.max(0, state.reconcileCycle);
    const segments = [];
    const gap = info.cycle - firstCycle;

    if (gap <= 900) segments.push([firstCycle, info.cycle]);
    else segments.push([Math.max(firstCycle, info.cycle - 220), info.cycle]);

    const processCycle = (cycle) => {
      const round = state.startRound + cycle;
      const key = roundKey(round);
      if (historyEntryByKey(key)) return;
      const roundEntry = getRound(round, cycle, true);
      const startMs = roundEntry.startMs;
      const isCurrentBetting = cycle === info.cycle && now >= startMs && now < startMs + BET_MS;

      if (isCurrentBetting && autoEligibleForCycle(cycle) && !roundEntry.autoApplied) changed = applyAutoToRound(roundEntry, startMs) || changed;
      if (now >= startMs + BET_MS) changed = ensureOutcome(roundEntry, startMs + BET_MS) || changed;
      if (now >= startMs + BET_MS + SHOW_MS) {
        settleRound(roundEntry);
        changed = true;
      }
    };

    segments.forEach(([start, end]) => {
      for (let cycle = start; cycle <= end; cycle += 1) processCycle(cycle);
    });

    const currentSettleAt = info.startMs + BET_MS + SHOW_MS;
    state.reconcileCycle = now >= currentSettleAt ? info.cycle + 1 : info.cycle;
    pruneStoredDays();
    if (changed) saveState();
    if (grantAdded && document.readyState !== "loading") showToast("تمت إضافة المنحة اليومية: 1,000,000 كوينز");
    return info;
  }

  function renderAll() {
    renderSummary();
    renderResultStrip();
    renderAutoControls();
    syncCurrentRound();
    syncRoundUI(currentInfo().round);
    if (historyPage.classList.contains("show")) renderHistoryPage();
  }

  function renderSummary() {
    balanceValue.textContent = formatNumber(state.balance);
    todayProfit.textContent = formatNumber(dailyNet(localDayKey()), true);
    historyCount.textContent = formatNumber(state.history.length);
    lastDayRendered = localDayKey();
  }

  function renderResultStrip() {
    resultStrip.replaceChildren();
    state.history.slice(0, 12).forEach((entry) => {
      const image = document.createElement("img");
      image.className = "result-token";
      image.dataset.outcome = entry.outcomeId;
      image.src = outcomeImage(entry.outcomeId);
      image.alt = outcomeById(entry.outcomeId)?.name || "نتيجة";
      image.title = `${outcomeDisplayName(entry.outcomeId)} - الجولة ${entry.round}`;
      resultStrip.append(image);
    });
    requestAnimationFrame(() => { resultStrip.scrollLeft = 0; });
  }

  function renderBetTotals(round) {
    const info = currentInfo();
    const key = roundKey(round);
    const entry = state.rounds[key] || historyEntryByKey(key) || getRound(round, info.cycle, true);
    $$("[data-bet-total]").forEach((output) => {
      const index = Number(output.dataset.betTotal);
      const amount = entry.bets[index] || 0;
      output.textContent = formatCompact(amount);
      output.classList.toggle("has-value", amount > 0);
    });
  }

  function syncBetHighlights(round) {
    const info = currentInfo();
    const key = roundKey(round);
    const entry = state.rounds[key] || historyEntryByKey(key) || getRound(round, info.cycle, true);

    // الحد الأقصى ستة عناصر، لكن العنصران المتبقيان يظلان ظاهرين
    // وبنفس السطوع. عند الضغط عليهما يظهر شريط التنبيه فقط.
    pods.forEach((pod, index) => {
      const hasBet = entry.bets[index] > 0;
      const disabled = controlsLocked;
      pod.classList.toggle("has-bet", hasBet);
      pod.classList.remove("selection-locked");
      pod.disabled = disabled;
      pod.setAttribute("aria-disabled", String(disabled));
    });
  }

  function syncRoundUI(round) {
    renderBetTotals(round);
    syncBetHighlights(round);
  }

  function setSelectedChip(value, persist = true) {
    selectedChip = value;
    state.selectedChip = value;
    chips.forEach((chip) => chip.classList.toggle("active", Number(chip.dataset.value) === value));
    if (persist) saveState();
  }

  function setControlsLocked(locked) {
    if (controlsLocked === locked) return;
    controlsLocked = locked;
    app.classList.toggle("controls-locked", locked);
    chips.forEach((chip) => { chip.disabled = locked; });
    syncBetHighlights(currentInfo().round);
  }

  function startBetCooldown(now) {
    // لا يوجد قفل زمني بين النقرات. نحتفظ بالقيمة فقط للتوافق مع الحالة السابقة.
    lastBetAt = now;
    if (!BET_CLICK_COOLDOWN_MS) return;
    app.classList.add("bet-cooldown");
    clearTimeout(betCooldownTimer);
    betCooldownTimer = setTimeout(() => app.classList.remove("bet-cooldown"), BET_CLICK_COOLDOWN_MS);
  }

  function animateBetPress(index) {
    const face = pods[index]?.querySelector(".pod-face");
    if (!face) return;
    try {
      face.getAnimations().forEach((animation) => {
        if (animation.id === "greedycat-bet-press") animation.cancel();
      });
      const animation = face.animate(
        [{ transform: "scale(1)" }, { transform: "scale(.955)" }, { transform: "scale(1)" }],
        { duration: 105, easing: "ease-out" }
      );
      animation.id = "greedycat-bet-press";
    } catch (error) {
      pods[index]?.classList.add("bet-pressed");
      setTimeout(() => pods[index]?.classList.remove("bet-pressed"), 110);
    }
  }

  function scheduleBetRender(round) {
    if (betRenderFrame) return;
    betRenderFrame = requestAnimationFrame(() => {
      betRenderFrame = 0;
      renderSummary();
      renderBetTotals(round);
      syncBetHighlights(round);
    });
  }

  function flashBalance() {
    balanceBox.classList.remove("balance-warning");
    void balanceBox.offsetWidth;
    balanceBox.classList.add("balance-warning");
    setTimeout(() => balanceBox.classList.remove("balance-warning"), 650);
  }

  function placeBet(index) {
    const now = Date.now();
    const info = currentInfo(now);
    if (!Number.isInteger(index) || index < 0 || index >= ITEMS.length) return;
    // يقبل الرهان طوال الثانية الأخيرة وحتى لحظة إغلاق وقت الرهان فعليًا.
    if (info.phaseMs < 0 || info.phaseMs >= BET_MS) return;
    const entry = getRound(info.round, info.cycle, true);
    const selectedCount = entry.bets.filter((value) => value > 0).length;
    if (entry.bets[index] <= 0 && selectedCount >= MAX_BET_ITEMS) {
      showBetLimitBanner();
      syncBetHighlights(info.round);
      return;
    }
    if (state.balance < selectedChip) {
      flashBalance();
      showToast("الرصيد غير كافٍ لإتمام الرهان");
      startBetCooldown(now);
      return;
    }

    entry.bets[index] += selectedChip;
    state.balance -= selectedChip;
    recordDaily("stakes", selectedChip, now);
    startBetCooldown(now);
    animateBetPress(index);

    // الحفظ والعرض يجريان على دفعات صغيرة حتى لا تتجمد الواجهة عند
    // النقر السريع على أكثر من عنصر في الوقت نفسه.
    scheduleSaveState(45);
    scheduleBetRender(info.round);
  }

  function clearSpinClasses() {
    pods.forEach((pod) => pod.classList.remove("spin-active", "winner"));
    specialBadges.forEach((badge) => badge.classList.remove("spin-active", "winner"));
  }

  function selectorAngleForOutcome(id) {
    const index = ITEMS.findIndex((item) => item.id === id);
    if (index >= 0) return index * 45;
    return 0;
  }

  function outcomeIdForInfo(info) {
    const key = roundKey(info.round);
    const history = historyEntryByKey(key);
    if (history) return history.outcomeId;
    const entry = getRound(info.round, info.cycle, true);
    if (!outcomeById(entry.outcomeId)) {
      ensureOutcome(entry, info.startMs + BET_MS);
      saveState();
    }
    return entry.outcomeId;
  }

  function spinHighlightOutcomeId(info) {
    const spinElapsed = Math.max(0, info.phaseMs - BET_MS);
    const finalId = outcomeIdForInfo(info);

    // حركة منتظمة وسريعة باتجاه عقارب الساعة: 0 ← 1 ← ... ← 7.
    // لا تدخل البيتزا أو السلطة في مسار الدوران، وتظهران فقط كنتيجة خاصة.
    // يستمر بنفس السرعة حتى آخر جزء من الثانية الخامسة، ثم يتوقف فجأة
    // عند الانتقال إلى النتيجة (0 ثانية) من دون قفل مبكر أو تباطؤ.
    const safeElapsed = Math.min(spinElapsed, Math.max(0, SHOW_MS - 1));
    const step = Math.floor(safeElapsed / 72);
    return VISUAL_OUTCOMES[step % VISUAL_OUTCOMES.length];
  }

  function highlightOutcome(id, className) {
    const index = ITEMS.findIndex((item) => item.id === id);
    if (index >= 0) pods[index]?.classList.add(className);
    else document.querySelector(`[data-special="${id}"]`)?.classList.add(className);
  }

  function settledResultEntry(info) {
    const key = roundKey(info.round);
    let entry = historyEntryByKey(key);
    if (entry) return entry;

    const roundEntry = getRound(info.round, info.cycle, true);
    if (!outcomeById(roundEntry.outcomeId)) ensureOutcome(roundEntry, info.startMs + BET_MS);
    entry = settleRound(roundEntry);
    saveState();
    renderSummary();
    renderResultStrip();
    if (historyPage.classList.contains("show")) renderHistoryPage();
    return entry;
  }

  function showResultPopup(info, entry) {
    const resultElapsed = Math.max(0, info.phaseMs - BET_MS - SHOW_MS);
    const remaining = Math.max(0, RESULT_MS - resultElapsed);
    const outcomeId = entry.outcomeId;

    // تعتمد صورة النافذة والسهم والإضاءة على سجل نتيجة واحد، حتى لا
    // يمكن أن تظهر صورة مختلفة عن العنصر الذي توقف عليه السهم.
    const popupImageSource = SPECIALS[outcomeId]
      ? `./assets/special-${outcomeId}.png`
      : `./assets/result-${outcomeId}.png`;
    resultPopupImage.src = popupImageSource;
    resultPopupImage.alt = "صورة نتيجة الجولة";
    resultPopupImage.dataset.outcome = outcomeId;
    resultPopupImage.hidden = false;
    resultPopupRound.textContent = String(entry.round);
    resultPopupBet.textContent = formatNumber(entry.totalStake);
    resultPopupWin.textContent = formatNumber(entry.payout);
    resultPopupCountdown.textContent = String(remaining <= 100 ? 0 : Math.ceil(remaining / 1000));
    resultPopup.classList.add("show");
    resultPopup.setAttribute("aria-hidden", "false");
  }

  function hideResultPopup() {
    resultPopup.classList.remove("show");
    resultPopup.setAttribute("aria-hidden", "true");
  }

  function syncCurrentRound() {
    const info = currentInfo();
    if (document.activeElement !== roundInput) roundInput.value = String(info.round);
  }

  function update() {
    const now = Date.now();
    let info = currentInfo(now);
    let phase = phaseOf(info);

    if (info.cycle !== lastCycle || phase !== lastPhase) {
      info = reconcile(now);
      phase = phaseOf(info);
      lastCycle = info.cycle;
      lastPhase = phase;
      syncCurrentRound();
      syncRoundUI(info.round);
      renderSummary();
      renderResultStrip();
      renderAutoControls();
    }

    if (localDayKey(now) !== lastDayRendered) {
      reconcile(now);
      renderSummary();
    }

    clearSpinClasses();
    if (phase === "betting") {
      const remaining = Math.max(1, Math.ceil((BET_MS - info.phaseMs) / 1000));
      phaseLabel.textContent = "حدد الوقت";
      timer.textContent = `${remaining}s`;
      const previousNormal = state.history.find((entry) => !SPECIALS[entry.outcomeId]);
      const restingId = previousNormal?.outcomeId || ITEMS[0].id;
      selectorArm.classList.remove("special-result", "result-stop");
      selectorArm.style.setProperty("--selector-angle", `${selectorAngleForOutcome(restingId)}deg`);
      hideResultPopup();
      setControlsLocked(false);
    } else if (phase === "show") {
      const remaining = Math.max(1, Math.ceil((BET_MS + SHOW_MS - info.phaseMs) / 1000));
      phaseLabel.textContent = "وقت العرض";
      timer.textContent = `${remaining}s`;
      hideResultPopup();
      setControlsLocked(true);
      const activeId = spinHighlightOutcomeId(info);
      selectorArm.classList.remove("special-result", "result-stop");
      selectorArm.style.setProperty("--selector-angle", `${selectorAngleForOutcome(activeId)}deg`);
      highlightOutcome(activeId, "spin-active");
    } else {
      phaseLabel.textContent = "النتيجة";
      timer.textContent = "0s";
      setControlsLocked(true);

      // نسوّي الجولة أولًا، ثم نستخدم النتيجة نفسها للسهم والإضاءة
      // وصورة النافذة. إيقاف السهم لحظي تمامًا عند وصول العداد إلى صفر.
      const resultEntry = settledResultEntry(info);
      const winnerId = resultEntry.outcomeId;
      selectorArm.classList.add("result-stop");
      selectorArm.classList.toggle("special-result", Boolean(SPECIALS[winnerId]));
      if (!SPECIALS[winnerId]) selectorArm.style.setProperty("--selector-angle", `${selectorAngleForOutcome(winnerId)}deg`);
      highlightOutcome(winnerId, "winner");
      showResultPopup(info, resultEntry);
    }

    requestAnimationFrame(update);
  }

  function currentTemplate() {
    const info = currentInfo();
    // استخدم آخر رهان مكتمل فعليًا قبل الجولة الحالية. البحث بالتاريخ
    // يمنع اختيار سجل أقدم بعد إعادة ضبط رقم الجولة أو تغيير خط الزمن.
    const previous = [...state.history]
      .filter((entry) => entry.timestamp <= info.startMs && normalizeBets(entry.bets).some((value) => value > 0))
      .sort((a, b) => b.timestamp - a.timestamp)[0];
    if (previous) return limitBetItems(previous.bets);

    // للمستخدم الجديد فقط: يسمح بحفظ الرهان اليدوي الحالي كقالب أول.
    const current = getRound(info.round, info.cycle, true);
    return limitBetItems(current.bets);
  }

  function renderAutoPreview(template = state.auto.enabled ? state.auto.template : currentTemplate()) {
    autoBetPreview.replaceChildren();
    let count = 0;
    template.forEach((value, index) => {
      if (!value) return;
      count += 1;
      const item = document.createElement("div");
      item.className = "auto-preview-item";
      item.innerHTML = `<img src="./assets/symbol-${ITEMS[index].id}.png" alt="${ITEMS[index].name}"><b>${formatCompact(value)}</b>`;
      autoBetPreview.append(item);
    });
    if (!count) {
      const empty = document.createElement("div");
      empty.className = "auto-empty";
      empty.textContent = "ضع رهانًا أولًا ليتم حفظه وتكراره في الجولات التالية";
      autoBetPreview.append(empty);
    }
  }

  function renderAutoControls() {
    autoToggle.checked = state.auto.enabled;
    autoStartStop.textContent = state.auto.enabled ? "إيقاف الرهان التلقائي" : "بدء وضع الرهان التلقائي";
    autoStartStop.classList.toggle("stop", state.auto.enabled);
    const shownRounds = state.auto.enabled ? state.auto.remainingRounds : state.auto.configuredRounds;
    autoRoundsValue.textContent = formatNumber(Math.max(0, shownRounds));
    autoRoundsPlus.disabled = state.auto.enabled;
    autoRoundsMinus.disabled = state.auto.enabled;
    autoRoundPresetButtons.forEach((button) => {
      button.disabled = state.auto.enabled;
      button.classList.toggle("active", !state.auto.enabled && Number(button.dataset.autoRounds) === state.auto.configuredRounds);
    });
    repeatAutoBetButton.classList.toggle("auto-active", state.auto.enabled);
    renderAutoPreview();
  }

  function setAutoRoundCount(value) {
    if (state.auto.enabled) return;
    state.auto.configuredRounds = Math.min(AUTO_ROUNDS_MAX, Math.max(1, Math.floor(Number(value) || 1)));
    saveState();
    renderAutoControls();
  }

  function startAuto() {
    const now = Date.now();
    const info = reconcile(now);
    const template = currentTemplate();
    const total = template.reduce((sum, value) => sum + value, 0);
    if (!total) {
      showToast("لا يوجد رهان سابق محفوظ لتكراره");
      renderAutoControls();
      return false;
    }
    if (state.balance < total) {
      flashBalance();
      showToast("الرصيد غير كافٍ لتكرار آخر رهان");
      renderAutoControls();
      return false;
    }

    state.auto.enabled = true;
    state.auto.template = template;
    state.auto.timelineId = state.timelineId;
    state.auto.startCycle = phaseOf(info) === "betting" ? info.cycle : info.cycle + 1;
    state.auto.remainingRounds = state.auto.configuredRounds;
    state.auto.stopAfterKey = "";
    state.auto.lastAppliedKey = "";

    let appliedNow = false;
    let alreadyApplied = false;
    if (phaseOf(info) === "betting") {
      const roundEntry = getRound(info.round, info.cycle, true);
      alreadyApplied = roundEntry.autoApplied;
      if (!alreadyApplied) appliedNow = applyAutoToRound(roundEntry, now);
    }

    saveState();
    renderSummary();
    syncRoundUI(info.round);
    renderAutoControls();
    showToast(appliedNow
      ? "تم وضع آخر رهان مكتمل وتفعيل الرهان التلقائي"
      : alreadyApplied
        ? "الرهان السابق موضوع بالفعل في هذه الجولة وسيستمر تلقائيًا"
        : "تم تفعيل الرهان التلقائي وسيبدأ بآخر رهان مكتمل");
    return true;
  }

  function stopAuto(persist = true, message = "تم إيقاف الرهان التلقائي") {
    state.auto.enabled = false;
    state.auto.remainingRounds = 0;
    state.auto.stopAfterKey = "";
    state.auto.lastAppliedKey = "";
    if (persist) saveState();
    renderAutoControls();
    if (message) showToast(message);
  }

  function repeatAutoBet() {
    const now = Date.now();
    const info = currentInfo(now);
    if (info.phaseMs < 0 || info.phaseMs >= BET_MS) {
      showToast("انتهى وقت الرهان لهذه الجولة");
      return false;
    }
    if (!state.auto.enabled) {
      showToast("فعّل وضع الرهان التلقائي أولًا");
      return false;
    }

    const template = limitBetItems(state.auto.template);
    const total = template.reduce((sum, value) => sum + value, 0);
    if (!total) {
      showToast("لا يوجد رهان تلقائي محفوظ");
      return false;
    }
    if (state.balance < total) {
      flashBalance();
      showToast("الرصيد غير كافٍ لمضاعفة الرهان");
      return false;
    }

    const entry = getRound(info.round, info.cycle, true);
    const selectedAfterMerge = entry.bets.filter((value, index) => value > 0 || template[index] > 0).length;
    if (selectedAfterMerge > MAX_BET_ITEMS) {
      showBetLimitBanner();
      return false;
    }

    entry.bets = entry.bets.map((value, index) => value + template[index]);
    state.balance -= total;
    recordDaily("stakes", total, now);
    scheduleSaveState(45);
    scheduleBetRender(info.round);
    repeatAutoBetButton.animate?.(
      [{ transform: "scale(1)" }, { transform: "scale(.95)" }, { transform: "scale(1)" }],
      { duration: 120, easing: "ease-out" }
    );
    showToast(`تمت مضاعفة الرهان بقيمة ${formatNumber(total)}`);
    return true;
  }

  function resetRound(value) {
    const now = Date.now();
    const oldInfo = reconcile(now);
    const oldEntry = getRound(oldInfo.round, oldInfo.cycle, true);
    let carried = null;

    if (phaseOf(oldInfo) === "betting") {
      if (oldEntry.bets.some((amount) => amount > 0)) carried = { bets: normalizeBets(oldEntry.bets), autoApplied: Boolean(oldEntry.autoApplied) };
      delete state.rounds[oldEntry.key];
    } else {
      if (!outcomeById(oldEntry.outcomeId)) ensureOutcome(oldEntry, oldEntry.startMs + BET_MS);
      settleRound(oldEntry);
    }

    const nextRound = Math.max(1, Math.floor(Number(value) || 1));
    state.startRound = nextRound;
    state.anchorMs = now;
    state.timelineId = makeId();
    state.reconcileCycle = 0;
    const nextEntry = getRound(nextRound, 0, true);
    if (carried) {
      nextEntry.bets = carried.bets;
      nextEntry.autoApplied = carried.autoApplied;
    }
    if (state.auto.enabled) {
      state.auto.timelineId = state.timelineId;
      state.auto.startCycle = 0;
      state.auto.stopAfterKey = "";
      state.auto.lastAppliedKey = "";
    }

    lastCycle = -1;
    lastPhase = "";
    saveState();
    hideResultPopup();
    clearSpinClasses();
    setControlsLocked(false);
    renderAll();
  }

  function betsSummary(entry) {
    const parts = entry.bets.map((value, index) => value > 0 ? `${ITEMS[index].name}: ${formatCompact(value)}` : "").filter(Boolean);
    return parts.length ? parts.join("، ") : "لا توجد رهانات";
  }

  function renderHistoryPage() {
    const day = historyDate.value || localDayKey();
    historyList.replaceChildren();
    const entries = state.history.filter((entry) => localDayKey(entry.timestamp) === day);
    if (!entries.length) {
      const empty = document.createElement("div");
      empty.className = "empty-history";
      empty.textContent = "لا توجد جولات في هذا التاريخ";
      historyList.append(empty);
      return;
    }

    entries.forEach((entry) => {
      const date = new Date(entry.timestamp);
      const outcome = outcomeById(entry.outcomeId);
      const row = document.createElement("button");
      row.type = "button";
      row.className = "history-row";
      row.dataset.historyKey = entry.key;
      row.innerHTML = `
        <span class="history-arrow">‹</span>
        <span class="history-main">
          <b>الجولة ${entry.round} — ${outcome?.name || "نتيجة"}</b>
          <span>الرهانات: ${betsSummary(entry)}</span>
          <span>إجمالي الرهان: ${formatNumber(entry.totalStake)} — الربح: ${formatNumber(entry.payout)}</span>
          <time>${date.toLocaleDateString("en-GB")} ${date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</time>
        </span>
        <strong class="history-return"><img src="${outcomeImage(entry.outcomeId)}" alt=""><span class="history-status ${entry.payout > 0 ? "win" : ""}">${entry.payout > 0 ? "رابح" : "غير رابح"}</span></strong>`;
      historyList.append(row);
    });
  }

  function openHistoryDetail(key) {
    const entry = historyEntryByKey(key);
    if (!entry) return;
    const outcome = outcomeById(entry.outcomeId);
    const date = new Date(entry.timestamp);
    detailRoundTitle.textContent = `الجولة ${entry.round}`;
    detailSummaryPanel.innerHTML = `
      <div class="detail-summary-winner"><img src="${outcomeImage(entry.outcomeId)}" alt="${outcome?.name || ""}"><strong>${outcomeDisplayName(entry.outcomeId)}</strong></div>
      <div class="detail-summary-row"><span>التاريخ والوقت</span><b>${date.toLocaleDateString("en-GB")} ${date.toLocaleTimeString("en-GB")}</b></div>
      <div class="detail-summary-row"><span>إجمالي الرهان</span><b>${formatNumber(entry.totalStake)}</b></div>
      <div class="detail-summary-row"><span>المبلغ الرابح المحتسب</span><b>${formatNumber(entry.winningStake)}</b></div>
      <div class="detail-summary-row"><span>العائد</span><b>${formatNumber(entry.payout)}</b></div>
      <div class="detail-summary-row"><span>الحالة</span><b>${entry.payout > 0 ? "رابح" : "غير رابح"}</b></div>`;

    detailBetsPanel.replaceChildren();
    const selected = entry.bets.map((value, index) => ({ value, index })).filter((item) => item.value > 0);
    if (!selected.length) {
      const empty = document.createElement("div");
      empty.className = "empty-history";
      empty.textContent = "لم يتم وضع رهانات في هذه الجولة";
      detailBetsPanel.append(empty);
    } else {
      const grid = document.createElement("div");
      grid.className = "detail-bet-grid";
      selected.forEach(({ value, index }) => {
        const item = document.createElement("div");
        item.className = "detail-bet-item";
        item.innerHTML = `<img src="./assets/symbol-${ITEMS[index].id}.png" alt="${ITEMS[index].name}"><div><b>${ITEMS[index].name} ×${ITEMS[index].multiplier}</b><span>${formatNumber(value)}</span></div>`;
        grid.append(item);
      });
      detailBetsPanel.append(grid);
    }
    historyDetailDialog.showModal();
  }

  function shiftHistoryDay(amount) {
    const [year, month, day] = (historyDate.value || localDayKey()).split("-").map(Number);
    const date = new Date(year, month - 1, day);
    date.setDate(date.getDate() + amount);
    historyDate.value = localDayKey(date.getTime());
    renderHistoryPage();
  }

  function showBetLimitBanner() {
    betLimitBanner.textContent = `يمكنك المراهنة على ${MAX_BET_ITEMS} عناصر كحد أقصى`;
    betLimitBanner.classList.add("show");
    clearTimeout(betLimitBannerTimer);
    betLimitBannerTimer = setTimeout(() => betLimitBanner.classList.remove("show"), 2200);
  }

  function millisecondsUntilNextLocalMidnight(now = Date.now()) {
    const current = new Date(now);
    const next = new Date(current);
    next.setHours(24, 0, 0, 0);
    return Math.max(0, next.getTime() - current.getTime());
  }

  function formatClockDuration(milliseconds) {
    const totalSeconds = Math.max(0, Math.ceil(milliseconds / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    return [hours, minutes, seconds].map((value) => String(value).padStart(2, "0")).join(":");
  }

  function updateDailyRewardCountdown() {
    if (!dailyRewardCountdown) return;
    dailyRewardCountdown.textContent = formatClockDuration(millisecondsUntilNextLocalMidnight());
  }

  function normalizeCouponCode(value) {
    if (globalThis.GreedyCoupon?.format) return globalThis.GreedyCoupon.format(value).slice(0, 100);
    return String(value || "")
      .toUpperCase()
      .replace(/[^A-Z0-9-]/g, "")
      .replace(/-{2,}/g, "-")
      .slice(0, 100);
  }

  function setCouponStatus(message = "", type = "") {
    couponStatus.textContent = message;
    couponStatus.dataset.type = type;
  }

  function setCouponBusy(busy) {
    couponRequestBusy = Boolean(busy);
    validateCouponButton.disabled = couponRequestBusy;
    couponCodeInput.disabled = couponRequestBusy;
  }

  function resetCouponDialog() {
    activeCouponCode = "";
    activeCouponId = "";
    couponCodeInput.value = "";
    setCouponStatus("");
    setCouponBusy(false);
  }

  function openCouponDialog() {
    resetCouponDialog();
    couponDialog.showModal();
    setTimeout(() => couponCodeInput.focus(), 30);
  }

  function normalizedCouponUsageRecord(redemptionKey) {
    const current = state.couponRedemptions[redemptionKey];
    if (!current || typeof current !== "object") {
      return { uses: current ? 1 : 0, requestIds: [] };
    }
    const requestIds = Array.isArray(current.requestIds)
      ? current.requestIds.map(String).slice(-100)
      : [];
    const uses = Math.max(0, Math.floor(Number(current.uses) || (current.redeemedAt ? 1 : 0)));
    return { ...current, uses, requestIds };
  }

  async function couponApiRequest(path, body) {
    if (!globalThis.GreedyCoupon?.verify) {
      throw new Error("تعذر تشغيل نظام الكوبونات");
    }

    const verification = await globalThis.GreedyCoupon.verify(body?.code);
    if (!verification.ok) {
      const apiError = new Error(verification.message || "رمز الكوبون غير صحيح");
      apiError.code = verification.code || "INVALID_COUPON";
      throw apiError;
    }

    const redemptionKey = `coupon-${verification.id}`;
    const usage = normalizedCouponUsageRecord(redemptionKey);
    const requestId = String(body?.requestId || "");
    const alreadyApplied = requestId && usage.requestIds.includes(requestId);

    if (!alreadyApplied && usage.uses >= verification.maxUses) {
      const usedError = new Error("تم استهلاك عدد مرات استخدام هذا الكوبون على هذا الجهاز");
      usedError.code = "COUPON_USED";
      throw usedError;
    }

    if (path.endsWith("/validate")) {
      return {
        ok: true,
        couponId: verification.id,
        code: verification.code,
        amount: verification.amount,
        maxUses: verification.maxUses,
        expiresAt: verification.expiresAt,
        uses: usage.uses
      };
    }

    if (path.endsWith("/redeem")) {
      return {
        ok: true,
        couponId: verification.id,
        code: verification.code,
        amount: verification.amount,
        maxUses: verification.maxUses,
        expiresAt: verification.expiresAt,
        redeemedAt: Date.now(),
        redemptionKey,
        requestId,
        alreadyApplied
      };
    }

    throw new Error("طلب كوبون غير معروف");
  }

  function createCouponRequestId(couponId = "") {
    return `coupon-use-${couponId || state.userId}-${makeId()}`;
  }

  function applyCouponRedemption(payload, requestId) {
    const amount = Number(payload?.amount);
    const maxUses = Math.max(1, Math.floor(Number(payload?.maxUses) || 1));
    const redemptionKey = String(payload?.redemptionKey || `coupon-${payload?.couponId || ""}`);
    if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error("قيمة الكوبون غير صالحة");
    if (!redemptionKey || redemptionKey === "coupon-") throw new Error("معرّف الكوبون غير صالح");

    const current = normalizedCouponUsageRecord(redemptionKey);
    if (current.requestIds.includes(requestId)) return false;
    if (current.uses >= maxUses) {
      const usedError = new Error("تم استهلاك عدد مرات استخدام هذا الكوبون على هذا الجهاز");
      usedError.code = "COUPON_USED";
      throw usedError;
    }
    if (!Number.isSafeInteger(state.balance + amount)) throw new Error("القيمة أكبر من الحد الذي يستطيع التطبيق حفظه");

    state.balance += amount;
    state.couponRedemptions[redemptionKey] = {
      ...current,
      amount,
      maxUses,
      uses: current.uses + 1,
      requestIds: [...current.requestIds, requestId].slice(-100),
      redeemedAt: Number(payload.redeemedAt) || Date.now(),
      couponId: String(payload.couponId || ""),
      expiresAt: Number(payload.expiresAt) || 0
    };
    saveState();
    renderSummary();
    return true;
  }

  async function submitCouponRedemption({ code, requestId }, options = {}) {
    const payload = await couponApiRequest("/api/coupons/redeem", {
      code,
      requestId,
      installId: state.userId
    });
    const added = payload.alreadyApplied ? false : applyCouponRedemption(payload, requestId);
    storageSet(COUPON_PENDING_KEY, "");
    if (!options.silent) {
      couponDialog.close();
      resetCouponDialog();
      showToast(added
        ? `تمت إضافة ${formatNumber(payload.amount)} كوينزة`
        : "تم تأكيد إضافة الكوينزات سابقًا");
    }
    return payload;
  }

  async function validateCouponFromDialog(event) {
    event.preventDefault();
    if (couponRequestBusy) return;

    const code = normalizeCouponCode(couponCodeInput.value);
    if (code.length < 12) {
      setCouponStatus("اكتب رمز كوبون صحيحًا", "error");
      couponCodeInput.focus();
      return;
    }

    const requestId = createCouponRequestId();
    const pending = { code, requestId, createdAt: Date.now() };
    storageSet(COUPON_PENDING_KEY, JSON.stringify(pending));
    setCouponBusy(true);
    setCouponStatus("جارٍ إضافة الكوينزات…", "loading");

    try {
      await submitCouponRedemption(pending);
    } catch (error) {
      if (["COUPON_USED", "COUPON_EXPIRED", "INVALID_COUPON"].includes(error.code)) {
        storageSet(COUPON_PENDING_KEY, "");
      }
      setCouponStatus(error.message, "error");
    } finally {
      setCouponBusy(false);
    }
  }

  async function resumePendingCouponRedemption() {
    const raw = storageGet(COUPON_PENDING_KEY);
    if (!raw) return;
    let pending = null;
    try {
      pending = JSON.parse(raw);
    } catch (error) {
      storageSet(COUPON_PENDING_KEY, "");
      return;
    }
    if (!pending?.code || !pending?.requestId) {
      storageSet(COUPON_PENDING_KEY, "");
      return;
    }
    try {
      const payload = await submitCouponRedemption(pending, { silent: true });
      showToast(`تم تأكيد إضافة ${formatNumber(payload.amount)} كوينزة`);
    } catch (error) {
      if (["COUPON_USED", "COUPON_EXPIRED", "INVALID_COUPON"].includes(error.code)) {
        storageSet(COUPON_PENDING_KEY, "");
      }
    }
  }

  function showToast(message) {
    if (!message) return;
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("show"), 2600);
  }

  pods.forEach((pod) => {
    pod.addEventListener("pointerdown", (event) => {
      if (event.button !== undefined && event.button !== 0) return;
      event.preventDefault();
      placeBet(Number(pod.dataset.index));
    }, { passive: false });
    // دعم لوحة المفاتيح وتقنيات الوصول من دون تكرار نقرة اللمس/الفأرة.
    pod.addEventListener("click", (event) => {
      if (event.detail === 0) placeBet(Number(pod.dataset.index));
    });
  });
  chips.forEach((chip) => chip.addEventListener("click", () => {
    if (!controlsLocked) setSelectedChip(Number(chip.dataset.value));
  }));

  roundInput.addEventListener("change", () => resetRound(roundInput.value));
  roundInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      roundInput.blur();
      resetRound(roundInput.value);
    }
  });

  dailyCoinsButton.addEventListener("click", () => {
    updateDailyRewardCountdown();
    dailyCoinsDialog.showModal();
  });
  closeDailyCoinsDialog.addEventListener("click", () => dailyCoinsDialog.close());
  openCouponDialogButton.addEventListener("click", () => {
    dailyCoinsDialog.close();
    openCouponDialog();
  });
  closeCouponDialog.addEventListener("click", () => {
    couponDialog.close();
    resetCouponDialog();
  });
  couponCodeInput.addEventListener("input", () => {
    couponCodeInput.value = normalizeCouponCode(couponCodeInput.value);
  });
  couponCodeForm.addEventListener("submit", validateCouponFromDialog);

  autoSettingsButton.addEventListener("click", () => {
    renderAutoControls();
    autoDialog.showModal();
  });
  autoToggle.addEventListener("change", () => {
    if (autoToggle.checked) startAuto();
    else stopAuto();
  });
  $("#closeAutoDialog").addEventListener("click", () => autoDialog.close());
  autoStartStop.addEventListener("click", () => {
    if (state.auto.enabled) stopAuto();
    else startAuto();
  });
  autoRoundsPlus.addEventListener("click", () => setAutoRoundCount(state.auto.configuredRounds + 1));
  autoRoundsMinus.addEventListener("click", () => setAutoRoundCount(state.auto.configuredRounds - 1));
  autoRoundPresetButtons.forEach((button) => {
    button.addEventListener("click", () => setAutoRoundCount(Number(button.dataset.autoRounds)));
  });
  repeatAutoBetButton.addEventListener("pointerdown", (event) => {
    if (event.button !== undefined && event.button !== 0) return;
    event.preventDefault();
    repeatAutoBet();
  }, { passive: false });
  repeatAutoBetButton.addEventListener("click", (event) => {
    if (event.detail === 0) repeatAutoBet();
  });

  $("#historyButton").addEventListener("click", () => {
    historyDate.value = localDayKey();
    renderHistoryPage();
    historyPage.classList.add("show");
    historyPage.setAttribute("aria-hidden", "false");
  });
  $("#closeHistory").addEventListener("click", () => {
    historyPage.classList.remove("show");
    historyPage.setAttribute("aria-hidden", "true");
  });
  $("#historyPrevDay").addEventListener("click", () => shiftHistoryDay(-1));
  $("#historyNextDay").addEventListener("click", () => shiftHistoryDay(1));
  historyDate.addEventListener("change", renderHistoryPage);
  historyList.addEventListener("click", (event) => {
    const row = event.target.closest("[data-history-key]");
    if (row) openHistoryDetail(row.dataset.historyKey);
  });
  $("#closeHistoryDetail").addEventListener("click", () => historyDetailDialog.close());

  function isInstalledApp() {
    return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
  }

  function refreshInstallButton() {
    installAppButton.hidden = false;
    installAppButton.classList.toggle("ready", Boolean(deferredInstallPrompt) && !isInstalledApp());
  }

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    refreshInstallButton();
  });

  installAppButton.addEventListener("click", async () => {
    if (isInstalledApp()) {
      showToast("التطبيق مثبت بالفعل");
      return;
    }
    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      refreshInstallButton();
      return;
    }
    showToast("اختر تثبيت التطبيق أو إضافة إلى الشاشة الرئيسية من قائمة المتصفح");
  });

  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    refreshInstallButton();
    showToast("تم تثبيت التطبيق");
  });
  refreshInstallButton();

  function refreshFromClock() {
    reconcile(Date.now());
    renderAll();
    lastCycle = -1;
    lastPhase = "";
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) flushPendingSave();
    else refreshFromClock();
  });
  window.addEventListener("pagehide", flushPendingSave);
  window.addEventListener("beforeunload", flushPendingSave);
  window.addEventListener("pageshow", refreshFromClock);
  window.addEventListener("storage", (event) => {
    if (event.key !== STORE_KEY && !event.key?.startsWith(GRANT_LOCK_PREFIX)) return;
    flushPendingSave();
    state = loadState();
    normalizeState(false);
    refreshFromClock();
  });

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch((error) => console.warn("Service Worker", error));
    });
  }
})();
