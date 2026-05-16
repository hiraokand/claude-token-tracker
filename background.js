// ── background.js ─────────────────────────────────────────
// 30分おきに claude.ai/settings をfetchして使用量を自動取得・保存する

const ALARM_NAME = 'claude_usage_fetch';
const INTERVAL_MINUTES = 30;
const STORAGE_KEY = 'claude_tracker_v2';

// ── インストール時・起動時にアラーム設定 ──────────────────
chrome.runtime.onInstalled.addListener(() => {
  setupAlarm();
  fetchUsageData(); // インストール直後に1回取得
  console.log('[Claude Tracker] インストール完了。30分ごとに自動取得します。');
});

chrome.runtime.onStartup.addListener(() => {
  setupAlarm();
});

function setupAlarm() {
  chrome.alarms.clearAll(() => {
    chrome.alarms.create(ALARM_NAME, {
      delayInMinutes: 1,
      periodInMinutes: INTERVAL_MINUTES
    });
  });
}

// ── アラーム発火時に取得 ─────────────────────────────────
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAME) fetchUsageData();
});

// ── popup.html からのメッセージ ──────────────────────────
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'FETCH_NOW') {
    fetchUsageData().then(result => sendResponse(result));
    return true;
  }
  if (msg.type === 'GET_ALL') {
    chrome.storage.local.get(STORAGE_KEY, (result) => {
      sendResponse(result[STORAGE_KEY] || { entries: [] });
    });
    return true;
  }
  if (msg.type === 'CLEAR_ALL') {
    chrome.storage.local.set({ [STORAGE_KEY]: { entries: [] } }, () => {
      sendResponse({ ok: true });
    });
    return true;
  }
});

// ── メイン: claude.ai/settings を fetch して使用量を取得 ──
async function fetchUsageData() {
  console.log('[Claude Tracker] 取得開始...');

  try {
    const response = await fetch('https://claude.ai/settings', {
      credentials: 'include',
      headers: {
        'Accept': 'text/html,application/xhtml+xml',
        'Cache-Control': 'no-cache'
      }
    });

    if (!response.ok) {
      console.warn('[Claude Tracker] fetch失敗:', response.status);
      if (response.status === 401 || response.status === 403) {
        notifyLoginRequired();
      }
      return { ok: false, error: `HTTP ${response.status}` };
    }

    const html = await response.text();
    const data = parseUsageFromHtml(html);

    if (data.sessionPct === null) {
      console.warn('[Claude Tracker] 使用量データを検出できませんでした');
      console.log('[Claude Tracker] HTMLサイズ:', html.length);
      return { ok: false, error: 'データを検出できませんでした。claude.aiにログインしているか確認してください。' };
    }

    await saveEntry(data);
    console.log('[Claude Tracker] 保存完了:', data);
    return { ok: true, data };

  } catch (err) {
    console.error('[Claude Tracker] エラー:', err);
    return { ok: false, error: err.message };
  }
}

// ── HTMLから使用量を解析 ──────────────────────────────────
function parseUsageFromHtml(html) {
  const result = { sessionPct: null, resetRemainMins: null, weeklyPct: null };

  // HTMLタグを除去してテキストだけにする
  const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

  const pctMatches = [...text.matchAll(/(\d+(?:\.\d+)?)\s*%\s*used/gi)];
  if (pctMatches.length > 0) {
    result.sessionPct = parseFloat(pctMatches[0][1]);
    if (pctMatches.length > 1) result.weeklyPct = parseFloat(pctMatches[1][1]);
  }

  const resetFull = text.match(/[Rr]esets?\s+in\s+(\d+)\s*hr[s]?\s+(\d+)\s*min/i);
  if (resetFull) {
    result.resetRemainMins = parseInt(resetFull[1]) * 60 + parseInt(resetFull[2]);
  } else {
    const minOnly = text.match(/[Rr]esets?\s+in\s+(\d+)\s*min/i);
    if (minOnly) result.resetRemainMins = parseInt(minOnly[1]);
    const hrOnly = text.match(/[Rr]esets?\s+in\s+(\d+)\s*hr[s]?(?!\s+\d)/i);
    if (hrOnly && !minOnly) result.resetRemainMins = parseInt(hrOnly[1]) * 60;
  }

  return result;
}

// ── chrome.storage.local に保存 ───────────────────────────
async function saveEntry(data) {
  const now = Date.now();
  const resetRemainMins = data.resetRemainMins ?? 0;
  const resetAt = now + resetRemainMins * 60 * 1000;
  const entry = {
    timestamp: now,
    sessionPct: data.sessionPct,
    resetRemainMins,
    resetAt,
    weeklyPct: data.weeklyPct,
    auto: true
  };

  return new Promise((resolve) => {
    chrome.storage.local.get(STORAGE_KEY, (result) => {
      const stored = result[STORAGE_KEY] || { entries: [] };
      stored.entries = stored.entries || [];
      stored.entries.push(entry);
      if (stored.entries.length > 500) stored.entries = stored.entries.slice(-500);
      chrome.storage.local.set({ [STORAGE_KEY]: stored }, resolve);
    });
  });
}

// ── ログイン切れ通知 ─────────────────────────────────────
function notifyLoginRequired() {
  try {
    chrome.notifications.create({
      type: 'basic',
      iconUrl: 'icon.png',
      title: 'Claude Tracker',
      message: 'claude.aiにログインしてください。自動取得が一時停止しています。'
    });
  } catch (e) {
    console.warn('通知失敗', e);
  }
}
