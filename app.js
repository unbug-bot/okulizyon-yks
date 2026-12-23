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
let SUMMARY_DATA = null;
let SCHOOL_METRIC = "toplam";
let BRANCH_METRIC = "toplam";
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

  const latestEx = OVERVIEW.sinavlar && OVERVIEW.sinavlar.length ? OVERVIEW.sinavlar[0] : null;
  const clsList = (OVERVIEW.result_classes || []).join(", ");
  const kpis = [
    ["YKS Sınavları", fmtInt(st.sinav_sayisi), "TYT deneme kataloğu (AYT hariç)"],
    ["Kurum Öğrencisi", fmtInt(st.ogrenci_sayisi), `${fmtInt(st.sinif_sayisi)} aktif şube${clsList ? ` (${clsList})` : ""}`],
    ["Sınav Sonuç Satırı", fmtInt(st.sonuc_satiri), "Öğrenci × Sınav kayıtları"],
    latestEx
      ? [
          "Son Deneme Ort.",
          `${fmtNum(latestEx.net_ort_kurum, 2)} net`,
          `${latestEx.sinav_adi} • TR: ${fmtNum(latestEx.net_ort_genel, 2)}`,
        ]
      : ["Son Deneme Ort.", "—", "Henüz deneme verisi yok"],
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

  if (OVERVIEW.sync?.running) {
    startSyncPolling();
  }
}

