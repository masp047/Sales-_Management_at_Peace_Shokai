/** ホームの集計と、管理（マスタの書き換え） */

function monthly_(fy, invs, links) {
  var out = [];
  for (var i = 0; i < 12; i++) {
    var d = new Date(fy, 3 + i, 1), ym = Utilities.formatDate(d, 'Asia/Tokyo', 'yyyy-MM');
    var mi = invs.filter(function (r) { return String(r['請求日']).slice(0, 7) === ym; }), ids = {};
    mi.forEach(function (r) { ids[r['請求ID']] = 1; });
    out.push({ 月: ym, 売上: mi.reduce(function (a, r) { return a + (Number(r['小計']) || 0); }, 0),
      粗利: links.filter(function (l) { return l['請求ID'] && ids[l['請求ID']]; }).reduce(function (a, l) { return a + (Number(l['粗利額']) || 0); }, 0) });
  }
  return out;
}

/** 手入力の月次売上の表（無ければ作る） */
var MONTHLY_INPUT = 'マスタ_月次売上';
var MONTHLY_KEYS = ['売上_土地建物', '売上_物販', '粗利_土地建物', '粗利_物販', '売上_委託', '粗利_委託'];
function monthlyInputSheet_(m) {
  var sh = m.getSheetByName(MONTHLY_INPUT);
  if (!sh) {
    sh = m.insertSheet(MONTHLY_INPUT);
    sh.getRange(1, 1, 1, MASTER_TABLES[MONTHLY_INPUT].length).setValues([MASTER_TABLES[MONTHLY_INPUT]]).setFontWeight('bold');
    sh.getRange('A:A').setNumberFormat('@'); // 年月は文字のまま
    sh.setFrozenRows(1);
  }
  ensureColumns_(m, MONTHLY_INPUT, MASTER_TABLES[MONTHLY_INPUT]); // 後から足した列（委託）
  return sh;
}
function monthlyInput_(m) {
  monthlyInputSheet_(m);
  return readTable_(m, MONTHLY_INPUT).map(function (r) {
    var o = { 年月: String(r['年月']).slice(0, 7) };
    MONTHLY_KEYS.forEach(function (k) { o[k] = r[k] === '' || r[k] === null ? '' : Number(r[k]) || 0; });
    return o;
  }).filter(function (r) { return /^\d{4}-\d{2}$/.test(r['年月']); });
}
/** その年度（4月〜翌3月）の手入力の値を、ホームのグラフの形にする */
function monthlyInputRows_(fy) {
  var list = monthlyInput_(SpreadsheetApp.openById(prop_('MASTER_ID'))), by = {};
  list.forEach(function (r) { by[r['年月']] = r; });
  var out = [];
  for (var i = 0; i < 12; i++) {
    var ym = Utilities.formatDate(new Date(fy, 3 + i, 1), 'Asia/Tokyo', 'yyyy-MM'), r = by[ym] || {};
    var o = { 月: ym, 入力あり: !!by[ym] };
    MONTHLY_KEYS.forEach(function (k) { o[k] = Number(r[k]) || 0; });
    out.push(o);
  }
  return out;
}

function homeSummary_() {
  var now = new Date(), fy = fiscalYear_(now), ym = Utilities.formatDate(now, 'Asia/Tokyo', 'yyyy-MM');
  var idx = getIndex_(fy);
  var evs = idx['仕入証憑'].filter(function (r) { return !isTrue_(r['取消']); });
  var invs = idx['請求書'].filter(function (r) { return !isTrue_(r['取消']); });
  var links = linksOf_([fy - 1, fy]);
  var sum = function (list, k) { return list.reduce(function (a, r) { return a + (Number(r[k]) || 0); }, 0); };
  var thisMonth = invs.filter(function (r) { return String(r['請求日']).slice(0, 7) === ym; });
  var invIds = {}; invs.forEach(function (r) { invIds[r['請求ID']] = 1; });
  var ytdLinks = links.filter(function (l) { return l['請求ID'] && invIds[l['請求ID']]; });
  var monthIds = {}; thisMonth.forEach(function (r) { monthIds[r['請求ID']] = 1; });
  var monthLinks = links.filter(function (l) { return l['請求ID'] && monthIds[l['請求ID']]; });
  return {
    年度: fy, 今月: ym,
    今月の売上: sum(thisMonth, '小計'), 今月の粗利: sum(monthLinks, '粗利額'), 今月の請求書: thisMonth.length,
    今年度の売上: sum(invs, '小計'), 今年度の粗利: sum(ytdLinks, '粗利額'),
    未処理の証憑: evs.filter(function (r) { return r['状態'] === '未処理'; }).length,
    // 未処理の請求書＝仕入れ先から届いた請求書（種類＝請求書）で、まだ販売先へ請求していない物（状態が「請求済」でない）。12/13
    未処理の請求書: evs.filter(function (r) { return r['種類'] === '請求書' && r['状態'] !== '請求済'; }).length,
    // 年度の月別（4月〜翌3月）：売上＝請求書の小計（請求日の月）、粗利＝その請求書に紐付いた粗利額
    月別: monthly_(fy, invs, links),
    // ホームのグラフは管理画面で手入力した値だけで描く（2026-12-16 マスダさん指示。月次の処理の売上は出さない）
    手入力: monthlyInputRows_(fy),
    請求前の売価: sum(links.filter(function (l) { return !l['請求ID']; }), '売価'),
    報告書: reportStatus_()
  };
}

