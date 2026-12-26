import { isTaskDone, extractPhotoLinks, extractSummary } from '../utils';

// 講師の行を保存するときの、「変えた項目だけ」を扱う処理。
// 古い画面（読み込んだあとに、講師がフォームで入力した内容を知らない画面）から保存しても、
// その入力を空で上書きしないために使う。

// base（画面が持っていた元の内容）と next（保存したい内容）を比べて、違う項目だけを返す
export function diffFields(base, next) {
  const out = {};
  Object.keys(next || {}).forEach(k => {
    if (k === 'id') return;
    if (JSON.stringify(next[k]) !== JSON.stringify((base || {})[k])) out[k] = next[k];
  });
  return out;
}

// チェック記録（speakerChecks）の重ね合わせ。
// fresh=DBの最新、base=画面が持っていた元の内容、mine=保存したい内容。
// 自分が変えたキーだけを fresh に重ねる（講師フォームが足した印など、自分が触っていないキーは消さない）
export function mergeSpeakerChecks(fresh, base, mine) {
  const merged = { ...(fresh || {}) };
  const b = base || {}, m = mine || {};
  new Set([...Object.keys(b), ...Object.keys(m)]).forEach(k => {
    if (JSON.stringify(b[k]) !== JSON.stringify(m[k])) {
      if (k in m) merged[k] = m[k]; else delete merged[k];
    }
  });
  return merged;
}

// 顔写真①が空で、追加の顔写真（②③）だけがあるときは、最初の1枚を①に移す
// （カードの顔写真やチラシは①を使うため。②に入れてしまっても反映されるようにする）
export function promoteExtraPhoto(sp) {
  if (!sp || sp.materialUrl) return sp;
  const first = extractPhotoLinks(sp.notes)[0];
  if (!first) return sp;
  const notes = String(sp.notes || '').replace(/\\n/g, '\n')
    .replace(new RegExp(`【${first.label}】\\s*https?://\\S+\\n?`), '')
    .replace(/\n{3,}/g, '\n\n').trim();
  return { ...sp, materialUrl: first.url, notes };
}

// 依頼中の講師に、事務局が手入力（FAXなど）で回答内容を入れたら「回答受領」の印を付ける
// （ふりがなはフォーム作成時に事務局が入れることもあるため、回答の印にはしない）
const answerParts = sp => [
  sp?.topic, sp?.materialUrl,
  extractSummary(sp?.notes), extractPhotoLinks(sp?.notes).length ? 'photo' : '',
];
export function markManualReceipt(base, next) {
  if (!base || !next) return next;
  const checks = next.speakerChecks || {};
  if (isTaskDone(checks, 'form_recvd')) return next;
  const requested = !!base.formRequestedAt || isTaskDone(base.speakerChecks, 'form_sent');
  if (!requested) return next;
  const before = answerParts(base), after = answerParts(next);
  const added = after.some((v, i) => (v || '').toString().trim() && !(before[i] || '').toString().trim());
  if (!added) return next;
  return { ...next, speakerChecks: { ...checks, form_recvd: { done: true, at: new Date().toISOString(), method: 'manual' } } };
}
