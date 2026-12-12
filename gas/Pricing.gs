/**
 * 売価を決める（全体設計書 3.1 の3、5.3 紐付けの決まり）
 * - 売価を決めた時点で「紐付け」行を作る（見積ID・請求IDは空）。
 * - 1通の証憑を分けるときは「充てた仕入額」で分ける。証憑の未配分額＝税別合計−取消していない紐付けの充てた仕入額。
 * - 状態：未配分額が0なら「売価決定済」、残っていれば「未処理」のまま。
 * - 紐付け行は、決めた日の年度の台帳に置く。
 */

function linksOf_(fys) {
  var out = [];
  fys.forEach(function (y) {
    if (getLedger_(y, false)) getIndex_(y)['紐付け'].forEach(function (r) { r._fy = y; out.push(r); });
  });
  return out.filter(function (r) { return !(r['取消'] === true || r['取消'] === 'TRUE'); });
}

function isTrue_(v) { return v === true || v === 'TRUE'; }

/** 売価を決める候補：仕入額に数える証憑で、未配分額が残っている物。決めた売価（請求前）も返す。 */
function pricingData_() {
  var fy = fiscalYear_(new Date()), fys = [fy - 1, fy];
  var links = linksOf_(fys);
  var allocated = {};
  links.forEach(function (l) { allocated[l['証憑ID']] = (allocated[l['証憑ID']] || 0) + (Number(l['充てた仕入額']) || 0); });
  var evs = {}, cands = [];
  fys.forEach(function (y) {
    if (!getLedger_(y, false)) return;
    getIndex_(y)['仕入証憑'].forEach(function (r) {
      if (isTrue_(r['取消'])) return;
      evs[r['証憑ID']] = r;
      if (!isTrue_(r['仕入額に数える'])) return;
      var base = Number(r['税別合計']) || 0;
      var rest = base - (allocated[r['証憑ID']] || 0);
      if (rest > 0) {
        cands.push({ 証憑ID: r['証憑ID'], 年度: y, 種類: r['種類'], 仕入れ先: r['仕入れ先'], 発行日: r['発行日'], 発行番号: r['発行番号'],
          税別合計: base, 未配分額: rest, 状態: r['状態'], 原本ファイルID: r['原本ファイルID'] });
      }
    });
  });
  var decided = links.filter(function (l) { return !l['請求ID']; }).map(function (l) {
    var e = evs[l['証憑ID']] || {};
    return { 紐付けID: l['紐付けID'], 証憑ID: l['証憑ID'], 仕入れ先: e['仕入れ先'] || '', 発行日: e['発行日'] || '', 見積ID: l['見積ID'],
      充てた仕入額: l['充てた仕入額'], 粗利率: l['粗利率'], 売価: l['売価'], 粗利額: l['粗利額'], 決定日: l['決定日'] };
  });
  var m = masters_();
  var unit = 1000;
  m['設定'].forEach(function (r) { if (r['項目'] === '売価の端数処理') unit = Number(r['値']); });
  return { 候補: cands, 決めた売価: decided, 端数処理: isNaN(unit) ? 1000 : unit };
}

/**
 * 売価を決める。payload: { items:[{証憑ID, 年度, 充てた仕入額}], 売価 }
 * 売価は画面で計算済みの額（端数処理後）。複数の証憑のときは、売価を充てた仕入額の割合で分け、端数は最後の行に寄せる。
 */
function decidePrice_(p) {
  var items = p.items || [];
  if (!items.length) throw new Error('証憑を選んでください');
  var price = Number(p['売価']);
  if (!(price > 0)) throw new Error('売価を入れてください');
  var data = pricingData_();
  var rest = {}; data['候補'].forEach(function (c) { rest[c['証憑ID']] = c; });
  var cost = 0;
  items.forEach(function (it) {
    var c = rest[it['証憑ID']];
    if (!c) throw new Error('この証憑はもう売価が決まっています：' + it['証憑ID']);
    var a = Number(it['充てた仕入額']);
    if (!(a > 0) || a > c['未配分額']) throw new Error('充てる仕入額が未配分額を超えています：' + it['証憑ID']);
    cost += a;
  });
  var now = new Date(), fy = fiscalYear_(now), rate = (price - cost) / price;
  var rows = [], used = 0;
  items.forEach(function (it, i) {
    var a = Number(it['充てた仕入額']);
    var part = i === items.length - 1 ? price - used : Math.round(price * a / cost);
    used += part;
    rows.push({ 紐付けID: newId_('L', now), 証憑ID: it['証憑ID'], 証憑の年度: rest[it['証憑ID']]['年度'], 見積ID: '', 請求ID: '',
      充てた仕入額: a, 粗利率: Math.round(rate * 10000) / 100, 売価: part, 粗利額: part - a, 決定日: now, 取消: false });
  });
  appendObjects_(getLedger_(fy, true), '紐付け', rows);
  items.forEach(function (it) {
    var c = rest[it['証憑ID']];
    var left = c['未配分額'] - Number(it['充てた仕入額']);
    updateById_(getLedger_(c['年度'], false), '仕入証憑', it['証憑ID'], { 状態: left <= 0 ? '売価決定済' : '未処理', 更新日: now });
  });
  return { 件数: rows.length, 仕入額: cost, 売価: price, 粗利率: Math.round(rate * 10000) / 100 };
}

/** 決めた売価を取り消す（見積書・請求書にまだ使っていない物だけ） */
function undoPrice_(p) {
  var fy = fiscalYear_(new Date());
  var link = linksOf_([fy - 1, fy]).filter(function (l) { return l['紐付けID'] === p['紐付けID']; })[0];
  if (!link) throw new Error('見つかりません');
  if (link['見積ID'] || link['請求ID']) throw new Error('見積書・請求書に使った売価は、ここでは取り消せません');
  var now = new Date();
  updateById_(getLedger_(link._fy, false), '紐付け', link['紐付けID'], { 取消: true });
  var y = Number(link['証憑の年度']) || fy;
  updateById_(getLedger_(y, false), '仕入証憑', link['証憑ID'], { 状態: '未処理', 更新日: now });
  return true;
}
