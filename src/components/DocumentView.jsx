import React, { useState, useEffect, useMemo, memo, useCallback } from 'react';
import { JIMU, KISO_CHAPTER_TITLES } from '../constants';
import { getChapter, getSeminarType, formatDate, extractStaffNotes, toDateStr, parseDate, rowHasNextDayMs, msNumberOf, makeMsNumberer, nextDateStr } from '../utils';

const weekdayOf = dateStr => dateStr ? `${"日月火水木金土"[parseDate(dateStr).getDay()]}曜日` : "";
import { BP, BC, SEL, OV } from '../styles';

// 合同事務局アカウント自身から確実に送信するGASウェブアプリ（未設定ならPDFダウンロード＋手動添付にフォールバック）
const MAIL_SEND_URL   = import.meta.env.VITE_MAIL_SEND_URL || '';
const MAIL_SEND_TOKEN = import.meta.env.VITE_MAIL_SEND_TOKEN || '';

/** PDF ファイル名生成: 日付_単会名_講師名_講師依頼確認書.pdf */
export function makePdfFilename(sp, suffix = '') {
  const date  = (sp.seminarDate || "").replace(/-/g, "") || String(Date.now());
  const unit  = (getChapter(sp.chapterId).name || "単会").replace(/[/\\:*?"<>|]/g, "_");
  const name  = (sp.speakerName || "講師").replace(/[/\\:*?"<>|]/g, "_");
  return `${date}_${unit}_${name}_講師依頼確認書${suffix}.pdf`;
}

// ページ区切りで表の行や見出しが途中で切れないよう、セクション（見出し＋表）と行は分割を避ける。
// 上下に余白を付けて、改ページ後も内容が用紙の端に張り付かないようにする。
const PDF_OPTS = {
  margin: [8, 0, 8, 0],
  pagebreak: { mode: ['css', 'legacy'], avoid: ['.doc-section', 'tr', '.doc-footer'] },
  image: { type: "jpeg", quality: 0.95 },
  html2canvas: { scale: 2, useCORS: true, backgroundColor: "#ffffff" },
  jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
};

/** html2pdf で確認書を直接ダウンロード（従来どおり手元に保存したい場合用） */
async function downloadPdf(elementId, filename) {
  const el = document.getElementById(elementId);
  if (!el) return;
  const { default: html2pdf } = await import('html2pdf.js');
  await html2pdf().set({ ...PDF_OPTS, filename }).from(el).save();
}

/** html2pdf で確認書PDFをbase64化（ダウンロードはせず、メール添付用データとして取得） */
async function generatePdfBase64(elementId) {
  return elementToPdfBase64(document.getElementById(elementId));
}

export async function elementToPdfBase64(el) {
  if (!el) return null;
  const { default: html2pdf } = await import('html2pdf.js');
  const dataUri = await html2pdf().set(PDF_OPTS).from(el).output('datauristring');
  return dataUri.split(',')[1] || null;
}

function DocSection({ title, color, children }) {
  const c = color || "#061B44";
  return (
    <div className="doc-section" style={{ marginBottom:14 }}>
      <div style={{ fontSize:"11pt", fontWeight:700, color:c, marginBottom:4, letterSpacing:"0.05em" }}>{title}</div>
      <table style={{ width:"100%", borderCollapse:"collapse", tableLayout:"fixed" }}>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function DocRow({ label, value, color }) {
  const c = color || "#061B44";
  return (
    <tr>
      <th style={{ width:120, padding:"6px 10px", background:"#F5F6FA", border:"1px solid #D0D7E2", fontSize:"10.5pt", fontWeight:700, color:c, textAlign:"left", verticalAlign:"middle", whiteSpace:"nowrap" }}>{label}</th>
      <td style={{ padding:"6px 10px", border:"1px solid #D0D7E2", fontSize:"10.5pt", color:"#263238", background:"#fff", wordBreak:"break-all" }}>{value}</td>
    </tr>
  );
}

function Cb({ on, label }) {
  return (
    <span style={{ marginRight:10, whiteSpace:"nowrap", fontSize:"10.5pt" }}>
      <span style={{ fontSize:"12pt", verticalAlign:"middle", lineHeight:1 }}>{on ? "■" : "□"}</span>
      {" "}<span style={{ verticalAlign:"middle" }}>{label}</span>
    </span>
  );
}

export default memo(function DocumentView({ speakers, docSpeaker, setDocSpeaker, today, chapterSettings, showToast, allSpeakers }) {
  const [sel, setSel] = useState(docSpeaker?.id || "");
  // 基礎講座・経営者の集いは前夜分／翌朝MS分の2枚の確認書を持つため、どちらを表示するかのタブ。
  // 講師管理画面の「MS」カードから開いた場合はMS側を初期表示にする。
  const [docTab, setDocTab] = useState(docSpeaker?._virtualType === 'ms' ? 'ms' : 'main');
  const [sendingDoc, setSendingDoc] = useState(false);
  const [pdfMailConfirm, setPdfMailConfirm] = useState(null); // { to, subject, body } | null
  useEffect(() => {
    if (!docSpeaker?.id) return;
    setSel(docSpeaker.id);
    setDocTab(docSpeaker._virtualType === 'ms' ? 'ms' : 'main');
  }, [docSpeaker?.id, docSpeaker?._virtualType]);

  const [recentIds, setRecentIds] = useState(() => {
    try { return JSON.parse(localStorage.getItem('doc_recent') || '[]'); } catch { return []; }
  });
  useEffect(() => {
    if (!sel) return;
    setRecentIds(prev => {
      const next = [sel, ...prev.filter(id => id !== sel)].slice(0, 5);
      try { localStorage.setItem('doc_recent', JSON.stringify(next)); } catch {}
      return next;
    });
  }, [sel]);
  const recentSpeakers = useMemo(() =>
    recentIds.map(id => speakers.find(x => x.id === id)).filter(Boolean),
    [recentIds, speakers]
  );
  // 一覧（講師を選ぶプルダウン）に「第◯回」を出すため
  const msNoOf = useMemo(() => makeMsNumberer(chapterSettings, allSpeakers || speakers), [chapterSettings, allSpeakers, speakers]);
  const sortedSpeakers = useMemo(
    () => [...speakers].sort((a, b) => new Date(a.seminarDate) - new Date(b.seminarDate)),
    [speakers]
  );
  const sp = useMemo(() => speakers.find(x => x.id === sel), [speakers, sel]);
  const ch = useMemo(() => sp ? getChapter(sp.chapterId) : null, [sp]);
  // 印刷/PDF操作は「今表示中」の1枚だけを対象にする（2枚とも欲しい場合は🖨印刷でタブを切り替えて2回）
  const activeDocId = docTab === 'ms' ? 'print-doc-ms' : 'print-doc';
  const chSettings = useMemo(() =>
    (sp && chapterSettings) ? (chapterSettings[sp.chapterId] || {}) : {},
    [sp, chapterSettings]
  );

  const parsedNotes = useMemo(() => {
    if (!sp?.notes) return {};
    // 旧データに紛れ込んでいる literal "\n" 文字列を実改行に正規化
    const notes = String(sp.notes).replace(/\\n/g, '\n');
    const result = {};
    const summaryMatch = notes.match(/【内容要約】\n([\s\S]*?)(?=\n【|$)/);
    if (summaryMatch) result['内容要約'] = summaryMatch[1].trim();
    const msSummaryMatch = notes.match(/【MS内容要約】\n([\s\S]*?)(?=\n【|$)/);
    if (msSummaryMatch) result['MS内容要約'] = msSummaryMatch[1].trim();
    const tagLine = /【([^】]+)】([^\n【]*)/g;
    let m;
    while ((m = tagLine.exec(notes)) !== null) {
      if (m[1] !== '内容要約' && m[1] !== 'MS内容要約') result[m[1]] = m[2].trim();
    }
    return result;
  }, [sp?.notes]);

  useEffect(() => {
    const onKey = e => {
      if (["INPUT","SELECT","TEXTAREA"].includes(document.activeElement?.tagName)) return;
      const idx = sortedSpeakers.findIndex(x => x.id === sel);
      if (e.key === "ArrowLeft" && idx > 0) {
        const prev = sortedSpeakers[idx - 1]; setSel(prev.id); setDocSpeaker(prev);
      }
      if (e.key === "ArrowRight" && idx < sortedSpeakers.length - 1) {
        const next = sortedSpeakers[idx + 1]; setSel(next.id); setDocSpeaker(next);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sel, sortedSpeakers, setDocSpeaker]);

  const doSendPdf = useCallback(async () => {
    if (!pdfMailConfirm || !sp) return;
    setSendingDoc(true);
    try {
      // 基礎講座・経営者の集い・倫理経営講演会は前夜分とMS分の2枚を添付する
      // （表示中でない側はdisplay:noneでPDF化できないため、タブを切り替えて順に生成し、最後に元へ戻す）
      const twoDocs = rowHasNextDayMs(sp);
      const gen = async (tab) => {
        setDocTab(tab);
        await new Promise(r => setTimeout(r, 200));
        return generatePdfBase64(tab === 'ms' ? 'print-doc-ms' : 'print-doc');
      };
      const attachments = [];
      if (twoDocs) {
        const mainB64 = await gen('main');
        const msB64 = await gen('ms');
        setDocTab(docTab);
        if (!mainB64 || !msB64) throw new Error('PDFの作成に失敗しました');
        attachments.push({ base64: mainB64, filename: makePdfFilename(sp, '_前夜'), mimeType: 'application/pdf' });
        attachments.push({ base64: msB64, filename: makePdfFilename(sp, '_MS'), mimeType: 'application/pdf' });
      } else {
        const base64 = await generatePdfBase64(activeDocId);
        if (!base64) throw new Error('PDFの作成に失敗しました');
        attachments.push({ base64, filename: makePdfFilename(sp), mimeType: 'application/pdf' });
      }
      const res = await fetch(MAIL_SEND_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          token: MAIL_SEND_TOKEN, to: pdfMailConfirm.to, cc: pdfMailConfirm.cc,
          subject: pdfMailConfirm.subject, body: pdfMailConfirm.body, attachments,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!data?.ok) throw new Error(data?.error || `HTTP ${res.status}`);
      showToast?.('合同事務局からPDF添付で送信しました ✓');
      setPdfMailConfirm(null);
    } catch (e) {
      showToast?.('⚠ 送信に失敗しました: ' + (e.message || ''));
    } finally {
      setSendingDoc(false);
    }
  }, [pdfMailConfirm, sp, showToast, activeDocId, docTab]);

  return (
    <div>
      <div className="no-print" style={{ display:"flex", alignItems:"center", gap:12, marginBottom:14, flexWrap:"wrap" }}>
        <div style={{ fontSize:"clamp(16px,2.4vw,20px)", fontWeight:700, color:"#061B44" }}>講師依頼確認書</div>
        <select style={{ ...SEL, minWidth:260 }} value={sel} onChange={e => { setSel(e.target.value); setDocSpeaker(speakers.find(x => x.id === e.target.value) || null); }}>
          <option value="">── 講師を選択 ──</option>
          {sortedSpeakers.map(sp => {
            const ch = getChapter(sp.chapterId);
            // MSの行は当日の回数、基礎講座などは翌朝MSの回数を添える
            const no = msNoOf(sp.chapterId, sp.seminarType, sp.seminarDate);
            const nextNo = !no && rowHasNextDayMs(sp) && sp.seminarDate ? msNoOf(sp.chapterId, 'ms', nextDateStr(sp.seminarDate)) : null;
            const noText = no ? ` | 第${no}回` : nextNo ? ` | 翌朝MS 第${nextNo}回` : '';
            return <option key={sp.id} value={sp.id}>{sp.seminarDate} | {ch.name} | {sp.speakerName}{noText}</option>;
          })}
        </select>
        {recentSpeakers.length > 0 && (
          <div style={{ display:"flex", gap:5, alignItems:"center", flexWrap:"wrap", marginLeft:4 }}>
            <span style={{ fontSize:"clamp(12px,1.4vw,14px)", color:"#98A2B3", fontWeight:600, whiteSpace:"nowrap" }}>最近：</span>
            {recentSpeakers.filter(r => r.id !== sel).slice(0,4).map(r => {
              const rc = getChapter(r.chapterId);
              return (
                <button key={r.id} onClick={() => { setSel(r.id); setDocSpeaker(r); }}
                  style={{ fontSize:"clamp(12px,1.4vw,14px)", background: rc.light, color: rc.color, border:`1px solid ${rc.accent}`, borderRadius:10, padding:"2px 9px", cursor:"pointer", fontWeight:700, whiteSpace:"nowrap" }}>
                  {r.speakerName}
                </button>
              );
            })}
          </div>
        )}
        {sp && (
          <>
            <button style={BP} onClick={() => {
              const orig = document.title;
              document.title = `${sp.seminarDate || ''}_${sp.speakerName || ''}_講師依頼確認書`;
              const restore = () => { document.title = orig; window.removeEventListener('afterprint', restore); };
              window.addEventListener('afterprint', restore);
              window.print();
              setTimeout(restore, 1000);
            }}>🖨 印刷 / PDF保存</button>
            <button style={{ ...BP, background:"#2E7D32" }} onClick={async () => {
              await downloadPdf(activeDocId, makePdfFilename(sp));
            }}>💾 PDFダウンロード</button>
            {MAIL_SEND_URL ? (
              <button
                style={{ ...BP, background: sendingDoc ? "#90A4AE" : "#1565C0", opacity: sp.email ? 1 : 0.5 }}
                disabled={!sp.email || sendingDoc}
                title={sp.email ? `合同事務局からPDF添付で ${sp.email} へ自動送信（CC：単会）` : "メールアドレス未入力"}
                onClick={() => {
                  const ch2 = getChapter(sp.chapterId);
                  const unitName = ch2.name + "倫理法人会";
                  const subject = `【${unitName}】${sp.speakerName || ""}様 講師依頼確認書`;
                  const body = `${sp.speakerName || ""}様\n\nお世話になっております。${unitName}です。\nこの度は講師依頼フォームへのご入力にご協力いただき、誠にありがとうございました。\n講師依頼確認書をPDFにてお送りいたします。\n内容にお気づきの点がございましたら、本メールへご返信ください。\nどうぞよろしくお願いいたします。`;
                  setPdfMailConfirm({ to: sp.email, cc: chSettings.chapterEmail || '', subject, body });
                }}
              >{sendingDoc ? '⏳ 送信中...' : '📎 PDF添付して自動送信'}</button>
            ) : (
              <button
                style={{ ...BP, background:"#1565C0", opacity: sp.email ? 1 : 0.5 }}
                disabled={!sp.email}
                title={sp.email ? `PDFダウンロード後に ${sp.email} へメール送信` : "メールアドレス未入力"}
                onClick={async () => {
                  const ch2 = getChapter(sp.chapterId);
                  const unitName = ch2.name + "倫理法人会";
                  const subject = `【${unitName}】${sp.speakerName || ""}様 講師依頼確認書`;
                  const body = `${sp.speakerName || ""}様\n\nお世話になっております。${unitName}です。\nこの度は講師依頼フォームへのご入力にご協力いただき、誠にありがとうございました。\n講師依頼確認書をPDFにてお送りいたします。\n内容にお気づきの点がございましたら、本メールへご返信ください。\nどうぞよろしくお願いいたします。`;
                  const mailto = `mailto:${encodeURIComponent(sp.email)}?${chSettings.chapterEmail ? `cc=${encodeURIComponent(chSettings.chapterEmail)}&` : ''}subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
                  await downloadPdf(activeDocId, makePdfFilename(sp));
                  setTimeout(() => { window.location.href = mailto; }, 500);
                }}
              >📎 PDF保存＋講師へメール（要手動添付）</button>
            )}
            <div style={{ marginLeft:"auto", display:"flex", alignItems:"center", gap:6 }}>
              {(() => { const i = sortedSpeakers.findIndex(x => x.id === sel); return i >= 0 && <span style={{ fontSize:"clamp(12px,1.4vw,14px)", color:"#98A2B3", minWidth:40, textAlign:"center" }}>{i+1}/{sortedSpeakers.length}</span>; })()}
              <button style={{ background:"#F1F5F9", border:"none", borderRadius:6, padding:"5px 11px", fontSize:"clamp(12px,1.4vw,14px)", cursor:"pointer", fontWeight:600, color:"#37474F" }}
                disabled={sortedSpeakers.findIndex(x => x.id === sel) <= 0}
                onClick={() => { const i = sortedSpeakers.findIndex(x => x.id === sel); if (i > 0) { const prev = sortedSpeakers[i-1]; setSel(prev.id); setDocSpeaker(prev); } }}>‹ 前</button>
              <button style={{ background:"#F1F5F9", border:"none", borderRadius:6, padding:"5px 11px", fontSize:"clamp(12px,1.4vw,14px)", cursor:"pointer", fontWeight:600, color:"#37474F" }}
                disabled={sortedSpeakers.findIndex(x => x.id === sel) >= sortedSpeakers.length - 1}
                onClick={() => { const i = sortedSpeakers.findIndex(x => x.id === sel); if (i < sortedSpeakers.length - 1) { const next = sortedSpeakers[i+1]; setSel(next.id); setDocSpeaker(next); } }}>次 ›</button>
            </div>
          </>
        )}
      </div>

      {sp && ch ? (() => {
        const isKiso = sp.seminarType === "kiso";
        const isTsudoi = sp.seminarType === "tsudoi";
        // 前夜開催タイプ（基礎講座・経営者の集い）は、翌朝のモーニングセミナー分の確認書も同時に作成する
        const hasNextDayMs = rowHasNextDayMs(sp);
        const st    = getSeminarType(sp.seminarType || "ms");
        const stMs  = getSeminarType("ms");
        const stKiso = getSeminarType("kiso");
        const lodgingRequired = sp.lodging === "要" || (sp.lodging && sp.lodging !== "不要" && sp.lodging !== "なし");
        const contactPerson = chSettings.contactPerson || ch.staff || "";
        const contactTel    = chSettings.contactTel    || "";
        const chapterEmail  = chSettings.chapterEmail  || "";

        // 前夜開催日 + 1 = MS day
        const msDateStr = hasNextDayMs && sp.seminarDate ? (() => {
          const d = new Date(sp.seminarDate + 'T00:00:00');
          d.setDate(d.getDate() + 1);
          return toDateStr(d);
        })() : null;

        // モーニングセミナーの「第◯回」（単会設定の初期値から自動で数える。初期値が未設定なら出さない）
        const msNoText = dateStr => {
          const r = msNumberOf(sp.chapterId, dateStr, chSettings.msBase, allSpeakers || speakers); // 休会の週を数えないため、全講師の一覧で数える
          return r?.number ? `第${r.number}回` : '';
        };

        // ── Section builders (shared) ──

        const mkHeader = (sheetSt, dateStr) => (
          <div style={{ textAlign:"center", marginBottom:20 }}>
            <div style={{ fontSize:"10.5pt", color:"#667085", marginBottom:6, letterSpacing:"0.1em" }}>倫理法人会　南部地区事務局</div>
            <div style={{ display:"inline-block", fontSize:"12pt", fontWeight:700, color:sheetSt.color,
              border:`2px solid ${sheetSt.color}`, padding:"4px 24px", marginBottom:8, letterSpacing:"0.15em" }}>
              {sheetSt.label}
            </div>
            <div style={{ fontSize:"18pt", fontWeight:800, color:"#1A1A2E", letterSpacing:"0.06em", marginBottom:8 }}>講師依頼確認書</div>
            <div style={{ height:1, background:`linear-gradient(to right, transparent, ${sheetSt.color}, transparent)`, margin:"0 40px 8px" }} />
            <div style={{ fontSize:"10.5pt", color:"#78909C", letterSpacing:"0.05em" }}>
              {sp.requestDate ? `受付日：${sp.requestDate}` : "受付日：　　　　年　　月　　日"}
              {"　　担当："}{contactPerson || "　　　　　　　　"}
              {contactTel && `　TEL：${contactTel}`}
            </div>
          </div>
        );

        const mkSpeaker = (c, showReceipt = false) => (
          <DocSection title="① 講師情報" color={c}>
            <DocRow label="お名前（漢字）"   value={`${sp.speakerName}　様`}  color={c} />
            <DocRow label="ふりがな"         value={sp.speakerKana || ""}     color={c} />
            <DocRow label="所属法人会名"     value={sp.speakerUnit || ""}     color={c} />
            <DocRow label="法人会役職"       value={sp.role || ""}            color={c} />
            <DocRow label="勤務先"           value={sp.company || ""}         color={c} />
            <DocRow label="勤務先役職名"     value={sp.companyRole || ""}     color={c} />
            <DocRow label="連絡先TEL"        value={sp.phone || ""}           color={c} />
            <DocRow label="メールアドレス"   value={sp.email || ""}           color={c} />
            {showReceipt && <>
              <DocRow label="領収証の宛名"   value={parsedNotes['領収証宛名'] || ""}     color={c} />
              <DocRow label="郵便番号"       value={parsedNotes['領収証郵便番号'] || ""} color={c} />
              <DocRow label="住所"           value={parsedNotes['領収証住所'] || ""}     color={c} />
            </>}
          </DocSection>
        );

        const mkTransport = (c, n, isMs = false) => (
          <DocSection title={`${n} 交通・当日の準備`} color={c}>
            {(() => {
              const t = parsedNotes['交通手段'];
              return <DocRow label="交通手段" color={c} value={
                <span>
                  <Cb on={t === "お車"} label="お車" />
                  <Cb on={t === "電車"} label="電車" />
                  <Cb on={t === "その他"} label="その他" />
                </span>
              } />;
            })()}
            <DocRow label="資料の有無" color={c} value={(() => {
              const hasOwn = !!(parsedNotes['資料01'] || parsedNotes['資料02']);
              const hasMs  = !!(parsedNotes['MS資料01'] || parsedNotes['MS資料02']);
              const has = isMs ? hasMs : hasOwn;
              return <span>
                <Cb on={has} label="あり" />
                <Cb on={false} label="なし" />
              </span>;
            })()} />
            {(() => {
              const req  = sp.printRequired === "あり" || sp.printRequired?.startsWith("要");
              const notR = sp.printRequired === "不要" || sp.printRequired?.startsWith("不要");
              return <DocRow label="印刷の要否" color={c} value={
                <span>
                  <Cb on={req}  label="要（単会で印刷）" />
                  <Cb on={notR} label="不要（持参）" />
                </span>
              } />;
            })()}
            {(() => {
              const p = parsedNotes['単会で準備'];
              const items = ["プロジェクタ","パソコン","ホワイトボード","その他","無し"];
              return <DocRow label="必要機材など" color={c} value={
                <span>{items.map(i => <Cb key={i} on={!!(p && p.includes(i))} label={i} />)}</span>
              } />;
            })()}
          </DocSection>
        );

        const mkLodging = (c, n) => (
          <DocSection title={`${n} 宿泊情報`} color={c}>
            {(() => {
              const req  = sp.lodging === "要" || (sp.lodging && sp.lodging !== "不要" && sp.lodging !== "なし");
              const notR = sp.lodging === "不要";
              return <DocRow label="前泊要否" color={c} value={
                <span>
                  <Cb on={req}  label="要" />
                  <Cb on={notR} label="不要" />
                </span>
              } />;
            })()}
            {lodgingRequired && (chSettings.hotelName || chSettings.hotelAddress || chSettings.hotelTel || chSettings.hotelStation || chSettings.hotelMapUrl) && (
              <>
                {chSettings.hotelName    && <DocRow label="ホテル名"     value={chSettings.hotelName}    color={c} />}
                {chSettings.hotelAddress && <DocRow label="ホテル住所"   value={chSettings.hotelAddress} color={c} />}
                {chSettings.hotelTel     && <DocRow label="ホテル連絡先" value={chSettings.hotelTel}     color={c} />}
                {chSettings.hotelStation && <DocRow label="最寄駅"       value={chSettings.hotelStation} color={c} />}
                {chSettings.hotelMapUrl  && (
                  <DocRow label="ホテル地図" color={c}
                    value={<a href={chSettings.hotelMapUrl} target="_blank" rel="noreferrer" style={{ color:"#1565C0", fontSize:"10.5pt" }}>Googleマップで開く →</a>} />
                )}
              </>
            )}
            {(() => {
              const room   = parsedNotes['禁煙ルーム']?.split('／')[0] || null;
              const pickup = parsedNotes['お迎え'] || null;
              return <>
                <DocRow label="お部屋のタイプ" color={c} value={
                  <span>{["禁煙","喫煙","どちらでも"].map(v => <Cb key={v} on={room === v} label={v} />)}</span>
                } />
                <DocRow label="お迎えの要否" color={c} value={
                  <span>
                    <Cb on={pickup === "要"}  label="要" />
                    <Cb on={pickup === "不要"} label="不要" />
                  </span>
                } />
              </>;
            })()}
          </DocSection>
        );

        const mkPhoto = (c, n, isMs = false) => (
          <DocSection title={`${n} 顔写真・資料`} color={c}>
            {sp.materialUrl && (/\.(jpg|jpeg|png|webp)$/i.test(sp.materialUrl) || sp.materialUrl.includes('/object/public/')) && (
              <tr>
                <th style={{ width:120, padding:"6px 10px", background:"#F5F6FA", border:"1px solid #D0D7E2", fontSize:"10.5pt", fontWeight:700, color:c, textAlign:"left", verticalAlign:"middle" }}>顔写真プレビュー</th>
                <td style={{ padding:"6px 10px", border:"1px solid #D0D7E2", background:"#fff" }}>
                  <img src={sp.materialUrl} alt={sp.speakerName} style={{ height:80, objectFit:"cover", borderRadius:4, border:"1px solid #D9E1EE" }} onError={e => { const tr = e.target.closest('tr'); if (tr) tr.style.display="none"; }} />
                </td>
              </tr>
            )}
            <DocRow label="顔写真" color={c} value={
              <span>
                <Cb on={!!sp.materialUrl} label="フォームアップ済" />
                <Cb on={false} label="メール送付済" />
                <Cb on={false} label="未受領" />
              </span>
            } />
            <DocRow label={isMs ? "MS講話資料" : "講話資料"} color={c} value={(() => {
              const hasOwn = !!(parsedNotes['資料01'] || parsedNotes['資料02']);
              const hasMs  = !!(parsedNotes['MS資料01'] || parsedNotes['MS資料02']);
              const has = isMs ? hasMs : hasOwn;
              return <span>
                <Cb on={has} label={isMs ? "MS用に別途アップ済" : "フォームアップ済"} />
                <Cb on={false} label="メール送付済" />
                <Cb on={false} label="未受領" />
              </span>;
            })()} />
            {sp.materialName && <DocRow label="ファイル名・メモ" value={sp.materialName} color={c} />}
            <DocRow label="顔写真の使用範囲" value={parsedNotes['顔写真の使用範囲'] || ""} color={c} />
          </DocSection>
        );

        const mkRemarks = (c, n) => (
          <DocSection title={`${n} 備考・特記事項`} color="#667085">
            <tr>
              <td colSpan={2} style={{ padding:"8px 10px", border:"1px solid #D0D7E2",
                fontSize:"10.5pt", color:"#263238", background:"#fff", minHeight:52, height:52,
                whiteSpace:"pre-wrap" }}>
                {extractStaffNotes(sp.notes)}
              </td>
            </tr>
          </DocSection>
        );

        const mkFooter = (c) => (
          <div className="doc-footer" style={{ marginTop:16, paddingTop:10, borderTop:`2px solid ${c}`,
            fontSize:"10.5pt", color:"#667085", display:"flex", flexDirection:"column", gap:4 }}>
            <div style={{ display:"flex", justifyContent:"space-between", flexWrap:"wrap", gap:6 }}>
              <div>
                <span style={{ fontWeight:700 }}>【単会担当者】　{contactPerson || "　　　　　　"}</span>
                {contactTel   && <span>　TEL：{contactTel}</span>}
                {chapterEmail && <span>　Mail：<span style={{ color:"#1565C0" }}>{chapterEmail}</span></span>}
              </div>
              <div style={{ color:"#98A2B3" }}>確認日　　年　　月　　日</div>
            </div>
            <div>
              <span style={{ fontWeight:700 }}>【合同事務局】　倫理法人会　南部地区合同事務局</span>
              {JIMU.tel && <span>　TEL：{JIMU.tel}</span>}
              <span>　Mail：<span style={{ color:"#1565C0" }}>{JIMU.email}</span></span>
            </div>
          </div>
        );

        const docWrapStyle = (sheetSt) => ({
          background:"#fff", maxWidth:700, margin:"0 auto",
          padding:"32px 40px 24px", boxShadow:"0 2px 16px rgba(0,0,0,.10)",
          border:"1px solid #D0D7E2", borderRadius:4, position:"relative", overflow:"hidden",
          fontFamily:"'Hiragino Sans','Meiryo',sans-serif"
        });

        const mkCornerBadge = (sheetSt) => (<>
          <div style={{ position:"absolute", top:0, right:0, width:0, height:0,
            borderStyle:"solid", borderWidth:"0 72px 72px 0",
            borderColor:`transparent ${sheetSt.color} transparent transparent` }} />
          <div style={{ position:"absolute", top:10, right:7, fontSize:"10pt", fontWeight:800,
            color:"#fff", zIndex:2, lineHeight:1.1, textAlign:"right" }}>{sheetSt.short}</div>
        </>);

        // ── 基礎講座・経営者の集い: 2 documents ──
        if (hasNextDayMs) {
          const c1 = st.color;
          const c2 = stMs.color;
          const doc1Label = isKiso ? '① 倫理経営基礎講座' : `① ${st.label}`;
          return (
            <>
              {/* ─── タブ切替：前夜分／翌朝MS分を別々に表示する ─── */}
              <div className="no-print" style={{ display:"flex", gap:8, marginBottom:14 }}>
                <button onClick={() => setDocTab('main')}
                  style={{ flex:1, padding:"9px 12px", borderRadius:8, cursor:"pointer", fontWeight:700, fontSize:"clamp(12px,1.6vw,15px)",
                    background: docTab === 'main' ? c1 : "#F1F5F9", color: docTab === 'main' ? "#fff" : "#667085", border: `1px solid ${docTab === 'main' ? c1 : "#D9E1EE"}` }}>
                  {doc1Label}
                </button>
                <button onClick={() => setDocTab('ms')}
                  style={{ flex:1, padding:"9px 12px", borderRadius:8, cursor:"pointer", fontWeight:700, fontSize:"clamp(12px,1.6vw,15px)",
                    background: docTab === 'ms' ? c2 : "#F1F5F9", color: docTab === 'ms' ? "#fff" : "#667085", border: `1px solid ${docTab === 'ms' ? c2 : "#D9E1EE"}` }}>
                  ② モーニングセミナー
                </button>
              </div>

              {/* ─── Document 1: 倫理経営基礎講座 / 経営者の集い ─── */}
              <div id="print-doc" style={{ ...docWrapStyle(st), display: docTab === 'main' ? undefined : 'none' }}>
                {mkCornerBadge(st)}
                {mkHeader(st, sp.seminarDate)}
                {mkSpeaker(c1)}
                {isKiso ? (
                  <>
                    <DocSection title="② 開催情報（倫理経営基礎講座）" color={c1}>
                      <DocRow label="講話日"     value={formatDate(sp.seminarDate)}       color={c1} />
                      <DocRow label="開催場所"   value={chSettings.kisoVenue || ""}       color={c1} />
                      <DocRow label="会場住所"   value={chSettings.kisoAddress || ""}     color={c1} />
                      {chSettings.kisoMapUrl && (
                        <DocRow label="会場地図" color={c1}
                          value={<a href={chSettings.kisoMapUrl} target="_blank" rel="noreferrer" style={{ color:"#1565C0", fontSize:"10.5pt" }}>Googleマップで開く →</a>} />
                      )}
                    </DocSection>
                    <DocSection title="③ 倫理経営基礎講座 内容" color={c1}>
                      <DocRow label="テキスト"
                        value={sp.kisoNumber ? `第${sp.kisoNumber}講　${KISO_CHAPTER_TITLES[sp.kisoNumber - 1] || ""}` : "（第○講が未選択です。講師フォーム作成画面で選んでください）"}
                        color={c1} />
                    </DocSection>
                  </>
                ) : (
                  <>
                    <DocSection title={`② 開催情報（${st.label}）`} color={c1}>
                      <DocRow label="講話日"     value={formatDate(sp.seminarDate)}                    color={c1} />
                      <DocRow label="開催時間"   value={sp.eventTime || ""}                             color={c1} />
                      <DocRow label="開催場所"   value={sp.venue || ""}                                 color={c1} />
                    </DocSection>
                    <DocSection title={`③ ${st.label} 内容`} color={c1}>
                      <DocRow label="タイトル"  value={sp.topic ? `「${sp.topic}」` : ""}  color={c1} />
                      <DocRow label="内容要約"  value={parsedNotes['内容要約'] || ""}       color={c1} />
                    </DocSection>
                  </>
                )}
                {mkTransport(c1, "④")}
                {mkLodging(c1, "⑤")}
                {mkPhoto(c1, "⑥")}
                {mkRemarks(c1, "⑦")}
                {mkFooter(c1)}
              </div>

              {/* ─── Document 2: MS確認書 ─── */}
              <div id="print-doc-ms" style={{ ...docWrapStyle(stMs), display: docTab === 'ms' ? undefined : 'none' }}>
                {mkCornerBadge(stMs)}
                {mkHeader(stMs, msDateStr)}
                {mkSpeaker(c2)}
                <DocSection title="② 開催情報（モーニングセミナー）" color={c2}>
                  <DocRow label="講話日"         value={formatDate(msDateStr)}                           color={c2} />
                  {msNoText(msDateStr) && <DocRow label="回数" value={`モーニングセミナー　${msNoText(msDateStr)}`} color={c2} />}
                  <DocRow label="講話単会名"      value={chSettings.name || ch.name}                     color={c2} />
                  <DocRow label="開催曜日・時間"  value={`${weekdayOf(msDateStr)}　${chSettings.msTime || ch.time}`}    color={c2} />
                  <DocRow label="開催場所"        value={chSettings.msVenue || ch.venue}                  color={c2} />
                  <DocRow label="会場住所"        value={chSettings.msAddress || ch.address}              color={c2} />
                  {chSettings.msStation && <DocRow label="最寄駅"    value={chSettings.msStation}         color={c2} />}
                  <DocRow label="会場地図" color={c2}
                    value={<a href={chSettings.msMapUrl || ch.mapUrl} target="_blank" rel="noreferrer" style={{ color:"#1565C0", fontSize:"10.5pt" }}>Googleマップで開く →</a>} />
                  {chSettings.msParking && <DocRow label="駐車場"    value={chSettings.msParking}         color={c2} />}
                  <DocRow label="会場連絡先"      value={chSettings.msVenueTel || ch.venueTel || "—"}   color={c2} />
                </DocSection>
                <DocSection title="③ MS講話内容" color={c2}>
                  <DocRow label="タイトル"  value={(sp.msTopic || sp.topic) ? `「${sp.msTopic || sp.topic}」` : ""}  color={c2} />
                  <DocRow label="内容要約"  value={parsedNotes['MS内容要約'] || parsedNotes['内容要約'] || ""}       color={c2} />
                </DocSection>
                {mkTransport(c2, "④", true)}
                {mkLodging(c2, "⑤")}
                {mkPhoto(c2, "⑥", true)}
                {mkRemarks(c2, "⑦")}
                {mkFooter(c2)}
              </div>
            </>
          );
        }

        // ── MS以外の単発種別（イブニング・自主企画・倫理経営講演会）は毎回入力の開催時間・場所を使う ──
        const isMsType = sp.seminarType === 'ms' || !sp.seminarType;

        // ── Non-kiso: single document ──
        return (
          <div id="print-doc" style={docWrapStyle(st)}>
            {mkCornerBadge(st)}
            {mkHeader(st, sp.seminarDate)}
            {mkSpeaker(st.color, true)}
            <DocSection title="② 開催情報" color={st.color}>
              <DocRow label="講話日"          value={formatDate(sp.seminarDate)}                              color={st.color} />
              {isMsType && msNoText(sp.seminarDate) && <DocRow label="回数" value={`モーニングセミナー　${msNoText(sp.seminarDate)}`} color={st.color} />}
              <DocRow label="講話単会名"      value={chSettings.name || ch.name}                              color={st.color} />
              {isMsType ? (
                <DocRow label="開催曜日・時間"  value={`${weekdayOf(sp.seminarDate)}　${chSettings.msTime || ch.time}`}      color={st.color} />
              ) : (
                <DocRow label="開催時間"        value={sp.eventTime || ""}                                    color={st.color} />
              )}
              <DocRow label="開催場所"        value={isMsType ? (chSettings.msVenue || ch.venue) : (sp.venue || "")}      color={st.color} />
              {isMsType && <DocRow label="会場住所"        value={chSettings.msAddress || ch.address}                      color={st.color} />}
              {isMsType && chSettings.msStation && <DocRow label="最寄駅"  value={chSettings.msStation}                   color={st.color} />}
              {isMsType && (
                <DocRow label="会場地図" color={st.color}
                  value={<a href={chSettings.msMapUrl || ch.mapUrl} target="_blank" rel="noreferrer" style={{ color:"#1565C0", fontSize:"10.5pt" }}>Googleマップで開く →</a>} />
              )}
              {isMsType && chSettings.msParking && <DocRow label="駐車場"  value={chSettings.msParking}                   color={st.color} />}
              {isMsType && <DocRow label="会場連絡先"      value={chSettings.msVenueTel || ch.venueTel || "—"}            color={st.color} />}
            </DocSection>
            <DocSection title="③ MS講話内容" color={st.color}>
              <DocRow label="タイトル"  value={sp.topic ? `「${sp.topic}」` : ""}  color={st.color} />
              <DocRow label="内容要約"  value={parsedNotes['内容要約'] || ""}       color={st.color} />
            </DocSection>
            {mkTransport(st.color, "④")}
            {mkLodging(st.color, "⑤")}
            {mkPhoto(st.color, "⑥")}
            {mkRemarks(st.color, "⑦")}
            {mkFooter(st.color)}
          </div>
        );
      })() : (
        <div style={{ textAlign:"center", padding:38, color:"#98A2B3", fontSize:"clamp(13px,1.8vw,16px)",
          background:"#fff", borderRadius:8, border:"2px dashed #D9E1EE" }}>
          ← 上のセレクトボックスから講師を選択してください
        </div>
      )}

      {pdfMailConfirm && (
        <div style={OV} role="presentation" onClick={() => !sendingDoc && setPdfMailConfirm(null)}>
          <div role="alertdialog" aria-modal="true" aria-label="PDF送信確認" style={{ background:"#fff", borderRadius:12, padding:"20px 22px", maxWidth:520, width:"100%", maxHeight:"85vh", overflowY:"auto", boxShadow:"0 8px 32px rgba(0,0,0,.2)" }} onClick={e => e.stopPropagation()}>
            <div style={{ fontSize:"clamp(15px,2vw,18px)", fontWeight:800, color:"#061B44", marginBottom:12 }}>📎 確認書PDFを添付して送信します</div>
            <div style={{ fontSize:"clamp(12px,1.4vw,14px)", color:"#78909C", marginBottom:10 }}>
              宛先：<strong style={{ color:"#1565C0" }}>{pdfMailConfirm.to}</strong>
              {pdfMailConfirm.cc && <>　CC：<strong>{pdfMailConfirm.cc}</strong></>}
            </div>
            <div style={{ fontSize:"clamp(12px,1.4vw,14px)", color:"#78909C", fontWeight:600, marginBottom:3 }}>件名</div>
            <div style={{ fontSize:"clamp(12px,1.4vw,14px)", background:"#F5F5F5", padding:"7px 11px", borderRadius:6, marginBottom:10 }}>{pdfMailConfirm.subject}</div>
            <div style={{ fontSize:"clamp(12px,1.4vw,14px)", color:"#78909C", fontWeight:600, marginBottom:3 }}>本文</div>
            <pre style={{ background:"#F5F5F5", borderRadius:8, padding:12, fontSize:"clamp(12px,1.4vw,14px)", lineHeight:1.8, whiteSpace:"pre-wrap", marginBottom:14 }}>{pdfMailConfirm.body}</pre>
            <div style={{ fontSize:"clamp(11px,1.3vw,13px)", color:"#98A2B3", marginBottom:14 }}>※ 講師依頼確認書PDFが添付されます</div>
            <div style={{ display:"flex", gap:8, justifyContent:"flex-end" }}>
              <button style={BC} onClick={() => setPdfMailConfirm(null)} disabled={sendingDoc}>キャンセル</button>
              <button style={{ ...BP, background: sendingDoc ? "#90A4AE" : "#1565C0" }} onClick={doSendPdf} disabled={sendingDoc}>
                {sendingDoc ? '⏳ 送信中...' : '✓ 送信する'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});
