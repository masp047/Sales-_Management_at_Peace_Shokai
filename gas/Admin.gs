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
    休業日: readTable_(m, 'マスタ_休業日') };
}
