/**
 * 月次報告書（全体設計書 8章）
 * - 売上報告書のExcelシートと同じ形の月シート「YYYY-MM_ピース商会売上報告書」を作る。
 * - 対象はその月の1日〜末日の請求書（取消を除く）。作る日は月末日、休日なら次の営業日。
 * - 書き込み先は「売上報告書ID」。本番は本物の「ピース商会売上報告書.xlsm」に直接書く（2026-12-14 マスダさん決定）。
 *   xlsm に書くときは、毎回先に控えを保存する（保存先＝マスタ_設定「月次報告の控えフォルダ」、未設定なら同じフォルダ。Xlsx.gs）。
 * - ルール（2026-12-12 マスダさん）：①同名シートがあれば警告して確認 ②「2．売上詳細」の明細行のセルだけ書く
 *   ③計算式のセルには書かない ④書いた後に確認できるようにする（画面で明細を表示）
 */
var REPORT_TEST_ID = '1oY3dqRjW1RBIw_WqN2xDBvOf753DZjOTGsSz1rwCjjE';   // テスト用スプシ版
var REPORT_PROD_ID = '1aTHnHcX30seVwDsnIctRsi9G5zvrPv2O';               // 本番の売上報告書（xlsm）

/** 書き込み先の ID。本番では、未設定やテスト用のままなら本番の xlsm にする */
function reportId_() {
  var id = String(settings_()['売上報告書ID'] || '');
  if (APP.ENV === 'prod' && (!id || id === REPORT_TEST_ID)) return REPORT_PROD_ID;
  return id || (APP.ENV === 'prod' ? REPORT_PROD_ID : REPORT_TEST_ID);
}

function settings_() {
  var o = {};
  masters_()['設定'].forEach(function (r) { o[r['項目']] = r['値']; });
  return o;
}

function reportSheetName_(ym) { return ym + '_ピース商会売上報告書'; }

/** その月の請求書から、売上詳細の行を作る */
function reportRows_(ym) {
  var y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7));
  var fy = m >= 4 ? y : y - 1;
  var st = settings_();
  var invs = [], evs = {}, links = linksOf_([fy, fy + 1].filter(function (v) { return v <= fiscalYear_(new Date()); }));
  [fy - 1, fy, fy + 1].forEach(function (v) {
    if (!getLedger_(v, false)) return;
    var idx = getIndex_(v);
    idx['請求書'].forEach(function (r) { if (!isTrue_(r['取消']) && String(r['請求日']).slice(0, 7) === ym) invs.push(r); });
    idx['仕入証憑'].forEach(function (r) { evs[r['証憑ID']] = r; });
  });
  invs.sort(function (a, b) { return String(a['請求日']).localeCompare(String(b['請求日'])) || String(a['番号']).localeCompare(String(b['番号'])); });
  return invs.map(function (inv, i) {
    var ls = links.filter(function (l) { return l['請求ID'] === inv['請求ID']; });
    var makers = [], nums = [], cost = 0;
    ls.forEach(function (l) {
      var e = evs[l['証憑ID']] || {};
      if (e['仕入れ先'] && makers.indexOf(e['仕入れ先']) < 0) makers.push(e['仕入れ先']);
      if (e['発行番号'] && nums.indexOf(e['発行番号']) < 0) nums.push(e['発行番号']);
      var ex = Number(e['税別合計']) || 0, inc = Number(e['税込合計']) || 0;
      cost += (Number(l['充てた仕入額']) || 0) * (ex > 0 && inc > 0 ? inc / ex : 1.1); // 税込みに直す（証憑の税込÷税別の割合）
    });
    return {
      'No.': i + 1, '売上日': inv['請求日'], '得意先': inv['請求先'], '販売区分': st['既定の販売区分'] || '卸売', '商品分類': '',
      '商品名': inv['件名'] || '', 'メーカー・仕入先': makers.join('・'), '規格': '', '数量': 1, '単位': '式',
      '売上単価': Number(inv['合計']) || 0, '売上金額': Number(inv['合計']) || 0, '仕入原価': Math.round(cost), '諸経費': 0,
      '担当者': st['担当者'] || '増田', '請求書': '発行済',
      '備考': (nums.join('、') || '―') + '\n' + (inv['番号'] || '―')
    };
  });
}

