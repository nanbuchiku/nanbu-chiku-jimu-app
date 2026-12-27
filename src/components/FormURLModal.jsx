import React, { useState, useMemo, useCallback, useEffect, memo } from 'react';
import { CHAPTERS, SEMINAR_TYPES, KISO_CHAPTER_TITLES } from '../constants';
import { getChapter, formatDate, getSeminarType, hasNextDayMs as getHasNextDayMs, rowHasNextDayMs, isNextDayMsOff, kisoTextOf, msNumberOf } from '../utils';
import { OV, MOD, MH, BC } from '../styles';
import { printFaxForm } from '../faxPrint';

// 送信元は常に合同事務局アドレスに固定
const SENDER_EMAIL = 'rinri.nanbu@gmail.com';

// 合同事務局アカウント自身から確実に送信するGASウェブアプリ（未設定ならこの機能は表示しない）
const MAIL_SEND_URL   = import.meta.env.VITE_MAIL_SEND_URL || '';
const MAIL_SEND_TOKEN = import.meta.env.VITE_MAIL_SEND_TOKEN || '';

function buildMailUrl(fromEmail, toEmail, subject, body, ccEmail) {
  const addr = (fromEmail || '').toLowerCase();
  const cc = ccEmail ? `&cc=${encodeURIComponent(ccEmail)}` : '';
  if (addr.includes('@gmail.com') || addr.includes('@googlemail.com')) {
    // authuser で差出アカウントを指定（rinri.nanbu でログインしていれば確実にそのアカウントで開く）
    return `https://mail.google.com/mail/?authuser=${encodeURIComponent(fromEmail)}&view=cm&fs=1&to=${encodeURIComponent(toEmail)}${cc}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  }
  if (addr.includes('@outlook.') || addr.includes('@hotmail.') || addr.includes('@live.') || addr.includes('@msn.')) {
    return `https://outlook.live.com/mail/0/deeplink/compose?to=${encodeURIComponent(toEmail)}${cc}&subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  }
  return `mailto:${toEmail}?${ccEmail ? `cc=${encodeURIComponent(ccEmail)}&` : ''}subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

function getMailLabel(fromEmail) {
  const addr = (fromEmail || '').toLowerCase();
  if (addr.includes('@gmail.com') || addr.includes('@googlemail.com')) return 'Gmail';
  if (addr.includes('@outlook.') || addr.includes('@hotmail.') || addr.includes('@live.') || addr.includes('@msn.')) return 'Outlook';
  return 'メールアプリ';
}

const DRAFT_KEY = 'formurl_draft_v1';
const EMPTY_FORM = {
  chapterId: 'kawaguchi', speakerName: '', speakerKana: '', speakerUnit: '',
  seminarDate: '', seminarType: 'ms', role: '', email: '', lodging: '不要', receiptNeeded: '要', kisoNumber: '',
};
function loadDraft() {
  try { const d = JSON.parse(localStorage.getItem(DRAFT_KEY)); return d && typeof d === 'object' ? d : null; }
  catch { return null; }
}
// 前泊要否は誤解を避けるため講師本人には選ばせず、事務局が決める。既存講師の値も要/不要の二値に丸める。
const toBinaryLodging = v => (v && v !== '不要' && v !== 'なし') ? '要' : '不要';

// 基礎講座の第◯講を選ぶボタン。押すと、すぐ下に第1〜18講の選択肢が開く
function KisoNumberPicker({ value, onChange }) {
  const [open, setOpen] = useState(false);
  const n = Number(value) || 0;
  const label = n ? `第${n}講　${KISO_CHAPTER_TITLES[n - 1] || ''}` : '選択してください';
  return (
    <div>
      <div style={{ fontSize:"clamp(13px,1.6vw,15px)", fontWeight:800, color:"#4527A0", marginBottom:5 }}>基礎講座のテキストは第　何講？ <span style={{ color:"#E53935" }}>*</span></div>
      <button type="button" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(o => !o)}
        style={{ width:"100%", display:"flex", justifyContent:"space-between", alignItems:"center", gap:8, background:"#fff", color: n ? "#263238" : "#B71C1C", border:`2px solid ${n ? "#7E57C2" : "#E53935"}`, borderRadius:8, padding:"10px 12px", fontSize:"clamp(13px,1.6vw,15px)", fontWeight:700, cursor:"pointer", textAlign:"left" }}>
        <span>{label}</span><span aria-hidden="true">{open ? "▲" : "▼"}</span>
      </button>
      {open && (
        <div role="listbox" aria-label="基礎講座のテキスト" style={{ marginTop:4, background:"#fff", border:"1px solid #B39DDB", borderRadius:8, maxHeight:260, overflowY:"auto" }}>
          {KISO_CHAPTER_TITLES.map((title, i) => {
            const selected = n === i + 1;
            return (
              <button type="button" role="option" aria-selected={selected} key={i} onClick={() => { onChange(String(i + 1)); setOpen(false); }}
                style={{ display:"block", width:"100%", background: selected ? "#EDE7F6" : "#fff", color:"#263238", border:"none", borderBottom:"1px solid #F1F5F9", padding:"9px 12px", fontSize:"clamp(12px,1.5vw,14px)", fontWeight: selected ? 800 : 500, textAlign:"left", cursor:"pointer" }}>
                第{i + 1}講　{title}
              </button>
            );
          })}
        </div>
      )}
      <div style={{ marginTop:6, background:"#FFF3E0", border:"1px solid #FFB74D", borderRadius:6, padding:"7px 10px", fontSize:"clamp(12px,1.5vw,14px)", fontWeight:700, color:"#7A4A00" }}>
        注意：モーニングセミナーの確認書も同時に作成されます。
      </div>
    </div>
  );
}

// モーニングセミナーの「第◯回」。単会ごとに初期値（ある開催日＝第N回）を1回設定すれば、
// あとは講話日を選ぶだけで自動で数える（単会の曜日ごとに1つずつ。休会の週は数えない）。
function MsNumberBox({ chapterId, seminarDate, base, speakers, onSaveBase }) {
  const [editing, setEditing] = useState(false);
  const [input, setInput] = useState('');
  const [saving, setSaving] = useState(false);
  const ch = getChapter(chapterId);
  const result = msNumberOf(chapterId, seminarDate, base, speakers);
  const hasBase = !!(base?.date && Number(base?.number) > 0);
  const showInput = !hasBase || editing;
  const wrongDay = (() => {
    if (!seminarDate) return false;
    const [y, m, d] = seminarDate.split('-').map(Number);
    return new Date(y, m - 1, d).getDay() !== ch?.day;
  })();
  // 単会・講話日を変えたら、入力中の内容は取り消す
  useEffect(() => { setEditing(false); setInput(''); }, [chapterId, seminarDate]);

  const n = Number(input);
  const canSave = !!seminarDate && Number.isInteger(n) && n > 0 && !saving;
  const save = async () => {
    if (!canSave) return;
    if (hasBase && !window.confirm(`${ch?.name}単会の回数の初期値を\n「${formatDate(seminarDate)}＝第${n}回」に変更します。\n\n他の日の回数も、これに合わせて変わります。よろしいですか？`)) return;
    setSaving(true);
    const ok = await onSaveBase?.(chapterId, seminarDate, n);
    setSaving(false);
    if (ok) { setEditing(false); setInput(''); }
  };

  const T = { fontSize:"clamp(13px,1.6vw,15px)" };
  return (
    <div>
      <div style={{ ...T, fontWeight:800, color:"#4527A0", marginBottom:5 }}>モーニングセミナーは第　何回？</div>
      {!showInput && (
        <div style={{ background:"#fff", border:"2px solid #7E57C2", borderRadius:8, padding:"10px 12px" }}>
          <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", gap:8, flexWrap:"wrap" }}>
            <span style={{ fontSize:"clamp(18px,2.6vw,24px)", fontWeight:800, color:"#263238" }}>
              {!seminarDate ? <span style={{ ...T, color:"#78909C" }}>講話日を選ぶと表示されます</span>
                : result?.kyukai ? <span style={{ ...T, color:"#E65100" }}>この日は休会として登録されています</span>
                : result?.number ? `第${result.number}回`
                : <span style={{ ...T, color:"#B71C1C" }}>数えられません（初期値より前すぎます）</span>}
            </span>
            <button type="button" onClick={() => { setEditing(true); setInput(result?.number ? String(result.number) : ''); }}
              style={{ background:"#fff", color:"#4527A0", border:"1px solid #7E57C2", borderRadius:6, padding:"6px 12px", fontSize:"clamp(12px,1.4vw,14px)", fontWeight:700, cursor:"pointer" }}>
              初期値を変更
            </button>
          </div>
          <div style={{ fontSize:"clamp(11px,1.3vw,13px)", color:"#5E35B1", marginTop:4, lineHeight:1.6 }}>
            初期値：{formatDate(base.date)}＝第{base.number}回 から自動で数えています（休会として登録した週は数えません）
          </div>
          {wrongDay && seminarDate && (
            <div style={{ fontSize:"clamp(11px,1.3vw,13px)", color:"#B71C1C", marginTop:4, fontWeight:700 }}>
              ⚠ 講話日が{ch?.dayName}ではありません。日付をご確認ください。
            </div>
          )}
        </div>
      )}
      {showInput && (
        <div style={{ background:"#fff", border:"2px solid #E53935", borderRadius:8, padding:"10px 12px" }}>
          <div style={{ display:"flex", alignItems:"center", gap:6, flexWrap:"wrap" }}>
            <span style={{ ...T, fontWeight:700 }}>{seminarDate ? formatDate(seminarDate) : '（講話日）'}は　第</span>
            <input type="number" inputMode="numeric" min="1" aria-label="第何回" value={input} onChange={e => setInput(e.target.value)}
              style={{ width:110, border:"1px solid #CE93D8", borderRadius:6, padding:"7px 9px", fontSize:"clamp(14px,1.8vw,16px)", fontWeight:700 }} />
            <span style={{ ...T, fontWeight:700 }}>回</span>
          </div>
          <div style={{ display:"flex", gap:8, marginTop:8 }}>
            <button type="button" disabled={!canSave} onClick={save}
              style={{ flex:1, background: canSave ? "#7E57C2" : "#B0BEC5", color:"#fff", border:"none", borderRadius:6, padding:"9px", fontSize:"clamp(12px,1.5vw,14px)", fontWeight:800, cursor: canSave ? "pointer" : "not-allowed" }}>
              {saving ? '保存中...' : '初期値に設定'}
            </button>
            {editing && (
              <button type="button" onClick={() => { setEditing(false); setInput(''); }}
                style={{ background:"#fff", color:"#4527A0", border:"1px solid #B39DDB", borderRadius:6, padding:"9px 14px", fontSize:"clamp(12px,1.5vw,14px)", fontWeight:700, cursor:"pointer" }}>
                やめる
              </button>
            )}
          </div>
          <div style={{ fontSize:"clamp(11px,1.3vw,13px)", color:"#5E35B1", marginTop:6, lineHeight:1.6 }}>
            {!seminarDate ? '先に講話日を選んでください。' : `講話日と回数を入れて「初期値に設定」を押すと、${ch?.name}単会の数え始めとして保存されます。次からは講話日を選ぶだけで自動で表示されます。`}
          </div>
        </div>
      )}
    </div>
  );
}

export default memo(function FormURLModal({ speaker: spProp, onClose, showToast, chapterSettings, updateSpeaker, onCreateSpeaker, onFindSame, onGoToList, speakers, onSaveMsBase }) {
  const isNew = !spProp;
  const [createdId, setCreatedId] = useState(null);
  const [creating, setCreating] = useState(false);
  // 同じ単会・開催日・講師名の行がすでにあるときの、その行
  const [sameRow, setSameRow] = useState(null);
  const draft = isNew ? loadDraft() : null;
  const [form, setForm] = useState({
    chapterId:   draft?.chapterId   ?? spProp?.chapterId   ?? 'kawaguchi',
    speakerName: draft?.speakerName ?? spProp?.speakerName ?? '',
    speakerKana: draft?.speakerKana ?? spProp?.speakerKana ?? '',
    speakerUnit: draft?.speakerUnit ?? spProp?.speakerUnit ?? '',
    seminarDate: draft?.seminarDate ?? spProp?.seminarDate ?? '',
    seminarType: draft?.seminarType ?? spProp?.seminarType ?? 'ms',
    role:        draft?.role        ?? spProp?.role        ?? '',
    email:       draft?.email       ?? spProp?.email       ?? '',
    lodging:     draft?.lodging     ?? toBinaryLodging(spProp?.lodging),
    receiptNeeded: draft?.receiptNeeded ?? (spProp?.receiptNeeded || '要'),
    venue:       draft?.venue       ?? spProp?.venue       ?? '',
    eventTime:   draft?.eventTime   ?? spProp?.eventTime   ?? '',
    kisoNumber:  draft?.kisoNumber  ?? (spProp?.kisoNumber ? String(spProp.kisoNumber) : ''),
  });
  const [restored, setRestored] = useState(!!draft);
  const [generated, setGenerated] = useState(!isNew);
  const [sending, setSending] = useState(false);
  const [confirmingSend, setConfirmingSend] = useState(false);
  // 休会：その回（週）は単会自体が開催されない場合。実在の講師がいないため、
  // フォームURL生成・メール送信の代わりに「休会」レコードだけを直接登録する。
  const [isKyukai, setIsKyukai] = useState(false);

  // 入力途中の内容を自動下書き保存（新規作成時のみ）。誤って閉じても再度開けば復元される。
  useEffect(() => {
    if (!isNew) return;
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify(form)); } catch {}
  }, [isNew, form]);

  // 単会・開催日・講師名を変えたら、前回の判定は取り消す
  useEffect(() => { setSameRow(null); }, [form.chapterId, form.seminarDate, form.speakerName]);

  const hasInput = isNew && (form.speakerName || form.speakerUnit || form.seminarDate || form.role || form.email);
  const clearDraft = useCallback(() => { try { localStorage.removeItem(DRAFT_KEY); } catch {} }, []);
  const resetInput = useCallback(() => {
    clearDraft(); setForm({ ...EMPTY_FORM }); setGenerated(false); setRestored(false); setIsKyukai(false);
  }, [clearDraft]);
  const requestClose = useCallback(() => {
    if (hasInput && !window.confirm('入力内容が消えます。閉じてよろしいですか？\n（「キャンセル」で入力に戻れます。入力は自動保存され、次に開くと復元されます）')) return;
    onClose();
  }, [hasInput, onClose]);

  const sp = isNew ? { ...form, id: createdId || '' } : spProp;
  const canGenerate = !isNew || (isKyukai ? !!form.seminarDate : (form.speakerName && form.seminarDate && form.email && (form.seminarType !== 'kiso' || form.kisoNumber)));

  // 休会登録：実在の講師がいないため、URL生成・メール送信をせず
  // 「休会」レコードだけを直接作成して閉じる。講の番号は付けない。
  const handleRegisterKyukai = useCallback(async () => {
    if (!form.seminarDate) return;
    setCreating(true);
    const newId = `s${Date.now()}`;
    const ok = await onCreateSpeaker?.({
      id: newId, chapterId: form.chapterId, seminarDate: form.seminarDate, seminarType: form.seminarType,
      speakerName: '休会', status: 'kyukai', requestDate: new Date().toISOString().slice(0, 10),
    });
    setCreating(false);
    if (ok) { clearDraft(); showToast('休会として登録しました'); onClose(); }
  }, [form, onCreateSpeaker, clearDraft, showToast, onClose]);

  // 新規講師の場合、URLを生成した時点で最低限の情報だけ講師レコードを先に作る。
  // こうしないと、講師管理画面に「依頼中」を出す先（id）が存在しない。
  const handleGenerate = useCallback(async () => {
    if (!canGenerate) return;
    if (isNew) {
      const fields = {
        chapterId: form.chapterId, speakerName: form.speakerName, speakerKana: form.speakerKana, speakerUnit: form.speakerUnit,
        seminarDate: form.seminarDate, seminarType: form.seminarType, role: form.role, email: form.email,
        lodging: form.lodging, receiptNeeded: form.receiptNeeded,
        venue: form.venue, eventTime: form.eventTime,
        ...(form.seminarType === 'kiso' && form.kisoNumber ? { kisoNumber: Number(form.kisoNumber) } : {}),
      };
      setCreating(true);
      try {
        // 同じ講師の行を増やさない（URLを作り直すたびに行が増え、本物の行を誤って消す原因になっていた）
        const same = await onFindSame?.(fields, createdId);
        if (same) { setSameRow(same); return; }
        if (createdId) {
          const ok = await updateSpeaker?.(createdId, fields);
          if (!ok) return;
        } else {
          const newId = `s${Date.now()}`;
          const ok = await onCreateSpeaker?.({ ...fields, id: newId, status: 'pending', requestDate: new Date().toISOString().slice(0, 10) });
          if (!ok) return; // 行を作れなかったら、行のないURLを出さない
          setCreatedId(newId);
        }
      } finally {
        setCreating(false);
      }
    }
    setGenerated(true);
  }, [isNew, canGenerate, form, createdId, updateSpeaker, onCreateSpeaker, onFindSame]);

  // 既存講師にフォームURLを何らかの方法で送ったら「フォーム入力依頼中」にする。
  // 講師が実際にフォームを送信すると form.html 側でこのフラグをクリアするので上書きされる。
  const markSent = useCallback(() => {
    if (sp.id) updateSpeaker?.(sp.id, { formRequestedAt: new Date().toISOString() });
  }, [sp.id, updateSpeaker]);

  const ch = getChapter(isNew ? form.chapterId : sp.chapterId);
  const chSettings = chapterSettings?.[isNew ? form.chapterId : sp.chapterId] || {};
  const chEmail = chSettings.chapterEmail || '';

  const formUrl = useMemo(() => {
    const BASE = 'https://nanbuchiku.github.io/nanbu-chiku-jimu-app/form.html';
    const params = new URLSearchParams({
      id:     sp.id || '',
      name:   (isNew ? form.speakerName : sp.speakerName)  || '',
      unit:   (isNew ? form.speakerUnit : sp.speakerUnit)  || ch?.name || '',
      date:   (isNew ? form.seminarDate : sp.seminarDate)  || '',
      ch:     (isNew ? form.chapterId   : sp.chapterId)    || '',
      type:   (isNew ? form.seminarType : sp.seminarType)  || 'ms',
      ethics: (isNew ? form.role        : sp.role)         || '',
      kana:   (isNew ? form.speakerKana : sp.speakerKana)  || '',
      email:  (isNew ? form.email       : sp.email)        || '',
      lodging: isNew ? form.lodging : toBinaryLodging(sp.lodging),
      receipt: isNew ? form.receiptNeeded : (sp.receiptNeeded || '要'),
    });
    // 講師が送信した直後の確認メールで、単会にもCCするための単会代表メール
    // （講師は未ログインでDBの設定を読めないため、URLに入れて渡す）
    if (chEmail) params.set('chmail', chEmail);
    // 翌朝MSだけ消した行は、フォームでも翌朝MSの入力欄を出さない
    if (!isNew && isNextDayMsOff(sp)) params.set('noms', '1');
    // 宿泊「要」のときは、講師がお迎えの要否を判断できるよう、ホテルと会場の情報をフォームに出す
    // （講師は未ログインで単会設定を読めないため、URLに入れて渡す。空の項目は入れない）
    const lodgingVal = isNew ? form.lodging : toBinaryLodging(sp.lodging);
    // 基礎講座は、フォームの「基礎講座について」に第◯講と会場（住所・最寄駅・地図）を出すため、宿泊に関係なく渡す
    {
      const put = (k, v) => { const t = String(v || '').trim(); if (t) params.set(k, t); };
      const type = (isNew ? form.seminarType : sp.seminarType) || 'ms';
      if (type === 'kiso') {
        put('kiso', isNew ? form.kisoNumber : (form.kisoNumber || sp.kisoNumber));
        put('k_name', chSettings.kisoVenue || ch?.venue); put('k_addr', chSettings.kisoAddress);
        put('k_sta', chSettings.kisoStation); put('k_map', chSettings.kisoMapUrl);
      }
    }
    if (lodgingVal === '要') {
      const put = (k, v) => { const t = String(v || '').trim(); if (t) params.set(k, t); };
      const type = (isNew ? form.seminarType : sp.seminarType) || 'ms';
      const nextMs = getHasNextDayMs(type) && !(!isNew && isNextDayMsOff(sp));
      put('h_name', chSettings.hotelName); put('h_addr', chSettings.hotelAddress);
      put('h_sta', chSettings.hotelStation); put('h_map', chSettings.hotelMapUrl);
      const msVenue = { v: chSettings.msVenue || ch?.venue, a: chSettings.msAddress || ch?.address, m: chSettings.msMapUrl || ch?.mapUrl };
      if (type === 'ms' || !type) {
        put('v_name', msVenue.v); put('v_addr', msVenue.a); put('v_map', msVenue.m);
      } else {
        if (type === 'kiso') { put('v_name', chSettings.kisoVenue || ch?.venue); put('v_addr', chSettings.kisoAddress); put('v_map', chSettings.kisoMapUrl); }
        else put('v_name', isNew ? form.venue : sp.venue);
        if (nextMs) { put('m_name', msVenue.v); put('m_addr', msVenue.a); put('m_map', msVenue.m); }
      }
    }
    return `${BASE}?${params.toString()}`;
  }, [isNew, form, sp, ch, chEmail, chSettings]);

  const displayName  = isNew ? form.speakerName : sp.speakerName;
  const displayDate  = isNew ? form.seminarDate : sp.seminarDate;
  const displayEmail = isNew ? form.email       : sp.email;

  const matDL = useMemo(() => {
    if (!displayDate) return '';
    const [y, m, d] = displayDate.split('-').map(Number);
    const dt = new Date(y, m - 1, d - 14);
    return formatDate(`${dt.getFullYear()}-${String(dt.getMonth()+1).padStart(2,'0')}-${String(dt.getDate()).padStart(2,'0')}`);
  }, [displayDate]);

  // 送信は合同事務局から。ただし対象単会が一目で分かるよう単会名・単会メールも併記
  const sig = `━━━━━━━━━━━━━━━━━\n倫理法人会 ${ch?.name || ''}単会\n（南部地区合同事務局が代理対応）\nMail：${SENDER_EMAIL}（合同事務局）${chEmail ? `\n　　　${chEmail}（${ch?.name}単会）` : ''}\n━━━━━━━━━━━━━━━━━`;

  const seminarType = isNew ? form.seminarType : sp.seminarType;
  const isKiso = seminarType === 'kiso';
  // 既存の行で翌朝MSだけ消したものは、翌朝MSの案内・入力欄を出さない
  const hasNextDayMs = isNew ? getHasNextDayMs(seminarType) : rowHasNextDayMs(sp);
  const isMs = !seminarType || seminarType === 'ms';
  // 種別ラベル（ms=モーニングセミナー / kiso=倫理経営基礎講座 / それ以外＝自主企画の自由入力名）
  const eventLabel = isKiso ? '倫理経営基礎講座' : isMs ? 'モーニングセミナー' : getSeminarType(seminarType).label;

  const msDateLine = useMemo(() => {
    if (!hasNextDayMs || !displayDate) return '';
    const [y, m, d] = displayDate.split('-').map(Number);
    const next = new Date(y, m - 1, d + 1);
    const nextStr = `${next.getFullYear()}-${String(next.getMonth()+1).padStart(2,'0')}-${String(next.getDate()).padStart(2,'0')}`;
    const no = msNumberOf(isNew ? form.chapterId : sp.chapterId, nextStr, chSettings.msBase, speakers);
    return `\n※ 翌日 ${formatDate(nextStr)} がモーニングセミナー${no?.number ? `（第${no.number}回）` : ''}です`;
  }, [hasNextDayMs, displayDate, isNew, form.chapterId, sp.chapterId, chSettings.msBase, speakers]);

  // 基礎講座・経営者の集いは「前夜」開催のため、単会の定例日（ch.dayName、＝翌朝MSの曜日）
  // をそのまま「毎週◯曜日」と書くと、この開催日自体の曜日と食い違って見える。
  // 開催日の曜日はformatDate側で正しく出るので、ここでは時間だけ添える。
  // モーニングセミナー・基礎講座以外（経営者の集い・倫理経営講演会・イブニング・自主企画）は
  // 開催ごとに時間・会場が変わるため、単会の定例時間にフォールバックせず
  // 必ず今回入力された開催時間・開催場所をそのまま使う。
  const scheduleNote = isKiso
    ? (chSettings.kisoTime || ch?.time || '')
    : isMs
      ? `毎週${ch?.dayName || ''}　${ch?.time || ''}`
      : ((isNew ? form.eventTime : sp.eventTime) || '');
  const venueNote = isKiso
    ? (chSettings.kisoVenue || ch?.venue || '')
    : isMs
      ? (ch?.venue || '')
      : ((isNew ? form.venue : sp.venue) || '');

  const msNo = isMs ? msNumberOf(isNew ? form.chapterId : sp.chapterId, displayDate, chSettings.msBase, speakers) : null;

  // 前夜開催（基礎講座・経営者の集いなど）は翌朝MSも同時にお願いするため、件名・本文に「及びMS」を付ける
  const subjectLabel = hasNextDayMs ? `${eventLabel}及びMS` : eventLabel;
  const bodyLabel    = hasNextDayMs ? `${eventLabel}及びモーニングセミナー` : eventLabel;

  // フォームの回答締切：講話月の2か月前の27日（チラシ締切＝前月10日に間に合わせるため）
  const answerDL = useMemo(() => {
    if (!displayDate) return null;
    const [y, m] = displayDate.split('-').map(Number);
    const dl = new Date(y, m - 1 - 2, 27);
    const str = `${dl.getFullYear()}-${String(dl.getMonth()+1).padStart(2,'0')}-27`;
    const now = new Date(); const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return { str, month: dl.getMonth() + 1, passed: dl < today };
  }, [displayDate]);
  const deadlineBlock = !answerDL ? '' : answerDL.passed
    ? `━━━━━━━━━━━━━━━━━━━━━━\n■ 至急ご回答ください\n━━━━━━━━━━━━━━━━━━━━━━\nチラシ作成の都合上、お早めに下記フォームからご回答いただけますと幸いです。\n\n`
    : `━━━━━━━━━━━━━━━━━━━━━━\n■ フォームのご回答締切：${formatDate(answerDL.str)}まで\n━━━━━━━━━━━━━━━━━━━━━━\nお手数ですが、上記の日までに下記フォームからご回答ください。\n\n`;
  const subjectHead = !answerDL ? '' : answerDL.passed ? '【至急】' : `【締切${answerDL.month}月27日】`;

  const mailSubject = useMemo(() =>
    `${subjectHead}【${ch?.name}単会 ${subjectLabel}】講師依頼のご確認`,
  [ch, subjectLabel, subjectHead]);

  // モーニングセミナーは、第◯回を依頼メールに明記する（初期値が未設定なら書かない）
  const msNoLine = msNo?.number ? `\n回　数：第${msNo.number}回` : '';
  // 基礎講座は、使うテキスト（第◯講）を依頼メールに明記する
  const kisoLine = isKiso ? `\nテキスト：${form.kisoNumber ? kisoTextOf({ kisoNumber: Number(form.kisoNumber) }) : '未定'}` : '';

  const mailBody = useMemo(() => {
    const photoLine = isKiso
      ? '① 講話タイトルのご連絡'
      : '① 顔写真のご送付（合同チラシ・当日資料に使用いたします）\n② 講話タイトルのご連絡';
    const numOffset = isKiso ? 1 : 2;
    return `${displayName || '　　　'} 様

このたびは、${ch?.name}単会 ${bodyLabel}の講師をお引き受けいただき、誠にありがとうございます。

${deadlineBlock}開催日：${displayDate ? formatDate(displayDate) : '　　　年　　月　　日'}（${scheduleNote}）
会　場：${venueNote}${msNoLine}${kisoLine}${msDateLine}

下記の内容をご確認・ご回答いただけますようお願いいたします。

【ご確認いただきたい内容】
${photoLine}
${String.fromCharCode(9311 + numOffset + 1)} 当日資料（レジュメ等）の有無
   ※「あり」の場合は ${matDL || '開催2週間前'} までにデータをご送付ください

▼ 下記フォームからまとめてご回答いただけます
──────────────────────
${formUrl}
──────────────────────

ご不明な点がございましたら、お気軽にご連絡ください。

${sig}`;
  }, [displayName, displayDate, ch, formUrl, matDL, sig, isKiso, msDateLine, bodyLabel, deadlineBlock, scheduleNote, venueNote, kisoLine, msNoLine]);

  const copyUrl  = useCallback(() => { navigator.clipboard?.writeText(formUrl).catch(()=>{}); showToast('フォームURLをコピーしました 📋'); markSent(); }, [formUrl, showToast, markSent]);
  const copyMail = useCallback(() => { navigator.clipboard?.writeText(`件名：${mailSubject}\n\n${mailBody}`).catch(()=>{}); showToast('メール文をコピーしました 📧'); markSent(); clearDraft(); onClose(); }, [mailSubject, mailBody, showToast, markSent, clearDraft, onClose]);
  const openMail = useCallback(() => { window.open(buildMailUrl(SENDER_EMAIL, displayEmail || '', mailSubject, mailBody, chEmail), '_blank'); markSent(); clearDraft(); onClose(); }, [displayEmail, mailSubject, mailBody, chEmail, markSent, clearDraft, onClose]);

  // 合同事務局アカウント自身（GASウェブアプリ）から確実に送信する
  const doSendViaOffice = useCallback(async () => {
    setSending(true);
    try {
      const res = await fetch(MAIL_SEND_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // プリフライトを避けるため text/plain で送る
        body: JSON.stringify({ token: MAIL_SEND_TOKEN, to: displayEmail, cc: chEmail, subject: mailSubject, body: mailBody }),
      });
      const data = await res.json().catch(() => null);
      if (!data?.ok) throw new Error(data?.error || `HTTP ${res.status}`);
      showToast('合同事務局から送信しました ✓');
      markSent(); clearDraft(); onClose();
    } catch (e) {
      showToast('⚠ 送信に失敗しました: ' + (e.message || ''));
      setConfirmingSend(false);
    } finally {
      setSending(false);
    }
  }, [displayEmail, chEmail, mailSubject, mailBody, showToast, markSent, clearDraft, onClose]);

  // 誤送信防止のため、送信ボタンを押すと下のメール本文プレビューを表示したまま
  // その場で「本当に送信するか」を尋ねる（内容を隠さない）
  const sendViaOffice = useCallback(() => {
    if (!displayEmail) { showToast('⚠ 講師のメールアドレスが未入力です'); return; }
    setConfirmingSend(true);
  }, [displayEmail, showToast]);

  // ── FAX用紙印刷（手書き提出用・セミナー種別ごと） ────────────────
  const printForm = useCallback(() => {
    printFaxForm({
      chapter: ch,
      seminarDate: displayDate,
      seminarType: isNew ? form.seminarType : sp.seminarType,
      chapterEmail: ch?.email,
      showToast,
    });
    markSent();
  }, [ch, displayDate, isNew, form, sp, showToast, markSent]);

  const LB   = { display:"block", fontSize:"clamp(12px,1.4vw,14px)", fontWeight:700, color:"#4527A0", marginBottom:3 };
  const INP2 = { width:"100%", border:"1px solid #CE93D8", borderRadius:6, padding:"7px 9px", fontSize:"clamp(12px,1.4vw,14px)", background:"#fff" };

  return (
    <div style={OV} role="presentation">
      <div role="dialog" aria-modal="true" aria-label="講話依頼確認フォーム作成" style={{ ...MOD, maxWidth:560 }} onClick={e => e.stopPropagation()}>
        <div style={MH}>📝 講話依頼確認フォーム作成</div>

        {isNew && restored && !generated && (
          <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", gap:8, background:"#FFF8E1", border:"1px solid #FFE082", borderRadius:8, padding:"8px 12px", marginTop:12, fontSize:"clamp(11px,1.3vw,13px)", color:"#8D6E00" }}>
            <span>📝 前回の入力を復元しました</span>
            <button style={{ background:"#fff", border:"1px solid #FFCA28", color:"#8D6E00", borderRadius:6, padding:"4px 10px", fontSize:"clamp(11px,1.3vw,13px)", fontWeight:700, cursor:"pointer", flexShrink:0 }} onClick={resetInput}>入力をクリア</button>
          </div>
        )}

        {isNew && !generated && (
          <div style={{ background:"linear-gradient(135deg,#EDE7F6,#F3E5F5)", border:"2px solid #7E57C2", borderRadius:12, padding:"18px 20px", marginTop:12 }}>
            <div style={{ fontSize:"clamp(13px,1.8vw,16px)", fontWeight:800, color:"#4527A0", marginBottom:14 }}>事務局入力項目</div>

            <label style={{ display:"flex", alignItems:"center", gap:8, background:"#FFF3E0", border:"1px solid #FFB74D", borderRadius:8, padding:"10px 12px", marginBottom:14, cursor:"pointer" }}>
              <input type="checkbox" checked={isKyukai} onChange={e => setIsKyukai(e.target.checked)} />
              <span style={{ fontSize:"clamp(12px,1.5vw,14px)", fontWeight:700, color:"#E65100" }}>この回は休会（単会自体が開催されない）</span>
            </label>

            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12 }}>
              <div style={{ gridColumn:"1/-1" }}>
                <label style={LB}>単会 *</label>
                <select style={INP2} value={form.chapterId} onChange={e => setForm(f => ({ ...f, chapterId: e.target.value }))}>
                  {CHAPTERS.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div style={{ gridColumn:"1/-1" }}>
                <label style={LB}>講話日 *</label>
                <input type="date" style={INP2} value={form.seminarDate} onChange={e => setForm(f => ({ ...f, seminarDate: e.target.value }))} />
              </div>
              <div style={{ gridColumn:"1/-1" }}>
                <label style={LB}>セミナー種別</label>
                {!isKyukai && !isKiso && (
                  <div style={{ fontSize:"clamp(11px,1.3vw,13px)", color:"#7E57C2", marginBottom:5, lineHeight:1.5 }}>
                    基礎講座の講師依頼は同時にMS依頼書も作成されます。MS依頼書の作成は不要です。
                  </div>
                )}
                {(() => {
                  const KNOWN = SEMINAR_TYPES.filter(x => x.id !== "other");
                  const isCustom = !!form.seminarType && !KNOWN.some(x => x.id === form.seminarType);
                  return (
                    <>
                      <select style={INP2} value={isCustom ? "other" : (form.seminarType || "")}
                        onChange={e => setForm(f => ({ ...f, seminarType: e.target.value }))}>
                        {KNOWN.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
                        <option value="other">自主企画（自由入力）</option>
                      </select>
                      {isCustom && (
                        <input type="text" style={{ ...INP2, marginTop:5 }}
                          placeholder="セミナー名を入力（例：新春特別講演会）"
                          value={form.seminarType === "other" ? "" : form.seminarType}
                          onChange={e => setForm(f => ({ ...f, seminarType: e.target.value || "other" }))} />
                      )}
                    </>
                  );
                })()}
              </div>

              {!isKyukai && isMs && (
                <div style={{ gridColumn:"1/-1" }}>
                  <MsNumberBox chapterId={form.chapterId} seminarDate={form.seminarDate} base={chSettings.msBase} speakers={speakers} onSaveBase={onSaveMsBase} />
                </div>
              )}
              {!isKyukai && isKiso && (
                <div style={{ gridColumn:"1/-1" }}>
                  <KisoNumberPicker value={form.kisoNumber} onChange={v => setForm(f => ({ ...f, kisoNumber: v }))} />
                </div>
              )}
              {!isKyukai && !isMs && !isKiso && (
                <>
                  <div style={{ gridColumn:"1/-1" }}>
                    <label style={LB}>開催場所</label>
                    <input type="text" style={INP2} placeholder="例：〇〇会館 2階ホール" value={form.venue} onChange={e => setForm(f => ({ ...f, venue: e.target.value }))} />
                  </div>
                  <div style={{ gridColumn:"1/-1" }}>
                    <label style={LB}>開催時間</label>
                    <input type="text" style={INP2} placeholder="例：PM7:00〜9:00" value={form.eventTime} onChange={e => setForm(f => ({ ...f, eventTime: e.target.value }))} />
                  </div>
                </>
              )}
              {!isKyukai && <>
                <div style={{ gridColumn:"1/-1" }}>
                  <label style={LB}>講師名 *</label>
                  <input type="text" style={INP2} placeholder="例：山田 太郎" value={form.speakerName} onChange={e => setForm(f => ({ ...f, speakerName: e.target.value }))} />
                </div>
                <div style={{ gridColumn:"1/-1" }}>
                  <label style={LB}>ふりがな</label>
                  <input type="text" style={INP2} placeholder="例：やまだ たろう" value={form.speakerKana} onChange={e => setForm(f => ({ ...f, speakerKana: e.target.value }))} />
                </div>
                <div style={{ gridColumn:"1/-1" }}>
                  <label style={LB}>法人会役職</label>
                  <input type="text" style={INP2} placeholder="例：会長・専任幹事・幹事 など" value={form.role} onChange={e => setForm(f => ({ ...f, role: e.target.value }))} />
                  <div style={{ fontSize:"clamp(11px,1.3vw,13px)", color:"#7E57C2", marginTop:3 }}>講話日当日の役職。分からなければ空欄で構いません（講師がフォームで入力します）</div>
                </div>
                <div style={{ gridColumn:"1/-1" }}>
                  <label style={LB}>所属法人会名</label>
                  <input type="text" style={INP2} placeholder="例：川口倫理法人会" value={form.speakerUnit} onChange={e => setForm(f => ({ ...f, speakerUnit: e.target.value }))} />
                </div>
                <div style={{ gridColumn:"1/-1" }}>
                  <label style={LB}>講師メールアドレス *</label>
                  <input type="email" style={INP2} placeholder="example@email.com" value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} />
                </div>
                <div style={{ gridColumn:"1/-1" }}>
                  <label style={LB}>前泊要否</label>
                  <select style={INP2} value={form.lodging} onChange={e => setForm(f => ({ ...f, lodging: e.target.value }))}>
                    <option value="不要">不要</option>
                    <option value="要">要（ホテルを手配する）</option>
                  </select>
                </div>
                <div style={{ gridColumn:"1/-1" }}>
                  <label style={LB}>領収証作成</label>
                  <select style={INP2} value={form.receiptNeeded} onChange={e => setForm(f => ({ ...f, receiptNeeded: e.target.value }))}>
                    <option value="要">要</option>
                    <option value="否">否</option>
                  </select>
                </div>
              </>}
            </div>
            {sameRow && !isKyukai && (
              <div role="alert" ref={el => el?.scrollIntoView({ block:'nearest' })} style={{ marginTop:16, background:"#FFEBEE", border:"2px solid #B71C1C", borderRadius:8, padding:"12px 14px", color:"#B71C1C", fontSize:"clamp(13px,1.6vw,15px)", lineHeight:1.7 }}>
                <div style={{ fontWeight:800 }}>⚠ {getChapter(sameRow.chapterId)?.name}単会　{formatDate(sameRow.seminarDate)}　{sameRow.speakerName} 氏の行がすでにあります。</div>
                <div style={{ fontWeight:700 }}>新しくフォームを作成するには、講師管理画面から {sameRow.speakerName} 氏の行を削除してください。</div>
                <div style={{ color:"#37474F", marginTop:4, fontSize:"clamp(12px,1.4vw,14px)" }}>同じURLを送り直すだけなら、その行の「その他 ▼」を開いて「📝 フォーム送付」を押してください。</div>
                {onGoToList && <button style={{ marginTop:8, background:"#fff", color:"#B71C1C", border:"1px solid #B71C1C", borderRadius:6, padding:"6px 12px", fontWeight:700, cursor:"pointer", fontSize:"clamp(12px,1.4vw,14px)" }} onClick={onGoToList}>講師管理画面を開く</button>}
              </div>
            )}
            <button
              style={{ marginTop:16, width:"100%", background: (canGenerate && !creating) ? (isKyukai ? "#E65100" : "#7E57C2") : "#B0BEC5", color:"#fff", border:"none", borderRadius:8, padding:"12px", fontSize:"clamp(13px,1.8vw,16px)", fontWeight:700, cursor: (canGenerate && !creating) ? "pointer" : "not-allowed" }}
              disabled={!canGenerate || creating}
              onClick={isKyukai ? handleRegisterKyukai : handleGenerate}>
              {isKyukai ? (creating ? '登録中...' : '休会として登録する') : (creating ? '作成中...' : 'フォームURLを生成する →')}
            </button>
          </div>
        )}

        {generated && (
          <div style={{ background:"linear-gradient(135deg,#EDE7F6,#F3E5F5)", border:"2px solid #7E57C2", borderRadius:12, padding:"20px 22px", marginTop:12 }}>
            <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:14 }}>
              <div style={{ background:"#7E57C2", color:"#fff", borderRadius:"50%", width:40, height:40, display:"flex", alignItems:"center", justifyContent:"center", fontSize:"clamp(20px,3vw,28px)", flexShrink:0 }}>📝</div>
              <div>
                <div style={{ fontSize:"clamp(16px,2.4vw,20px)", fontWeight:800, color:"#4527A0" }}>{displayName || '（名前未入力）'} 様への確認フォーム</div>
                <div style={{ fontSize:"clamp(12px,1.4vw,14px)", color:"#7E57C2", marginTop:2 }}>{ch?.name}単会　{displayDate ? formatDate(displayDate) : '日程未定'}{msNo?.number ? `　モーニングセミナー 第${msNo.number}回` : ''}</div>
              </div>
            </div>
            {!isNew && isKiso && (
              <div style={{ background:"#fff", borderRadius:8, padding:"10px 12px", marginBottom:12, border:"1px solid #CE93D8" }}>
                <KisoNumberPicker value={form.kisoNumber} onChange={v => { setForm(f => ({ ...f, kisoNumber: v })); updateSpeaker?.(sp.id, { kisoNumber: Number(v) }); }} />
                <div style={{ fontSize:"clamp(11px,1.3vw,13px)", color:"#9C27B0", marginTop:5 }}>※選ぶと自動で保存されます</div>
              </div>
            )}
            <div style={{ background:"#fff", borderRadius:8, padding:"10px 12px", marginBottom:12, border:"1px solid #CE93D8" }}>
              <div style={{ fontSize:"clamp(12px,1.4vw,14px)", color:"#9C27B0", fontWeight:700, marginBottom:4 }}>フォームURL</div>
              <div style={{ fontSize:"clamp(12px,1.4vw,14px)", color:"#37474F", wordBreak:"break-all", lineHeight:1.6 }}>{formUrl}</div>
            </div>
            <div style={{ marginBottom:12 }}>
              <div style={{ fontSize:"clamp(12px,1.4vw,14px)", color:"#7E57C2", fontWeight:700, marginBottom:4 }}>件名</div>
              <div style={{ fontSize:"clamp(12px,1.4vw,14px)", background:"#fff", border:"1px solid #CE93D8", padding:"7px 11px", borderRadius:6, marginBottom:8 }}>{mailSubject}</div>
              <div style={{ fontSize:"clamp(12px,1.4vw,14px)", color:"#7E57C2", fontWeight:700, marginBottom:4 }}>送付メール本文プレビュー</div>
              <pre style={{ background:"#fff", border:"1px solid #CE93D8", borderRadius:8, padding:12, fontSize:"clamp(12px,1.4vw,14px)", lineHeight:1.8, whiteSpace:"pre-wrap", maxHeight:200, overflowY:"auto" }}>{mailBody}</pre>
            </div>
            {MAIL_SEND_URL && (
              confirmingSend ? (
                <div style={{ background:"#FFF3E0", border:"1px solid #FFB74D", borderRadius:8, padding:"10px 12px", marginBottom:8 }}>
                  <div style={{ fontSize:"clamp(12px,1.6vw,15px)", fontWeight:700, color:"#7A4A00", marginBottom:8 }}>
                    ↑ 上の件名・本文の内容で、合同事務局（{SENDER_EMAIL}）から{displayName || displayEmail} 様へ送信します。よろしいですか？
                  </div>
                  <div style={{ display:"flex", gap:8 }}>
                    <button style={{ flex:1, background:"#fff", color:"#7A4A00", border:"1px solid #FFB74D", borderRadius:8, padding:"10px", fontSize:"clamp(12px,1.6vw,15px)", fontWeight:700, cursor:"pointer" }}
                      onClick={() => setConfirmingSend(false)} disabled={sending}>キャンセル</button>
                    <button style={{ flex:1, background: sending ? "#B39DDB" : "#2E7D32", color:"#fff", border:"none", borderRadius:8, padding:"10px", fontSize:"clamp(12px,1.6vw,15px)", fontWeight:800, cursor: sending ? "not-allowed" : "pointer" }}
                      onClick={doSendViaOffice} disabled={sending}>{sending ? '⏳ 送信中...' : '✓ 送信する'}</button>
                  </div>
                </div>
              ) : (
                <button
                  style={{ width:"100%", background:"#2E7D32", color:"#fff", border:"none", borderRadius:8, padding:"13px", fontSize:"clamp(13px,1.8vw,16px)", fontWeight:800, cursor:"pointer", marginBottom:8 }}
                  onClick={sendViaOffice}>
                  ✉ 合同事務局（{SENDER_EMAIL}）から直接送信
                </button>
              )
            )}
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:8 }}>
              <button style={{ background:"#7E57C2", color:"#fff", border:"none", borderRadius:8, padding:"11px", fontSize:"clamp(12px,1.4vw,14px)", fontWeight:700, cursor:"pointer" }} onClick={copyUrl}>📋 URLだけコピー</button>
              <button style={{ background: MAIL_SEND_URL ? "#fff" : "#4527A0", color: MAIL_SEND_URL ? "#4527A0" : "#fff", border: MAIL_SEND_URL ? "1px solid #B39DDB" : "none", borderRadius:8, padding:"11px", fontSize:"clamp(12px,1.4vw,14px)", fontWeight:700, cursor:"pointer" }} onClick={openMail} title="ブラウザで合同事務局アカウントにログイン済みの場合のみ、そのアカウントから送信されます">
                ✉ {getMailLabel(SENDER_EMAIL)}で開く{MAIL_SEND_URL ? "（要ログイン確認）" : "（合同事務局）"}
              </button>
              <button style={{ background:"#fff", color:"#4527A0", border:"2px solid #7E57C2", borderRadius:8, padding:"11px", fontSize:"clamp(12px,1.4vw,14px)", fontWeight:700, cursor:"pointer", gridColumn:"1/-1" }} onClick={copyMail}>📋 メール文ごとコピー（手動送信）</button>
            </div>
            <div style={{ fontSize:"clamp(11px,1.3vw,13px)", color:"#7E57C2", marginTop:6 }}>
              差出人：{SENDER_EMAIL}（合同事務局）{chEmail && <>　CC：{chEmail}（{ch?.name}単会）</>}
              {!chEmail && <div style={{ color:"#B71C1C", marginTop:2 }}>⚠ {ch?.name}単会のメールアドレスが未設定のため、単会にはCCされません（設定画面で登録してください）</div>}
              {!MAIL_SEND_URL && <div style={{ color:"#B71C1C", marginTop:2 }}>⚠ 下のボタンはブラウザが合同事務局アカウントにログイン済みの場合のみ、そのアカウントから送信されます。ログインしていない場合は自分個人のアカウントから送信されてしまうのでご注意ください。</div>}
            </div>

            {/* FAX用紙印刷（メールが使えない場合） */}
            <div style={{ marginTop:14, paddingTop:12, borderTop:"1px dashed #B39DDB" }}>
              <div style={{ fontSize:"clamp(11px,1.3vw,13px)", color:"#7E57C2", marginBottom:6, fontWeight:700, display:"flex", alignItems:"center", gap:6 }}>
                <span>📠 メール・URLが使えない場合</span>
              </div>
              <button
                style={{ width:"100%", background:"#fff", color:"#061B44", border:"2px solid #061B44", borderRadius:8, padding:"11px", fontSize:"clamp(12px,1.4vw,14px)", fontWeight:700, cursor:"pointer" }}
                onClick={printForm}>
                🖨 FAX用紙を印刷（{SEMINAR_TYPES.find(t => t.id === (isNew ? form.seminarType : sp.seminarType))?.label || ''}用）
              </button>
              <div style={{ fontSize:"clamp(11px,1.2vw,12px)", color:"#78909C", marginTop:5, lineHeight:1.6 }}>
                Webフォームと同じ全項目（プロフィール／講話内容／当日準備／宿泊／資料／領収証／写真使用範囲）を手書きで記入できる確認書を、<strong>セミナー種別に合わせて</strong>2枚に印刷します。<br/>
                依頼内容（単会・日時・会場）は事前印字されます。
              </div>
            </div>
          </div>
        )}

        <div style={{ display:"flex", justifyContent:"space-between", marginTop:12 }}>
          {isNew && generated && <button style={{ ...BC, background:"#EDE7F6", color:"#4527A0", border:"1px solid #B39DDB" }} onClick={() => setGenerated(false)}>← 入力に戻る</button>}
          <button style={{ ...BC, marginLeft:"auto" }} onClick={requestClose}>閉じる</button>
        </div>
      </div>
    </div>
  );
});
