/**
 * テスト版の準備。GASエディタで setupTest を1回だけ実行する。
 * 何度実行しても、作成済みの物は作り直さない。
 * 本物の「ピース商会売上報告書.xlsm」には一切触れない。
 */
function setupTest() {
  var p = props_();
  var root = getOrCreateRoot_();
  var sub = {};
  ['台帳', '仕入証憑', '発行書類', '月次報告書'].forEach(function (name) {
    sub[name] = getOrCreateChild_(root, name);
  });
  p.setProperties({
    ROOT_FOLDER_ID: root.getId(),
    LEDGER_FOLDER_ID: sub['台帳'].getId(),
    EVIDENCE_FOLDER_ID: sub['仕入証憑'].getId(),
    ISSUED_FOLDER_ID: sub['発行書類'].getId(),
    REPORT_FOLDER_ID: sub['月次報告書'].getId()
  });

  var master = getOrCreateSpreadsheet_(sub['台帳'], 'マスタ', MASTER_TABLES);
  p.setProperty('MASTER_ID', master.getId());
  seedMaster_(master);

  var fy = fiscalYear_(new Date());
  var ledger = getLedger_(fy, true);

  if (!prop_('API_KEY')) p.setProperty('API_KEY', Utilities.getUuid());

  Logger.log('合言葉は「プロジェクトの設定 → スクリプト プロパティ」の API_KEY です。画面の初回設定で入力してください。');
  Logger.log('準備できました。ルート: %s / マスタ: %s / %s年度の台帳: %s',
    root.getUrl(), master.getUrl(), String(fy), ledger.getUrl());
}

/** ルートフォルダ。場所はマスダさんの指示待ちなので、テスト版はマイドライブ直下に作る。 */
function getOrCreateRoot_() {
  var id = prop_('ROOT_FOLDER_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  var name = APP.NAME + (APP.ENV === 'test' ? '_テスト版' : '');
  var it = DriveApp.getRootFolder().getFoldersByName(name);
  return it.hasNext() ? it.next() : DriveApp.getRootFolder().createFolder(name);
}

function getOrCreateChild_(parent, name) {
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

/** スプレッドシートを作り、表ごとにシートと見出しを用意する。 */
function getOrCreateSpreadsheet_(folder, name, tables) {
  var it = folder.getFilesByName(name);
  var ss = it.hasNext() ? SpreadsheetApp.open(it.next()) : null;
  if (!ss) {
    ss = SpreadsheetApp.create(name);
    DriveApp.getFileById(ss.getId()).moveTo(folder);
  }
  Object.keys(tables).forEach(function (sheetName) {
    var sh = ss.getSheetByName(sheetName) || ss.insertSheet(sheetName);
    var head = tables[sheetName];
    var cur = sh.getRange(1, 1, 1, head.length).getValues()[0];
    if (cur.join('') === '') {
      sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold');
      sh.setFrozenRows(1);
    }
  });
  var first = ss.getSheetByName('シート1') || ss.getSheetByName('Sheet1');
  if (first && ss.getSheets().length > 1) ss.deleteSheet(first);
  return ss;
}

function seedMaster_(master) {
  var sh = master.getSheetByName('マスタ_設定');
  if (sh.getLastRow() < 2) {
    var now = new Date();
    sh.getRange(2, 1, 2, 3).setValues([
      ['売価の端数処理', 1000, now],
      ['請求書番号の基準', 'SQ260067', now]
    ]);
  }
  // v01.05 で足した設定（なければ足す）
  var have = sh.getDataRange().getValues().map(function (r) { return r[0]; });
  [['見積書番号の基準', 'MQ260000'], ['売上報告書ID', '1oY3dqRjW1RBIw_WqN2xDBvOf753DZjOTGsSz1rwCjjE'], ['既定の販売区分', '卸売'], ['担当者', '増田']]
    .forEach(function (kv) { if (have.indexOf(kv[0]) < 0) sh.appendRow([kv[0], kv[1], new Date()]); });
  var bill = master.getSheetByName('マスタ_請求先');
  if (bill.getLastRow() < 2) {
    var t = new Date();
    bill.getRange(2, 1, 2, 3).setValues([['北海道スタイル', 1, t], ['北海道開拓使', 2, t]]);
  }
}

/** 年度の台帳（スプレッドシート）。なければ create=true のときだけ作る。 */
function getLedger_(fy, create) {
  var master = SpreadsheetApp.openById(prop_('MASTER_ID'));
  var list = master.getSheetByName('台帳一覧');
  var rows = list.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === String(fy)) return SpreadsheetApp.openById(rows[i][1]);
  }
  if (!create) return null;
  var folder = DriveApp.getFolderById(prop_('LEDGER_FOLDER_ID'));
  var ss = getOrCreateSpreadsheet_(folder, '台帳_' + fy + '年度', TABLES);
  list.appendRow([fy, ss.getId(), new Date()]);
  return ss;
}

/** 決算期は4月〜翌年3月。年度は4月が属する年。 */
function fiscalYear_(d) {
  var y = d.getFullYear(), m = d.getMonth() + 1;
  return m >= 4 ? y : y - 1;
}

/** 原本の置き場所：種類フォルダ/年度/YYYY-MM。必要になったときに作る。 */
function monthFolder_(kindPropKey, d) {
  var base = DriveApp.getFolderById(prop_(kindPropKey));
  var fyFolder = getOrCreateChild_(base, fiscalYear_(d) + '年度');
  return getOrCreateChild_(fyFolder, Utilities.formatDate(d, 'Asia/Tokyo', 'yyyy-MM'));
}

/**
 * 許可を出すための関数（何も書き換えない）。
 * GAS の画面でこれを選んで「実行」し、出てきた許可の画面で「許可」を押す。
 * 外から（画面から）呼ばれたとき、台帳や Drive を読む許可がまだだと Google に断られるため。
 */
function authorizeOnce() {
  var mid = prop_('MASTER_ID');
  if (mid) SpreadsheetApp.openById(mid).getName();
  DriveApp.getRootFolder().getName();
  CalendarApp.getCalendarById('ja.japanese#holiday@group.v.calendar.google.com');
  ScriptApp.getProjectTriggers();
  UrlFetchApp.getRequest('https://api.anthropic.com/');
  Logger.log('許可が済みました（' + APP.VERSION + '）。画面を開き直してください。' + (mid ? '' : '（MASTER_ID がないので setupTest も実行してください）'));
}
