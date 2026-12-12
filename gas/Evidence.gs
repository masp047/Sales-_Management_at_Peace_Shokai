/**
 * 証憑を取り込む（全体設計書 3.1 の1・2）
 * 1) readEvidence：ファイルを「取込中」フォルダに置き、Claude で読み取って下書きと同件の候補を返す
 * 2) saveEvidence：確かめた内容で、原本を 仕入証憑/年度/月 へ移して改名し、台帳に索引と明細を書く
 */

function readEvidence_(p) {
  if (!p.base64 || !p.name) throw new Error('ファイルがありません');
  var mime = p.mimeType || 'application/pdf';
  var bytes = Utilities.base64Decode(p.base64);
  var folder = getOrCreateChild_(DriveApp.getFolderById(prop_('EVIDENCE_FOLDER_ID')), '取込中');
  var file = folder.createFile(Utilities.newBlob(bytes, mime, p.name));
  var draft = readEvidenceWithClaude_(p.base64, mime);
  return { fileId: file.getId(), fileName: p.name, draft: draft, same: findSame_(draft) };
}

/** 同件チェック：同じ発行番号、または同じ仕入れ先で税込合計か税別合計が同じ（保存は止めない） */
function findSame_(d) {
  var fy = d['発行日'] ? fiscalYear_(parseDate_(d['発行日'])) : fiscalYear_(new Date());
  var list = [];
  [fy, fy - 1].forEach(function (y) {
    if (getLedger_(y, false)) list = list.concat(getIndex_(y)['仕入証憑']);
  });
  var name = normName_(d['仕入れ先']);
  return list.filter(function (r) {
    if (r['取消'] === true || r['取消'] === 'TRUE') return false;
    if (d['発行番号'] && String(r['発行番号']) === String(d['発行番号'])) return true;
    if (name && normName_(r['仕入れ先']) === name) {
      if (d['税込合計'] != null && Number(r['税込合計']) === Number(d['税込合計'])) return true;
      if (d['税別合計'] != null && Number(r['税別合計']) === Number(d['税別合計'])) return true;
    }
    return false;
  }).map(function (r) {
    return { 証憑ID: r['証憑ID'], 種類: r['種類'], 仕入れ先: r['仕入れ先'], 発行日: r['発行日'], 発行番号: r['発行番号'], 税込合計: r['税込合計'] };
  });
}

function normName_(s) {
  return String(s || '').replace(/株式会社|有限会社|合同会社|\(株\)|（株）|\(有\)|（有）|[\s　]/g, '');
}

function parseDate_(s) {
  var m = String(s || '').match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date();
}

function saveEvidence_(p) {
  var d = p.draft || {};
  if (!p.fileId) throw new Error('原本がありません');
  if (!d['種類']) throw new Error('証憑の種類を選んでください');
  var date = d['発行日'] ? parseDate_(d['発行日']) : new Date();
  var fy = fiscalYear_(date);
  var now = new Date();
  var id = newId_('P', date);
  var counts = EVIDENCE_TYPES.some(function (t) { return t[0] === d['種類'] && t[1]; });

  // 原本：仕入証憑/年度/YYYY-MM へ移し、名前を付け直す
  var file = DriveApp.getFileById(p.fileId);
  var ext = (String(p.fileName || file.getName()).match(/\.[A-Za-z0-9]+$/) || [''])[0];
  var name = [Utilities.formatDate(date, 'Asia/Tokyo', 'yyyyMMdd'), safe_(d['仕入れ先']) || '仕入れ先不明',
    d['税込合計'] != null ? d['税込合計'] : '金額不明', d['種類'], id].join('_') + ext;
  file.moveTo(monthFolder_('EVIDENCE_FOLDER_ID', date));
  file.setName(name);

  var ss = getLedger_(fy, true);
  appendObjects_(ss, '仕入証憑', [{
    証憑ID: id, 種類: d['種類'], 仕入額に数える: counts, 仕入れ先: d['仕入れ先'] || '',
    インボイス番号: d['インボイス番号'] || '―', 発行日: d['発行日'] || '', 領収日: d['領収日'] || '', 発行番号: d['発行番号'] || '',
    税別合計: num_(d['税別合計']), 消費税: num_(d['消費税']), 税込合計: num_(d['税込合計']),
    状態: counts ? '未処理' : '保存のみ', 関連証憑ID: '', 原本ファイルID: file.getId(), ファイル名: name,
    年度: fy, 月: Utilities.formatDate(date, 'Asia/Tokyo', 'yyyy-MM'), 登録日: now, 更新日: now, 取消: false
  }]);
  var lines = (d['明細'] || []).map(function (m, i) {
    return { 証憑ID: id, 行番号: i + 1, 商品: m['商品'] || '', 数量: num_(m['数量']), 単位: m['単位'] || '',
      単価: num_(m['単価']), 金額: num_(m['金額']), 税率: num_(m['税率']), 税額: num_(m['税額']) };
  });
  appendObjects_(ss, '仕入明細', lines);
  return { 証憑ID: id, ファイル名: name, url: file.getUrl(), 年度: fy };
}

/** 取り込みをやめた原本は「取込中」から Drive のゴミ箱へ（30日は戻せる） */
function discardEvidence_(p) {
  if (!p.fileId) return false;
  var f = DriveApp.getFileById(p.fileId);
  var parents = f.getParents();
  if (!parents.hasNext() || parents.next().getName() !== '取込中') throw new Error('取込中の原本だけ取り消せます');
  f.setTrashed(true);
  return true;
}

function num_(v) { return v === null || v === undefined || v === '' ? '' : Number(v); }
function safe_(s) { return String(s || '').replace(/[\\\/:*?"<>|\s]/g, '').slice(0, 40); }
