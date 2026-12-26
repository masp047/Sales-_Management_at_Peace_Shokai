/**
 * 本番の売上報告書（ピース商会売上報告書.xlsm）に直接書く（2026-12-14 マスダさん決定）。
 * xlsm は zip にまとめた XML なので、GAS で開いて XML を書き換え、もう一度 zip にして同じファイルへ上書きする。
 * - 書く前に、毎回控え（写し）を保存する。保存先はマスタ_設定「月次報告の控えフォルダ」（未設定なら同じフォルダ。2026-12-26 マスダさん指定）。
 * - 月シートが無ければ、いちばん新しい月シートを写して先頭に足す（シート名「YYYY-MM_ピース商会売上報告書」）。
 * - 書くのは「2．売上詳細」の明細行（「No.」の行と「合計」の行の間）の、計算式のないセルと、上の「対象期間」の日付2つ（その月の1日〜末日）だけ。ほかは変えない。
 * - Excel で開いたときに計算をやり直すよう、ブックに fullCalcOnLoad を付ける。
 * xlsxMonth_ などの XML を扱う関数は GAS の機能を使わない（手元のテストでも同じ物を動かすため）。
 */

/* ---------- GAS 側：ファイルを読み・控えを作り・書き戻す ---------- */
function isXlsxFile_(f) {
  var mt = f.getMimeType();
  return mt === 'application/vnd.ms-excel.sheet.macroenabled.12' || mt === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
}

function xlsxRead_(f) {
  var files = {}, bin = {};
  Utilities.unzip(f.getBlob().setContentType('application/zip')).forEach(function (b) {
    var n = b.getName();
    if (/\.(xml|rels)$/i.test(n)) files[n] = b.getDataAsString('UTF-8'); else bin[n] = b;
  });
  return { files: files, bin: bin };
}

/** 月シートの名前（画面の状態表示用） */
function xlsxSheetNames_(f) {
  var x = xlsxRead_(f);
  return xlSheets_(x.files).map(function (s) { return s.name; });
}

/** 書く。{ exists:true } か { sheet, count, url, backup } を返す */
function writeXlsxReport_(fileId, ym, rows, overwrite) {
  var f = DriveApp.getFileById(fileId);
  var x = xlsxRead_(f);
  var r = xlsxMonth_(x.files, reportSheetName_(ym), rows, overwrite);
  if (r.exists) return { exists: true, sheet: r.sheet };

  // 控え（写し）を「月次報告の控えフォルダ」へ（未設定なら同じフォルダ。v02.14）
  var parent = backupFolder_(f);
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd-HHmmss');
  var base = f.getName().replace(/\.(xlsm|xlsx)$/i, ''), ext = (f.getName().match(/\.(xlsm|xlsx)$/i) || ['', 'xlsm'])[1];
  var copyName = base + '_控え_' + stamp + '.' + ext;
  var copy = parent ? f.makeCopy(copyName, parent) : f.makeCopy(copyName);

  var blobs = [];
  var names = Object.keys(r.files).sort(function (a, b) { return (a === '[Content_Types].xml' ? -1 : 0) - (b === '[Content_Types].xml' ? -1 : 0); });
  names.forEach(function (n) { blobs.push(Utilities.newBlob(r.files[n], 'application/xml', n)); });
  Object.keys(x.bin).forEach(function (n) { blobs.push(x.bin[n].setName(n)); });
  var zip = Utilities.zip(blobs, f.getName());

  var res = UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files/' + fileId + '?uploadType=media&supportsAllDrives=true', {
    method: 'patch', contentType: f.getMimeType(), payload: zip.getBytes(), muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }
  });
  if (res.getResponseCode() >= 300) throw new Error('売上報告書を書き戻せませんでした（' + res.getResponseCode() + '）。控え「' + copyName + '」は保存済みです');
  return { sheet: r.sheet, count: rows.length, url: f.getUrl(), backup: copyName, backupUrl: copy.getUrl(), created: r.created };
}

/** 控えフォルダの ID（設定はフォルダの URL でも ID でもよい） */
function backupFolderId_() {
  var v = String(settings_()['月次報告の控えフォルダ'] || '').trim();
  var m = v.match(/folders\/([A-Za-z0-9_-]+)/) || v.match(/^([A-Za-z0-9_-]{20,})$/);
  return m ? m[1] : '';
}