/**
 * 月シートを作って書く。payload: { ym:'YYYY-MM', overwrite:boolean }
 * 同名シートがあり overwrite でなければ { exists:true } を返して何もしない。
 */
function runReport_(p) {
  var ym = String(p.ym || '');
  if (!/^\d{4}-\d{2}$/.test(ym)) throw new Error('月を YYYY-MM で指定してください');
  var id = reportId_();
  if (!canOpenFile_(id)) throw new Error('売上報告書を開けません。GAS の持ち主（drive-mgr）に編集の共有をしてください');
  var file = DriveApp.getFileById(id);
  if (isXlsxFile_(file)) {
    var xrows = reportRows_(ym);
    var xr = writeXlsxReport_(id, ym, xrows, !!p.overwrite);
    if (xr.exists) return xr;
    props_().setProperty('LAST_REPORT', JSON.stringify({ ym: ym, at: new Date().toISOString(), count: xrows.length, backup: xr.backup }));
    xr.rows = xrows;
    return xr;
  }
  var book = SpreadsheetApp.openById(id);
  var name = reportSheetName_(ym);
  var sh = book.getSheetByName(name);
  if (sh && !p.overwrite) return { exists: true, sheet: name };
  if (!sh) {
    var src = book.getSheets().filter(function (s) { return /^\d{4}-\d{2}_ピース商会売上報告書$/.test(s.getName()); })
      .sort(function (a, b) { return b.getName().localeCompare(a.getName()); })[0];
    if (!src) throw new Error('複製元の月シートがありません');
    sh = src.copyTo(book).setName(name);
    book.setActiveSheet(sh); book.moveActiveSheet(1);
  }
  var rows = reportRows_(ym);

  // 「2．売上詳細」→「No.」行→「合計」行を探す
  var vals = sh.getDataRange().getValues();
  var start = -1, head = -1, end = -1;
  for (var r = 0; r < vals.length; r++) {
    var a = String(vals[r][0]);
    if (start < 0 && a.indexOf('売上詳細') >= 0) start = r;
    else if (start >= 0 && head < 0 && a === 'No.') head = r;
    else if (head >= 0 && a === '合計') { end = r; break; }
  }
  if (head < 0 || end < 0) throw new Error('「2．売上詳細」の表が見つかりません');
  var cols = vals[head].map(String);
  var first = head + 2, count = end - head - 1; // シートの行番号（1始まり）と明細行の数
  if (rows.length > count) throw new Error('明細行が足りません（' + rows.length + '件に対して' + count + '行）。行は増やしません');
  var width = cols.length;
  var range = sh.getRange(first, 1, count, width);
  var formulas = range.getFormulas();
  var values = range.getValues();
  for (var i = 0; i < count; i++) {
    for (var c = 0; c < width; c++) {
      if (formulas[i][c]) continue;                 // 計算式のセルには書かない
      var key = cols[c];
      values[i][c] = i < rows.length && key in rows[i] ? rows[i][key] : '';
    }
  }
  // 計算式のセルはそのまま残すため、1セルずつではなく「式のない連続区間」ごとに書く
  for (var i2 = 0; i2 < count; i2++) {
    var c0 = 0;
    while (c0 < width) {
      if (formulas[i2][c0]) { c0++; continue; }
      var c1 = c0; while (c1 + 1 < width && !formulas[i2][c1 + 1]) c1++;
      sh.getRange(first + i2, c0 + 1, 1, c1 - c0 + 1).setValues([values[i2].slice(c0, c1 + 1)]);
      c0 = c1 + 1;
    }
  }
  // 「対象期間」をその月の1日〜末日にする（2026-12-14 マスダさん指示）
  var top = sh.getRange(1, 1, Math.max(1, start), width), tv = top.getValues(), tf = top.getFormulas();
  for (var pr = 0; pr < tv.length; pr++) {
    var pc = tv[pr].map(String).indexOf('対象期間'); if (pc < 0) continue;
    var y0 = Number(ym.slice(0, 4)), m0 = Number(ym.slice(5, 7)), ds = [new Date(y0, m0 - 1, 1), new Date(y0, m0, 0)], k0 = 0;
    for (var cc = pc + 1; cc < width && k0 < 2; cc++) {
      if (tf[pr][cc] || !(tv[pr][cc] instanceof Date)) continue;
      sh.getRange(pr + 1, cc + 1).setValue(ds[k0]); k0++;
    }
    break;
  }
  SpreadsheetApp.flush();
  props_().setProperty('LAST_REPORT', JSON.stringify({ ym: ym, at: new Date().toISOString(), count: rows.length }));
  return { sheet: name, count: rows.length, url: book.getUrl() + '#gid=' + sh.getSheetId(), rows: rows };
}

