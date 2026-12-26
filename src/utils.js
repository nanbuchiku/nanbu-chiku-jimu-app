import { CHAPTERS, ALL_CHAPTER, SEMINAR_TYPES, KISO_CHAPTER_TITLES } from './constants';

const FALLBACK_CHAPTER = { id:"", name:"不明", short:"?", color:"#98A2B3", accent:"#B0BEC5", light:"#FAFAFA", day:-1, dayName:"不明", venue:"", time:"" };
export const getChapter = id => (id === ALL_CHAPTER.id ? ALL_CHAPTER : CHAPTERS.find(c => c.id === id)) || FALLBACK_CHAPTER;
// 既知の種別はそのまま、未知の値（自主企画の自由入力テキスト）はラベルとして合成して返す
export const getSeminarType = id => {
  if (!id) return SEMINAR_TYPES[0];
  return SEMINAR_TYPES.find(t => t.id === id)
    || { id, label: id, short: id.slice(0, 2), color: "#78909C", venueFixed: false, hasLodging: "optional" };
};
// 「前夜開催で、翌朝そのままモーニングセミナーとしても登録される」種別かどうか。
// カレンダー・メール文・確認書など、日付/曜日/翌日MSの有無を扱う箇所は必ずこれを使う。
// 新しい前夜開催タイプを増やす場合は SEMINAR_TYPES 側に nextDayMs:true を足すだけでよい。
export const hasNextDayMs = seminarType => !!getSeminarType(seminarType).nextDayMs;
// 前夜開催の行で「翌朝MSだけ消した」もの（基礎講座は残し、翌朝MSは出さない）。
// 印は speakerChecks._noNextDayMs（消した日時）。講師管理の翌朝MSカードの🗑で付き、基礎講座カードの「翌朝MSを戻す」で外れる。
export const isNextDayMsOff = sp => !!sp?.speakerChecks?._noNextDayMs;
// この行に翌朝MSがあるか（行ごとの判定。種別だけで決めず、翌朝MSを消した行は除く）
export const rowHasNextDayMs = sp => !!sp && hasNextDayMs(sp.seminarType) && !isNextDayMsOff(sp);
// 開催日の翌日（前夜開催の翌朝MSの日付）
export const nextDateStr = dateStr => {
  const d = new Date(dateStr + 'T00:00:00');
  d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
// 前夜＋翌朝MSの組み合わせで、翌朝MSに使うタイトル（別に入力がなければ前夜と同じ）
export const msTitleOf = sp => (sp?.msTopic || '').trim() || sp?.topic || '';
// 基礎講座のテキスト名（第◯講）。番号が未選択なら空
export const kisoTextOf = sp => {
  if (!sp?.kisoNumber) return '';
  const title = KISO_CHAPTER_TITLES[sp.kisoNumber - 1];
  return `第${sp.kisoNumber}講${title ? `　${title}` : ''}`;
};
// 前夜の確認書に出るタイトル（基礎講座は第◯講のテキスト名）
export const eveTitleOf = sp => (sp?.seminarType === 'kiso' ? (kisoTextOf(sp) || sp?.topic || '') : (sp?.topic || ''));
// 前夜と翌朝MSでタイトルが違うときだけ、両方を返す
export const titlePairOf = sp => {
  if (!rowHasNextDayMs(sp)) return null;
  const eve = eveTitleOf(sp), ms = msTitleOf(sp);
  return eve && ms && eve !== ms ? { eve, ms } : null;
};
// メール・LINEの演題の行
export const titleBoxLines = sp => {
  const pair = titlePairOf(sp);
  if (!pair) return [`演題「${sp?.topic || eveTitleOf(sp) || '（未定）'}」`];
  return [`${getSeminarType(sp.seminarType).label}「${pair.eve}」`, `モーニングセミナー「${pair.ms}」`];
};
// お礼メールの文中のタイトル
export const titlesInSentence = sp => {
  const pair = titlePairOf(sp);
  if (!pair) return `「${sp?.topic || eveTitleOf(sp) || '（未定）'}」`;
  return `${getSeminarType(sp.seminarType).label}の「${pair.eve}」、モーニングセミナーの「${pair.ms}」`;
};
// フリーメールの {講話テーマ} に入れる文字
export const titlesPlain = sp => {
  const pair = titlePairOf(sp);
  return pair ? `${pair.eve}（前夜）／${pair.ms}（翌朝MS）` : (sp?.topic || eveTitleOf(sp) || '');
};
// 翌朝MSのタイトルが前夜と別に入力されているか
export const hasSeparateMsTitle = sp =>
  rowHasNextDayMs(sp) && !!(sp.msTopic || '').trim() && (sp.msTopic || '').trim() !== (sp.topic || '').trim();
export const realToday = () => new Date();
export const toDateStr = d => {
  const dt = typeof d === 'string' ? new Date(d + 'T00:00:00') : d;
  return `${dt.getFullYear()}-${String(dt.getMonth()+1).padStart(2,'0')}-${String(dt.getDate()).padStart(2,'0')}`;
};

export const parseDate = s => s ? new Date(s + 'T00:00:00') : null;

// 倫理法人会の年度は9月始まり。今日を含む年度の開始日（YYYY-09-01）を返す
export const getFiscalYearStart = (today) => {
  const y = today.getMonth() >= 8 ? today.getFullYear() : today.getFullYear() - 1;
  return `${y}-09-01`;
};

// 期間フィルタの「月で絞り込む」選択肢を作る。過去はアプリ運用開始の2026年6月から、
// 未来は今日から12ヶ月先まで（valuePrefixは呼び出し側のvalue形式に合わせる。例: "cal:"）
export function buildMonthRanges(today, valuePrefix = "") {
  const opts = [];
  const start = new Date(2026, 5, 1); // 2026年6月
  const end = new Date(today.getFullYear(), today.getMonth() + 12, 1);
  for (let d = new Date(start); d <= end; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
    const y = d.getFullYear();
    const m = d.getMonth() + 1;
    const label = y === today.getFullYear() ? `${m}月` : `${y}年${m}月`;
    opts.push({ value: `${valuePrefix}${y}-${String(m).padStart(2, "0")}`, label });
  }
  return opts;
}

export const formatDate = d => {
  if (!d) return "";
  const dt = typeof d === "string" ? new Date(d + "T00:00:00") : d;
  return `${dt.getFullYear()}年${dt.getMonth()+1}月${dt.getDate()}日（${"日月火水木金土"[dt.getDay()]}）`;
};

export const getWeekDates = (base, offset = 0) => {
  const d = new Date(base);
  d.setDate(d.getDate() - d.getDay() + offset * 7);
  return Array.from({ length: 7 }, (_, i) => {
    const x = new Date(d); x.setDate(d.getDate() + i); return x;
  });
};

export const isSameDay = (a, b) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth()    === b.getMonth()    &&
  a.getDate()     === b.getDate();

// ── Supabase Storage パス生成（form.html と統一） ──────────────────
// ひらがな／カタカナ → ローマ字（Supabase Storage キーはASCIIのみ対応のため）
const KANA_ROMAJI = {
  'きゃ':'kya','きゅ':'kyu','きょ':'kyo','しゃ':'sha','しゅ':'shu','しょ':'sho',
  'ちゃ':'cha','ちゅ':'chu','ちょ':'cho','にゃ':'nya','にゅ':'nyu','にょ':'nyo',
  'ひゃ':'hya','ひゅ':'hyu','ひょ':'hyo','みゃ':'mya','みゅ':'myu','みょ':'myo',
  'りゃ':'rya','りゅ':'ryu','りょ':'ryo','ぎゃ':'gya','ぎゅ':'gyu','ぎょ':'gyo',
  'じゃ':'ja','じゅ':'ju','じょ':'jo','びゃ':'bya','びゅ':'byu','びょ':'byo',
  'ぴゃ':'pya','ぴゅ':'pyu','ぴょ':'pyo','ぢゃ':'ja','ぢゅ':'ju','ぢょ':'jo',
  'あ':'a','い':'i','う':'u','え':'e','お':'o',
  'か':'ka','き':'ki','く':'ku','け':'ke','こ':'ko',
  'さ':'sa','し':'shi','す':'su','せ':'se','そ':'so',
  'た':'ta','ち':'chi','つ':'tsu','て':'te','と':'to',
  'な':'na','に':'ni','ぬ':'nu','ね':'ne','の':'no',
  'は':'ha','ひ':'hi','ふ':'fu','へ':'he','ほ':'ho',
  'ま':'ma','み':'mi','む':'mu','め':'me','も':'mo',
  'や':'ya','ゆ':'yu','よ':'yo',
  'ら':'ra','り':'ri','る':'ru','れ':'re','ろ':'ro',
  'わ':'wa','を':'o','ん':'n',
  'が':'ga','ぎ':'gi','ぐ':'gu','げ':'ge','ご':'go',
  'ざ':'za','じ':'ji','ず':'zu','ぜ':'ze','ぞ':'zo',
  'だ':'da','ぢ':'ji','づ':'zu','で':'de','ど':'do',
  'ば':'ba','び':'bi','ぶ':'bu','べ':'be','ぼ':'bo',
  'ぱ':'pa','ぴ':'pi','ぷ':'pu','ぺ':'pe','ぽ':'po',
  'ぁ':'a','ぃ':'i','ぅ':'u','ぇ':'e','ぉ':'o',
};
export function kanaToRomaji(str) {
  if (!str) return '';
  let s = String(str).replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60))
                     .replace(/[\s　ー・]/g, '');
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const two = s.substr(i, 2);
    if (KANA_ROMAJI[two]) { out += KANA_ROMAJI[two]; i++; continue; }
    if (s[i] === 'っ') { const n = KANA_ROMAJI[s.substr(i+1,2)] || KANA_ROMAJI[s[i+1]] || ''; out += n[0] || ''; continue; }
    out += KANA_ROMAJI[s[i]] ?? '';
  }
  return out.toLowerCase();
}

