// ==UserScript==
// @name         希望倖存者｜戰鬥輔助・自訂技能寶箱・全物品吸取・背景戰鬥・1～10倍速
// @namespace    seal-survivors-tools
// @version      2.5.1
// @description  v2.5.1：加入遊戲核心變動偵測及 1～10 倍速；保留原有功能。
// @match        https://seal-survivors-test.onrender.com/*
// @run-at       document-start
// @grant        none
// @sandbox      raw
// @homepageURL  https://github.com/summer55637/QQWWEE
// @updateURL    https://raw.githubusercontent.com/summer55637/QQWWEE/main/seal-survivors-helper.user.js
// @downloadURL  https://raw.githubusercontent.com/summer55637/QQWWEE/main/seal-survivors-helper.user.js
// ==/UserScript==

(() => {
  'use strict';

  if (location.hostname !== 'seal-survivors-test.onrender.com') return;

  // 新舊版已核對的函式名稱；未知版本不強制套用。
  const BUNDLE_FRAME = /game\.bundle\.js(?:\?[^\s)]*)?:\d+:\d+/;
  function bundleFrameName(line) {
    if (!line || !BUNDLE_FRAME.test(line)) return '';
    const m = line.match(/^\s*at\s+(?:async\s+)?(?:new\s+)?(.+?)\s+\(/) || line.match(/^([^@]+)@/);
    return m ? m[1].trim().replace(/\s*\[as ([^\]]+)\]$/, '.$1').split('.').pop() : '';
  }
  const CHEST_ROLL_NAMES = new Set(['T30', 'Gt0', 'g30']);
  const RARITY_ROLL_PAIRS = { _D: 'ta', HD: 'la', KD: 'la' };

  const STORE_KEY = 'seal-survivors-echo-helper-v2';

  const CHEST_NAMES = Object.freeze({
    maximumHealth:'生命擴充',maximumMana:'魔力擴充',moveSpeed:'疾行',defense:'堅韌',
    criticalChance:'精準',criticalDamage:'必殺強化',cooldown:'迅速施法',attackRange:'遠擊',
    attackWidth:'擴幅',sectorAngle:'橫掃',lifeSteal:'汲取生命',manaSteal:'汲取魔力',
    treasure:'尋寶',survivorExperience:'倖存者經驗增加',survivorCurrency:'倖存者金錢增加',
    pickupRadius:'磁力',maximumComboXP:'氣力擴充',attack:'攻擊強化',attackSpeed:'磨利',
    healthRegen:'藥草',manaHeal:'魔力回生',luck:'幸運草',strength:'力量',dexterity:'敏捷',
    intelligence:'智力',fortune:'幸運',vitality:'體力',spirit:'精神',physicalAttack:'物攻強化',
    magicAttack:'魔攻強化',physicalDefense:'物防強化',magicDefense:'魔防強化',
    potionDrop:'藥水獵人',potionRestore:'藥效增幅'
  });
  function normalizeChestTargets(value) {
    return [...new Set((Array.isArray(value) ? value : [])
      .filter(id => typeof id === 'string' && Object.hasOwn(CHEST_NAMES, id)))].slice(0, 3);
  }

  const DEFAULTS = {
    autoPickup: true,
    autoGoldenChest: false,
    background: true,
    speedEnabled: false,
    speed: 1,
    autoSkillChoice: false,
    autoChestChoice: false,
    skillPriority: '',
    chestPriority: '',
    chestReplace: false,
    chestMythic: false,
    skillMythic: false,
    skipChoiceAnimation: false,
    chestTargets: ['attackSpeed']
  };

  function loadSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
      return {
        autoPickup: saved.autoPickup !== false,
        autoGoldenChest: saved.autoGoldenChest === true,
        background: saved.background !== false,
        speedEnabled: saved.speedEnabled === true,
        speed: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].includes(Number(saved.speed))
          ? Number(saved.speed) : 1,
        autoSkillChoice: saved.autoSkillChoice === true,
        autoChestChoice: saved.autoChestChoice === true,
        skillPriority: typeof saved.skillPriority === 'string'
          ? saved.skillPriority.slice(0, 2000) : '',
        chestPriority: typeof saved.chestPriority === 'string'
          ? saved.chestPriority.slice(0, 2000) : '',
        chestReplace: saved.chestReplace === true,
        chestMythic: saved.chestMythic === true,
        skillMythic: saved.skillMythic === true,
        skipChoiceAnimation: saved.skipChoiceAnimation === true,
        chestTargets: Array.isArray(saved.chestTargets)
          ? normalizeChestTargets(saved.chestTargets) : [...DEFAULTS.chestTargets]
      };
    } catch {
      return { ...DEFAULTS };
    }
  }

  let settings = loadSettings();

  function getBattleStageId() {
    if (!/\/index\.html$/i.test(location.pathname)) return '';
    try {
      return (new URLSearchParams(location.hash.slice(1)).get('stage') || '').trim();
    } catch {
      return '';
    }
  }

  const isBattleStage = () => getBattleStageId() !== '';

  // =========================================================
  // 遊戲核心變動偵測
  // 只讀取實際戰鬥頁載入的 game.bundle.js；首次建立基準，
  // 後續核心指紋不同時提醒使用者，不會自行修改或停用功能。
  // =========================================================
  const GAME_CORE_STORE_KEY = 'seal-survivors-game-core-baseline-v1';
  let gameCoreStatus = { state: 'waiting', message: '遊戲核心：等待偵測' };
  let gameCoreCheckStarted = false;
  let gameCoreCheckAttempts = 0;

  function readGameCoreRecord() {
    try {
      const value = JSON.parse(localStorage.getItem(GAME_CORE_STORE_KEY) || 'null');
      return value && typeof value === 'object' ? value : null;
    } catch {
      return null;
    }
  }

  function writeGameCoreRecord(value) {
    try {
      localStorage.setItem(GAME_CORE_STORE_KEY, JSON.stringify(value));
    } catch (error) {
      console.warn('[遊戲更新偵測] 無法儲存核心指紋：', error);
    }
  }

  function findGameBundleURL() {
    const candidates = [
      ...performance.getEntriesByType('resource').map(entry => entry.name),
      ...Array.from(document.scripts, script => script.src).filter(Boolean)
    ];
    for (let i = candidates.length - 1; i >= 0; i--) {
      try {
        const url = new URL(candidates[i], location.href);
        if (url.origin === location.origin &&
            /(?:^|\/)game\.bundle\.js$/i.test(url.pathname)) {
          return url.href;
        }
      } catch {}
    }
    return '';
  }

  async function fingerprintGameBundle(url) {
    // 優先使用伺服器 ETag；若沒有可用標頭，再下載核心計算 SHA-256。
    try {
      const head = await fetch(url, {
        method: 'HEAD',
        cache: 'no-store',
        credentials: 'same-origin'
      });
      if (head.ok) {
        const etag = head.headers.get('etag');
        const modified = head.headers.get('last-modified');
        const length = head.headers.get('content-length');
        if (etag) {
          return {
            signature: `${url}|etag:${etag}|size:${length || ''}`,
            method: 'ETag'
          };
        }
        if (modified && length) {
          return {
            signature: `${url}|modified:${modified}|size:${length}`,
            method: 'Last-Modified'
          };
        }
      }
    } catch {}

    const response = await fetch(url, {
      cache: 'no-store',
      credentials: 'same-origin'
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const bytes = await response.arrayBuffer();
    if (!window.crypto?.subtle?.digest) {
      throw new Error('瀏覽器不支援 SHA-256 指紋');
    }
    const digest = await window.crypto.subtle.digest('SHA-256', bytes);
    const hex = Array.from(new Uint8Array(digest), value =>
      value.toString(16).padStart(2, '0')
    ).join('');
    return { signature: `${url}|sha256:${hex}`, method: 'SHA-256' };
  }

  function acknowledgeGameCoreUpdate() {
    const record = readGameCoreRecord();
    if (!record?.currentSignature) return;
    record.baselineSignature = record.currentSignature;
    record.baselineURL = record.currentURL || record.baselineURL || '';
    record.baselineAt = Date.now();
    delete record.detectedSignature;
    delete record.detectedAt;
    writeGameCoreRecord(record);
    gameCoreStatus = {
      state: 'current',
      message: `遊戲核心：已確認目前版本（${record.method || '指紋'}）`
    };
    updatePanel();
  }

  async function checkGameCoreUpdate(url) {
    if (gameCoreCheckStarted || !isBattleStage()) return;
    gameCoreCheckStarted = true;
    gameCoreCheckAttempts++;
    gameCoreStatus = { state: 'checking', message: '遊戲核心：正在檢查變動…' };
    updatePanel();

    try {
      const result = await fingerprintGameBundle(url);
      const now = Date.now();
      const record = readGameCoreRecord();

      if (!record?.baselineSignature) {
        const initial = {
          baselineSignature: result.signature,
          currentSignature: result.signature,
          baselineURL: url,
          currentURL: url,
          baselineAt: now,
          checkedAt: now,
          method: result.method
        };
        writeGameCoreRecord(initial);
        gameCoreStatus = {
          state: 'baseline',
          message: `遊戲核心：已建立首次基準（${result.method}）`
        };
      } else if (record.baselineSignature !== result.signature) {
        const isNewChange = record.detectedSignature !== result.signature;
        record.currentSignature = result.signature;
        record.currentURL = url;
        record.checkedAt = now;
        record.method = result.method;
        record.detectedSignature = result.signature;
        record.detectedAt = isNewChange ? now : (record.detectedAt || now);
        writeGameCoreRecord(record);
        gameCoreStatus = {
          state: 'changed',
          message: '⚠ 遊戲核心：偵測到變動！請檢查外掛相容性'
        };
        if (isNewChange) {
          console.warn('[遊戲更新偵測] game.bundle.js 指紋已變更。請檢查外掛相容性。');
          try {
            if (window.Notification && Notification.permission === 'granted') {
              new Notification('希望倖存者：偵測到遊戲更新', {
                body: '遊戲核心已變更，請檢查戰鬥輔助外掛相容性。'
              });
            }
          } catch {}
        }
      } else {
        record.currentSignature = result.signature;
        record.currentURL = url;
        record.checkedAt = now;
        record.method = result.method;
        delete record.detectedSignature;
        delete record.detectedAt;
        writeGameCoreRecord(record);
        gameCoreStatus = {
          state: 'current',
          message: `遊戲核心：未發現變動（${result.method}）`
        };
      }
    } catch (error) {
      console.warn('[遊戲更新偵測] 檢查失敗：', error);
      gameCoreStatus = {
        state: 'error',
        message: '遊戲核心：檢查失敗，稍後會重試'
      };
      gameCoreCheckStarted = gameCoreCheckAttempts >= 3;
    }
    updatePanel();
  }

  // 快速選牌：H10 的原生減少動態效果分支會跳過進場、退場及升級等待，
  // 仍由原版 V()/C() 開放選牌、原版 choose() 套用卡牌。不改全域計時器。
  // 只回應戰鬥核心直接發出的精確查詢；不影響其他網站或媒體查詢。
  const choiceMotion = (() => {
    const nativeMatchMedia = window.matchMedia;
    const query = '(prefers-reduced-motion: reduce)';
    let hits = 0;
    if (typeof nativeMatchMedia !== 'function') return { active: () => false, hits: () => hits };
    function sealChoiceMatchMedia(value) {
      const result = Reflect.apply(nativeMatchMedia, this, arguments);
      if (!settings.skipChoiceAnimation || value !== query || !isBattleStage() || result.matches) return result;
      const caller = String(new Error().stack || '').split('\n')[2] || '';
      if (!/game\.bundle\.js(?:\?[^\s)]*)?:\d+:\d+/.test(caller)) return result;
      try {
        Object.defineProperty(result, 'matches', { configurable: true, value: true });
        hits++;
      } catch (error) {
        console.warn('[快速選牌] 無法使用原生減少動態效果，維持原版動畫。', error);
      }
      return result;
    }
    try { window.matchMedia = sealChoiceMatchMedia; } catch {}
    return { active: () => window.matchMedia === sealChoiceMatchMedia, hits: () => hits };
  })();

  let choiceMotionStyle = null;
  function syncChoiceMotionStyle() {
    if (!settings.skipChoiceAnimation) {
      choiceMotionStyle?.remove();
      choiceMotionStyle = null;
      return;
    }
    if (!document.documentElement) return;
    if (!choiceMotionStyle) {
      choiceMotionStyle = document.createElement('style');
      choiceMotionStyle.id = 'seal-survivors-skip-choice-style';
      choiceMotionStyle.textContent = `
        .game-upgrade-overlay .game-upgrade-face,
        .game-upgrade-overlay .game-upgrade-card {
          animation: none !important;
          transition: none !important;
        }
        .game-upgrade-overlay .game-upgrade-card:hover .game-upgrade-face {
          transform: none !important;
          filter: none !important;
        }
      `;
    }
    const target = document.head || document.documentElement;
    if (choiceMotionStyle.parentNode !== target) target.appendChild(choiceMotionStyle);
  }

  // 寶箱牌組替換：只攔截 T30 原生候選種類的 splice；品質另由下方獨立開關控制。
  // 不修改 Math.random、卡片數值、開箱金幣、四種能力限制或自動選牌。
  const chestReplaceStats = { draws: 0, replaced: 0, last: '' };
  const originalChestSplice = Array.prototype.splice;
  function chestTypeSplice(start, count) {
    if (settings.chestReplace && settings.chestTargets.length && isBattleStage() &&
        arguments.length === 2 && count === 1 && Number.isInteger(start) &&
        Array.isArray(this) && this.length > 0 && this.length <= Object.keys(CHEST_NAMES).length &&
        start >= 0 && start < this.length && Object.hasOwn(CHEST_NAMES, this[start])) {
      const frame = String(new Error().stack || '').split('\n')[2] || '';
      if (CHEST_ROLL_NAMES.has(bundleFrameName(frame)) &&
          this.every(id => typeof id === 'string' && Object.hasOwn(CHEST_NAMES, id))) {
        chestReplaceStats.draws++;
        for (const target of settings.chestTargets) {
          const index = this.indexOf(target);
          if (index < 0) continue; // 已達上限、已被抽出或未在原始候選池內，不強制加入。
          if (index !== start) chestReplaceStats.replaced++;
          chestReplaceStats.last = CHEST_NAMES[target];
          return Reflect.apply(originalChestSplice, this, [index, 1]);
        }
      }
    }
    return Reflect.apply(originalChestSplice, this, arguments);
  }
  try {
    const descriptor = Object.getOwnPropertyDescriptor(Array.prototype, 'splice');
    Object.defineProperty(Array.prototype, 'splice', { ...descriptor, value: chestTypeSplice });
  } catch (error) {
    console.warn('[寶箱牌組替換] 無法啟用，維持原版抽牌。', error);
  }


  // 僅在寶箱、技能強化、連續技的原生品質抽選內提供神話候選。
  // 保留原版卡片數值、首次習得及 G/DG/XG 精煉規則。
  const chestMythicStats = { draws: 0 };
  const skillMythicStats = { draws: 0 };
  const originalRarityIterator = Array.prototype[Symbol.iterator];
  function chestRarityIterator() {
    if ((settings.chestMythic || settings.skillMythic) && Array.isArray(this) && this.length === 5 &&
        this[0]?.id === 'common' && this[1]?.id === 'uncommon' &&
        this[2]?.id === 'rare' && this[3]?.id === 'legendary' &&
        this[4]?.id === 'mythic' && isBattleStage()) {
      const stack = String(new Error().stack || '').split('\n');
      const roll = stack.findIndex((line, i) => {
        const name = bundleFrameName(line);
        return Object.hasOwn(RARITY_ROLL_PAIRS, name) && bundleFrameName(stack[i + 1]) === RARITY_ROLL_PAIRS[name];
      });
      const caller = roll >= 0 ? stack[roll + 2] : '';
      const callerName = bundleFrameName(caller);
      const chest = settings.chestMythic && (
        (callerName === 're' && bundleFrameName(stack[roll + 3]) === 'T30') ||
        CHEST_ROLL_NAMES.has(callerName)
      );
      const combo = settings.skillMythic && callerName === 'offer';
      const normalSkill = settings.skillMythic && roll >= 0 && BUNDLE_FRAME.test(caller || '') &&
        /(?:Array\.map|^map@)/.test(stack[roll + 3] || '') &&
        ['d', 'offers'].includes(bundleFrameName(stack[roll + 4]));
      if (roll >= 0 && (chest || normalSkill || combo)) {
        let total = 0;
        for (let i = 0; i < this.length; i++) {
          const weight = this[i].weight;
          if (!Number.isFinite(weight) || weight <= 0) return originalRarityIterator.call(this);
          total += weight;
        }
        if (Number.isFinite(total) && total > 0) {
          (chest ? chestMythicStats : skillMythicStats).draws++;
          return originalRarityIterator.call([{ ...this[4], weight: total }]);
        }
      }
    }
    return originalRarityIterator.call(this);
  }
  try {
    const descriptor = Object.getOwnPropertyDescriptor(Array.prototype, Symbol.iterator);
    Object.defineProperty(Array.prototype, Symbol.iterator, { ...descriptor, value: chestRarityIterator });
  } catch (error) {
    console.warn('[寶箱全神話] 無法啟用，維持原版品質。', error);
  }

  // =========================================================
  // 黃金寶箱自動收納（依 2026-12-08 game.bundle.js 實際流程）
  // 遊戲的 J9.update() 會用「closed && !stashed」篩選場上寶箱；
  // 將世界寶箱標記為 stashed 後，原版 XE() 會照原規則排隊開箱，
  // 仍由原版 us0() 扣費、檢查可用能力與建立獎勵，不直接修改貨幣或卡牌。
  // =========================================================
  const nativeArrayFilter = Array.prototype.filter;
  const goldenChestStats = { stashed: 0, recognized: false, lastActionAt: 0 };

  function maybeStashGoldenChests(array, callback) {
    if (!settings.autoGoldenChest || !isBattleStage() ||
        !Array.isArray(array) || array.length === 0 ||
        typeof callback !== 'function') return 0;

    // 先用寶箱 ID 快速篩掉遊戲中絕大多數一般 filter 呼叫，減少每幀成本。
    const first = array[0];
    if (!first || typeof first.id !== 'string' || !first.id.includes('chest-')) return 0;

    let callbackSource = '';
    try {
      callbackSource = Function.prototype.toString.call(callback);
    } catch {
      return 0;
    }

    // 只鎖定遊戲寶箱管理器 J9.update() 的原版篩選：
    // A => A.status === "closed" && !A.stashed
    if (!/\.status\s*===\s*["']closed["']\s*&&\s*!\s*[A-Za-z_$][\w$]*\.stashed/.test(callbackSource)) {
      return 0;
    }

    // 確認這是世界寶箱陣列，不碰技能、敵人或一般掉落物陣列。
    let hasWorldChest = false;
    for (let i = 0; i < array.length; i++) {
      const item = array[i];
      if (item && typeof item.id === 'string' &&
          Number.isFinite(item.x) && Number.isFinite(item.z)) {
        hasWorldChest = true;
        break;
      }
    }
    if (!hasWorldChest) return 0;

    goldenChestStats.recognized = true;
    let changed = 0;

    for (let i = 0; i < array.length; i++) {
      const chest = array[i];
      if (!chest || typeof chest.id !== 'string' ||
          chest.status !== 'closed' || chest.stashed || chest.flying ||
          !Number.isFinite(chest.x) || !Number.isFinite(chest.z)) continue;

      // 收納而非直接開箱；原版 XE()/us0() 仍會處理金幣、能力上限及開箱時機。
      chest.stashed = true;
      changed++;
    }

    if (changed) {
      goldenChestStats.stashed += changed;
      goldenChestStats.lastActionAt = performance.now();
    }

    return changed;
  }

  function goldenChestArrayFilter(callback, thisArg) {
    maybeStashGoldenChests(this, callback);
    return nativeArrayFilter.apply(this, arguments);
  }

  // distanceOnly 會以這個包裝器為底層；停用全圖距離時也會回到此包裝器，
  // 避免兩項功能互相覆蓋 Array.prototype.filter。
  Array.prototype.filter = goldenChestArrayFilter;

  // 2026-12-08 核心：S2 的玩家普攻呼叫者為 g_，連技命中呼叫者為 C29。
  // 保留原始角度、距離排序、目標上限、攻擊形狀、精煉附加攻擊與傷害／消耗流程。
  const distanceOnly = (() => {
    const originalFilter = Array.prototype.filter;
    const originalToString = Function.prototype.toString;
    const predicateSources = new Set(["v=>Number.isFinite(v.distance)?e===\"line\"?v.along>=-Go&&v.along<=n+Go&&Math.abs(v.lateral)<=o/2+Go:v.distance>n+Go?!1:e===\"circle\"||v.distance<=Go||v.along/v.distance>=Math.cos(l*Math.PI/360)-Go:!1",
      "v=>Number.isFinite(v.distance)?e===\"line\"?v.along>=-to&&v.along<=n+to&&Math.abs(v.lateral)<=o/2+to:v.distance>n+to?!1:e===\"circle\"||v.distance<=to||v.along/v.distance>=Math.cos(l*Math.PI/360)-to:!1",
      "v=>Number.isFinite(v.distance)?e===\"line\"?v.along>=-wo&&v.along<=n+wo&&Math.abs(v.lateral)<=o/2+wo:v.distance>n+wo?!1:e===\"circle\"||v.distance<=wo||v.along/v.distance>=Math.cos(l*Math.PI/360)-wo:!1",
      "v=>Number.isFinite(v.distance)?e===\"line\"?v.along>=-Uo&&v.along<=n+Uo&&Math.abs(v.lateral)<=o/2+Uo:v.distance>n+Uo?!1:e===\"circle\"||v.distance<=Uo||v.along/v.distance>=Math.cos(l*Math.PI/360)-Uo:!1"]);
    const rangeCallers = {
      g2: {gb: "search", K09: "hit"},
      S2: {Qb: "search", G99: "hit", g_: "search", C29: "hit"},
      _2: {x_: "search", g29: "hit"}
    };
    const stats = { search: 0, hit: 0, extra: 0 };
    let enabled = false;

    function frameName(line) {
      const match = String(line || '').match(/^\s*at\s+(?:async\s+)?(?:new\s+)?(.+?)\s+\(/);
      if (!match) return '';
      const qualifiedName = match[1].trim();
      return qualifiedName.slice(qualifiedName.lastIndexOf('.') + 1);
    }

    function scope() {
      const frames = String(new Error().stack || '').split('\n').slice(1);
      const asset = /game\.bundle\.js(?:\?[^\s)]*)?:\d+:\d+/;
      // 只允許已確認的兩個版本及其直接玩家攻擊呼叫者；其他技能及敵方攻擊不處理。
      const rangeFrame = frames.findIndex(line => asset.test(line) && Object.hasOwn(rangeCallers, frameName(line)));
      if (rangeFrame < 0) return '';
      const callerFrame = frames.slice(rangeFrame + 1).find(line => asset.test(line));
      const caller = frameName(callerFrame);
      const callers = rangeCallers[frameName(frames[rangeFrame])];
      return Object.hasOwn(callers, caller) ? callers[caller] : '';
    }

    function sealDistanceFilter(callback, thisArg) {
      if (!enabled || !isBattleStage() || !Array.isArray(this) || typeof callback !== 'function') {
        return originalFilter.apply(this, arguments);
      }

      // 只攔截原版範圍判定使用的敵人距離資料，不碰其他陣列篩選。
      const first = this[0];
      if (!first || typeof first !== 'object' ||
          !Object.hasOwn(first, 'enemy') ||
          !Object.hasOwn(first, 'distance') ||
          !Object.hasOwn(first, 'along')) {
        return originalFilter.apply(this, arguments);
      }
      if (!predicateSources.has(originalToString.call(callback))) {
        return originalFilter.apply(this, arguments);
      }

      const kind = scope();
      if (!kind) return originalFilter.apply(this, arguments);
      stats[kind]++;

      return originalFilter.call(this, function(row, index, array) {
        // 原本範圍內的結果完全照遊戲原判定。
        if (callback.call(thisArg, row, index, array)) return true;
        if (!Number.isFinite(row.distance) || row.distance <= 1e-5 || !Number.isFinite(row.along)) {
          return false;
        }

        // 僅縮小送入原判定的 distance／along，讓原本的距離上限通過；
        // distance 與 along 同比例縮放，因此扇形角度不變。
        // lateral 不縮放，保留直線攻擊原本的固定寬度；原始 row 不會被修改。
        const scale = 2 ** (-20 - Math.floor(Math.log2(row.distance)));
        if (!Number.isFinite(scale) || scale <= 0) return false;
        const probe = {
          ...row,
          distance: row.distance * scale,
          along: row.along * scale
        };
        if (!callback.call(thisArg, probe, index, array)) return false;
        stats.extra++;
        return true;
      });
    }

    function set(value) {
      if (!value) {
        enabled = false;
        if (Array.prototype.filter === sealDistanceFilter) Array.prototype.filter = originalFilter;
        return false;
      }
      if (!isBattleStage()) return false;
      if (Array.prototype.filter !== originalFilter && Array.prototype.filter !== sealDistanceFilter) return false;
      stats.search = stats.hit = stats.extra = 0;
      try { Array.prototype.filter = sealDistanceFilter; } catch { return false; }
      enabled = Array.prototype.filter === sealDistanceFilter;
      return enabled;
    }

    return {
      set,
      active: () => enabled && Array.prototype.filter === sealDistanceFilter,
      stats
    };
  })();

  const originalReplaceState = history.replaceState.bind(history);

  function ensurePickupDiagnostics() {
    if (!isBattleStage()) return;

    const parts = location.hash.slice(1).split('&').filter(Boolean);
    const nextParts = parts.filter(
      part => part !== 'diag' && part !== 'nodiag'
    );
    nextParts.push('diag');

    const nextHash = `#${nextParts.join('&')}`;

    if (location.hash !== nextHash) {
      originalReplaceState(
        history.state,
        '',
        `${location.pathname}${location.search}${nextHash}`
      );
    }
  }

  ensurePickupDiagnostics();

  try {
    const originalPushState = History.prototype.pushState;
    const originalHistoryReplaceState = History.prototype.replaceState;

    History.prototype.pushState = function (...args) {
      const result = originalPushState.apply(this, args);
      ensurePickupDiagnostics();
      return result;
    };

    History.prototype.replaceState = function (...args) {
      const result = originalHistoryReplaceState.apply(this, args);
      ensurePickupDiagnostics();
      return result;
    };
  } catch (error) {
    console.warn('[戰鬥地圖輔助] 無法監聽網址狀態：', error);
  }

  window.addEventListener('hashchange', () => {
    ensurePickupDiagnostics();
    syncStageContext();
    updatePanel();
  }, true);

  function saveSettings() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(settings));
    } catch (error) {
      console.warn('[戰鬥地圖輔助] 設定無法儲存：', error);
    }
  }

  // =========================================================
  // 背景運行
  // =========================================================

  const hiddenDescriptor =
    Object.getOwnPropertyDescriptor(Document.prototype, 'hidden');

  const visibilityDescriptor =
    Object.getOwnPropertyDescriptor(Document.prototype, 'visibilityState');

  const getRealHidden = () => {
    try {
      if (hiddenDescriptor?.get) {
        return hiddenDescriptor.get.call(document);
      }
      if (visibilityDescriptor?.get) {
        return visibilityDescriptor.get.call(document) === 'hidden';
      }
    } catch {}
    return false;
  };

  try {
    if (hiddenDescriptor?.configurable !== false) {
      Object.defineProperty(document, 'hidden', {
        configurable: true,
        get() {
          return settings.background ? false : getRealHidden();
        }
      });
    }

    if (visibilityDescriptor?.configurable !== false) {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get() {
          return settings.background
            ? 'visible'
            : (getRealHidden() ? 'hidden' : 'visible');
        }
      });
    }
  } catch (error) {
    console.warn('[戰鬥地圖輔助] 無法覆寫分頁可見狀態：', error);
  }

  let wakeTrackedGameFrames = () => {};
  let switchTrackedGameFramesToBackgroundTimers = () => {};

  window.addEventListener('visibilitychange', event => {
    const actuallyHidden = getRealHidden();

    // 切到背景就關閉倍率，避免切回來時遊戲時間突然跳動。
    if (actuallyHidden && settings.speedEnabled) {
      settings.speedEnabled = false;
      saveSettings();
      console.info('[戰鬥地圖輔助] 已自動關閉加速；返回遊戲後可手動重新開啟。');
    }

    // 保留單調遞增的遊戲時間，避免技能時間倒退。
    resetGameLoopClocks({ resume: !actuallyHidden && !settings.background });

    // 切到背景時，立刻把已排程的 RAF 換成定時器，避免卡在瀏覽器暫停的 RAF。
    if (actuallyHidden && settings.background) {
      switchTrackedGameFramesToBackgroundTimers();
    }

    // 回到前景時，不必等背景定時器跑完，立即切回正常 RAF。
    if (!actuallyHidden) wakeTrackedGameFrames();

    if (settings.background) {
      // 背景模式下讓遊戲繼續把頁面當作可見；實際補幀由背景定時器負責。
      event.stopImmediatePropagation();
    }

    try { updatePanel(); } catch {}
  }, true);

  // =========================================================
  // 全物品吸取
  // =========================================================

  let gameCanvas = null;
  let pickupTargets = [];
  let lastPickupJSON = null;
  let lastPlayerX = null;
  let lastPlayerZ = null;
  let currentStageId = getBattleStageId();
  const pickupStats = { directChecks: 0 };
  let resetGameLoopClocks = () => {};

  function syncStageContext() {
    const nextStageId = getBattleStageId();
    if (nextStageId === currentStageId) return;

    currentStageId = nextStageId;
    distanceOnly.set(false);
    resetGoldenChestDiagnostics();
    chestReplaceStats.draws = chestReplaceStats.replaced = 0;
    chestReplaceStats.last = '';
    chestMythicStats.draws = 0;
    skillMythicStats.draws = 0;
    resetGameLoopClocks({ resume: true });
    lastChoiceSignature.skill = '';
    lastChoiceSignature.chest = '';
    lastChoiceAttemptAt.skill = 0;
    lastChoiceAttemptAt.chest = 0;
    gameCanvas = null;
    pickupTargets = [];
    lastPickupJSON = null;
    lastPlayerX = null;
    lastPlayerZ = null;
    pickupStats.directChecks = 0;
  }

  // 黃金寶箱診斷：fieldChests 是遊戲目前仍顯示在場上的寶箱快照；
  // 已收納的寶箱會由原版管理器從場景移除，之後交給原版開箱流程。
  let lastGoldenChestJSON = null;
  let goldenChestCount = 0;

  function resetGoldenChestDiagnostics() {
    lastGoldenChestJSON = null;
    goldenChestCount = 0;
    goldenChestStats.stashed = 0;
    goldenChestStats.recognized = false;
    goldenChestStats.lastActionAt = 0;
  }

  function refreshGoldenChestDiagnostics() {
    if (!settings.autoGoldenChest || !currentStageId) return;
    if (!gameCanvas || !gameCanvas.isConnected) {
      gameCanvas = document.querySelector('.viewport canvas') || document.querySelector('canvas');
    }
    const raw = gameCanvas?.dataset?.fieldChests;
    if (raw === lastGoldenChestJSON) return;
    lastGoldenChestJSON = raw;
    try {
      const chests = JSON.parse(raw || '[]');
      goldenChestCount = Array.isArray(chests) ? chests.length : 0;
    } catch { goldenChestCount = 0; }
  }

  const nativeHypot = Math.hypot;
  const PICKUP_CLUSTER_TOLERANCE = 0.76;

  function refreshPickupTargets() {
    syncStageContext();

    if (!settings.autoPickup) {
      pickupTargets = [];
      return;
    }

    if (!gameCanvas || !gameCanvas.isConnected) {
      gameCanvas =
        document.querySelector('.viewport canvas') ||
        document.querySelector('canvas');
    }

    if (!gameCanvas) return;

    const raw = gameCanvas.dataset.pickupPresentation;
    const playerXRaw = gameCanvas.dataset.playerX;
    const playerZRaw = gameCanvas.dataset.playerZ;

    if (!raw || playerXRaw == null || playerZRaw == null) {
      pickupTargets = [];
      lastPickupJSON = null;
      lastPlayerX = null;
      lastPlayerZ = null;
      return;
    }

    if (
      raw === lastPickupJSON &&
      playerXRaw === lastPlayerX &&
      playerZRaw === lastPlayerZ
    ) return;

    lastPickupJSON = raw;
    lastPlayerX = playerXRaw;
    lastPlayerZ = playerZRaw;

    const playerX = Number(playerXRaw);
    const playerZ = Number(playerZRaw);

    if (!Number.isFinite(playerX) || !Number.isFinite(playerZ)) return;

    try {
      const entries = JSON.parse(raw);
      const next = [];

      for (const entry of entries) {
        const position = entry?.position;
        if (!Array.isArray(position) || position.length < 3) continue;

        const itemX = Number(position[0]);
        const itemZ = Number(position[2]);

        if (!Number.isFinite(itemX) || !Number.isFinite(itemZ)) continue;

        next.push({
          dx: playerX - itemX,
          dz: -playerZ - itemZ
        });
      }

      pickupTargets = next;
    } catch {
      pickupTargets = [];
    }
  }

  Math.hypot = function () {
    // 12/8 核心的正式收集路徑是 _C() -> m9.collectNear()。
    // 只在這個精確呼叫堆疊內把距離視為 0，讓原版逐件執行收集回呼；
    // 不受 pickupPresentation 最多 16 批快照限制，也不改寫物品種類或效果。
    if (settings.autoPickup && isBattleStage() && arguments.length === 2 &&
        Number.isFinite(arguments[0]) && Number.isFinite(arguments[1])) {
      const stack = String(new Error().stack || '').split('\n');
      if (bundleFrameName(stack[2]) === 'collectNear' &&
          bundleFrameName(stack[3]) === '_C') {
        pickupStats.directChecks++;
        return 0;
      }
    }
    // 舊版一般掉落物仍只在遊戲 collectNear() 的距離計算中放寬；
    // 黃金寶箱已改由 J9.update() 的原生寶箱資料流程收納，不再改寫距離結果。
    if (
      settings.autoPickup &&
      arguments.length === 2 &&
      pickupTargets.length
    ) {
      const dx = Number(arguments[0]);
      const dz = Number(arguments[1]);

      if (Number.isFinite(dx) && Number.isFinite(dz)) {
        for (const target of pickupTargets) {
          if (
            Math.abs(dx - target.dx) <= PICKUP_CLUSTER_TOLERANCE &&
            Math.abs(dz - target.dz) <= PICKUP_CLUSTER_TOLERANCE
          ) {
            const stack = new Error().stack || '';
            if (stack.includes('collectNear')) return 0;
          }
        }
      }
    }

    return nativeHypot.apply(Math, arguments);
  };

  // =========================================================
  // 背景戰鬥與遊戲加速
  // =========================================================

  const nativeRAF = window.requestAnimationFrame.bind(window);
  const nativeCAF = window.cancelAnimationFrame.bind(window);
  const nativeSetTimeout = window.setTimeout.bind(window);
  const nativeClearTimeout = window.clearTimeout.bind(window);

  // 背景分頁的 requestAnimationFrame 可能被瀏覽器暫停；改用約 1 秒一次的
  // 定時器喚醒，再把這段時間拆成小步交給遊戲更新，避免整秒一次跳太大。
  const BACKGROUND_TICK_MS = 1000;

  const statesByCallback = new WeakMap();
  const scheduledFrames = new Map();
  const trackedGameStates = new Set();

  let nextFrameId = 1000000;
  let activePump = null;
  let gameLoopDetected = false;
  let rafCallbacksSeen = 0;

  const MAX_STEP_MS = 50;
  const MAX_REAL_ELAPSED_MS = 1000;
  const MAX_SIMULATION_MS_PER_FRAME = MAX_REAL_ELAPSED_MS * 10;
  const MAX_STEPS_PER_FRAME = Math.ceil(
    MAX_SIMULATION_MS_PER_FRAME / MAX_STEP_MS
  );

  // 背景頁的 interval 會被 Chrome 降頻，因此選牌主要靠 DOM 變更與
  // 遊戲更新迴圈觸發。背景掃描不做 200ms 節流，避免卡牌分批建立時漏掉。
  const CHOICE_SCAN_MIN_INTERVAL_MS = 80;
  let lastChoiceScanAt = -Infinity;
  let choiceScanQueued = false;

  function requestChoiceScan(force = false) {
    if (!isBattleStage()) return;
    if (!settings.autoSkillChoice && !settings.autoChestChoice) return;

    const now = performance.now();
    // 背景與前景使用相同的短間隔，避免大量 DOM 更新時重複掃描，
    // 同時不再讓背景掃描依賴遊戲 RAF 是否有持續呼叫。
    const minInterval = CHOICE_SCAN_MIN_INTERVAL_MS;
    if (!force && now - lastChoiceScanAt < minInterval) return;
    lastChoiceScanAt = now;

    try {
      scanCardChoices();
    } catch (error) {
      choiceStatus = '卡牌偵測錯誤：請查看主控台';
      console.warn('[卡牌自動選擇] 掃描錯誤：', error);
    }
  }

  function queueChoiceScan() {
    if (choiceScanQueued) return;
    choiceScanQueued = true;
    queueMicrotask(() => {
      choiceScanQueued = false;
      requestChoiceScan(false);
    });
  }

  resetGameLoopClocks = function ({ resume = false } = {}) {
    const now = performance.now();
    const hidden = getRealHidden();

    for (const state of trackedGameStates) {
      // lastRealTime 是用來計算「真實經過多久」；simulatedTime 是交給遊戲的時鐘。
      // 兩者不能互相覆蓋，否則 10× 時 simulatedTime 會比真實時間快，切換時倒退。
      state.lastRealTime = now;
      state.pendingMs = 0;
      state.wasHidden = hidden;

      if (!Number.isFinite(state.simulatedTime)) {
        state.simulatedTime = Number.isFinite(state.lastDeliveredTimestamp)
          ? state.lastDeliveredTimestamp
          : now;
      }

      if (Number.isFinite(state.lastDeliveredTimestamp)) {
        state.simulatedTime = Math.max(
          state.simulatedTime,
          state.lastDeliveredTimestamp
        );
      }

      // 背景戰鬥關閉時，遊戲會收到 visibilitychange；在下一個 RAF 對齊，
      // 確保時間不早於遊戲自己的可見度恢復時間。
      if (resume && !hidden) state.resumePending = true;
    }
  };

  function isGameAnimationCallback(callback) {
    if (typeof callback !== 'function') return false;

    try {
      const source = Function.prototype.toString.call(callback);
      const schedulesNextFrame = /(?:window\.)?requestAnimationFrame\s*\(/.test(source);
      const callsUpdateFunction = /[A-Za-z_$][\w$]*\s*\([^)]*,[^)]*\)/.test(source);

      // 不再限定只能是短小、一定帶「.requestAnimationFrame」的函式；
      // 有些版本會用全域 requestAnimationFrame 或較長的包裝函式。
      return source.length < 1200 && schedulesNextFrame && callsUpdateFunction;
    } catch {
      return false;
    }
  }

  function invokeGameBatch(state, timestamps) {
    const context = {
      state,
      nextId: null,
      cancelled: false
    };

    activePump = context;

    try {
      for (const timestamp of timestamps) {
        // 最後一道保險：傳給遊戲的 RAF 時間戳絕不允許倒退或變成 NaN。
        const candidate = Number.isFinite(timestamp)
          ? timestamp
          : (Number.isFinite(state.lastDeliveredTimestamp)
            ? state.lastDeliveredTimestamp
            : performance.now());
        const safeTimestamp = Number.isFinite(state.lastDeliveredTimestamp)
          ? Math.max(candidate, state.lastDeliveredTimestamp)
          : candidate;

        state.lastDeliveredTimestamp = safeTimestamp;
        state.simulatedTime = Math.max(
          Number.isFinite(state.simulatedTime) ? state.simulatedTime : safeTimestamp,
          safeTimestamp
        );

        refreshPickupTargets();
        refreshGoldenChestDiagnostics();
        state.callback(safeTimestamp);
      }
    } finally {
      activePump = null;

      // 重要：背景戰鬥每次由定時器補幀後，也要掃描升級／寶箱卡牌。
      // 不再只依賴會被瀏覽器節流的 700ms setInterval。
      requestChoiceScan(true);

      if (
        context.nextId !== null &&
        !context.cancelled &&
        isBattleStage()
      ) {
        scheduleGameFrame(state, context.nextId);
      }
    }
  }

  function deliverScheduledGameFrame(record, timestamp) {
    const { id, state } = record;
    scheduledFrames.delete(id);

    if (state.pendingId === id) state.pendingId = null;
    if (record.cancelled) return;

    if (!isBattleStage()) {
      state.callback(timestamp);
      return;
    }

    pumpGameFrame(state, timestamp);
  }

  function scheduleGameFrame(state, forcedId) {
    const id = forcedId ?? ++nextFrameId;
    const useBackgroundTimer = getRealHidden() && settings.background;

    const record = {
      id,
      state,
      nativeId: null,
      scheduler: useBackgroundTimer ? 'timeout' : 'raf',
      cancelled: false
    };

    scheduledFrames.set(id, record);
    state.pendingId = id;

    if (useBackgroundTimer) {
      // 背景分頁不依賴 RAF；瀏覽器即使把 RAF 暫停，定時器仍可低頻喚醒。
      record.nativeId = nativeSetTimeout(
        () => deliverScheduledGameFrame(record, performance.now()),
        BACKGROUND_TICK_MS
      );
    } else {
      record.nativeId = nativeRAF(timestamp =>
        deliverScheduledGameFrame(record, timestamp)
      );
    }

    return id;
  }

  switchTrackedGameFramesToBackgroundTimers = function () {
    for (const state of trackedGameStates) {
      const id = state.pendingId;
      const record = id == null ? null : scheduledFrames.get(id);
      if (!record || record.scheduler !== 'raf') continue;

      record.cancelled = true;
      scheduledFrames.delete(id);
      nativeCAF(record.nativeId);
      if (state.pendingId === id) state.pendingId = null;
      scheduleGameFrame(state, id);
    }
  };

  wakeTrackedGameFrames = function () {
    for (const state of trackedGameStates) {
      const id = state.pendingId;
      const record = id == null ? null : scheduledFrames.get(id);
      if (!record || record.scheduler !== 'timeout') continue;

      record.cancelled = true;
      scheduledFrames.delete(id);
      nativeClearTimeout(record.nativeId);
      if (state.pendingId === id) state.pendingId = null;
      scheduleGameFrame(state, id);
    }
  };

  function pumpGameFrame(state, timestamp) {
    const previousRealTime = state.lastRealTime;
    const elapsed = previousRealTime == null
      ? 0
      : Math.max(0, timestamp - previousRealTime);

    state.lastRealTime = timestamp;
    const actuallyHidden = getRealHidden();

    if (!Number.isFinite(state.simulatedTime)) {
      state.simulatedTime = Number.isFinite(state.lastDeliveredTimestamp)
        ? state.lastDeliveredTimestamp
        : timestamp;
    }

    if (Number.isFinite(state.lastDeliveredTimestamp)) {
      state.simulatedTime = Math.max(
        state.simulatedTime,
        state.lastDeliveredTimestamp
      );
    }

    // 即使沒有收到 visibilitychange，也不能讓背景分頁繼續使用高倍率。
    if (actuallyHidden && settings.speedEnabled) {
      settings.speedEnabled = false;
      saveSettings();
    }

    // 背景功能關閉時暫停遊戲時間，但保留最後一個合成時間戳。
    if (actuallyHidden && !settings.background) {
      state.pendingMs = 0;
      state.wasHidden = true;
      invokeGameBatch(state, [state.simulatedTime]);
      return;
    }

    if (state.wasHidden && !actuallyHidden) {
      state.pendingMs = 0;
      state.wasHidden = false;
      if (!settings.background) state.resumePending = true;
    }

    // 只有背景功能關閉、且事件會交給遊戲處理時，才在恢復後對齊。
    // 使用 RAF 回呼當下的 performance.now()，確保不早於遊戲的恢復基準。
    if (state.resumePending && !actuallyHidden) {
      state.resumePending = false;
      state.pendingMs = 0;
      state.simulatedTime = Math.max(
        state.simulatedTime,
        Number.isFinite(state.lastDeliveredTimestamp)
          ? state.lastDeliveredTimestamp
          : timestamp,
        timestamp,
        performance.now()
      );
      invokeGameBatch(state, [state.simulatedTime]);
      return;
    }

    state.wasHidden = actuallyHidden;

    const needsCatchUp = settings.background || settings.speedEnabled;

    if (!needsCatchUp) {
      state.pendingMs = 0;
      state.simulatedTime += Math.min(elapsed, MAX_REAL_ELAPSED_MS);
      invokeGameBatch(state, [state.simulatedTime]);
      return;
    }

    // 前景可依設定加速；背景一律 1×，且每次最多補 1 秒真實時間。
    const multiplier = settings.speedEnabled && !actuallyHidden
      ? settings.speed
      : 1;
    const realElapsed = Math.min(elapsed, MAX_REAL_ELAPSED_MS);
    const frameBudget = Math.min(
      realElapsed * multiplier,
      MAX_SIMULATION_MS_PER_FRAME
    );

    // 不再用 timestamp - frameBudget 重設 simulatedTime。
    // 那個重設會把已加速的遊戲時間往回拉，令技能系統收到負 delta。
    state.pendingMs = frameBudget;

    if (state.pendingMs <= 0.01) {
      invokeGameBatch(state, [state.simulatedTime]);
      return;
    }

    const stepCount = Math.min(
      MAX_STEPS_PER_FRAME,
      Math.max(1, Math.ceil(state.pendingMs / MAX_STEP_MS))
    );

    const timestamps = [];

    for (
      let i = 0;
      i < stepCount && state.pendingMs > 0.01;
      i++
    ) {
      const step = Math.min(MAX_STEP_MS, state.pendingMs);
      state.pendingMs -= step;
      state.simulatedTime += step;
      timestamps.push(state.simulatedTime);
    }

    state.pendingMs = 0;

    if (!timestamps.length) timestamps.push(state.simulatedTime);
    invokeGameBatch(state, timestamps);
  }

  window.requestAnimationFrame = function (callback) {
    if (isBattleStage() && typeof callback === 'function') {
      rafCallbacksSeen++;
    }

    if (activePump && callback === activePump.state.callback) {
      if (activePump.nextId === null) {
        activePump.nextId = ++nextFrameId;
      }
      return activePump.nextId;
    }

    if (isBattleStage() && isGameAnimationCallback(callback)) {
      gameLoopDetected = true;

      let state = statesByCallback.get(callback);

      if (!state) {
        const now = performance.now();

        state = {
          callback,
          lastRealTime: now,
          simulatedTime: now,
          lastDeliveredTimestamp: now,
          pendingMs: 0,
          pendingId: null,
          wasHidden: getRealHidden(),
          resumePending: false
        };

        statesByCallback.set(callback, state);
        trackedGameStates.add(state);
      }

      if (state.pendingId !== null) return state.pendingId;
      return scheduleGameFrame(state);
    }

    return nativeRAF(callback);
  };

  window.cancelAnimationFrame = function (id) {
    if (activePump && activePump.nextId === id) {
      activePump.cancelled = true;
      activePump.nextId = null;
      return;
    }

    const record = scheduledFrames.get(id);

    if (record) {
      record.cancelled = true;
      scheduledFrames.delete(id);

      if (record.state.pendingId === id) {
        record.state.pendingId = null;
      }

      if (record.scheduler === 'timeout') {
        nativeClearTimeout(record.nativeId);
      } else {
        nativeCAF(record.nativeId);
      }
      return;
    }

    return nativeCAF(id);
  };

  // =========================================================
  // 技能／寶箱自訂卡牌
  // =========================================================

  let choiceStatus = '卡牌自動選擇：已關閉';
  let lastChoiceSignature = { skill: '', chest: '' };
  let lastChoiceAttemptAt = { skill: 0, chest: 0 };
  let lastChoiceAt = 0;

  function normalizeChoiceText(value) {
    return String(value || '')
      .replace(/[\s\u00a0]+/g, ' ')
      .trim()
      .toLocaleLowerCase();
  }

  function parseChoicePriority(value) {
    return String(value || '')
      .split(/[\r\n,，;；、|]+/)
      .map(normalizeChoiceText)
      .filter(Boolean)
      .slice(0, 80);
  }

  function isVisibleChoiceElement(element) {
    if (!element || !element.isConnected) return false;

    // 背景時，遊戲可能只把卡牌容器切成 display:none／hidden，
    // 但按鈕仍留在 DOM。HTMLElement.click() 仍可觸發其遊戲事件，
    // 因此不能因為背景 CSS 隱藏就把它當成不存在。
    if (getRealHidden() && settings.background) return true;

    const style = getComputedStyle(element);

    if (
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      Number(style.opacity) === 0
    ) return false;

    const rect = element.getBoundingClientRect();
    return rect.width > 2 && rect.height > 2;
  }

  function getChoiceLabel(element) {
    const imageAlt = Array.from(element.querySelectorAll('img[alt]'))
      .map(img => img.alt)
      .filter(Boolean)
      .join(' ');

    return normalizeChoiceText([
      element.getAttribute('aria-label'),
      element.getAttribute('title'),
      element.innerText,
      element.textContent,
      imageAlt
    ].filter(Boolean).join(' '));
  }

  function getChoiceNameCandidates(element) {
    if (!element) return [];

    const lines = [
      element.getAttribute('aria-label'),
      element.getAttribute('title'),
      element.dataset?.skillName,
      element.dataset?.card,
      element.dataset?.choice,
      ...Array.from(element.querySelectorAll('img[alt]'), img => img.alt),
      ...String(element.innerText || '').split(/[\r\n]+/),
      ...String(element.textContent || '').split(/[\r\n]+/)
    ];

    return [...new Set(lines.map(normalizeChoiceText).filter(Boolean))];
  }

  function getChoiceElementText(element) {
    if (!element) return '';
    return normalizeChoiceText([
      element.getAttribute('aria-label'),
      element.getAttribute('title'),
      element.innerText,
      element.textContent,
      ...Array.from(element.querySelectorAll('img[alt]'), img => img.alt)
    ].filter(Boolean).join(' '));
  }

  function choiceNameMatches(element, wanted) {
    if (!element || !wanted) return false;

    const candidates = getChoiceNameCandidates(element);
    if (candidates.includes(wanted)) return true;

    // aria-label 常把「卡名＋效果＋稀有度」合在一起。
    // 允許完整卡名出現在標籤或文字行中，但不做單字片段猜測，
    // 避免只輸入「盾」就誤選到其他盾系技能。
    const labels = [
      element.getAttribute('aria-label'),
      element.getAttribute('title'),
      element.innerText,
      element.textContent
    ].map(normalizeChoiceText).filter(Boolean);

    return labels.some(value =>
      value === wanted ||
      value.startsWith(wanted + ' ') ||
      value.includes(' ' + wanted + ' ') ||
      value.endsWith(' ' + wanted)
    );
  }

  function isSkillChoiceCard(element) {
    if (!isActionCard(element, 'skill')) return false;

    const text = getChoiceElementText(element);
    // 遊戲升級卡有「1 選擇／2 選擇」等操作文字。
    // 以這個操作文字為主要條件，不再要求特定標題或稀有度文字，
    // 避免背景分頁文字尚未更新時漏掉真正的卡牌按鈕。
    const hasPickAction = /\d+\s*(?:選擇|選取)/.test(text);
    const hasCardIdentity = !!(
      element.getAttribute('aria-label') ||
      element.getAttribute('title') ||
      element.querySelector('img[alt],img,svg')
    );
    return hasPickAction && hasCardIdentity;
  }

  function isActionCard(element, kind) {
    if (!isVisibleChoiceElement(element)) return false;
    if (element.disabled || element.getAttribute('aria-disabled') === 'true') return false;
    if (element.closest('#seal-survivors-helper-panel')) return false;

    const label = getChoiceLabel(element);
    if (label.length < 2 || label.length > 500) return false;
    if (/^(關閉|取消|確定|返回|繼續|繼續對話|略過|跳過|設定)$/i.test(label)) return false;
    if (/關閉|取消|確認重置|免費重置/.test(label)) return false;

    const cls = typeof element.className === 'string' ? element.className : '';
    const cardClass = /(card|choice|option|reward|upgrade|treasure|chest)/i.test(cls);
    const hasImage = !!element.querySelector('img,svg');
    const hasAria = !!element.getAttribute('aria-label');
    const hasCardData = element.hasAttribute('data-card') || element.hasAttribute('data-choice');

    if (kind === 'skill') {
      return element.matches('button,[role="button"]') &&
        (hasAria || cardClass || hasCardData);
    }

    const rect = element.getBoundingClientRect();
    const hiddenBackground = getRealHidden() && settings.background;
    const cardSized = hiddenBackground || (rect.width >= 72 &&
      rect.height >= 50 &&
      rect.width * rect.height >= 4500);

    return element.matches('button,[role="button"],[data-card],[data-choice]') &&
      cardSized &&
      (cardClass || hasCardData || hasImage || (hasAria && label.length >= 8));
  }

  function nativeUpgradeContext(kind) {
    const overlays = document.querySelectorAll('.game-upgrade-overlay');
    if (!overlays.length) return undefined; // 舊版介面使用原辨識邏輯
    for (const root of overlays) {
      if (root.hidden || root.dataset.cardState !== 'ready') continue;
      const cards = Array.from(root.querySelectorAll('button.game-upgrade-card[data-skill-id]'))
        .filter(el => !el.disabled && el.getAttribute('aria-disabled') !== 'true' &&
          (el.dataset.skillId.startsWith('universal-') === (kind === 'chest')));
      if (cards.length) return { root, cards };
    }
    return null; // 不是本類型、尚未 ready 或已關閉，不誤點其他視窗
  }

  function findSkillChoiceCards(chestContext = null) {
    const native = nativeUpgradeContext('skill');
    if (native !== undefined) return native;
    // 不依賴「SURVIVOR LEVEL UP」標題是否已顯示。
    // 背景分頁可能先更新卡牌按鈕、稍後才更新標題；只要找到帶有
    // 「數字＋選擇」的卡牌按鈕，就直接依自訂優先順序處理。
    // 但寶箱也會顯示「1 選擇／2 選擇」；必須先排除寶箱彈窗內的按鈕，
    // 避免技能自動選牌把寶箱獎勵當成技能卡。
    const selector =
      'button[aria-label],button[title],button,[role="button"]';
    const cards = Array.from(document.querySelectorAll(selector))
      .filter(isSkillChoiceCard)
      .filter(element => !chestContext || !chestContext.root.contains(element));

    return cards.length ? { root: document.body, cards } : null;
  }

  function looksLikeModal(element) {
    if (!element || !isVisibleChoiceElement(element)) return false;

    if (element.matches(
      '[role="dialog"],[aria-modal="true"],[data-radix-dialog-content]'
    )) return true;

    const cls = typeof element.className === 'string'
      ? element.className
      : '';

    if (/(modal|dialog|overlay|popup|reward|chest|treasure)/i.test(cls)) {
      return true;
    }

    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    const zIndex = Number.parseInt(style.zIndex, 10) || 0;

    return (
      (style.position === 'fixed' || style.position === 'absolute') &&
      rect.width >= Math.min(window.innerWidth * 0.3, 240) &&
      rect.height >= 100 &&
      zIndex >= 5
    );
  }

  function findChestChoiceCards() {
    const native = nativeUpgradeContext('chest');
    if (native !== undefined) return native;
    const modalSelector = [
      '[role="dialog"]',
      '[aria-modal="true"]',
      '[data-radix-dialog-content]',
      '[class*="modal"]',
      '[class*="dialog"]',
      '[class*="overlay"]',
      '[class*="popup"]',
      '[class*="reward"]',
      '[class*="chest"]',
      '[class*="treasure"]',
      'div',
      'section',
      'article'
    ].join(',');

    const panels = Array.from(
      document.querySelectorAll(modalSelector)
    ).filter(looksLikeModal).sort((a, b) => {
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      return (ra.width * ra.height) - (rb.width * rb.height);
    });

    for (const panel of panels) {
      const text = String(panel.innerText || panel.textContent || '')
        .replace(/[\s\u00a0]+/g, ' ')
        .trim();

      if (!text || text.length > 5000) continue;

      // 「選擇一張卡片」同時出現在真正的黃金寶箱視窗，不能拿來排除寶箱。
      // 只排除明確的升級視窗，再用寶箱／寶物關鍵字確認類型。
      if (/SURVIVOR LEVEL UP|倖存者升到/.test(text)) continue;
      if (!/(寶箱|寶物|戰利品|treasure|chest)/i.test(text)) continue;

      const cards = Array.from(
        panel.querySelectorAll(
          'button[aria-label],button,[role="button"],[data-card],[data-choice]'
        )
      ).filter(el => isActionCard(el, 'chest'));

      if (cards.length >= 2) return { root: panel, cards };
    }

    return null;
  }

  function runChoice(kind, context) {
    const isSkill = kind === 'skill';
    const priorityText = isSkill
      ? settings.skillPriority
      : settings.chestPriority;

    const priority = parseChoicePriority(priorityText);
    const title = isSkill ? '技能' : '寶箱';

    if (!priority.length) return `${title}：請先填入優先卡牌名稱`;

    const signature = context.cards.map(getChoiceLabel).join('||');
    if (!signature) return '';

    const now = Date.now();
    const retryDelay = getRealHidden() && settings.background ? 1200 : 650;
    if (
      lastChoiceSignature[kind] === signature &&
      now - lastChoiceAttemptAt[kind] < retryDelay
    ) return '';

    for (const wanted of priority) {
      const match = context.cards.find(el => choiceNameMatches(el, wanted));

      if (!match) continue;

      try {
        // 背景時卡牌可能被 CSS 隱藏，但仍是同一個遊戲按鈕；
        // 直接呼叫 click，不依賴滑鼠座標或前景焦點。
        match.click();
        lastChoiceSignature[kind] = signature;
        lastChoiceAttemptAt[kind] = now;
        lastChoiceAt = now;

        return `${title}：已送出「${wanted.slice(0, 38)}」，等待遊戲確認`;
      } catch (error) {
        // 點擊若失敗，不鎖住這組卡牌；下一次掃描仍可重試。
        lastChoiceSignature[kind] = '';
        lastChoiceAttemptAt[kind] = 0;
        console.warn(`[卡牌自動選擇] ${title}點擊失敗`, error);
        return `${title}：點擊失敗`;
      }
    }

    // 找不到指定名稱時不鎖定本次卡牌清單；後續 aria-label／文字更新後可再試。
    lastChoiceSignature[kind] = '';
    lastChoiceAttemptAt[kind] = 0;
    return `${title}：找到 ${context.cards.length} 張選項，但沒有符合優先清單的卡片；保留手動選擇`;
  }

  function scanCardChoices() {
    if (!isBattleStage()) {
      lastChoiceSignature.skill = '';
      lastChoiceSignature.chest = '';
      return;
    }

    const messages = [];

    // 同一輪只辨識一次寶箱彈窗：技能選牌必須排除其中的按鈕，
    // 而寶箱自動選牌則直接使用同一份辨識結果。
    const chestContext = (settings.autoSkillChoice || settings.autoChestChoice)
      ? findChestChoiceCards()
      : null;

    if (settings.autoSkillChoice) {
      const context = findSkillChoiceCards(chestContext);

      if (context) {
        const result = runChoice('skill', context);
        if (result) messages.push(result);
      } else {
        lastChoiceSignature.skill = '';
        lastChoiceAttemptAt.skill = 0;
      }
    } else {
      lastChoiceSignature.skill = '';
      lastChoiceAttemptAt.skill = 0;
    }

    if (settings.autoChestChoice) {
      const context = chestContext;

      if (context) {
        const result = runChoice('chest', context);
        if (result) messages.push(result);
      } else {
        lastChoiceSignature.chest = '';
        lastChoiceAttemptAt.chest = 0;
      }
    } else {
      lastChoiceSignature.chest = '';
      lastChoiceAttemptAt.chest = 0;
    }

    if (messages.length) {
      choiceStatus = messages.join('；');
    } else if (Date.now() - lastChoiceAt > 2500) {
      choiceStatus = (settings.autoSkillChoice || settings.autoChestChoice)
        ? '卡牌自動選擇：等待符合條件的選卡視窗'
        : '卡牌自動選擇：已關閉';
    }
  }

  // 選牌視窗可能早已存在，只在升級時切換 class/style/hidden。
  // 因此除了新增節點，也監聽顯示狀態、aria-label 與按鈕文字屬性。
  let choiceObserver = null;

  function mutationMayAffectChoices(record) {
    // 遊戲會重用同一批按鈕，只切換 hidden/class/style 或文字。
    // 背景時標題可能尚未寫入 DOM，因此任何頁面 DOM 變動都排程一次掃描；
    // requestChoiceScan 會節流，避免高頻重複執行。
    return !!record;
  }

  function startChoiceObserver() {
    if (choiceObserver || !document.documentElement) return;

    try {
      choiceObserver = new MutationObserver(records => {
        if (
          records.length &&
          (settings.autoSkillChoice || settings.autoChestChoice)
        ) queueChoiceScan();
      });
      choiceObserver.observe(document.documentElement, {
        childList: true,
        characterData: true,
        subtree: true,
        attributes: true,
        attributeFilter: [
          'class', 'style', 'hidden', 'aria-hidden', 'aria-label',
          'aria-expanded', 'aria-disabled', 'aria-pressed', 'aria-live',
          'title', 'disabled', 'data-state', 'data-card', 'data-choice', 'data-card-state', 'data-skill-id', 'data-skill-name'
        ]
      });
    } catch (error) {
      choiceObserver = null;
      console.warn('[卡牌自動選擇] 無法啟動即時選牌監聽：', error);
    }
  }

  // =========================================================
  // 控制面板
  // =========================================================

  let panelHost = null;
  let panelShadow = null;

  let panelStatus = null;
  let pickupStatus = null;
  let loopStatus = null;
  let choiceStatusNode = null;

  function updatePanel() {
    syncStageContext();
    if (!panelHost || !panelShadow) return;

    panelHost.style.display = isBattleStage() ? 'block' : 'none';

    for (const button of panelShadow.querySelectorAll('[data-toggle]')) {
      const key = button.dataset.toggle;
      const enabled = key === 'distanceOnly' ? distanceOnly.active() : !!settings[key];

      button.classList.toggle('on', enabled);

      const stateText = button.querySelector('.state');
      if (stateText) stateText.textContent = enabled ? '開' : '關';
    }

    for (const button of panelShadow.querySelectorAll('[data-speed]')) {
      const selected = Number(button.dataset.speed) === settings.speed;
      button.classList.toggle('selected', selected);
      button.disabled = !settings.speedEnabled;
    }

    if (panelStatus) {
      panelStatus.textContent = settings.speedEnabled
        ? `目前倍率 ${settings.speed}×`
        : '目前倍率 1×（未啟用加速）';
    }

    if (pickupStatus) {
      pickupStatus.textContent = !settings.autoPickup
        ? '自動吸取：已關閉'
        : pickupStats.directChecks
          ? `自動吸取：全物品收集已接管（${pickupStats.directChecks} 次距離判定）`
          : '自動吸取：等待遊戲收集流程';
    }

    const goldenChestStatus = panelShadow.querySelector('.line-golden-chest');
    if (goldenChestStatus) {
      const deferred = gameCanvas?.dataset?.chestDeferred === 'true';
      const pendingReward = !!gameCanvas?.dataset?.pendingChest;
      const details = [];
      if (goldenChestCount) details.push(`場上 ${goldenChestCount} 個`);
      if (goldenChestStats.stashed) details.push(`已自動收納 ${goldenChestStats.stashed} 個`);
      if (deferred) details.push('連技結束後開箱');
      else if (pendingReward) details.push('等待選牌');

      const message = !settings.autoGoldenChest
        ? '黃金寶箱吸取：關閉'
        : details.length
          ? `黃金寶箱吸取：${details.join('／')}`
          : goldenChestStats.recognized
            ? '黃金寶箱吸取：已接管，等待寶箱'
            : '黃金寶箱吸取：等待場上寶箱';
      if (goldenChestStatus.textContent !== message) goldenChestStatus.textContent = message;
    }

    const gameUpdateNode = panelShadow.querySelector('.line-game-update');
    if (gameUpdateNode) {
      gameUpdateNode.textContent = gameCoreStatus.message;
      gameUpdateNode.classList.toggle('warning', gameCoreStatus.state === 'changed' || gameCoreStatus.state === 'error');
    }
    const acknowledgeButton = panelShadow.querySelector('[data-ack-game-update]');
    if (acknowledgeButton) acknowledgeButton.hidden = gameCoreStatus.state !== 'changed';

    if (loopStatus) {
      loopStatus.textContent = gameLoopDetected
        ? (getRealHidden() && settings.background
          ? '背景戰鬥：已接管（定時補幀）'
          : '戰鬥更新迴圈：已接管')
        : (rafCallbacksSeen
          ? `戰鬥更新迴圈：尚未辨識（${rafCallbacksSeen} 個動畫回呼）`
          : '戰鬥更新迴圈：等待中');
    }

    const replaceStatus = panelShadow.querySelector('.line-chest-replace');
    if (replaceStatus) {
      const message = !settings.chestReplace ? '寶箱牌組替換：關閉' :
        Array.prototype.splice !== chestTypeSplice ? '寶箱牌組替換：攔截未啟用' :
        !settings.chestTargets.length ? '寶箱牌組替換：未指定卡牌（原版隨機）' :
        `寶箱牌組替換：${settings.chestTargets.map(id => CHEST_NAMES[id]).join('／')}｜已辨識 ${chestReplaceStats.draws} 張，替換 ${chestReplaceStats.replaced} 張`;
      if (replaceStatus.textContent !== message) replaceStatus.textContent = message;
    }
    for (const select of panelShadow.querySelectorAll('[data-chest-target]')) {
      select.disabled = !settings.chestReplace;
    }

    const mythicStatus = panelShadow.querySelector('.line-chest-mythic');
    if (mythicStatus) {
      const message = !settings.chestMythic ? '寶箱全神話：關閉' :
        Array.prototype[Symbol.iterator] !== chestRarityIterator ? '寶箱全神話：攔截未啟用' :
        `寶箱全神話：已開啟｜已處理 ${chestMythicStats.draws} 張`;
      if (mythicStatus.textContent !== message) mythicStatus.textContent = message;
    }
    const skillMythicStatus = panelShadow.querySelector('.line-skill-mythic');
    if (skillMythicStatus) {
      const message = !settings.skillMythic ? '技能強化全神話：關閉' :
        Array.prototype[Symbol.iterator] !== chestRarityIterator ? '技能強化全神話：攔截未啟用' :
        `技能強化全神話：已開啟｜已處理 ${skillMythicStats.draws} 張`;
      if (skillMythicStatus.textContent !== message) skillMythicStatus.textContent = message;
    }
    const distanceStatus = panelShadow.querySelector('.line-distance');
    if (distanceStatus) {
      const {search, hit, extra} = distanceOnly.stats;
      const message = !distanceOnly.active() ? '全圖距離：關閉' :
        (!search && !hit ? '全圖距離：已開啟，等待辨識玩家攻擊呼叫路徑' : `全圖距離：索敵 ${search}／命中篩選 ${hit}／放寬候選 ${extra}`);
      if (distanceStatus.textContent !== message) distanceStatus.textContent = message;
    }
    const motionStatus = panelShadow.querySelector('.line-choice-motion');
    if (motionStatus) {
      const message = !settings.skipChoiceAnimation ? '快速選牌：關閉' :
        !choiceMotion.active() ? '快速選牌：未接管，維持原版' :
        `快速選牌：已開啟／原生減少動態判定 ${choiceMotion.hits()} 次`;
      if (motionStatus.textContent !== message) motionStatus.textContent = message;
    }
    if (choiceStatusNode) {
      choiceStatusNode.textContent = choiceStatus;
    }
  }

  function createPanel() {
    if (panelHost || !document.documentElement) return;

    panelHost = document.createElement('div');
    panelHost.id = 'seal-survivors-helper-panel';

    panelHost.style.cssText = `
      position:fixed;
      top:14px;
      right:14px;
      z-index:2147483647;
      display:none;
    `;

    panelShadow = panelHost.attachShadow({ mode: 'open' });

    panelShadow.innerHTML = `
      <style>
        * { box-sizing:border-box; }

        .panel {
          width:292px;
          max-height:calc(100vh - 28px);
          display:flex;
          flex-direction:column;
          padding:0;
          border:1px solid rgba(218,194,145,.55);
          border-radius:12px;
          overflow:hidden;
          background:rgba(25,27,31,.96);
          color:#f4ead7;
          box-shadow:0 8px 28px rgba(0,0,0,.42);
          font:13px/1.45 Arial,"Microsoft JhengHei",sans-serif;
          backdrop-filter:blur(8px);
        }

        .head {
          display:flex;
          align-items:center;
          justify-content:space-between;
          padding:10px 12px;
          background:linear-gradient(110deg,#4b3928,#292b31);
          border-bottom:1px solid rgba(255,255,255,.1);
          cursor:move;
          touch-action:none;
          user-select:none;
        }

        .head strong {
          font-size:14px;
          letter-spacing:.3px;
          color:#ffe7b7;
        }

        .tag {
          font-size:10px;
          padding:2px 6px;
          border-radius:10px;
          background:#384e38;
          color:#c9efc6;
        }

        .body {
          padding:10px;
          display:grid;
          gap:8px;
          overflow-y:auto;
          min-height:0;
        }

        .priority-label {
          color:#e6d5b7;
          font-size:11px;
          margin:2px 1px -4px;
        }

        .priority-input {
          width:100%;
          min-height:58px;
          resize:vertical;
          border:1px solid #625c52;
          border-radius:7px;
          padding:7px 8px;
          outline:none;
          background:#202226;
          color:#f4ead7;
          font:12px/1.5 Arial,"Microsoft JhengHei",sans-serif;
        }

        .priority-input:focus { border-color:#d2ad6c; }
        .chest-target {
          width:100%; padding:7px 8px; border:1px solid #625c52;
          border-radius:7px; background:#202226; color:#f4ead7;
          font:12px/1.5 Arial,"Microsoft JhengHei",sans-serif;
        }
        .chest-target:disabled { opacity:.5; }

        .hint {
          color:#a9a092;
          font-size:10px;
          margin-top:-5px;
        }

        .toggle {
          width:100%;
          display:flex;
          align-items:center;
          justify-content:space-between;
          gap:8px;
          padding:8px 9px;
          border:1px solid #55504a;
          border-radius:8px;
          background:#303238;
          color:#eee5d8;
          text-align:left;
          cursor:pointer;
        }

        .toggle.on {
          border-color:#819e68;
          background:#344333;
        }

        .state {
          min-width:31px;
          text-align:center;
          padding:2px 5px;
          border-radius:6px;
          background:#575b62;
          color:#fff;
          font-weight:700;
          font-size:11px;
        }

        .toggle.on .state {
          background:#719653;
          color:#fff;
        }

        .caption {
          margin:2px 1px 0;
          color:#c5b9a6;
          font-size:11px;
        }

        .speeds {
          display:grid;
          grid-template-columns:repeat(5,1fr);
          gap:5px;
        }

        .speeds button {
          padding:7px 0;
          border:1px solid #625c52;
          border-radius:7px;
          background:#34363c;
          color:#eee;
          cursor:pointer;
          font-weight:700;
        }

        .speeds button.selected {
          border-color:#e0bd79;
          background:#6a5030;
          color:#fff0c9;
        }

        .speeds button:disabled {
          opacity:.38;
          cursor:not-allowed;
        }

        .status {
          padding:7px 8px;
          border-radius:7px;
          background:#202226;
          color:#bfc3c9;
          font-size:10px;
          line-height:1.6;
          overflow-wrap:anywhere;
        }

        .line-game-update.warning {
          color:#ff9b8f;
          font-weight:700;
        }

        .game-update-ack {
          display:block;
          width:100%;
          padding:6px 8px;
          border:1px solid #9a6d42;
          border-radius:6px;
          background:#4b3828;
          color:#ffe2b8;
          font-size:10px;
          cursor:pointer;
        }

        .game-update-ack[hidden] { display:none; }

        .foot {
          padding:0 10px 9px;
          color:#928d84;
          font-size:10px;
        }
      </style>

      <section class="panel">
        <header class="head">
          <strong>戰鬥地圖輔助控制</strong>
          <span class="tag">2.5.1</span>
        </header>

        <div class="body">

          <button class="toggle" data-toggle="autoPickup">
            <span>自動吸取全部掉落物</span>
            <span class="state">開</span>
          </button>

          <button class="toggle" data-toggle="autoGoldenChest">
            <span>全圖吸取黃金寶箱</span>
            <span class="state">關</span>
          </button>
          <div class="hint">全圖自動收納；仍由原版處理開箱費用、能力上限及連技結束後開箱。</div>

          <button class="toggle" data-toggle="background">
            <span>切換分頁仍持續戰鬥</span>
            <span class="state">開</span>
          </button>

          <button class="toggle" data-toggle="speedEnabled">
            <span>啟用遊戲加速</span>
            <span class="state">關</span>
          </button>

          <button class="toggle" data-toggle="distanceOnly">
            <span>普攻／連續技全圖距離</span>
            <span class="state">關</span>
          </button>
          <div class="hint">僅放寬普攻／連技距離；目標數量、角度、傷害與消耗維持原版。切換地圖後預設關閉；已相容 12/08 新版戰鬥核心。</div>

          <button class="toggle" data-toggle="skipChoiceAnimation">
            <span>跳過升級／寶箱選牌動畫</span>
            <span class="state">關</span>
          </button>
          <div class="hint">跳過原版選牌進退場及升級等待；不改卡牌效果或戰鬥速度。下次選牌生效。</div>

          <button class="toggle" data-toggle="autoSkillChoice">
            <span>技能卡牌自動選擇</span>
            <span class="state">關</span>
          </button>

          <button class="toggle" data-toggle="skillMythic">
            <span>技能／連續技強化卡全部神話</span><span class="state">關</span>
          </button>
          <div class="hint">新抽出的技能強化及連續技卡使用神話數值；首次習得仍為一般，精煉照原版。</div>

          <div class="priority-label">技能優先清單（由上到下）</div>
          <textarea class="priority-input" data-priority="skill"
            rows="3" placeholder="每行輸入一張技能卡名稱"></textarea>
          <div class="hint">輸入完整卡牌名稱；名稱完整相同才會點擊，沒有符合項目就保留手動。</div>

          <button class="toggle" data-toggle="autoChestChoice">
            <span>寶箱卡牌自動選擇</span>
            <span class="state">關</span>
          </button>

          <div class="priority-label">寶箱優先清單（由上到下）</div>
          <textarea class="priority-input" data-priority="chest"
            rows="3" placeholder="每行輸入一張寶箱獎勵名稱"></textarea>
          <div class="hint">輸入完整獎勵名稱；名稱完整相同才會點擊，且需偵測到真正寶箱彈窗。</div>

          <button class="toggle" data-toggle="chestReplace">
            <span>寶箱牌組種類替換</span><span class="state">關</span>
          </button>
          <div class="priority-label">指定出現的卡牌（最多三種）</div>
          <select class="chest-target" data-chest-target="0" aria-label="第一優先卡牌"></select>
          <select class="chest-target" data-chest-target="1" aria-label="第二優先卡牌"></select>
          <select class="chest-target" data-chest-target="2" aria-label="第三優先卡牌"></select>
          <div class="hint">優先出現指定種類；不足時隨機補牌。保留四種能力限制，不會自動選牌。</div>

          <button class="toggle" data-toggle="chestMythic">
            <span>寶箱卡牌全部神話</span><span class="state">關</span>
          </button>
          <div class="hint">只影響新開寶箱的所有卡牌品質；種類依原設定，數值使用原版神話卡。</div>

          <div class="caption">選擇倍率（前景生效；背景分頁自動降至 1×）</div>

          <div class="speeds">
            <button type="button" data-speed="1">1×</button>
            <button type="button" data-speed="2">2×</button>
            <button type="button" data-speed="3">3×</button>
            <button type="button" data-speed="4">4×</button>
            <button type="button" data-speed="5">5×</button>
            <button type="button" data-speed="6">6×</button>
            <button type="button" data-speed="7">7×</button>
            <button type="button" data-speed="8">8×</button>
            <button type="button" data-speed="9">9×</button>
            <button type="button" data-speed="10">10×</button>
          </div>

          <div class="status">
            <div class="line-speed">目前倍率 1×（未啟用加速）</div>
            <div class="line-pickup">自動吸取：等待掉落座標</div>
            <div class="line-golden-chest">黃金寶箱吸取：關閉</div>
            <div class="line-loop">戰鬥更新迴圈：等待中</div>
            <div class="line-game-update">遊戲核心：等待偵測</div>
            <button type="button" class="game-update-ack" data-ack-game-update hidden>已檢查，將目前核心設為基準</button>
            <div class="line-choice">卡牌自動選擇：已關閉</div>
            <div class="line-choice-motion">快速選牌：關閉</div>
            <div class="line-distance">全圖距離：關閉</div>
            <div class="line-chest-replace">寶箱牌組替換：關閉</div>
            <div class="line-chest-mythic">寶箱全神話：關閉</div>
            <div class="line-skill-mythic">技能強化全神話：關閉</div>
          </div>
        </div>

        <div class="foot">
          設定會自動儲存；拖曳標題列可移動面板
        </div>
      </section>
    `;

    document.documentElement.appendChild(panelHost);
    syncChoiceMotionStyle();
    startChoiceObserver();

    panelStatus = panelShadow.querySelector('.line-speed');
    pickupStatus = panelShadow.querySelector('.line-pickup');
    loopStatus = panelShadow.querySelector('.line-loop');
    choiceStatusNode = panelShadow.querySelector('.line-choice');

    const skillInput = panelShadow.querySelector('[data-priority="skill"]');
    const chestInput = panelShadow.querySelector('[data-priority="chest"]');

    skillInput.value = settings.skillPriority;
    chestInput.value = settings.chestPriority;

    const savePriority = event => {
      const kind = event.target.dataset.priority;

      if (kind === 'skill') {
        settings.skillPriority = event.target.value.slice(0, 2000);
        lastChoiceSignature.skill = '';
        lastChoiceAttemptAt.skill = 0;
      } else if (kind === 'chest') {
        settings.chestPriority = event.target.value.slice(0, 2000);
        lastChoiceAttemptAt.chest = 0;
        lastChoiceSignature.chest = '';
      }

      saveSettings();
    };

    skillInput.addEventListener('input', savePriority);
    chestInput.addEventListener('input', savePriority);

    const chestSelects = Array.from(panelShadow.querySelectorAll('[data-chest-target]'));
    for (const select of chestSelects) {
      const blank = document.createElement('option');
      blank.value = ''; blank.textContent = '隨機／不指定';
      select.appendChild(blank);
      for (const [id, name] of Object.entries(CHEST_NAMES)) {
        const option = document.createElement('option');
        option.value = id; option.textContent = name;
        select.appendChild(option);
      }
    }
    const syncChestSelects = () => chestSelects.forEach((el, i) => {
      el.value = settings.chestTargets[i] || '';
    });
    syncChestSelects();
    for (const select of chestSelects) select.addEventListener('change', () => {
      settings.chestTargets = normalizeChestTargets(chestSelects.map(el => el.value));
      syncChestSelects();
      saveSettings();
      updatePanel();
    });

    panelShadow.addEventListener('click', event => {
      const acknowledgeButton = event.target.closest('[data-ack-game-update]');
      if (acknowledgeButton) {
        acknowledgeGameCoreUpdate();
        return;
      }

      const toggle = event.target.closest('[data-toggle]');

      if (toggle) {
        const key = toggle.dataset.toggle;
        if (key === 'distanceOnly') {
          const wanted = !distanceOnly.active();
          if (wanted && !distanceOnly.set(true)) console.warn('[全圖距離] 未能啟用，維持原版。');
          else if (!wanted) distanceOnly.set(false);
          updatePanel();
          return;
        }
        settings[key] = !settings[key];
        if (key === 'skipChoiceAnimation') syncChoiceMotionStyle();
        if (key === 'chestMythic') chestMythicStats.draws = 0;
        if (key === 'skillMythic') skillMythicStats.draws = 0;
        if (key === 'chestReplace') {
          chestReplaceStats.draws = chestReplaceStats.replaced = 0;
          chestReplaceStats.last = '';
        }

        if (key === 'background' || key === 'speedEnabled') {
          resetGameLoopClocks();
        }

        if (key === 'autoGoldenChest') {
          resetGoldenChestDiagnostics();
          refreshGoldenChestDiagnostics();
        }

        if (key === 'autoPickup') {
          pickupTargets = [];
          lastPickupJSON = null;
          lastPlayerX = null;
          lastPlayerZ = null;
          pickupStats.directChecks = 0;
        }

        if (key === 'autoSkillChoice') {
          lastChoiceSignature.skill = '';
          lastChoiceAttemptAt.skill = 0;
          choiceStatus = settings.autoSkillChoice
            ? '技能：已開啟，等待選卡視窗'
            : '技能：已關閉';
        }

        if (key === 'autoChestChoice') {
          lastChoiceSignature.chest = '';
          lastChoiceAttemptAt.chest = 0;
          choiceStatus = settings.autoChestChoice
            ? '寶箱：已開啟，等待獎勵視窗'
            : '寶箱：已關閉';
        }

        saveSettings();
        updatePanel();
        return;
      }

      const speedButton = event.target.closest('[data-speed]');

      if (speedButton) {
        settings.speed = Number(speedButton.dataset.speed);
        settings.speedEnabled = true;
        resetGameLoopClocks();
        saveSettings();
        updatePanel();
      }
    });

    const header = panelShadow.querySelector('.head');
    let drag = null;

    header.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;

      const rect = panelHost.getBoundingClientRect();

      drag = {
        x: event.clientX,
        y: event.clientY,
        left: rect.left,
        top: rect.top
      };

      header.setPointerCapture(event.pointerId);
    });

    header.addEventListener('pointermove', event => {
      if (!drag) return;

      panelHost.style.left =
        `${Math.max(0, drag.left + event.clientX - drag.x)}px`;

      panelHost.style.top =
        `${Math.max(0, drag.top + event.clientY - drag.y)}px`;

      panelHost.style.right = 'auto';
    });

    const stopDrag = () => {
      drag = null;
    };

    header.addEventListener('pointerup', stopDrag);
    header.addEventListener('pointercancel', stopDrag);

    updatePanel();
  }

  // 盡早監聽遊戲 UI；不必等輔助面板建立後才開始偵測。
  startChoiceObserver();
  document.addEventListener('DOMContentLoaded', startChoiceObserver, { once: true });

  const panelTimer = setInterval(() => {
    if (!panelHost) {
      createPanel();
    } else {
      updatePanel();
    }

    if (panelHost && document.documentElement) {
      clearInterval(panelTimer);
    }
  }, 100);

  setInterval(() => {
    if (!isBattleStage() || gameCoreCheckStarted) return;
    const bundleURL = findGameBundleURL();
    if (bundleURL) checkGameCoreUpdate(bundleURL);
  }, 2000);

  setInterval(() => {
    if (!gameCanvas || !gameCanvas.isConnected) {
      gameCanvas =
        document.querySelector('.viewport canvas') ||
        document.querySelector('canvas');
    }

    refreshGoldenChestDiagnostics();
    requestChoiceScan(getRealHidden() && settings.background);
    updatePanel();
  }, 300);

  console.info(
    '[戰鬥地圖輔助] 2.5.1 已載入。遊戲核心變動偵測與 1～10 倍速已啟用。'
  );
})();