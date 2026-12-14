/**
 * 見積書・請求書を作る（全体設計書 3.1 の4・5）
 * - 決めた売価（紐付け）から明細を作る。見積書から請求書へ写せる。見積書なしで請求書も作れる。
 * - 保存すると：見積書／請求書と発行明細を台帳に書き、使った紐付けに見積ID／請求IDを入れ、証憑の状態を更新し、PDFを 発行書類/年度/月 に保存する。
 * - PDFは画面で作って送る（GASでは作らない）。
 */

/** 作る画面に要る物：次の番号、請求先、決めた売価（請求前）、見積書（請求前） */
function issueData_() {
  var fy = fiscalYear_(new Date()), fys = [fy - 1, fy];
  var m = masters_();
  var links = linksOf_(fys);
  var evs = {}, issuedInv = [], quotes = [];
  fys.forEach(function (y) {
    if (!getLedger_(y, false)) return;
    var idx = getIndex_(y);
    idx['仕入証憑'].forEach(function (r) { evs[r['証憑ID']] = r; });
    idx['請求書'].forEach(function (r) { issuedInv.push(r); });
    idx['見積書'].forEach(function (r) { if (!isTrue_(r['取消'])) quotes.push(r); });
  });
  var names = itemNames_(fys);
  var avail = links.filter(function (l) { return !l['請求ID']; }).map(function (l) {
    var e = evs[l['証憑ID']] || {};
    return { 紐付けID: l['紐付けID'], 証憑ID: l['証憑ID'], 見積ID: l['見積ID'] || '', 仕入れ先: e['仕入れ先'] || '', 発行日: e['発行日'] || '',
      発行番号: e['発行番号'] || '', 商品: names[l['証憑ID']] || '', 充てた仕入額: l['充てた仕入額'], 売価: l['売価'], 粗利率: l['粗利率'] };
  });
  var settings = {};
  m['設定'].forEach(function (r) { settings[r['項目']] = r['値']; });
  return {
    次の請求書番号: nextNumber_(issuedInv.map(function (r) { return r['番号']; }), String(settings['請求書番号の基準'] || 'SQ260067'), 'SQ'),
    // 見積書の番号は本物（MM260002）と同じ MM＋年2桁＋連番4桁。基準が MM で始まらない（旧 MQ）ときは MM260002 を基準にする
    次の見積書番号: nextNumber_(quotes.map(function (r) { return r['番号']; }), /^MM/.test(String(settings['見積書番号の基準'] || '')) ? String(settings['見積書番号の基準']) : 'MM260002', 'MM'),
    請求先: m['請求先'].map(function (r) { return r['請求先']; }),
    使える売価: avail,
    見積書: quotes.filter(function (q) { return q['状態'] !== '請求済'; })
  };
}

/** 証憑ごとの商品名（1行目＋「ほか」） */
function itemNames_(fys) {
  var out = {};
  fys.forEach(function (y) {
    var ss = getLedger_(y, false); if (!ss) return;
    var cnt = {};
    readTable_(ss, '仕入明細').forEach(function (r) {
      var id = r['証憑ID']; cnt[id] = (cnt[id] || 0) + 1;
      if (cnt[id] === 1) out[id] = String(r['商品'] || '');
      else if (cnt[id] === 2) out[id] += ' ほか';
    });
  });
  return out;
}

/** 番号：頭文字＋年2桁＋連番4桁。既存の最大と基準の大きい方＋1。年が変わったら0001から。 */
function nextNumber_(list, base, prefix) {
  var yy = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yy');
  var max = 0;
  list.concat([base]).forEach(function (n) {
    var m = String(n || '').match(new RegExp('^' + prefix + '(\\d{2})(\\d{4})$'));
    if (m && m[1] === yy) max = Math.max(max, Number(m[2]));
  });
  return prefix + yy + ('0000' + (max + 1)).slice(-4);
}

/**
 * 保存。payload:
 * { 種別:'見積書'|'請求書', 番号, 日付, 請求先, 件名, 期限, 備考, 小計, 消費税, 合計,
 *   明細:[{名称,数量,単位,単価,金額,税率,備考}], 紐付けID:[...], 元の見積ID, pdfBase64 }
 */
