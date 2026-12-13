/**
 * 画面からの窓口。
 * テスト版の画面は GitHub Pages（公開リポジトリ）に置き、ここへ JSON を POST する（2026-12-12 マスダさん決定）。
 * 本番で画面を Xserver に移しても、同じ doPost を呼ぶだけで済む。
 * Webアプリの公開範囲は「全員」だが、合言葉（スクリプトプロパティ API_KEY）が合わない呼び出しは何もしない。
 * 合言葉は画面に書かず、マスダさんが最初に1回だけ画面で入力する（端末に記憶）。
 */
function doGet(e) {
  var o = { ok: true, name: APP.NAME, version: APP.VERSION, env: APP.ENV };
  if (e && e.parameter && e.parameter.diag) o.diag = diag_();
  return json_(o);
}

/** 原因調べ：外から呼ばれたときに、台帳と Drive が開けるか（中身は返さない） */
function diag_() {
  var r = {};
  try { SpreadsheetApp.openById(prop_('MASTER_ID')).getName(); r.master = 'ok'; } catch (err) { r.master = String(err.message || err).slice(0, 120); }
  try { DriveApp.getFolderById(prop_('ROOT_FOLDER_ID')).getName(); r.root = 'ok'; } catch (err) { r.root = String(err.message || err).slice(0, 120); }
  var t = function (k, f) { try { f(); r[k] = 'ok'; } catch (err) { r[k] = String(err.message || err).slice(0, 120); } };
  t('ping', function () { ping_(); });
  t('home', function () { homeSummary_(); });
  t('report', function () { reportStatus_(); });
  return r;
}

function doPost(e) {
  try {
    // 画面からは Content-Type: text/plain で送る（ブラウザの事前確認を起こさないため）
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (body.action === 'diag') return json_({ ok: true, diag: diag_() });
    if (body.ticket) body.user = checkTicket_(String(body.ticket));   // Xserver が出した通行証（画面から直接呼ぶとき）
    else if (!body.key || body.key !== prop_('API_KEY')) throw new Error('合言葉が違います');
    return json_({ ok: true, data: dispatch_(body.action, body.payload || {}) });
  } catch (err) {
    return json_({ ok: false, error: String(err.message || err) });
  }
}

/** Xserver の api.php が合言葉で署名した通行証を確かめる（10分で切れる） */
function checkTicket_(t) {
  var parts = t.split('.');
  if (parts.length !== 2 || t.length > 2048) throw new Error('通行証の形が違います');
  var sig = Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(parts[0], prop_('API_KEY'))).replace(/=+$/, '');
  if (sig !== parts[1]) throw new Error('通行証が正しくありません');
  var pad = parts[0] + '==='.slice((parts[0].length + 3) % 4);
  var u = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(pad)).getDataAsString());
  if (!u.exp || u.exp * 1000 < Date.now()) throw new Error('通行証の期限が切れました。画面を開き直してください');
  return { staff_id: u.sid, name: u.name };
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function dispatch_(action, p) {
  switch (action) {
    case 'ping': return ping_();
    case 'index': return getIndex_(Number(p.fy) || fiscalYear_(new Date()));
    case 'masters': return masters_();
    case 'readEvidence': return readEvidence_(p);
    case 'saveEvidence': return saveEvidence_(p);
    case 'discardEvidence': return discardEvidence_(p);
    case 'pricing': return pricingData_();
    case 'decidePrice': return decidePrice_(p);
    case 'undoPrice': return undoPrice_(p);
    case 'issueData': return issueData_();
    case 'saveIssued': return saveIssued_(p);
    case 'cancelIssued': return cancelIssued_(p);
    case 'issuedLines': return issuedLines_(p);
    case 'home': return homeSummary_();
    case 'reportStatus': return reportStatus_();
    case 'previewReport': return previewReport_(p);
    case 'runReport': return runReport_(p);
    case 'mastersFull': return masters_full_();
    case 'saveMasters': return saveMasters_(p);
    default: throw new Error('知らない操作です: ' + action);
  }
}

/** つながりの確認：版・環境・台帳の場所・件数 */
function ping_() {
  if (!prop_('MASTER_ID')) throw new Error('準備がまだです。GASエディタで setupTest を実行してください');
  var fy = fiscalYear_(new Date());
  var idx = getIndex_(fy);
  var ledger = getLedger_(fy, false);
  return {
    name: APP.NAME, version: APP.VERSION, env: APP.ENV, fiscalYear: fy,
    rootUrl: DriveApp.getFolderById(prop_('ROOT_FOLDER_ID')).getUrl(),
    ledgerUrl: ledger ? ledger.getUrl() : '',
    counts: { 仕入証憑: idx.仕入証憑.length, 見積書: idx.見積書.length, 請求書: idx.請求書.length, 紐付け: idx.紐付け.length },
    claudeKey: !!prop_('CLAUDE_API_KEY')
  };
}

function masters_() {
  var m = SpreadsheetApp.openById(prop_('MASTER_ID'));
  return { 請求先: readTable_(m, 'マスタ_請求先'), 設定: readTable_(m, 'マスタ_設定'), 種類: EVIDENCE_TYPES };
}