/**
 * 講師ファイルの保存先パスを生成（form.html と完全に統一）
 * 例: `niizashiki/20260709/kotakitoshirou/photo.jpg`
 * @param {string} chapterId - 単会ID（'niizashiki' 等）
 * @param {string} seminarDate - 講演日（YYYY-MM-DD）
 * @param {string} speakerKana - 講師のふりがな（ローマ字変換に使用）
 * @param {string} speakerName - 講師名（ふりがな無い場合のフォールバック）
 * @param {'photo'|'doc1'|'doc2'} typeKey - ファイル種別
 * @param {string} ext - 拡張子（'jpg' 等、ドット無し）
 */
export function buildSpeakerStoragePath(chapterId, seminarDate, speakerKana, speakerName, typeKey, ext) {
  const d  = seminarDate ? seminarDate.replace(/-/g, '') : String(Date.now());
  const nm = kanaToRomaji(speakerKana)
    || (speakerName || '').replace(/[^\x21-\x7E]/g, '').replace(/\s/g, '').toLowerCase()
    || String(Date.now());
  const ch = (chapterId || 'unknown').replace(/[^\x21-\x7E]/g, '');
  return `${ch}/${d}/${nm}/${typeKey}.${ext}`;
}

export function extractStaffNotes(notes) {
  if (!notes) return '';
  return String(notes)
    .replace(/\\n/g, '\n') // 旧データの literal \n を正規化
    .replace(/【内容要約】\n[\s\S]*?(?=\n【|$)/g, '')
    .replace(/【MS内容要約】\n[\s\S]*?(?=\n【|$)/g, '')
    .replace(/【[^】]+】[^\n]*/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function extractMaterialLinks(notes) {
  if (!notes) return [];
  const normalized = String(notes).replace(/\\n/g, '\n');
  const out = [];
  const re = /【(資料\d+)】\s*(https?:\/\/\S+)/g;
  let m;
  while ((m = re.exec(normalized)) !== null) out.push({ label: m[1], url: m[2] });
  return out;
}

// 顔写真②③（1枚目は materialUrl、追加分は notes に【顔写真0N】として埋め込む）
export function extractPhotoLinks(notes) {
  if (!notes) return [];
  const normalized = String(notes).replace(/\\n/g, '\n');
  const out = [];
  const re = /【(顔写真\d+)】\s*(https?:\/\/\S+)/g;
  let m;
  while ((m = re.exec(normalized)) !== null) out.push({ label: m[1], url: m[2] });
  return out;
}

export function extractSummary(notes) {
  if (!notes) return '';
  const normalized = String(notes).replace(/\\n/g, '\n');
  const m = normalized.match(/【内容要約】\n([\s\S]*?)(?=\n【|$)/);
  return m ? m[1].trim() : '';
}

export function extractMsSummary(notes) {
  if (!notes) return '';
  const normalized = String(notes).replace(/\\n/g, '\n');
  const m = normalized.match(/【MS内容要約】\n([\s\S]*?)(?=\n【|$)/);
  return m ? m[1].trim() : '';
}

export function extractTag(notes, tagName) {
  if (!notes) return '';
  const normalized = String(notes).replace(/\\n/g, '\n');
  const m = normalized.match(new RegExp(`【${tagName}】([^\\n]*)`));
  return m ? m[1].trim() : '';
}

// 基礎講座・経営者の集いの翌朝MS分で、資料が前夜と別に用意された場合のみ【MS資料0N】として保存される
export function extractMsMaterialLinks(notes) {
  if (!notes) return [];
  const normalized = String(notes).replace(/\\n/g, '\n');
  const out = [];
  const re = /【(MS資料\d+)】\s*(https?:\/\/\S+)/g;
  let m;
  while ((m = re.exec(normalized)) !== null) out.push({ label: m[1], url: m[2] });
  return out;
}

// タスクのチェック状態を統一的に読むためのヘルパー
// 旧データ（true/false のみ）と新データ（{done,at,by,dest}）の両方を扱う
export function isTaskDone(checks, id) {
  const c = checks?.[id];
  return c === true || (c && typeof c === 'object' && c.done === true);
}
export function getTaskMeta(checks, id) {
  const c = checks?.[id];
  return (c && typeof c === 'object') ? c : null;
}
export function formatDateTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = n => String(n).padStart(2, '0');
  return `${d.getMonth()+1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// 毎月28日までに揃えたい「講師基本情報 7点セット」
export const SEVEN_SET_ITEMS = [
  { key: "seminarDate", label: "講話日" },
  { key: "speakerName", label: "名前" },
  { key: "materialUrl", label: "顔写真" },
  { key: "company",     label: "所属名" },
  { key: "topic",       label: "講話タイトル" },
  { key: "email",       label: "メールアドレス" },
  { key: "phone",       label: "電話番号" },
];

export function getSevenSetProgress(sp) {
  const items = SEVEN_SET_ITEMS.map(it => ({ ...it, done: !!String(sp?.[it.key] ?? "").trim() }));
  const done = items.filter(it => it.done).length;
  return { items, done, total: items.length };
}

// 単会自体が開催されない「休会」かどうか。カレンダー・チラシ管理などの見た目の
// 休会表示は、必ずこのステータス（status==='kyukai'）だけを根拠にすること。
// 「新役員・委員」「スピーチリレー」等は実在の講師がいないだけで単会自体は開催されるため、
// 休会表示に混ぜてはいけない（isPlaceholderSpeakerと混同すると誤って休会扱いになる）。
export function isKyukaiRecord(sp) {
  return sp?.status === 'kyukai';
}

// 講師名が「休会」「新役員・委員」等の特殊ケース（実在の講師がいないレコード）は、
// 依頼・宿泊・資料などのタスクチェックリストが意味を持たないため生成しない。
// ※これは見た目の休会表示とは別の判定。カレンダー等の表示にはisKyukaiRecordを使うこと。
const PLACEHOLDER_NAME_PATTERNS = ['休会', '新役員', '委員', 'スピーチリレー'];
export function isPlaceholderSpeaker(sp) {
  if (isKyukaiRecord(sp)) return true;
  const name = (sp?.speakerName || '').trim();
  return PLACEHOLDER_NAME_PATTERNS.some(p => name.includes(p));
}

export function buildSpeakerTasks(sp) {
  if (isPlaceholderSpeaker(sp)) return [];
  const tasks = [];
  const add = (id, label, category, extra) => tasks.push({ id, label, category, ...extra });
  const checks = sp.speakerChecks || {};

  // 送信手段（メール／LINE／FAX）を記録する専用タスクとして扱う（method: true）
  add("form_sent",   "講師依頼フォーム作成・送信", "依頼", { method: true });
  add("form_recvd",  "フォーム回答受領",          "依頼");
  add("doc_sent",    "確認書送付",               "依頼", { emailType: "confirm_doc" });

  if (sp.lodging && sp.lodging !== "不要" && sp.lodging !== "なし") {
    if (sp.lodging !== "あり（当日のみ）") {
      add("hotel_rsrv",   "ホテル予約完了",       "宿泊");
      add("hotel_conf",   "ホテル情報の共有",     "宿泊");
      add("hotel_paid",   "支払い完了",           "宿泊");
    }
    add("meetup_plan",   "待ち合わせ場所の相談",   "宿泊");
    add("pickup_plan",   "お迎え担当手配",         "宿泊");
    add("hotel_greeting","会長からの挨拶連絡",     "宿泊");
  }

  // 顔写真・資料は別々に届く可能性があり、かつ「単会」宛か「合同事務局」宛かが
  // わかりにくいため、受領時に宛先を記録する専用タスクとして扱う（receipt: true）
  add("photo_received",    "顔写真受領",         "資料", { receipt: true });
  add("photo_checked",     "顔写真の内容確認",   "資料");
  if (getTaskMeta(checks, "photo_received")?.dest === "office") {
    add("photo_shared",    "顔写真を単会へ共有", "資料");
  }
  add("material_received", "資料受領",           "資料", { receipt: true });
  add("material_checked",  "資料の内容確認",     "資料");
  if (getTaskMeta(checks, "material_received")?.dest === "office") {
    add("material_shared", "資料を単会へ共有",   "資料");
  }
  if (sp.printRequired && !sp.printRequired.startsWith("不要")) {
    add("print_done", "資料印刷完了",             "資料");
  }
  add("material_check", "資料有無・印刷要否などの確認", "資料");

  // 講師管理画面の「宣伝・ご案内」「前日リマインダー」メールをその場で開くボタン付きタスク
  // （emailType: EmailModalのdefaultTypeとして渡す）
  add("contact_speaker", "セミナーの宣伝",              "前日まで", { emailType: "promo" });
  add("reminder_sent",   "前日リマインダーのメール",     "前日まで", { emailType: "reminder" });
  add("receipt_issued",  "領収証発行（スマイル）",       "前日まで");
  add("app_reception_ready", "倫理アプリ受付準備（ゲスト登録・会員前日まで受付など）", "前日まで");
  add("venue_ready", "会場準備・当日連絡", "前日まで");

  add("receipt_confirmed", "領収証受領内容確認",         "講話後");
  add("thanks_sent",       "講師へのお礼メール",         "講話後", { emailType: "thanks" });
  add("prefecture_report", "県ポータルサイトへ参加人数入力", "講話後");
  add("app_attendee_check","倫理アプリの参加者一覧確認", "講話後");
  add("guest_thanks",      "ゲストへお礼と次回のお知らせ", "講話後");

  return tasks;
}

// 講話月から逆算した期限ルール（例：11月分講師なら 9/20・9/28・9/30・10/5・10/15）。
// 「講話月の何ヶ月前の何日か」で持つので、月が変わっても自動でずれる。
// mode: "before3" = 期限の3日前〜当日に警告／"exact" = その日だけ特別警告（責任移行の合図など）
const DEADLINE_RULES = [
  { taskIds: ["form_sent", "hotel_rsrv"],              monthOffset: -2, day: 20, mode: "before3" },
  { taskIds: ["form_recvd"],                           monthOffset: -2, day: 28, mode: "before3" },
  { taskIds: ["form_recvd"],                           monthOffset: -2, day: 30, mode: "exact", escalate: true },
  { taskIds: ["photo_received", "material_received"],  monthOffset: -1, day: 5,  mode: "before3" },
  { taskIds: ["photo_received", "material_received"],  monthOffset: -1, day: 15, mode: "before3" },
];

// 講師の講話日と（シミュレート可能な）本日を比較し、タスクIDごとに
// "escalate"（当日のみの特別警告）／"warn"（3日前からの警告）を返す。該当なしはキー自体が無い。
export function getSpeakerDeadlineFlags(sp, today) {
  const flags = {};
  if (!sp.seminarDate) return flags;
  const seminar = parseDate(sp.seminarDate);
  // todayは時刻付き（new Date()）で渡ってくるため、真夜中基準のdeadlineとの差が
  // 時刻によって前後にずれてしまう。日付だけで比較できるよう正規化する。
  const todayMidnight = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  DEADLINE_RULES.forEach(rule => {
    const deadline = new Date(seminar.getFullYear(), seminar.getMonth() + rule.monthOffset, rule.day);
    const diffDays = Math.round((deadline - todayMidnight) / 86400000);
    const hit = rule.mode === "exact" ? diffDays === 0 : (diffDays >= 0 && diffDays <= 3);
    if (!hit) return;
    const level = rule.escalate ? "escalate" : "warn";
    rule.taskIds.forEach(id => {
      if (flags[id] !== "escalate") flags[id] = level;
    });
  });
  return flags;
}

// ── モーニングセミナーの「第◯回」 ─────────────────────────────
// 単会ごとの初期値（ある開催日＝第N回）から、単会の曜日の週ごとに1つずつ数える。
// 休会として登録した日（status==='kyukai'）は数えない。
// 戻り値: { number } ／ 休会の日なら { kyukai:true } ／ 数えられないときは null
export function msNumberOf(chapterId, dateStr, base, speakers) {
  const baseNo = Number(base?.number);
  if (!base?.date || !Number.isInteger(baseNo) || baseNo <= 0 || !dateStr) return null;
  const ch = CHAPTERS.find(c => c.id === chapterId);
  if (!ch) return null;
  const DAY = 86400000;
  const toDay = s => { const [y, m, d] = String(s).split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / DAY); };
  const t = toDay(dateStr), b = toDay(base.date);
  if (!Number.isFinite(t) || !Number.isFinite(b)) return null;
  const kyukaiDays = new Set((speakers || [])
    .filter(s => s.chapterId === chapterId && s.status === 'kyukai' && s.seminarDate)
    .map(s => toDay(s.seminarDate)));
  if (kyukaiDays.has(t)) return { kyukai: true };
  if (t === b) return { number: baseNo };
  // lo〜hi の間（両端は含まない）にある、単会の曜日で休会でない日を数える
  const lo = Math.min(t, b), hi = Math.max(t, b);
  const weekdayOf = day => (day + 4) % 7; // 1970-01-01 は木曜（4）
  let d = lo + 1;
  while (weekdayOf(d) !== ch.day) d++;
  let held = 0;
  for (; d < hi; d += 7) if (!kyukaiDays.has(d)) held++;
  const number = t > b ? baseNo + held + 1 : baseNo - held - 1;
  return number > 0 ? { number } : null;
}

// 一覧・カード・CSVで何行もまとめて「第◯回」を出すための関数を作る。
// 休会の行だけを単会ごとに先に取り出しておき、1行ごとに全講師を見直さないようにする。
// 戻り値の関数: (行) → 数字 ／ MSでない・初期値が未設定・休会なら null
export function makeMsNumberer(chapterSettings, speakers) {
  const kyukaiByCh = {};
  for (const s of speakers || []) {
    if (s?.status === 'kyukai') (kyukaiByCh[s.chapterId] ||= []).push(s);
  }
  return (chapterId, type, dateStr) => {
    if ((type || 'ms') !== 'ms' || !dateStr) return null;
    const base = chapterSettings?.[chapterId]?.msBase;
    const r = msNumberOf(chapterId, dateStr, base, kyukaiByCh[chapterId]);
    return r?.number || null;
  };
}
