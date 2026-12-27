import React, { useMemo, useState, useCallback, useEffect, useRef, memo } from 'react';
import { CHAPTERS, STATUS } from '../constants';
import { getChapter, getSeminarType, toDateStr, extractStaffNotes, extractMaterialLinks, extractPhotoLinks, parseDate, buildMonthRanges, isTaskDone, getTaskMeta, formatDateTime, hasNextDayMs, rowHasNextDayMs, isNextDayMsOff, isKyukaiRecord, msTitleOf, hasSeparateMsTitle, nextDateStr, eveTitleOf, kisoTextOf, makeMsNumberer } from '../utils';
import { normalizeName } from '../lib/speakerGuard';

const METHOD_LABELS = { mail: "メール", line: "LINE", fax: "ファックス" };
import { BP, BC, SEL, INP, OV, MOD, MH } from '../styles';
import mascotSleep from '../assets/mascot-sleep.png';
import FileViewModal from './FileViewModal';
import FaxPrintModal from './FaxPrintModal';

function extractStructuredNotes(notes) {
  if (!notes) return '';
  // 旧データに紛れ込んでいる literal "\n" を実改行に正規化
  const normalized = String(notes).replace(/\\n/g, '\n');
  const lines = [];
  const sm = normalized.match(/【内容要約】\n[\s\S]*?(?=\n【|$)/);
  if (sm) lines.push(sm[0].trim());
  const msm = normalized.match(/【MS内容要約】\n[\s\S]*?(?=\n【|$)/);
  if (msm) lines.push(msm[0].trim());
  const re = /【([^】]+)】([^\n]*)/g;
  let m;
  while ((m = re.exec(normalized)) !== null) {
    if (m[1] !== '内容要約' && m[1] !== 'MS内容要約') lines.push(`【${m[1]}】${m[2]}`);
  }
  return lines.join('\n');
}

const DATE_RANGES = [
  { value: "all",  label: "すべて" },
  { value: "past", label: "過去のみ" },
  { value: "7",    label: "今後7日" },
  { value: "14",   label: "今後14日" },
  { value: "m1",   label: "今後1ヶ月（30日以内）" },
  { value: "m2",   label: "今後2ヶ月（60日以内）" },
  { value: "m3",   label: "今後3ヶ月" },
  { value: "m4",   label: "今後4ヶ月" },
  { value: "m5",   label: "今後5ヶ月" },
  { value: "m6",   label: "今後6ヶ月" },
];

function getSmartMail(sp, today) {
  if (!sp.seminarDate) return { label:"✉ メール", type:"material", bg:"#1565C0" };
  const d = new Date(sp.seminarDate);
  const t = new Date(today);
  const diff = Math.round((d - t) / 86400000);
  if (diff < 0)  return { label:"🙏 お礼", type:"thanks", bg:"#6A1B9A" };
  if (diff <= 1) return { label:"🔔 リマインド", type:"reminder", bg:"#E65100" };
  const hasMaterial = sp.materialUrl || sp.materialName;
  const hasPhoto = sp.speakerChecks?.photo;
  if (!hasMaterial && !hasPhoto && diff <= 21) return { label:"📎 資料催促", type:"material", bg:"#C62828" };
  return { label:"📣 宣伝案内", type:"promo", bg:"#1565C0" };
}