function saveIssued_(p) {
  var kind = p['種別'];
  if (kind !== '見積書' && kind !== '請求書') throw new Error('種別が違います');
  if (!p['請求先']) throw new Error('請求先を入れてください');
  if (!(p['明細'] || []).length) throw new Error('明細がありません');
  var date = parseDate_(p['日付']), fy = fiscalYear_(date), now = new Date();
  var ss = getLedger_(fy, true);
  var table = kind === '請求書' ? '請求書' : '見積書';
  // 番号の重複を防ぐ
  var dup = readTable_(ss, table).some(function (r) { return !isTrue_(r['取消']) && String(r['番号']) === String(p['番号']); });
  if (dup) throw new Error('この番号はもう使われています：' + p['番号']);

  var id = newId_(kind === '請求書' ? 'S' : 'Q', date);
  var fileId = '';
  if (p.pdfBase64) {
    var name = (kind === '請求書' ? '御請求書_' : '御見積書_') + p['番号'] + '_' + safe_(p['請求先']) + '.pdf';
    var f = monthFolder_('ISSUED_FOLDER_ID', date).createFile(Utilities.newBlob(Utilities.base64Decode(p.pdfBase64), 'application/pdf', name));
    fileId = f.getId();
  }
  var head = { 番号: p['番号'], 請求先: p['請求先'], 件名: p['件名'] || '', 小計: num_(p['小計']), 消費税: num_(p['消費税']), 合計: num_(p['合計']),
    状態: kind === '請求書' ? '請求済' : '見積済', 原本ファイルID: fileId, 登録日: now, 更新日: now, 取消: false };
  if (kind === '請求書') { head['請求ID'] = id; head['請求日'] = p['日付']; head['支払期日'] = p['期限'] || ''; head['元の見積ID'] = p['元の見積ID'] || ''; }
  else { head['見積ID'] = id; head['見積日'] = p['日付']; head['有効期限'] = p['期限'] || '';
    head['納入期限'] = p['納入期限'] || ''; head['納入場所'] = p['納入場所'] || ''; head['取引方法'] = p['取引方法'] || ''; }
  head['備考'] = p['備考'] || '';
  ensureColumns_(ss, table, TABLES[table]);
  appendObjects_(ss, table, [head]);
  appendObjects_(ss, '発行明細', p['明細'].map(function (m, i) {
    return { 文書ID: id, 行番号: i + 1, 名称: m['名称'] || '', 数量: num_(m['数量']), 単位: m['単位'] || '', 単価: num_(m['単価']),
      金額: num_(m['金額']), 税率: num_(m['税率']), 備考: m['備考'] || '' };
  }));

  // 紐付けに見積ID／請求IDを入れる。見積書から写した請求書は、その見積の紐付けも請求済にする。
  var ids = (p['紐付けID'] || []).slice();
  var fys = [fiscalYear_(now) - 1, fiscalYear_(now)];
  var links = linksOf_(fys);
  if (kind === '請求書' && p['元の見積ID']) {
    links.forEach(function (l) { if (l['見積ID'] === p['元の見積ID'] && ids.indexOf(l['紐付けID']) < 0) ids.push(l['紐付けID']); });
    var q = findDoc_('見積書', p['元の見積ID']);
    if (q) updateById_(q.ss, '見積書', p['元の見積ID'], { 状態: '請求済', 更新日: now });
  }
  var touched = {};
  links.forEach(function (l) {
    if (ids.indexOf(l['紐付けID']) < 0) return;
    var patch = kind === '請求書' ? { 請求ID: id } : { 見積ID: id };
    updateById_(getLedger_(l._fy, false), '紐付け', l['紐付けID'], patch);
    touched[l['証憑ID']] = Number(l['証憑の年度']) || l._fy;
  });
  Object.keys(touched).forEach(function (eid) { refreshEvidenceState_(eid, touched[eid]); });
  return { ID: id, 番号: p['番号'], url: fileId ? DriveApp.getFileById(fileId).getUrl() : '' };
}

/** 証憑の状態を紐付けから決め直す：未処理 → 売価決定済 → 見積済 → 請求済（未配分0で全部に請求ID） */
function refreshEvidenceState_(eid, fy) {
  var ss = getLedger_(fy, false); if (!ss) return;
  var e = readTable_(ss, '仕入証憑').filter(function (r) { return r['証憑ID'] === eid; })[0];
  if (!e || !isTrue_(e['仕入額に数える'])) return;
  var now = fiscalYear_(new Date());
  var ls = linksOf_([now - 1, now]).filter(function (l) { return l['証憑ID'] === eid; });
  var alloc = ls.reduce(function (a, l) { return a + (Number(l['充てた仕入額']) || 0); }, 0);
  var rest = (Number(e['税別合計']) || 0) - alloc;
  var st = '未処理';
  if (ls.length && rest <= 0) {
    if (ls.every(function (l) { return l['請求ID']; })) st = '請求済';
    else if (ls.every(function (l) { return l['請求ID'] || l['見積ID']; })) st = '見積済';
    else st = '売価決定済';
  }
  updateById_(ss, '仕入証憑', eid, { 状態: st, 更新日: new Date() });
}

function findDoc_(table, id) {
  var fy = fiscalYear_(new Date());
  for (var y = fy; y >= fy - 1; y--) {
    var ss = getLedger_(y, false); if (!ss) continue;
    var r = readTable_(ss, table).filter(function (x) { return x[table === '請求書' ? '請求ID' : '見積ID'] === id; })[0];
    if (r) return { ss: ss, row: r, fy: y };
  }
  return null;
}

/** 見積書・請求書の取消：紐付けから外し、証憑の状態を戻す。PDFは残す。 */
function cancelIssued_(p) {
  var table = p['種別'] === '請求書' ? '請求書' : '見積書';
  var key = table === '請求書' ? '請求ID' : '見積ID';
  var d = findDoc_(table, p.id);
  if (!d) throw new Error('見つかりません');
  var now = new Date();
  updateById_(d.ss, table, p.id, { 取消: true, 状態: '取消', 更新日: now });
  var fy = fiscalYear_(now), touched = {};
  linksOf_([fy - 1, fy]).forEach(function (l) {
    if (l[key] !== p.id) return;
    var patch = {}; patch[key] = '';
    updateById_(getLedger_(l._fy, false), '紐付け', l['紐付けID'], patch);
    touched[l['証憑ID']] = Number(l['証憑の年度']) || l._fy;
  });
  if (table === '請求書' && d.row['元の見積ID']) {
    var q = findDoc_('見積書', d.row['元の見積ID']);
    if (q) updateById_(q.ss, '見積書', d.row['元の見積ID'], { 状態: '見積済', 更新日: now });
  }
  Object.keys(touched).forEach(function (eid) { refreshEvidenceState_(eid, touched[eid]); });
  return true;
}

/** 1通の明細（一覧で開いたとき） */
function issuedLines_(p) {
  var table = p['種別'] === '請求書' ? '請求書' : '見積書';
  var d = findDoc_(table, p.id);
  if (!d) throw new Error('見つかりません');
  return { 文書: d.row, 明細: readTable_(d.ss, '発行明細').filter(function (r) { return r['文書ID'] === p.id; }) };
}