/** 管理：請求先・端数処理・休業日・担当者など。payload: { 請求先:[名前...], 設定:{項目:値}, 休業日:[{日付,理由}] } */
function saveMasters_(p) {
  var m = SpreadsheetApp.openById(prop_('MASTER_ID')), now = new Date();
  var put = function (name, rows, width) {
    var sh = m.getSheetByName(name);
    if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).clearContent();
    if (rows.length) sh.getRange(2, 1, rows.length, width).setValues(rows);
  };
  if (p['請求先']) put('マスタ_請求先', p['請求先'].filter(String).map(function (n, i) { return [n, i + 1, now]; }), 3);
  if (p['設定']) {
    var cur = {}; readTable_(m, 'マスタ_設定').forEach(function (r) { cur[r['項目']] = r['値']; });
    Object.keys(p['設定']).forEach(function (k) { cur[k] = p['設定'][k]; });
    put('マスタ_設定', Object.keys(cur).map(function (k) { return [k, cur[k], now]; }), 3);
  }
  if (p['月次売上']) {
    // 渡した年月の行だけを置き換える（ほかの年度の行は残す）。4項目がすべて空の月は消す
    var shm = monthlyInputSheet_(m), cur2 = {};
    monthlyInput_(m).forEach(function (r) { cur2[r['年月']] = r; });
    p['月次売上'].forEach(function (r) {
      var ym = String(r['年月'] || '');
      if (!/^\d{4}-\d{2}$/.test(ym)) return;
      var empty = MONTHLY_KEYS.every(function (k) { return r[k] === '' || r[k] === null || r[k] === undefined; });
      if (empty) { delete cur2[ym]; return; }
      var o = { 年月: ym }; MONTHLY_KEYS.forEach(function (k) { o[k] = r[k] === '' || r[k] === null || r[k] === undefined ? '' : Number(r[k]) || 0; });
      cur2[ym] = o;
    });
    shm.getRange('A:A').setNumberFormat('@');
    var head = MASTER_TABLES[MONTHLY_INPUT];
    put(MONTHLY_INPUT, Object.keys(cur2).sort().map(function (k) { var r = cur2[k];
      return head.map(function (h) { return h === '年月' ? k : h === '更新日' ? now : (r[h] === undefined ? '' : r[h]); }); }), head.length);
  }
  if (p['休業日']) {
    var sh = m.getSheetByName('マスタ_休業日');
    sh.getRange('A:A').setNumberFormat('@'); // 日付を文字のまま持つ
    put('マスタ_休業日', p['休業日'].filter(function (r) { return /^\d{4}-\d{2}-\d{2}$/.test(r['日付']); }).map(function (r) { return [r['日付'], r['理由'] || '', now]; }), 3);
  }
  return masters_full_();
}

function masters_full_() {
  var m = SpreadsheetApp.openById(prop_('MASTER_ID'));
  return { 請求先: readTable_(m, 'マスタ_請求先').map(function (r) { return r['請求先']; }), 設定: readTable_(m, 'マスタ_設定'),
    休業日: readTable_(m, 'マスタ_休業日'), 月次売上: monthlyInput_(m) };
}
