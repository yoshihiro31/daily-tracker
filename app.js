(() => {
  'use strict';

  const STORAGE_RECORDS = 'yorumeshi_records';
  const STORAGE_BASELINE = 'yorumeshi_baseline_date';
  const APP_ID = 'yorumeshi-check';
  const DATA_VERSION = 1;

  const JUDGEMENT_LABELS = { 3: '勝ち', 2: 'セーフ', 1: '崩れ気味', 0: '事故' };
  const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];
  const PERIOD_DAYS = { '1m': 30, '3m': 91, '6m': 183, '1y': 366 };

  let records = loadRecords();
  let currentDate = todayISO();
  let currentPeriod = '1m';

  // ---------- date helpers ----------

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function todayISO() {
    const d = new Date();
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function dateToDayNum(dateStr) {
    const [y, m, d] = dateStr.split('-').map(Number);
    return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
  }

  function dayNumToDate(dayNum) {
    const d = new Date(dayNum * 86400000);
    return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
  }

  function daysInMonthCount(year, month) {
    return new Date(Date.UTC(year, month, 0)).getUTCDate();
  }

  function firstWeekdayOfMonth(year, month) {
    return new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  }

  function formatHeaderDate(dateStr) {
    const [y, m, d] = dateStr.split('-').map(Number);
    const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    return `${y}/${pad2(m)}/${pad2(d)}（${WEEKDAYS[wd]}）`;
  }

  function formatSlashDate(dateStr) {
    const [y, m, d] = dateStr.split('-').map(Number);
    return `${y}/${pad2(m)}/${pad2(d)}`;
  }

  function formatShortMD(dateStr) {
    const [, m, d] = dateStr.split('-').map(Number);
    return `${pad2(m)}/${pad2(d)}`;
  }

  // ---------- data layer ----------

  function loadRecords() {
    try {
      const raw = localStorage.getItem(STORAGE_RECORDS);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  }

  function persistRecords(list) {
    list.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    localStorage.setItem(STORAGE_RECORDS, JSON.stringify(list));
  }

  function getRecordByDate(dateStr) {
    return records.find((r) => r.date === dateStr) || null;
  }

  function upsertRecord(data) {
    const nowIso = new Date().toISOString();
    const idx = records.findIndex((r) => r.date === data.date);
    if (idx >= 0) {
      const existing = records[idx];
      records[idx] = { ...data, createdAt: existing.createdAt, updatedAt: nowIso };
    } else {
      records.push({ ...data, createdAt: nowIso, updatedAt: nowIso });
    }
    persistRecords(records);
  }

  function getSortedWeightRecords() {
    return records
      .filter((r) => r.weightKg != null)
      .slice()
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  }

  function getEffectiveBaselineDate() {
    const stored = localStorage.getItem(STORAGE_BASELINE);
    if (stored) return stored;
    const weightRecords = getSortedWeightRecords();
    return weightRecords.length ? weightRecords[0].date : null;
  }

  function setBaselineDateOverride(dateStr) {
    localStorage.setItem(STORAGE_BASELINE, dateStr);
  }

  // ---------- score ----------

  function computeScore(state) {
    const addOnCount = (state.soup ? 1 : 0) + (state.sideDish ? 1 : 0) + (state.salad ? 1 : 0);
    const mealScore =
      (state.noLargeServing ? 1 : 0) + (state.sweetLimit ? 1 : 0) + (addOnCount > 0 ? 1 : 0);
    return { addOnCount, mealScore, judgement: JUDGEMENT_LABELS[mealScore] };
  }

  function computeMovingAverageSeries(sortedWeightRecords, windowDays) {
    return sortedWeightRecords.map((rec) => {
      const recDay = dateToDayNum(rec.date);
      const windowRecs = sortedWeightRecords.filter((r) => {
        const d = dateToDayNum(r.date);
        return d <= recDay && d > recDay - windowDays;
      });
      const avg = windowRecs.reduce((sum, r) => sum + r.weightKg, 0) / windowRecs.length;
      return { date: rec.date, value: avg };
    });
  }

  // ---------- record tab ----------

  function updateScoreDisplay() {
    const state = {
      noLargeServing: document.getElementById('chkNoLargeServing').checked,
      sweetLimit: document.getElementById('chkSweetLimit').checked,
      soup: document.getElementById('chkSoup').checked,
      sideDish: document.getElementById('chkSideDish').checked,
      salad: document.getElementById('chkSalad').checked,
    };
    const { mealScore, judgement } = computeScore(state);
    document.getElementById('scoreValue').textContent = String(mealScore);
    document.getElementById('scoreJudgement').textContent = `判定：${judgement}`;
  }

  function renderRecordTab() {
    const record = getRecordByDate(currentDate);
    document.getElementById('recordDate').textContent = formatHeaderDate(currentDate);
    document.getElementById('chkNoLargeServing').checked = !!(record && record.noLargeServing);
    document.getElementById('chkSweetLimit').checked = !!(record && record.sweetLimit);
    document.getElementById('chkSoup').checked = !!(record && record.soup);
    document.getElementById('chkSideDish').checked = !!(record && record.sideDish);
    document.getElementById('chkSalad').checked = !!(record && record.salad);
    document.getElementById('inputWeight').value =
      record && record.weightKg != null ? record.weightKg : '';
    document.getElementById('backTodayWrap').hidden = currentDate === todayISO();
    updateScoreDisplay();
  }

  function parseWeightInput() {
    const v = document.getElementById('inputWeight').value;
    if (v === '' || v == null) return null;
    const n = parseFloat(v);
    return Number.isFinite(n) ? Math.round(n * 10) / 10 : null;
  }

  let toastTimer = null;
  function showSaveToast() {
    const el = document.getElementById('saveToast');
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.hidden = true;
    }, 1500);
  }

  function autoSaveNow() {
    const data = {
      date: currentDate,
      noLargeServing: document.getElementById('chkNoLargeServing').checked,
      sweetLimit: document.getElementById('chkSweetLimit').checked,
      soup: document.getElementById('chkSoup').checked,
      sideDish: document.getElementById('chkSideDish').checked,
      salad: document.getElementById('chkSalad').checked,
      weightKg: parseWeightInput(),
    };
    upsertRecord(data);
    showSaveToast();
  }

  let weightSaveTimer = null;
  function scheduleWeightAutoSave() {
    clearTimeout(weightSaveTimer);
    weightSaveTimer = setTimeout(autoSaveNow, 300);
  }

  // ---------- calendar grid (shared by date picker and baseline picker) ----------

  function buildMonthCells(year, month) {
    const firstWeekday = firstWeekdayOfMonth(year, month);
    const numDays = daysInMonthCount(year, month);
    const prevMonth = month === 1 ? 12 : month - 1;
    const prevYear = month === 1 ? year - 1 : year;
    const prevNumDays = daysInMonthCount(prevYear, prevMonth);
    const nextMonth = month === 12 ? 1 : month + 1;
    const nextYear = month === 12 ? year + 1 : year;

    const cells = [];
    for (let i = 0; i < firstWeekday; i++) {
      const d = prevNumDays - firstWeekday + 1 + i;
      cells.push({ dateStr: `${prevYear}-${pad2(prevMonth)}-${pad2(d)}`, inMonth: false });
    }
    for (let d = 1; d <= numDays; d++) {
      cells.push({ dateStr: `${year}-${pad2(month)}-${pad2(d)}`, inMonth: true });
    }
    let d = 1;
    while (cells.length < 42) {
      cells.push({ dateStr: `${nextYear}-${pad2(nextMonth)}-${pad2(d)}`, inMonth: false });
      d++;
    }
    return cells;
  }

  function renderCalendarGrid(gridEl, cells, { selectedDate, todayDate, isSelectable, hasMark, onSelect }) {
    gridEl.innerHTML = '';
    cells.forEach((cell) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cal-cell';
      if (!cell.inMonth) btn.classList.add('cal-cell-outside');
      if (cell.dateStr === todayDate) btn.classList.add('cal-cell-today');
      if (cell.dateStr === selectedDate) btn.classList.add('cal-cell-selected');
      const selectable = isSelectable ? isSelectable(cell.dateStr) : true;
      if (!selectable) {
        btn.classList.add('cal-cell-disabled');
        btn.disabled = true;
      }
      const dayNum = Number(cell.dateStr.split('-')[2]);
      let inner = `<span class="cal-cell-daynum">${dayNum}</span>`;
      if (hasMark && hasMark(cell.dateStr)) inner += '<span class="cal-cell-dot"></span>';
      btn.innerHTML = inner;
      if (selectable) {
        btn.addEventListener('click', () => onSelect(cell.dateStr));
      }
      gridEl.appendChild(btn);
    });
  }

  // ---------- date picker (record tab) ----------

  let dpCalYear;
  let dpCalMonth;

  function renderDatePickerCalendar() {
    const cells = buildMonthCells(dpCalYear, dpCalMonth);
    document.getElementById('dateCalMonthLabel').textContent = `${dpCalYear}年${dpCalMonth}月`;
    renderCalendarGrid(document.getElementById('dateCalGrid'), cells, {
      selectedDate: currentDate,
      todayDate: todayISO(),
      isSelectable: () => true,
      hasMark: (d) => !!getRecordByDate(d),
      onSelect: (d) => {
        currentDate = d;
        closeDatePicker();
        renderRecordTab();
      },
    });
  }

  function openDatePicker() {
    const [y, m] = currentDate.split('-').map(Number);
    dpCalYear = y;
    dpCalMonth = m;
    renderDatePickerCalendar();
    document.getElementById('datePickerOverlay').hidden = false;
  }

  function closeDatePicker() {
    document.getElementById('datePickerOverlay').hidden = true;
  }

  // ---------- baseline picker (log tab) ----------

  let blCalYear;
  let blCalMonth;

  function renderBaselineCalendar() {
    const weightDatesSet = new Set(getSortedWeightRecords().map((r) => r.date));
    const cells = buildMonthCells(blCalYear, blCalMonth);
    document.getElementById('baselineCalMonthLabel').textContent = `${blCalYear}年${blCalMonth}月`;
    renderCalendarGrid(document.getElementById('baselineCalGrid'), cells, {
      selectedDate: getEffectiveBaselineDate(),
      todayDate: todayISO(),
      isSelectable: (d) => weightDatesSet.has(d),
      hasMark: null,
      onSelect: (d) => {
        setBaselineDateOverride(d);
        closeBaselinePicker();
        renderLogTab();
      },
    });
    document.getElementById('baselineCalEmptyNote').hidden = weightDatesSet.size > 0;
  }

  function openBaselinePicker() {
    const anchorDate = getEffectiveBaselineDate() || todayISO();
    const [y, m] = anchorDate.split('-').map(Number);
    blCalYear = y;
    blCalMonth = m;
    renderBaselineCalendar();
    document.getElementById('baselinePickerOverlay').hidden = false;
  }

  function closeBaselinePicker() {
    document.getElementById('baselinePickerOverlay').hidden = true;
  }

  // ---------- log tab ----------

  function renderSummary() {
    const weightRecords = getSortedWeightRecords();
    const avgSeries = computeMovingAverageSeries(weightRecords, 7);
    const latestAvg = avgSeries[avgSeries.length - 1];
    document.getElementById('summaryMovingAvg').textContent = latestAvg
      ? `${latestAvg.value.toFixed(1)} kg`
      : '--.- kg';
  }

  function renderBaselineCaption() {
    const baselineDate = getEffectiveBaselineDate();
    const el = document.getElementById('baselineCaption');
    el.textContent = baselineDate ? `基準日 ${formatSlashDate(baselineDate)}` : '基準日：未設定';
  }

  function renderHistoryList() {
    const container = document.getElementById('historyList');
    const sorted = records.slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    if (sorted.length === 0) {
      container.innerHTML = '<p class="history-empty">記録がありません</p>';
      return;
    }
    container.innerHTML = sorted
      .map((r) => {
        const { mealScore, judgement } = computeScore(r);
        const weightText = r.weightKg != null ? `${r.weightKg.toFixed(1)}kg` : '';
        const addonsText = `汁物${r.soup ? '○' : '×'} 小鉢${r.sideDish ? '○' : '×'} サラダ${r.salad ? '○' : '×'}`;
        return `<div class="history-row">
          <span class="history-date">${formatShortMD(r.date)}</span>
          <span class="history-score">${mealScore}/3</span>
          <span class="history-judgement">${judgement}</span>
          <span class="history-weight">${weightText}</span>
          <span class="history-addons">${addonsText}</span>
        </div>`;
      })
      .join('');
  }

  // ---------- chart ----------

  function chooseYStep(range) {
    return range <= 8 ? 0.5 : 1.0;
  }

  function floorToStep(v, step) {
    return Math.floor(v / step) * step;
  }

  function ceilToStep(v, step) {
    return Math.ceil(v / step) * step;
  }

  function weekTicks(startDayNum, endDayNum) {
    const ticks = [];
    for (let d = endDayNum; d >= startDayNum; d -= 7) {
      ticks.push({ dayNum: d, label: formatShortMD(dayNumToDate(d)) });
    }
    return ticks.reverse();
  }

  function monthTicks(startDayNum, endDayNum) {
    const start = dayNumToDate(startDayNum).split('-').map(Number);
    const ticks = [];
    let y = start[0];
    let m = start[1];
    for (let i = 0; i < 40; i++) {
      const dayNum = dateToDayNum(`${y}-${pad2(m)}-01`);
      if (dayNum > endDayNum) break;
      if (dayNum >= startDayNum) ticks.push({ dayNum, label: `${m}月` });
      m++;
      if (m > 12) {
        m = 1;
        y++;
      }
    }
    return ticks;
  }

  function drawChart() {
    const canvas = document.getElementById('weightChart');
    const emptyEl = document.getElementById('chartEmpty');
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);

    const periodDays = PERIOD_DAYS[currentPeriod];
    const endDayNum = dateToDayNum(todayISO());
    const startDayNum = endDayNum - periodDays + 1;

    const allWeightRecords = getSortedWeightRecords();
    if (allWeightRecords.length === 0) {
      emptyEl.hidden = false;
      emptyEl.textContent = '体重データがまだありません';
      return;
    }

    const visibleWeightRecords = allWeightRecords.filter((r) => {
      const d = dateToDayNum(r.date);
      return d >= startDayNum && d <= endDayNum;
    });

    if (visibleWeightRecords.length === 0) {
      emptyEl.hidden = false;
      emptyEl.textContent = 'この期間のデータがありません';
      return;
    }
    emptyEl.hidden = true;

    const avgSeriesAll = computeMovingAverageSeries(allWeightRecords, 7);
    const avgSeriesVisible = avgSeriesAll.filter((p) => {
      const d = dateToDayNum(p.date);
      return d >= startDayNum && d <= endDayNum;
    });

    const baselineDate = getEffectiveBaselineDate();
    const baselineRecord = baselineDate ? getRecordByDate(baselineDate) : null;
    const baselineWeight =
      baselineRecord && baselineRecord.weightKg != null ? baselineRecord.weightKg : null;

    const values = visibleWeightRecords.map((r) => r.weightKg).concat(avgSeriesVisible.map((p) => p.value));
    if (baselineWeight != null) values.push(baselineWeight);

    let min = Math.min(...values);
    let max = Math.max(...values);
    if (min === max) {
      min -= 1;
      max += 1;
    }
    const range = max - min;
    const step = chooseYStep(range);
    const pad = Math.max(range * 0.15, step);
    const yMin = floorToStep(min - pad, step);
    const yMax = ceilToStep(max + pad, step);

    const W = rect.width;
    const H = rect.height;
    const paddingLeft = 38;
    const paddingRight = 14;
    const paddingTop = 14;
    const paddingBottom = 24;
    const plotW = W - paddingLeft - paddingRight;
    const plotH = H - paddingTop - paddingBottom;

    function xScale(dayNum) {
      return paddingLeft + ((dayNum - startDayNum) / (endDayNum - startDayNum || 1)) * plotW;
    }
    function yScale(value) {
      return paddingTop + (1 - (value - yMin) / (yMax - yMin)) * plotH;
    }

    // gridlines + y labels
    ctx.font = '11px -apple-system, sans-serif';
    ctx.fillStyle = '#8a7358';
    ctx.strokeStyle = '#e9dcbf';
    ctx.lineWidth = 1;
    for (let v = yMin; v <= yMax + 1e-9; v += step) {
      const y = yScale(v);
      ctx.beginPath();
      ctx.moveTo(paddingLeft, y);
      ctx.lineTo(W - paddingRight, y);
      ctx.stroke();
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(v.toFixed(step < 1 ? 1 : 0), paddingLeft - 6, y);
    }

    // x ticks
    const ticks = currentPeriod === '1m' ? weekTicks(startDayNum, endDayNum) : monthTicks(startDayNum, endDayNum);
    ctx.fillStyle = '#8a7358';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ticks.forEach((t) => {
      const x = xScale(t.dayNum);
      ctx.fillText(t.label, x, H - paddingBottom + 6);
    });

    // baseline dashed line
    if (baselineWeight != null) {
      const y = yScale(baselineWeight);
      ctx.save();
      ctx.strokeStyle = '#a9895f';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(paddingLeft, y);
      ctx.lineTo(W - paddingRight, y);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = '#a9895f';
      ctx.font = '10px -apple-system, sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = y < paddingTop + 12 ? 'top' : 'bottom';
      ctx.fillText(`基準日 ${formatSlashDate(baselineDate)}`, W - paddingRight, y - 2);
    }

    // actual weight: thin line + small dots
    ctx.strokeStyle = '#cbb894';
    ctx.lineWidth = 1;
    ctx.beginPath();
    visibleWeightRecords.forEach((r, i) => {
      const x = xScale(dateToDayNum(r.date));
      const y = yScale(r.weightKg);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.fillStyle = '#cbb894';
    visibleWeightRecords.forEach((r) => {
      const x = xScale(dateToDayNum(r.date));
      const y = yScale(r.weightKg);
      ctx.beginPath();
      ctx.arc(x, y, 2, 0, Math.PI * 2);
      ctx.fill();
    });

    // moving average: bold line
    ctx.strokeStyle = '#4a3626';
    ctx.lineWidth = 2.5;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    avgSeriesVisible.forEach((p, i) => {
      const x = xScale(dateToDayNum(p.date));
      const y = yScale(p.value);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }

  function renderLogTab() {
    renderSummary();
    renderBaselineCaption();
    renderHistoryList();
    drawChart();
  }

  // ---------- tabs ----------

  function switchTab(tab) {
    const isRecord = tab === 'record';
    document.getElementById('tabRecord').hidden = !isRecord;
    document.getElementById('tabLog').hidden = isRecord;
    document.getElementById('tabBtnRecord').setAttribute('aria-selected', String(isRecord));
    document.getElementById('tabBtnLog').setAttribute('aria-selected', String(!isRecord));
    if (!isRecord) renderLogTab();
  }

  // ---------- backup / restore ----------

  function buildBackupFilename() {
    const d = new Date();
    return `yorumeshi-backup-${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}.json`;
  }

  function handleBackup() {
    const payload = {
      app: APP_ID,
      version: DATA_VERSION,
      exportedAt: new Date().toISOString(),
      records: records,
      settings: { baselineDate: getEffectiveBaselineDate() },
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = buildBackupFilename();
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function handleRestoreFile(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      let parsed;
      try {
        parsed = JSON.parse(reader.result);
      } catch (err) {
        alert('バックアップファイルを読み込めませんでした。ファイル形式を確認してください。');
        e.target.value = '';
        return;
      }
      if (parsed.app !== APP_ID) {
        alert('このアプリのバックアップファイルではありません。');
        e.target.value = '';
        return;
      }
      if (parsed.version !== DATA_VERSION) {
        alert('対応していないバックアップのバージョンです。');
        e.target.value = '';
        return;
      }
      if (!Array.isArray(parsed.records)) {
        alert('バックアップデータの形式が正しくありません。');
        e.target.value = '';
        return;
      }
      const confirmed = window.confirm(
        '現在のデータをバックアップ内容で置き換えます。\nこの操作は元に戻せません。\nよろしいですか？'
      );
      if (!confirmed) {
        e.target.value = '';
        return;
      }
      records = parsed.records;
      persistRecords(records);
      if (parsed.settings && parsed.settings.baselineDate) {
        localStorage.setItem(STORAGE_BASELINE, parsed.settings.baselineDate);
      } else {
        localStorage.removeItem(STORAGE_BASELINE);
      }
      e.target.value = '';
      currentDate = todayISO();
      renderRecordTab();
      renderLogTab();
      alert('データを復元しました。');
    };
    reader.readAsText(file);
  }

  // ---------- init ----------

  function debounce(fn, wait) {
    let t = null;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), wait);
    };
  }

  function setupToggleSection(buttonId, contentId) {
    const button = document.getElementById(buttonId);
    const content = document.getElementById(contentId);
    const caret = button.querySelector('.toggle-caret');
    button.addEventListener('click', () => {
      const expanded = button.getAttribute('aria-expanded') === 'true';
      const next = !expanded;
      button.setAttribute('aria-expanded', String(next));
      content.hidden = expanded;
      if (caret) caret.textContent = next ? '▼' : '▶';
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    ['chkNoLargeServing', 'chkSweetLimit', 'chkSoup', 'chkSideDish', 'chkSalad'].forEach((id) => {
      document.getElementById(id).addEventListener('change', () => {
        updateScoreDisplay();
        autoSaveNow();
      });
    });
    document.getElementById('inputWeight').addEventListener('input', () => {
      updateScoreDisplay();
      scheduleWeightAutoSave();
    });

    document.getElementById('btnOpenDatePicker').addEventListener('click', openDatePicker);
    document.getElementById('btnCloseDatePicker').addEventListener('click', closeDatePicker);
    document.getElementById('datePickerOverlay').addEventListener('click', (e) => {
      if (e.target.id === 'datePickerOverlay') closeDatePicker();
    });
    document.getElementById('dateCalPrev').addEventListener('click', () => {
      dpCalMonth--;
      if (dpCalMonth < 1) {
        dpCalMonth = 12;
        dpCalYear--;
      }
      renderDatePickerCalendar();
    });
    document.getElementById('dateCalNext').addEventListener('click', () => {
      dpCalMonth++;
      if (dpCalMonth > 12) {
        dpCalMonth = 1;
        dpCalYear++;
      }
      renderDatePickerCalendar();
    });
    document.getElementById('btnBackToday').addEventListener('click', () => {
      currentDate = todayISO();
      renderRecordTab();
    });

    document.getElementById('tabBtnRecord').addEventListener('click', () => switchTab('record'));
    document.getElementById('tabBtnLog').addEventListener('click', () => switchTab('log'));

    document.querySelectorAll('.period-btn').forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.period === currentPeriod));
      btn.addEventListener('click', () => {
        currentPeriod = btn.dataset.period;
        document.querySelectorAll('.period-btn').forEach((b) => {
          b.setAttribute('aria-pressed', String(b === btn));
        });
        drawChart();
      });
    });

    document.getElementById('btnChangeBaseline').addEventListener('click', openBaselinePicker);
    document.getElementById('btnCloseBaselinePicker').addEventListener('click', closeBaselinePicker);
    document.getElementById('baselinePickerOverlay').addEventListener('click', (e) => {
      if (e.target.id === 'baselinePickerOverlay') closeBaselinePicker();
    });
    document.getElementById('baselineCalPrev').addEventListener('click', () => {
      blCalMonth--;
      if (blCalMonth < 1) {
        blCalMonth = 12;
        blCalYear--;
      }
      renderBaselineCalendar();
    });
    document.getElementById('baselineCalNext').addEventListener('click', () => {
      blCalMonth++;
      if (blCalMonth > 12) {
        blCalMonth = 1;
        blCalYear++;
      }
      renderBaselineCalendar();
    });

    setupToggleSection('toggleHistory', 'historyList');
    setupToggleSection('toggleDataManage', 'dataManageContent');

    document.getElementById('btnBackup').addEventListener('click', handleBackup);
    document.getElementById('btnRestore').addEventListener('click', () => {
      document.getElementById('fileRestore').click();
    });
    document.getElementById('fileRestore').addEventListener('change', handleRestoreFile);

    window.addEventListener(
      'resize',
      debounce(() => {
        if (!document.getElementById('tabLog').hidden) drawChart();
      }, 200)
    );

    renderRecordTab();

    const params = new URLSearchParams(location.search);
    switchTab(params.get('tab') === 'log' ? 'log' : 'record');

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('service-worker.js').catch(() => {});
    }
  });
})();