export default memo(function SpeakersView({ speakers, filterCh, filterSt, setFilterCh, setFilterSt, today, onEdit, onDelete, onDeleteNextMs, onRestoreNextMs, onRestoreEve, onDoc, onEmail, onFormUrl, onLine, updateSpeaker, showToast, showConfirm, onAdd, onDuplicate, onTasks, onMerge, chapterSettings, inboxPending = 0, onOpenInbox, allSpeakers }) {
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [dateRange, setDateRange] = useState(() => { try { return localStorage.getItem('sp_dateRange') || "all"; } catch { return "all"; } });
  const setDateRangePersist = useCallback(v => { setDateRange(v); try { localStorage.setItem('sp_dateRange', v); } catch {} }, []);
  const monthRanges = useMemo(() => buildMonthRanges(today, "cal:"), [today]);
  const [sortCol, setSortCol] = useState(() => { try { return localStorage.getItem('sp_sortCol') || "date"; } catch { return "date"; } });
  const [sortDir, setSortDir] = useState(() => { try { return localStorage.getItem('sp_sortDir') || "asc"; } catch { return "asc"; } });
  const [savingIds, setSavingIds] = useState(new Set());
  const [notesModal, setNotesModal] = useState(null);
  const [notesText, setNotesText] = useState("");
  const [showActionOnly, setShowActionOnly] = useState(false);
  const [fileModal, setFileModal] = useState(null);
  const [expandedId, setExpandedId] = useState(null);
  const [showFaxModal, setShowFaxModal] = useState(false);
  const notesRef = useRef("");

  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput), 250);
    return () => clearTimeout(t);
  }, [searchInput]);

  const speakerAppearance = useMemo(() => {
    const sorted = [...speakers].sort((a, b) => new Date(a.seminarDate) - new Date(b.seminarDate));
    const counter = {};
    const result = {};
    sorted.forEach(sp => {
      if (!sp.speakerName) return;
      counter[sp.speakerName] = (counter[sp.speakerName] || 0) + 1;
      result[sp.id] = counter[sp.speakerName];
    });
    return result;
  }, [speakers]);

  const toggleSort = useCallback(col => {
    setSortCol(prev => {
      const next = prev === col ? prev : col;
      try { localStorage.setItem('sp_sortCol', next); } catch {}
      if (prev === col) {
        setSortDir(d => {
          const nd = d === "asc" ? "desc" : "asc";
          try { localStorage.setItem('sp_sortDir', nd); } catch {}
          return nd;
        });
      } else {
        setSortDir("asc");
        try { localStorage.setItem('sp_sortDir', "asc"); } catch {}
      }
      return next;
    });
  }, []);

  const handleStatusChange = useCallback(async (id, st) => {
    setSavingIds(prev => new Set([...prev, id]));
    try {
      const ok = await updateSpeaker(id, { status: st });
      if (ok) showToast("更新しました ✓");
    } finally {
      setSavingIds(prev => { const s = new Set(prev); s.delete(id); return s; });
    }
  }, [updateSpeaker, showToast]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const pad = n => String(n).padStart(2, "0");
    const todayStr = `${today.getFullYear()}-${pad(today.getMonth()+1)}-${pad(today.getDate())}`;
    const isCalMonth = dateRange.startsWith("cal:");
    const calYm = isCalMonth ? dateRange.slice(4) : null;
    const cutoffStr = (dateRange !== "all" && dateRange !== "past" && !isCalMonth) ? (() => {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate());
      if (dateRange[0] === 'm') d.setMonth(d.getMonth() + parseInt(dateRange.slice(1), 10));
      else d.setDate(d.getDate() + parseInt(dateRange, 10));
      return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
    })() : null;
    const cutoff30 = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 30);
    const cutoff30Str = `${cutoff30.getFullYear()}-${pad(cutoff30.getMonth()+1)}-${pad(cutoff30.getDate())}`;
    return [...speakers]
      .filter(sp =>
        (filterCh === "all" || sp.chapterId === filterCh) &&
        (filterSt === "all" || sp.status === filterSt) &&
        (!q || sp.speakerName?.toLowerCase().includes(q) || sp.speakerKana?.toLowerCase().includes(q) || sp.company?.toLowerCase().includes(q) || sp.companyRole?.toLowerCase().includes(q) || sp.speakerUnit?.toLowerCase().includes(q) || sp.role?.toLowerCase().includes(q) || sp.topic?.toLowerCase().includes(q) || sp.email?.toLowerCase().includes(q) || sp.phone?.includes(q)) &&
        (dateRange === "all" || (
          isCalMonth ? (sp.seminarDate && sp.seminarDate.startsWith(calYm)) :
          dateRange === "past" ? (sp.seminarDate && sp.seminarDate < todayStr) :
          (sp.seminarDate && sp.seminarDate >= todayStr && sp.seminarDate <= cutoffStr)
        )) &&
        (!showActionOnly || (
          sp.status !== "cancelled" &&
          sp.seminarDate >= todayStr && sp.seminarDate <= cutoff30Str &&
          (sp.status === "pending" || !sp.topic || !sp.speakerKana || !sp.email || !sp.materialUrl)
        ))
      )
      .sort((a, b) => {
        let cmp = 0;
        if (sortCol === "date")    cmp = new Date(a.seminarDate) - new Date(b.seminarDate);
        else if (sortCol === "name")    cmp = (a.speakerName || "").localeCompare(b.speakerName || "", "ja");
        else if (sortCol === "chapter") cmp = a.chapterId.localeCompare(b.chapterId);
        return sortDir === "asc" ? cmp : -cmp;
      });
  }, [speakers, filterCh, filterSt, search, dateRange, sortCol, sortDir, today, showActionOnly]);

  // 同じ講師・単会・日付で「本物の」MSレコードが別に存在するかどうかの索引。
  // 基礎講座等の翌朝MSは通常ここに実レコードが無いため仮想表示で補うが、
  // 福井さんのケースのように偶然その日に本物のMS予約が別レコードとして存在する場合、
  // 仮想②と本物③が見た目そっくりな2枚として並んでしまい、②（実体は前夜のレコードそのもの）
  // を「重複だから」と削除すると前夜分まで丸ごと消える——という誤操作の温床になる。
  // 本物のMSレコードがある日は仮想②を出さず、本物のレコードだけを表示することで、
  // この紛らわしさ自体を無くす。
  const realMsKeys = useMemo(() => {
    const keys = new Set();
    speakers.forEach(s => {
      if (s.seminarType === 'ms' && s.chapterId && s.speakerName && s.seminarDate) {
        keys.add(`${s.chapterId}__${(s.speakerName || '').trim()}__${s.seminarDate}`);
      }
    });
    return keys;
  }, [speakers]);

  // 前夜の行に入っている翌朝MSのタイトルを、翌朝の本物のMS行でも引けるようにする索引
  const msTitleFromEve = useMemo(() => {
    const map = new Map();
    speakers.forEach(s => {
      if (rowHasNextDayMs(s) && s.seminarDate && s.speakerName) {
        map.set(`${s.chapterId}__${(s.speakerName || '').trim()}__${nextDateStr(s.seminarDate)}`, msTitleOf(s));
      }
    });
    return map;
  }, [speakers]);

  // その行（またはカード）に出すタイトル
  const titleFor = useCallback(sp => {
    if (sp._virtualType === 'ms') return msTitleOf(sp);
    if (sp.seminarType === 'kiso') return eveTitleOf(sp);
    return sp.topic || (sp.seminarType === 'ms' ? (msTitleFromEve.get(`${sp.chapterId}__${(sp.speakerName || '').trim()}__${sp.seminarDate}`) || '') : '');
  }, [msTitleFromEve]);

  // 基礎講座・経営者の集いは前夜開催で、翌朝のモーニングセミナー分の確認書も同時に作られる。
  // 実データは1件のままだが、表示上は「前夜の講話」と「翌朝のMS」の2枚に分けて見せる
  // （id・実データはどちらも同じ元レコードを指すため、編集・削除・メール等の操作は元レコードに正しく反映される）。
  const displayList = useMemo(() => {
    const expanded = [];
    filtered.forEach(sp => {
      if (hasNextDayMs(sp.seminarType)) {
        expanded.push({ ...sp, _virtualKey: sp.id });
        if (sp.seminarDate && !isNextDayMsOff(sp)) {
          const d = new Date(sp.seminarDate + 'T00:00:00');
          d.setDate(d.getDate() + 1);
          const virtualDate = toDateStr(d);
          const hasRealMs = realMsKeys.has(`${sp.chapterId}__${(sp.speakerName || '').trim()}__${virtualDate}`);
          if (!hasRealMs) {
            expanded.push({ ...sp, _virtualKey: sp.id + '__ms', _virtualDate: virtualDate, _virtualType: 'ms' });
          }
        }
      } else {
        expanded.push({ ...sp, _virtualKey: sp.id });
      }
    });
    if (sortCol === "date") {
      expanded.sort((a, b) => {
        const cmp = new Date(a._virtualDate || a.seminarDate) - new Date(b._virtualDate || b.seminarDate);
        return sortDir === "asc" ? cmp : -cmp;
      });
    }
    return expanded;
  }, [filtered, sortCol, sortDir, realMsKeys]);

  // モーニングセミナーの「第◯回」（単会設定の初期値から数える。休会の週を数えないため全講師の一覧で数える）
  const msNoOf = useMemo(() => makeMsNumberer(chapterSettings, allSpeakers || speakers), [chapterSettings, allSpeakers, speakers]);
  const msNoOfRow = useCallback(sp => msNoOf(sp.chapterId, sp._virtualType || sp.seminarType, sp._virtualDate || sp.seminarDate), [msNoOf]);

  const exportCSV = useCallback(() => {
    const headers = ["開催日","単会","セミナー種別","MS回数","講師名","ふりがな","所属法人会名","法人会役職","勤務先","勤務先役職名","テーマ","ステータス","メール","電話","前泊","資料印刷","資料URL","資料ファイル名","お酒","栞・条","講話後メモ","スタッフメモ"];
    // 基礎講座・経営者の集いは、講師管理の表示と同じく翌朝MS分も1行として分けて出力する（同一レコードIDのまま2行になる）
    const rows = displayList.map(sp => {
      const ch = getChapter(sp.chapterId);
      const displayDate = sp._virtualDate || sp.seminarDate;
      const displayType = sp._virtualType || sp.seminarType;
      const msNo = msNoOfRow(sp);
      return [displayDate, ch.name, getSeminarType(displayType || "ms").label, msNo ? `第${msNo}回` : "", sp.speakerName, sp.speakerKana, sp.speakerUnit, sp.role, sp.company, sp.companyRole, titleFor(sp), STATUS[sp.status]?.label || sp.status, sp.email, sp.phone, sp.lodging || "不要", sp.printRequired || "不要", sp.materialUrl || "", sp.materialName || "", sp.drinksAlcohol || "", sp.shioriArticle || "", sp.postNotes || "", extractStaffNotes(sp.notes)];
    });
    const csv = [headers, ...rows].map(r => r.map(v => `"${(v||"").replace(/"/g,'""')}"`).join(",")).join("\n");
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob(["﻿"+csv],{type:"text/csv;charset=utf-8;"})), download:`講師一覧_${new Date().toISOString().slice(0,10)}.csv` });
    a.click();
    URL.revokeObjectURL(a.href);
    showToast(`CSVをエクスポートしました 📥（${rows.length}件）`);
  }, [displayList, showToast, titleFor, msNoOfRow]);

  const todayStr = useMemo(() => toDateStr(today), [today]);

  const pastConfirmedCount = useMemo(() =>
    filtered.filter(sp => sp.status === "confirmed" && sp.seminarDate && sp.seminarDate < todayStr).length,
    [filtered, todayStr]
  );

  const bulkComplete = useCallback(() => {
    const targets = filtered.filter(sp => sp.status === "confirmed" && sp.seminarDate && sp.seminarDate < todayStr);
    if (targets.length === 0) return;
    showConfirm(`過去の確定済み講師 ${targets.length}件をすべて「終了」にしますか？`, async () => {
      let ok = 0;
      for (const sp of targets) { if (await updateSpeaker(sp.id, { status: "completed" })) ok++; }
      if (ok > 0) showToast(`${ok}件を終了にしました ✓`);
    }, "終了にする");
  }, [filtered, todayStr, updateSpeaker, showToast, showConfirm]);

  const sortBtn = (col, label) => (
    <button onClick={() => toggleSort(col)}
      style={{ background:"none", border:"none", cursor:"pointer", color: sortCol === col ? "#061B44" : "#78909C", fontWeight: sortCol === col ? 700 : 500, fontSize:"var(--fs-sm)", padding:"4px 6px", display:"flex", alignItems:"center", gap:3 }}>
      {label}
      <span style={{ fontSize:"var(--fs-xs)", opacity: sortCol === col ? 1 : 0.4 }}>{sortCol === col ? (sortDir === "asc" ? "▲" : "▼") : "⇅"}</span>
    </button>
  );

  return (
    <div>
      {/* ── Toolbar ─────────────────────────────── */}
      <div className="no-print" style={{ display:"flex", alignItems:"center", gap:8, marginBottom:12, flexWrap:"wrap" }}>
        <div style={{ fontSize:"clamp(20px,4.5vw,34px)", fontWeight:700, color:"#061B44" }}>
          講師管理
          <span style={{ fontSize:"clamp(13px,2.6vw,24px)", fontWeight:400, color:"#98A2B3", marginLeft:10 }}>{filtered.length}/{speakers.length}件</span>
        </div>
        <div style={{ display:"flex", gap:8, marginLeft:"auto", flexWrap:"wrap", alignItems:"center", minWidth:0 }}>
          <input style={{ ...INP, flex:"1 1 200px", minWidth:0, maxWidth:340 }} placeholder="🔍 名前・ふりがな・会社・テーマ" value={searchInput} onChange={e => setSearchInput(e.target.value)} />
          <select style={{ ...SEL }} value={filterCh} onChange={e => setFilterCh(e.target.value)}>
            <option value="all">全単会</option>
            {CHAPTERS.map(ch => <option key={ch.id} value={ch.id}>{ch.name}</option>)}
          </select>
          <select style={{ ...SEL }} value={filterSt} onChange={e => setFilterSt(e.target.value)}>
            <option value="all">全ステータス</option>
            {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
          <button style={{ ...BP, background:"#2E7D32" }} onClick={exportCSV}>📥 CSV</button>
          {pastConfirmedCount > 0 && (
            <button style={{ ...BP, background:"#667085" }} onClick={bulkComplete} title={`過去の確定済み${pastConfirmedCount}件を一括終了`}>
              ✓ 過去{pastConfirmedCount}件を終了
            </button>
          )}
          <button style={{ ...BC }} onClick={() => window.print()} title="印刷">🖨 印刷</button>
          <button style={{ ...BC, background:"#E8EAF6", color:"#061B44", fontWeight:700 }} onClick={() => setShowFaxModal(true)} title="FAX用 講師依頼確認書を印刷">📠 FAX</button>
          {onOpenInbox && (
            <button style={{ ...BC, ...(inboxPending ? { background:"#FFEBEE", color:"#B71C1C", borderColor:"#EF9A9A", fontWeight:800 } : {}) }}
              onClick={onOpenInbox} title="講師がフォームで送った入力の一覧（講師の行に入っていないものを、反映し直せます）">
              📋 フォーム回答の一覧{inboxPending ? `（未反映 ${inboxPending}）` : ''}
            </button>
          )}
          <button style={{ ...BP }} onClick={onAdd}>＋ 新規登録</button>
        </div>
      </div>

      {showFaxModal && (
        <FaxPrintModal
          defaultChapterId={filterCh}
          onClose={() => setShowFaxModal(false)}
          showToast={showToast}
        />
      )}

      {/* ── Filters ─────────────────────────────── */}
      <div className="no-print" style={{ display:"flex", gap:6, marginBottom:14, flexWrap:"wrap", alignItems:"center" }}>
        <span style={{ fontSize:"var(--fs-sm)", color:"#78909C", fontWeight:600 }}>期間：</span>
        <select value={dateRange} onChange={e => setDateRangePersist(e.target.value)}
          style={{ ...SEL, borderRadius:14, border:`1px solid ${dateRange !== "all" ? "#061B44" : "#D9E1EE"}`, background: dateRange !== "all" ? "#061B44" : "#fff", color: dateRange !== "all" ? "#fff" : "#667085", fontWeight: dateRange !== "all" ? 700 : 400 }}>
          {DATE_RANGES.map(r => (
            <option key={r.value} value={r.value} style={{ background:"#fff", color:"#667085" }}>{r.label}</option>
          ))}
          <optgroup label="月で絞り込む（印刷・CSV用）">
            {monthRanges.map(r => (
              <option key={r.value} value={r.value} style={{ background:"#fff", color:"#667085" }}>{r.label}</option>
            ))}
          </optgroup>
        </select>
        <button onClick={() => setShowActionOnly(v => !v)}
          style={{ fontSize:"var(--fs-sm)", padding:"5px 12px", borderRadius:14, border:`1px solid ${showActionOnly ? "#B71C1C" : "#D9E1EE"}`, background: showActionOnly ? "#B71C1C" : "#fff", color: showActionOnly ? "#fff" : "#667085", cursor:"pointer", fontWeight: showActionOnly ? 700 : 400, marginLeft:6 }}>
          ⚡ 要対応のみ
        </button>
        <div style={{ display:"flex", gap:4, marginLeft:10, alignItems:"center" }}>
          <span style={{ fontSize:"var(--fs-sm)", color:"#78909C" }}>並び：</span>
          {sortBtn("date","日付")}
          {sortBtn("name","名前")}
          {sortBtn("chapter","単会")}
        </div>
        {(searchInput || filterCh !== "all" || filterSt !== "all" || dateRange !== "all" || showActionOnly) && (
          <button onClick={() => { setSearchInput(""); setSearch(""); setFilterCh("all"); setFilterSt("all"); setDateRangePersist("all"); setShowActionOnly(false); }}
            style={{ fontSize:"var(--fs-sm)", padding:"5px 12px", borderRadius:14, border:"1px solid #EF5350", background:"#FFEBEE", color:"#B71C1C", cursor:"pointer", fontWeight:700, marginLeft:6 }}>
            ✕ リセット
          </button>
        )}
      </div>

      {/* ── Card list ─────────────────────────────── */}
      <div className="sp-screen-main" style={{ display:"flex", flexDirection:"column", gap:12 }}>
        {displayList.map(sp => {
          const ch = getChapter(sp.chapterId);
          const displayDate = sp._virtualDate || sp.seminarDate;
          const displayType = sp._virtualType || sp.seminarType;
          const st = getSeminarType(displayType || "ms");
          const daysUntil = displayDate ? Math.ceil((parseDate(displayDate) - today) / 86400000) : null;
          const isPast   = daysUntil !== null && daysUntil < 0;
          const isToday  = daysUntil === 0;
          const isUrgent = daysUntil !== null && daysUntil > 0 && daysUntil <= 3;
          const isSavingThis = savingIds.has(sp.id);
          const docs = extractMaterialLinks(sp.notes);
          const extraPhotos = extractPhotoLinks(sp.notes);
          const staffMemo = extractStaffNotes(sp.notes);
          // 顔写真①が空なら、追加の顔写真の1枚目をカードに出す
          const mainPhotoUrl = sp.materialUrl || extraPhotos[0]?.url || '';
          const isPhoto = mainPhotoUrl && /\.(jpg|jpeg|png|webp)$/i.test(mainPhotoUrl.split("?")[0] || "");
          // 依頼フォームの送付は「講師タスク」画面のメール/LINE/FAXボタンで記録されるほか、
          // 確認フォーム作成画面からのメール送信でも記録される。講師が実際に回答すると解除される。
          const formSentMeta = getTaskMeta(sp.speakerChecks, 'form_sent');
          const formRecvd = isTaskDone(sp.speakerChecks, 'form_recvd');
          const formPending = !formRecvd && (sp.formRequestedAt || formSentMeta?.done);
          const formPendingAt = formSentMeta?.at || sp.formRequestedAt;
          const msNo = msNoOfRow(sp);

          return (
            <div key={sp._virtualKey} style={{ background:"#fff", borderRadius:14, border:`1px solid #E2E8F0`, borderLeft:`8px solid ${st.color}`, boxShadow: isToday ? `0 0 0 2px #EF9A9A, 0 8px 24px rgba(15,35,71,.06)` : isUrgent ? `0 0 0 2px #FFE066, 0 8px 24px rgba(15,35,71,.06)` : "0 8px 24px rgba(15,35,71,.06)", padding:"clamp(10px,2vw,16px)", opacity: isPast ? 0.68 : 1 }}>

              {sp._virtualType !== 'ms' && hasNextDayMs(sp.seminarType) && isNextDayMsOff(sp) && (
                <div style={{ display:"flex", alignItems:"center", gap:8, flexWrap:"wrap", fontSize:"clamp(11px,1.3vw,13px)", color:"#78909C", marginBottom:6 }}>
                  <span>翌朝モーニングセミナーの分は削除済み</span>
                  {onRestoreNextMs && <button onClick={() => onRestoreNextMs(sp.id)} style={{ background:"#fff", color:"#1565C0", border:"1px solid #90CAF9", borderRadius:6, padding:"2px 10px", fontSize:"clamp(11px,1.3vw,13px)", fontWeight:700, cursor:"pointer" }}>↩ 翌朝MSを戻す</button>}
                </div>
              )}
              {!sp._virtualType && sp.speakerChecks?._eveRemoved && (
                <div style={{ display:"flex", alignItems:"center", gap:8, flexWrap:"wrap", fontSize:"clamp(11px,1.3vw,13px)", color:"#78909C", marginBottom:6 }}>
                  <span>前夜の{getSeminarType(sp.speakerChecks._eveRemoved.seminarType).label}の分は削除済み</span>
                  {onRestoreEve && <button onClick={() => onRestoreEve(sp.id)} style={{ background:"#fff", color:"#1565C0", border:"1px solid #90CAF9", borderRadius:6, padding:"2px 10px", fontSize:"clamp(11px,1.3vw,13px)", fontWeight:700, cursor:"pointer" }}>↩ {getSeminarType(sp.speakerChecks._eveRemoved.seminarType).label}を戻す</button>}
                </div>
              )}
              {sp._virtualType === 'ms' && (
                <div style={{ fontSize:"clamp(10px,1.3vw,12px)", color:"#98A2B3", marginBottom:6 }}>
                  ↳ {sp.seminarType === 'kiso' ? '基礎講座' : getSeminarType(sp.seminarType).label}（{sp.seminarDate}）と同時登録
                </div>
              )}
              <div style={{ display:"flex", gap:"clamp(10px,2vw,18px)", alignItems:"center", flexWrap:"wrap" }}>

                {/* 1. 日付ブロック */}
                <div style={{ flexShrink:0, width:"clamp(84px,11vw,116px)", textAlign:"center" }}>
                  {msNo && <div style={{ fontSize:"clamp(12px,1.6vw,15px)", fontWeight:800, color:"#1565C0", marginBottom:2 }}>第{msNo}回</div>}
                  <div style={{ fontSize:"clamp(10px,1.4vw,13px)", color:"#98A2B3" }}>{displayDate || "日付未定"}</div>
                  {displayDate && <div style={{ fontSize:"clamp(20px,3.4vw,30px)", fontWeight:800, color:"#263238", lineHeight:1.15 }}>{displayDate.slice(5)}</div>}
                  <div style={{ fontSize:"clamp(11px,1.6vw,15px)", color:"#667085", marginBottom:6 }}>
                    {displayDate ? `${"日月火水木金土"[parseDate(displayDate).getDay()]}曜日` : ch.dayName}
                  </div>
                  <span style={{ display:"inline-block", fontSize:"clamp(11px,1.6vw,15px)", fontWeight:700, color:"#fff", background:ch.color, padding:"3px 10px", borderRadius:12 }}>{ch.name}</span>
                  <div style={{ marginTop:4 }}>
                    <span style={{ display:"inline-block", fontSize:"clamp(10px,1.4vw,13px)", fontWeight:700, color:"#fff", background:st.color, padding:"2px 8px", borderRadius:10 }}>{st.label}</span>
                  </div>
                  {daysUntil !== null && daysUntil >= 0 && daysUntil <= 14 && (
                    <div style={{ marginTop:4, fontSize:"clamp(10px,1.5vw,14px)", fontWeight:700, color: isToday ? "#B71C1C" : isUrgent ? "#E65100" : "#FF8F00" }}>{isToday ? "今日！" : `あと${daysUntil}日`}</div>
                  )}
                </div>

                {/* 2+3. 人物情報エリア（顔写真・名前・よみがな・所属・勤務先） */}
                <div className="person-panel" style={{ display:"flex", alignItems:"center", gap:"clamp(8px,1.5vw,14px)", flex:"3 1 280px", minWidth:0, background:"#EAF0FF", border:"1px solid transparent", borderRadius:16, padding:"clamp(8px,1.6vw,12px)" }}>
                  {/* 丸型写真 */}
                  <div style={{ flexShrink:0 }}>
                    {isKyukaiRecord(sp) ? (
                      <div style={{ width:"clamp(56px,8vw,80px)", height:"clamp(56px,8vw,80px)", background:"#ECEFF1", borderRadius:"50%", display:"flex", alignItems:"center", justifyContent:"center", border:`3px solid #CFD8DC` }}>
                        <img src={mascotSleep} alt="休会" style={{ width:"70%", height:"70%", objectFit:"contain" }} />
                      </div>
                    ) : isPhoto ? (
                      <img loading="lazy" src={mainPhotoUrl} alt={sp.speakerName}
                        style={{ width:"clamp(56px,8vw,80px)", height:"clamp(56px,8vw,80px)", objectFit:"cover", borderRadius:"50%", border:`3px solid #2563EB`, cursor:"pointer", display:"block" }}
                        onClick={() => setFileModal({ url:mainPhotoUrl, name:sp.materialName, speaker:sp })}
                        onError={e => { e.currentTarget.style.display="none"; }} />
                    ) : (
                      <div style={{ width:"clamp(56px,8vw,80px)", height:"clamp(56px,8vw,80px)", background:"#DDEAFF", borderRadius:"50%", display:"flex", alignItems:"center", justifyContent:"center", fontSize:"clamp(24px,4vw,36px)", color:"#2563EB", border:`3px solid #B3C2FF` }}>♟</div>
                    )}
                  </div>

                  {/* 名前・所属 */}
                  <div style={{ flex:"1 1 auto", minWidth:0 }}>
                    <div style={{ display:"flex", alignItems:"center", gap:8, flexWrap:"wrap", marginBottom:3 }}>
                      <span style={{ fontSize:"clamp(18px,3vw,26px)", fontWeight:700, color:"#061B44", lineHeight:1.2 }}>{sp.speakerName || "（名前未入力）"}</span>
                      {speakerAppearance[sp.id] === 1 && <span style={{ fontSize:"clamp(11px,1.5vw,14px)", background:"#E8FFF8", color:"#16813A", padding:"2px 8px", borderRadius:10, fontWeight:700 }}>初回</span>}
                      {speakerAppearance[sp.id] > 1 && <span style={{ fontSize:"clamp(11px,1.5vw,14px)", background:"#E4ECFF", color:"#174A9C", padding:"2px 8px", borderRadius:10, fontWeight:700 }}>{speakerAppearance[sp.id]}回目</span>}
                      {formPending && (
                        <span title={`${formSentMeta?.by ? `${formSentMeta.by}が` : ''}${formSentMeta?.method ? METHOD_LABELS[formSentMeta.method] : 'メール'}で送付${formPendingAt ? `（${new Date(formPendingAt).toLocaleString('ja-JP')}）` : ''}`}
                          style={{ fontSize:"clamp(11px,1.5vw,14px)", background:"#FFF8E1", color:"#FF8F00", padding:"2px 8px", borderRadius:10, fontWeight:700, whiteSpace:"nowrap" }}>
                          📝 フォーム入力依頼中{formSentMeta?.method && `（${METHOD_LABELS[formSentMeta.method]}）`} {formPendingAt && formatDateTime(formPendingAt)}
                        </span>
                      )}
                      {formPending && (
                        <button type="button" title="FAX・電話などで回答を受け取ったときに押すと、「フォーム入力依頼中」の表示が消えます"
                          onClick={async () => { const ok = await updateSpeaker(sp.id, { speakerChecks: { ...(sp.speakerChecks || {}), form_recvd: { done: true, at: new Date().toISOString(), method: 'manual' } } }); if (ok) showToast("回答受領にしました ✓"); }}
                          style={{ fontSize:"clamp(11px,1.5vw,14px)", background:"#fff", color:"#2E7D32", border:"1px solid #A5D6A7", padding:"2px 8px", borderRadius:10, fontWeight:700, whiteSpace:"nowrap", cursor:"pointer" }}>
                          ✓ 回答を受け取った
                        </button>
                      )}
                    </div>
                    {sp.speakerKana && <div style={{ fontSize:"clamp(12px,1.7vw,16px)", color:"#667085", marginBottom:3 }}>{sp.speakerKana}</div>}
                    {(sp.speakerUnit || sp.role) && (
                      <div style={{ fontSize:"clamp(13px,1.9vw,18px)", color:"#101828" }}>
                        {sp.speakerUnit}{sp.role && <span style={{ color:"#7A4DFF", marginLeft:6 }}>{sp.role}</span>}
                      </div>
                    )}
                    {(sp.company || sp.companyRole) && (
                      <div style={{ fontSize:"clamp(13px,1.9vw,18px)", color:"#667085" }}>
                        {sp.company}{sp.companyRole && <span style={{ marginLeft:6 }}>{sp.companyRole}</span>}
                      </div>
                    )}
                  </div>
                </div>

                {/* 4. テーマ */}
                <div style={{ flex:"1 1 150px", minWidth:0 }}>
                  <div style={{ fontSize:"clamp(11px,1.5vw,14px)", color:"#98A2B3", fontWeight:600, marginBottom:2 }}>テーマ</div>
                  {(() => {
                    const displayTopic = titleFor(sp);
                    const isKisoEve = sp.seminarType === 'kiso' && sp._virtualType !== 'ms';
                    // 基礎講座の前夜は第◯講が確認書のタイトル。講師が入れた講話タイトルが別にあれば下に添える
                    const kisoSub = isKisoEve && sp.kisoNumber && sp.topic && normalizeName(sp.topic) !== normalizeName(kisoTextOf(sp)) ? sp.topic : '';
                    return (
                      <>
                        <div style={{ fontSize:"clamp(14px,2vw,20px)", color:"#263238", fontWeight:700 }}>{displayTopic ? `「${displayTopic}」` : <span style={{ color:"#B0BEC5", fontWeight:400 }}>未定</span>}</div>
                        {kisoSub && <div style={{ fontSize:"clamp(12px,1.6vw,15px)", color:"#667085", marginTop:2 }}>「{kisoSub}」</div>}
                        {isKisoEve && !sp.kisoNumber && <div style={{ fontSize:"clamp(11px,1.4vw,13px)", color:"#E65100", fontWeight:700, marginTop:2 }}>⚠ 第◯講が未選択です</div>}
                      </>
                    );
                  })()}
                </div>

                {/* 5. ステータス＋資料 */}
                <div style={{ flexShrink:0, display:"flex", flexDirection:"column", alignItems:"center", gap:7, minWidth:96 }}>
                  {isSavingThis ? (
                    <span style={{ fontSize:"clamp(16px,2.5vw,24px)", color:"#78909C", animation:"spin 1s linear infinite", display:"inline-block" }}>⟳</span>
                  ) : (
                    <select style={{ ...SEL, fontSize:"clamp(12px,1.8vw,16px)", color:STATUS[sp.status]?.color ?? "#98A2B3", fontWeight:700, padding:"5px 8px", textAlign:"center" }} value={sp.status} onChange={e => handleStatusChange(sp.id, e.target.value)}>
                      {Object.entries(STATUS).map(([k,v]) => <option key={k} value={k}>{v.label}</option>)}
                    </select>
                  )}
                  {isPast && sp.status === "confirmed" && (
                    <button onClick={() => handleStatusChange(sp.id, "completed")}
                      style={{ fontSize:"clamp(10px,1.5vw,14px)", fontWeight:700, background:"#F1F5F9", color:"#667085", border:"1px solid #D9E1EE", borderRadius:6, padding:"3px 10px", cursor:"pointer" }}>
                      → 終了
                    </button>
                  )}
                  <div style={{ display:"flex", gap:10, alignItems:"flex-start" }}>
                    {sp.materialUrl && (
                      <button onClick={() => setFileModal({ url:sp.materialUrl, name:sp.materialName, speaker:sp })} title="顔写真①"
                        style={{ display:"flex", flexDirection:"column", alignItems:"center", gap:1, fontSize:"clamp(10px,1.4vw,13px)", color:"#1565C0", background:"none", border:"none", cursor:"pointer", fontWeight:600 }}>
                        <span style={{ fontSize:"clamp(18px,2.6vw,24px)" }}>📷</span>顔写真①
                      </button>
                    )}
                    {extraPhotos.map(p => (
                      <button key={p.label} onClick={() => setFileModal({ url:p.url, name:p.label, speaker:sp })} title={p.label}
                        style={{ display:"flex", flexDirection:"column", alignItems:"center", gap:1, fontSize:"clamp(10px,1.4vw,13px)", color:"#1565C0", background:"none", border:"none", cursor:"pointer", fontWeight:600 }}>
                        <span style={{ fontSize:"clamp(18px,2.6vw,24px)" }}>📷</span>{p.label.replace('顔写真0', '顔写真')}
                      </button>
                    ))}
                    {docs.map(d => (
                      <button key={d.label} onClick={() => setFileModal({ url:d.url, name:d.label, speaker:sp })} title={d.label}
                        style={{ display:"flex", flexDirection:"column", alignItems:"center", gap:1, fontSize:"clamp(10px,1.4vw,13px)", color:"#E65100", background:"none", border:"none", cursor:"pointer", fontWeight:600 }}>
                        <span style={{ fontSize:"clamp(18px,2.6vw,24px)" }}>📄</span>{d.label}
                      </button>
                    ))}
                    {!sp.materialUrl && extraPhotos.length === 0 && docs.length === 0 && (
                      <span style={{ fontSize:"clamp(10px,1.4vw,13px)", color:"#B0BEC5" }}>📭 未受信</span>
                    )}
                  </div>
                </div>

                {/* 6. アクション：メール / LINE */}
                <div style={{ flexShrink:0, display:"flex", flexDirection:"column", gap:6 }}>
                  {(() => { const sm = getSmartMail(sp, today); return (
                  <button onClick={() => onEmail({ speaker: sp, defaultType: sm.type })}
                    style={{ fontSize:"var(--fs-xs)", background:sm.bg, color:"#fff", border:"none", borderRadius:6, padding:"5px 12px", cursor:"pointer", fontWeight:700, whiteSpace:"nowrap" }}>
                    {sm.label}
                  </button>
                  ); })()}
                  {sp.lineNotified ? (
                    <button onClick={async () => { const ok = await updateSpeaker(sp.id,{lineNotified:false}); if(ok)showToast("LINE未送信に戻しました"); }}
                      style={{ fontSize:"var(--fs-xs)", background:"#E8F5E9", color:"#06A848", border:"1px solid #A5D6A7", borderRadius:6, padding:"5px 12px", cursor:"pointer", fontWeight:700, whiteSpace:"nowrap" }}
                      title="送信済 → 戻す">✓ LINE</button>
                  ) : (
                    <button onClick={() => onLine(sp)}
                      style={{ fontSize:"var(--fs-xs)", background:"#06C755", color:"#fff", border:"none", borderRadius:6, padding:"5px 12px", cursor:"pointer", fontWeight:700, whiteSpace:"nowrap" }}>
                      LINE
                    </button>
                  )}
                  <button onClick={() => onDoc(sp)}
                    style={{ fontSize:"clamp(12px,1.7vw,15px)", background:"#061B44", color:"#fff", border:"1px solid #061B44", borderRadius:8, padding:"6px 14px", cursor:"pointer", fontWeight:700, lineHeight:1, whiteSpace:"nowrap" }}
                    title="講師依頼確認書" aria-label="確認書">≡ 確認書</button>
                  {onTasks && (
                    <button onClick={() => onTasks(sp)}
                      style={{ fontSize:"clamp(12px,1.7vw,15px)", background:"#2E7D32", color:"#fff", border:"1px solid #2E7D32", borderRadius:8, padding:"6px 14px", cursor:"pointer", fontWeight:700, lineHeight:1, whiteSpace:"nowrap" }}
                      title="講師タスク" aria-label="講師タスク">☑ タスク</button>
                  )}
                  <button onClick={() => setExpandedId(expandedId === sp.id ? null : sp.id)}
                    style={{ fontSize:"clamp(12px,1.7vw,15px)", background:"#F5F5F5", color:"#667085", border:"1px solid #E0E0E0", borderRadius:8, padding:"6px 14px", cursor:"pointer", fontWeight:700, lineHeight:1, whiteSpace:"nowrap" }}
                    title="その他の操作" aria-label="その他の操作">その他 {expandedId === sp.id ? "▲" : "▼"}</button>
                </div>

                {/* 7. 編集 / 削除 */}
                <div style={{ flexShrink:0, display:"flex", flexDirection:"column", gap:8, borderLeft:"1px solid #F1F5F9", paddingLeft:"clamp(8px,1.5vw,14px)" }}>
                  <button onClick={() => onEdit(sp)} title="編集" aria-label={`${sp.speakerName}を編集`}
                    style={{ background:"#1565C0", color:"#fff", border:"none", borderRadius:8, cursor:"pointer", fontSize:"clamp(11px,1.6vw,14px)", fontWeight:700, display:"flex", alignItems:"center", justifyContent:"center", gap:4, padding:"8px 14px", whiteSpace:"nowrap" }}>
                    ✎ 編集
                  </button>
                  <button onClick={() => (sp._virtualType === 'ms' && onDeleteNextMs ? onDeleteNextMs(sp.id) : onDelete(sp.id))} title={sp._virtualType === 'ms' ? "翌朝MSの分だけ削除" : "削除"} aria-label={sp._virtualType === 'ms' ? `${sp.speakerName}の翌朝MSを削除` : `${sp.speakerName}を削除`}
                    style={{ background:"#FFEBEE", color:"#B71C1C", border:"1px solid #FFCDD2", borderRadius:8, cursor:"pointer", fontSize:"clamp(11px,1.6vw,14px)", fontWeight:700, display:"flex", alignItems:"center", justifyContent:"center", gap:4, padding:"8px 14px", whiteSpace:"nowrap" }}>
                    🗑 削除
                  </button>
                </div>
              </div>

              {/* 補助操作（⋯で展開） */}
              {expandedId === sp.id && (
                <div style={{ display:"flex", gap:8, flexWrap:"wrap", alignItems:"center", marginTop:12, paddingTop:12, borderTop:`1px solid ${isToday ? "#FFCDD2" : "#F0F4F8"}` }}>
                  {onFormUrl && (
                    <button onClick={() => onFormUrl(sp)}
                      style={{ fontSize:"var(--fs-xs)", background:"#EDE7F6", color:"#4527A0", border:"1px solid #B39DDB", borderRadius:6, padding:"5px 12px", cursor:"pointer", fontWeight:700 }}
                      title="講師依頼確認フォームのURLを作成・送付">📝 フォーム送付</button>
                  )}
                  {sp.calendarAdded ? (
                    <button onClick={async () => { const ok = await updateSpeaker(sp.id,{calendarAdded:false}); if(ok)showToast("未転記に戻しました"); }}
                      style={{ fontSize:"var(--fs-xs)", color:"#2E7D32", background:"#E8F5E9", border:"1px solid #A5D6A7", borderRadius:6, padding:"5px 12px", cursor:"pointer" }} title="転記済 → 戻す">✓📅 転記済</button>
                  ) : (
                    <button onClick={async () => { const ok = await updateSpeaker(sp.id,{calendarAdded:true}); if(ok)showToast("転記済にしました 📅"); }}
                      style={{ fontSize:"var(--fs-xs)", background:"#F3F4F6", color:"#667085", border:"1px solid #D1D5DB", borderRadius:6, padding:"5px 12px", cursor:"pointer" }} title="カレンダー転記済にする">📅 カレンダー</button>
                  )}
                  <button onClick={() => { const t = extractStaffNotes(sp.notes || ""); notesRef.current = t; setNotesText(t); setNotesModal(sp); }}
                    style={{ fontSize:"var(--fs-xs)", background: staffMemo ? "#F3E5F5" : "#F1F5F9", color: staffMemo ? "#7B1FA2" : "#98A2B3", border:"none", borderRadius:6, padding:"5px 12px", cursor:"pointer" }}
                    title={staffMemo ? `メモ: ${staffMemo.slice(0,60)}` : "メモを追加"}>{staffMemo ? "📝 メモ有" : "📝 メモ"}</button>
                  {sp.postNotes && (
                    <button onClick={() => onEdit(sp)} style={{ fontSize:"var(--fs-xs)", color:"#2E7D32", background:"#E8F5E9", border:"none", borderRadius:6, padding:"5px 12px", cursor:"pointer" }} title={`講話後メモ: ${sp.postNotes}`}>✓ 後記</button>
                  )}
                  {onDuplicate && (
                    <button onClick={() => onDuplicate(sp)} style={{ fontSize:"var(--fs-xs)", background:"#E8F5E9", color:"#1B5E20", border:"none", borderRadius:6, padding:"5px 12px", cursor:"pointer" }}>複製</button>
                  )}
                  {onMerge && (
                    <button onClick={() => onMerge(sp)} title="同じ講師名・単会の別レコードと見比べて1件に統合する"
                      style={{ fontSize:"var(--fs-xs)", background:"#E3F2FD", color:"#0D47A1", border:"none", borderRadius:6, padding:"5px 12px", cursor:"pointer" }}>🔗 統合</button>
                  )}
                  {(sp.phone || sp.email) && (
                    <button onClick={() => { const lines = [sp.speakerName, sp.phone && `TEL: ${sp.phone}`, sp.email && `Mail: ${sp.email}`].filter(Boolean); navigator.clipboard?.writeText(lines.join("\n")).catch(() => {}); showToast("連絡先をコピーしました 📋"); }}
                      style={{ fontSize:"var(--fs-xs)", background:"#E3F2FD", color:"#1565C0", border:"none", borderRadius:6, padding:"5px 12px", cursor:"pointer" }} title="連絡先をコピー">📋 連絡先</button>
                  )}
                </div>
              )}
            </div>
          );
        })}

        {filtered.length === 0 && (
          <div style={{ textAlign:"center", padding:"40px 20px", background:"#fff", borderRadius:12, border:"1px solid #E8ECF0" }}>
            <div style={{ color:"#98A2B3", fontSize:"clamp(16px,2.8vw,26px)", marginBottom:14 }}>
              {search || filterCh !== "all" || filterSt !== "all" || dateRange !== "all" ? "条件に一致する講師がいません" : "講師データがありません"}
            </div>
            {(searchInput || filterCh !== "all" || filterSt !== "all" || dateRange !== "all") && (
              <button style={{ ...BC }}
                onClick={() => { setSearchInput(""); setSearch(""); setFilterCh("all"); setFilterSt("all"); setDateRangePersist("all"); }}>
                フィルターをリセット
              </button>
            )}
          </div>
        )}
      </div>

      {/* ── Status/chapter summary ─────────────────────────────── */}
      <div className="no-print" style={{ marginTop:14, display:"flex", gap:8, flexWrap:"wrap", alignItems:"center" }}>
        <span style={{ fontSize:"clamp(13px,2.2vw,20px)", color:"#98A2B3", fontWeight:600 }}>ステータス：</span>
        {Object.entries(STATUS).map(([k, v]) => {
          const count = speakers.filter(sp => sp.status === k).length;
          if (count === 0) return null;
          return <span key={k} style={{ fontSize:"clamp(14px,2.4vw,22px)", padding:"5px 14px", borderRadius:14, fontWeight:600, color: v.color, background: v.bg, border:`1px solid ${v.color}33` }}>{v.label} {count}件</span>;
        })}
      </div>
      <div className="no-print" style={{ marginTop:8, display:"flex", gap:8, flexWrap:"wrap", alignItems:"center" }}>
        <span style={{ fontSize:"clamp(13px,2.2vw,20px)", color:"#98A2B3", fontWeight:600 }}>単会別：</span>
        {CHAPTERS.map(ch => {
          const count = speakers.filter(sp => sp.chapterId === ch.id && sp.status !== "cancelled").length;
          if (count === 0) return null;
          return <span key={ch.id} style={{ fontSize:"clamp(14px,2.4vw,22px)", padding:"5px 14px", borderRadius:14, fontWeight:600, color: ch.color, background: ch.light, border:`1px solid ${ch.color}33` }}>{ch.name} {count}件</span>;
        })}
      </div>

      {/* ── Print-only table ─────────────────────────────── */}
      <div className="sp-print-only">
        <div style={{ marginBottom:10, borderBottom:"2px solid #061B44", paddingBottom:8 }}>
          <div style={{ fontSize:"clamp(16px,2.4vw,20px)", fontWeight:700, color:"#061B44" }}>倫理法人会 南部地区 講師一覧</div>
          <div style={{ fontSize:"clamp(12px,1.4vw,14px)", color:"#667085", marginTop:3 }}>
            出力日: {new Date().toLocaleDateString('ja-JP', { year:'numeric', month:'long', day:'numeric' })}
            {filterCh !== "all" && `　単会: ${CHAPTERS.find(c=>c.id===filterCh)?.name}`}
            {filterSt !== "all" && `　ステータス: ${STATUS[filterSt]?.label}`}
            {search && `　検索: ${search}`}
            　{filtered.length}件
          </div>
        </div>
        <table style={{ width:"100%", borderCollapse:"collapse", fontSize:"clamp(12px,1.4vw,14px)" }}>
          <thead>
            <tr style={{ background:"#F1F5F9" }}>
              {["開催日","単会","講師名","所属法人会・役職／勤務先","テーマ","ステータス","資料","前泊","メモ"].map(h => (
                <th key={h} style={{ padding:"5px 7px", textAlign:"left", borderBottom:"2px solid #98A2B3", fontWeight:700, color:"#37474F" }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.map((sp, i) => {
              const ch = getChapter(sp.chapterId);
              return (
                <tr key={sp.id} style={{ background: i % 2 === 0 ? "#fff" : "#FAFAFA" }}>
                  <td style={{ padding:"5px 7px", borderBottom:"1px solid #F1F5F9", whiteSpace:"nowrap" }}>
                    {sp.seminarDate}
                    {(() => {
                      // MSの行は当日の回数、基礎講座などは翌朝MSの回数を出す
                      const no = msNoOf(sp.chapterId, sp.seminarType, sp.seminarDate);
                      if (no) return <div>第{no}回</div>;
                      const nextNo = rowHasNextDayMs(sp) && sp.seminarDate ? msNoOf(sp.chapterId, 'ms', nextDateStr(sp.seminarDate)) : null;
                      return nextNo ? <div>翌朝MS 第{nextNo}回</div> : null;
                    })()}
                  </td>
                  <td style={{ padding:"5px 7px", borderBottom:"1px solid #F1F5F9", fontWeight:700, color: ch.color }}>{ch.name}</td>
                  <td style={{ padding:"5px 7px", borderBottom:"1px solid #F1F5F9", fontWeight:600 }}>{sp.speakerName}</td>
                  <td style={{ padding:"5px 7px", borderBottom:"1px solid #F1F5F9", fontSize:"clamp(12px,1.4vw,14px)" }}>
                    {[sp.speakerUnit, sp.role].filter(Boolean).join("　")}
                    {(sp.company || sp.companyRole) && <div style={{ color:"#78909C" }}>{[sp.company, sp.companyRole].filter(Boolean).join("　")}</div>}
                  </td>
                  <td style={{ padding:"5px 7px", borderBottom:"1px solid #F1F5F9" }}>{titleFor(sp) ? `「${titleFor(sp)}」` : ""}{hasSeparateMsTitle(sp) && <div>翌朝MS「{sp.msTopic}」</div>}</td>
                  <td style={{ padding:"5px 7px", borderBottom:"1px solid #F1F5F9" }}>{STATUS[sp.status]?.label || sp.status}</td>
                  <td style={{ padding:"5px 7px", borderBottom:"1px solid #F1F5F9" }}>{[sp.materialUrl && "写真", extractMaterialLinks(sp.notes).length && "資料"].filter(Boolean).join("・") || "未受領"}</td>
                  <td style={{ padding:"5px 7px", borderBottom:"1px solid #F1F5F9" }}>{sp.lodging || "不要"}</td>
                  <td style={{ padding:"5px 7px", borderBottom:"1px solid #F1F5F9", maxWidth:120, fontSize:"clamp(12px,1.4vw,14px)" }}>{extractStaffNotes(sp.notes)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div style={{ marginTop:10, fontSize:"clamp(12px,1.4vw,14px)", color:"#98A2B3", textAlign:"right" }}>倫理法人会 南部地区合同事務局</div>
      </div>

      {/* ── Notes modal ─────────────────────────────── */}
      {notesModal && (
        <div style={OV} role="presentation" onClick={() => setNotesModal(null)}>
          <div role="dialog" aria-modal="true" aria-label="メモを編集" style={{ ...MOD, maxWidth:560 }} onClick={e => e.stopPropagation()}
            onKeyDown={async e => {
              if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                e.preventDefault();
                const structured = extractStructuredNotes(notesModal.notes || "");
                const merged = [structured, notesText].filter(Boolean).join('\n\n');
                const ok = await updateSpeaker(notesModal.id, { notes: merged });
                if (ok) { showToast("メモを保存しました ✓"); setNotesModal(null); }
              }
            }}>
            <div style={{ ...MH, fontSize:"clamp(18px,3vw,28px)" }}>📝 スタッフメモ — {notesModal.speakerName} 様</div>
            <textarea
              autoFocus
              rows={5}
              value={notesText}
              onChange={e => { setNotesText(e.target.value); notesRef.current = e.target.value; }}
              style={{ width:"100%", border:"1px solid #D9E1EE", borderRadius:6, padding:"8px", fontSize:"var(--fs-sm)", fontFamily:"inherit", resize:"vertical", marginTop:8, boxSizing:"border-box" }}
              placeholder="自由メモ（内部のみ表示）"
            />
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginTop:6, marginBottom:10 }}>
              <span style={{ fontSize:"clamp(13px,2.2vw,20px)", color:"#98A2B3" }}>{notesText.length}文字　Ctrl+Enterで保存</span>
            </div>
            <div style={{ display:"flex", gap:8, justifyContent:"flex-end" }}>
              <button style={{ ...BC }} onClick={() => setNotesModal(null)}>キャンセル</button>
              <button style={{ ...BC, color:"#B71C1C", borderColor:"#EF9A9A" }} onClick={async () => {
                const structured = extractStructuredNotes(notesModal.notes || "");
                const ok = await updateSpeaker(notesModal.id, { notes: structured || "" });
                if (ok) { showToast("メモを削除しました"); setNotesModal(null); }
              }}>削除</button>
              <button style={{ ...BP }} onClick={async () => {
                const structured = extractStructuredNotes(notesModal.notes || "");
                const merged = [structured, notesText].filter(Boolean).join('\n\n');
                const ok = await updateSpeaker(notesModal.id, { notes: merged });
                if (ok) { showToast("メモを保存しました ✓"); setNotesModal(null); }
              }}>保存</button>
            </div>
          </div>
        </div>
      )}

      {fileModal && (
        <FileViewModal
          url={fileModal.url}
          name={fileModal.name}
          speaker={fileModal.speaker}
          chapterEmail={chapterSettings?.[fileModal.speaker?.chapterId]?.chapterEmail || ''}
          onClose={() => setFileModal(null)}
        />
      )}
    </div>
  );
});