/* ---------------- 作る日の判定 ---------------- */
function isHoliday_(d) {
  var w = d.getDay();
  if (w === 0 || w === 6) return true;
  if (isJpHoliday_(d)) return true;   // 祝日は計算で出す（Google カレンダーは使わない：会社のアカウントで無効のため）
  var key = Utilities.formatDate(d, 'Asia/Tokyo', 'yyyy-MM-dd');
  return readTable_(SpreadsheetApp.openById(prop_('MASTER_ID')), 'マスタ_休業日').some(function (r) {
    var v = r['日付'];
    return (v instanceof Date ? Utilities.formatDate(v, 'Asia/Tokyo', 'yyyy-MM-dd') : String(v)) === key;
  });
}

/** 日本の祝日か（祝日法どおりに計算。振替休日・国民の休日を含む。2020年以降の決まり） */
function isJpHoliday_(d) {
  var y = d.getFullYear(), m = d.getMonth() + 1, day = d.getDate();
  if (baseJpHoliday_(y, m, day)) return true;
  // 振替休日：祝日が日曜なら、その後の最初の祝日でない日
  if (d.getDay() !== 0) {
    var k = new Date(y, m - 1, day - 1);
    while (baseJpHoliday_(k.getFullYear(), k.getMonth() + 1, k.getDate())) {
      if (k.getDay() === 0) return true;
      k = new Date(k.getFullYear(), k.getMonth(), k.getDate() - 1);
    }
  }
  // 国民の休日：前後が祝日にはさまれた平日
  var a = new Date(y, m - 1, day - 1), b = new Date(y, m - 1, day + 1);
  return d.getDay() !== 0 && baseJpHoliday_(a.getFullYear(), a.getMonth() + 1, a.getDate()) && baseJpHoliday_(b.getFullYear(), b.getMonth() + 1, b.getDate());
}

function baseJpHoliday_(y, m, d) {
  var nthMon = function (n) { var first = new Date(y, m - 1, 1).getDay(); return 1 + ((8 - first) % 7) + (n - 1) * 7; };
  var spring = Math.floor(20.8431 + 0.242194 * (y - 1980) - Math.floor((y - 1980) / 4));
  var autumn = Math.floor(23.2488 + 0.242194 * (y - 1980) - Math.floor((y - 1980) / 4));
  switch (m) {
    case 1: return d === 1 || d === nthMon(2);
    case 2: return d === 11 || d === 23;
    case 3: return d === spring;
    case 4: return d === 29;
    case 5: return d === 3 || d === 4 || d === 5;
    case 7: return d === nthMon(3);
    case 8: return d === 11;
    case 9: return d === nthMon(3) || d === autumn;
    case 10: return d === nthMon(2);
    case 11: return d === 3 || d === 23;
  }
  return false;
}

/** その月の報告書を作る日（月末日。休日なら次の営業日） */
function reportDayOf_(ym) {
  var y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7));
  var d = new Date(y, m, 0); // 末日
  while (isHoliday_(d)) d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  return d;
}

