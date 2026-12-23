/**
 * Client-side static API engine for Okulizyon YKS (GitHub Pages / offline mode).
 * Mirrors every read-only endpoint of src/web_app.py + client-side CSV exports.
 */
(function (global) {
  "use strict";

  const TR_MAP = {
    "İ": "i", "I": "i", "ı": "i",
    "Ş": "s", "ş": "s",
    "Ğ": "g", "ğ": "g",
    "Ü": "u", "ü": "u",
    "Ö": "o", "ö": "o",
    "Ç": "c", "ç": "c",
  };

  const TEST_META = {
    toplam: { key: "toplam", label: "TYT Toplam", db_name: null, max_q: 120.0 },
    turkce: { key: "turkce", label: "TYT Türkçe", db_name: "TYT Türkçe", max_q: 40.0 },
    sosyal: { key: "sosyal", label: "TYT Sosyal", db_name: "TYT Sosyal", max_q: 20.0 },
    matematik: { key: "matematik", label: "TYT Matematik", db_name: "TYT Matematik", max_q: 40.0 },
    fen: { key: "fen", label: "TYT Fen", db_name: "TYT Fen", max_q: 20.0 },
  };

  const cache = {
    core: null,
    corePromise: null,
    analytics: null,
    analyticsPromise: null,
    details: null,
    detailsPromise: null,
    examMap: null,
  };

  function normalizeName(s) {
    return String(s ?? "")
      .trim()
      .replace(/\s+/g, " ")
      .replace(/[İIıŞşĞğÜüÖöÇç]/g, (ch) => TR_MAP[ch] || ch)
      .toLowerCase();
  }

  function parseTrFloat(raw) {
    if (raw === null || raw === undefined) return null;
    if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
    let s = String(raw).trim();
    if (!s || ["-", "--", "N/A", "null", "None"].includes(s)) return null;
    s = s.replace(/%/g, "").replace(/\u00a0/g, "").trim();
    if (s.includes(",") && s.includes(".")) {
      s = s.replace(/\./g, "").replace(",", ".");
    } else if (s.includes(",")) {
      s = s.replace(",", ".");
    }
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  }

  function parseIntParam(raw) {
    const s = String(raw ?? "").trim();
    if (!s) return null;
    const n = parseInt(s, 10);
    return Number.isFinite(n) ? n : null;
  }

  function roundTo(val, digits = 2) {
    const f = Math.pow(10, digits);
    return Math.round(val * f) / f;
  }

  function cmpNum(a, b, dir = "asc") {
    const diff = a - b;
    return dir === "asc" ? diff : -diff;
  }

  function cmpStr(a, b, dir = "asc") {
    const sa = String(a ?? "");
    const sb = String(b ?? "");
    const c = sa < sb ? -1 : sa > sb ? 1 : 0;
    return dir === "asc" ? c : -c;
  }

  async function fetchJson(relUrl) {
    const res = await fetch(relUrl, { cache: "no-cache" });
    if (!res.ok) throw new Error(`Statik veri yüklenemedi (${relUrl}): HTTP ${res.status}`);
    return res.json();
  }

  async function loadCore() {
    if (cache.core) return cache.core;
    if (!cache.corePromise) {
      cache.corePromise = fetchJson("./data/core.json").then((data) => {
        cache.core = data;
        cache.examMap = new Map();
        for (const s of (data.overview && data.overview.sinavlar) || []) {
          cache.examMap.set(Number(s.sinavno), s);
        }
        return data;
      });
    }
    return cache.corePromise;
  }

  async function loadAnalytics() {
    if (cache.analytics) return cache.analytics;
    if (!cache.analyticsPromise) {
      cache.analyticsPromise = fetchJson("./data/analytics.json").then((data) => {
        cache.analytics = data;
        return data;
      });
    }
    return cache.analyticsPromise;
  }

  async function loadDetails() {
    if (cache.details) return cache.details;
    if (!cache.detailsPromise) {
      cache.detailsPromise = fetchJson("./data/questions_kazanim.json").then((data) => {
        cache.details = data;
        return data;
      });
    }
    return cache.detailsPromise;
  }

  function rowsToCsv(rows, fieldnames) {
    const cols = fieldnames && fieldnames.length ? fieldnames : rows.length ? Object.keys(rows[0]) : [];
    const escapeCell = (v) => {
      if (v === null || v === undefined) return "";
      const s = String(v);
      if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
      return s;
    };
    const lines = [];
    if (cols.length) {
      lines.push(cols.map(escapeCell).join(","));
      for (const r of rows) {
        lines.push(cols.map((c) => escapeCell(r[c])).join(","));
      }
    }
    return "\uFEFF" + lines.join("\r\n");
  }

  function triggerCsvDownload(csvText, filename) {
    const blob = new Blob([csvText], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function parsePathAndParams(urlStr) {
    const qIdx = urlStr.indexOf("?");
    const path = qIdx >= 0 ? urlStr.slice(0, qIdx) : urlStr;
    const params = new URLSearchParams(qIdx >= 0 ? urlStr.slice(qIdx + 1) : "");
    return { path, params };
  }

  function getStr(params, key, def = "") {
    const v = params.get(key);
    return v === null ? def : v.trim();
  }

  async function handleOverview() {
    const core = await loadCore();
    return {
      ...core.overview,
      _meta: core.meta || {},
    };
  }

  async function handleResults(params, forCsv = false) {
    const core = await loadCore();
    const examMap = cache.examMap;

    const sinavnoRaw = getStr(params, "sinavno");
    const sinif = getStr(params, "sinif");
    const q = getStr(params, "q");
    const ders = getStr(params, "ders");
    const minNet = parseTrFloat(params.get("min_net"));
    const maxNet = parseTrFloat(params.get("max_net"));
    const minPuan = parseTrFloat(params.get("min_puan"));
    const maxPuan = parseTrFloat(params.get("max_puan"));
    const maxRank = parseIntParam(params.get("max_rank"));
    const minDersNet = parseTrFloat(params.get("min_ders_net"));
    const maxDersNet = parseTrFloat(params.get("max_ders_net"));
    const sortKey = getStr(params, "sort", "tarih");
    const sortDir = getStr(params, "dir", "desc").toLowerCase() === "asc" ? "asc" : "desc";

    let sinavnoSet = null;
    if (sinavnoRaw) {
      const nums = sinavnoRaw
        .split(",")
        .map((x) => x.trim())
        .filter((x) => /^\d+$/.test(x))
        .map((x) => parseInt(x, 10));
      if (nums.length) sinavnoSet = new Set(nums);
    }

    let seviyePart = "";
    let dersName = "";
    if (ders) {
      const cIdx = ders.indexOf(":");
      if (cIdx >= 0) {
        seviyePart = ders.slice(0, cIdx);
        dersName = ders.slice(cIdx + 1);
      } else {
        seviyePart = "test";
        dersName = ders;
      }
    }

    const qn = q ? normalizeName(q) : "";
    const matched = [];

    for (const r of core.results) {
      if (sinavnoSet && !sinavnoSet.has(Number(r.sinavno))) continue;
      if (sinif && r.sinif_adi !== sinif) continue;
      if (minNet !== null && (r.toplam_net === null || r.toplam_net === undefined || r.toplam_net < minNet)) continue;
      if (maxNet !== null && (r.toplam_net === null || r.toplam_net === undefined || r.toplam_net > maxNet)) continue;
      if (minPuan !== null && (r.tyt_puan === null || r.tyt_puan === undefined || r.tyt_puan < minPuan)) continue;
      if (maxPuan !== null && (r.tyt_puan === null || r.tyt_puan === undefined || r.tyt_puan > maxPuan)) continue;
      if (maxRank !== null && (r.derece_kurum === null || r.derece_kurum === undefined || r.derece_kurum > maxRank)) continue;

      let secD = null;
      let secY = null;
      let secN = null;
      if (ders) {
        const src = seviyePart === "test" ? r.testler : r.dersler;
        const entry = src && src[dersName];
        if (!entry) continue;
        secD = entry.d ?? null;
        secY = entry.y ?? null;
        secN = entry.n ?? null;
        if (minDersNet !== null && (secN === null || secN < minDersNet)) continue;
        if (maxDersNet !== null && (secN === null || secN > maxDersNet)) continue;
      }

      const ex = examMap.get(Number(r.sinavno)) || {};
      if (qn) {
        const ok =
          normalizeName(r.ad_soyad || "").includes(qn) ||
          String(r.ogr_no ?? "").toLowerCase().includes(qn) ||
          normalizeName(ex.sinav_adi || "").includes(qn);
        if (!ok) continue;
      }

      matched.push({
        sinavno: r.sinavno,
        tarih_ts: ex.tarih_ts ?? 0,
        tarih_gun: ex.tarih_gun ?? null,
        sinav_adi: ex.sinav_adi ?? null,
        yayin_adi: ex.yayin_adi ?? null,
        kayit_id: r.kayit_id,
        ogrenci_id: r.ogrenci_id,
        ogr_no: r.ogr_no,
        ad_soyad: r.ad_soyad,
        sinif_adi: r.sinif_adi,
        toplam_dogru: r.toplam_dogru,
        toplam_yanlis: r.toplam_yanlis,
        toplam_net: r.toplam_net,
        tyt_puan: r.tyt_puan,
        derece_sinif: r.derece_sinif,
        derece_kurum: r.derece_kurum,
        derece_ilce: r.derece_ilce,
        derece_il: r.derece_il,
        derece_genel: r.derece_genel,
        testler: r.testler || {},
        dersler: r.dersler || {},
        testler_json: JSON.stringify(r.testler || {}),
        dersler_json: JSON.stringify(r.dersler || {}),
        secili_ders_d: secD,
        secili_ders_y: secY,
        secili_ders_n: secN,
      });
    }

    matched.sort((a, b) => {
      switch (sortKey) {
        case "puan":
          return cmpNum(a.tyt_puan ?? -999, b.tyt_puan ?? -999, sortDir);
        case "net":
          return cmpNum(a.toplam_net ?? -999, b.toplam_net ?? -999, sortDir);
        case "derece_kurum":
          return cmpNum(a.derece_kurum ?? 999999, b.derece_kurum ?? 999999, sortDir);
        case "derece_genel":
          return cmpNum(a.derece_genel ?? 999999, b.derece_genel ?? 999999, sortDir);
        case "ad_soyad":
          return cmpStr(a.ad_soyad, b.ad_soyad, sortDir);
        case "sinif":
          return (
            cmpStr(a.sinif_adi, b.sinif_adi, sortDir) ||
            cmpNum(a.tyt_puan ?? -999, b.tyt_puan ?? -999, "desc")
          );
        case "ders_net":
          return cmpNum(a.secili_ders_n ?? -999, b.secili_ders_n ?? -999, sortDir);
        case "tarih":
        default:
          return (
            cmpNum(a.tarih_ts ?? 0, b.tarih_ts ?? 0, sortDir) ||
            cmpNum(a.sinavno ?? 0, b.sinavno ?? 0, sortDir) ||
            cmpNum(a.derece_kurum ?? 999999, b.derece_kurum ?? 999999, "asc")
          );
      }
    });

    if (forCsv) {
      const flat = matched.map((r) => {
        const item = {};
        for (const [k, v] of Object.entries(r)) {
          if (k.endsWith("_json") || k === "testler" || k === "dersler" || k === "tarih_ts") continue;
          item[k] = v;
        }
        for (const [tname, tvals] of Object.entries(r.testler || {})) {
          item[`${tname}_Net`] = tvals ? tvals.n : null;
        }
        return item;
      });
      return { csv: rowsToCsv(flat), filename: "okulizyon_yks_sonuclar_filtreli.csv" };
    }

    const nets = matched.map((r) => r.toplam_net).filter((v) => v !== null && v !== undefined);
    const puans = matched.map((r) => r.tyt_puan).filter((v) => v !== null && v !== undefined);
    const summary = {
      count: matched.length,
      avg_net: nets.length ? roundTo(nets.reduce((s, v) => s + v, 0) / nets.length, 2) : null,
      max_net: nets.length ? roundTo(Math.max(...nets), 2) : null,
      min_net: nets.length ? roundTo(Math.min(...nets), 2) : null,
      avg_puan: puans.length ? roundTo(puans.reduce((s, v) => s + v, 0) / puans.length, 2) : null,
      max_puan: puans.length ? roundTo(Math.max(...puans), 2) : null,
    };
    return { summary, rows: matched.slice(0, 1500), total: matched.length };
  }

  async function handleStudents(params, forCsv = false) {
    const core = await loadCore();
    const examMap = cache.examMap;

    const sinif = getStr(params, "sinif");
    const q = getStr(params, "q");
    const sortKey = getStr(params, "sort", "avg_puan");
    const sortDir = getStr(params, "dir", "desc").toLowerCase();

    const byOid = new Map();
    for (const m of core.students_master || []) {
      const oid = Number(m.ogrenci_id);
      byOid.set(oid, {
        ogrenci_id: oid,
        ogr_no: m.numara,
        ad_soyad: m.ad_soyad,
        sinif_adi: m.sinif_adi,
        exams: [],
      });
    }

    // Chronological order ASC by tarih_ts, sinavno
    const examRows = [...(core.results || [])].sort((a, b) => {
      const ta = (examMap.get(Number(a.sinavno)) || {}).tarih_ts ?? 0;
      const tb = (examMap.get(Number(b.sinavno)) || {}).tarih_ts ?? 0;
      return ta - tb || Number(a.sinavno) - Number(b.sinavno);
    });

    const unmatched = new Map();
    for (const er of examRows) {
      const oid = er.ogrenci_id !== null && er.ogrenci_id !== undefined ? Number(er.ogrenci_id) : null;
      if (oid && byOid.has(oid)) {
        byOid.get(oid).exams.push(er);
      } else {
        const key = `${er.ogr_no}|${normalizeName(er.ad_soyad || "")}`;
        if (!unmatched.has(key)) {
          unmatched.set(key, {
            ogrenci_id: null,
            ogr_no: er.ogr_no,
            ad_soyad: er.ad_soyad,
            sinif_adi: er.sinif_adi,
            exams: [],
          });
        }
        unmatched.get(key).exams.push(er);
      }
    }

    let summaryRows = [];
    for (const st of [...byOid.values(), ...unmatched.values()]) {
      const exs = st.exams;
      const nets = exs.map((x) => x.toplam_net).filter((v) => v !== null && v !== undefined);
      const puans = exs.map((x) => x.tyt_puan).filter((v) => v !== null && v !== undefined);
      const ranks = exs.map((x) => x.derece_kurum).filter((v) => v !== null && v !== undefined);

      summaryRows.push({
        ogrenci_id: st.ogrenci_id,
        ogr_no: st.ogr_no,
        ad_soyad: st.ad_soyad,
        sinif_adi: st.sinif_adi,
        sinav_sayisi: exs.length,
        avg_net: nets.length ? roundTo(nets.reduce((s, v) => s + v, 0) / nets.length, 2) : null,
        son_net: nets.length ? roundTo(nets[nets.length - 1], 2) : null,
        max_net: nets.length ? roundTo(Math.max(...nets), 2) : null,
        net_degisim: nets.length >= 2 ? roundTo(nets[nets.length - 1] - nets[0], 2) : null,
        avg_puan: puans.length ? roundTo(puans.reduce((s, v) => s + v, 0) / puans.length, 2) : null,
        son_puan: puans.length ? roundTo(puans[puans.length - 1], 2) : null,
        max_puan: puans.length ? roundTo(Math.max(...puans), 2) : null,
        puan_degisim: puans.length >= 2 ? roundTo(puans[puans.length - 1] - puans[0], 2) : null,
        avg_kurum_derece: ranks.length ? roundTo(ranks.reduce((s, v) => s + v, 0) / ranks.length, 1) : null,
        en_iyi_kurum_derece: ranks.length ? Math.min(...ranks) : null,
      });
    }

    if (sinif) {
      summaryRows = summaryRows.filter((r) => r.sinif_adi === sinif);
    }
    if (q) {
      const qn = normalizeName(q);
      summaryRows = summaryRows.filter(
        (r) =>
          normalizeName(r.ad_soyad || "").includes(qn) ||
          String(r.ogr_no ?? "").toLowerCase().includes(qn)
      );
    }

    const reverse = sortDir !== "asc";
    const keyVal = (item) => {
      const v = item[sortKey];
      if (typeof v === "string") return normalizeName(v);
      if (v === null || v === undefined) return reverse ? -1e9 : 1e9;
      return v;
    };
    summaryRows.sort((a, b) => {
      const va = keyVal(a);
      const vb = keyVal(b);
      if (typeof va === "string" || typeof vb === "string") {
        return cmpStr(va, vb, reverse ? "desc" : "asc");
      }
      return cmpNum(va, vb, reverse ? "desc" : "asc");
    });

    if (forCsv) {
      return { csv: rowsToCsv(summaryRows), filename: "okulizyon_yks_ogrenci_ozetleri.csv" };
    }
    return { rows: summaryRows, total: summaryRows.length };
  }

  async function handleStudentDetail(params) {
    const core = await loadCore();
    const examMap = cache.examMap;

    const oid = parseIntParam(params.get("ogrenci_id"));
    const ad = getStr(params, "ad_soyad");
    const ogrNo = getStr(params, "ogr_no");

    let profile = null;
    if (oid !== null) {
      profile = (core.students_master || []).find((m) => Number(m.ogrenci_id) === oid) || null;
    }

    let rawExams;
    if (oid !== null) {
      rawExams = (core.results || []).filter((r) => Number(r.ogrenci_id) === oid);
    } else {
      const adN = normalizeName(ad);
      rawExams = (core.results || []).filter(
        (r) =>
          (adN && normalizeName(r.ad_soyad || "") === adN) ||
          (ogrNo && String(r.ogr_no ?? "").trim() === ogrNo)
      );
    }

    const exams = rawExams
      .map((r) => {
        const ex = examMap.get(Number(r.sinavno)) || {};
        return {
          ...r,
          tarih_ts: ex.tarih_ts ?? 0,
          tarih_gun: ex.tarih_gun ?? null,
          sinav_adi: ex.sinav_adi ?? null,
          yayin_adi: ex.yayin_adi ?? null,
          net_ort_kurum: ex.net_ort_kurum ?? null,
          net_ort_genel: ex.net_ort_genel ?? null,
          puan_ort_kurum: ex.puan_ort_kurum ?? null,
          puan_ort_genel: ex.puan_ort_genel ?? null,
          testler: r.testler || {},
          dersler: r.dersler || {},
        };
      })
      .sort((a, b) => (a.tarih_ts ?? 0) - (b.tarih_ts ?? 0) || Number(a.sinavno) - Number(b.sinavno));

    return { profile, exams };
  }

  async function handleClassBreakdown() {
    const core = await loadCore();
    return { rows: core.class_breakdown || [] };
  }

  async function handleQuestions(params, forCsv = false) {
    const [, details] = await Promise.all([loadCore(), loadDetails()]);
    const examMap = cache.examMap;

    const sinavno = parseIntParam(params.get("sinavno"));
    const sinifIdParam = parseIntParam(params.get("sinif_id"));
    const sinifId = sinifIdParam !== null ? sinifIdParam : 0;
    const dersAdi = getStr(params, "ders_adi");
    const q = getStr(params, "q");
    const minBasari = parseTrFloat(params.get("min_basari"));
    const maxBasari = parseTrFloat(params.get("max_basari"));
    const minBos = parseTrFloat(params.get("min_bos"));
    const sortKey = getStr(params, "sort", "dogru_yuzde");
    const sortDir = getStr(params, "dir", "asc").toLowerCase() === "desc" ? "desc" : "asc";
    const qn = q ? normalizeName(q) : "";

    const rows = [];
    for (const item of details.questions || []) {
      if (sinavno !== null && Number(item.sinavno) !== sinavno) continue;
      if (Number(item.sinif_id) !== sinifId) continue;
      if (dersAdi && item.ders_adi !== dersAdi) continue;
      if (minBasari !== null && (item.dogru_yuzde === null || item.dogru_yuzde < minBasari)) continue;
      if (maxBasari !== null && (item.dogru_yuzde === null || item.dogru_yuzde > maxBasari)) continue;
      if (minBos !== null && (item.bos_yuzde === null || item.bos_yuzde < minBos)) continue;
      if (qn) {
        const ok =
          normalizeName(item.kazanim || "").includes(qn) ||
          normalizeName(item.ders_adi || "").includes(qn) ||
          normalizeName(item.kitapcik_soru || "").includes(qn);
        if (!ok) continue;
      }
      const ex = examMap.get(Number(item.sinavno)) || {};
      rows.push({
        ...item,
        tarih_gun: ex.tarih_gun ?? null,
        sinav_adi: ex.sinav_adi ?? null,
      });
    }

    rows.sort((a, b) => {
      switch (sortKey) {
        case "yanlis_yuzde":
          return cmpNum(a.yanlis_yuzde ?? 0, b.yanlis_yuzde ?? 0, sortDir);
        case "bos_yuzde":
          return cmpNum(a.bos_yuzde ?? 0, b.bos_yuzde ?? 0, sortDir);
        case "soru_no":
          return (
            cmpNum(a.sinavno ?? 0, b.sinavno ?? 0, "desc") ||
            cmpNum(a.test_no ?? 0, b.test_no ?? 0, "asc") ||
            cmpNum(a.soru_no ?? 0, b.soru_no ?? 0, sortDir)
          );
        case "ders_adi":
          return (
            cmpStr(a.ders_adi, b.ders_adi, sortDir) ||
            cmpNum(a.soru_no ?? 0, b.soru_no ?? 0, "asc")
          );
        case "dogru_yuzde":
        default:
          return (
            cmpNum(a.dogru_yuzde ?? 0, b.dogru_yuzde ?? 0, sortDir) ||
            cmpNum(a.sinavno ?? 0, b.sinavno ?? 0, "desc") ||
            cmpNum(a.test_no ?? 0, b.test_no ?? 0, "asc") ||
            cmpNum(a.soru_no ?? 0, b.soru_no ?? 0, "asc")
          );
      }
    });

    if (forCsv) {
      return { csv: rowsToCsv(rows), filename: "okulizyon_yks_soru_analizi_filtreli.csv" };
    }
    return { rows: rows.slice(0, 1500), total: rows.length };
  }

  async function handleKazanimlar(params, forCsv = false) {
    const [, details] = await Promise.all([loadCore(), loadDetails()]);
    const examMap = cache.examMap;

    const sinavno = parseIntParam(params.get("sinavno"));
    const sinifIdParam = parseIntParam(params.get("sinif_id"));
    const sinifId = sinifIdParam !== null ? sinifIdParam : 0;
    const dersAdi = getStr(params, "ders_adi");
    const q = getStr(params, "q");
    const minBasari = parseTrFloat(params.get("min_basari"));
    const maxBasari = parseTrFloat(params.get("max_basari"));
    const sortKey = getStr(params, "sort", "basari_yuzde");
    const sortDir = getStr(params, "dir", "asc").toLowerCase() === "desc" ? "desc" : "asc";
    const qn = q ? normalizeName(q) : "";

    const rows = [];
    for (const item of details.kazanimlar || []) {
      if (sinavno !== null && Number(item.sinavno) !== sinavno) continue;
      if (Number(item.sinif_id) !== sinifId) continue;
      if (dersAdi && item.ders_adi !== dersAdi) continue;
      if (minBasari !== null && (item.basari_yuzde === null || item.basari_yuzde < minBasari)) continue;
      if (maxBasari !== null && (item.basari_yuzde === null || item.basari_yuzde > maxBasari)) continue;
      if (qn) {
        const ok =
          normalizeName(item.kazanim || "").includes(qn) ||
          normalizeName(item.ders_adi || "").includes(qn);
        if (!ok) continue;
      }
      const ex = examMap.get(Number(item.sinavno)) || {};
      rows.push({
        ...item,
        tarih_ts: ex.tarih_ts ?? 0,
        tarih_gun: ex.tarih_gun ?? null,
        sinav_adi: ex.sinav_adi ?? null,
      });
    }

    rows.sort((a, b) => {
      switch (sortKey) {
        case "soru_sayisi":
          return cmpNum(a.soru_sayisi ?? 0, b.soru_sayisi ?? 0, sortDir);
        case "ders_adi":
          return (
            cmpStr(a.ders_adi, b.ders_adi, sortDir) ||
            cmpNum(a.basari_yuzde ?? 0, b.basari_yuzde ?? 0, "asc")
          );
        case "sinav":
          return (
            cmpNum(a.tarih_ts ?? 0, b.tarih_ts ?? 0, sortDir) ||
            cmpNum(a.basari_yuzde ?? 0, b.basari_yuzde ?? 0, "asc")
          );
        case "basari_yuzde":
        default:
          return (
            cmpNum(a.basari_yuzde ?? 0, b.basari_yuzde ?? 0, sortDir) ||
            cmpNum(a.soru_sayisi ?? 0, b.soru_sayisi ?? 0, "desc")
          );
      }
    });

    if (forCsv) {
      const clean = rows.map(({ tarih_ts, ...rest }) => rest);
      return { csv: rowsToCsv(clean), filename: "okulizyon_yks_kazanim_analizi_filtreli.csv" };
    }
    return { rows: rows.slice(0, 1500), total: rows.length };
  }

  async function handleAnalyticsCohort(params, forCsv = false) {
    const an = await loadAnalytics();

    let focusTest = getStr(params, "test", "toplam");
    if (!TEST_META[focusTest]) focusTest = "toplam";
    const sinif = getStr(params, "sinif");
    const profileFilter = getStr(params, "profile");
    const q = getStr(params, "q");
    const minExamsRaw = parseIntParam(params.get("min_exams"));
    const minExams = minExamsRaw !== null ? minExamsRaw : 3;
    const sortKey = getStr(params, "sort", "eff_slope_30d");
    const sortDir = getStr(params, "dir", "desc").toLowerCase();
    const qn = q ? normalizeName(q) : "";

    const rows = [];
    const profileCounts = {};
    let hiddenCount = 0;

    for (const full of an.students || []) {
      if (sinif && full.sinif_adi !== sinif) continue;
      if (qn) {
        const ok =
          normalizeName(full.ad_soyad || "").includes(qn) ||
          String(full.ogr_no ?? "").toLowerCase().includes(qn);
        if (!ok) continue;
      }

      const ft = (full.tests || {})[focusTest];
      if (!ft) continue;
      if (full.exam_count < minExams || ft.n < minExams) continue;

      const pcode = ft.profile_code;
      profileCounts[pcode] = (profileCounts[pcode] || 0) + 1;
      if (full.hidden_growth) hiddenCount += 1;

      if (profileFilter === "hidden_growth") {
        if (!full.hidden_growth) continue;
      } else if (profileFilter && pcode !== profileFilter) {
        continue;
      }

      const proj60 = (ft.projections && ft.projections.d60) || {};
      const projYks = (ft.projections && ft.projections.yks) || {};

      rows.push({
        student_key: full.student_key,
        ogrenci_id: full.ogrenci_id,
        ogr_no: full.ogr_no,
        ad_soyad: full.ad_soyad,
        sinif_adi: full.sinif_adi,
        exam_count: full.exam_count,
        n_used: ft.n_used,
        outlier_count: ft.outlier_count,
        profile_code: pcode,
        profile: ft.profile,
        hidden_growth: full.hidden_growth,
        baseline_ma: ft.baseline_ma ?? null,
        recent_ma: ft.recent_ma ?? null,
        current_ewma: ft.current_ewma ?? null,
        ma_delta: ft.ma_delta ?? null,
        slope_30d: ft.slope_30d ?? null,
        eff_slope_30d: ft.eff_slope_30d ?? null,
        reliability_shrink: ft.reliability_shrink ?? null,
        slope_per_exam: ft.slope_per_exam ?? null,
        r2: ft.r2 ?? null,
        mk_tau: ft.mk_tau ?? null,
        mk_p: ft.mk_p ?? null,
        volatility_sigma: ft.volatility_sigma ?? null,
        stability_score: ft.stability_score ?? null,
        accel_30d: ft.accel_30d ?? null,
        accel_label: ft.accel_label ?? null,
        proj_60d: proj60.value ?? null,
        proj_60d_lo: proj60.lo80 ?? null,
        proj_60d_hi: proj60.hi80 ?? null,
        proj_yks: projYks.value ?? null,
        proj_yks_lo: projYks.lo80 ?? null,
        proj_yks_hi: projYks.hi80 ?? null,
        nat_pct_start: full.nat_pct_start,
        nat_pct_recent: full.nat_pct_recent,
        nat_pct_delta: full.nat_pct_delta,
        nat_z_slope: full.national_z ? full.national_z.eff_slope_30d ?? null : null,
        school_z_slope: full.school_z ? full.school_z.eff_slope_30d ?? null : null,
        sub_slopes: {
          turkce: full.tests?.turkce?.eff_slope_30d ?? null,
          sosyal: full.tests?.sosyal?.eff_slope_30d ?? null,
          matematik: full.tests?.matematik?.eff_slope_30d ?? null,
          fen: full.tests?.fen?.eff_slope_30d ?? null,
        },
        driver_test: full.driver_test,
        drag_test: full.drag_test,
      });
    }

    const reverse = sortDir !== "asc";
    const keyVal = (r) => {
      const v = r[sortKey];
      if (typeof v === "string") return normalizeName(v);
      if (v === null || v === undefined) return reverse ? -1e9 : 1e9;
      return v;
    };
    rows.sort((a, b) => {
      const va = keyVal(a);
      const vb = keyVal(b);
      if (typeof va === "string" || typeof vb === "string") {
        return cmpStr(va, vb, reverse ? "desc" : "asc");
      }
      return cmpNum(va, vb, reverse ? "desc" : "asc");
    });

    if (forCsv) {
      const flat = rows.map((r) => {
        const ss = r.sub_slopes || {};
        return {
          OgrNo: r.ogr_no,
          AdSoyad: r.ad_soyad,
          Sube: r.sinif_adi,
          SinavSayisi: r.exam_count,
          BudananUcDeger: r.outlier_count,
          Profil: r.profile,
          GizliGelisim: r.hidden_growth ? "Evet" : "Hayır",
          BaslangicOrt_Esitlenmis: r.baseline_ma,
          GuncelEWMA_Esitlenmis: r.current_ewma,
          GercekEgim_Aylik: r.eff_slope_30d,
          HamRobustEgim_Aylik: r.slope_30d,
          R2_TrendUyumu: r.r2,
          MannKendall_p: r.mk_p,
          Istikrar_0_100: r.stability_score,
          Ivme: r.accel_label,
          TurkiyeDilim_Baslangic: r.nat_pct_start,
          TurkiyeDilim_Guncel: r.nat_pct_recent,
          TurkiyeZ_Egim: r.nat_z_slope,
          Proj_60Gun: r.proj_60d,
          Proj_60Gun_Alt80: r.proj_60d_lo,
          Proj_60Gun_Ust80: r.proj_60d_hi,
          Proj_YKS: r.proj_yks,
          Proj_YKS_Alt80: r.proj_yks_lo,
          Proj_YKS_Ust80: r.proj_yks_hi,
          Turkce_Egim: ss.turkce,
          Sosyal_Egim: ss.sosyal,
          Matematik_Egim: ss.matematik,
          Fen_Egim: ss.fen,
        };
      });
      return {
        csv: rowsToCsv(flat),
        filename: `okulizyon_yks_analiz_trend_${focusTest}.csv`,
      };
    }

    return {
      focus_test: focusTest,
      focus_meta: TEST_META[focusTest],
      yks_date: an.yks_date,
      calibrations: an.calibrations,
      ref_means: an.ref_means,
      school_growth: an.school_growth,
      profile_counts: profileCounts,
      hidden_growth_count: hiddenCount,
      total: rows.length,
      rows,
    };
  }

  async function handleAnalyticsStudent(params) {
    const an = await loadAnalytics();
    const studentKey = getStr(params, "student_key");
    let oid = parseIntParam(params.get("ogrenci_id"));
    const ad = getStr(params, "ad_soyad");

    if (oid === null && studentKey.startsWith("id:")) {
      oid = parseIntParam(studentKey.slice(3));
    }

    const students = an.students || [];
    let target = null;
    for (const st of students) {
      if (studentKey && st.student_key === studentKey) {
        target = st;
        break;
      }
      if (oid !== null && Number(st.ogrenci_id) === oid) {
        target = st;
        break;
      }
      if (ad && normalizeName(st.ad_soyad || "") === normalizeName(ad)) {
        target = st;
        break;
      }
    }
    if (!target && studentKey.startsWith("nm:")) {
      const tail = studentKey.split(":").pop();
      target = students.find((st) => normalizeName(st.ad_soyad || "") === tail) || null;
    }
    if (!target) {
      throw new Error("Öğrenci analizi bulunamadı");
    }
    return {
      ...target,
      ref_means: an.ref_means,
      school_growth: an.school_growth,
      yks_date: an.yks_date,
    };
  }

  async function handleAnalyticsSummary(params, forCsv = false) {
    const an = await loadAnalytics();
    const summary = an.summary || {
      yks_date: an.yks_date,
      ref_means: an.ref_means || {},
      exams: an.calibrations || [],
      school: null,
      branches: [],
    };
    if (!forCsv) return summary;

    const scope = getStr(params, "scope", "school");
    let focusTest = getStr(params, "test", "toplam");
    if (!TEST_META[focusTest]) focusTest = "toplam";

    if (scope === "branch") {
      const branches = summary.branches || [];
      const bMaps = branches.map((b) => {
        const m = new Map();
        for (const p of (b.tests?.[focusTest]?.points || [])) {
          m.set(Number(p.sinavno), p);
        }
        return m;
      });
      const schoolBySn = new Map();
      for (const p of (summary.school?.tests?.[focusTest]?.points || [])) {
        schoolBySn.set(Number(p.sinavno), p);
      }
      const flat = [...(summary.exams || [])].reverse().map((ex) => {
        const sn = Number(ex.sinavno);
        const sp = schoolBySn.get(sn) || {};
        const row = {
          Tarih: ex.tarih_gun,
          Sinav: ex.sinav_adi,
          Zorluk: sp.zorluk_etiket || ex.zorluk_etiket,
          ZorlukEndeksi: sp.zorluk_endeksi ?? null,
          TR_Ort: sp.mu_genel ?? null,
        };
        branches.forEach((b, idx) => {
          const bp = bMaps[idx].get(sn);
          row[`${b.label}_Katilim`] = bp ? bp.katilim : null;
          row[`${b.label}_HamNet`] = bp ? bp.raw : null;
          row[`${b.label}_EsitlenmisNet`] = bp ? bp.equated : null;
        });
        return row;
      });
      return {
        csv: rowsToCsv(flat),
        filename: `okulizyon_yks_sube_analizi_${focusTest}.csv`,
      };
    }

    const pts = summary.school?.tests?.[focusTest]?.points || [];
    const flatSchool = [...pts].reverse().map((p) => ({
      Tarih: p.tarih_gun,
      Sinav: p.sinav_adi,
      Yayin: p.yayin_adi,
      Zorluk: p.zorluk_etiket,
      ZorlukEndeksi: p.zorluk_endeksi,
      Katilim: p.katilim,
      Okul_HamNet: p.raw,
      Okul_EsitlenmisNet: p.equated,
      TR_Ort: p.mu_genel,
      TR_Farki: p.tr_diff_raw,
      Okul_TYT_Puan: p.avg_puan,
    }));
    return {
      csv: rowsToCsv(flatSchool),
      filename: `okulizyon_yks_okul_analizi_${focusTest}.csv`,
    };
  }

  async function staticApiGet(urlStr) {
    const { path, params } = parsePathAndParams(urlStr);
    switch (path) {
      case "/api/health":
        return { ok: true, mode: "static" };
      case "/api/overview":
        return handleOverview();
      case "/api/results":
        return handleResults(params, false);
      case "/api/students":
        return handleStudents(params, false);
      case "/api/student-detail":
        return handleStudentDetail(params);
      case "/api/class-breakdown":
        return handleClassBreakdown();
      case "/api/questions":
        return handleQuestions(params, false);
      case "/api/kazanimlar":
        return handleKazanimlar(params, false);
      case "/api/analytics/cohort":
        return handleAnalyticsCohort(params, false);
      case "/api/analytics/student":
        return handleAnalyticsStudent(params);
      case "/api/analytics/summary":
        return handleAnalyticsSummary(params, false);
      case "/api/files":
        return { files: [], devamsizliklar: [], static_mode: true };
      default:
        throw new Error(`Statik modda desteklenmeyen uç nokta: ${path}`);
    }
  }

  async function staticDownloadCsv(urlStr) {
    const { path, params } = parsePathAndParams(urlStr);
    let out = null;
    if (path === "/api/results") out = await handleResults(params, true);
    else if (path === "/api/students") out = await handleStudents(params, true);
    else if (path === "/api/questions") out = await handleQuestions(params, true);
    else if (path === "/api/kazanimlar") out = await handleKazanimlar(params, true);
    else if (path === "/api/analytics/cohort") out = await handleAnalyticsCohort(params, true);
    else if (path === "/api/analytics/summary") out = await handleAnalyticsSummary(params, true);
    if (out) {
      triggerCsvDownload(out.csv, out.filename);
    }
  }

  global.OkulizyonStaticApi = {
    get: staticApiGet,
    downloadCsv: staticDownloadCsv,
    preloadAll: () => Promise.all([loadCore(), loadAnalytics()]),
    normalizeName,
  };
})(window);
