/**
 * 月次報告書（全体設計書 8章）
 * - 売上報告書のExcelシートと同じ形の月シート「YYYY-MM_ピース商会売上報告書」を作る。
 * - 対象はその月の1日〜末日の請求書（取消を除く）。作る日は月末日、休日なら次の営業日。
 * - 書き込み先は「売上報告書ID」（テスト版はテスト用スプシ版）。本物の xlsm には触れない。
 * - ルール（2026-12-12 マスダさん）：①同名シートがあれば警告して確認 ②「2．売上詳細」の明細行のセルだけ書く
 *   ③計算式のセルには書かない ④書いた後に確認できるようにする（画面で明細を表示）
 */
var REPORT_DEFAULT_ID = '1oY3dqRjW1RBIw_WqN2xDBvOf753DZjOTGsSz1rwCjjE'; // テスト用スプシ版
var NEVER_TOUCH_ID = '1aTHnHcX30seVwDsnIctRsi9G5zvrPv2O';                // 本物の xlsm（絶対に更新しない）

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
  var id = String(settings_()['売上報告書ID'] || REPORT_DEFAULT_ID);
  if (id === NEVER_TOUCH_ID) throw new Error('本物の売上報告書（xlsm）には書き込みません');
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
  SpreadsheetApp.flush();
  props_().setProperty('LAST_REPORT', JSON.stringify({ ym: ym, at: new Date().toISOString(), count: rows.length }));
  return { sheet: name, count: rows.length, url: book.getUrl() + '#gid=' + sh.getSheetId(), rows: rows };
}

/* ---------------- 作る日の判定 ---------------- */
function isHoliday_(d) {
  var w = d.getDay();
  if (w === 0 || w === 6) return true;
  var key = Utilities.formatDate(d, 'Asia/Tokyo', 'yyyy-MM-dd');
  var closed = readTable_(SpreadsheetApp.openById(prop_('MASTER_ID')), 'マスタ_休業日').some(function (r) { return String(r['日付']) === key; });
  if (closed) return true;
  try {
    var cal = CalendarApp.getCalendarById('ja.japanese#holiday@group.v.calendar.google.com');
    if (cal && cal.getEventsForDay(d).length) return true;
  } catch (e) {}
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
  var id = String(settings_()['売上報告書ID'] || REPORT_DEFAULT_ID);
  var sheets = [];
  try { sheets = SpreadsheetApp.openById(id).getSheets().map(function (s) { return s.getName(); }).filter(function (n) { return /_ピース商会売上報告書$/.test(n); }); } catch (e) {}
  return {
    次の対象月: ym, 次の作成日: Utilities.formatDate(day, 'Asia/Tokyo', 'yyyy-MM-dd'),
    自動実行: ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'monthlyJob'; }),
    前回: JSON.parse(prop_('LAST_REPORT') || 'null'), 書き込み先: 'https://docs.google.com/spreadsheets/d/' + id + '/edit', 月シート: sheets
  };
}

function previewReport_(p) { return { rows: reportRows_(String(p.ym)) }; }
