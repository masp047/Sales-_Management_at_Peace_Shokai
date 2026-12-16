/**
 * 画面からの窓口。
 * テスト版の画面は GitHub Pages（公開リポジトリ）に置き、ここへ JSON を POST する（2026-12-12 マスダさん決定）。
 * 本番で画面を Xserver に移しても、同じ doPost を呼ぶだけで済む。
 * Webアプリの公開範囲は「全員」だが、合言葉（スクリプトプロパティ API_KEY）が合わない呼び出しは何もしない。
 * 合言葉は画面に書かず、マスダさんが最初に1回だけ画面で入力する（端末に記憶）。
 */
function doGet(e) {
  var o = { ok: true, name: APP.NAME, version: APP.VERSION, env: APP.ENV };
  if (e && e.parameter && e.parameter.diag) o.diag = diag_(e.parameter.diag, e.parameter.id);
  return json_(o);
}

/** 原因調べ：外から呼ばれたときに、どこまで動くか（中身は返さない）。?diag=段階 で1段だけ試す */
function diag_(n, id) {
  var steps = {
    '1': function () { return SpreadsheetApp.openById(prop_('MASTER_ID')).getName().length; },
    '2': function () { return SpreadsheetApp.openById(prop_('MASTER_ID')).getSheetByName('台帳一覧').getDataRange().getValues().length; },
    '3': function () { var rows = SpreadsheetApp.openById(prop_('MASTER_ID')).getSheetByName('台帳一覧').getDataRange().getValues(); return rows.slice(1).map(function (r) { return String(r[0]) + ':' + String(r[1]).length; }).join(','); },
    '4': function () { var rows = SpreadsheetApp.openById(prop_('MASTER_ID')).getSheetByName('台帳一覧').getDataRange().getValues(); return SpreadsheetApp.openById(String(rows[1][1])).getName().length; },
    '5': function () { return CacheService.getScriptCache().get('x') === null; },
    '6': function () { return DriveApp.getFolderById(prop_('ROOT_FOLDER_ID')).getName().length; },
    '7': function () { return Object.keys(getIndex_(fiscalYear_(new Date()))).length; },
    '8': function () { return reportStatus_() ? 1 : 0; },
    '9': function () { return canOpenFile_(reportId_()); },
    '10': function () { return Object.keys(homeSummary_()).length; },
    '11': function () { return ping_().fiscalYear; },
    // 12：ファイルを画面へ渡せるか（中身は返さず、種類と大きさだけ）
    '12': function () {
      if (!id) { var it = DriveApp.searchFiles("mimeType = 'application/pdf' and title contains '御請求書' and trashed = false"); if (!it.hasNext()) return 'PDFなし'; id = it.next().getId(); }
      var r = fileData_({ id: id }); return r.mime + ' ' + r.base64.length;
    }
  };
  var f = steps[String(n)] || steps['1'];
  try { return { step: String(n), ok: true, v: f() }; } catch (err) { return { step: String(n), ok: false, e: String(err.message || err).slice(0, 160) }; }
}

function doPost(e) {
  try {
    // 画面からは Content-Type: text/plain で送る（ブラウザの事前確認を起こさないため）
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (body.action === 'diag') return json_({ ok: true, diag: diag_(body.step || 1) });
    if (!body.key || body.key !== prop_('API_KEY')) throw new Error('合言葉が違います');
    return json_({ ok: true, data: dispatch_(body.action, body.payload || {}) });
  } catch (err) {
    return json_({ ok: false, error: String(err.message || err) });
  }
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
    case 'readPL': return readPL_(p);
    case 'fileData': return fileData_(p);
    case 'seal': return seal_();
    case 'saveSeal': return saveSeal_(p);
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


/**
 * 画面のドロワーでファイルを見せるため、中身を base64 で返す（v01.25）。
 * Drive のプレビューを別サイトの枠の中で開くと、ブラウザの設定（他サイトの Cookie を止める）で
 * 「ファイルをプレビューできませんでした」になるため、GAS の持ち主が読んで画面へ渡す。
 * テスト版のフォルダ（ROOT_FOLDER_ID）の中にあるファイルだけを、20MB まで返す。
 */
function fileData_(p) {
  var f = DriveApp.getFileById(String(p.id || ''));
  if (!underRoot_(f)) throw new Error('このファイルは売上管理のフォルダの外にあるため開けません');
  if (f.getSize() > 20 * 1024 * 1024) throw new Error('ファイルが大きすぎます（20MB まで）');
  var b = f.getBlob();
  return { name: f.getName(), mime: b.getContentType(), base64: Utilities.base64Encode(b.getBytes()) };
}
/**
 * 会社印（請求書・見積書に押す印影）。リポジトリは公開なので画像はリポジトリに置かず、
 * テスト版のフォルダ（ROOT_FOLDER_ID）直下の「会社印.png」に置く。管理画面から登録する。
 */
var SEAL_NAME = '会社印.png';
function seal_() {
  var it = DriveApp.getFolderById(prop_('ROOT_FOLDER_ID')).getFilesByName(SEAL_NAME);
  while (it.hasNext()) {
    var f = it.next();
    if (f.isTrashed()) continue;
    var b = f.getBlob();
    return { mime: b.getContentType(), base64: Utilities.base64Encode(b.getBytes()) };
  }
  return { none: true };
}
function saveSeal_(p) {
  var b64 = String(p.base64 || '');
  if (!b64) throw new Error('画像がありません');
  var bytes = Utilities.base64Decode(b64);
  if (bytes.length > 2 * 1024 * 1024) throw new Error('画像が大きすぎます（2MB まで）');
  var root = DriveApp.getFolderById(prop_('ROOT_FOLDER_ID'));
  var it = root.getFilesByName(SEAL_NAME);
  while (it.hasNext()) it.next().setTrashed(true);
  root.createFile(Utilities.newBlob(bytes, 'image/png', SEAL_NAME));
  return { ok: true };
}

function underRoot_(f) {
  var root = prop_('ROOT_FOLDER_ID'), seen = 0, it = f.getParents();
  var stack = []; while (it.hasNext()) stack.push(it.next());
  while (stack.length && seen < 30) {
    var d = stack.shift(); seen++;
    if (d.getId() === root) return true;
    var up = d.getParents(); while (up.hasNext()) stack.push(up.next());
  }
  return false;
}