function setSelectOptions(sel, items, keepValue = true) {
  if (!sel) return;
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

  const clsNameOpts = OVERVIEW.result_classes.map((c) => [c, c]);
  setSelectOptions($("#resSinif"), clsNameOpts);
  setSelectOptions($("#stuSinif"), clsNameOpts);
  setSelectOptions($("#anSinif"), clsNameOpts);

  const dersOpts = [
    ...OVERVIEW.dersler_test.map((d) => [`test:${d}`, `[Ana Test] ${d}`]),
    ...OVERVIEW.dersler_alt.map((d) => [`ders:${d}`, `[Alt Ders] ${d}`]),
  ];
  setSelectOptions($("#resDers"), dersOpts);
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
  await Promise.all([
    loadResults(),
    loadStudents(),
    loadAnalyticsCohort(),
    loadSchoolBranchSummary(),
  ]);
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

// =========================================================================
// SIMPLE SCHOOL & BRANCH COMPARISON TABS (Powered by Analiz ve Trend Engine)
// =========================================================================

const SIMPLE_TESTS = [
  { key: "toplam", label: "TYT Toplam", short: "Toplam", maxQ: 120 },
  { key: "turkce", label: "TYT Türkçe", short: "Türkçe", maxQ: 40 },
  { key: "sosyal", label: "TYT Sosyal", short: "Sosyal", maxQ: 20 },
  { key: "matematik", label: "TYT Matematik", short: "Matematik", maxQ: 40 },
  { key: "fen", label: "TYT Fen", short: "Fen", maxQ: 20 },
];
const SIMPLE_TEST_BY_KEY = Object.fromEntries(SIMPLE_TESTS.map((t) => [t.key, t]));
const BRANCH_PALETTE = ["#2563eb", "#059669", "#d97706", "#7c3aed", "#e11d48", "#0891b2"];

function branchColor(idx) {
  return BRANCH_PALETTE[idx % BRANCH_PALETTE.length];
}

function simpleTrendBadgeHtml(code) {
  const map = {
    strong_up: ["pill-green", "Güçlü Yükseliş"],
    steady_up: ["pill-teal", "Yükselişte"],
    noisy_up: ["pill-blue", "Yükseliş Eğilimi"],
    high_plateau: ["pill-purple", "Yüksek İstikrar"],
    stable: ["pill-gray", "Yatay Seyir"],
    volatile: ["pill-amber", "Dalgalı"],
    mild_down: ["pill-amber", "Hafif Düşüş"],
    risk_down: ["pill-red", "Düşüşte"],
    insufficient: ["pill-gray", "Az Veri"],
  };
  const [cls, txt] = map[code] || ["pill-gray", "—"];
  return `<span class="pill ${cls}">${esc(txt)}</span>`;
}

function signedPillHtml(v, digits = 2, suffix = "", threshold = 0.25) {
  if (v === null || v === undefined || Number.isNaN(Number(v))) {
    return '<span class="muted">—</span>';
  }
  const n = Number(v);
  const cls = n >= threshold ? "pill-green" : n <= -threshold ? "pill-red" : "pill-gray";
  const sign = n > 0 ? "+" : "";
  return `<span class="pill ${cls}">${sign}${fmtNum(n, digits)}${suffix}</span>`;
}

function renderTrendDistBarHtml(buckets, title = "", compact = false) {
  if (!buckets) return "";
  const tracked = Number(buckets.tracked || 0);
  if (!tracked) {
    return `<div class="muted" style="font-size:11.5px;">Öğrenci trend dağılımı için en az 3 sınav verisi gerekiyor.</div>`;
  }
  const pct = (n) => Math.round((n / tracked) * 100);
  const items = [
    ["rising", "Yükselişte", buckets.rising || 0, "#10b981"],
    ["steady", "Yatay / İstikrarlı", buckets.steady || 0, "#94a3b8"],
    ["volatile", "Dalgalı", buckets.volatile || 0, "#f59e0b"],
    ["declining", "Düşüşte", buckets.declining || 0, "#ef4444"],
  ];
  const segs = items
    .filter(([, , c]) => c > 0)
    .map(([cls, lbl, c]) => `<div class="trend-dist-seg ${cls}" style="width:${(c / tracked) * 100}%" title="${esc(lbl)}: ${c} öğrenci (%${pct(c)})"></div>`)
    .join("");
  const legend = items
    .map(
      ([, lbl, c, col]) =>
        `<span><span class="trend-dot" style="background:${col}"></span>${esc(lbl)}: <strong>${c}</strong> <span class="muted">(%${pct(c)})</span></span>`
    )
    .join("");
  const insufTxt =
    buckets.insufficient > 0
      ? `<span class="muted">• ${buckets.insufficient} öğr. &lt;3 sınav</span>`
      : "";

  if (compact) {
    return `<div style="padding-top:6px;border-top:1px solid #f1f5f9;">
      <div class="trend-dist-bar">${segs}</div>
      <div class="trend-dist-legend" style="gap:10px;font-size:11px;margin-top:6px;">${legend}</div>
    </div>`;
  }

  return `<div class="trend-dist-box">
    <div class="trend-dist-head">
      <strong>${esc(title || "Öğrenci Trend Dağılımı")} <span class="muted" style="font-weight:500">(${tracked} öğrenci)</span></strong>
      <span style="display:flex;gap:10px;align-items:center;font-size:11.5px;">
        ${buckets.hidden_growth > 0 ? `<span class="pill pill-green">★ ${buckets.hidden_growth} Gizli Gelişim</span>` : ""}
        ${insufTxt}
      </span>
    </div>
    <div class="trend-dist-bar">${segs}</div>
    <div class="trend-dist-legend">${legend}</div>
  </div>`;
}

function renderSchoolTrendChartSvg(series, meta, showRaw = false) {
  const pts = (series && series.points) || [];
  if (pts.length < 2) {
    return '<div class="empty">Grafik için en az 2 deneme verisi gerekiyor.</div>';
  }
  const refMean = series.ref_mean;
  const fullCurve = (series.projections && series.projections.curve) || [];
  const projCurve = fullCurve.length >= 2 ? fullCurve : [];

  const W = 960;
  const H = 296;
  const pad = { top: 24, right: 72, bottom: 54, left: 50 };
  const iw = W - pad.left - pad.right;
  const ih = H - pad.top - pad.bottom;
  const yAxis = pad.top + ih;

  const tMin = pts[0].t_months;
  const tLast = pts[pts.length - 1].t_months;
  const tMax = Math.max(tLast + 0.5, projCurve.length ? projCurve[projCurve.length - 1].t_months : tLast + 1);
  const tSpan = Math.max(0.25, tMax - tMin);

  const yVals = [];
  pts.forEach((p) => {
    yVals.push(p.equated);
    if (showRaw) yVals.push(p.raw);
  });
  if (refMean != null) yVals.push(refMean);
  projCurve.forEach((c) => yVals.push(c.value, c.lo80, c.hi80));

  let yMin = Math.min(...yVals);
  let yMax = Math.max(...yVals);
  const yPad = Math.max(2.0, (yMax - yMin) * 0.14);
  yMin = Math.max(0, Math.floor(yMin - yPad));
  yMax = Math.min(meta.maxQ, Math.ceil(yMax + yPad));
  if (yMax - yMin < 4) {
    yMax = Math.min(meta.maxQ, yMax + 3);
    yMin = Math.max(0, yMin - 2);
  }
  const ySpan = Math.max(1, yMax - yMin);

  const xAt = (t) => pad.left + ((t - tMin) / tSpan) * iw;
  const yAt = (v) => pad.top + ih - ((v - yMin) / ySpan) * ih;

  let svg = "";
  for (let g = 0; g <= 4; g++) {
    const val = yMin + (ySpan * g) / 4;
    const y = yAt(val);
    svg += `<line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="#e2e8f0" stroke-dasharray="3,3"/>`;
    svg += `<text x="${pad.left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="#64748b">${fmtNum(val, 0)}</text>`;
  }

  // Projection zone
  const xSplit = xAt(tLast);
  svg += `<rect x="${xSplit.toFixed(1)}" y="${pad.top}" width="${Math.max(0, W - pad.right - xSplit).toFixed(1)}" height="${ih}" fill="#f8fafc"/>`;
  svg += `<line x1="${xSplit.toFixed(1)}" y1="${pad.top}" x2="${xSplit.toFixed(1)}" y2="${yAxis.toFixed(1)}" stroke="#cbd5e1" stroke-dasharray="4,4"/>`;
  svg += `<line x1="${pad.left}" y1="${yAxis.toFixed(1)}" x2="${W - pad.right}" y2="${yAxis.toFixed(1)}" stroke="#cbd5e1" stroke-width="1"/>`;
  svg += `<text x="${(xSplit + 6).toFixed(1)}" y="${pad.top + 13}" font-size="10.5" font-weight="700" fill="#64748b">YKS PROJEKSİYONU →</text>`;

  // Single soft 80% projection band
  if (projCurve.length >= 2) {
    const top = projCurve.map((c) => `${xAt(c.t_months).toFixed(1)},${yAt(c.hi80).toFixed(1)}`).join(" ");
    const bot = [...projCurve].reverse().map((c) => `${xAt(c.t_months).toFixed(1)},${yAt(c.lo80).toFixed(1)}`).join(" ");
    svg += `<polygon points="${top} ${bot}" fill="#6366f1" fill-opacity="0.13"/>`;
  }

  // National reference line
  if (refMean != null) {
    const yRef = yAt(refMean);
    svg += `<line x1="${pad.left}" y1="${yRef.toFixed(1)}" x2="${W - pad.right}" y2="${yRef.toFixed(1)}" stroke="#d97706" stroke-width="1.7" stroke-dasharray="6,4"/>`;
    svg += `<text x="${(W - pad.right + 6).toFixed(1)}" y="${(yRef + 4).toFixed(1)}" font-size="10.5" font-weight="700" fill="#b45309">TR ${fmtNum(refMean, 1)}</text>`;
  }

  // Optional raw net faint curve
  if (showRaw) {
    const rawD = pts.map((p, i) => `${i === 0 ? "M" : "L"}${xAt(p.t_months).toFixed(1)},${yAt(p.raw).toFixed(1)}`).join(" ");
    svg += `<path d="${rawD}" fill="none" stroke="#94a3b8" stroke-width="1.7" stroke-dasharray="4,3"/>`;
    pts.forEach((p, idx) => {
      const rom = getExamRoman(p.sinavno, idx);
      svg += `<circle cx="${xAt(p.t_months).toFixed(1)}" cy="${yAt(p.raw).toFixed(1)}" r="2.8" fill="#94a3b8"><title>${esc(rom)} • ${esc(p.sinav_adi)} — Okul Ham Net: ${fmtNum(p.raw, 2)}</title></circle>`;
    });
  }

  // Equated school line
  const cleanPts = pts.filter((p) => !p.is_outlier);
  if (cleanPts.length >= 2) {
    const eqD = cleanPts.map((p, i) => `${i === 0 ? "M" : "L"}${xAt(p.t_months).toFixed(1)},${yAt(p.equated).toFixed(1)}`).join(" ");
    svg += `<path d="${eqD}" fill="none" stroke="#2563eb" stroke-width="2.8"/>`;
  }

  // Projection line & YKS marker
  let firstProjLeft = Infinity;
  if (projCurve.length >= 2) {
    const prD = projCurve.map((c, i) => `${i === 0 ? "M" : "L"}${xAt(c.t_months).toFixed(1)},${yAt(c.value).toFixed(1)}`).join(" ");
    svg += `<path d="${prD}" fill="none" stroke="#4f46e5" stroke-width="2.6" stroke-dasharray="7,4"/>`;
    const endP = projCurve[projCurve.length - 1];
    const exX = xAt(endP.t_months);
    const exY = yAt(endP.value);
    firstProjLeft = exX - 34;
    svg += `<circle cx="${exX.toFixed(1)}" cy="${exY.toFixed(1)}" r="4.5" fill="#4f46e5" stroke="#fff" stroke-width="1.8"><title>${esc(endP.label)} (${esc(endP.date)}): ${fmtNum(endP.value, 2)} [%80 aralık: ${fmtNum(endP.lo80, 1)} – ${fmtNum(endP.hi80, 1)}]</title></circle>`;
    // Avoid overlapping TR reference label
    let endLblY = exY + 4;
    if (refMean != null && Math.abs(endLblY - (yAt(refMean) + 4)) < 13) {
      endLblY = exY <= yAt(refMean) ? yAt(refMean) - 10 : yAt(refMean) + 17;
    }
    svg += `<text x="${(exX + 7).toFixed(1)}" y="${endLblY.toFixed(1)}" font-size="11.5" font-weight="800" fill="#4f46e5">${fmtNum(endP.value, 1)}</text>`;
    svg += `<line x1="${exX.toFixed(1)}" y1="${yAxis.toFixed(1)}" x2="${exX.toFixed(1)}" y2="${(yAxis + 5).toFixed(1)}" stroke="#818cf8" stroke-width="1"/>`;
    svg += `<text x="${exX.toFixed(1)}" y="${(yAxis + 17).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#4f46e5">YKS Hedef</text>`;
    svg += `<text x="${exX.toFixed(1)}" y="${(yAxis + 31).toFixed(1)}" text-anchor="middle" font-size="9.5" fill="#94a3b8">${esc((endP.date || "").slice(5))}</text>`;
  }

  // Data dots & Roman axis
  const romanAxisItems = [];
  const romanLegendItems = [];
  pts.forEach((p, idx) => {
    const cx = xAt(p.t_months);
    const cy = yAt(p.equated);
    const rom = getExamRoman(p.sinavno, idx);
    if (p.is_outlier) {
      svg += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="6" fill="#fef2f2" stroke="#dc2626" stroke-width="2"><title>${esc(rom)} • Uç Değer — ${esc(p.sinav_adi)} | Eşitlenmiş: ${fmtNum(p.equated, 2)}</title></circle>`;
      svg += `<text x="${cx.toFixed(1)}" y="${(cy + 3.5).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="800" fill="#dc2626">✕</text>`;
    } else {
      svg += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4.3" fill="#fff" stroke="#2563eb" stroke-width="2.4"><title>${esc(rom)} • ${esc(formatDateTr(p.tarih_gun))} ${esc(p.sinav_adi)} | Ham: ${fmtNum(p.raw, 2)} → Eşitlenmiş: ${fmtNum(p.equated, 2)} | TR Ort: ${fmtNum(p.mu_genel, 2)} | Katılım: ${p.katilim}</title></circle>`;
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
  const finalH = yAxis + (placedRoman.rowsUsed >= 3 ? 56 : 42);

  const legend = `<div style="display:flex;flex-wrap:wrap;gap:14px;margin-bottom:8px;font-size:12px;font-weight:600;color:#334155;">
    <span><span style="display:inline-block;width:12px;height:3px;background:#2563eb;vertical-align:middle;margin-right:5px"></span>Okul Eşitlenmiş Net (${esc(meta.label)})</span>
    <span><span style="display:inline-block;width:12px;height:3px;background:#4f46e5;vertical-align:middle;margin-right:5px"></span>YKS Projeksiyonu (%80 Bant)</span>
    ${refMean != null ? '<span><span style="display:inline-block;width:12px;height:3px;background:#d97706;vertical-align:middle;margin-right:5px"></span>Türkiye Geneli Referans</span>' : ""}
    ${showRaw ? '<span><span style="display:inline-block;width:12px;height:3px;background:#94a3b8;vertical-align:middle;margin-right:5px"></span>Okul Ham Net</span>' : ""}
  </div>`;

  return `${legend}<svg viewBox="0 0 ${W} ${finalH}">${svg}</svg>${renderRomanLegendHtml(romanLegendItems, "school-chart")}`;
}

function renderSchoolTab() {
  if (!SUMMARY_DATA || !SUMMARY_DATA.school) {
    $("#schMainChart").innerHTML = '<div class="empty">Okul analizi verisi bulunamadı.</div>';
    return;
  }
  const school = SUMMARY_DATA.school;
  const meta = SIMPLE_TEST_BY_KEY[SCHOOL_METRIC] || SIMPLE_TESTS[0];
  const series = (school.tests || {})[meta.key];
  if (!series) return;

  $$("#schMetricTabs .pill-tab").forEach((b) =>
    b.classList.toggle("active", b.dataset.metric === meta.key)
  );

  $("#schSubInfo").textContent =
    `${school.student_count} öğrenci • ${school.exam_count} deneme (ort. katılım: ${fmtNum(school.avg_katilim, 1)}) • Analiz ve Trend parametreleriyle zorluktan arındırılmış okul mukayesesi`;

  const d60 = (series.projections && series.projections.d60) || {};
  const dyks = (series.projections && series.projections.yks) || {};
  const gapCur = series.tr_gap_current;
  const gapStr = gapCur != null ? `${gapCur >= 0 ? "+" : ""}${fmtNum(gapCur, 2)} net` : "—";
  const gapColor = gapCur != null ? (gapCur >= -0.25 ? "var(--success)" : "var(--danger)") : "var(--text)";

  const trSub =
    meta.key === "toplam" && school.nat_pct_recent != null
      ? `TR Ref: ${fmtNum(series.ref_mean, 1)} • Ort. TR Dilimi: %${fmtNum(school.nat_pct_start, 1)} → %${fmtNum(school.nat_pct_recent, 1)} (${school.nat_pct_delta >= 0 ? "+" : ""}${fmtNum(school.nat_pct_delta, 1)})`
      : `Türkiye Referans Ort.: ${fmtNum(series.ref_mean, 1)} • Başlangıç farkı: ${series.tr_gap_start >= 0 ? "+" : ""}${fmtNum(series.tr_gap_start, 1)}`;

  const ewmaDelta =
    series.current_ewma != null && series.baseline_ma != null
      ? series.current_ewma - series.baseline_ma
      : null;
  const kpiCards = [
    {
      label: `Güncel Okul Seviyesi (${meta.short})`,
      val: `${fmtNum(series.current_ewma, 2)} net`,
      sub: `Başlangıç: ${fmtNum(series.baseline_ma, 1)} → Fark: ${ewmaDelta != null ? `${ewmaDelta >= 0 ? "+" : ""}${fmtNum(ewmaDelta, 1)}` : "—"} • Ham Son: ${fmtNum(series.last_raw, 1)}`,
    },
    {
      label: "Aylık Gelişim Hızı",
      val: `<span>${series.eff_slope_30d >= 0 ? "+" : ""}${fmtNum(series.eff_slope_30d, 2)} /ay</span> ${simpleTrendBadgeHtml(series.profile_code)}`,
      sub: `İstikrar: ${fmtNum(series.stability_score, 0)}/100 • ${series.n} deneme`,
      isHtml: true,
    },
    {
      label: "Türkiye Geneli Mukayese",
      val: `<span style="color:${gapColor}">${esc(gapStr)}</span>`,
      sub: trSub,
      isHtml: true,
    },
    {
      label: "YKS Hedef Projeksiyonu",
      val: `<span style="color:var(--primary)">${fmtNum(dyks.value, 1)} net</span>`,
      sub: `+60 Gün: ${fmtNum(d60.value, 1)} • Tahmini Aralık: ${fmtNum(dyks.lo80, 0)} – ${fmtNum(dyks.hi80, 0)}`,
      isHtml: true,
    },
  ];

  $("#schKpiGrid").innerHTML = kpiCards
    .map(
      (c) => `<div class="simple-kpi">
        <div class="simple-kpi-label">${esc(c.label)}</div>
        <div class="simple-kpi-val">${c.isHtml ? c.val : esc(c.val)}</div>
        <div class="simple-kpi-sub">${esc(c.sub)}</div>
      </div>`
    )
    .join("");

  const showRaw = Boolean($("#schShowRaw")?.checked);
  $("#schMainChart").innerHTML = renderSchoolTrendChartSvg(series, meta, showRaw);
  $("#schTrendDist").innerHTML = renderTrendDistBarHtml(
    series.profile_buckets,
    `Okul Öğrenci Trend Dağılımı (${meta.label})`
  );

  // Subject comparison table
  $("#schSubjectTbody").innerHTML = SIMPLE_TESTS.map((tm) => {
    const s = (school.tests || {})[tm.key] || {};
    const yk = (s.projections && s.projections.yks) || {};
    const sel = tm.key === meta.key ? "clickable tr-selected" : "clickable";
    return `<tr class="${sel}" data-sch-metric="${tm.key}">
      <td><strong>${esc(tm.label)}</strong> <span class="muted" style="font-size:11.5px">(${tm.maxQ})</span></td>
      <td class="num">${fmtNum(s.baseline_ma, 2)}</td>
      <td class="num"><strong>${fmtNum(s.current_ewma, 2)}</strong></td>
      <td class="num muted">${fmtNum(s.ref_mean, 2)}</td>
      <td class="num">${signedPillHtml(s.tr_gap_current, 2, "", 0.25)}</td>
      <td class="num">${signedPillHtml(s.eff_slope_30d, 2, "/ay", 0.3)}</td>
      <td class="num"><strong style="color:#1d4ed8">${fmtNum(yk.value, 1)}</strong></td>
      <td>${simpleTrendBadgeHtml(s.profile_code)}</td>
    </tr>`;
  }).join("");

  $$("#schSubjectTbody tr.clickable").forEach((tr) => {
    tr.addEventListener("click", () => {
      SCHOOL_METRIC = tr.dataset.schMetric;
      renderSchoolTab();
    });
  });

  // Exam-by-exam school table
  const isTot = meta.key === "toplam";
  $("#schExamMetricLbl").textContent = `Aktif Test: ${meta.label}`;
  $("#schExamTheadRow").innerHTML = `
    <th>Tarih</th>
    <th>Deneme</th>
    <th>Zorluk</th>
    <th class="num">Katılım</th>
    <th class="num">Okul Ham</th>
    <th class="num">Eşitlenmiş</th>
    <th class="num">TR Ort.</th>
    <th class="num">Okul – TR</th>
    ${isTot ? '<th class="num">Okul Puan</th>' : ""}
  `;

  const ptsRev = [...(series.points || [])].reverse();
  $("#schExamTbody").innerHTML = ptsRev.length
    ? ptsRev
        .map((p, revIdx) => {
          const rom = getExamRoman(p.sinavno, series.points.length - 1 - revIdx);
          return `<tr>
            <td class="muted">${esc(p.tarih_gun || "—")}</td>
            <td>
              <span class="roman-badge-sm">${esc(rom)}</span>
              <strong>${esc(p.sinav_adi)}</strong>
              ${p.yayin_adi ? `<span class="muted" style="font-size:11.5px;margin-left:4px">${esc(p.yayin_adi)}</span>` : ""}
            </td>
            <td>${zorlukPillHtml(p.zorluk_endeksi, p.unequated_low_n ? "Ham (N<1000)" : p.zorluk_etiket)}</td>
            <td class="num">${fmtInt(p.katilim)}</td>
            <td class="num">${fmtNum(p.raw, 2)}</td>
            <td class="num"><strong>${fmtNum(p.equated, 2)}</strong></td>
            <td class="num muted">${fmtNum(p.mu_genel, 2)}</td>
            <td class="num">${signedPillHtml(p.tr_diff_raw, 2, "", 0.25)}</td>
            ${isTot ? `<td class="num"><span class="pill pill-blue">${fmtNum(p.avg_puan, 1)}</span></td>` : ""}
          </tr>`;
        })
        .join("")
    : `<tr><td colspan="${isTot ? 9 : 8}" class="empty">Deneme kaydı bulunamadı.</td></tr>`;
}

function buildBranchInsightText(branches, metricKey) {
  if (!branches || branches.length < 2) return "";
  const items = branches
    .map((b) => ({
      label: b.label,
      s: (b.tests || {})[metricKey] || {},
    }))
    .filter((x) => x.s.current_ewma != null);
  if (items.length < 2) return "";

  const byLevel = [...items].sort((a, b) => (b.s.current_ewma ?? -999) - (a.s.current_ewma ?? -999));
  const leader = byLevel[0];
  const second = byLevel[1];
  const gap = (leader.s.current_ewma ?? 0) - (second.s.current_ewma ?? 0);

  const bySlope = [...items].sort((a, b) => (b.s.eff_slope_30d ?? -999) - (a.s.eff_slope_30d ?? -999));
  const fastest = bySlope[0];
  const nextFast = bySlope[1];
  const slopeDiff = (fastest.s.eff_slope_30d ?? 0) - (nextFast.s.eff_slope_30d ?? 0);

  const lYks = leader.s.projections?.yks?.value;
  const sYks = second.s.projections?.yks?.value;

  const parts = [];
  if (gap < 0.35) {
    parts.push(`Güncel seviyede ${leader.label} ve ${second.label} neredeyse başa baş (${fmtNum(leader.s.current_ewma, 2)} vs ${fmtNum(second.s.current_ewma, 2)} net).`);
  } else {
    parts.push(`Güncel seviyede ${leader.label}, ${second.label} şubesinin +${fmtNum(gap, 2)} net önünde.`);
  }

  if (slopeDiff >= 0.2) {
    const fSl = fastest.s.eff_slope_30d;
    const nSl = nextFast.s.eff_slope_30d;
    if (fastest.label !== leader.label) {
      parts.push(`Ancak ${fastest.label} daha hızlı gelişiyor (${fSl >= 0 ? "+" : ""}${fmtNum(fSl, 2)} vs ${nSl >= 0 ? "+" : ""}${fmtNum(nSl, 2)} net/ay).`);
    } else {
      parts.push(`Aylık gelişim hızında da ${fastest.label} önde (${fSl >= 0 ? "+" : ""}${fmtNum(fSl, 2)} vs ${nSl >= 0 ? "+" : ""}${fmtNum(nSl, 2)} net/ay).`);
    }
  } else {
    parts.push(`Aylık gelişim hızları birbirine yakın (${fmtNum(leader.s.eff_slope_30d, 2)} vs ${fmtNum(second.s.eff_slope_30d, 2)} net/ay).`);
  }

  if (lYks != null && sYks != null) {
    const yksGap = Math.abs(lYks - sYks);
    const yksLeader = lYks >= sYks ? leader.label : second.label;
    if (yksGap < 0.5) {
      parts.push(`Mevcut eğilimle YKS projeksiyonunda iki şube başa baş (${fmtNum(lYks, 1)} vs ${fmtNum(sYks, 1)}).`);
    } else if (yksLeader === leader.label && yksGap < gap - 0.5) {
      parts.push(`Mevcut eğilimle YKS projeksiyonunda makas ${fmtNum(yksGap, 2)} nete daralıyor (${leader.label}: ${fmtNum(lYks, 1)} vs ${second.label}: ${fmtNum(sYks, 1)}).`);
    } else if (yksLeader !== leader.label) {
      parts.push(`Bu hız sürerse YKS projeksiyonunda ${yksLeader} öne geçebilir (${fmtNum(Math.max(lYks, sYks), 1)} vs ${fmtNum(Math.min(lYks, sYks), 1)}).`);
    } else {
      parts.push(`YKS projeksiyonunda ${yksLeader} önde (${leader.label}: ${fmtNum(lYks, 1)} vs ${second.label}: ${fmtNum(sYks, 1)}).`);
    }
  }
  return parts.join(" ");
}

function renderBranchCompareChartSvg(branches, exams, refMean, meta, showProj = true, showTr = true) {
  if (!branches || !branches.length) {
    return '<div class="empty">Karşılaştırılacak şube bulunamadı.</div>';
  }
  const activeSeries = branches
    .map((b, idx) => ({
      label: b.label,
      color: branchColor(idx),
      series: (b.tests || {})[meta.key] || { points: [], projections: {} },
    }))
    .filter((x) => (x.series.points || []).length >= 2);

  if (!activeSeries.length) {
    return '<div class="empty">Grafik için en az 2 deneme verisi gerekiyor.</div>';
  }

  const W = 960;
  const H = 304;
  const pad = { top: 24, right: 98, bottom: 54, left: 50 };
  const iw = W - pad.left - pad.right;
  const ih = H - pad.top - pad.bottom;
  const yAxis = pad.top + ih;

  const allTs = [];
  const yVals = [];
  let tLast = -Infinity;

  activeSeries.forEach(({ series }) => {
    (series.points || []).forEach((p) => {
      allTs.push(p.t_months);
      yVals.push(p.equated);
      if (p.t_months > tLast) tLast = p.t_months;
    });
    if (showProj) {
      const curve = (series.projections && series.projections.curve) || [];
      curve.forEach((c) => {
        allTs.push(c.t_months);
        yVals.push(c.value);
      });
    }
  });
  if (showTr && refMean != null) yVals.push(refMean);

  const tMin = Math.min(...allTs);
  const tMaxRaw = Math.max(...allTs);
  const tMax = showProj ? Math.max(tLast + 0.5, tMaxRaw) : tLast;
  const tSpan = Math.max(0.25, tMax - tMin);

  let yMin = Math.min(...yVals);
  let yMax = Math.max(...yVals);
  const yPad = Math.max(2.0, (yMax - yMin) * 0.14);
  yMin = Math.max(0, Math.floor(yMin - yPad));
  yMax = Math.min(meta.maxQ, Math.ceil(yMax + yPad));
  if (yMax - yMin < 4) {
    yMax = Math.min(meta.maxQ, yMax + 3);
    yMin = Math.max(0, yMin - 2);
  }
  const ySpan = Math.max(1, yMax - yMin);

  const xAt = (t) => pad.left + ((t - tMin) / tSpan) * iw;
  const yAt = (v) => pad.top + ih - ((v - yMin) / ySpan) * ih;

  let svg = "";
  for (let g = 0; g <= 4; g++) {
    const val = yMin + (ySpan * g) / 4;
    const y = yAt(val);
    svg += `<line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="#e2e8f0" stroke-dasharray="3,3"/>`;
    svg += `<text x="${pad.left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="#64748b">${fmtNum(val, 0)}</text>`;
  }
  svg += `<line x1="${pad.left}" y1="${yAxis.toFixed(1)}" x2="${W - pad.right}" y2="${yAxis.toFixed(1)}" stroke="#cbd5e1" stroke-width="1"/>`;

  let firstProjLeft = Infinity;
  if (showProj && tMax > tLast + 0.05) {
    const xSplit = xAt(tLast);
    svg += `<rect x="${xSplit.toFixed(1)}" y="${pad.top}" width="${Math.max(0, W - pad.right - xSplit).toFixed(1)}" height="${ih}" fill="#f8fafc"/>`;
    svg += `<line x1="${xSplit.toFixed(1)}" y1="${pad.top}" x2="${xSplit.toFixed(1)}" y2="${yAxis.toFixed(1)}" stroke="#cbd5e1" stroke-dasharray="4,4"/>`;
    svg += `<text x="${(xSplit + 6).toFixed(1)}" y="${pad.top + 13}" font-size="10.5" font-weight="700" fill="#64748b">YKS PROJEKSİYONU →</text>`;
    const xEnd = xAt(tMax);
    firstProjLeft = xEnd - 34;
    svg += `<line x1="${xEnd.toFixed(1)}" y1="${yAxis.toFixed(1)}" x2="${xEnd.toFixed(1)}" y2="${(yAxis + 5).toFixed(1)}" stroke="#818cf8" stroke-width="1"/>`;
    svg += `<text x="${xEnd.toFixed(1)}" y="${(yAxis + 17).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#4f46e5">YKS Hedef</text>`;
  }

  // Right-side labels collector for clean non-overlapping vertical stacking
  const endLabels = [];

  if (showTr && refMean != null) {
    const yRef = yAt(refMean);
    svg += `<line x1="${pad.left}" y1="${yRef.toFixed(1)}" x2="${W - pad.right}" y2="${yRef.toFixed(1)}" stroke="#d97706" stroke-width="1.6" stroke-dasharray="6,4"/>`;
    endLabels.push({
      y: yRef,
      x: W - pad.right + 7,
      text: `TR ${fmtNum(refMean, 1)}`,
      color: "#b45309",
    });
  }

  // Draw each branch curve
  activeSeries.forEach(({ label, color, series }) => {
    const pts = series.points || [];
    const d = pts.map((p, i) => `${i === 0 ? "M" : "L"}${xAt(p.t_months).toFixed(1)},${yAt(p.equated).toFixed(1)}`).join(" ");
    svg += `<path d="${d}" fill="none" stroke="${color}" stroke-width="2.7"/>`;
    pts.forEach((p, idx) => {
      const rom = getExamRoman(p.sinavno, idx);
      svg += `<circle cx="${xAt(p.t_months).toFixed(1)}" cy="${yAt(p.equated).toFixed(1)}" r="4.1" fill="#fff" stroke="${color}" stroke-width="2.3"><title>${esc(label)} • ${esc(rom)} (${esc(formatDateTr(p.tarih_gun))}) ${esc(p.sinav_adi)} | Ham: ${fmtNum(p.raw, 2)} → Eşitlenmiş: ${fmtNum(p.equated, 2)} (${p.katilim} öğr.)</title></circle>`;
    });

    const curve = (series.projections && series.projections.curve) || [];
    if (showProj && curve.length >= 2) {
      const prD = curve.map((c, i) => `${i === 0 ? "M" : "L"}${xAt(c.t_months).toFixed(1)},${yAt(c.value).toFixed(1)}`).join(" ");
      svg += `<path d="${prD}" fill="none" stroke="${color}" stroke-width="2.2" stroke-dasharray="6,4" opacity="0.85"/>`;
      const endP = curve[curve.length - 1];
      const exX = xAt(endP.t_months);
      const exY = yAt(endP.value);
      svg += `<circle cx="${exX.toFixed(1)}" cy="${exY.toFixed(1)}" r="4.2" fill="${color}" stroke="#fff" stroke-width="1.6"><title>${esc(label)} YKS Projeksiyonu: ${fmtNum(endP.value, 2)} [%80 aralık: ${fmtNum(endP.lo80, 1)} – ${fmtNum(endP.hi80, 1)}]</title></circle>`;
      endLabels.push({
        y: exY,
        x: exX + 7,
        text: `${label}: ${fmtNum(endP.value, 1)}`,
        color,
      });
    } else if (pts.length) {
      const lastP = pts[pts.length - 1];
      endLabels.push({
        y: yAt(lastP.equated),
        x: xAt(lastP.t_months) + 7,
        text: `${label}: ${fmtNum(lastP.equated, 1)}`,
        color,
      });
    }
  });

  // Declutter right-side end labels so close values never overlap
  endLabels.sort((a, b) => a.y - b.y);
  for (let i = 1; i < endLabels.length; i++) {
    if (endLabels[i].y - endLabels[i - 1].y < 14) {
      endLabels[i].y = endLabels[i - 1].y + 14;
    }
  }
  endLabels.forEach((lbl) => {
    const clampedY = Math.max(pad.top + 8, Math.min(yAxis - 2, lbl.y));
    svg += `<text x="${lbl.x.toFixed(1)}" y="${(clampedY + 4).toFixed(1)}" font-size="11" font-weight="800" fill="${lbl.color}">${esc(lbl.text)}</text>`;
  });

  // Roman numeral axis from master exam timeline
  const seenExamSns = new Set();
  activeSeries.forEach(({ series }) => (series.points || []).forEach((p) => seenExamSns.add(Number(p.sinavno))));
  const romanAxisItems = [];
  const romanLegendItems = [];
  (exams || []).forEach((ex, idx) => {
    if (!seenExamSns.has(Number(ex.sinavno))) return;
    const rom = getExamRoman(ex.sinavno, idx);
    romanAxisItems.push({
      x: xAt(ex.t_months),
      roman: rom,
      title: `${rom} • ${formatDateTr(ex.tarih_gun)} — ${ex.sinav_adi}`,
      isOutlier: false,
    });
    romanLegendItems.push({
      roman: rom,
      sinav_adi: ex.sinav_adi,
      tarih_gun: ex.tarih_gun,
      yayin_adi: ex.yayin_adi,
      isOutlier: false,
    });
  });

  const placedRoman = placeRomanAxisLabels(romanAxisItems, yAxis, firstProjLeft - 8);
  svg += placedRoman.svg;
  const finalH = yAxis + (placedRoman.rowsUsed >= 3 ? 56 : 42);

  const legend = `<div style="display:flex;flex-wrap:wrap;gap:14px;margin-bottom:8px;font-size:12px;font-weight:600;color:#334155;">
    ${activeSeries
      .map(
        ({ label, color }) =>
          `<span><span style="display:inline-block;width:12px;height:3px;background:${color};vertical-align:middle;margin-right:5px"></span>${esc(label)} (Eşitlenmiş ${esc(meta.short)})</span>`
      )
      .join("")}
    ${showProj ? '<span class="muted">--- YKS Projeksiyonu</span>' : ""}
    ${showTr && refMean != null ? '<span><span style="display:inline-block;width:12px;height:3px;background:#d97706;vertical-align:middle;margin-right:5px"></span>Türkiye Referans</span>' : ""}
  </div>`;

  return `${legend}<svg viewBox="0 0 ${W} ${finalH}">${svg}</svg>${renderRomanLegendHtml(romanLegendItems, "branch-chart")}`;
}

function renderBranchTab() {
  if (!SUMMARY_DATA || !SUMMARY_DATA.branches || !SUMMARY_DATA.branches.length) {
    $("#brMainChart").innerHTML = '<div class="empty">Şube analizi verisi bulunamadı.</div>';
    return;
  }
  const branches = SUMMARY_DATA.branches;
  const exams = SUMMARY_DATA.exams || [];
  const refMeans = SUMMARY_DATA.ref_means || {};
  const meta = SIMPLE_TEST_BY_KEY[BRANCH_METRIC] || SIMPLE_TESTS[0];
  const refMean = refMeans[meta.key];

  $$("#brMetricTabs .pill-tab").forEach((b) =>
    b.classList.toggle("active", b.dataset.metric === meta.key)
  );

  // Branch summary cards side by side
  $("#brCardsGrid").innerHTML = branches
    .map((b, idx) => {
      const col = branchColor(idx);
      const s = (b.tests || {})[meta.key] || {};
      const yk = (s.projections && s.projections.yks) || {};
      const fourthLbl = meta.key === "toplam" ? "TR Dilimi" : "TR Farkı";
      const fourthVal =
        meta.key === "toplam"
          ? b.nat_pct_recent != null
            ? `%${fmtNum(b.nat_pct_recent, 1)}`
            : "—"
          : s.tr_gap_current != null
          ? `${s.tr_gap_current >= 0 ? "+" : ""}${fmtNum(s.tr_gap_current, 1)}`
          : "—";
      const slopeVal =
        s.eff_slope_30d != null
          ? `${s.eff_slope_30d >= 0 ? "+" : ""}${fmtNum(s.eff_slope_30d, 2)}/ay`
          : "—";

      const ewmaDiff =
        s.current_ewma != null && s.baseline_ma != null
          ? s.current_ewma - s.baseline_ma
          : null;
      return `<div class="branch-card" style="border-top-color:${col}">
        <div class="branch-card-top">
          <div class="branch-name-badge">
            <span class="branch-color-dot" style="background:${col}"></span>
            <span>${esc(b.label)}</span>
            <span class="muted" style="font-size:12px;font-weight:500">(${b.student_count} öğr. • ort. ${fmtNum(b.avg_katilim, 1)} kat.)</span>
          </div>
          <div style="display:flex;align-items:center;gap:6px;">
            ${simpleTrendBadgeHtml(s.profile_code)}
            <button class="btn-link-subtle br-jump-btn" data-branch="${esc(b.label)}" title="${esc(b.label)} öğrencilerini Analiz ve Trend sekmesinde aç">Öğrenciler →</button>
          </div>
        </div>
        <div class="branch-hero">
          <div class="branch-hero-val" style="color:${col}">${fmtNum(s.current_ewma, 2)} <span style="font-size:13px;font-weight:600;color:var(--muted)">net</span></div>
          <div class="branch-hero-sub">Başlangıç: ${fmtNum(s.baseline_ma, 1)} • Değişim: <strong>${ewmaDiff != null ? `${ewmaDiff >= 0 ? "+" : ""}${fmtNum(ewmaDiff, 1)}` : "—"}</strong></div>
        </div>
        <div class="branch-stats-row">
          <div class="branch-stat"><span>Aylık Hız</span><strong>${esc(slopeVal)}</strong></div>
          <div class="branch-stat"><span>YKS Proj.</span><strong style="color:#1d4ed8">${fmtNum(yk.value, 1)}</strong></div>
          <div class="branch-stat"><span>İstikrar</span><strong>${fmtNum(s.stability_score, 0)}/100</strong></div>
          <div class="branch-stat"><span>${esc(fourthLbl)}</span><strong>${esc(fourthVal)}</strong></div>
        </div>
        ${renderTrendDistBarHtml(s.profile_buckets, "", true)}
      </div>`;
    })
    .join("");

  $$(".br-jump-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const cls = btn.dataset.branch;
      if ($("#anSinif")) $("#anSinif").value = cls;
      if ($("#anFocusTest")) $("#anFocusTest").value = meta.key;
      ANALYTICS_METRIC = meta.key;
      $$(".tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === "analytics"));
      $$(".tab-pane").forEach((p) => p.classList.toggle("active", p.id === "tab-analytics"));
      loadAnalyticsCohort();
    });
  });

  // Plain-Turkish comparison strip
  const insight = buildBranchInsightText(branches, meta.key);
  const iBox = $("#brInsightBox");
  if (insight) {
    iBox.style.display = "block";
    iBox.textContent = insight;
  } else {
    iBox.style.display = "none";
  }

  // Multi-branch chart
  const showProj = Boolean($("#brShowProj")?.checked);
  const showTr = Boolean($("#brShowTr")?.checked);
  $("#brMainChart").innerHTML = renderBranchCompareChartSvg(
    branches,
    exams,
    refMean,
    meta,
    showProj,
    showTr
  );

  // Subject-by-subject branch comparison table
  $("#brSubjectThead").innerHTML = `<tr>
    <th>Test</th>
    ${branches
      .map(
        (b, idx) =>
          `<th class="num"><span class="branch-color-dot" style="background:${branchColor(idx)};margin-right:5px;vertical-align:middle"></span>${esc(b.label)} Güncel (Hız)</th>`
      )
      .join("")}
    <th class="num">Önde Olan / Fark</th>
    <th class="num">YKS Projeksiyonu</th>
    <th class="num">TR Ref.</th>
  </tr>`;

  $("#brSubjectTbody").innerHTML = SIMPLE_TESTS.map((tm) => {
    const sel = tm.key === meta.key ? "clickable tr-selected" : "clickable";
    const bStats = branches.map((b, idx) => {
      const s = (b.tests || {})[tm.key] || {};
      return {
        label: b.label,
        color: branchColor(idx),
        ewma: s.current_ewma,
        slope: s.eff_slope_30d,
        yks: s.projections?.yks?.value,
      };
    });

    const ranked = [...bStats]
      .filter((x) => x.ewma != null)
      .sort((a, b) => b.ewma - a.ewma);
    let leadHtml = '<span class="muted">—</span>';
    if (ranked.length >= 2) {
      const diff = ranked[0].ewma - ranked[1].ewma;
      if (diff < 0.2) {
        leadHtml = `<span class="pill pill-gray">Başa Baş</span>`;
      } else {
        leadHtml = `<span class="pill" style="background:${ranked[0].color}1a;color:${ranked[0].color}">${esc(ranked[0].label)} +${fmtNum(diff, 2)}</span>`;
      }
    }

    const yksHtml = bStats
      .map(
        (x) =>
          `<span style="color:${x.color};font-weight:700">${fmtNum(x.yks, 1)}</span>`
      )
      .join(' <span class="muted">/</span> ');

    return `<tr class="${sel}" data-br-metric="${tm.key}">
      <td><strong>${esc(tm.label)}</strong> <span class="muted" style="font-size:11.5px">(${tm.maxQ})</span></td>
      ${bStats
        .map(
          (x) => `<td class="num">
            <strong>${fmtNum(x.ewma, 2)}</strong>
            <div class="muted" style="font-size:11px">${x.slope != null ? `${x.slope >= 0 ? "+" : ""}${fmtNum(x.slope, 2)}/ay` : "—"}</div>
          </td>`
        )
        .join("")}
      <td class="num">${leadHtml}</td>
      <td class="num">${yksHtml}</td>
      <td class="num muted">${fmtNum(refMeans[tm.key], 1)}</td>
    </tr>`;
  }).join("");

  $$("#brSubjectTbody tr.clickable").forEach((tr) => {
    tr.addEventListener("click", () => {
      BRANCH_METRIC = tr.dataset.brMetric;
      renderBranchTab();
    });
  });

  // Exam-by-exam branch comparison table
  $("#brExamMetricLbl").textContent = `Aktif Test: ${meta.label} (Eşitlenmiş Net • Alt satır: Ham Net & Katılım)`;
  $("#brExamThead").innerHTML = `<tr>
    <th>Tarih</th>
    <th>Deneme</th>
    <th>Zorluk</th>
    ${branches
      .map(
        (b, idx) =>
          `<th class="num"><span class="branch-color-dot" style="background:${branchColor(idx)};margin-right:5px;vertical-align:middle"></span>${esc(b.label)}</th>`
      )
      .join("")}
    <th class="num">Fark / Önde</th>
    <th class="num">TR Ort.</th>
  </tr>`;

  const bMaps = branches.map((b) => {
    const m = new Map();
    ((b.tests?.[meta.key]?.points) || []).forEach((p) => m.set(Number(p.sinavno), p));
    return m;
  });
  const schoolBySn = new Map();
  ((SUMMARY_DATA.school?.tests?.[meta.key]?.points) || []).forEach((p) =>
    schoolBySn.set(Number(p.sinavno), p)
  );

  const examsRev = [...exams].reverse();
  $("#brExamTbody").innerHTML = examsRev.length
    ? examsRev
        .map((ex, revIdx) => {
          const sn = Number(ex.sinavno);
          const rom = getExamRoman(sn, exams.length - 1 - revIdx);
          const sp = schoolBySn.get(sn) || {};
          const cells = branches.map((b, idx) => ({
            label: b.label,
            color: branchColor(idx),
            pt: bMaps[idx].get(sn) || null,
          }));
          const valid = cells
            .filter((c) => c.pt && c.pt.equated != null)
            .sort((a, b) => b.pt.equated - a.pt.equated);
          let diffHtml = '<span class="muted">—</span>';
          if (valid.length >= 2) {
            const d = valid[0].pt.equated - valid[1].pt.equated;
            if (d < 0.2) {
              diffHtml = `<span class="pill pill-gray">Eşit</span>`;
            } else {
              diffHtml = `<span class="pill" style="background:${valid[0].color}1a;color:${valid[0].color}">${esc(valid[0].label)} +${fmtNum(d, 2)}</span>`;
            }
          }
          return `<tr>
            <td class="muted">${esc(ex.tarih_gun || "—")}</td>
            <td><span class="roman-badge-sm">${esc(rom)}</span> <strong>${esc(ex.sinav_adi)}</strong></td>
            <td>${zorlukPillHtml(sp.zorluk_endeksi ?? ex.zorluk_endeksi, ex.unequated_low_n ? "Ham (N<1000)" : (sp.zorluk_etiket || ex.zorluk_etiket))}</td>
            ${cells
              .map((c) =>
                c.pt
                  ? `<td class="num">
                      <strong>${fmtNum(c.pt.equated, 2)}</strong>
                      <div class="muted" style="font-size:10.5px">Ham: ${fmtNum(c.pt.raw, 1)} • ${c.pt.katilim} öğr.</div>
                    </td>`
                  : '<td class="num muted">—</td>'
              )
              .join("")}
            <td class="num">${diffHtml}</td>
            <td class="num muted">${fmtNum(sp.mu_genel, 2)}</td>
          </tr>`;
        })
        .join("")
    : `<tr><td colspan="${branches.length + 5}" class="empty">Deneme kaydı bulunamadı.</td></tr>`;
}

async function loadSchoolBranchSummary() {
  SUMMARY_DATA = await apiGet("/api/analytics/summary");
  renderSchoolTab();
  renderBranchTab();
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

  // School Analysis bindings
  $$("#schMetricTabs .pill-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      SCHOOL_METRIC = btn.dataset.metric;
      renderSchoolTab();
    });
  });
  $("#schShowRaw").addEventListener("change", renderSchoolTab);
  $("#btnSchCsv").addEventListener("click", () => {
    downloadCsv(`/api/analytics/summary?scope=school&test=${encodeURIComponent(SCHOOL_METRIC)}&format=csv`);
  });

  // Branch Analysis bindings
  $$("#brMetricTabs .pill-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      BRANCH_METRIC = btn.dataset.metric;
      renderBranchTab();
    });
  });
  ["#brShowProj", "#brShowTr"].forEach((s) => $(s).addEventListener("change", renderBranchTab));
  $("#btnBrCsv").addEventListener("click", () => {
    downloadCsv(`/api/analytics/summary?scope=branch&test=${encodeURIComponent(BRANCH_METRIC)}&format=csv`);
  });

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
