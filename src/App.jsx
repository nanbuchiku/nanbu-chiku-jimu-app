import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { CHAPTERS, DISTRICT_ID } from './constants';
import { db, fromDB, toDB, toDBPatch, taskFromDB, taskToDB, emailFromDB, safeInsertTask, safeInsertTasks, safeUpdateTask } from './lib/supabase';
import { diffFields, mergeSpeakerChecks, promoteExtraPhoto, markManualReceipt } from './lib/speakerPatch';
import { getChapter, formatDate, getWeekDates, realToday, buildSpeakerTasks, toDateStr, getSeminarType, hasNextDayMs, rowHasNextDayMs, titleBoxLines, nextDateStr, msTitleOf } from './utils';
import { findSameSpeaker, hasSpeakerAnswer } from './lib/speakerGuard';
import { OV, MOD, MH, BC, BG, BP } from './styles';
import { initFontScale, applyFontScale, SCALE_OPTIONS, getCurrentScale } from './lib/fontScale';
import Dashboard from './components/Dashboard';
import CalendarView from './components/CalendarView';
import SpeakersView from './components/SpeakersView';
import FormURLModal from './components/FormURLModal';
import EmailModal from './components/EmailModal';
import DocumentView from './components/DocumentView';
import TasksView from './components/TasksView';
import RankingView from './components/RankingView';
import SpeakerTasksView from './components/SpeakerTasksView';
import SpeakerContactView from './components/SpeakerContactView';
import FlyerView from './components/FlyerView';
import SpeakerForm from './components/SpeakerForm';
import ErrorBoundary from './components/ErrorBoundary';
import SettingsModal from './components/SettingsModal';
import RecordCompareModal from './components/RecordCompareModal';
import FormInboxModal from './components/FormInboxModal';
import { markLatest, reflectionStatus, buildApplyPatch, buildNewRow } from './lib/formInbox';
import LoginPage from './components/LoginPage';
import ResetPasswordPage from './components/ResetPasswordPage';

// 削除の確認画面に出す、対象の行の表示（誰を消すのかを必ず見せる）
const speakerDeleteLabel = sp =>
  `${getChapter(sp.chapterId)?.name || ''}単会　${sp.seminarDate ? formatDate(sp.seminarDate) : '日付未定'}　${sp.speakerName || '（名前なし）'} 様`;
const ANSWER_WARNING = 'この行には、講師のフォーム回答や入力内容が入っています。削除すると一覧から消えます。';

// 講師フォームの確認メールで単会へCCするため、単会の代表メールをメール送信側(GAS)へ預ける
const MAIL_SEND_URL   = import.meta.env.VITE_MAIL_SEND_URL || '';
const MAIL_SEND_TOKEN = import.meta.env.VITE_MAIL_SEND_TOKEN || '';

// 単会設定のデフォルト値（localStorage / Supabase Storage に保存済みデータがない場合のフォールバック）
const DEFAULT_CHAPTER_SETTINGS = {
  todawarabi: {
    name:"とだわらび", msVenue:"戸田市商工会館", msAddress:"戸田市上戸田１−２１−２３",
    msStation:"", msMapUrl:"https://share.google/LBrDQ6899ccNm89hv",
    msParking:"", msVenueTel:"０４８−４４１−２６１７",
    kisoVenue:"", kisoAddress:"", kisoMapUrl:"", kisoTextChapter:"",
    hotelName:"", hotelTel:"", hotelAddress:"", hotelStation:"", hotelParking:"", hotelMapUrl:"",
    contactPerson:"", contactTel:"", chapterEmail:"",
  },
  kawaguchi_east: {
    name:"川口東", msVenue:"川口緑化センター　樹里安", msAddress:"川口安行領家８４４−２",
    msStation:"", msMapUrl:"https://share.google/7QSKHBQCh0the5Cb7",
    msParking:"", msVenueTel:"―",
    kisoVenue:"", kisoAddress:"", kisoMapUrl:"", kisoTextChapter:"",
    hotelName:"", hotelTel:"", hotelAddress:"", hotelStation:"", hotelParking:"", hotelMapUrl:"",
    contactPerson:"", contactTel:"", chapterEmail:"",
  },
  niizashiki: {
    name:"新座・志木", msVenue:"CKスクエア新座　６F", msAddress:"新座市野火止５−２−１０（駐車場：４F無料）",
    msStation:"", msMapUrl:"https://share.google/rSXTQ2jqiGDttsCyE",
    msParking:"４F無料", msVenueTel:"―",
    kisoVenue:"", kisoAddress:"", kisoMapUrl:"", kisoTextChapter:"3",
    hotelName:"東横イン志木東口", hotelTel:"", hotelAddress:"", hotelStation:"志木駅 徒歩2分", hotelParking:"有料駐車場あり", hotelMapUrl:"",
    contactPerson:"小林靖会長", contactTel:"", chapterEmail:"nizashikirinri@gmail.com",
  },
  asaka: {
    name:"朝霞市", msVenue:"浜崎会館　２Fホール（氷川神社境内）", msAddress:"朝霞市浜崎３丁目９番地",
    msStation:"", msMapUrl:"https://maps.app.goo.gl/phdDu7hZSuUbmErN6",
    msParking:"", msVenueTel:"―",
    kisoVenue:"", kisoAddress:"", kisoMapUrl:"", kisoTextChapter:"",
    hotelName:"", hotelTel:"", hotelAddress:"", hotelStation:"", hotelParking:"", hotelMapUrl:"",
    contactPerson:"", contactTel:"", chapterEmail:"",
  },
  kawaguchi: {
    name:"川口市", msVenue:"元郷四丁目町会会館", msAddress:"川口市元郷４丁目１２−２（駐車場：（株）もといち　川口市元郷４−８−２４）",
    msStation:"", msMapUrl:"https://share.google/nIYPjDL6MsMpt1ek8",
    msParking:"（株）もといち　川口市元郷４−８−２４", msVenueTel:"―",
    kisoVenue:"", kisoAddress:"", kisoMapUrl:"", kisoTextChapter:"",
    hotelName:"", hotelTel:"", hotelAddress:"", hotelStation:"", hotelParking:"", hotelMapUrl:"",
    contactPerson:"", contactTel:"", chapterEmail:"",
  },
};

// 管理者（合同事務局・地区長）: 全単会が見える
const ADMIN_EMAILS = [
  'rinri.nanbu@gmail.com',        // 合同事務局
  'g-forever.ryu@ezweb.ne.jp',    // 髙橋竜一（南部地区 地区長）
  'hosina0447@gmail.com',         // 開発者（管理者ビュー確認用）
];

// 外部業者（印刷会社など）: チラシ管理タブのみ閲覧・ダウンロード可能（編集権限なし）
const VENDOR_EMAILS = [
  't-tanaka@design-cocoro.com', // 印刷業者（デザインここる）
];

// 個人ログイン → 所属単会の対応表（自分の単会だけが見える）
// 新しい利用者を追加したら、メール(小文字)と単会IDをここに追記する。
// 単会ID: todawarabi / kawaguchi_east / niizashiki / asaka / kawaguchi
const USER_CHAPTER_MAP = {
  'nekonimatatabi39@gmail.com':  'kawaguchi',      // 須藤佳子（川口）
  'nagatsuma@li-go.jp':          'kawaguchi',      // 長妻（川口）
  'info@junmarriage.com':        'kawaguchi',      // （川口）
  '3minami373minami3@gmail.com': 'kawaguchi_east', // 松田見奈美（川口東）
  'nagatakeyoshimasa@gmail.com': 'kawaguchi_east', // 長竹嘉昌（川口東）
  'nakada45034503@gmail.com':    'kawaguchi_east', // 中田ひろし（川口東）
  'y.yukiyama@gmail.com':        'kawaguchi_east', // 雪山靖（川口東）
  'ohkih4701@gmail.com':         'kawaguchi_east', // 大木ひろみ（川口東）
  'hirotatsu@legitemblem.jp':    'kawaguchi_east', // 佐野弘達（川口東・副事務長）
  'nishii@westoc.co.jp':         'todawarabi',     // 西井正憲（とだわらび）
  'kishida.e@gmail.com':         'todawarabi',     // 岸田悦男（とだわらび）
  'hirosisisi72@gmail.com':      'todawarabi',     // 木之下寛（とだわらび）
  'wajta0713@gmail.com':         'todawarabi',     // 和知幸子（とだわらび）
  'tk@clean-city.co.jp':         'todawarabi',     // 小林達広（とだわらび）
  'tae@ultra-communication.com': 'todawarabi',     // 深井多恵（とだわらび）
  'ogi67tkys41@gmail.com':       'asaka',          // 荻山隆義（朝霞）
  'shono@space-craft.jp':        'asaka',          // 正能秀昭（朝霞）
  'far.mor.baby@gmail.com':      'asaka',          // 小澤美智子（朝霞）
  'k.nakkar01123@gmail.com':     'asaka',          // 中山翔（朝霞）
  'nagumo@mycar-sanki.com':      'asaka',          // 名雲さん（朝霞）
  'ogajun0317@gmail.com':        'niizashiki',     // 小笠原順子（新座志木）
  'finecorporation1@gmail.com':  'niizashiki',     // 小林靖（新座志木）
  'nizashikirinri@gmail.com':    'niizashiki',     // 新座志木 事務局
  // 各単会 事務局アカウント
  'toda@rinri-saitama.org':             'todawarabi',     // とだわらび 事務局
  'kawaguchihigasi@rinri-saitama.org':  'kawaguchi_east', // 川口東 事務局
  'kawaguchi@rinri-saitama.org':        'kawaguchi',      // 川口 事務局
  // 開発者用 単会ビュー確認アカウント（Gmail +エイリアス。全て hosina0447@gmail.com に届く）
  'hosina0447+kawaguchi@gmail.com':     'kawaguchi',
  'hosina0447+kawaguchieast@gmail.com': 'kawaguchi_east',
  'hosina0447+todawarabi@gmail.com':    'todawarabi',
  'hosina0447+asaka@gmail.com':         'asaka',
  'hosina0447+niizashiki@gmail.com':    'niizashiki',
};

// タスク完了時に記録する「誰が」の表示名（名字）。未登録のメールはローカル部を使う。
const USER_NAMES = {
  'rinri.nanbu@gmail.com':        '事務局',
  'g-forever.ryu@ezweb.ne.jp':    '髙橋',
  'hosina0447@gmail.com':         '管理者',
  't-tanaka@design-cocoro.com':   '田中',
  'nekonimatatabi39@gmail.com':   '須藤',
  'nagatsuma@li-go.jp':           '長妻',
  '3minami373minami3@gmail.com':  '松田',
  'nagatakeyoshimasa@gmail.com':  '長竹',
  'nakada45034503@gmail.com':     '中田',
  'y.yukiyama@gmail.com':         '雪山',
  'ohkih4701@gmail.com':          '大木',
  'hirotatsu@legitemblem.jp':     '佐野',
  'nishii@westoc.co.jp':          '西井',
  'kishida.e@gmail.com':          '岸田',
  'hirosisisi72@gmail.com':       '木之下',
  'wajta0713@gmail.com':          '和知',
  'ogi67tkys41@gmail.com':        '荻山',
  'shono@space-craft.jp':         '正能',
  'far.mor.baby@gmail.com':       '小澤',
  'k.nakkar01123@gmail.com':      '中山',
  'nagumo@mycar-sanki.com':       '名雲',
  'ogajun0317@gmail.com':         '小笠原',
  'finecorporation1@gmail.com':   '小林',
  'nizashikirinri@gmail.com':     '新座志木事務局',
  'toda@rinri-saitama.org':             'とだわらび事務局',
  'kawaguchihigasi@rinri-saitama.org':  '川口東事務局',
  'kawaguchi@rinri-saitama.org':        '川口市事務局',
};
function getActorName(email) {
  const addr = (email || '').toLowerCase();
  return USER_NAMES[addr] || addr.split('@')[0] || '不明';
}