/** 控えを置くフォルダ。設定があるのに開けないときは書かずに止める（控えなしで上書きしないため） */
function backupFolder_(f) {
  var id = backupFolderId_();
  if (id) {
    try { var d = DriveApp.getFolderById(id); d.getName(); return d; }
    catch (e) { throw new Error('控えの保存先フォルダを開けません。drive-mgr にそのフォルダの編集の共有があるか確かめてください（売上報告書には書いていません）'); }
  }
  var it = f.getParents();
  return it.hasNext() ? it.next() : null;
}

/* ---------- XML を扱う（GAS の機能を使わない） ---------- */
function xlUnesc_(s) {
  return String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, function (m, h) { return String.fromCharCode(parseInt(h, 16)); })
    .replace(/&#(\d+);/g, function (m, d) { return String.fromCharCode(Number(d)); }).replace(/&amp;/g, '&');
}
function xlEsc_(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function xlAttr_(tag, name) { var m = tag.match(new RegExp('\\s' + name.replace(':', '\\:') + '="([^"]*)"')); return m ? xlUnesc_(m[1]) : null; }

function xlStrings_(xml) {
  if (!xml) return [];
  return (xml.match(/<si>[\s\S]*?<\/si>|<si\/>/g) || []).map(function (si) {
    si = si.replace(/<rPh[\s\S]*?<\/rPh>/g, '');
    var out = '', re = /<t(?:\s[^>]*)?\/>|<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g, m;
    while ((m = re.exec(si))) out += m[1] ? xlUnesc_(m[1]) : '';
    return out;
  });
}

/** ブックのシート一覧 [{name, sheetId, rid, path}]（並びはブックの順） */
function xlSheets_(files) {
  var wb = files['xl/workbook.xml'], rels = files['xl/_rels/workbook.xml.rels'];
  var map = {};
  (rels.match(/<Relationship\s[^>]*>/g) || []).forEach(function (t) { map[xlAttr_(t, 'Id')] = xlAttr_(t, 'Target'); });
  return (wb.match(/<sheet\s[^>]*\/?>/g) || []).map(function (t) {
    var target = map[xlAttr_(t, 'r:id')] || '';
    var path = target.charAt(0) === '/' ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
    return { name: xlAttr_(t, 'name'), sheetId: Number(xlAttr_(t, 'sheetId')), rid: xlAttr_(t, 'r:id'), path: path, tag: t };
  });
}

function xlColNum_(col) { var n = 0; for (var i = 0; i < col.length; i++) n = n * 26 + (col.charCodeAt(i) - 64); return n; }
function xlSerial_(ymd) {
  var m = String(ymd).match(/^(\d{4})-(\d{2})-(\d{2})/); if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86400000 + 25569;
}

/** セルの中身（文字）を返す */
function xlCellText_(cellXml, strs) {
  var t = xlAttr_(cellXml.match(/^<c\s[^>]*>/)[0], 't');
  if (t === 'inlineStr') { var it = cellXml.match(/<is>([\s\S]*?)<\/is>/); return it ? xlStrings_('<si>' + it[1] + '</si>')[0] : ''; }
  var v = cellXml.match(/<v>([\s\S]*?)<\/v>/);
  if (!v) return '';
  if (t === 's') return strs[Number(v[1])] || '';
  return xlUnesc_(v[1]);
}

/** 行の XML を [{col, ref, xml, s, hasF}] にする */
function xlCells_(rowInner) {
  var out = [], re = /<c\s[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g, m;
  while ((m = re.exec(rowInner))) {
    var x = m[0], open = x.match(/^<c\s[^>]*?\/?>/)[0], ref = xlAttr_(open, 'r');
    out.push({ col: ref.replace(/\d+/g, ''), ref: ref, xml: x, s: xlAttr_(open, 's'), hasF: /<f[\s>\/]/.test(x) });
  }
  return out;
}

function xlMakeCell_(ref, s, v, isDate) {
  var sa = s != null ? ' s="' + s + '"' : '';
  if (v === '' || v === null || v === undefined) return '<c r="' + ref + '"' + sa + '/>';
  if (isDate) { var n = xlSerial_(v); if (n !== null) return '<c r="' + ref + '"' + sa + '><v>' + n + '</v></c>'; }
  if (typeof v === 'number' && isFinite(v)) return '<c r="' + ref + '"' + sa + '><v>' + v + '</v></c>';
  return '<c r="' + ref + '"' + sa + ' t="inlineStr"><is><t xml:space="preserve">' + xlEsc_(v) + '</t></is></c>';
}

/** 売上詳細の明細行に書く（計算式のセルは残す）。書いたシートの XML を返す */
function xlWriteDetail_(sheetXml, strs, rows) {
  var rowRe = /<row\s[^>]*?(?:\/>|>[\s\S]*?<\/row>)/g, m, list = [];
  while ((m = rowRe.exec(sheetXml))) {
    var open = m[0].match(/^<row\s[^>]*?\/?>/)[0];
    list.push({ r: Number(xlAttr_(open, 'r')), xml: m[0], open: open, start: m.index, inner: m[0].slice(open.length).replace(/<\/row>$/, '') });
  }
  var start = -1, head = -1, end = -1;
  for (var i = 0; i < list.length; i++) {
    var a = xlCells_(list[i].inner).filter(function (c) { return c.col === 'A'; })[0];
    var txt = a ? xlCellText_(a.xml, strs) : '';
    if (start < 0 && txt.indexOf('売上詳細') >= 0) start = i;
    else if (start >= 0 && head < 0 && txt === 'No.') head = i;
    else if (head >= 0 && txt === '合計') { end = i; break; }
  }
  if (head < 0 || end < 0) throw new Error('「2．売上詳細」の表が見つかりません');
  var keys = {};
  xlCells_(list[head].inner).forEach(function (c) { keys[c.col] = xlCellText_(c.xml, strs); });
  var count = list[end].r - list[head].r - 1;
  if (rows.length > count) throw new Error('明細行が足りません（' + rows.length + '件に対して' + count + '行）。行は増やしません');

  var byR = {}; list.forEach(function (x) { byR[x.r] = x; });
  var repl = {};
  for (var k = 0; k < count; k++) {
    var rn = list[head].r + 1 + k, row = byR[rn];
    if (!row) throw new Error(rn + '行目が見つかりません');
    if (/\/>$/.test(row.open)) throw new Error(rn + '行目にセルがありません');
    var cells = xlCells_(row.inner), have = {};
    cells.forEach(function (c) { have[c.col] = c; });
    Object.keys(keys).forEach(function (col) {
      var key = keys[col]; if (!key) return;
      var c = have[col];
      if (c && c.hasF) return;                                   // 計算式のセルには書かない
      var v = k < rows.length && Object.prototype.hasOwnProperty.call(rows[k], key) ? rows[k][key] : '';
      var nx = xlMakeCell_(col + rn, c ? c.s : null, v, key === '売上日');
      if (c) c.xml = nx; else { c = { col: col, ref: col + rn, xml: nx }; cells.push(c); have[col] = c; }
    });
    cells.sort(function (p, q) { return xlColNum_(p.col) - xlColNum_(q.col); });
    repl[rn] = row.open + cells.map(function (c) { return c.xml; }).join('') + '</row>';
  }
  return sheetXml.replace(rowRe, function (x) {
    var r = Number(xlAttr_(x.match(/^<row\s[^>]*?\/?>/)[0], 'r'));
    return repl[r] || x;
  });
}

/** 月の初日と末日（'YYYY-MM-DD'） */
function xlMonthRange_(name) {
  var m = String(name).match(/^(\d{4})-(\d{2})/); if (!m) return null;
  var y = Number(m[1]), mo = Number(m[2]), last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  return [m[1] + '-' + m[2] + '-01', m[1] + '-' + m[2] + '-' + (last < 10 ? '0' : '') + last];
}

/**
 * 「対象期間」の日付2つを、その月の1日と末日にする（2026-12-14 マスダさん指示）。
 * 「対象期間」と書かれたセルより右で、計算式のない数値（日付）のセルを順に2つ書き換える。見つからなければ何もしない。
 */
function xlWritePeriod_(sheetXml, strs, ym) {
  var range = xlMonthRange_(ym); if (!range) return sheetXml;
  var rowRe = /<row\s[^>]*?(?:\/>|>[\s\S]*?<\/row>)/g, done = false;
  return sheetXml.replace(rowRe, function (x) {
    if (done) return x;
    var open = x.match(/^<row\s[^>]*?\/?>/)[0];
    if (/\/>$/.test(open)) return x;
    var cells = xlCells_(x.slice(open.length).replace(/<\/row>$/, ''));
    var li = -1;
    cells.forEach(function (c, i) { if (li < 0 && xlCellText_(c.xml, strs) === '対象期間') li = i; });
    if (li < 0) return x;
    var k = 0;
    for (var i = li + 1; i < cells.length && k < 2; i++) {
      var c = cells[i], t = xlAttr_(c.xml.match(/^<c\s[^>]*?\/?>/)[0], 't');
      if (c.hasF || t || !/<v>/.test(c.xml)) continue;
      c.xml = xlMakeCell_(c.ref, c.s, range[k], true); k++;
    }
    done = true;
    return open + cells.map(function (c) { return c.xml; }).join('') + '</row>';
  });
}

/**
 * 月シートを用意して書く（files を書き換える）。
 * 返り値 { exists:true, sheet } または { files, sheet, created }
 */
function xlsxMonth_(files, name, rows, overwrite) {
  var strs = xlStrings_(files['xl/sharedStrings.xml']);
  var sheets = xlSheets_(files);
  var cur = sheets.filter(function (s) { return s.name === name; })[0];
  if (cur && !overwrite) return { exists: true, sheet: name };
  var created = false;
  if (!cur) {
    var months = sheets.filter(function (s) { return /^\d{4}-\d{2}_ピース商会売上報告書$/.test(s.name); })
      .sort(function (a, b) { return b.name.localeCompare(a.name); });
    var src = months[0];
    if (!src) throw new Error('写す元の月シートがありません');
    // 新しいシートの部品の名前
    var maxN = 0;
    Object.keys(files).forEach(function (n) { var mm = n.match(/^xl\/worksheets\/sheet(\d+)\.xml$/); if (mm) maxN = Math.max(maxN, Number(mm[1])); });
    var path = 'xl/worksheets/sheet' + (maxN + 1) + '.xml';
    var relPath = src.path.replace(/([^\/]+)$/, '_rels/$1.rels');
    if (files[relPath]) {
      var others = (files[relPath].match(/<Relationship\s[^>]*>/g) || []).filter(function (t) { return !/\/drawing"/.test(xlAttr_(t, 'Type') + '"'); });
      if (others.length) throw new Error('写す元の月シートに、図形以外の付属物があるため写せません');
    }
    var xml = files[src.path]
      .replace(/<drawing\s[^>]*\/>/g, '').replace(/<legacyDrawing\s[^>]*\/>/g, '')   // 中身のない図形の置き場は写さない
      .replace(/\stabSelected="1"/g, '');
    files[path] = xml;
    // ブックの関係（rels）
    var rels = files['xl/_rels/workbook.xml.rels'], maxR = 0;
    (rels.match(/Id="rId(\d+)"/g) || []).forEach(function (t) { maxR = Math.max(maxR, Number(t.match(/\d+/)[0])); });
    var rid = 'rId' + (maxR + 1);
    files['xl/_rels/workbook.xml.rels'] = rels.replace('</Relationships>',
      '<Relationship Id="' + rid + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (maxN + 1) + '.xml"/></Relationships>');
    // 種類の一覧
    files['[Content_Types].xml'] = files['[Content_Types].xml'].replace('</Types>',
      '<Override ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml" PartName="/' + path + '"/></Types>');
    // ブック：先頭に足す（新しい月が先頭の並び）。名前付き範囲のシート番号は1つずらす
    var maxId = 0; sheets.forEach(function (s) { maxId = Math.max(maxId, s.sheetId); });
    var wb = files['xl/workbook.xml'];
    wb = wb.replace(/<sheets>/, '<sheets><sheet state="visible" name="' + xlEsc_(name) + '" sheetId="' + (maxId + 1) + '" r:id="' + rid + '"/>');
    wb = wb.replace(/localSheetId="(\d+)"/g, function (m, d) { return 'localSheetId="' + (Number(d) + 1) + '"'; });
    wb = wb.replace(/(<workbookView\s[^>]*?)\sactiveTab="\d+"/, '$1');
    files['xl/workbook.xml'] = wb;
    cur = { name: name, path: path };
    created = true;
  }
  files[cur.path] = xlWritePeriod_(xlWriteDetail_(files[cur.path], strs, rows), strs, name);
  // 開いたときに計算をやり直す
  var w = files['xl/workbook.xml'];
  if (/<calcPr\b[^>]*fullCalcOnLoad=/.test(w)) w = w.replace(/fullCalcOnLoad="[^"]*"/, 'fullCalcOnLoad="1"');
  else if (/<calcPr\b/.test(w)) w = w.replace(/<calcPr\b/, '<calcPr fullCalcOnLoad="1"');
  else w = w.replace('</workbook>', '<calcPr fullCalcOnLoad="1"/></workbook>');
  files['xl/workbook.xml'] = w;
  // 計算の順番の記録は古くなるので外す（Excel が作り直す）
  if (files['xl/calcChain.xml']) {
    delete files['xl/calcChain.xml'];
    files['xl/_rels/workbook.xml.rels'] = files['xl/_rels/workbook.xml.rels'].replace(/<Relationship\s[^>]*calcChain[^>]*\/>/g, '');
    files['[Content_Types].xml'] = files['[Content_Types].xml'].replace(/<Override\s[^>]*calcChain[^>]*\/>/g, '');
  }
  return { files: files, sheet: name, created: created };
}
