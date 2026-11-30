const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

const IS_STATIC = Boolean(window.OKULIZYON_STATIC);
let OVERVIEW = null;
let syncPollTimer = null;
let publishPollTimer = null;
let ANALYTICS_COHORT = null;
let ANALYTICS_STUDENT = null;
let ANALYTICS_SELECTED_KEY = "";
let ANALYTICS_METRIC = "toplam";
const OPEN_ROMAN_PANELS = new Set();

function toRoman(num) {
  let n = Math.floor(Number(num) || 0);
  if (n <= 0) return "";
  const pairs = [
    [1000, "M"], [900, "CM"], [500, "D"], [400, "CD"],
    [100, "C"], [90, "XC"], [50, "L"], [40, "XL"],
    [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"],
  ];
  let out = "";
  for (const [v, sym] of pairs) {
    while (n >= v) {
      out += sym;
      n -= v;
    }
  }
  return out;
}

function formatDateTr(isoDate) {
  const s = String(isoDate || "").trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : s || "—";
}

function getExamRomanMap() {
  const map = new Map();
  let chrono = [];
  if (OVERVIEW && Array.isArray(OVERVIEW.sinavlar) && OVERVIEW.sinavlar.length) {
    chrono = [...OVERVIEW.sinavlar].reverse();
  } else if (ANALYTICS_COHORT && Array.isArray(ANALYTICS_COHORT.calibrations)) {
    chrono = ANALYTICS_COHORT.calibrations;
  }
  chrono.forEach((s, idx) => {
    const key = String(s.sinavno);
    map.set(key, {
      index: idx + 1,
      roman: toRoman(idx + 1),
      sinavno: s.sinavno,
      tarih_gun: s.tarih_gun || "",
      sinav_adi: s.sinav_adi || "",
      yayin_adi: s.yayin_adi || "",
    });
  });
  return map;
}

function getExamRoman(sinavno, fallbackIdx = 0) {
  if (sinavno !== null && sinavno !== undefined && sinavno !== "") {
    const found = getExamRomanMap().get(String(sinavno));
    if (found) return found.roman;
  }
  return toRoman(fallbackIdx + 1);
}

function estimateRomanWidth(rom, fontSize = 10.5) {
  const scale = fontSize / 10.5;
  let w = 0;
  for (const ch of String(rom || "")) {
    w += ch === "I" ? 4.2 : ch === "M" ? 10.0 : 7.4;
  }
  return w * scale;
}

function placeRomanAxisLabels(items, yAxis, maxX = Infinity) {
  const rowOffsets = [17, 33, 48];
  const laneRight = rowOffsets.map(() => -Infinity);
  const minGap = 7;
  let svg = "";
  let maxRow = 0;

  items.forEach((it) => {
    const rom = String(it.roman || "");
    const halfW = estimateRomanWidth(rom, 10.5) / 2;
    const left = it.x - halfW;
    const right = it.x + halfW;

    let chosenRow = -1;
    for (let r = 0; r < rowOffsets.length; r++) {
      if (left >= laneRight[r] + minGap && right <= maxX) {
        chosenRow = r;
        break;
      }
    }
    if (chosenRow === -1) {
      // Pick the row with the earliest free edge if ultra-dense, skip only if severe overlap
      let bestRow = 0;
      for (let r = 1; r < rowOffsets.length; r++) {
        if (laneRight[r] < laneRight[bestRow]) bestRow = r;
      }
      if (left < laneRight[bestRow] + 2) return;
      chosenRow = bestRow;
    }

    if (chosenRow > maxRow) maxRow = chosenRow;
    laneRight[chosenRow] = right;
    const labelY = yAxis + rowOffsets[chosenRow];
    const tickEnd = chosenRow === 0 ? yAxis + 5 : labelY - 10;
    const tickStroke = chosenRow === 0 ? "#94a3b8" : "#cbd5e1";
    const tickDash = chosenRow === 0 ? "" : ' stroke-dasharray="2,2"';
    const textFill = it.isOutlier ? "#dc2626" : "#334155";

    svg += `<line x1="${it.x.toFixed(1)}" y1="${yAxis.toFixed(1)}" x2="${it.x.toFixed(1)}" y2="${tickEnd.toFixed(1)}" stroke="${tickStroke}" stroke-width="1"${tickDash}/>`;
    svg += `<text class="roman-axis-lbl" x="${it.x.toFixed(1)}" y="${labelY.toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="700" fill="${textFill}"><title>${esc(it.title || rom)}</title>${esc(rom)}</text>`;
  });

  return { svg, rowsUsed: items.length ? maxRow + 1 : 0 };
}

function renderRomanLegendHtml(items, panelId) {
  if (!items || !items.length) return "";
  const firstRom = items[0].roman;
  const lastRom = items[items.length - 1].roman;
  const rangeTxt = firstRom === lastRom ? firstRom : `${firstRom} – ${lastRom}`;
  const isOpen = OPEN_ROMAN_PANELS.has(panelId);

  const cards = items
    .map((it) => {
      const subParts = [];
      if (it.tarih_gun) subParts.push(`<span>${esc(formatDateTr(it.tarih_gun))}</span>`);
      if (it.yayin_adi) subParts.push(`<span>${esc(it.yayin_adi)}</span>`);
      const outTag = it.isOutlier ? `<span class="roman-out-tag">✕ Budandı</span>` : "";
      return `<div class="roman-legend-item${it.isOutlier ? " is-outlier" : ""}">
        <span class="roman-badge">${esc(it.roman)}</span>
        <div class="roman-meta">
          <div class="roman-name" title="${esc(it.sinav_adi || it.fullLabel || "")}">${esc(it.sinav_adi || it.fullLabel || "—")}</div>
          <div class="roman-sub">${subParts.join('<span class="roman-dot">•</span>')}${outTag}</div>
        </div>
      </div>`;
    })
    .join("");

  return `<details class="roman-legend" data-roman-panel="${esc(panelId)}"${isOpen ? " open" : ""}>
    <summary class="roman-legend-summary">
      <span class="roman-legend-left">
        <span class="roman-chevron">▸</span>
        <strong>Deneme Dizini</strong>
        <span class="roman-range-pill">${esc(rangeTxt)} • ${items.length} deneme</span>
      </span>
      <span class="roman-legend-hint">Roma rakamı karşılıkları</span>
    </summary>
    <div class="roman-legend-grid">${cards}</div>
  </details>`;
}

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fmtNum(v, digits = 2) {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return "—";
  return Number(v).toLocaleString("tr-TR", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function fmtInt(v) {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return "—";
  return Math.round(Number(v)).toLocaleString("tr-TR");
}

function fmtBytes(b) {
  if (!b) return "0 B";
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}

function barHtml(pct) {
  const n = Math.max(0, Math.min(100, Number(pct || 0)));
  const cls = n >= 65 ? "good" : n >= 40 ? "mid" : "low";
  return `<div class="bar-wrap">
    <div class="bar-track"><div class="bar-fill ${cls}" style="width:${n}%"></div></div>
    <span style="min-width:44px;text-align:right;font-weight:700">%${fmtNum(n, 1)}</span>
  </div>`;
}

function deltaPill(v) {
  if (v === null || v === undefined) return '<span class="muted">—</span>';
  const n = Number(v);
  if (n > 0) return `<span class="pill pill-green">+${fmtNum(n, 2)}</span>`;
  if (n < 0) return `<span class="pill pill-red">${fmtNum(n, 2)}</span>`;
  return `<span class="pill pill-gray">0,00</span>`;
}

function debounce(fn, ms = 220) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

async function apiGet(path) {
  if (IS_STATIC && window.OkulizyonStaticApi) {
    return window.OkulizyonStaticApi.get(path);
  }
  const r = await fetch(path);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

async function apiPost(path, body = {}) {
  if (IS_STATIC) {
    return { ok: false, message: "Bu işlem yalnızca yerel bilgisayarda kullanılabilir." };
  }
  const r = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return r.json();
}

function downloadCsv(url) {
  if (IS_STATIC && window.OkulizyonStaticApi) {
    window.OkulizyonStaticApi.downloadCsv(url);
    return;
  }
  window.location.href = url;
}

function renderLineChartSvg(points, seriesConfig, panelId = "") {
  if (!points || points.length < 2) {
    return '<div class="empty">Grafik için en az 2 sınav verisi gerekiyor.</div>';
  }
  const W = 920;
  const pad = { top: 20, right: 24, bottom: 30, left: 48 };
  const iw = W - pad.left - pad.right;
  const ih = 172;
  const yAxis = pad.top + ih;

  const allVals = [];
  for (const s of seriesConfig) {
    for (const p of points) {
      const v = p[s.key];
      if (v !== null && v !== undefined && !Number.isNaN(Number(v))) allVals.push(Number(v));
    }
  }
  if (!allVals.length) return '<div class="empty">Sayısal veri bulunamadı.</div>';

  const minV = Math.floor(Math.min(...allVals) * 0.92);
  const maxV = Math.ceil(Math.max(...allVals) * 1.05) || 1;
  const span = Math.max(1, maxV - minV);

  const xAt = (i) => pad.left + (iw * i) / (points.length - 1);
  const yAt = (v) => pad.top + ih - ((v - minV) / span) * ih;

  let grid = "";
  for (let g = 0; g <= 4; g++) {
    const val = minV + (span * g) / 4;
    const y = yAt(val);
    grid += `<line x1="${pad.left}" y1="${y}" x2="${W - pad.right}" y2="${y}" stroke="#e2e8f0" stroke-dasharray="3,3"/>`;
    grid += `<text x="${pad.left - 8}" y="${y + 4}" text-anchor="end" font-size="11" fill="#64748b">${fmtNum(val, 0)}</text>`;
  }
  grid += `<line x1="${pad.left}" y1="${yAxis}" x2="${W - pad.right}" y2="${yAxis}" stroke="#cbd5e1" stroke-width="1"/>`;

  const romanAxisItems = points.map((p, i) => {
    const rom = p.roman || toRoman(i + 1);
    return {
      x: xAt(i),
      roman: rom,
      title: `${rom} • ${p.fullLabel || p.sinav_adi || p.label || ""}`,
      isOutlier: false,
    };
  });
  const placed = placeRomanAxisLabels(romanAxisItems, yAxis);
  const xLabels = placed.svg;
  const bottomNeed = placed.rowsUsed >= 3 ? 58 : placed.rowsUsed === 2 ? 44 : 28;
  const H = yAxis + bottomNeed;

  let paths = "";
  let legend = "";
  seriesConfig.forEach((s) => {
    const coords = points
      .map((p, i) => {
        if (p[s.key] == null) return null;
        const rom = p.roman || toRoman(i + 1);
        return [xAt(i), yAt(Number(p[s.key])), Number(p[s.key]), `${rom} • ${p.fullLabel || p.label}`];
      })
      .filter(Boolean);
    if (!coords.length) return;
    const d = coords.map((c, idx) => `${idx === 0 ? "M" : "L"}${c[0].toFixed(1)},${c[1].toFixed(1)}`).join(" ");
    paths += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2.6" ${s.dashed ? 'stroke-dasharray="6,4"' : ""}/>`;
    coords.forEach((c) => {
      paths += `<circle cx="${c[0].toFixed(1)}" cy="${c[1].toFixed(1)}" r="4" fill="#fff" stroke="${s.color}" stroke-width="2.2"><title>${esc(c[3])} — ${esc(s.label)}: ${fmtNum(c[2], 2)}</title></circle>`;
    });
    legend += `<span style="display:inline-flex;align-items:center;gap:6px;margin-right:16px;font-size:12px;font-weight:600;color:#334155">
      <span style="width:12px;height:3px;background:${s.color};display:inline-block"></span>${esc(s.label)}
    </span>`;
  });

  const legendItems = points.map((p, i) => ({
    roman: p.roman || toRoman(i + 1),
    sinav_adi: p.sinav_adi || p.fullLabel || p.label || "",
    tarih_gun: p.tarih_gun || "",
    yayin_adi: p.yayin_adi || "",
    isOutlier: false,
  }));
  const romanDirectory = panelId ? renderRomanLegendHtml(legendItems, panelId) : "";

  return `<div style="margin-bottom:8px">${legend}</div>
    <svg viewBox="0 0 ${W} ${H}">${grid}${paths}${xLabels}</svg>
    ${romanDirectory}`;
}

async function loadOverview() {
  OVERVIEW = await apiGet("/api/overview");
  const st = OVERVIEW.stats;

  const lastRun = OVERVIEW.runs[0];
  if (IS_STATIC) {
    const pubAt = OVERVIEW._meta?.published_at;
    const parts = [];
    if (pubAt) parts.push(`Son yayın: ${pubAt}`);
    if (lastRun) parts.push(`Son çekim: ${lastRun.finished_at || lastRun.started_at}`);
    parts.push(`Kurum ${OVERVIEW._meta?.kurum_kodu || "973796"}`);
    $("#topStatus").textContent = parts.join(" • ");
  } else {
    $("#topStatus").textContent = lastRun
      ? `Son çekim: ${lastRun.finished_at || lastRun.started_at} • Kurum 973796`
      : "Henüz veri çekilmedi — sağ üstten 'Verileri Güncelle' butonuna tıklayın.";
  }

  const kpis = [
    ["YKS Sınavları", fmtInt(st.sinav_sayisi), "TYT / AYT deneme kataloğu"],
    ["Kurum Öğrencisi", fmtInt(st.ogrenci_sayisi), `${fmtInt(st.sinif_sayisi)} aktif şube`],
    ["Sınav Sonuç Satırı", fmtInt(st.sonuc_satiri), "Öğrenci × Sınav kayıtları"],
    ["Soru Analizi", fmtInt(st.soru_analizi), "Kurum + şube bazlı soru dağılımı"],
    ["Kazanım Analizi", fmtInt(st.kazanim_analizi), "Kurum + şube kazanım başarısı"],
    ["Ham Arşiv Dosyası", `${fmtInt(st.excel_dosya)} Excel`, `${fmtInt(st.optik_dosya)} ham optik .txt`],
  ];
  $("#kpiGrid").innerHTML = kpis
    .map(
      ([l, v, s]) => `<div class="kpi">
        <div class="kpi-label">${esc(l)}</div>
        <div class="kpi-val">${esc(v)}</div>
        <div class="kpi-sub">${esc(s)}</div>
      </div>`
    )
    .join("");

  populateFilterDropdowns();
  renderExamsTab();
  renderRuns();

  if (OVERVIEW.sync?.running) {
    startSyncPolling();
  }
}

function setSelectOptions(sel, items, keepValue = true) {
  const prev = keepValue ? sel.value : "";
  const first = sel.options[0];
  sel.innerHTML = "";
  if (first) sel.appendChild(first);
  for (const [val, label] of items) {
    const o = document.createElement("option");
    o.value = val;
    o.textContent = label;
    sel.appendChild(o);
  }
  if (keepValue && [...sel.options].some((o) => o.value === prev)) {
    sel.value = prev;
  }
}

function populateFilterDropdowns() {
  const examOpts = OVERVIEW.sinavlar.map((s) => [
    String(s.sinavno),
    `${s.tarih_gun || "?"} — ${s.sinav_adi} (${s.katilim_kurum || 0} öğr.)`,
  ]);
  setSelectOptions($("#resSinav"), examOpts);
  setSelectOptions($("#qSinav"), examOpts);
  setSelectOptions($("#kSinav"), examOpts);

  const clsNameOpts = OVERVIEW.result_classes.map((c) => [c, c]);
  setSelectOptions($("#resSinif"), clsNameOpts);
  setSelectOptions($("#stuSinif"), clsNameOpts);
  if ($("#anSinif")) setSelectOptions($("#anSinif"), clsNameOpts);

  const clsIdOpts = OVERVIEW.siniflar.map((c) => [String(c.sinif_id), `Şube: ${c.sinif_adi}`]);
  setSelectOptions($("#qSinif"), clsIdOpts);
  setSelectOptions($("#kSinif"), clsIdOpts);

  const dersOpts = [
    ...OVERVIEW.dersler_test.map((d) => [`test:${d}`, `[Ana Test] ${d}`]),
    ...OVERVIEW.dersler_alt.map((d) => [`ders:${d}`, `[Alt Ders] ${d}`]),
  ];
  setSelectOptions($("#resDers"), dersOpts);
  setSelectOptions($("#qDers"), OVERVIEW.soru_dersler.map((d) => [d, d]));
  setSelectOptions($("#kDers"), OVERVIEW.kazanim_dersler.map((d) => [d, d]));
}

function buildResultsQuery(extra = {}) {
  const [sort, dir] = ($("#resSort").value || "tarih:desc").split(":");
  const p = new URLSearchParams();
  const vals = {
    sinavno: $("#resSinav").value,
    sinif: $("#resSinif").value,
    ders: $("#resDers").value,
    q: $("#resQ").value.trim(),
    min_net: $("#resMinNet").value,
    max_net: $("#resMaxNet").value,
    min_puan: $("#resMinPuan").value,
    max_rank: $("#resMaxRank").value,
    sort,
    dir,
    ...extra,
  };
  for (const [k, v] of Object.entries(vals)) {
    if (v !== "" && v != null) p.set(k, v);
  }
  return p.toString();
}

async function loadResults() {
  const data = await apiGet(`/api/results?${buildResultsQuery()}`);
  const s = data.summary;
  const dersSel = $("#resDers").value;
  const dersLabel = dersSel ? dersSel.split(":").slice(1).join(":") : "";

  $("#resSummary").innerHTML = `
    <span>Kayıt: ${fmtInt(data.total)}</span>
    <span>Ort. Net: ${fmtNum(s.avg_net)}</span>
    <span>Max / Min Net: ${fmtNum(s.max_net)} / ${fmtNum(s.min_net)}</span>
    <span>Ort. TYT Puan: ${fmtNum(s.avg_puan)}</span>
    <span>En Yüksek Puan: ${fmtNum(s.max_puan)}</span>
    <span class="muted" style="font-weight:500">Satıra tıklayarak öğrencinin tüm sınav grafiğini açabilirsiniz.</span>
  `;

  $("#resThead").innerHTML = `<tr>
    <th>Tarih</th>
    <th>Sınav</th>
    <th>No</th>
    <th>Ad Soyad</th>
    <th>Şube</th>
    ${dersLabel ? `<th class="num">${esc(dersLabel)} D/Y/N</th>` : ""}
    <th class="num">Türkçe</th>
    <th class="num">Sosyal</th>
    <th class="num">Mat</th>
    <th class="num">Fen</th>
    <th class="num">Toplam Net</th>
    <th class="num">TYT Puan</th>
    <th class="num">Sınıf</th>
    <th class="num">Kurum</th>
    <th class="num">İl</th>
    <th class="num">Genel</th>
  </tr>`;

  if (!data.rows.length) {
    $("#resTbody").innerHTML = `<tr><td colspan="16" class="empty">Bu filtrelere uyan kayıt bulunamadı.</td></tr>`;
    return;
  }

  $("#resTbody").innerHTML = data.rows
    .map((r) => {
      let tests = {};
      try { tests = JSON.parse(r.testler_json || "{}"); } catch {}
      const getN = (keyPart) => {
        const k = Object.keys(tests).find((x) => x.toLowerCase().includes(keyPart));
        return k ? fmtNum(tests[k]?.n, 2) : "—";
      };
      return `<tr class="clickable" data-oid="${esc(r.ogrenci_id || "")}" data-ad="${esc(r.ad_soyad)}" data-no="${esc(r.ogr_no)}">
        <td class="muted">${esc(r.tarih_gun || "—")}</td>
        <td><strong>${esc(r.sinav_adi || r.sinavno)}</strong></td>
        <td class="muted">${esc(r.ogr_no)}</td>
        <td><strong>${esc(r.ad_soyad)}</strong></td>
        <td><span class="pill pill-gray">${esc(r.sinif_adi)}</span></td>
        ${dersLabel ? `<td class="num"><span class="pill pill-blue">${fmtNum(r.secili_ders_d, 0)}D ${fmtNum(r.secili_ders_y, 0)}Y = ${fmtNum(r.secili_ders_n, 2)}</span></td>` : ""}
        <td class="num">${getN("türkçe")}</td>
        <td class="num">${getN("sosyal")}</td>
        <td class="num">${getN("matematik")}</td>
        <td class="num">${getN("fen")}</td>
        <td class="num"><strong>${fmtNum(r.toplam_net, 2)}</strong></td>
        <td class="num"><span class="pill pill-blue">${fmtNum(r.tyt_puan, 2)}</span></td>
        <td class="num">${fmtInt(r.derece_sinif)}</td>
        <td class="num"><strong>${fmtInt(r.derece_kurum)}</strong></td>
        <td class="num">${fmtInt(r.derece_il)}</td>
        <td class="num">${fmtInt(r.derece_genel)}</td>
      </tr>`;
    })
    .join("");

  $$("#resTbody tr.clickable").forEach((tr) =>
    tr.addEventListener("click", () =>
      openStudentDrawer(tr.dataset.oid, tr.dataset.ad, tr.dataset.no)
    )
  );
}

async function loadStudents() {
  const [sort, dir] = ($("#stuSort").value || "avg_puan:desc").split(":");
  const p = new URLSearchParams({
    sinif: $("#stuSinif").value,
    q: $("#stuQ").value.trim(),
    sort,
    dir,
  });
  const data = await apiGet(`/api/students?${p.toString()}`);
  $("#stuSummary").textContent = `${fmtInt(data.total)} öğrenci listeleniyor — bir satıra tıklayarak öğrencinin tüm deneme grafiğini ve alt ders detaylarını inceleyebilirsiniz.`;

  if (!data.rows.length) {
    $("#stuTbody").innerHTML = `<tr><td colspan="12" class="empty">Öğrenci bulunamadı.</td></tr>`;
    return;
  }
  $("#stuTbody").innerHTML = data.rows
    .map(
      (r) => `<tr class="clickable" data-oid="${esc(r.ogrenci_id || "")}" data-ad="${esc(r.ad_soyad)}" data-no="${esc(r.ogr_no)}">
        <td class="muted">${esc(r.ogr_no)}</td>
        <td><strong>${esc(r.ad_soyad)}</strong></td>
        <td><span class="pill pill-gray">${esc(r.sinif_adi)}</span></td>
        <td class="num">${fmtInt(r.sinav_sayisi)}</td>
        <td class="num"><strong>${fmtNum(r.avg_net, 2)}</strong></td>
        <td class="num">${fmtNum(r.son_net, 2)}</td>
        <td class="num">${fmtNum(r.max_net, 2)}</td>
        <td class="num">${deltaPill(r.net_degisim)}</td>
        <td class="num"><span class="pill pill-blue">${fmtNum(r.avg_puan, 2)}</span></td>
        <td class="num">${fmtNum(r.son_puan, 2)}</td>
        <td class="num">${fmtNum(r.max_puan, 2)}</td>
        <td class="num">${r.avg_kurum_derece != null ? fmtNum(r.avg_kurum_derece, 1) : "—"}</td>
      </tr>`
    )
    .join("");

  $$("#stuTbody tr.clickable").forEach((tr) =>
    tr.addEventListener("click", () =>
      openStudentDrawer(tr.dataset.oid, tr.dataset.ad, tr.dataset.no)
    )
  );
}

async function openStudentDrawer(oid, ad, no) {
  const p = new URLSearchParams();
  if (oid) p.set("ogrenci_id", oid);
  if (ad) p.set("ad_soyad", ad);
  if (no) p.set("ogr_no", no);

  $("#studentDrawer").classList.add("open");
  $("#drawerTitle").textContent = ad || "Öğrenci Detayı";
  $("#btnDrawerToAnalytics").dataset.oid = oid || "";
  $("#btnDrawerToAnalytics").dataset.ad = ad || "";
  $("#drawerSub").textContent = "Yükleniyor...";
  $("#drawerBody").innerHTML = '<div class="empty">Sınav geçmişi yükleniyor...</div>';

  const data = await apiGet(`/api/student-detail?${p.toString()}`);
  const prof = data.profile;
  const exams = data.exams || [];

  $("#drawerSub").textContent = [
    prof?.sinif_adi || exams[0]?.sinif_adi || "",
    no ? `No: ${no}` : "",
    `${exams.length} YKS sınavı`,
  ]
    .filter(Boolean)
    .join(" • ");

  if (!exams.length) {
    $("#drawerBody").innerHTML = '<div class="empty">Bu öğrencinin kayıtlı YKS deneme sonucu bulunamadı.</div>';
    return;
  }

  const pts = exams.map((e, idx) => ({
    roman: getExamRoman(e.sinavno, idx),
    tarih_gun: e.tarih_gun || "",
    sinav_adi: e.sinav_adi || "",
    yayin_adi: e.yayin_adi || "",
    fullLabel: `${e.tarih_gun || ""} ${e.sinav_adi}`,
    ogr_net: e.toplam_net,
    kurum_net: e.net_ort_kurum,
    genel_net: e.net_ort_genel,
  }));

  const chartHtml = renderLineChartSvg(
    pts,
    [
      { key: "ogr_net", label: "Öğrenci Net", color: "#2563eb" },
      { key: "kurum_net", label: "Kurum Ort. Net", color: "#059669", dashed: true },
      { key: "genel_net", label: "Türkiye Geneli Ort.", color: "#94a3b8", dashed: true },
    ],
    "drawer-chart"
  );

  const rowsHtml = [...exams]
    .reverse()
    .map((e, revIdx) => {
      const rom = getExamRoman(e.sinavno, exams.length - 1 - revIdx);
      const t = e.testler || {};
      const getN = (k) => {
        const key = Object.keys(t).find((x) => x.toLowerCase().includes(k));
        return key ? fmtNum(t[key]?.n, 2) : "—";
      };
      const subBadges = Object.entries(e.dersler || {})
        .filter(([, v]) => v && (v.d || v.y))
        .map(([k, v]) => `<span class="pill pill-gray" style="margin:2px">${esc(k)}: ${fmtNum(v.n, 2)}</span>`)
        .join("");
      return `<tr>
        <td class="muted">${esc(e.tarih_gun || "—")}</td>
        <td><span class="roman-badge-sm">${esc(rom)}</span> <strong>${esc(e.sinav_adi)}</strong><div style="margin-top:4px">${subBadges}</div></td>
        <td class="num">${getN("türkçe")}</td>
        <td class="num">${getN("sosyal")}</td>
        <td class="num">${getN("matematik")}</td>
        <td class="num">${getN("fen")}</td>
        <td class="num"><strong>${fmtNum(e.toplam_net, 2)}</strong></td>
        <td class="num"><span class="pill pill-blue">${fmtNum(e.tyt_puan, 2)}</span></td>
        <td class="num">${fmtInt(e.derece_kurum)} / ${fmtInt(e.derece_genel)}</td>
      </tr>`;
    })
    .join("");

  $("#drawerBody").innerHTML = `
    <div class="card">
      <div class="card-head"><span class="card-title">Deneme Net Gelişim Grafiği</span></div>
      <div class="chart-box">${chartHtml}</div>
    </div>
    <div class="card">
      <div class="card-head"><span class="card-title">Sınav Bazlı Ayrıntılı Sonuçlar</span></div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Tarih</th>
              <th>Sınav & Alt Ders Netleri</th>
              <th class="num">TR</th>
              <th class="num">SOS</th>
              <th class="num">MAT</th>
              <th class="num">FEN</th>
              <th class="num">Top. Net</th>
              <th class="num">TYT Puan</th>
              <th class="num">Kurum / Genel</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    </div>
  `;
}

async function renderExamsTab() {
  const chrono = [...OVERVIEW.sinavlar].reverse();
  const pts = chrono.map((s, idx) => ({
    roman: getExamRoman(s.sinavno, idx),
    tarih_gun: s.tarih_gun || "",
    sinav_adi: s.sinav_adi || "",
    yayin_adi: s.yayin_adi || "",
    fullLabel: `${s.tarih_gun || ""} ${s.sinav_adi}`,
    kurum_net: s.net_ort_kurum,
    genel_net: s.net_ort_genel,
  }));
  $("#examTrendChart").innerHTML = renderLineChartSvg(
    pts,
    [
      { key: "kurum_net", label: "Kurum Ortalama Net", color: "#2563eb" },
      { key: "genel_net", label: "Türkiye Geneli Ortalama Net", color: "#d97706", dashed: true },
    ],
    "exams-chart"
  );

  $("#examsTbody").innerHTML = OVERVIEW.sinavlar
    .map((s, revIdx) => {
      const rom = getExamRoman(s.sinavno, OVERVIEW.sinavlar.length - 1 - revIdx);
      return `<tr>
        <td class="muted">${esc(s.tarih_gun || "—")}</td>
        <td class="muted">${esc(s.sinavno)}</td>
        <td><span class="pill pill-blue">${esc(s.sinav_grubu || "TYT")}</span></td>
        <td><span class="roman-badge-sm">${esc(rom)}</span> <strong>${esc(s.sinav_adi)}</strong></td>
        <td>${esc(s.yayin_adi)}</td>
        <td class="num"><strong>${fmtInt(s.katilim_kurum)}</strong> / <span class="muted">${fmtInt(s.katilim_genel)}</span></td>
        <td class="num">${fmtNum(s.dogru_ort_kurum, 2)}</td>
        <td class="num">${fmtNum(s.yanlis_ort_kurum, 2)}</td>
        <td class="num"><strong>${fmtNum(s.net_ort_kurum, 2)}</strong> / <span class="muted">${fmtNum(s.net_ort_genel, 2)}</span></td>
        <td class="num"><strong>${fmtNum(s.puan_ort_kurum, 2)}</strong> / <span class="muted">${fmtNum(s.puan_ort_genel, 2)}</span></td>
      </tr>`;
    })
    .join("");

  const cb = await apiGet("/api/class-breakdown");
  $("#classBreakdownTbody").innerHTML = (cb.rows || [])
    .map(
      (r) => `<tr>
        <td class="muted">${esc(r.tarih_gun || "—")}</td>
        <td><strong>${esc(r.sinav_adi)}</strong></td>
        <td><span class="pill pill-gray">${esc(r.sinif_adi)}</span></td>
        <td class="num">${fmtInt(r.katilim)}</td>
        <td class="num"><strong>${fmtNum(r.ort_net, 2)}</strong></td>
        <td class="num"><span class="pill pill-blue">${fmtNum(r.ort_puan, 2)}</span></td>
        <td class="num">${fmtNum(r.max_puan, 2)}</td>
        <td class="num">${fmtNum(r.min_puan, 2)}</td>
      </tr>`
    )
    .join("");
}

function buildQuestionsQuery(extra = {}) {
  const [sort, dir] = ($("#qSort").value || "dogru_yuzde:asc").split(":");
  const p = new URLSearchParams();
  const vals = {
    sinavno: $("#qSinav").value,
    sinif_id: $("#qSinif").value,
    ders_adi: $("#qDers").value,
    q: $("#qText").value.trim(),
    max_basari: $("#qMaxBasari").value,
    min_bos: $("#qMinBos").value,
    sort,
    dir,
    ...extra,
  };
  for (const [k, v] of Object.entries(vals)) {
    if (v !== "" && v != null) p.set(k, v);
  }
  return p.toString();
}

async function loadQuestions() {
  const data = await apiGet(`/api/questions?${buildQuestionsQuery()}`);
  $("#qSummary").textContent = `${fmtInt(data.total)} soru analizi satırı eşleşti (varsayılan sıralama: en düşük başarıdan yükseğe).`;
  if (!data.rows.length) {
    $("#qTbody").innerHTML = `<tr><td colspan="10" class="empty">Bu filtrelere uyan soru kaydı bulunamadı.</td></tr>`;
    return;
  }
  $("#qTbody").innerHTML = data.rows
    .map(
      (q) => `<tr>
        <td><strong>${esc(q.sinav_adi || q.sinavno)}</strong><div class="muted" style="font-size:11px">${esc(q.tarih_gun || "")}</div></td>
        <td><span class="pill pill-gray">${esc(q.sinif_adi)}</span></td>
        <td><strong>${esc(q.ders_adi)}</strong></td>
        <td style="white-space:nowrap">${esc(q.kitapcik_soru)}</td>
        <td style="max-width:300px">${esc(q.kazanim || "—")}</td>
        <td><span class="pill pill-blue">${esc(q.dogru_cevap)}</span></td>
        <td>${barHtml(q.dogru_yuzde)}</td>
        <td class="num">${fmtNum(q.yanlis_yuzde, 1)}%</td>
        <td class="num">${fmtNum(q.bos_yuzde, 1)}%</td>
        <td class="muted" style="font-size:12px;white-space:nowrap">
          A:${q.a_adet} • B:${q.b_adet} • C:${q.c_adet} • D:${q.d_adet} • E:${q.e_adet} • Boş:${q.bos_adet}
        </td>
      </tr>`
    )
    .join("");
}

function buildKazanimQuery(extra = {}) {
  const [sort, dir] = ($("#kSort").value || "basari_yuzde:asc").split(":");
  const p = new URLSearchParams();
  const vals = {
    sinavno: $("#kSinav").value,
    sinif_id: $("#kSinif").value,
    ders_adi: $("#kDers").value,
    q: $("#kText").value.trim(),
    max_basari: $("#kMaxBasari").value,
    sort,
    dir,
    ...extra,
  };
  for (const [k, v] of Object.entries(vals)) {
    if (v !== "" && v != null) p.set(k, v);
  }
  return p.toString();
}

async function loadKazanimlar() {
  const data = await apiGet(`/api/kazanimlar?${buildKazanimQuery()}`);
  $("#kSummary").textContent = `${fmtInt(data.total)} kazanım kaydı listeleniyor.`;
  if (!data.rows.length) {
    $("#kTbody").innerHTML = `<tr><td colspan="9" class="empty">Bu filtrelere uyan kazanım bulunamadı.</td></tr>`;
    return;
  }
  $("#kTbody").innerHTML = data.rows
    .map(
      (k) => `<tr>
        <td><strong>${esc(k.sinav_adi || k.sinavno)}</strong><div class="muted" style="font-size:11px">${esc(k.tarih_gun || "")}</div></td>
        <td><span class="pill pill-gray">${esc(k.sinif_adi)}</span></td>
        <td><strong>${esc(k.ders_adi)}</strong></td>
        <td style="max-width:380px">${esc(k.kazanim)}</td>
        <td class="num">${fmtInt(k.soru_sayisi)}</td>
        <td class="num">${fmtNum(k.dogru_ort, 2)}</td>
        <td class="num">${fmtNum(k.yanlis_ort, 2)}</td>
        <td class="num">${fmtNum(k.bos_ort, 2)}</td>
        <td>${barHtml(k.basari_yuzde)}</td>
      </tr>`
    )
    .join("");
}

async function loadArchive() {
  const turu = $("#fileType").value;
  const data = await apiGet(`/api/files?turu=${encodeURIComponent(turu)}`);
  if (data.static_mode) {
    $("#filesTbody").innerHTML = `<tr><td colspan="6" class="empty">Ham Excel / optik okuma dosyaları yalnızca yerel bilgisayarda saklanır. Senkronizasyon geçmişi aşağıdadır.</td></tr>`;
    return;
  }
  const files = data.files || [];
  if (!files.length) {
    $("#filesTbody").innerHTML = `<tr><td colspan="6" class="empty">Dosya kaydı bulunamadı.</td></tr>`;
    return;
  }
  const pillMap = { excel: "pill-green", optik: "pill-blue", html: "pill-gray", json: "pill-amber" };
  $("#filesTbody").innerHTML = files
    .map(
      (f) => `<tr>
        <td><span class="pill ${pillMap[f.dosya_turu] || "pill-gray"}">${esc(f.dosya_turu.toUpperCase())}</span></td>
        <td>${esc(f.sinav_adi || f.sinavno || "—")}</td>
        <td>${esc(f.dosya_adi)}</td>
        <td class="num muted">${fmtBytes(f.boyut_byte)}</td>
        <td class="muted">${esc(f.downloaded_at)}</td>
        <td><a class="btn btn-sm" href="/api/files/download/${f.id}">⬇ İndir</a></td>
      </tr>`
    )
    .join("");
}

function renderRuns() {
  const runs = OVERVIEW?.runs || [];
  $("#runsTbody").innerHTML = runs.length
    ? runs
        .map(
          (r) => `<tr>
            <td>${r.id}</td>
            <td class="muted">${esc(r.started_at)}</td>
            <td class="muted">${esc(r.finished_at || "—")}</td>
            <td>${esc(r.mode)}</td>
            <td><span class="pill ${r.status === "done" ? "pill-green" : r.status === "error" ? "pill-red" : "pill-amber"}">${esc(r.status)}</span></td>
            <td class="num">${fmtInt(r.exams_total)}</td>
            <td class="num">${fmtInt(r.exams_synced)}</td>
            <td class="num">${fmtInt(r.exams_skipped)}</td>
          </tr>`
        )
        .join("")
    : `<tr><td colspan="8" class="empty">Henüz çalışma kaydı yok.</td></tr>`;
}

async function triggerSync(full) {
  const res = await apiPost("/api/sync/start", { full });
  $("#syncBanner").classList.add("visible");
  $("#syncBannerTitle").textContent = res.ok
    ? full ? "Tam veri yenileme çalışıyor..." : "Artımlı veri güncelleme çalışıyor..."
    : res.message || "Başlatılamadı";
  startSyncPolling();
}

function startSyncPolling() {
  $("#syncBanner").classList.add("visible");
  $("#btnSyncInc").disabled = true;
  $("#btnSyncFull").disabled = true;
  if (syncPollTimer) clearInterval(syncPollTimer);

  const poll = async () => {
    try {
      const st = await apiGet("/api/sync/status");
      const logEl = $("#syncLog");
      logEl.textContent = (st.logs || []).join("\n") || "Başlatılıyor...";
      logEl.scrollTop = logEl.scrollHeight;

      if (!st.running) {
        clearInterval(syncPollTimer);
        syncPollTimer = null;
        $("#btnSyncInc").disabled = false;
        $("#btnSyncFull").disabled = false;
        $("#syncBannerTitle").textContent = st.error
          ? `Hata ile tamamlandı: ${st.error}`
          : `Veri güncelleme tamamlandı (${st.finished_at || ""})`;
        await refreshActiveView();
      }
    } catch {}
  };
  poll();
  syncPollTimer = setInterval(poll, 1200);
}

async function triggerPublish() {
  const res = await apiPost("/api/publish/start", {});
  $("#syncBanner").classList.add("visible");
  $("#syncBannerTitle").textContent = res.ok
    ? "GitHub Pages yayını hazırlanıyor ve yükleniyor..."
    : res.message || "Yayın başlatılamadı";
  if (res.ok) startPublishPolling();
}

function startPublishPolling() {
  $("#syncBanner").classList.add("visible");
  const btn = $("#btnPublishGh");
  if (btn) btn.disabled = true;
  if (publishPollTimer) clearInterval(publishPollTimer);

  const poll = async () => {
    try {
      const st = await apiGet("/api/publish/status");
      const logEl = $("#syncLog");
      logEl.textContent = (st.logs || []).join("\n") || "Hazırlanıyor...";
      logEl.scrollTop = logEl.scrollHeight;

      if (!st.running) {
        clearInterval(publishPollTimer);
        publishPollTimer = null;
        if (btn) btn.disabled = false;
        const url = st.last_summary?.pages_url;
        $("#syncBannerTitle").textContent = st.error
          ? `GitHub yayını hatası: ${st.error}`
          : `GitHub Pages güncellendi (${st.finished_at || ""})${url ? " • " + url : ""}`;
      }
    } catch {}
  };
  poll();
  publishPollTimer = setInterval(poll, 1000);
}

async function refreshActiveView() {
  await loadOverview();
  await loadResults();
  await loadStudents();
  await loadAnalyticsCohort();
  await loadQuestions();
  await loadKazanimlar();
  await loadArchive();
}

// =========================================================================
// ADVANCED PSYCHOMETRIC ANALYTICS & TREND TAB
// =========================================================================

function profilePillHtml(code, label, hiddenGrowth = false) {
  const map = {
    strong_up: "pill-green",
    steady_up: "pill-teal",
    noisy_up: "pill-blue",
    high_plateau: "pill-purple",
    stable: "pill-gray",
    volatile: "pill-amber",
    mild_down: "pill-amber",
    risk_down: "pill-red",
    insufficient: "pill-gray",
  };
  let html = `<span class="pill ${map[code] || "pill-gray"}">${esc(label)}</span>`;
  if (hiddenGrowth) {
    html += ` <span class="pill pill-green" title="Okul sıralaması sabit kalsa da zorluk-eşitlenmiş neti ve Türkiye dilimi yükseliyor">★ Gizli Gelişim</span>`;
  }
  return html;
}

function zorlukPillHtml(idx, label) {
  if (idx === null || idx === undefined) {
    return `<span class="pill pill-amber" title="Türkiye geneli katılım 1000'den az olduğu için ağırlıklandırma yapılmadı; ham net kullanıldı">${esc(label || "Ham (N<1000)")}</span>`;
  }
  const n = Number(idx);
  const cls = n >= 65 ? "pill-red" : n >= 56 ? "pill-amber" : n <= 35 ? "pill-green" : n <= 44 ? "pill-teal" : "pill-gray";
  return `<span class="pill ${cls}">${fmtNum(n, 0)} ${esc(label || "")}</span>`;
}

function miniSlopeBadge(prefix, v) {
  if (v === null || v === undefined) return `<span class="mini-sl flat">${prefix}:—</span>`;
  const n = Number(v);
  const cls = n >= 0.4 ? "pos" : n <= -0.4 ? "neg" : "flat";
  const sign = n > 0 ? "+" : "";
  return `<span class="mini-sl ${cls}">${prefix}:${sign}${fmtNum(n, 1)}</span>`;
}

function buildAnalyticsQuery(extra = {}) {
  const [sort, dir] = ($("#anSort").value || "eff_slope_30d:desc").split(":");
  const p = new URLSearchParams();
  const vals = {
    test: $("#anFocusTest").value || "toplam",
    sinif: $("#anSinif").value || "",
    profile: $("#anProfile").value || "",
    min_exams: $("#anMinExams").value || "4",
    q: $("#anQ").value.trim(),
    sort,
    dir,
    ...extra,
  };
  for (const [k, v] of Object.entries(vals)) {
    if (v !== "" && v != null) p.set(k, v);
  }
  return p.toString();
}

function renderCalibrations(data) {
  const sg = (data.school_growth || {}).toplam || {};
  const refs = data.ref_means || {};
  $("#anSchoolTide").textContent =
    `Referans Türkiye Ort.: Toplam ${fmtNum(refs.toplam, 1)} (TR ${fmtNum(refs.turkce, 1)} • SOS ${fmtNum(refs.sosyal, 1)} • MAT ${fmtNum(refs.matematik, 1)} • FEN ${fmtNum(refs.fen, 1)}) | Kurum Geneli Eşitlenmiş Gelişim: ${sg.slope_per_30d >= 0 ? "+" : ""}${fmtNum(sg.slope_per_30d, 2)} net/ay`;

  const grid = $("#calibGrid");
  grid.innerHTML = (data.calibrations || [])
    .map((e, idx) => {
      const rom = getExamRoman(e.sinavno, idx);
      const t = e.tests || {};
      const warn = e.unequated_low_n
        ? `<span class="pill pill-amber" title="Türkiye geneli katılım 1000'den az — ağırlıklandırma yapılmadı, ham net kullanılıyor">N=${fmtInt(e.katilim_genel)}</span>`
        : `<span class="muted">N=${fmtInt(e.katilim_genel)}</span>`;
      const deltaTxt = e.unequated_low_n
        ? `<span class="muted">Ham Net</span>`
        : `<span>Δ ${t.toplam?.delta >= 0 ? "+" : ""}${fmtNum(t.toplam?.delta, 1)}</span>`;
      const subRow = e.unequated_low_n
        ? `<div class="calib-sub" style="margin-top:3px;font-size:10.5px;"><span>Ağırlıklandırma dışı (&lt;1000 kişi)</span></div>`
        : `<div class="calib-sub" style="margin-top:3px;font-size:10.5px;">
            <span>TR:${fmtNum(t.turkce?.zorluk_endeksi, 0)}</span>
            <span>SOS:${fmtNum(t.sosyal?.zorluk_endeksi, 0)}</span>
            <span>MAT:${fmtNum(t.matematik?.zorluk_endeksi, 0)}</span>
            <span>FEN:${fmtNum(t.fen?.zorluk_endeksi, 0)}</span>
          </div>`;
      return `<div class="calib-item">
        <div class="calib-item-top">
          <span style="display:inline-flex;align-items:center;gap:5px;">
            <span class="roman-badge-sm">${esc(rom)}</span>
            <span class="muted" style="font-size:11px">${esc(e.tarih_gun)}</span>
          </span>
          ${zorlukPillHtml(e.zorluk_endeksi, e.zorluk_etiket)}
        </div>
        <div class="calib-name" title="${esc(e.sinav_adi)}">${esc(e.sinav_adi)}</div>
        <div class="calib-sub">
          <span>TR Ort: <strong>${fmtNum(t.toplam?.mu_genel, 1)}</strong></span>
          ${deltaTxt}
          ${warn}
        </div>
        ${subRow}
      </div>`;
    })
    .join("");
}

async function loadAnalyticsCohort() {
  const data = await apiGet(`/api/analytics/cohort?${buildAnalyticsQuery()}`);
  ANALYTICS_COHORT = data;
  renderCalibrations(data);

  const pc = data.profile_counts || {};
  $("#anSummaryStrip").innerHTML = `
    <span>Gösterilen Öğrenci: ${fmtInt(data.total)}</span>
    <span style="color:#059669">Güçlü/İstikrarlı Yükseliş: ${fmtInt((pc.strong_up || 0) + (pc.steady_up || 0))}</span>
    <span style="color:#0f766e">★ Gizli Gelişim: ${fmtInt(data.hidden_growth_count || 0)}</span>
    <span style="color:#d97706">Dalgalı / Trende Oturmuyor: ${fmtInt((pc.volatile || 0) + (pc.noisy_up || 0))}</span>
    <span style="color:#dc2626">Düşüş / Uyarı: ${fmtInt((pc.risk_down || 0) + (pc.mild_down || 0))}</span>
  `;

  // Populate quick-jump selector
  const qSel = $("#anQuickStudent");
  const curSel = ANALYTICS_SELECTED_KEY || qSel.value;
  qSel.innerHTML = data.rows
    .map(
      (r) => `<option value="${esc(r.student_key)}">${esc(r.ad_soyad)} (${esc(r.sinif_adi)}) • ${r.eff_slope_30d >= 0 ? "+" : ""}${fmtNum(r.eff_slope_30d, 2)}/ay</option>`
    )
    .join("");

  if (!data.rows.length) {
    $("#anTbody").innerHTML = `<tr><td colspan="12" class="empty">Bu filtrelere uyan öğrenci bulunamadı.</td></tr>`;
    return;
  }

  const keyExists = data.rows.some((r) => r.student_key === curSel);
  const targetKey = keyExists ? curSel : data.rows[0].student_key;
  qSel.value = targetKey;

  $("#anTbody").innerHTML = data.rows
    .map((r) => {
      const ss = r.sub_slopes || {};
      const outBadge =
        r.outlier_count > 0
          ? ` <span class="pill pill-red" title="${r.outlier_count} uç değer trend hesabından budandı">${r.outlier_count} uç</span>`
          : "";
      const selCls = r.student_key === targetKey ? "clickable tr-selected" : "clickable";
      const slopeCls = r.eff_slope_30d >= 1.2 ? "pill-green" : r.eff_slope_30d <= -1.0 ? "pill-red" : "pill-gray";
      const stabCls = r.stability_score >= 70 ? "pill-green" : r.stability_score >= 45 ? "pill-amber" : "pill-red";
      const accCls = r.accel_label === "İvmeleniyor" ? "pill-green" : r.accel_label === "Yavaşlıyor" ? "pill-amber" : "pill-gray";
      return `<tr class="${selCls}" data-skey="${esc(r.student_key)}">
        <td><strong>${esc(r.ad_soyad)}</strong><div class="muted" style="font-size:11px">No: ${esc(r.ogr_no)}${outBadge}</div></td>
        <td><span class="pill pill-gray">${esc(r.sinif_adi)}</span></td>
        <td class="num">${fmtInt(r.exam_count)}</td>
        <td>${profilePillHtml(r.profile_code, r.profile, r.hidden_growth)}</td>
        <td class="num">${fmtNum(r.baseline_ma, 1)} → <strong>${fmtNum(r.current_ewma, 1)}</strong></td>
        <td class="num">
          <span class="pill ${slopeCls}">${r.eff_slope_30d >= 0 ? "+" : ""}${fmtNum(r.eff_slope_30d, 2)}</span>
          <div class="muted" style="font-size:10.5px">Ham: ${r.slope_30d >= 0 ? "+" : ""}${fmtNum(r.slope_30d, 1)}</div>
        </td>
        <td class="num">
          <strong>${fmtNum(r.r2, 2)}</strong>
          <div class="muted" style="font-size:10.5px">p=${fmtNum(r.mk_p, 3)}</div>
        </td>
        <td class="num"><span class="pill ${stabCls}">${fmtNum(r.stability_score, 0)}</span></td>
        <td><span class="pill ${accCls}">${esc(r.accel_label)}</span></td>
        <td class="num">
          %${fmtNum(r.nat_pct_start, 0)} → <strong>%${fmtNum(r.nat_pct_recent, 0)}</strong>
          <div class="muted" style="font-size:10.5px">ΔZ: ${r.nat_z_slope >= 0 ? "+" : ""}${fmtNum(r.nat_z_slope, 2)}/ay</div>
        </td>
        <td class="num">
          ${fmtNum(r.proj_60d, 1)} → <strong style="color:#1d4ed8">${fmtNum(r.proj_yks, 1)}</strong>
          <div class="muted" style="font-size:10.5px">[${fmtNum(r.proj_yks_lo, 0)}–${fmtNum(r.proj_yks_hi, 0)}]</div>
        </td>
        <td>
          <div class="mini-slopes">
            ${miniSlopeBadge("TR", ss.turkce)}
            ${miniSlopeBadge("S", ss.sosyal)}
            ${miniSlopeBadge("M", ss.matematik)}
            ${miniSlopeBadge("F", ss.fen)}
          </div>
        </td>
      </tr>`;
    })
    .join("");

  $$("#anTbody tr.clickable").forEach((tr) => {
    tr.addEventListener("click", () => {
      selectAnalyticsStudent(tr.dataset.skey, true);
    });
  });

  await selectAnalyticsStudent(targetKey, false);
}

async function selectAnalyticsStudent(studentKey, scrollUp = false) {
  if (!studentKey) return;
  ANALYTICS_SELECTED_KEY = studentKey;
  $("#anQuickStudent").value = studentKey;
  $$("#anTbody tr").forEach((tr) =>
    tr.classList.toggle("tr-selected", tr.dataset.skey === studentKey)
  );

  const data = await apiGet(`/api/analytics/student?student_key=${encodeURIComponent(studentKey)}`);
  ANALYTICS_STUDENT = data;
  renderStudentCockpit();
  if (scrollUp) {
    $("#trendCockpit").scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

function renderProjectionChartSvg(series, metaLabel, maxQ, isZ = false) {
  const pts = series.points || [];
  if (pts.length < 2) {
    return '<div class="empty">Grafik ve projeksiyon için en az 2 sınav verisi gerekiyor.</div>';
  }
  const horizonKey = $("#anHorizon").value || "yks";
  const showRaw = $("#anShowRaw").checked;
  const showSchool = $("#anShowSchool").checked && !isZ;

  const fullCurve = (series.projections && series.projections.curve) || [];
  const maxMonthsMap = {
    d60: 2.05,
    d90: 3.05,
    yks: 99,
  };
  const limitM = maxMonthsMap[horizonKey] || 99;
  const projCurve = fullCurve.filter((c) => c.months_ahead <= limitM);
  if (projCurve.length < 2 && fullCurve.length >= 2) projCurve.push(fullCurve[1]);

  const W = 980;
  const H = 316;
  const pad = { top: 26, right: 64, bottom: 56, left: 52 };
  const iw = W - pad.left - pad.right;
  const ih = H - pad.top - pad.bottom;
  const yAxis = pad.top + ih;

  const tMin = pts[0].t_months;
  const tLast = pts[pts.length - 1].t_months;
  const tMax = Math.max(tLast + 0.5, projCurve.length ? projCurve[projCurve.length - 1].t_months : tLast + 1);
  const tSpan = Math.max(0.25, tMax - tMin);

  const yVals = [];
  pts.forEach((p) => {
    yVals.push(p.equated, p.ewma);
    if (showRaw) yVals.push(p.raw);
    if (showSchool && p.kurum_esitlenmis != null) yVals.push(p.kurum_esitlenmis);
  });
  projCurve.forEach((c) => yVals.push(c.value, c.lo80, c.hi80, c.lo95, c.hi95));

  let yMin = Math.min(...yVals);
  let yMax = Math.max(...yVals);
  const yPad = Math.max(isZ ? 0.3 : 2.5, (yMax - yMin) * 0.12);
  yMin = isZ ? Math.max(-3.5, yMin - yPad) : Math.max(0, Math.floor(yMin - yPad));
  yMax = isZ ? Math.min(3.5, yMax + yPad) : Math.min(maxQ, Math.ceil(yMax + yPad));
  if (yMax - yMin < (isZ ? 0.8 : 4)) {
    yMax += isZ ? 0.5 : 3;
    yMin = isZ ? yMin - 0.5 : Math.max(0, yMin - 2);
  }
  const ySpan = yMax - yMin;

  const xAt = (t) => pad.left + ((t - tMin) / tSpan) * iw;
  const yAt = (v) => pad.top + ih - ((v - yMin) / ySpan) * ih;

  // Grid lines
  let svg = "";
  for (let g = 0; g <= 5; g++) {
    const val = yMin + (ySpan * g) / 5;
    const y = yAt(val);
    svg += `<line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="#e2e8f0" stroke-dasharray="3,3"/>`;
    svg += `<text x="${pad.left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="#64748b">${fmtNum(val, isZ ? 1 : 0)}</text>`;
  }

  // Projection zone background & divider
  const xSplit = xAt(tLast);
  svg += `<rect x="${xSplit.toFixed(1)}" y="${pad.top}" width="${Math.max(0, W - pad.right - xSplit).toFixed(1)}" height="${ih}" fill="#f8fafc"/>`;
  svg += `<line x1="${xSplit.toFixed(1)}" y1="${pad.top}" x2="${xSplit.toFixed(1)}" y2="${yAxis.toFixed(1)}" stroke="#94a3b8" stroke-dasharray="4,4"/>`;
  svg += `<line x1="${pad.left}" y1="${yAxis.toFixed(1)}" x2="${W - pad.right}" y2="${yAxis.toFixed(1)}" stroke="#cbd5e1" stroke-width="1"/>`;
  svg += `<text x="${(xSplit + 6).toFixed(1)}" y="${pad.top + 13}" font-size="10.5" font-weight="700" fill="#64748b">PROJEKSİYON →</text>`;

  // Confidence cones (95% & 80%)
  if (projCurve.length >= 2) {
    const poly = (loKey, hiKey) => {
      const top = projCurve.map((c) => `${xAt(c.t_months).toFixed(1)},${yAt(c[hiKey]).toFixed(1)}`).join(" ");
      const bot = [...projCurve].reverse().map((c) => `${xAt(c.t_months).toFixed(1)},${yAt(c[loKey]).toFixed(1)}`).join(" ");
      return `${top} ${bot}`;
    };
    svg += `<polygon points="${poly("lo95", "hi95")}" fill="#6366f1" fill-opacity="0.10"/>`;
    svg += `<polygon points="${poly("lo80", "hi80")}" fill="#6366f1" fill-opacity="0.20"/>`;
  }

  // School equated average curve
  if (showSchool) {
    const scCoords = pts
      .filter((p) => p.kurum_esitlenmis != null)
      .map((p) => [xAt(p.t_months), yAt(p.kurum_esitlenmis)]);
    if (scCoords.length >= 2) {
      const d = scCoords.map((c, i) => `${i === 0 ? "M" : "L"}${c[0].toFixed(1)},${c[1].toFixed(1)}`).join(" ");
      svg += `<path d="${d}" fill="none" stroke="#94a3b8" stroke-width="1.6" stroke-dasharray="2,4"/>`;
    }
  }

  // Raw net faint curve
  if (showRaw) {
    const rawD = pts.map((p, i) => `${i === 0 ? "M" : "L"}${xAt(p.t_months).toFixed(1)},${yAt(p.raw).toFixed(1)}`).join(" ");
    svg += `<path d="${rawD}" fill="none" stroke="#cbd5e1" stroke-width="1.6" stroke-dasharray="4,3"/>`;
    pts.forEach((p, idx) => {
      const rom = getExamRoman(p.sinavno, idx);
      svg += `<circle cx="${xAt(p.t_months).toFixed(1)}" cy="${yAt(p.raw).toFixed(1)}" r="2.8" fill="#cbd5e1"><title>${esc(rom)} • ${esc(p.tarih_gun)} ${esc(p.sinav_adi)} — Ham: ${fmtNum(p.raw, 2)}</title></circle>`;
    });
  }

  // Robust fitted historical trend line (spanning clean history)
  const trD = `M${xAt(pts[0].t_months).toFixed(1)},${yAt(Math.max(yMin, Math.min(yMax, pts[0].trend_fit))).toFixed(1)} L${xAt(pts[pts.length - 1].t_months).toFixed(1)},${yAt(Math.max(yMin, Math.min(yMax, pts[pts.length - 1].trend_fit))).toFixed(1)}`;
  svg += `<path d="${trD}" fill="none" stroke="#9333ea" stroke-width="1.8" stroke-dasharray="6,4" opacity="0.7"/>`;

  // EWMA smooth moving average line
  const ewD = pts.map((p, i) => `${i === 0 ? "M" : "L"}${xAt(p.t_months).toFixed(1)},${yAt(p.ewma).toFixed(1)}`).join(" ");
  svg += `<path d="${ewD}" fill="none" stroke="#059669" stroke-width="2.4"/>`;

  // Difficulty-equated true net line (connecting non-outlier points)
  const cleanPts = pts.filter((p) => !p.is_outlier);
  if (cleanPts.length >= 2) {
    const eqD = cleanPts.map((p, i) => `${i === 0 ? "M" : "L"}${xAt(p.t_months).toFixed(1)},${yAt(p.equated).toFixed(1)}`).join(" ");
    svg += `<path d="${eqD}" fill="none" stroke="#2563eb" stroke-width="2.6"/>`;
  }

  // Projection median trajectory
  let firstProjLeft = Infinity;
  if (projCurve.length >= 2) {
    const prD = projCurve.map((c, i) => `${i === 0 ? "M" : "L"}${xAt(c.t_months).toFixed(1)},${yAt(c.value).toFixed(1)}`).join(" ");
    svg += `<path d="${prD}" fill="none" stroke="#4f46e5" stroke-width="2.8" stroke-dasharray="7,4"/>`;
    const futurePts = projCurve.slice(1);
    const lastFutureX = xAt(futurePts[futurePts.length - 1].t_months);
    const lastFutureHalf = Math.max(24, String(futurePts[futurePts.length - 1].label || "").length * 3.4);
    let lastProjRight = -Infinity;
    futurePts.forEach((c, fi) => {
      const cx = xAt(c.t_months);
      const cy = yAt(c.value);
      const isLast = fi === futurePts.length - 1;
      const halfW = Math.max(20, String(c.label || "").length * 3.4);
      svg += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4.2" fill="#4f46e5" stroke="#fff" stroke-width="1.8"><title>${esc(c.label)} (${esc(c.date)}): ${fmtNum(c.value, 2)} [%80 aralık: ${fmtNum(c.lo80, 1)} – ${fmtNum(c.hi80, 1)}]</title></circle>`;
      const collidesPrev = cx - halfW < lastProjRight + 8;
      const collidesLast = !isLast && cx + halfW > lastFutureX - lastFutureHalf - 8;
      if (isLast || (!collidesPrev && !collidesLast)) {
        if (firstProjLeft === Infinity) firstProjLeft = cx - halfW;
        lastProjRight = cx + halfW;
        svg += `<line x1="${cx.toFixed(1)}" y1="${yAxis.toFixed(1)}" x2="${cx.toFixed(1)}" y2="${(yAxis + 5).toFixed(1)}" stroke="#818cf8" stroke-width="1"/>`;
        svg += `<text x="${cx.toFixed(1)}" y="${(yAxis + 17).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#4f46e5">${esc(c.label)}</text>`;
        svg += `<text x="${cx.toFixed(1)}" y="${(yAxis + 32).toFixed(1)}" text-anchor="middle" font-size="9.5" fill="#94a3b8">${esc(c.date.slice(5))}</text>`;
      }
    });
    const endP = projCurve[projCurve.length - 1];
    svg += `<text x="${(xAt(endP.t_months) + 8).toFixed(1)}" y="${(yAt(endP.value) + 4).toFixed(1)}" font-size="11.5" font-weight="800" fill="#4f46e5">${fmtNum(endP.value, 1)}</text>`;
  }

  // Data markers (normal blue dots vs trimmed red outlier X rings) & Roman numeral X-axis labels
  const romanAxisItems = [];
  const romanLegendItems = [];
  pts.forEach((p, idx) => {
    const cx = xAt(p.t_months);
    const cy = yAt(p.equated);
    const rom = getExamRoman(p.sinavno, idx);
    if (p.is_outlier) {
      svg += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="6.5" fill="#fef2f2" stroke="#dc2626" stroke-width="2.2"><title>${esc(rom)} • BUDANAN UÇ DEĞER — ${esc(p.tarih_gun)} ${esc(p.sinav_adi)} | Eşitlenmiş: ${fmtNum(p.equated, 2)} | ${esc(p.outlier_reason)}</title></circle>`;
      svg += `<text x="${cx.toFixed(1)}" y="${(cy + 3.5).toFixed(1)}" text-anchor="middle" font-size="10" font-weight="800" fill="#dc2626">✕</text>`;
    } else {
      svg += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4.2" fill="#fff" stroke="#2563eb" stroke-width="2.3"><title>${esc(rom)} • ${esc(p.tarih_gun)} ${esc(p.sinav_adi)} | Ham: ${fmtNum(p.raw, 2)} → ${p.unequated_low_n ? "Ham Net (N<1000)" : "Eşitlenmiş: " + fmtNum(p.equated, 2) + " (Zorluk: " + fmtNum(p.zorluk_endeksi, 0) + ")"} | EWMA: ${fmtNum(p.ewma, 2)}</title></circle>`;
    }
    romanAxisItems.push({
      x: cx,
      roman: rom,
      title: `${rom} • ${formatDateTr(p.tarih_gun)} — ${p.sinav_adi}`,
      isOutlier: Boolean(p.is_outlier),
    });
    romanLegendItems.push({
      roman: rom,
      sinav_adi: p.sinav_adi,
      tarih_gun: p.tarih_gun,
      yayin_adi: p.yayin_adi,
      isOutlier: Boolean(p.is_outlier),
    });
  });

  const placedRoman = placeRomanAxisLabels(romanAxisItems, yAxis, firstProjLeft - 8);
  svg += placedRoman.svg;
  const finalH = yAxis + (placedRoman.rowsUsed >= 3 ? 58 : 44);

  const legend = `
    <div style="display:flex;flex-wrap:wrap;gap:14px;margin-bottom:8px;font-size:12px;font-weight:600;color:#334155;">
      <span><span style="display:inline-block;width:12px;height:3px;background:#2563eb;vertical-align:middle;margin-right:5px"></span>Zorluk-Eşitlenmiş ${esc(metaLabel)}</span>
      <span><span style="display:inline-block;width:12px;height:3px;background:#059669;vertical-align:middle;margin-right:5px"></span>EWMA Hareketli Ort.</span>
      <span><span style="display:inline-block;width:12px;height:3px;background:#4f46e5;vertical-align:middle;margin-right:5px"></span>Projeksiyon & %80/%95 Güven Bandı</span>
      ${showRaw ? '<span><span style="display:inline-block;width:12px;height:3px;background:#cbd5e1;vertical-align:middle;margin-right:5px"></span>Ham Net</span>' : ""}
      ${showSchool ? '<span><span style="display:inline-block;width:12px;height:3px;background:#94a3b8;vertical-align:middle;margin-right:5px"></span>Kurum Ort. (Eşitlenmiş)</span>' : ""}
      ${series.outlier_count ? '<span style="color:#dc2626">✕ Budanan Uç Değer</span>' : ""}
    </div>`;

  const romanDirectory = renderRomanLegendHtml(romanLegendItems, "analytics-main-chart");

  return `${legend}<svg viewBox="0 0 ${W} ${finalH}">${svg}</svg>${romanDirectory}`;
}

function renderMiniSparkline(series, maxQ) {
  const pts = (series.points || []).filter((p) => !p.is_outlier);
  if (pts.length < 2) return '<div class="muted" style="font-size:11px;margin-top:6px;">Yetersiz veri</div>';
  const proj = (series.projections || {}).yks;
  const vals = pts.map((p) => p.equated);
  if (proj) vals.push(proj.value);
  const lo = Math.max(0, Math.min(...vals) - 1);
  const hi = Math.min(maxQ, Math.max(...vals) + 1);
  const span = Math.max(1, hi - lo);
  const W = 220, H = 44;
  const all = [...pts.map((p) => p.equated)];
  const xStep = (W - 24) / Math.max(1, all.length);
  const d = all.map((v, i) => `${i === 0 ? "M" : "L"}${(4 + i * xStep).toFixed(1)},${(H - 4 - ((v - lo) / span) * (H - 8)).toFixed(1)}`).join(" ");
  let projLine = "";
  if (proj) {
    const x1 = 4 + (all.length - 1) * xStep;
    const y1 = H - 4 - ((all[all.length - 1] - lo) / span) * (H - 8);
    const x2 = W - 4;
    const y2 = H - 4 - ((proj.value - lo) / span) * (H - 8);
    projLine = `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#4f46e5" stroke-width="2" stroke-dasharray="4,3"/>`;
  }
  const color = (series.eff_slope_30d || 0) >= 0.4 ? "#059669" : (series.eff_slope_30d || 0) <= -0.4 ? "#dc2626" : "#2563eb";
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:44px;margin-top:4px;"><path d="${d}" fill="none" stroke="${color}" stroke-width="2.2"/>${projLine}</svg>`;
}

function renderStudentCockpit() {
  const st = ANALYTICS_STUDENT;
  if (!st) return;

  const isZ = ANALYTICS_METRIC === "national_z";
  const metaMap = {
    toplam: { label: "TYT Toplam", maxQ: 120 },
    turkce: { label: "TYT Türkçe", maxQ: 40 },
    sosyal: { label: "TYT Sosyal", maxQ: 20 },
    matematik: { label: "TYT Matematik", maxQ: 40 },
    fen: { label: "TYT Fen", maxQ: 20 },
    national_z: { label: "Türkiye Probit Z", maxQ: 3.5 },
  };
  const meta = metaMap[ANALYTICS_METRIC] || metaMap.toplam;
  const series = isZ ? st.national_z : st.tests[ANALYTICS_METRIC];

  $("#anStuName").textContent = st.ad_soyad;
  $("#anStuBadges").innerHTML = profilePillHtml(series.profile_code, series.profile, st.hidden_growth);
  $("#anStuSub").textContent = `${st.sinif_adi} • No: ${st.ogr_no} • ${st.exam_count} sınav (${series.n_used} geçerli, ${series.outlier_count} uç değer budandı) • Güvenilirlik ağırlığı: %${fmtNum((series.reliability_shrink || 0) * 100, 0)}`;

  $$("#anMetricTabs .pill-tab").forEach((b) =>
    b.classList.toggle("active", b.dataset.metric === ANALYTICS_METRIC)
  );

  $("#anMainChart").innerHTML = renderProjectionChartSvg(series, meta.label, meta.maxQ, isZ);

  // Paradox / decomposition note
  const pBox = $("#anParadoxBox");
  if (st.paradox_note) {
    pBox.style.display = "block";
    pBox.className = st.hidden_growth ? "paradox-box hidden-growth" : "paradox-box";
    pBox.textContent = st.paradox_note;
  } else {
    pBox.style.display = "none";
  }

  // 6 diagnostic cards
  const pr = series.projections || {};
  const d60 = pr.d60 || {};
  const dyks = pr.yks || {};
  const drv = st.driver_test;
  const drg = st.drag_test;

  const diagCards = [
    [
      "Başlangıç Bazı → Güncel EWMA",
      `${fmtNum(series.baseline_ma, 2)} → ${fmtNum(series.current_ewma, 2)}`,
      `Son 3 Ort.: ${fmtNum(series.recent_ma, 2)} (Fark: ${series.ma_delta >= 0 ? "+" : ""}${fmtNum(series.ma_delta, 2)})`,
    ],
    [
      "Gerçek Gelişim Hızı & İvme",
      `${series.eff_slope_30d >= 0 ? "+" : ""}${fmtNum(series.eff_slope_30d, 2)} / ay`,
      `Ham Robust: ${series.slope_30d >= 0 ? "+" : ""}${fmtNum(series.slope_30d, 2)} • İvme: ${series.accel_label}`,
    ],
    [
      "Trende Oturma & İstikrar",
      `R² = ${fmtNum(series.r2, 2)} • İstikrar ${fmtNum(series.stability_score, 0)}/100`,
      `Mann-Kendall τ=${fmtNum(series.mk_tau, 2)}, p=${fmtNum(series.mk_p, 3)} • σ=${fmtNum(series.volatility_sigma, 2)}`,
    ],
    [
      "Türkiye Dilimi (Kurumdan Bağımsız)",
      `%${fmtNum(st.nat_pct_start, 1)} → %${fmtNum(st.nat_pct_recent, 1)}`,
      `Probit Z Eğimi: ${st.national_z.slope_30d >= 0 ? "+" : ""}${fmtNum(st.national_z.slope_30d, 2)}/ay • Kurum Z: ${st.school_z.slope_30d >= 0 ? "+" : ""}${fmtNum(st.school_z.slope_30d, 2)}/ay`,
    ],
    [
      "+60 Gün & YKS Projeksiyonu",
      `${fmtNum(d60.value, 1)} → ${fmtNum(dyks.value, 1)}`,
      `YKS %80 Güven Bandı: [${fmtNum(dyks.lo80, 1)} – ${fmtNum(dyks.hi80, 1)}]`,
    ],
    [
      "Test Dinamiği & Uç Değerler",
      drv ? `↑ ${drv.label.replace("TYT ", "")} (${drv.slope_30d >= 0 ? "+" : ""}${fmtNum(drv.slope_30d, 1)})` : "—",
      `${drg ? `↓ ${drg.label.replace("TYT ", "")} (${drg.slope_30d >= 0 ? "+" : ""}${fmtNum(drg.slope_30d, 1)})` : ""} • Budanan: ${series.outlier_count}`,
    ],
  ];

  $("#anDiagGrid").innerHTML = diagCards
    .map(
      ([l, v, s]) => `<div class="diag-card">
        <div class="diag-label">${esc(l)}</div>
        <div class="diag-val">${esc(v)}</div>
        <div class="diag-sub">${esc(s)}</div>
      </div>`
    )
    .join("");

  // 4 Test Cards
  const subDefs = [
    ["turkce", "TYT Türkçe", 40],
    ["sosyal", "TYT Sosyal", 20],
    ["matematik", "TYT Matematik", 40],
    ["fen", "TYT Fen", 20],
  ];
  $("#anSubtestGrid").innerHTML = subDefs
    .map(([key, title, mq]) => {
      const ts = st.tests[key] || {};
      const act = ANALYTICS_METRIC === key ? "active" : "";
      const yk = (ts.projections || {}).yks || {};
      return `<div class="subtest-card ${act}" data-submetric="${key}">
        <div class="subtest-top">
          <strong>${title} <span class="muted" style="font-weight:500">(${mq})</span></strong>
          ${profilePillHtml(ts.profile_code, ts.profile)}
        </div>
        ${renderMiniSparkline(ts, mq)}
        <div class="subtest-stats">
          <div><span>Baş → EWMA</span><strong>${fmtNum(ts.baseline_ma, 1)} → ${fmtNum(ts.current_ewma, 1)}</strong></div>
          <div><span>Hız (/ay)</span><strong>${ts.eff_slope_30d >= 0 ? "+" : ""}${fmtNum(ts.eff_slope_30d, 2)}</strong></div>
          <div><span>R² / YKS Proj</span><strong>${fmtNum(ts.r2, 2)} / ${fmtNum(yk.value, 1)}</strong></div>
        </div>
      </div>`;
    })
    .join("");

  $$("#anSubtestGrid .subtest-card").forEach((card) => {
    card.addEventListener("click", () => {
      ANALYTICS_METRIC = card.dataset.submetric;
      renderStudentCockpit();
    });
  });

  // Per-exam calibration detail table
  $("#anDetailMetricLbl").textContent = `Aktif Seri: ${meta.label}`;
  const ptsAll = series.points || [];
  const ptsRev = [...ptsAll].reverse();
  $("#anExamTableBody").innerHTML = ptsRev
    .map((p, revIdx) => {
      const rom = getExamRoman(p.sinavno, ptsAll.length - 1 - revIdx);
      const statusBadge = p.is_outlier
        ? `<span class="pill pill-red" title="${esc(p.outlier_reason)}">✕ Budandı (${p.mod_z >= 0 ? "+" : ""}${fmtNum(p.mod_z, 1)}σ)</span>`
        : `<span class="pill pill-green">Geçerli</span>`;
      const dDelta = p.delta >= 0 ? `+${fmtNum(p.delta, 2)}` : fmtNum(p.delta, 2);
      const resStr = p.residual >= 0 ? `+${fmtNum(p.residual, 2)}` : fmtNum(p.residual, 2);
      return `<tr style="${p.is_outlier ? "background:#fef2f2;" : ""}">
        <td class="muted">${esc(p.tarih_gun)}</td>
        <td><span class="roman-badge-sm${p.is_outlier ? " is-outlier" : ""}">${esc(rom)}</span> <strong>${esc(p.sinav_adi)}</strong>${p.small_sample_warn ? ' <span class="pill pill-amber" style="font-size:10px">N=' + fmtInt(p.katilim_genel) + "</span>" : ""}</td>
        <td class="num">${zorlukPillHtml(p.zorluk_endeksi, p.unequated_low_n ? "Ham (N<1000)" : "")}</td>
        <td class="num">${fmtNum(p.raw, 2)}</td>
        <td class="num" style="color:${p.unequated_low_n ? "#64748b" : (p.delta >= 0 ? "#059669" : "#dc2626")};font-weight:600">${p.unequated_low_n ? "0,00 (Ham)" : dDelta}</td>
        <td class="num"><strong>${fmtNum(p.equated, 2)}</strong></td>
        <td class="num">${fmtNum(p.ewma, 2)}</td>
        <td class="num muted">${resStr}</td>
        <td>${statusBadge}</td>
        <td class="num">${fmtInt(p.derece_kurum)} / <span class="muted">${fmtInt(p.katilim_kurum)}</span></td>
        <td class="num">${p.nat_pct != null ? `%${fmtNum(p.nat_pct, 1)}` : "—"}</td>
      </tr>`;
    })
    .join("");
}

function bindEvents() {
  $$(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      $$(".tab-btn").forEach((b) => b.classList.remove("active"));
      $$(".tab-pane").forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      $(`#tab-${btn.dataset.tab}`).classList.add("active");
    });
  });

  $("#btnSyncInc").addEventListener("click", () => triggerSync(false));
  $("#btnSyncFull").addEventListener("click", () => {
    if (confirm("Tüm YKS sınavları baştan indirilsin mi?")) triggerSync(true);
  });
  if ($("#btnPublishGh")) {
    $("#btnPublishGh").addEventListener("click", () => triggerPublish());
  }
  $("#btnHideSync").addEventListener("click", () => $("#syncBanner").classList.remove("visible"));
  $("#btnOpenExports").addEventListener("click", () => apiPost("/api/open-folder", { target: "exports" }));
  $("#btnOpenRaw").addEventListener("click", () => apiPost("/api/open-folder", { target: "raw" }));
  $("#btnOpenExports2").addEventListener("click", () => apiPost("/api/open-folder", { target: "exports" }));
  $("#btnOpenExcel2").addEventListener("click", () => apiPost("/api/open-folder", { target: "excel" }));

  // Results filters
  const debRes = debounce(loadResults);
  ["#resSinav", "#resSinif", "#resDers", "#resSort"].forEach((s) => $(s).addEventListener("change", loadResults));
  ["#resQ", "#resMinNet", "#resMaxNet", "#resMinPuan", "#resMaxRank"].forEach((s) => $(s).addEventListener("input", debRes));
  $("#btnResReset").addEventListener("click", () => {
    ["#resSinav", "#resSinif", "#resDers", "#resQ", "#resMinNet", "#resMaxNet", "#resMinPuan", "#resMaxRank"].forEach((s) => ($(s).value = ""));
    $("#resSort").value = "tarih:desc";
    loadResults();
  });
  $("#btnResCsv").addEventListener("click", () => {
    downloadCsv(`/api/results?${buildResultsQuery({ format: "csv" })}`);
  });

  // Students filters
  const debStu = debounce(loadStudents);
  ["#stuSinif", "#stuSort"].forEach((s) => $(s).addEventListener("change", loadStudents));
  $("#stuQ").addEventListener("input", debStu);
  $("#btnStuCsv").addEventListener("click", () => {
    const [sort, dir] = ($("#stuSort").value || "avg_puan:desc").split(":");
    const p = new URLSearchParams({ sinif: $("#stuSinif").value, q: $("#stuQ").value.trim(), sort, dir, format: "csv" });
    downloadCsv(`/api/students?${p.toString()}`);
  });

  // Questions filters
  const debQ = debounce(loadQuestions);
  ["#qSinav", "#qSinif", "#qDers", "#qSort"].forEach((s) => $(s).addEventListener("change", loadQuestions));
  ["#qText", "#qMaxBasari", "#qMinBos"].forEach((s) => $(s).addEventListener("input", debQ));
  $("#btnQCsv").addEventListener("click", () => {
    downloadCsv(`/api/questions?${buildQuestionsQuery({ format: "csv" })}`);
  });

  // Kazanimlar filters
  const debK = debounce(loadKazanimlar);
  ["#kSinav", "#kSinif", "#kDers", "#kSort"].forEach((s) => $(s).addEventListener("change", loadKazanimlar));
  ["#kText", "#kMaxBasari"].forEach((s) => $(s).addEventListener("input", debK));
  $("#btnKCsv").addEventListener("click", () => {
    downloadCsv(`/api/kazanimlar?${buildKazanimQuery({ format: "csv" })}`);
  });

  // Archive filter
  $("#fileType").addEventListener("change", loadArchive);

  // Advanced Analytics & Trend bindings
  const debAn = debounce(loadAnalyticsCohort);
  ["#anFocusTest", "#anSinif", "#anProfile", "#anMinExams", "#anSort"].forEach((s) =>
    $(s).addEventListener("change", () => {
      if (s === "#anFocusTest") {
        ANALYTICS_METRIC = $("#anFocusTest").value || "toplam";
      }
      loadAnalyticsCohort();
    })
  );
  $("#anQ").addEventListener("input", debAn);
  $("#btnAnCsv").addEventListener("click", () => {
    downloadCsv(`/api/analytics/cohort?${buildAnalyticsQuery({ format: "csv" })}`);
  });
  $("#anQuickStudent").addEventListener("change", (e) => {
    selectAnalyticsStudent(e.target.value, false);
  });
  $$("#anMetricTabs .pill-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      ANALYTICS_METRIC = btn.dataset.metric;
      renderStudentCockpit();
    });
  });
  ["#anShowRaw", "#anShowSchool", "#anHorizon"].forEach((s) =>
    $(s).addEventListener("change", renderStudentCockpit)
  );
  $("#btnToggleCalib").addEventListener("click", () => {
    const g = $("#calibGrid");
    g.style.display = g.style.display === "none" ? "grid" : "none";
  });

  // Drawer close & jump to deep analytics
  $("#btnDrawerToAnalytics").addEventListener("click", () => {
    const oid = $("#btnDrawerToAnalytics").dataset.oid;
    const ad = $("#btnDrawerToAnalytics").dataset.ad;
    $("#studentDrawer").classList.remove("open");
    $$(".tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === "analytics"));
    $$(".tab-pane").forEach((p) => p.classList.toggle("active", p.id === "tab-analytics"));
    const key = oid ? `id:${oid}` : "";
    if (key) {
      selectAnalyticsStudent(key, true);
    } else if (ad && ANALYTICS_COHORT) {
      const m = ANALYTICS_COHORT.rows.find((r) => r.ad_soyad === ad);
      if (m) selectAnalyticsStudent(m.student_key, true);
    }
  });
  $("#btnCloseDrawer").addEventListener("click", () => $("#studentDrawer").classList.remove("open"));
  $("#studentDrawer").addEventListener("click", (e) => {
    if (e.target.id === "studentDrawer") $("#studentDrawer").classList.remove("open");
  });

  // Remember open/closed state of collapsible Roman exam directories across re-renders
  document.addEventListener(
    "toggle",
    (e) => {
      const el = e.target;
      if (el && el.matches && el.matches("details.roman-legend")) {
        const pid = el.dataset.romanPanel;
        if (!pid) return;
        if (el.open) OPEN_ROMAN_PANELS.add(pid);
        else OPEN_ROMAN_PANELS.delete(pid);
      }
    },
    true
  );
}

(async function init() {
  if (IS_STATIC) {
    document.body.classList.add("static-mode");
    const bt = $("#brandTitle");
    if (bt) bt.textContent = "Okulizyon YKS — Çevrimiçi Veri Merkezi";
  }
  bindEvents();
  if (IS_STATIC && window.OkulizyonStaticApi) {
    await window.OkulizyonStaticApi.preloadAll();
  }
  await refreshActiveView();
})();