/** 毎日の自動実行（夜23時台）。今日が作る日なら、対象月の報告書を作る。同名シートがあれば作らない。 */
function monthlyJob() {
  // 管理の設定「月次報告の自動実行」がオフなら何もしない（画面の月次報告書タブで切り替える。v01.37）
  if (!autoReportOn_()) { Logger.log('月次報告の自動実行はオフのため作りませんでした'); return; }
  var today = new Date(), t = Utilities.formatDate(today, 'Asia/Tokyo', 'yyyy-MM-dd');
  var thisYm = Utilities.formatDate(today, 'Asia/Tokyo', 'yyyy-MM');
  var prev = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  var prevYm = Utilities.formatDate(prev, 'Asia/Tokyo', 'yyyy-MM');
  [prevYm, thisYm].forEach(function (ym) {
    if (Utilities.formatDate(reportDayOf_(ym), 'Asia/Tokyo', 'yyyy-MM-dd') !== t) return;
    var r = runReport_({ ym: ym, overwrite: false });
    Logger.log(r.exists ? ym + ' は作成済みのため作りませんでした' : ym + ' の月次報告書を作りました（' + r.count + '件）');
  });
}

/** 自動実行のオン/オフ（マスタ_設定「月次報告の自動実行」。未設定はオン） */
function autoReportOn_() { return String(settings_()['月次報告の自動実行'] || 'オン') !== 'オフ'; }

/** 自動実行を入れる（GASエディタで1回だけ実行） */
function installMonthlyTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (tr) { if (tr.getHandlerFunction() === 'monthlyJob') ScriptApp.deleteTrigger(tr); });
  ScriptApp.newTrigger('monthlyJob').timeBased().everyDays(1).atHour(23).inTimezone('Asia/Tokyo').create();
  Logger.log('毎日23時台に「今日が月次報告書を作る日か」を確かめる設定を入れました');
}

function reportStatus_() {
  var today = new Date();
  var ym = Utilities.formatDate(today, 'Asia/Tokyo', 'yyyy-MM');
  var day = reportDayOf_(ym);
  if (Utilities.formatDate(day, 'Asia/Tokyo', 'yyyy-MM-dd') < Utilities.formatDate(today, 'Asia/Tokyo', 'yyyy-MM-dd')) {
    var n = new Date(today.getFullYear(), today.getMonth() + 1, 1);
    ym = Utilities.formatDate(n, 'Asia/Tokyo', 'yyyy-MM'); day = reportDayOf_(ym);
  }
  var id = reportId_();
  // 注意：GAS の持ち主が開けないファイルを openById すると、try でも止められず、
  // Web アプリ全体が「アクセスする権限がありません」のページになる。先に開けるかを確かめる。
  var sheets = [], canOpen = canOpenFile_(id), url = 'https://docs.google.com/spreadsheets/d/' + id + '/edit', kind = 'スプレッドシート', fname = '';
  if (canOpen) {
    try {
      var f = DriveApp.getFileById(id); fname = f.getName();
      if (isXlsxFile_(f)) { kind = 'xlsm'; url = f.getUrl(); sheets = xlsxSheetNames_(f); }
      else sheets = SpreadsheetApp.openById(id).getSheets().map(function (s) { return s.getName(); });
      sheets = sheets.filter(function (n) { return /_ピース商会売上報告書$/.test(n); });
    } catch (e) {}
  }
  var bk = { 名前: '', url: '', 開ける: true, 設定あり: !!backupFolderId_() };
  try {
    var bf = bk['設定あり'] ? DriveApp.getFolderById(backupFolderId_()) : (canOpen ? (function () { var it = DriveApp.getFileById(id).getParents(); return it.hasNext() ? it.next() : null; })() : null);
    if (bf) { bk['名前'] = bf.getName(); bk['url'] = bf.getUrl(); }
  } catch (e) { bk['開ける'] = false; }
  return {
    控えの保存先: bk,
    次の対象月: ym, 次の作成日: Utilities.formatDate(day, 'Asia/Tokyo', 'yyyy-MM-dd'),
    自動実行: ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'monthlyJob'; }),
    自動実行オン: autoReportOn_(),
    前回: JSON.parse(prop_('LAST_REPORT') || 'null'), 書き込み先: url, 書き込み先の種類: kind, 書き込み先の名前: fname, 月シート: sheets, 開ける: canOpen
  };
}

/** GAS の持ち主がそのファイルを開けるか（openById の前に必ず確かめる） */
function canOpenFile_(id) {
  try { DriveApp.getFileById(id).getName(); return true; } catch (e) { return false; }
}

function previewReport_(p) { return { rows: reportRows_(String(p.ym)) }; }
