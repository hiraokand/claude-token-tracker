// ── popup.js ──────────────────────────────────────────────
// 拡張機能アイコンをクリックしたときに表示されるダッシュボード

const WINDOW_MINS = 300;

function fmtTime(ms) {
  if (!ms) return '—';
  return new Date(ms).toLocaleString('ja-JP', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}
function fmtHM(mins) {
  if (mins === null || isNaN(mins) || mins < 0) return '0m';
  const h = Math.floor(mins / 60);
  const m = Math.round(mins % 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}
function colorVal(pct) {
  if (pct >= 90) return '#ff4d6a';
  if (pct >= 70) return '#ffb84d';
  return '#4dffaa';
}
function colorClass(pct) {
  if (pct >= 90) return 'danger';
  if (pct >= 70) return 'warn';
  return 'safe';
}

function showStatus(msg, type = 'info') {
  const el = document.getElementById('statusMsg');
  el.className = 'status-msg ' + type;
  el.textContent = msg;
  if (type === 'success') setTimeout(() => { el.textContent = ''; el.className = ''; }, 3000);
}

function render(data) {
  const entries = data?.entries || [];

  if (entries.length === 0) {
    document.getElementById('mainPct').textContent = '—';
    document.getElementById('lastUpdated').textContent = 'まだ記録がありません';
    document.getElementById('pctDisplay').textContent = '—';
    document.getElementById('resetRemain').textContent = '—';
    document.getElementById('burnRate').textContent = '—';
    document.getElementById('timelineContent').innerHTML =
      '<div class="tl-row"><span class="label">記録なし</span><span class="val">—</span></div>';
    drawSparkline([]);
    return;
  }

  const latest = entries[entries.length - 1];
  const sp = latest.sessionPct;
  const now = Date.now();
  const minsLeft = Math.max(0, (latest.resetAt - now) / 60000);

  // Main pct
  const mainEl = document.getElementById('mainPct');
  mainEl.textContent = sp.toFixed(1) + '%';
  mainEl.style.color = colorVal(sp);
  mainEl.style.fontFamily = 'monospace';

  document.getElementById('lastUpdated').textContent =
    `最終更新: ${fmtTime(latest.timestamp)}${latest.auto ? ' (auto)' : ''}`;

  // Gauge
  const pctEl = document.getElementById('pctDisplay');
  pctEl.textContent = sp.toFixed(1) + '%';
  pctEl.className = 'pct-display ' + colorClass(sp);
  const fill = document.getElementById('gaugeFill');
  fill.style.width = Math.min(sp, 100) + '%';
  fill.style.background = `linear-gradient(90deg, var(--accent), ${colorVal(sp)})`;

  // Reset remain
  document.getElementById('resetRemain').textContent = fmtHM(minsLeft);

  // Burn rate
  let burnRate = null;
  if (entries.length >= 2) {
    const prev = entries[entries.length - 2];
    const dtHr = (latest.timestamp - prev.timestamp) / 3600000;
    if (dtHr > 0.005) burnRate = (latest.sessionPct - prev.sessionPct) / dtHr;
  }
  document.getElementById('burnRate').textContent =
    burnRate !== null ? burnRate.toFixed(1) : '—';

  // Exhaust prediction
  let exhaustAt = null;
  if (burnRate && burnRate > 0) {
    exhaustAt = now + ((100 - sp) / burnRate) * 3600000;
  }

  // Timeline
  let tlHtml = '';
  tlHtml += `<div class="tl-row"><span class="label">📍 現在</span><span class="val color-accent3">${sp.toFixed(1)}%</span></div>`;
  if (exhaustAt) {
    const beforeReset = exhaustAt < latest.resetAt;
    tlHtml += `<div class="tl-row">
      <span class="label">${beforeReset ? '⚡ 上限到達' : '✅ 上限到達'}</span>
      <span class="val ${beforeReset ? 'color-danger' : 'color-safe'}">${new Date(exhaustAt).toLocaleTimeString('ja-JP',{hour:'2-digit',minute:'2-digit'})}</span>
    </div>`;
  } else if (entries.length < 2) {
    tlHtml += `<div class="tl-row"><span class="label">予測</span><span class="val" style="color:var(--text-dim)">2回以上の記録が必要</span></div>`;
  }
  tlHtml += `<div class="tl-row">
    <span class="label">🔄 リセット</span>
    <span class="val color-accent3">${new Date(latest.resetAt).toLocaleTimeString('ja-JP',{hour:'2-digit',minute:'2-digit'})}</span>
  </div>`;
  if (latest.weeklyPct !== null && latest.weeklyPct !== undefined) {
    tlHtml += `<div class="tl-row">
      <span class="label">📅 週間</span>
      <span class="val">${latest.weeklyPct}%</span>
    </div>`;
  }
  document.getElementById('timelineContent').innerHTML = tlHtml;

  drawSparkline(entries);
}

function drawSparkline(entries) {
  const canvas = document.getElementById('sparkline');
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  if (entries.length < 2) {
    ctx.fillStyle = '#444455';
    ctx.font = '10px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('データを集積中...', W/2, H/2 + 3);
    return;
  }

  const times = entries.map(e => e.timestamp);
  const minT = Math.min(...times), maxT = Math.max(...times);
  const pad = { t: 4, b: 4, l: 4, r: 4 };
  const iW = W - pad.l - pad.r, iH = H - pad.t - pad.b;

  const tx = t => pad.l + (maxT === minT ? iW/2 : ((t-minT)/(maxT-minT))*iW);
  const ty = v => pad.t + iH - (v/100)*iH;

  // 70% line
  ctx.strokeStyle = 'rgba(255,184,77,0.2)';
  ctx.setLineDash([2, 2]);
  ctx.beginPath();
  ctx.moveTo(pad.l, ty(70)); ctx.lineTo(W-pad.r, ty(70));
  ctx.stroke();
  ctx.setLineDash([]);

  // Area
  const grad = ctx.createLinearGradient(0, pad.t, 0, H-pad.b);
  grad.addColorStop(0, 'rgba(124,106,255,0.4)');
  grad.addColorStop(1, 'rgba(124,106,255,0)');
  ctx.beginPath();
  ctx.moveTo(tx(times[0]), ty(0));
  entries.forEach(e => ctx.lineTo(tx(e.timestamp), ty(e.sessionPct)));
  ctx.lineTo(tx(times[times.length-1]), ty(0));
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  // Line
  ctx.beginPath();
  entries.forEach((e, i) => i === 0
    ? ctx.moveTo(tx(e.timestamp), ty(e.sessionPct))
    : ctx.lineTo(tx(e.timestamp), ty(e.sessionPct)));
  ctx.strokeStyle = '#7c6aff';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Last point
  const last = entries[entries.length-1];
  ctx.beginPath();
  ctx.arc(tx(last.timestamp), ty(last.sessionPct), 3, 0, Math.PI*2);
  ctx.fillStyle = colorVal(last.sessionPct);
  ctx.fill();
}

// ── データ取得 ────────────────────────────────────────────
function loadData() {
  chrome.runtime.sendMessage({ type: 'GET_ALL' }, (data) => {
    if (chrome.runtime.lastError) {
      showStatus('読み込みエラー: ' + chrome.runtime.lastError.message, 'error');
      return;
    }
    render(data);
  });
}

// ── 今すぐ取得ボタン ──────────────────────────────────────
document.getElementById('btnFetch').addEventListener('click', () => {
  const btn = document.getElementById('btnFetch');
  btn.disabled = true;
  btn.textContent = '⟳ 取得中...';
  showStatus('claude.ai から取得中...', 'info');

  chrome.runtime.sendMessage({ type: 'FETCH_NOW' }, (result) => {
    btn.disabled = false;
    btn.textContent = '⟳ 今すぐ取得';
    if (!result) {
      showStatus('応答がありませんでした', 'error');
      return;
    }
    if (result.ok) {
      showStatus('✅ 取得成功！', 'success');
      loadData();
    } else {
      showStatus('❌ ' + (result.error || '取得失敗'), 'error');
    }
  });
});

// ── 詳細画面ボタン ────────────────────────────────────────
document.getElementById('btnDashboard').addEventListener('click', () => {
  // TRACKER_URL を popup から開く（GitHub Pagesがあれば）
  chrome.storage.local.get('tracker_url', (res) => {
    const url = res.tracker_url;
    if (url) {
      chrome.tabs.create({ url });
    } else {
      // URLが設定されていない場合は設定を促す
      const newUrl = prompt('トラッカーページのURLを入力してください\n(例: https://yourname.github.io/claude-token-tracker/)\n\n空欄でキャンセル');
      if (newUrl) {
        chrome.storage.local.set({ tracker_url: newUrl }, () => {
          chrome.tabs.create({ url: newUrl });
        });
      }
    }
  });
});

// ── 初期化 ────────────────────────────────────────────────
loadData();