export default function App() {
  const [authUser, setAuthUser] = useState(undefined); // undefined=loading, null=未認証
  const [passwordRecovery, setPasswordRecovery] = useState(false);

  useEffect(() => {
    db.auth.getSession().then(({ data: { session } }) => {
      setAuthUser(session?.user ?? null);
    });
    const { data: { subscription } } = db.auth.onAuthStateChange((_event, session) => {
      setAuthUser(session?.user ?? null);
      // パスワード再設定メールのリンクから戻ってきた場合は、通常ログインではなく
      // 新パスワード設定画面を挟む（そのまま普段の画面に入れてしまうと再設定にならない）
      if (_event === 'PASSWORD_RECOVERY') setPasswordRecovery(true);
    });
    return () => subscription.unsubscribe();
  }, []);

  const [fontScale, setFontScale] = useState(() => initFontScale());

  const changeFontScale = useCallback((key) => {
    applyFontScale(key);
    setFontScale(key);
  }, []);

  const [tab, setTabRaw] = useState(() => {
    try {
      const hash = window.location.hash.slice(1);
      if (["dashboard","calendar","speakers","document","sptasks","contact","flyer","tasks","ranking"].includes(hash)) return hash;
      return localStorage.getItem('lastTab') || "dashboard";
    } catch { return "dashboard"; }
  });
  const setTab = useCallback(t => {
    setTabRaw(t);
    try { localStorage.setItem('lastTab', t); } catch {}
    try { window.location.hash = t; } catch {}
  }, []);

  useEffect(() => {
    const onHash = () => {
      const hash = window.location.hash.slice(1);
      if (["dashboard","calendar","speakers","document","sptasks","contact","flyer","tasks","ranking"].includes(hash)) setTab(hash);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const [speakers,    setSpeakers]   = useState(() => { try { const c = localStorage.getItem('cachedSpeakers'); return c ? JSON.parse(c) : []; } catch { return []; } });
  const [tasks,       setTasks]      = useState(() => { try { const c = localStorage.getItem('cachedTasks'); return c ? JSON.parse(c) : []; } catch { return []; } });
  const [emails,      setEmails]     = useState([]);
  const [loading,     setLoading]    = useState(() => { try { return !localStorage.getItem('cachedSpeakers'); } catch { return true; } });
  const [loadError,   setLoadError]  = useState(null);
  const [lastUpdated, setLastUpdated]= useState(null);
  const [weekOffset,  setWeekOffset] = useState(0);
  const [showForm,    setShowForm]   = useState(false);
  const [editSpeaker, setEditSpeaker]= useState(null);
  const [docSpeaker,  setDocSpeaker] = useState(null);
  const [filterCh,    setFilterCh]   = useState(() => { try { return localStorage.getItem('spFilterCh') || "all"; } catch { return "all"; } });
  const [filterSt,    setFilterSt]   = useState(() => { try { return localStorage.getItem('spFilterSt') || "all"; } catch { return "all"; } });
  const [lineModal,   setLineModal]  = useState(null);
  const [emailModal,  setEmailModal] = useState(null);
  const [formUrlModal,setFormUrlModal]=useState(undefined);
  const [newTask,     setNewTask]    = useState({ title:"", chapterId:"kawaguchi", dueDate:"", priority:"medium", url:"" });
  const [toast,          setToast]         = useState(null);
  const [isSaving,       setIsSaving]      = useState(false);
  const [confirm,        setConfirm]       = useState(null);
  const [restoreModal,   setRestoreModal]  = useState(null); // バックアップ復元プレビュー用
  const [compareModal,   setCompareModal]  = useState(null); // レコード見比べ（統合／重複削除）用
  const [showHelp,       setShowHelp]      = useState(false);
  const [showTutorial,   setShowTutorial]  = useState(() => { try { return localStorage.getItem('tutorial_visible') === '1'; } catch { return false; } });
  const toggleTutorial = useCallback(() => {
    setShowTutorial(v => {
      const next = !v;
      try { localStorage.setItem('tutorial_visible', next ? '1' : '0'); } catch {}
      return next;
    });
  }, []);
  const closeTutorial = useCallback(() => {
    setShowTutorial(false);
    try { localStorage.setItem('tutorial_visible', '0'); } catch {}
  }, []);
  const [isOnline,       setIsOnline]      = useState(() => navigator.onLine);
  const [refreshing,     setRefreshing]    = useState(false);
  const [chapterSettings,setChSettings]   = useState(() => {
    try {
      const c = localStorage.getItem('chapterSettings');
      const saved = c ? JSON.parse(c) : {};
      // 各単会: デフォルト値 → 保存済み値 の順でマージ（保存済みが優先）
      const merged = {};
      CHAPTERS.forEach(ch => {
        merged[ch.id] = { ...(DEFAULT_CHAPTER_SETTINGS[ch.id] || {}), ...(saved[ch.id] || {}) };
      });
      return merged;
    } catch { return DEFAULT_CHAPTER_SETTINGS; }
  });
  const [settingsLoaded, setSettingsLoaded]= useState(false); // DBから単会設定を読み込み済みか
  // フォーム回答の一覧（講師フォームの入力の保管表 form_submissions）
  const [submissions, setSubmissions] = useState([]);
  const [subsError,   setSubsError]   = useState(null);
  const [subsLoading, setSubsLoading] = useState(false);
  const [inboxOpen,   setInboxOpen]   = useState(false);
  const [settingsOpen,   setSettingsOpen]  = useState(false);
  const [settingsSaving, setSettingsSaving]= useState(false);
  const [pwModal, setPwModal] = useState(false);
  const [windowWidth,    setWindowWidth]   = useState(() => window.innerWidth);
  const [mobileDrawer,   setMobileDrawer]  = useState(false);

  // ユーザー権限判定: admin（合同事務局）or chapter（単会）
  const userRole = useMemo(() => {
    if (!authUser) return null;
    const addr = (authUser.email || '').toLowerCase();
    if (VENDOR_EMAILS.includes(addr)) return { role: 'vendor', chapterId: null };
    if (ADMIN_EMAILS.includes(addr)) return { role: 'admin', chapterId: null };
    if (USER_CHAPTER_MAP[addr]) return { role: 'chapter', chapterId: USER_CHAPTER_MAP[addr] };
    for (const [chId, s] of Object.entries(chapterSettings)) {
      if (s.chapterEmail && s.chapterEmail.toLowerCase() === addr) return { role: 'chapter', chapterId: chId };
    }
    return { role: 'admin', chapterId: null };
  }, [authUser, chapterSettings]);

  const isAdmin = userRole?.role === 'admin';
  const scopeChapter = userRole?.role === 'chapter' ? userRole.chapterId : null;
  const currentUserName = useMemo(() => getActorName(authUser?.email), [authUser]);

  // 講師管理カードの「☑ タスク」から講師タスク画面へ遷移した際に、対象カードを開いて表示するため
  const [focusSpeakerId, setFocusSpeakerId] = useState(null);
  const onOpenSpeakerTasks = useCallback(sp => { setFocusSpeakerId(sp.id); setTab('sptasks'); }, [setTab]);

  // 単会ユーザーには自分の単会のデータのみを渡す（管理者は全件）
  const scopedSpeakers = useMemo(
    () => scopeChapter ? speakers.filter(s => s.chapterId === scopeChapter) : speakers,
    [speakers, scopeChapter]);
  const scopedTasks = useMemo(
    () => scopeChapter ? tasks.filter(t => t.chapterId === scopeChapter) : tasks,
    [tasks, scopeChapter]);

  const today     = useMemo(() => realToday(), []);
  const weekDates = useMemo(() => getWeekDates(today, weekOffset), [today, weekOffset]);

  const editBaseRef = useRef(null); // 編集画面を開いた時点の講師の内容（保存時に、変えた項目だけを見分けるため）
  const speakersRef = useRef(speakers);
  useEffect(() => { speakersRef.current = speakers; }, [speakers]);

  const tasksRef = useRef(tasks);
  useEffect(() => { tasksRef.current = tasks; }, [tasks]);

  useEffect(() => { try { localStorage.setItem('cachedSpeakers', JSON.stringify(speakers)); } catch {} }, [speakers]);
  useEffect(() => { try { localStorage.setItem('cachedTasks', JSON.stringify(tasks)); } catch {} }, [tasks]);

  useEffect(() => {
    const handler = () => setWindowWidth(window.innerWidth);
    window.addEventListener("resize", handler);
    return () => window.removeEventListener("resize", handler);
  }, []);

  const toastTimerRef = useRef(null);
  const showToast = useCallback((msg, opts) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    const t = typeof msg === "string" ? { msg } : msg;
    if (opts) Object.assign(t, opts);
    setToast(t);
    toastTimerRef.current = setTimeout(() => setToast(null), t.action ? 5000 : 3000);
  }, []);
  const showConfirm = useCallback((msg, onOk, okLabel) => setConfirm({ msg, onOk, okLabel }), []);

  const loadData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    else setRefreshing(true);
    try {
      const [{ data: spData, error: spErr }, { data: tkData, error: tkErr }, { data: emData }] = await Promise.all([
        db.from('speakers').select('*').eq('district_id', DISTRICT_ID).order('seminar_date'),
        db.from('tasks').select('*').eq('district_id', DISTRICT_ID).order('due_date'),
        db.from('rinri_emails').select('*').eq('district_id', 'nanbu').order('received_at', { ascending: false }).limit(50),
      ]);
      if (spErr) throw spErr;
      if (tkErr) throw tkErr;
      if (spData) { const mapped = spData.map(fromDB); setSpeakers(mapped); }
      if (tkData) {
        // DBのurlを優先、空ならlocalStorageキャッシュをフォールバック（スキーマキャッシュ再発時の保険）
        const cached = (() => { try { return JSON.parse(localStorage.getItem('cachedTasks')) || []; } catch { return []; } })();
        const urlMap = Object.fromEntries(cached.map(t => [t.id, t.url || '']));
        const mapped = tkData.map(taskFromDB).map(t => ({ ...t, url: t.url || urlMap[t.id] || '' }));
        setTasks(mapped);
      }
      if (emData) setEmails(emData.map(emailFromDB));
      setLastUpdated(new Date());
      if (silent) showToast("データを更新しました ✓");
    } catch (e) {
      if (silent) showToast("⚠ データ更新に失敗しました");
      else setLoadError(e.message || "データの読み込みに失敗しました");
    } finally {
      if (!silent) setLoading(false);
      else setRefreshing(false);
    }
  }, [showToast]);

  const loadSettings = useCallback(async () => {
    try {
      const { data, error } = await db.from('chapter_settings').select('chapter_id, settings');
      if (error || !data || data.length === 0) return;
      const merged = {};
      CHAPTERS.forEach(ch => {
        const row = data.find(r => r.chapter_id === ch.id);
        merged[ch.id] = {
          ...(DEFAULT_CHAPTER_SETTINGS[ch.id] || {}),
          ...(row?.settings || {}),
        };
      });
      setChSettings(merged);
      setSettingsLoaded(true);
      try { localStorage.setItem('chapterSettings', JSON.stringify(merged)); } catch {}
    } catch {}
  }, []);

  // 単会の代表メールが変わったときだけ、メール送信側(GAS)へ預け直す。
  // （講師フォームは未ログインでDBの設定を読めないため、古いURLの講師でも単会へCCできるようにする）
  useEffect(() => {
    if (!settingsLoaded || !MAIL_SEND_URL || !MAIL_SEND_TOKEN) return;
    const emails = {};
    CHAPTERS.forEach(ch => { emails[ch.id] = (chapterSettings[ch.id]?.chapterEmail || '').trim(); });
    const sig = JSON.stringify(emails);
    let last = null; try { last = localStorage.getItem('chEmailSynced'); } catch {}
    if (last === sig) return;
    fetch(MAIL_SEND_URL, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ token: MAIL_SEND_TOKEN, action: 'sync_chapter_emails', emails }),
    }).then(r => r.json()).then(d => { if (d?.ok) { try { localStorage.setItem('chEmailSynced', sig); } catch {} } }).catch(() => {});
  }, [settingsLoaded, chapterSettings]);

  const saveChapterSettings = useCallback(async (chapterId, data) => {
    setSettingsSaving(true);
    try {
      const next = { ...chapterSettings, [chapterId]: data };
      setChSettings(next);
      try { localStorage.setItem('chapterSettings', JSON.stringify(next)); } catch {}
      const { error } = await db.from('chapter_settings').upsert(
        { chapter_id: chapterId, settings: data, updated_at: new Date().toISOString() },
        { onConflict: 'chapter_id' }
      );
      if (error) throw error;
      showToast("設定を保存しました ✓");
      return true;
    } catch (e) {
      showToast("⚠ 設定の保存に失敗しました: " + (e?.message || ""));
      return false;
    } finally {
      setSettingsSaving(false);
    }
  }, [chapterSettings, showToast]);

  // モーニングセミナーの「第◯回」の初期値（ある開催日＝第N回）を単会設定に保存する。
  // 他の設定を古い内容で上書きしないよう、保存の直前にDBの最新の設定を読み直す。
  const saveMsBase = useCallback(async (chapterId, date, number) => {
    const { data, error } = await db.from('chapter_settings').select('settings').eq('chapter_id', chapterId).maybeSingle();
    if (error) { showToast("⚠ 設定を読み込めなかったため、保存しませんでした"); return false; }
    const current = data?.settings ? { ...(DEFAULT_CHAPTER_SETTINGS[chapterId] || {}), ...data.settings } : (chapterSettings[chapterId] || {});
    const msBase = { date, number: Number(number), setAt: new Date().toISOString(), setBy: currentUserName || authUser?.email || '' };
    return saveChapterSettings(chapterId, { ...current, msBase });
  }, [chapterSettings, saveChapterSettings, showToast, currentUserName, authUser]);

  useEffect(() => { if (authUser) { loadData(); loadSettings(); } }, [authUser]);

  // 単会ユーザーはフィルターを自分の単会に固定し、新規タスクの既定単会もそろえる
  useEffect(() => {
    if (userRole?.role === 'chapter' && userRole.chapterId) {
      setFilterCh(userRole.chapterId);
      setNewTask(t => ({ ...t, chapterId: userRole.chapterId }));
    }
  }, [userRole]);

  useEffect(() => {
    const channel = db.channel('app-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'speakers', filter: `district_id=eq.${DISTRICT_ID}` }, payload => {
        if (payload.eventType === 'INSERT') {
          const sp = fromDB(payload.new);
          if (!speakersRef.current.some(s => s.id === sp.id)) {
            const ch = getChapter(sp.chapterId);
            showToast(`📬 新規講師登録：${sp.speakerName || '（名前未入力）'} 様${ch ? `（${ch.name}）` : ''}`);
            setSpeakers(prev => [...prev, sp].sort((a,b) => (a.seminarDate||"").localeCompare(b.seminarDate||"")));
          }
        } else if (payload.eventType === 'UPDATE') {
          const sp = fromDB(payload.new);
          setSpeakers(prev => prev.map(s => s.id === sp.id ? sp : s));
        } else if (payload.eventType === 'DELETE') {
          setSpeakers(prev => prev.filter(s => s.id !== payload.old.id));
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks', filter: `district_id=eq.${DISTRICT_ID}` }, payload => {
        if (payload.eventType === 'INSERT') {
          const t = taskFromDB(payload.new);
          setTasks(prev => prev.some(x => x.id === t.id) ? prev : [...prev, t].sort((a,b) => (a.dueDate||"").localeCompare(b.dueDate||"")));
        } else if (payload.eventType === 'UPDATE') {
          const t = taskFromDB(payload.new);
          // DB側urlを優先、空ならローカルurlをフォールバック（万一スキーマキャッシュが再発した場合の保険）
          setTasks(prev => prev.map(x => x.id === t.id ? { ...t, url: t.url || x.url } : x));
        } else if (payload.eventType === 'DELETE') {
          setTasks(prev => prev.filter(x => x.id !== payload.old.id));
        }
      })
      .subscribe(status => {
        if (status === 'CHANNEL_ERROR') showToast('⚠ リアルタイム同期エラー。ページを再読み込みしてください');
      });
    return () => { db.removeChannel(channel); };
  }, []);

  useEffect(() => {
    const on = () => setIsOnline(true);
    const off = () => setIsOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);

  useEffect(() => {
    let lastRefresh = Date.now();
    const onFocus = () => {
      if (Date.now() - lastRefresh >= 5 * 60 * 1000) {
        lastRefresh = Date.now();
        loadData(true);
      }
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [loadData]);

  const updateSpeaker = useCallback(async (id, patch) => {
    const sp = speakersRef.current.find(s => s.id === id);
    if (!sp) return false;
    let updated = { ...sp, ...patch };
    // ── チラシに関わる項目が変わったら更新日時を記録（speaker_checksに相乗り）──
    const FLYER_FIELDS = ['speakerName','speakerKana','speakerUnit','role','company','companyRole','topic','seminarDate','materialUrl'];
    const norm = v => (v == null ? '' : String(v));
    const flyerChanged = FLYER_FIELDS.some(f => f in patch && norm(patch[f]) !== norm(sp[f]));
    const photoChanged = ('materialUrl' in patch) && norm(patch.materialUrl) !== norm(sp.materialUrl);
    if (flyerChanged) {
      const nowIso = new Date().toISOString();
      const checks = { ...(updated.speakerChecks || {}), _flyerUpdatedAt: nowIso };
      if (photoChanged) checks._photoUpdatedAt = nowIso;
      updated = { ...updated, speakerChecks: checks };
    }
    // 保存するのは、変えた項目だけ（全項目を書くと、古い画面のコピーが、講師のフォーム入力を空で上書きする）。
    const writePatch = { ...patch };
    if (flyerChanged) writePatch.speakerChecks = updated.speakerChecks;
    // チェック記録（speakerChecks）は、講師フォームが「入力済み」の印などを足すので、保存の直前にDBの最新を読み、
    // 自分が変えたキーだけを重ねる（古い画面の内容で、他のキーを消さない）
    if ('speakerChecks' in writePatch) {
      try {
        const { data: fresh } = await db.from('speakers').select('speaker_checks').eq('id', id).single();
        if (fresh) {
          const merged = mergeSpeakerChecks(fresh.speaker_checks, sp.speakerChecks, writePatch.speakerChecks);
          writePatch.speakerChecks = merged;
          updated = { ...updated, speakerChecks: merged };
        }
      } catch {}
    }
    setSpeakers(prev => prev.map(s => s.id === id ? updated : s));
    const { error } = await db.from('speakers').update(toDBPatch(writePatch)).eq('id', id);
    if (error) {
      setSpeakers(prev => prev.map(s => s.id === id ? sp : s));
      showToast("⚠ 保存に失敗しました");
      return false;
    }
    return true;
  }, [showToast]);

  // 講師依頼フォームURLをまだDBに存在しない講師へ送る前に、最低限の情報だけで
  // 講師レコードを先に作っておく（講師管理画面に「依頼中」として表示するため）。
  // 講師が実際にフォームに回答すると、そのidを使ってこの仮登録レコードが上書きされる。
  const createSpeakerStub = useCallback(async data => {
    try {
      const { data: inserted, error } = await db.from('speakers').insert(toDB(data)).select().single();
      if (error) { showToast("⚠ 登録に失敗しました"); return false; }
      const saved = inserted ? fromDB(inserted) : data;
      setSpeakers(prev => [...prev, saved]);
      return true;
    } catch {
      showToast("⚠ 登録に失敗しました");
      return false;
    }
  }, [showToast]);

  // 依頼URLの作成前に、同じ単会・開催日・講師名の行がないかをDBの最新で確かめる
  // （読めないときだけ、画面が持っている内容で判定する）
  const findExistingSpeaker = useCallback(async (q, excludeId) => {
    let rows = speakersRef.current;
    try {
      const { data, error } = await db.from('speakers').select('*')
        .eq('district_id', DISTRICT_ID).eq('chapter_id', q.chapterId).eq('seminar_date', q.seminarDate);
      if (!error && data) rows = data.map(fromDB);
    } catch {}
    return findSameSpeaker(rows, q, excludeId);
  }, []);

  // ── フォーム回答の一覧 ──
  const loadSubmissions = useCallback(async () => {
    setSubsLoading(true);
    try {
      const { data, error } = await db.from('form_submissions').select('*').order('submitted_at', { ascending: false }).limit(300);
      if (error) { setSubsError(error.message); setSubmissions([]); }
      else { setSubsError(null); setSubmissions(data || []); }
    } catch (e) { setSubsError(String(e?.message || e)); }
    finally { setSubsLoading(false); }
  }, []);
  // 講師データを読み込んだら、フォーム回答の一覧も読み直す（未反映の件数をボタンに出すため）
  useEffect(() => { if (authUser && lastUpdated) loadSubmissions(); }, [authUser, lastUpdated, loadSubmissions]);
  const scopedSubmissions = useMemo(() => scopeChapter ? submissions.filter(s => s.chapter_id === scopeChapter) : submissions, [submissions, scopeChapter]);
  const inboxPending = useMemo(() => markLatest(scopedSubmissions).filter(s => s.latest).filter(s => {
    const st = reflectionStatus(s, speakers).status; return st === 'stale' || st === 'missing';
  }).length, [scopedSubmissions, speakers]);
  const applySubmission = useCallback(async (sub) => {
    const { status, row } = reflectionStatus(sub, speakersRef.current);
    if (status === 'ok') { showToast('すでに反映されています ✓'); return; }
    if (status === 'stale' && row) {
      const ok = await updateSpeaker(row.id, buildApplyPatch(sub, row));
      if (ok) showToast(`${row.speakerName || ''} 様の行に、フォームの入力を反映しました ✓`);
    } else {
      const ok = await createSpeakerStub(buildNewRow(sub));
      if (ok) showToast(`${sub.speaker_name || ''} 様の行を作って、フォームの入力を反映しました ✓`);
    }
  }, [updateSpeaker, createSpeakerStub, showToast]);

  // 削除前に必ずスナップショットを speaker_archive へ保存しておく（誤削除からの復元用）。
  // ここが失敗しても削除自体は続行する（バックアップ機能のためにユーザー操作をブロックしない）。
  const archiveSpeakerBackup = useCallback(async (sp, reason) => {
    try {
      await db.from('speaker_archive').insert({
        original_id: sp.id, chapter_id: sp.chapterId, speaker_name: sp.speakerName,
        data: toDB(sp), reason: reason || '削除',
      });
    } catch {}
  }, []);

  const runDeleteSpeakerIds = useCallback(async (ids) => {
    const removed = [];
    for (const id of ids) {
      const sp = speakersRef.current.find(s => s.id === id);
      if (!sp) continue;
      await archiveSpeakerBackup(sp, '重複削除');
      const { error } = await db.from('speakers').delete().eq('id', id);
      if (!error) removed.push(sp);
    }
    if (removed.length > 0) {
      const removedIds = new Set(removed.map(s => s.id));
      setSpeakers(prev => prev.filter(s => !removedIds.has(s.id)));
      showToast(`${removed.length}件削除しました`, {
        actionLabel: "取り消し",
        action: async () => {
          const { error: re } = await db.from('speakers').insert(removed.map(toDB));
          if (!re) { setSpeakers(prev => [...prev, ...removed].sort((a,b) => (a.seminarDate||"").localeCompare(b.seminarDate||""))); showToast("削除を取り消しました ✓"); }
        }
      });
    }
    setCompareModal(null);
  }, [archiveSpeakerBackup, showToast]);

  // 比較画面からの削除：回答入りの行が含まれるときは、消す前に確認する
  const deleteSpeakerIds = useCallback(async (ids) => {
    const answered = ids.map(id => speakersRef.current.find(s => s.id === id)).filter(hasSpeakerAnswer);
    if (answered.length === 0) { await runDeleteSpeakerIds(ids); return; }
    const targets = ids.map(id => speakersRef.current.find(s => s.id === id)).filter(Boolean);
    setConfirm({
      msg: targets.map(speakerDeleteLabel).join('\n') + '\nを削除しますか？',
      warning: ANSWER_WARNING,
      okLabel: '回答ごと削除する',
      danger: true,
      onOk: () => runDeleteSpeakerIds(ids),
    });
  }, [runDeleteSpeakerIds]);

  const mergeSpeakers = useCallback(async (merged, keepId, dropId) => {
    const dropSp = speakersRef.current.find(s => s.id === dropId);
    if (dropSp) await archiveSpeakerBackup(dropSp, '統合により削除');
    const { error: upErr } = await db.from('speakers').update(toDB(merged)).eq('id', keepId);
    if (upErr) { showToast("⚠ 統合に失敗しました"); return; }
    const { error: delErr } = await db.from('speakers').delete().eq('id', dropId);
    if (delErr) { showToast("⚠ 統合後の削除に失敗しました"); }
    setSpeakers(prev => prev.filter(s => s.id !== dropId).map(s => s.id === keepId ? merged : s));
    setCompareModal(null);
    showToast("統合しました ✓");
  }, [archiveSpeakerBackup, showToast]);

  // 同じ講師名・同じ単会の別レコードを探して統合画面を開く（経営者の集い＋翌日MSを
  // 別々に手入力してしまった場合などに、1件へまとめるための入口）
  const requestMerge = useCallback(sp => {
    const dup = speakersRef.current.find(s =>
      s.id !== sp.id && s.chapterId === sp.chapterId &&
      (s.speakerName || '').trim() && (s.speakerName || '').trim() === (sp.speakerName || '').trim()
    );
    if (!dup) { showToast("同じ講師名・単会の別レコードが見つかりません"); return; }
    setCompareModal({ recordA: sp, recordB: dup, mode: 'merge' });
  }, [showToast]);

  const deleteSpeaker = useCallback(id => {
    const sp = speakersRef.current.find(s => s.id === id);
    // 同じ講師名・同じ単会の別レコードがないか確認する（統合し忘れ・削除ミス対策）
    const dup = sp && speakersRef.current.find(s =>
      s.id !== id && s.chapterId === sp.chapterId &&
      (s.speakerName || '').trim() && (s.speakerName || '').trim() === (sp.speakerName || '').trim()
    );
    if (sp && dup) {
      setCompareModal({ recordA: sp, recordB: dup, mode: 'duplicate' });
      return;
    }
    const answered = hasSpeakerAnswer(sp);
    const runDelete = async () => {
      await archiveSpeakerBackup(sp, '削除');
      const { error } = await db.from('speakers').delete().eq('id', id);
      if (error) { showToast("⚠ 削除に失敗しました"); return; }
      setSpeakers(prev => prev.filter(s => s.id !== id));
      showToast("削除しました", {
        actionLabel: "取り消し",
        action: async () => {
          const { error: re } = await db.from('speakers').insert(toDB(sp));
          if (!re) { setSpeakers(prev => [...prev, sp].sort((a,b) => (a.seminarDate||"").localeCompare(b.seminarDate||""))); showToast("削除を取り消しました ✓"); }
        }
      });
    };
    setConfirm({
      msg: `${sp ? speakerDeleteLabel(sp) : 'この講師データ'}\nを削除しますか？` +
        (sp && rowHasNextDayMs(sp) ? `\n\n「両方削除」…${getSeminarType(sp.seminarType).label}と翌朝MSの両方が消えます\n「${getSeminarType(sp.seminarType).label}だけ削除」…翌朝MSは残ります` : ''),
      ...(sp && rowHasNextDayMs(sp) ? { altLabel: `${getSeminarType(sp.seminarType).label}だけ削除`, onAlt: () => deleteEveOnlyRef.current?.(id) } : {}),
      warning: answered ? ANSWER_WARNING : null,
      okLabel: answered ? '回答ごと削除する' : (sp && rowHasNextDayMs(sp) ? '両方削除' : null),
      danger: true,
      onOk: runDelete,
    });
  }, [showToast, archiveSpeakerBackup]);

  // 前夜開催（基礎講座など）の「翌朝MS」だけを消す。前夜の行は残し、翌朝MSを出さない印を付ける
  // （前夜と翌朝MSは同じ1行なので、行を消すと前夜の分まで消えてしまうため）
  const deleteNextDayMs = useCallback(id => {
    const sp = speakersRef.current.find(s => s.id === id);
    if (!sp) return;
    const ch = getChapter(sp.chapterId);
    const msDate = sp.seminarDate ? formatDate(toDateStr(new Date(new Date(sp.seminarDate + 'T00:00:00').getTime() + 86400000))) : '';
    setConfirm({
      msg: `${ch.name}単会　${sp.speakerName || ''} 氏\n翌朝モーニングセミナー（${msDate}）の分だけを削除しますか？\n\n${getSeminarType(sp.seminarType).label}（${sp.seminarDate ? formatDate(sp.seminarDate) : ''}）の分は残ります。\n${getSeminarType(sp.seminarType).label}ごと消したいときは、${getSeminarType(sp.seminarType).label}のカードの🗑を押してください。`,
      okLabel: '翌朝MSだけ削除する',
      danger: true,
      onOk: async () => {
        const ok = await updateSpeaker(id, { speakerChecks: { ...(sp.speakerChecks || {}), _noNextDayMs: new Date().toISOString() } });
        if (ok) showToast('翌朝MSの分だけ削除しました', { actionLabel: '取り消し', action: () => restoreNextDayMsRef.current?.(id) });
      },
    });
  }, [showToast, updateSpeaker]);
  const restoreNextDayMs = useCallback(async id => {
    const sp = speakersRef.current.find(s => s.id === id);
    if (!sp) return;
    const { _noNextDayMs, ...rest } = sp.speakerChecks || {};
    const ok = await updateSpeaker(id, { speakerChecks: rest });
    if (ok) showToast('翌朝MSの分を戻しました ✓');
  }, [showToast, updateSpeaker]);

  // 前夜（基礎講座など）だけを消し、翌朝MSを残す。行をMSの行に変え、元に戻せるよう前夜の情報を控えておく
  // （前夜と翌朝MSは同じ1行のため。講師の回答・写真・資料はそのまま残る）
  const SUMMARY_RE = /【内容要約】\n[\s\S]*?(?=\n【|$)/;
  const MS_SUMMARY_RE = /\n?【MS内容要約】\n([\s\S]*?)(?=\n【|$)/;
  const deleteEveOnly = useCallback(id => {
    const sp = speakersRef.current.find(s => s.id === id);
    if (!sp || !sp.seminarDate || !rowHasNextDayMs(sp)) return;
    const ch = getChapter(sp.chapterId);
    const eveLabel = getSeminarType(sp.seminarType).label;
    const msDate = nextDateStr(sp.seminarDate);
    setConfirm({
      msg: `${ch.name}単会　${sp.speakerName || ''} 氏\n${eveLabel}（${formatDate(sp.seminarDate)}）の分だけを削除しますか？\n\n翌朝モーニングセミナー（${formatDate(msDate)}）は残ります。\n講師の回答・写真・資料もそのまま残ります。`,
      okLabel: `${eveLabel}だけ削除する`,
      danger: true,
      onOk: async () => {
        const notes = sp.notes || '';
        const msSum = notes.match(MS_SUMMARY_RE);
        const eveSum = notes.match(SUMMARY_RE);
        // 翌朝MSの内容要約が別にあれば、それをMSの内容要約にする
        const newNotes = msSum
          ? (eveSum ? notes.replace(SUMMARY_RE, `【内容要約】\n${msSum[1].trim()}`) : notes).replace(MS_SUMMARY_RE, '')
          : notes;
        const backup = {
          at: new Date().toISOString(), seminarType: sp.seminarType, topic: sp.topic || '', msTopic: sp.msTopic || '',
          kisoNumber: sp.kisoNumber || null, eveSummary: msSum && eveSum ? eveSum[0] : '',
        };
        const ok = await updateSpeaker(id, {
          seminarType: 'ms', seminarDate: msDate, topic: msTitleOf(sp), msTopic: '', kisoNumber: null,
          ...(newNotes !== notes ? { notes: newNotes } : {}),
          speakerChecks: { ...(sp.speakerChecks || {}), _eveRemoved: backup },
        });
        if (ok) showToast(`${eveLabel}の分だけ削除しました`, { actionLabel: '取り消し', action: () => restoreEveRef.current?.(id) });
      },
    });
  }, [showToast, updateSpeaker]);
  const deleteEveOnlyRef = useRef(null);
  deleteEveOnlyRef.current = deleteEveOnly;
  const restoreNextDayMsRef = useRef(null);
  restoreNextDayMsRef.current = restoreNextDayMs;
  const restoreEve = useCallback(async id => {
    const sp = speakersRef.current.find(s => s.id === id);
    const b = sp?.speakerChecks?._eveRemoved;
    if (!sp || !b || !sp.seminarDate) return;
    const prev = new Date(sp.seminarDate + 'T00:00:00'); prev.setDate(prev.getDate() - 1);
    const { _eveRemoved, ...rest } = sp.speakerChecks || {};
    const curTopic = sp.topic || '';
    // MSの題が前夜と違えば、MSの題として残す
    const msTopic = curTopic && curTopic !== b.topic ? curTopic : (b.msTopic || '');
    let notes = sp.notes || '';
    if (b.eveSummary) {
      const curSum = notes.match(SUMMARY_RE);
      const msPart = curSum ? `\n【MS内容要約】\n${curSum[0].replace(/^【内容要約】\n/, '').trim()}` : '';
      notes = curSum ? notes.replace(SUMMARY_RE, b.eveSummary + msPart) : notes;
    }
    const ok = await updateSpeaker(id, {
      seminarType: b.seminarType, seminarDate: toDateStr(prev), topic: b.topic || curTopic, msTopic,
      kisoNumber: b.kisoNumber || null, ...(notes !== (sp.notes || '') ? { notes } : {}), speakerChecks: rest,
    });
    if (ok) showToast(`${getSeminarType(b.seminarType).label}の分を戻しました ✓`);
  }, [showToast, updateSpeaker]);
  const restoreEveRef = useRef(null);
  restoreEveRef.current = restoreEve;

  const addOrUpdateSpeaker = useCallback(async input => {
    setIsSaving(true);
    // 顔写真②だけ入っていたら①へ移し、依頼中の講師に手入力したら「回答受領」にする
    let data = promoteExtraPhoto(input);
    if (data.id && editBaseRef.current && editBaseRef.current.id === data.id) data = markManualReceipt(editBaseRef.current, data);
    let savedSp = null;
    try {
      if (data.id) {
        // 編集画面を開いた時点の内容と比べて、変えた項目だけを保存する
        // （画面が古くても、講師がフォームで入力した内容を、空で上書きしない）
        const base = editBaseRef.current && editBaseRef.current.id === data.id ? editBaseRef.current : null;
        const patch = base ? diffFields(base, data) : null;
        if (patch && Object.keys(patch).length === 0) { showToast("変更はありませんでした"); setShowForm(false); setEditSpeaker(null); return; }
        if (patch && 'speakerChecks' in patch) {
          try {
            const { data: fresh } = await db.from('speakers').select('speaker_checks').eq('id', data.id).single();
            if (fresh) patch.speakerChecks = mergeSpeakerChecks(fresh.speaker_checks, base.speakerChecks, patch.speakerChecks);
          } catch {}
        }
        const { error } = patch
          ? await db.from('speakers').update(toDBPatch(patch)).eq('id', data.id)
          : await db.from('speakers').update(toDB(data)).eq('id', data.id);
        if (error) { showToast("⚠ 保存に失敗しました"); return; }
        // 保存後は、その行をDBの最新に入れ替える（画面を最新にしておく）
        let latest = data;
        try { const { data: row } = await db.from('speakers').select('*').eq('id', data.id).single(); if (row) latest = fromDB(row); } catch {}
        setSpeakers(prev => prev.map(s => s.id === data.id ? latest : s));
      } else {
        const newSp = { ...data, id: `s${Date.now()}`, lineNotified: false };
        const { data: inserted, error } = await db.from('speakers').insert(toDB(newSp)).select().single();
        if (error) { showToast("⚠ 登録に失敗しました"); return; }
        savedSp = inserted ? fromDB(inserted) : newSp;
        setSpeakers(prev => [...prev, savedSp]);
      }
      setShowForm(false); setEditSpeaker(null);
      if (data.id) {
        showToast("変更を保存しました ✓");
      } else {
        showToast("新規登録しました ✓", {
          actionLabel: "フォームURLを発行",
          action: () => setFormUrlModal(savedSp),
        });
      }
    } finally {
      setIsSaving(false);
    }
  }, [showToast]);

  const buildLineMsg = useCallback((sp, patternIdx) => {
    const ch = getChapter(sp.chapterId);
    const mapLine = ch.mapUrl ? `\n🗺 ${ch.mapUrl}` : "";
    const affiliation = [sp.speakerUnit, sp.role].filter(Boolean).join("　");
    const company     = sp.company || "";
    const companyRole = sp.companyRole || "";
    const profileLine = company
      ? `${company}${companyRole ? `　${companyRole}` : ""}`
      : "";
    const affiliationLine = affiliation ? `倫理法人会：${affiliation}` : "";
    const summary = (() => {
      if (!sp.notes) return '';
      const normalized = String(sp.notes).replace(/\\n/g, '\n');
      const m = normalized.match(/【内容要約】\n([\s\S]*?)(?=\n【|$)/);
      return m ? m[1].trim() : '';
    })();
    const photoLine = sp.materialUrl ? `\n📷 講師写真\n${sp.materialUrl}` : '';
    const summaryBlock = summary ? `\n💬 講話内容\n${summary}` : '';

    const intros = [
      `モーニングセミナーにて${sp.speakerName}様にご講話をいただきます。`,
      `${sp.speakerName}様をお迎えしてご講話をいただきます。`,
      `${sp.speakerName}様による講話のご案内です。`,
      `${sp.speakerName}様をお招きし、貴重なお話を伺います。`,
      `${sp.speakerName}様にご登壇いただきます。`,
      `今回のモーニングセミナーは${sp.speakerName}様の講話です。`,
      `${sp.speakerName}様から学びの時間をいただきます。`,
      `${sp.speakerName}様のご講話をお届けします。`,
      `${sp.speakerName}様にお越しいただきます。`,
      `${sp.speakerName}様の特別講話のご案内です。`,
    ];
    const appeals = [
      `経営や日々の生き方にすぐ活かせる学びが詰まった講話です。ぜひご参加ください！`,
      `実践に直結するヒントが満載です。お誘い合わせの上、ぜひお越しください！`,
      `明日からの仕事と人生が変わるきっかけになるかもしれません。お聴き逃しなく！`,
      `ここでしか聴けない貴重なお話です。ぜひ足をお運びください！`,
      `朝の1時間が、あなたの一日を大きく変えます。奮ってご参加ください！`,
      `きっと新しい気づきと出会える朝になります。皆様のお越しをお待ちしております！`,
      `経営者として、人として、深い学びが得られる機会です。お聴き逃しなく！`,
      `心に響くお話を、ぜひ一緒に聴きませんか？ご参加お待ちしております！`,
      `仲間と共に学ぶ朝のひとときが、最高のスタートになります。ぜひどうぞ！`,
      `聴いた方の心が動く、そんな講話になること間違いなしです。ぜひお越しください！`,
    ];
    const idx = (patternIdx || 0) % intros.length;

    const profileLines = [profileLine, affiliationLine].filter(Boolean).join("\n");

    const msg = `【${ch.name}単会 モーニングセミナーのご案内】

いつもお世話になっております。${ch.name}単会 事務局です。

${appeals[idx]}

┏━━━━━━━━━━━━━━━┓
${titleBoxLines(sp).map(l => `　${l}`).join('\n')}
┗━━━━━━━━━━━━━━━┛
${summaryBlock}${photoLine}

🎤 ${sp.speakerName} 様
${profileLines ? `${profileLines}\n` : ''}${intros[idx]}

📅 ${formatDate(sp.seminarDate)}（毎週${ch.dayName}　${ch.time}）
📍 ${ch.venue}
${ch.address}${mapLine}

皆様のご参加を心よりお待ちしております。

${ch.name}単会事務局`;
    return msg;
  }, []);

  const openLine = useCallback(sp => {
    const msg = buildLineMsg(sp, 0);
    setLineModal({ msg, speakerId: sp.id, speaker: sp, patternIdx: 0 });
  }, [buildLineMsg]);

  const onViewDoc     = useCallback(sp => { setDocSpeaker(sp); setTab("document"); }, []);
  const onGoSpeakers  = useCallback((status) => { setTab("speakers"); if (status) setFilterSt(status); }, []);
  const onSetFilterCh = useCallback(v => {
    if (userRole?.role === 'chapter' && userRole.chapterId) return; // 単会ユーザーは変更不可
    setFilterCh(v); try { localStorage.setItem('spFilterCh', v); } catch {}
  }, [userRole]);
  const onSetFilterSt = useCallback(v => { setFilterSt(v); try { localStorage.setItem('spFilterSt', v); } catch {} }, []);
  const onEditSpeaker = useCallback(sp => { editBaseRef.current = sp; setEditSpeaker(sp); setShowForm(true); }, []);
  const onAddSpeaker  = useCallback(() => { setEditSpeaker(scopeChapter ? { chapterId: scopeChapter } : null); setShowForm(true); }, [scopeChapter]);

  const onToggleTask = useCallback(async id => {
    const t = tasksRef.current.find(x => x.id === id);
    if (!t) return;
    const updated = { ...t, done: !t.done, completedAt: !t.done ? new Date().toISOString() : null };
    setTasks(prev => prev.map(x => x.id === id ? updated : x));
    const { error } = await safeUpdateTask(id, updated);
    if (error) {
      setTasks(prev => prev.map(x => x.id === id ? t : x));
      showToast("⚠ 更新に失敗しました");
    }
  }, [showToast]);

  const onDeleteTask = useCallback(id => {
    showConfirm("このタスクを削除しますか？", async () => {
      const task = tasksRef.current.find(x => x.id === id);
      const { error } = await db.from('tasks').delete().eq('id', id);
      if (error) { showToast("⚠ 削除に失敗しました"); return; }
      setTasks(prev => prev.filter(t => t.id !== id));
      showToast("タスクを削除しました", {
        actionLabel: "取り消し",
        action: async () => {
          const { error: re } = await safeInsertTask(task);
          if (!re) { setTasks(prev => [...prev, task]); showToast("削除を取り消しました ✓"); }
        }
      });
    });
  }, [showConfirm, showToast]);

  const onUpdateTask = useCallback(async (id, patch) => {
    const t = tasksRef.current.find(x => x.id === id);
    if (!t) return;
    const updated = { ...t, ...patch };
    setTasks(prev => prev.map(x => x.id === id ? updated : x));
    const { error } = await safeUpdateTask(id, updated);
    if (error) {
      setTasks(prev => prev.map(x => x.id === id ? t : x));
      showToast("⚠ 更新に失敗しました");
      return;
    }
    showToast("タスクを更新しました ✓");
  }, [showToast]);

  const onDeleteDoneTasks = useCallback(() => {
    const doneTasks = tasksRef.current.filter(t => t.done);
    if (doneTasks.length === 0) return;
    showConfirm(`完了済みタスク ${doneTasks.length}件を削除しますか？`, async () => {
      const ids = doneTasks.map(t => t.id);
      const { error } = await db.from('tasks').delete().in('id', ids);
      if (error) { showToast("⚠ 削除に失敗しました"); return; }
      setTasks(prev => prev.filter(t => !t.done));
      showToast(`完了済み ${doneTasks.length}件を削除しました`, {
        actionLabel: "取り消し",
        action: async () => {
          const { error: re } = await safeInsertTasks(doneTasks);
          if (!re) { setTasks(prev => [...prev, ...doneTasks]); showToast("削除を取り消しました ✓"); }
        }
      });
    });
  }, [showConfirm, showToast]);

  const onAddTask = useCallback(async () => {
    if (!newTask.title) { showToast("⚠ タスク内容を入力してください"); return; }
    if (!newTask.dueDate) { showToast("⚠ 期限を入力してください"); return; }
    const t = { ...newTask, id: `t${Date.now()}`, done: false };
    const { error } = await safeInsertTask(t);
    if (error) { showToast("⚠ 追加に失敗しました: " + error.message); return; }
    setTasks(prev => prev.some(x => x.id === t.id) ? prev : [...prev, t].sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || '')));
    setNewTask({ title:"", chapterId:"kawaguchi", dueDate:"", priority:"medium", url:"" });
    showToast("タスクを追加しました ✓");
  }, [newTask, showToast]);

  // メールからのタスク追加用（DB挿入 + ローカルstate即反映）
  const onAddTaskDirect = useCallback(async ({ chapterId, title, dueDate, priority, url }) => {
    const t = { id: `t${Date.now()}`, chapterId, title, dueDate, priority, url: url || '', done: false };
    const { error } = await safeInsertTask(t);
    if (error) throw error;
    setTasks(prev => {
      if (prev.some(x => x.id === t.id)) return prev;
      return [...prev, t].sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));
    });
  }, []);

  // メール等から各単会に同一タスクを個別追加（chapterIds指定）
  const onAddTaskBatchDirect = useCallback(async ({ title, dueDate, priority, url, chapterIds }) => {
    const base = Date.now();
    const batch = (chapterIds || CHAPTERS.map(c => c.id)).map((cid, i) => ({
      id: `t${base}${i}`, chapterId: cid, title, dueDate, priority, url: url || '', done: false,
    }));
    const { error } = await safeInsertTasks(batch);
    if (error) throw error;
    setTasks(prev => {
      const ids = new Set(batch.map(t => t.id));
      return [...prev.filter(t => !ids.has(t.id)), ...batch]
        .sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));
    });
  }, []);

  const onAddBatchTask = useCallback(async () => {
    if (!newTask.title) { showToast("⚠ タスク内容を入力してください"); return; }
    if (!newTask.dueDate) { showToast("⚠ 期限を入力してください"); return; }
    const batch = CHAPTERS.map((ch, i) => ({ ...newTask, id: `t${Date.now()}${i}`, chapterId: ch.id, done: false }));
    const { error } = await safeInsertTasks(batch);
    if (error) { showToast("⚠ 追加に失敗しました: " + error.message); return; }
    setTasks(prev => {
      const newIds = new Set(batch.map(t => t.id));
      const filtered = prev.filter(t => !newIds.has(t.id));
      return [...filtered, ...batch].sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));
    });
    setNewTask({ title:"", chapterId:"kawaguchi", dueDate:"", priority:"medium", url:"" });
    showToast(`全5単会にタスクを追加しました ✓`);
  }, [newTask, showToast]);

  const onDuplicateSpeaker = useCallback(sp => {
    const { id: _id, seminarDate: _date, status: _st, lineNotified: _ln, calendarAdded: _ca, speakerChecks: _sc, ...rest } = sp;
    setEditSpeaker({ ...rest, seminarDate: "", status: "pending", lineNotified: false, calendarAdded: false, speakerChecks: {} });
    setShowForm(true);
  }, []);
  const onCloseForm   = useCallback(() => { setShowForm(false); setEditSpeaker(null); }, []);
  const onCloseEmail  = useCallback(() => setEmailModal(null), []);
  const onDoneEmail   = useCallback(() => { setEmailModal(null); showToast("メール文をコピーしました 📧"); }, [showToast]);
  const onCloseFormUrl = useCallback(() => setFormUrlModal(undefined), []);

  const onAddSpeakerForDate = useCallback((seminarDate, chapterId) => {
    if (scopeChapter && chapterId !== scopeChapter) {
      showToast("⚠ 他単会の講師登録はできません");
      return;
    }
    setEditSpeaker({ chapterId, seminarDate, requestDate: new Date().toISOString().slice(0,10) });
    setShowForm(true);
  }, [scopeChapter, showToast]);

  const exportBackup = useCallback(() => {
    const sp = speakersRef.current || [];
    const tk = tasksRef.current || [];
    const data = {
      version: 2,
      exportedAt: new Date().toISOString(),
      counts: { speakers: sp.length, tasks: tk.length },
      speakers: sp,
      tasks: tk,
    };
    const json = JSON.stringify(data, null, 2);
    // ファイル名: nanbu_backup_2026-05-26_17-30_講師35件_タスク12件.json
    const d = new Date();
    const pad = n => String(n).padStart(2, '0');
    const ts = `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}`;
    const filename = `nanbu_backup_${ts}_講師${sp.length}件_タスク${tk.length}件.json`;
    const a = Object.assign(document.createElement("a"), {
      href: URL.createObjectURL(new Blob([json], { type: "application/json" })),
      download: filename,
    });
    a.click();
    URL.revokeObjectURL(a.href);
    // バックアップ日時を記録（リマインダー用）
    try { localStorage.setItem('lastBackupAt', new Date().toISOString()); } catch {}
    showToast(`バックアップを保存しました ⬇ ${filename}`);
  }, [showToast]);

  // 週次バックアップリマインダー（初回ロード完了後）
  useEffect(() => {
    if (loading) return;
    try {
      const last = localStorage.getItem('lastBackupAt');
      const dismissed = localStorage.getItem('backupReminderDismissedAt');
      const now = Date.now();
      const SEVEN_DAYS = 7 * 24 * 60 * 60 * 1000;
      // 直近24時間以内に既に通知して閉じられていれば再通知しない
      if (dismissed && now - new Date(dismissed).getTime() < 24 * 60 * 60 * 1000) return;
      const lastTime = last ? new Date(last).getTime() : 0;
      if (now - lastTime >= SEVEN_DAYS) {
        const days = last ? Math.floor((now - lastTime) / (24 * 60 * 60 * 1000)) : null;
        const msg = last
          ? `⬇ 最後のバックアップから${days}日経過しています。今すぐ取りますか？`
          : '⬇ バックアップ未取得です。週1回の取得をお勧めします。';
        showToast(msg, {
          actionLabel: '今すぐ取る',
          action: () => exportBackup(),
        });
        localStorage.setItem('backupReminderDismissedAt', new Date().toISOString());
      }
    } catch {}
  }, [loading, showToast, exportBackup]);

  const importBackup = useCallback(async (file) => {
    if (!file) return;
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      if (!Array.isArray(data.speakers) || !Array.isArray(data.tasks)) throw new Error("無効なバックアップファイルです");

      // 差分計算
      const curSp = speakersRef.current || [];
      const curTk = tasksRef.current || [];
      const curSpIds = new Set(curSp.map(s => s.id));
      const curTkIds = new Set(curTk.map(t => t.id));
      const bkSpIds = new Set(data.speakers.map(s => s.id));
      const bkTkIds = new Set(data.tasks.map(t => t.id));

      const diff = {
        speakers: {
          add:    data.speakers.filter(s => !curSpIds.has(s.id)).length, // バックアップにあるが現在にない（マージで追加）
          update: data.speakers.filter(s => curSpIds.has(s.id)).length,  // 両方にある（マージで上書き）
          keep:   curSp.filter(s => !bkSpIds.has(s.id)).length,           // 現在にあってバックアップにない（マージで保持、置換で削除）
        },
        tasks: {
          add:    data.tasks.filter(t => !curTkIds.has(t.id)).length,
          update: data.tasks.filter(t => curTkIds.has(t.id)).length,
          keep:   curTk.filter(t => !bkTkIds.has(t.id)).length,
        },
      };

      setRestoreModal({ data, diff, filename: file.name });
    } catch (e) {
      showToast(`⚠ ファイルの解析に失敗しました: ${e.message}`);
    }
  }, [showToast]);

  // 復元実行（mode: 'merge' | 'replace'）
  const executeRestore = useCallback(async (mode) => {
    if (!restoreModal) return;
    const { data } = restoreModal;
    setRestoreModal(null);
    const spCount = data.speakers.length, tkCount = data.tasks.length;
    try {
      if (mode === 'replace') {
        // 完全置換: 既存データを削除してから挿入
        await db.from('tasks').delete().eq('district_id', DISTRICT_ID);
        await db.from('speakers').delete().eq('district_id', DISTRICT_ID);
      }
      if (data.speakers.length > 0) {
        const { error } = await db.from('speakers').upsert(data.speakers.map(toDB), { onConflict: 'id' });
        if (error) throw error;
      }
      if (data.tasks.length > 0) {
        // スキーマキャッシュ問題に備えて、urlカラムエラーが出たらurl抜きでリトライ
        const dbObjs = data.tasks.map(taskToDB);
        let res = await db.from('tasks').upsert(dbObjs, { onConflict: 'id' });
        if (res.error && res.error.message?.includes("'url'") && res.error.message?.includes("schema cache")) {
          res = await db.from('tasks').upsert(dbObjs.map(({ url: _u, ...rest }) => rest), { onConflict: 'id' });
        }
        if (res.error) throw res.error;
      }
      // DBから最新データを取り直す（state不整合を防ぐ）
      await loadData(true);
      showToast(`${mode === 'replace' ? '完全置換' : 'マージ'}しました ✓ 講師${spCount}件 タスク${tkCount}件`);
    } catch (e) {
      showToast(`⚠ 復元に失敗しました: ${e.message}`);
    }
  }, [restoreModal, showToast, loadData]);

  const dashboardBadge = useMemo(() => {
    const todayStr = toDateStr(today);
    const cutoff7 = new Date(today); cutoff7.setDate(today.getDate() - 7);
    const cutoff7Str = toDateStr(cutoff7);
    const cutoff30 = new Date(today); cutoff30.setDate(today.getDate() + 30);
    const cutoff30Str = toDateStr(cutoff30);
    const pending = scopedSpeakers.filter(sp => sp.status === "pending" && sp.seminarDate >= todayStr && sp.requestDate && sp.requestDate <= cutoff7Str).length;
    const missing = scopedSpeakers.filter(sp => sp.status === "confirmed" && sp.seminarDate && sp.seminarDate >= todayStr && sp.seminarDate <= cutoff30Str && (!sp.topic || !sp.speakerKana || !sp.email)).length;
    return pending + missing;
  }, [scopedSpeakers, today]);

  const sptasksBadge = useMemo(() => {
    const fromDate = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 14);
    const toDate   = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 90);
    const fromStr  = toDateStr(fromDate);
    const toStr    = toDateStr(toDate);
    let n = 0;
    scopedSpeakers
      .filter(s => s.status !== "cancelled" && s.seminarDate && s.seminarDate >= fromStr && s.seminarDate <= toStr)
      .forEach(s => {
        const checks = s.speakerChecks || {};
        buildSpeakerTasks(s).forEach(t => { if (!checks[t.id]) n++; });
      });
    return n;
  }, [scopedSpeakers, today]);

  const todaysSpeakers = useMemo(() => {
    const todayStr = toDateStr(today);
    return scopedSpeakers.filter(sp => sp.seminarDate === todayStr && sp.status !== "cancelled");
  }, [scopedSpeakers, today]);

  const contactBadge = useMemo(() => {
    let n = 0;
    scopedSpeakers.filter(s => s.status !== "cancelled").forEach(s => {
      if (!s.seminarDate) return;
      const diff = Math.round((new Date(s.seminarDate) - today) / 86400000);
      let type;
      if (diff < 0) type = "thanks";
      else if (diff <= 1) type = "reminder";
      else if (!(s.materialUrl || s.materialName || s.speakerChecks?.photo) && diff <= 21) type = "material";
      else type = "promo";
      if (!s.speakerChecks?.['contact_' + type]) n++;
    });
    return n;
  }, [scopedSpeakers, today]);

  const TABS = useMemo(() => [
    { id:"dashboard", label:"ダッシュボード", icon:"⊞", badge: dashboardBadge },
    { id:"calendar",  label:"カレンダー",     icon:"▦" },
    { id:"speakers",  label:"講師管理",       icon:"♟", badge: scopedSpeakers.filter(s => s.status === "pending").length },
    { id:"contact",   label:"講師連絡タスク", icon:"📨", badge: contactBadge },
    { id:"document",  label:"確認書作成",     icon:"≡" },
    { id:"sptasks",   label:"講師タスク",     icon:"☑", badge: sptasksBadge },
    { id:"flyer",     label:"チラシ管理",     icon:"📋" },
    { id:"tasks",     label:"タスク管理",     icon:"✓", badge: scopedTasks.filter(t => !t.done).length },
  ], [scopedSpeakers, scopedTasks, dashboardBadge, sptasksBadge, contactBadge]);

  useEffect(() => {
    const tabLabel = TABS.find(t => t.id === tab)?.label;
    document.title = tabLabel ? `${tabLabel} | 南部地区5単会タスク管理` : "南部地区5単会タスク管理";
    window.scrollTo({ top: 0, behavior: "smooth" });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  useEffect(() => {
    const onKey = e => {
      if (e.key === "Escape") {
        if (showHelp) { setShowHelp(false); }
        else if (settingsOpen) { setSettingsOpen(false); }
        else if (confirm) { setConfirm(null); }
        else if (showForm) { setShowForm(false); setEditSpeaker(null); }
        else if (lineModal) { setLineModal(null); }
        else if (emailModal) { setEmailModal(null); }
        else if (formUrlModal !== undefined) { setFormUrlModal(undefined); }
        return;
      }
      if (e.key === "Enter" && confirm && !confirm.warning && !["INPUT","SELECT","TEXTAREA","BUTTON"].includes(document.activeElement?.tagName)) {
        e.preventDefault();
        confirm.onOk(); setConfirm(null);
        return;
      }
      const noModals = !confirm && !showForm && !lineModal && !emailModal && formUrlModal === undefined;
      const notInInput = !["INPUT","SELECT","TEXTAREA"].includes(document.activeElement?.tagName);
      if (e.key === "n" && noModals && notInInput && tab === "speakers") {
        e.preventDefault();
        setEditSpeaker(null); setShowForm(true);
      }
      if (e.key === "e" && noModals && notInInput && tab === "document" && docSpeaker) {
        e.preventDefault();
        setEditSpeaker(docSpeaker); setShowForm(true);
      }
      if (e.key === "?" && noModals && notInInput) {
        e.preventDefault();
        setShowHelp(h => !h);
      }
      if (noModals && notInInput && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const tabKeys = { "1":"dashboard","2":"speakers","3":"flyer" };
        if (tabKeys[e.key]) { e.preventDefault(); setTab(tabKeys[e.key]); }
        if (e.key === "r") { e.preventDefault(); loadData(true); }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirm, showForm, showHelp, settingsOpen, lineModal, emailModal, formUrlModal, tab, loadData]);

  // ── Derived layout values ───────────────────────────────
  const isMobile = windowWidth < 768;
  const activeNavId =
    ["document","contact"].includes(tab) ? "speakers" :
    tab === "calendar" ? "dashboard" :
    tab;
  const primaryTabIds  = new Set(["dashboard","speakers"]);
  const secondaryTabIds = new Set(["sptasks","flyer","tasks"]);
  const mobileTabIds   = ["dashboard","speakers","tasks"];
  const mobileLabel    = { dashboard:"ダッシュボード", speakers:"講師", tasks:"タスク" };
  const mobileIcon     = { dashboard:"⊞", speakers:"♟", tasks:"✓" };

  const sidebarBtn = (t, isActive, secondary) => (
    <button key={t.id} onClick={() => setTab(t.id)}
      style={{ display:"flex", alignItems:"center", gap:10, width:"100%", padding: secondary ? "10px 14px" : "12px 14px", borderRadius:8, border:"none", background: isActive ? "rgba(255,255,255,.16)" : "transparent", boxShadow: isActive ? "inset 4px 0 0 #FFE066" : "none", color: isActive ? "#fff" : secondary ? "rgba(255,255,255,.52)" : "rgba(255,255,255,.72)", cursor:"pointer", fontWeight: isActive ? 700 : secondary ? 400 : 500, textAlign:"left", fontSize: secondary ? 18 : 20, marginBottom:2, transition:"background .15s" }}>
      <span style={{ fontSize: secondary ? 22 : 26, width:30, textAlign:"center", flexShrink:0 }}>{t.icon}</span>
      <span style={{ flex:1 }}>{t.label}</span>
      {!!t.badge && t.badge > 0 && <span style={{ background:"#EF5350", color:"#fff", fontSize:"clamp(13px,1.8vw,16px)", fontWeight:700, padding:"2px 8px", borderRadius:10 }}>{t.badge}</span>}
    </button>
  );

  // 認証チェック
  if (passwordRecovery) return <ResetPasswordPage onDone={() => setPasswordRecovery(false)} />;
  if (authUser === undefined) return (
    <div style={{ display:"flex", alignItems:"center", justifyContent:"center", height:"100vh", background:"#F4F5F7", flexDirection:"column", gap:16 }}>
      <div style={{ width:48, height:48, border:"5px solid #E3F2FD", borderTop:"5px solid #061B44", borderRadius:"50%", animation:"spin 1s linear infinite" }} />
    </div>
  );
  if (authUser === null) return <LoginPage />;

  if (loading) return (
    <div role="status" aria-label="読み込み中" style={{ display:"flex", alignItems:"center", justifyContent:"center", height:"100%", background:"#F4F5F7", flexDirection:"column", gap:16 }}>
      <div aria-hidden="true" style={{ width:48, height:48, border:"5px solid #E3F2FD", borderTop:"5px solid #061B44", borderRadius:"50%", animation:"spin 1s linear infinite" }} />
      <div style={{ color:"#061B44", fontSize:"clamp(13px,1.8vw,16px)", fontWeight:600 }}>データを読み込み中...</div>
    </div>
  );

  if (loadError) return (
    <div style={{ display:"flex", alignItems:"center", justifyContent:"center", height:"100%", background:"#F4F5F7", flexDirection:"column", gap:16 }}>
      <div style={{ fontSize:"clamp(20px,3vw,28px)" }}>⚠️</div>
      <div style={{ color:"#B71C1C", fontSize:"clamp(13px,1.8vw,16px)", fontWeight:700 }}>データの読み込みに失敗しました</div>
      <div style={{ color:"#78909C", fontSize:"clamp(12px,1.4vw,14px)" }}>{loadError}</div>
      <button style={{ background:"#061B44", color:"#fff", border:"none", borderRadius:8, padding:"10px 24px", fontSize:"clamp(13px,1.8vw,16px)", cursor:"pointer", fontWeight:600 }} onClick={() => window.location.reload()}>再読み込み</button>
    </div>
  );

  // 外部業者（印刷会社）専用ビュー: チラシ管理タブのみ・編集権限なし
  if (userRole?.role === 'vendor') {
    return (
      <div style={{ minHeight:"100%", background:"#F4F5F7" }}>
        <header style={{ background:"linear-gradient(135deg,#061B44,#082B66)", color:"#fff", padding:"16px 20px", display:"flex", alignItems:"center", justifyContent:"space-between", flexWrap:"wrap", gap:10 }}>
          <div>
            <div style={{ fontSize:12, opacity:.6, letterSpacing:"0.08em" }}>倫理法人会 南部地区事務局</div>
            <div style={{ fontSize:20, fontWeight:700 }}>📋 チラシデータ（印刷用）</div>
          </div>
          <div style={{ display:"flex", alignItems:"center", gap:10 }}>
            <span style={{ fontSize:12, opacity:.7, wordBreak:"break-all" }}>{authUser?.email}</span>
            <button onClick={() => db.auth.signOut()} style={{ background:"rgba(220,50,50,.25)", border:"1px solid rgba(255,100,100,.4)", borderRadius:6, color:"#fff", padding:"6px 12px", cursor:"pointer", fontSize:13, fontWeight:600 }}>ログアウト</button>
          </div>
        </header>
        <main style={{ padding:"16px 20px", maxWidth:1200, margin:"0 auto" }}>
          <ErrorBoundary>
            <FlyerView speakers={speakers} today={today} showToast={showToast} updateSpeaker={null} />
          </ErrorBoundary>
        </main>
        {toast && (() => {
          const isErr = toast.type === "error" || toast.msg?.startsWith("⚠");
          const isInfo = toast.type === "info";
          const bg = isErr ? "#B71C1C" : isInfo ? "#1565C0" : "#1B5E20";
          return (
            <div role="alert" aria-live="assertive" style={{ position:"fixed", bottom:20, left:"50%", transform:"translateX(-50%)", background:bg, color:"#fff", padding:"10px 18px", borderRadius:8, fontSize:14, fontWeight:600, boxShadow:"0 4px 16px rgba(0,0,0,.35)", zIndex:2000, display:"flex", alignItems:"center", gap:10, maxWidth:"90vw" }}>
              <span>{toast.msg}</span>
              <button onClick={() => setToast(null)} aria-label="閉じる" style={{ background:"rgba(255,255,255,.15)", border:"none", borderRadius:4, color:"#fff", padding:"3px 7px", fontSize:13, cursor:"pointer", fontWeight:700, marginLeft:2 }}>✕</button>
            </div>
          );
        })()}
      </div>
    );
  }

  return (
    <div style={{ display:"flex", minHeight:"100%", background:"#F4F5F7" }}>

      {/* ── Desktop Sidebar ──────────────────────────── */}
      {!isMobile && (
        <aside className="no-print" style={{ width:260, background:"linear-gradient(180deg,#061B44 0%,#082B66 100%)", display:"flex", flexDirection:"column", height:"100%", flexShrink:0, overflowY:"auto" }}>
          <div style={{ padding:"18px 16px 12px", borderBottom:"1px solid rgba(255,255,255,.1)" }}>
            <div style={{ fontSize:"clamp(11px,1.5vw,13px)", color:"rgba(255,255,255,.55)", letterSpacing:"0.02em", whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis" }}>倫理法人会 南部地区事務局</div>
            <div style={{ fontSize:"clamp(20px,3vw,28px)", fontWeight:700, color:"#fff", marginTop:4, lineHeight:1.4 }}>南部地区5単会<br/>タスク管理</div>
            <div style={{ fontSize:"clamp(13px,1.8vw,16px)", color:"rgba(255,255,255,.5)", marginTop:6 }}>
              {today.toLocaleDateString("ja-JP", { year:"numeric", month:"long", day:"numeric", weekday:"short" })}
            </div>
            <div style={{ fontSize:"clamp(13px,1.8vw,16px)", color:"rgba(255,255,255,.38)", marginTop:2, display:"flex", alignItems:"center", gap:4 }}>
              {lastUpdated && <>更新 {lastUpdated.toLocaleTimeString("ja-JP", { hour:"2-digit", minute:"2-digit" })}</>}
              {refreshing && <span style={{ animation:"spin 1s linear infinite", display:"inline-block" }}>⟳</span>}
            </div>
          </div>
          <nav style={{ flex:1, padding:"12px 8px" }}>
            {TABS.filter(t => primaryTabIds.has(t.id)).map(t => sidebarBtn(t, activeNavId === t.id, false))}
            <div style={{ height:1, background:"rgba(255,255,255,.12)", margin:"10px 8px" }} />
            {TABS.filter(t => secondaryTabIds.has(t.id)).map(t => sidebarBtn(t, activeNavId === t.id, true))}
            <button onClick={() => setSettingsOpen(true)}
              style={{ display:"flex", alignItems:"center", gap:10, width:"100%", padding:"10px 14px", borderRadius:8, border:"none", background: settingsOpen ? "rgba(255,255,255,.18)" : "transparent", color: settingsOpen ? "#fff" : "rgba(255,255,255,.52)", cursor:"pointer", fontWeight: settingsOpen ? 700 : 400, textAlign:"left", fontSize:"clamp(16px,2.4vw,20px)", marginBottom:2, transition:"background .15s" }}>
              <span style={{ fontSize:"clamp(20px,3vw,28px)", width:30, textAlign:"center", flexShrink:0 }}>⚙</span>
              <span style={{ flex:1 }}>設定</span>
            </button>
          </nav>
          <div style={{ padding:"10px 12px", borderTop:"1px solid rgba(255,255,255,.1)" }}>
            <div style={{ display:"flex", flexWrap:"wrap", gap:4, marginBottom:8 }}>
              {CHAPTERS.map(ch => (
                <span key={ch.id} style={{ fontSize:"clamp(13px,1.8vw,16px)", background:ch.color, color:"#fff", padding:"3px 8px", borderRadius:8, fontWeight:600 }}>{ch.short}｜{ch.dayName.replace("曜日","")}</span>
              ))}
            </div>
            {/* 文字サイズ切り替え 大・中・小 */}
            <div style={{ display:"flex", gap:3, marginBottom:4 }}>
              {SCALE_OPTIONS.map(opt => (
                <button
                  key={opt.key}
                  onClick={() => changeFontScale(opt.key)}
                  title={`文字サイズ: ${opt.label}`}
                  style={{
                    flex:1,
                    background: fontScale === opt.key ? "rgba(255,255,255,.35)" : "rgba(255,255,255,.1)",
                    border: fontScale === opt.key ? "1.5px solid rgba(255,255,255,.7)" : "1px solid rgba(255,255,255,.2)",
                    borderRadius:6,
                    color: fontScale === opt.key ? "#fff" : "rgba(255,255,255,.65)",
                    padding:"5px 4px",
                    fontSize: opt.key === 'small' ? 11 : opt.key === 'medium' ? 13 : 15,
                    fontWeight: fontScale === opt.key ? 700 : 500,
                    cursor:"pointer",
                    lineHeight:1,
                  }}
                >文{opt.label}</button>
              ))}
            </div>
            {/* ログインユーザー表示 */}
            <div style={{ background:"rgba(255,255,255,.1)", borderRadius:8, padding:"8px 10px", marginBottom:6, fontSize:12, color:"rgba(255,255,255,.7)", lineHeight:1.6 }}>
              <div style={{ fontWeight:700, color:"rgba(255,255,255,.9)" }}>{isAdmin ? "🏛 合同事務局" : `📍 ${CHAPTERS.find(c => c.id === userRole?.chapterId)?.name || ""}単会`}</div>
              <div style={{ fontSize:11, wordBreak:"break-all" }}>{authUser?.email}</div>
            </div>
            <div style={{ display:"flex", gap:4, marginBottom:4 }}>
              <button onClick={toggleTutorial} title="チュートリアル表示 / 非表示" style={{ flex:1, background: showTutorial ? "rgba(255,213,79,.35)" : "rgba(255,255,255,.1)", border: showTutorial ? "1px solid rgba(255,213,79,.7)" : "1px solid rgba(255,255,255,.2)", borderRadius:6, color: showTutorial ? "#fff" : "rgba(255,255,255,.75)", padding:"8px 4px", fontSize:"clamp(14px,2vw,17px)", fontWeight:700, cursor:"pointer" }}>📘 チュートリアル{showTutorial ? "：表示中" : ""}</button>
            </div>
            <div style={{ display:"flex", gap:4 }}>
              <button onClick={() => setShowHelp(h => !h)} title="ショートカット" style={{ flex:1, background:"rgba(255,255,255,.1)", border:"1px solid rgba(255,255,255,.2)", borderRadius:6, color:"rgba(255,255,255,.75)", padding:"8px 4px", fontSize:"clamp(16px,2.4vw,20px)", cursor:"pointer" }}>?</button>
              <button onClick={exportBackup} title="バックアップを自分のPCに保存" style={{ flex:1, background:"rgba(220,80,80,.25)", border:"1px solid rgba(255,150,150,.5)", borderRadius:6, color:"#fff", padding:"8px 4px", fontSize:"clamp(16px,2.4vw,20px)", fontWeight:700, cursor:"pointer" }}>⬇</button>
              <label title="バックアップから復元（ファイルをアプリに読み込む）" style={{ flex:1, background:"rgba(80,140,230,.25)", border:"1px solid rgba(150,190,255,.5)", borderRadius:6, color:"#fff", padding:"8px 4px", fontSize:"clamp(16px,2.4vw,20px)", fontWeight:700, cursor:"pointer", textAlign:"center" }}>⬆<input type="file" accept=".json" style={{ display:"none" }} onChange={e => { importBackup(e.target.files[0]); e.target.value = ""; }} /></label>
              <button onClick={() => loadData(true)} title="更新" style={{ flex:1, background:"rgba(255,255,255,.18)", border:"1px solid rgba(255,255,255,.35)", borderRadius:6, color:"#fff", padding:"8px 4px", fontSize:"clamp(16px,2.4vw,20px)", cursor:"pointer" }}>⟳</button>
              <button onClick={() => setPwModal(true)} title="パスワード変更" style={{ flex:1, background:"rgba(255,255,255,.1)", border:"1px solid rgba(255,255,255,.2)", borderRadius:6, color:"rgba(255,255,255,.75)", padding:"8px 4px", fontSize:"clamp(16px,2.4vw,20px)", cursor:"pointer" }}>🔑</button>
              <button onClick={() => db.auth.signOut()} title="ログアウト" style={{ flex:1, background:"rgba(220,50,50,.25)", border:"1px solid rgba(255,100,100,.4)", borderRadius:6, color:"rgba(255,180,180,.9)", padding:"8px 4px", fontSize:"clamp(16px,2.4vw,20px)", cursor:"pointer" }}>⏻</button>
            </div>
          </div>
        </aside>
      )}

      {/* ── Main area ──────────────────────────── */}
      <div style={{ flex:1, display:"flex", flexDirection:"column", minWidth:0 }}>

        {isMobile && (
          <header className="no-print" style={{ background:"linear-gradient(135deg,#061B44,#082B66)", color:"#fff", padding:"12px 16px 10px", position:"sticky", top:0, zIndex:100, boxShadow:"0 2px 8px rgba(6,27,68,.25)" }}>
            <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between" }}>
              <div style={{ flex:1, minWidth:0 }}>
                <div style={{ fontSize:"clamp(12px,1.4vw,14px)", opacity:.55, letterSpacing:"0.08em" }}>倫理法人会 南部地区事務局</div>
                <div style={{ fontSize:"clamp(16px,2.4vw,20px)", fontWeight:700, letterSpacing:"0.02em" }}>
                  {TABS.find(t => t.id === activeNavId)?.label || "南部地区5単会タスク管理"}
                </div>
              </div>
              <div style={{ display:"flex", gap:8, alignItems:"center", flexShrink:0 }}>
                {lastUpdated && !refreshing && (
                  <span style={{ fontSize:"clamp(12px,1.4vw,14px)", opacity:.5 }}>
                    {lastUpdated.toLocaleTimeString("ja-JP", { hour:"2-digit", minute:"2-digit" })}
                  </span>
                )}
                {refreshing && (
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" style={{ animation:"spin 1s linear infinite", flexShrink:0, opacity:.7 }}>
                    <path d="M21 12a9 9 0 1 1-3-6.7" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />
                  </svg>
                )}
                <button onClick={() => loadData(true)} style={{ background:"rgba(255,255,255,.15)", border:"1px solid rgba(255,255,255,.25)", borderRadius:10, color:"#fff", width:46, height:46, cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0, overflow:"hidden" }} aria-label="更新">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none"><path d="M21 12a9 9 0 1 1-3-6.7" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" /></svg>
                </button>
                <button onClick={() => setMobileDrawer(true)} style={{ background:"rgba(255,255,255,.15)", border:"1px solid rgba(255,255,255,.25)", borderRadius:10, color:"#fff", width:46, height:46, cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0, overflow:"hidden" }} aria-label="メニュー">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none"><path d="M4 6h16M4 12h16M4 18h16" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" /></svg>
                </button>
              </div>
            </div>
          </header>
        )}

        {!isOnline && (
          <div role="status" style={{ background:"#37474F", color:"#fff", padding:"6px 22px", fontSize:"clamp(12px,1.4vw,14px)", fontWeight:600, display:"flex", alignItems:"center", gap:8 }}>
            <span>📡</span>
            <span>オフライン — キャッシュデータを表示しています。保存操作はオンライン復帰後に反映されます。</span>
          </div>
        )}

        {todaysSpeakers.length > 0 && (
          <div role="banner" style={{ background:"linear-gradient(90deg,#B71C1C,#C62828)", color:"#fff", padding:"8px 22px", fontSize:"clamp(12px,1.4vw,14px)", fontWeight:700, display:"flex", alignItems:"center", gap:10, flexWrap:"wrap" }}>
            <span style={{ fontSize:"clamp(16px,2.4vw,20px)" }}>🎤</span>
            <span>本日のモーニングセミナー：</span>
            {todaysSpeakers.map(sp => {
              const ch = getChapter(sp.chapterId);
              return <span key={sp.id} style={{ background:"rgba(255,255,255,.2)", padding:"2px 10px", borderRadius:12 }}>{ch.name}　{sp.speakerName} 様「{sp.topic}」</span>;
            })}
          </div>
        )}

        {["document","sptasks","contact","tasks","calendar"].includes(tab) && (
          <div className="no-print" style={{ padding:"8px 20px 0" }}>
            <button onClick={() => setTab(["document","sptasks","contact"].includes(tab) ? "speakers" : "dashboard")}
              style={{ background:"none", border:"none", color:"#061B44", cursor:"pointer", fontSize:"clamp(12px,1.4vw,14px)", fontWeight:600, display:"inline-flex", alignItems:"center", gap:4, padding:"4px 0" }}>
              ← {["document","sptasks","contact"].includes(tab) ? "講師管理" : "ダッシュボード"}へ戻る
            </button>
          </div>
        )}

        <main style={{ flex:1, padding:"16px 20px", maxWidth:1200, margin:"0 auto", width:"100%", boxSizing:"border-box", paddingBottom: isMobile ? 100 : 16 }}>
          <ErrorBoundary key={tab}>
            {tab === "dashboard" && <Dashboard speakers={scopedSpeakers} tasks={scopedTasks} weekDates={weekDates} today={today} onView={onViewDoc} setTab={setTab} onFormUrl={setFormUrlModal} onGoSpeakers={onGoSpeakers} onAddForDate={onAddSpeakerForDate} updateSpeaker={updateSpeaker} showToast={showToast} chapterSettings={chapterSettings} onOpenSettings={() => setSettingsOpen(true)} scopeChapter={scopeChapter} currentUserName={currentUserName} showTutorial={showTutorial} onCloseTutorial={closeTutorial} />}
            {tab === "calendar"  && <CalendarView speakers={speakers} weekDates={weekDates} weekOffset={weekOffset} setWeekOffset={setWeekOffset} today={today} onSpeaker={onViewDoc} onAddForDate={onAddSpeakerForDate} scopeChapter={scopeChapter} />}
            {tab === "speakers"  && <SpeakersView speakers={scopedSpeakers} allSpeakers={speakers} filterCh={filterCh} filterSt={filterSt} setFilterCh={onSetFilterCh} setFilterSt={onSetFilterSt} today={today} onEdit={onEditSpeaker} onDelete={deleteSpeaker} onDeleteNextMs={deleteNextDayMs} onRestoreNextMs={restoreNextDayMs} onRestoreEve={restoreEve} onDoc={onViewDoc} onEmail={setEmailModal} onFormUrl={setFormUrlModal} onLine={openLine} updateSpeaker={updateSpeaker} showToast={showToast} showConfirm={showConfirm} onAdd={onAddSpeaker} onDuplicate={onDuplicateSpeaker} onTasks={onOpenSpeakerTasks} onMerge={requestMerge} chapterSettings={chapterSettings} inboxPending={inboxPending} onOpenInbox={() => { setInboxOpen(true); loadSubmissions(); }} />}
            {tab === "document"  && <DocumentView speakers={speakers} docSpeaker={docSpeaker} setDocSpeaker={setDocSpeaker} today={today} chapterSettings={chapterSettings} showToast={showToast} showConfirm={showConfirm} />}
            {tab === "tasks"     && <TasksView tasks={scopedTasks} emails={emails} today={today} newTask={newTask} setNewTask={setNewTask} onToggle={onToggleTask} onDelete={onDeleteTask} onAdd={onAddTask} onAddBatch={onAddBatchTask} onUpdate={onUpdateTask} onDeleteDone={onDeleteDoneTasks} onAddTaskDirect={onAddTaskDirect} onAddTaskBatchDirect={onAddTaskBatchDirect} showToast={showToast} lockChapterId={scopeChapter} />}
            {tab === "sptasks"   && <SpeakerTasksView speakers={scopedSpeakers} today={today} updateSpeaker={updateSpeaker} showToast={showToast} onEmail={setEmailModal} onEdit={onEditSpeaker} currentUserName={currentUserName} focusId={focusSpeakerId} onFocusHandled={() => setFocusSpeakerId(null)} />}
            {tab === "contact"   && <SpeakerContactView speakers={scopedSpeakers} today={today} onEmail={setEmailModal} onLine={openLine} updateSpeaker={updateSpeaker} showToast={showToast} />}
            {tab === "flyer"     && <FlyerView speakers={scopedSpeakers} today={today} showToast={showToast} updateSpeaker={updateSpeaker} />}
            {tab === "ranking"   && <RankingView tasks={scopedTasks} speakers={scopedSpeakers} today={today} />}
          </ErrorBoundary>
        </main>

        {isMobile && (
          <nav className="no-print" style={{ position:"fixed", bottom:0, left:0, right:0, background:"#fff", borderTop:"1px solid #F1F5F9", display:"flex", zIndex:100, boxShadow:"0 -2px 10px rgba(0,0,0,.08)", paddingBottom:"env(safe-area-inset-bottom,0px)" }}>
            {mobileTabIds.map(id => {
              const t = TABS.find(x => x.id === id);
              if (!t) return null;
              const isActive = activeNavId === id;
              return (
                <button key={id} onClick={() => setTab(id)}
                  style={{ flex:1, padding:"10px 4px 12px", border:"none", background:"transparent", color: isActive ? "#061B44" : "#98A2B3", cursor:"pointer", fontSize:"clamp(12px,1.4vw,14px)", fontWeight: isActive ? 700 : 400, display:"flex", flexDirection:"column", alignItems:"center", gap:3, position:"relative" }}>
                  {isActive && <span style={{ position:"absolute", top:0, left:"50%", transform:"translateX(-50%)", width:36, height:3, borderRadius:2, background:"#061B44" }} />}
                  <span style={{ fontSize:"clamp(20px,3vw,28px)", lineHeight:1 }}>{mobileIcon[id] || t.icon}</span>
                  <span>{mobileLabel[id] || t.label}</span>
                  {!!t.badge && t.badge > 0 && (
                    <span style={{ position:"absolute", top:4, right:"50%", transform:"translateX(18px)", background:"#EF5350", color:"#fff", fontSize:"clamp(12px,1.4vw,14px)", fontWeight:700, padding:"2px 6px", borderRadius:8, lineHeight:1.2 }}>{t.badge}</span>
                  )}
                </button>
              );
            })}
            <button onClick={() => setSettingsOpen(true)}
              style={{ flex:1, padding:"10px 4px 12px", border:"none", background:"transparent", color: settingsOpen ? "#061B44" : "#98A2B3", cursor:"pointer", fontSize:"clamp(12px,1.4vw,14px)", fontWeight: settingsOpen ? 700 : 400, display:"flex", flexDirection:"column", alignItems:"center", gap:3 }}>
              <span style={{ fontSize:"clamp(20px,3vw,28px)", lineHeight:1 }}>⚙</span>
              <span>設定</span>
            </button>
          </nav>
        )}
      </div>

      {/* ── Mobile drawer ── */}
      {isMobile && mobileDrawer && (
        <>
          <div onClick={() => setMobileDrawer(false)} style={{ position:"fixed", inset:0, background:"rgba(0,0,0,.45)", zIndex:200 }} />
          <div style={{ position:"fixed", top:0, right:0, bottom:0, width:280, background:"linear-gradient(180deg,#061B44 0%,#082B66 100%)", zIndex:201, display:"flex", flexDirection:"column", boxShadow:"-4px 0 24px rgba(6,27,68,.35)", paddingBottom:"env(safe-area-inset-bottom,0px)" }}>
            <div style={{ padding:"18px 16px 14px", borderBottom:"1px solid rgba(255,255,255,.1)", display:"flex", justifyContent:"space-between", alignItems:"flex-start" }}>
              <div>
                <div style={{ fontSize:"clamp(12px,1.4vw,14px)", color:"rgba(255,255,255,.5)", letterSpacing:"0.08em" }}>倫理法人会 南部地区事務局</div>
                <div style={{ fontSize:"clamp(16px,2.4vw,20px)", fontWeight:700, color:"#fff", marginTop:3 }}>南部地区5単会<br/>タスク管理</div>
              </div>
              <button onClick={() => setMobileDrawer(false)} style={{ background:"rgba(255,255,255,.15)", border:"none", borderRadius:8, color:"#fff", padding:"8px 12px", fontSize:"clamp(16px,2.4vw,20px)", cursor:"pointer" }}>✕</button>
            </div>
            <nav style={{ flex:1, overflowY:"auto", padding:"10px 8px" }}>
              {TABS.filter(t => primaryTabIds.has(t.id)).map(t => (
                <button key={t.id} onClick={() => { setTab(t.id); setMobileDrawer(false); }}
                  style={{ display:"flex", alignItems:"center", gap:12, width:"100%", padding:"13px 14px", borderRadius:10, border:"none", background: activeNavId === t.id ? "rgba(255,255,255,.18)" : "transparent", color: activeNavId === t.id ? "#fff" : "rgba(255,255,255,.75)", cursor:"pointer", fontWeight: activeNavId === t.id ? 700 : 500, textAlign:"left", fontSize:"clamp(16px,2.4vw,20px)", marginBottom:2 }}>
                  <span style={{ fontSize:"clamp(20px,3vw,28px)", width:28, textAlign:"center", flexShrink:0 }}>{t.icon}</span>
                  <span style={{ flex:1 }}>{t.label}</span>
                  {!!t.badge && t.badge > 0 && <span style={{ background:"#EF5350", color:"#fff", fontSize:"clamp(13px,1.8vw,16px)", fontWeight:700, padding:"2px 8px", borderRadius:10 }}>{t.badge}</span>}
                </button>
              ))}
              <div style={{ height:1, background:"rgba(255,255,255,.12)", margin:"8px 8px" }} />
              {TABS.filter(t => secondaryTabIds.has(t.id)).map(t => (
                <button key={t.id} onClick={() => { setTab(t.id); setMobileDrawer(false); }}
                  style={{ display:"flex", alignItems:"center", gap:12, width:"100%", padding:"11px 14px", borderRadius:10, border:"none", background: activeNavId === t.id ? "rgba(255,255,255,.18)" : "transparent", color: activeNavId === t.id ? "#fff" : "rgba(255,255,255,.55)", cursor:"pointer", fontWeight: activeNavId === t.id ? 700 : 400, textAlign:"left", fontSize:"clamp(16px,2.4vw,20px)", marginBottom:2 }}>
                  <span style={{ fontSize:"clamp(20px,3vw,28px)", width:28, textAlign:"center", flexShrink:0 }}>{t.icon}</span>
                  <span style={{ flex:1 }}>{t.label}</span>
                  {!!t.badge && t.badge > 0 && <span style={{ background:"#EF5350", color:"#fff", fontSize:"clamp(13px,1.8vw,16px)", fontWeight:700, padding:"2px 8px", borderRadius:10 }}>{t.badge}</span>}
                </button>
              ))}
              {TABS.filter(t => !primaryTabIds.has(t.id) && !secondaryTabIds.has(t.id) && !mobileTabIds.includes(t.id) && t.id !== 'sptasks').map(t => (
                <button key={t.id} onClick={() => { setTab(t.id); setMobileDrawer(false); }}
                  style={{ display:"flex", alignItems:"center", gap:12, width:"100%", padding:"11px 14px", borderRadius:10, border:"none", background: activeNavId === t.id ? "rgba(255,255,255,.18)" : "transparent", color: activeNavId === t.id ? "#fff" : "rgba(255,255,255,.55)", cursor:"pointer", fontWeight: activeNavId === t.id ? 700 : 400, textAlign:"left", fontSize:"clamp(16px,2.4vw,20px)", marginBottom:2 }}>
                  <span style={{ fontSize:"clamp(20px,3vw,28px)", width:28, textAlign:"center", flexShrink:0 }}>{t.icon}</span>
                  <span style={{ flex:1 }}>{t.label}</span>
                  {!!t.badge && t.badge > 0 && <span style={{ background:"#EF5350", color:"#fff", fontSize:"clamp(13px,1.8vw,16px)", fontWeight:700, padding:"2px 8px", borderRadius:10 }}>{t.badge}</span>}
                </button>
              ))}
              <div style={{ height:1, background:"rgba(255,255,255,.12)", margin:"8px 8px" }} />
              {/* 文字サイズ切り替え 大・中・小 */}
              <div style={{ margin:"4px 8px 10px" }}>
                <div style={{ fontSize:"clamp(11px,1.4vw,13px)", color:"rgba(255,255,255,.45)", marginBottom:5, paddingLeft:4, letterSpacing:"0.06em" }}>文字サイズ</div>
                <div style={{ display:"flex", gap:4 }}>
                  {SCALE_OPTIONS.map(opt => (
                    <button
                      key={opt.key}
                      onClick={() => changeFontScale(opt.key)}
                      style={{
                        flex:1,
                        background: fontScale === opt.key ? "rgba(255,255,255,.3)" : "rgba(255,255,255,.1)",
                        border: fontScale === opt.key ? "1.5px solid rgba(255,255,255,.65)" : "1px solid rgba(255,255,255,.2)",
                        borderRadius:8,
                        color: fontScale === opt.key ? "#fff" : "rgba(255,255,255,.65)",
                        padding:"10px 4px",
                        fontSize: opt.key === 'small' ? 13 : opt.key === 'medium' ? 16 : 19,
                        fontWeight: fontScale === opt.key ? 700 : 500,
                        cursor:"pointer",
                        lineHeight:1,
                      }}
                    >文{opt.label}</button>
                  ))}
                </div>
              </div>
              <button onClick={() => { setSettingsOpen(true); setMobileDrawer(false); }}
                style={{ display:"flex", alignItems:"center", gap:12, width:"100%", padding:"11px 14px", borderRadius:10, border:"none", background:"transparent", color:"rgba(255,255,255,.55)", cursor:"pointer", fontWeight:400, textAlign:"left", fontSize:"clamp(16px,2.4vw,20px)", marginBottom:2 }}>
                <span style={{ fontSize:"clamp(20px,3vw,28px)", width:28, textAlign:"center", flexShrink:0 }}>⚙</span>
                <span>設定</span>
              </button>
            </nav>
            <div style={{ padding:"10px 12px", borderTop:"1px solid rgba(255,255,255,.1)" }}>
              <div style={{ display:"flex", gap:4, marginBottom:4 }}>
                <button onClick={toggleTutorial} title="チュートリアル表示 / 非表示" style={{ flex:1, background: showTutorial ? "rgba(255,213,79,.35)" : "rgba(255,255,255,.1)", border: showTutorial ? "1px solid rgba(255,213,79,.7)" : "1px solid rgba(255,255,255,.2)", borderRadius:6, color: showTutorial ? "#fff" : "rgba(255,255,255,.75)", padding:"9px 4px", fontSize:"clamp(14px,2vw,17px)", fontWeight:700, cursor:"pointer" }}>📘 チュートリアル{showTutorial ? "：表示中" : ""}</button>
              </div>
              <div style={{ display:"flex", gap:4 }}>
                <button onClick={() => loadData(true)} title="更新" style={{ flex:1, background:"rgba(255,255,255,.1)", border:"1px solid rgba(255,255,255,.2)", borderRadius:6, color:"rgba(255,255,255,.75)", padding:"9px 4px", fontSize:"clamp(16px,2.4vw,20px)", cursor:"pointer" }}>⟳</button>
                <button onClick={exportBackup} title="バックアップを自分のPCに保存" style={{ flex:1, background:"rgba(220,80,80,.25)", border:"1px solid rgba(255,150,150,.5)", borderRadius:6, color:"#fff", padding:"9px 4px", fontSize:"clamp(16px,2.4vw,20px)", fontWeight:700, cursor:"pointer" }}>⬇</button>
                <label title="バックアップから復元（ファイルをアプリに読み込む）" style={{ flex:1, background:"rgba(80,140,230,.25)", border:"1px solid rgba(150,190,255,.5)", borderRadius:6, color:"#fff", padding:"9px 4px", fontSize:"clamp(16px,2.4vw,20px)", fontWeight:700, cursor:"pointer", textAlign:"center" }}>⬆<input type="file" accept=".json" style={{ display:"none" }} onChange={e => { importBackup(e.target.files[0]); e.target.value=""; setMobileDrawer(false); }} /></label>
              </div>
            </div>
          </div>
        </>
      )}

      {pwModal && (() => {
        const PwModal = () => {
          const [cur, setCur] = useState('');
          const [nw, setNw] = useState('');
          const [nw2, setNw2] = useState('');
          const [msg, setMsg] = useState('');
          const [saving, setSaving] = useState(false);
          const handlePw = async () => {
            if (nw.length < 6) { setMsg('パスワードは6文字以上にしてください'); return; }
            if (nw !== nw2) { setMsg('新しいパスワードが一致しません'); return; }
            setSaving(true); setMsg('');
            const { error } = await db.auth.updateUser({ password: nw });
            if (error) setMsg('変更に失敗しました: ' + error.message);
            else { setMsg('✅ パスワードを変更しました'); setTimeout(() => setPwModal(false), 1200); }
            setSaving(false);
          };
          const pwInp = { width:'100%', boxSizing:'border-box', border:'1.5px solid #D9E1EE', borderRadius:8, padding:'10px 12px', fontSize:14, outline:'none', marginBottom:12 };
          return (
            <div style={OV} onClick={() => setPwModal(false)}>
              <div style={{ ...MOD, maxWidth:400 }} onClick={e => e.stopPropagation()}>
                <div style={MH}>🔑 パスワード変更</div>
                <div style={{ marginTop:12 }}>
                  <label style={{ fontSize:13, fontWeight:600, color:'#667085', display:'block', marginBottom:4 }}>新しいパスワード</label>
                  <input type="password" value={nw} onChange={e => setNw(e.target.value)} placeholder="6文字以上" style={pwInp} />
                  <label style={{ fontSize:13, fontWeight:600, color:'#667085', display:'block', marginBottom:4 }}>新しいパスワード（確認）</label>
                  <input type="password" value={nw2} onChange={e => setNw2(e.target.value)} placeholder="もう一度入力" style={pwInp} />
                  {msg && <div style={{ fontSize:13, padding:'8px 12px', borderRadius:8, marginBottom:12, background: msg.startsWith('✅') ? '#E8FFF8' : '#FFEBEE', color: msg.startsWith('✅') ? '#16813A' : '#B71C1C', fontWeight:600 }}>{msg}</div>}
                  <button onClick={handlePw} disabled={saving} style={{ ...BP, width:'100%', padding:'11px 0', fontSize:15 }}>{saving ? '変更中...' : 'パスワードを変更'}</button>
                </div>
              </div>
            </div>
          );
        };
        return <PwModal />;
      })()}
      {settingsOpen && <SettingsModal chapterSettings={chapterSettings} onSave={saveChapterSettings} onClose={() => setSettingsOpen(false)} saving={settingsSaving} lockChapterId={scopeChapter} />}
      {showForm && <SpeakerForm key={editSpeaker?.id || 'new'} initial={editSpeaker} speakers={speakers} onSave={addOrUpdateSpeaker} onClose={onCloseForm} saving={isSaving} onEditExisting={onEditSpeaker} onGoToList={() => { onCloseForm(); setTab('speakers'); }} />}
      {inboxOpen && <FormInboxModal submissions={scopedSubmissions} error={subsError} loading={subsLoading} speakers={speakers} onApply={applySubmission} onReload={loadSubmissions} onClose={() => setInboxOpen(false)} />}
      {emailModal && <EmailModal speaker={emailModal.speaker || emailModal} defaultType={emailModal.defaultType} onClose={onCloseEmail} onDone={onDoneEmail} chapterSettings={chapterSettings} showToast={showToast} onSaveSettings={saveChapterSettings} scopeChapter={scopeChapter} allSpeakers={speakers} />}
      {formUrlModal !== undefined && <FormURLModal speaker={formUrlModal} onClose={onCloseFormUrl} showToast={showToast} chapterSettings={chapterSettings} updateSpeaker={updateSpeaker} onCreateSpeaker={createSpeakerStub} onFindSame={findExistingSpeaker} speakers={speakers} onSaveMsBase={saveMsBase} onGoToList={() => { setFormUrlModal(undefined); setTab('speakers'); }} />}

      {lineModal && (
        <div style={OV} onClick={() => setLineModal(null)} role="presentation">
          <div role="dialog" aria-modal="true" aria-label="LINEグループ送信プレビュー" style={{ ...MOD, maxWidth:480 }} onClick={e => e.stopPropagation()}>
            <div style={MH}><span style={{ color:"#06C755", fontSize:"clamp(20px,3vw,28px)" }}>●</span> LINEグループ送信プレビュー</div>
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginTop:10, marginBottom:6 }}>
              <span style={{ fontSize:"clamp(11px,1.3vw,13px)", color:"#667085" }}>パターン {(lineModal.patternIdx % 10) + 1} / 10</span>
              <button style={{ background:"#F5F5F5", color:"#37474F", border:"1px solid #D0D7E2", borderRadius:6, padding:"5px 12px", fontSize:"clamp(11px,1.3vw,13px)", fontWeight:700, cursor:"pointer" }}
                onClick={() => { const next = (lineModal.patternIdx || 0) + 1; setLineModal({ ...lineModal, patternIdx: next, msg: buildLineMsg(lineModal.speaker, next) }); }}>
                🔄 別の文面
              </button>
            </div>
            <pre style={{ background:"#E8F5E9", borderRadius:8, padding:12, fontSize:"clamp(12px,1.4vw,14px)", lineHeight:1.8, whiteSpace:"pre-wrap", border:"1px solid #A5D6A7", maxHeight:260, overflowY:"auto" }}>{lineModal.msg}</pre>
            <div style={{ display:"flex", gap:8, marginTop:14 }}>
              <button style={BG} onClick={() => {
                navigator.clipboard?.writeText(lineModal.msg).catch(() => {});
                updateSpeaker(lineModal.speakerId, { lineNotified: true });
                setLineModal(null);
                showToast("コピーしました！LINEに貼り付けてください");
              }}>📋 コピーしてLINEへ</button>
              <button style={BC} onClick={() => setLineModal(null)}>閉じる</button>
            </div>
          </div>
        </div>
      )}

      {confirm && (
        <div style={{ ...OV, zIndex: (OV.zIndex || 0) + 100 }} role="presentation">
          <div role="alertdialog" aria-modal="true" aria-label="確認" style={{ background:"#fff", borderRadius:10, padding:"24px 28px", maxWidth: confirm.danger ? 460 : 360, width:"100%", boxShadow:"0 8px 32px rgba(0,0,0,.18)" }}>
            <div style={{ fontSize:"clamp(13px,1.8vw,16px)", fontWeight:700, color:"#061B44", marginBottom:14 }}>⚠ 確認</div>
            <div style={{ fontSize:"clamp(13px,1.8vw,16px)", color:"#37474F", marginBottom:20, whiteSpace:"pre-line", lineHeight:1.7 }}>{confirm.msg}</div>
            {confirm.warning && (
              <div style={{ background:"#FFEBEE", border:"2px solid #B71C1C", borderRadius:8, padding:"10px 12px", marginBottom:16, color:"#B71C1C", fontWeight:700, fontSize:"clamp(13px,1.6vw,15px)", lineHeight:1.6 }}>⚠ {confirm.warning}</div>
            )}
            <div style={{ display:"flex", gap:8, justifyContent:"flex-end" }}>
              <button style={BC} onClick={() => setConfirm(null)}>キャンセル</button>
              {confirm.altLabel && (
                <button style={{ ...BC, color:"#B71C1C", borderColor:"#EF9A9A", fontWeight:700 }} onClick={() => { const alt = confirm.onAlt; setConfirm(null); alt(); }}>{confirm.altLabel}</button>
              )}
              <button style={{ ...BP, background: (confirm.okLabel && !confirm.danger) ? "#061B44" : "#B71C1C" }} onClick={() => { confirm.onOk(); setConfirm(null); }}>{confirm.okLabel || "削除する"}</button>
            </div>
          </div>
        </div>
      )}

      {compareModal && (
        <RecordCompareModal
          recordA={compareModal.recordA} recordB={compareModal.recordB} mode={compareModal.mode}
          onClose={() => setCompareModal(null)}
          onMerge={mergeSpeakers}
          onDelete={deleteSpeakerIds}
        />
      )}

      {restoreModal && (
        <div style={OV} role="presentation">
          <div role="dialog" aria-modal="true" aria-label="バックアップ復元プレビュー" style={{ background:"#fff", borderRadius:10, padding:"24px 28px", maxWidth:480, width:"92%", boxShadow:"0 8px 32px rgba(0,0,0,.18)" }}>
            <div style={{ fontSize:"clamp(15px,2vw,18px)", fontWeight:700, color:"#061B44", marginBottom:14 }}>⬆ バックアップから復元</div>

            <div style={{ background:"#F5F7FA", borderRadius:8, padding:"10px 14px", marginBottom:14, fontSize:"clamp(12px,1.4vw,14px)", color:"#37474F" }}>
              <div style={{ fontWeight:700, marginBottom:6 }}>📄 {restoreModal.filename}</div>
              <div>作成日時: {restoreModal.data.exportedAt ? new Date(restoreModal.data.exportedAt).toLocaleString('ja-JP') : '不明'}</div>
              <div>バックアップ内容: 講師 {restoreModal.data.speakers.length}件 / タスク {restoreModal.data.tasks.length}件</div>
            </div>

            <div style={{ fontSize:"clamp(12px,1.4vw,14px)", color:"#37474F", marginBottom:8, fontWeight:700 }}>復元方法の比較:</div>
            <table style={{ width:"100%", borderCollapse:"collapse", fontSize:"clamp(11px,1.3vw,13px)", marginBottom:16 }}>
              <thead>
                <tr style={{ background:"#F1F5F9" }}>
                  <th style={{ padding:"6px 8px", textAlign:"left", border:"1px solid #D9E1EE" }}></th>
                  <th style={{ padding:"6px 8px", textAlign:"center", border:"1px solid #D9E1EE" }}>マージ（推奨）</th>
                  <th style={{ padding:"6px 8px", textAlign:"center", border:"1px solid #D9E1EE" }}>完全置換</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td style={{ padding:"6px 8px", border:"1px solid #D9E1EE", fontWeight:700 }}>講師</td>
                  <td style={{ padding:"6px 8px", border:"1px solid #D9E1EE", textAlign:"center", color:"#2E7D32" }}>
                    +{restoreModal.diff.speakers.add} 追加 / {restoreModal.diff.speakers.update} 上書き<br/>
                    <span style={{ color:"#667085" }}>現在の{restoreModal.diff.speakers.keep}件は保持</span>
                  </td>
                  <td style={{ padding:"6px 8px", border:"1px solid #D9E1EE", textAlign:"center", color:"#B71C1C" }}>
                    全{restoreModal.diff.speakers.keep + restoreModal.diff.speakers.update}件削除<br/>
                    →{restoreModal.data.speakers.length}件に置換
                  </td>
                </tr>
                <tr>
                  <td style={{ padding:"6px 8px", border:"1px solid #D9E1EE", fontWeight:700 }}>タスク</td>
                  <td style={{ padding:"6px 8px", border:"1px solid #D9E1EE", textAlign:"center", color:"#2E7D32" }}>
                    +{restoreModal.diff.tasks.add} 追加 / {restoreModal.diff.tasks.update} 上書き<br/>
                    <span style={{ color:"#667085" }}>現在の{restoreModal.diff.tasks.keep}件は保持</span>
                  </td>
                  <td style={{ padding:"6px 8px", border:"1px solid #D9E1EE", textAlign:"center", color:"#B71C1C" }}>
                    全{restoreModal.diff.tasks.keep + restoreModal.diff.tasks.update}件削除<br/>
                    →{restoreModal.data.tasks.length}件に置換
                  </td>
                </tr>
              </tbody>
            </table>

            <div style={{ display:"flex", gap:8, flexWrap:"wrap", justifyContent:"flex-end" }}>
              <button style={BC} onClick={() => setRestoreModal(null)}>キャンセル</button>
              <button
                style={{ ...BP, background:"#B71C1C" }}
                onClick={() => {
                  setConfirm({
                    msg: `完全置換は現在のデータを全て削除します。バックアップ後に追加した講師${restoreModal.diff.speakers.keep}件・タスク${restoreModal.diff.tasks.keep}件が消えます。本当に続けますか？`,
                    okLabel: "完全置換する",
                    onOk: () => executeRestore('replace'),
                  });
                }}
                title="現在のデータを全削除してバックアップを完全復元"
              >⚠ 完全置換</button>
              <button style={{ ...BP, background:"#2E7D32" }} onClick={() => executeRestore('merge')} title="バックアップを現在のデータに追加・上書き">マージで復元</button>
            </div>
          </div>
        </div>
      )}

      {showHelp && (
        <div style={OV} role="presentation" onClick={() => setShowHelp(false)}>
          <div role="dialog" aria-modal="true" aria-label="キーボードショートカット" style={{ ...MOD, maxWidth:420 }} onClick={e => e.stopPropagation()}>
            <div style={MH}>⌨ キーボードショートカット</div>
            <table style={{ width:"100%", borderCollapse:"collapse", marginTop:8 }}>
              <tbody>
                {[
                  ["?", "このヘルプを表示 / 非表示"],
                  ["R", "データを再読み込み"],
                  ["N（講師管理）", "新規講師登録フォームを開く"],
                  ["E（確認書）", "現在の講師を編集フォームで開く"],
                  ["Ctrl + Enter（フォーム内）", "講師フォームを保存"],
                  ["← →（確認書）", "前後の講師に移動"],
                  ["Esc", "モーダル・ダイアログを閉じる"],
                  ["1", "ダッシュボードへ"],
                  ["2", "講師管理へ"],
                  ["3", "チラシ管理へ"],
                ].map(([key, desc]) => (
                  <tr key={key} style={{ borderBottom:"1px solid #F5F5F5" }}>
                    <td style={{ padding:"8px 12px", width:200 }}><kbd style={{ background:"#F1F5F9", border:"1px solid #D9E1EE", borderRadius:4, padding:"2px 8px", fontSize:"clamp(12px,1.4vw,14px)", fontFamily:"monospace", fontWeight:700, color:"#37474F" }}>{key}</kbd></td>
                    <td style={{ padding:"8px 12px", fontSize:"clamp(12px,1.4vw,14px)", color:"#667085" }}>{desc}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div style={{ marginTop:14, padding:"10px 14px", background:"#E3F2FD", borderRadius:8, fontSize:"clamp(12px,1.4vw,14px)", color:"#1565C0" }}>
              <div style={{ fontWeight:700, marginBottom:6 }}>💡 機能ヒント</div>
              <ul style={{ lineHeight:1.8, paddingLeft:16 }}>
                <li>ダッシュボードの 📝 事務局メモ で電話メモや申し送りを記録できます（自分のブラウザのみ）</li>
                <li>講師管理の「⚡ 要対応のみ」で30日以内の未確認・情報不足の講師を絞り込めます</li>
                <li>変更はリアルタイムで全ユーザーに反映されます（Supabase Realtime）</li>
              </ul>
            </div>
            <button style={{ ...BC, marginTop:14, display:"block", width:"100%" }} onClick={() => setShowHelp(false)}>閉じる</button>
          </div>
        </div>
      )}

      {toast && (() => {
        const isErr = toast.type === "error" || toast.msg?.startsWith("⚠");
        const isInfo = toast.type === "info";
        const bg = isErr ? "#B71C1C" : isInfo ? "#1565C0" : "#1B5E20";
        return (
          <div role="alert" aria-live="assertive" style={{ position:"fixed", bottom: isMobile ? 92 : 20, left:"50%", transform:"translateX(-50%)", background: bg, color:"#fff", padding:"10px 18px", borderRadius:8, fontSize:"clamp(12px,1.4vw,14px)", fontWeight:600, boxShadow:"0 4px 16px rgba(0,0,0,.35)", zIndex:2000, display:"flex", alignItems:"center", gap:10, maxWidth:"90vw", whiteSpace:"nowrap" }}>
            <span>{toast.msg}</span>
            {toast.action && (
              <button onClick={() => { setToast(null); toast.action(); }} style={{ background:"rgba(255,255,255,.25)", border:"none", borderRadius:4, color:"#fff", padding:"3px 9px", fontSize:"clamp(12px,1.4vw,14px)", cursor:"pointer", fontWeight:700, whiteSpace:"nowrap" }}>{toast.actionLabel || "取り消し"}</button>
            )}
            <button onClick={() => setToast(null)} aria-label="閉じる" style={{ background:"rgba(255,255,255,.15)", border:"none", borderRadius:4, color:"#fff", padding:"3px 7px", fontSize:"clamp(12px,1.4vw,14px)", cursor:"pointer", fontWeight:700, marginLeft:2 }}>✕</button>
          </div>
        );
      })()}
    </div>
  );
}
