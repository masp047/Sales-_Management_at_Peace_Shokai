/**
 * 台帳の読み書き。速さのために、表は1回でまとめて読み、まとめて書く。
 * 一覧と検索は台帳（索引）だけを読み、Driveのフォルダは見に行かない。
 */

function readTable_(ss, name) {
  var sh = ss.getSheetByName(name);
  var values = sh.getDataRange().getValues();
  var head = values.shift();
  return values.filter(function (r) { return r.join('') !== ''; }).map(function (r) {
    var o = {};
    head.forEach(function (h, i) { o[h] = r[i] instanceof Date ? Utilities.formatDate(r[i], 'Asia/Tokyo', 'yyyy-MM-dd') : r[i]; });
    return o;
  });
}

/** 行（オブジェクト）の配列をまとめて追記する。 */
function appendObjects_(ss, name, objs) {
  if (!objs.length) return;
  var sh = ss.getSheetByName(name);
  var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  var rows = objs.map(function (o) { return head.map(function (h) { return o[h] === undefined ? '' : o[h]; }); });
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, head.length).setValues(rows);
  clearIndexCache_();
}

/** 見出しに足りない列があれば右端に足す（後から増えた列のため）。 */
function ensureColumns_(ss, name, cols) {
  var sh = ss.getSheetByName(name);
  var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  var add = (cols || []).filter(function (c) { return head.indexOf(c) < 0; });
  if (add.length) sh.getRange(1, head.length + 1, 1, add.length).setValues([add]);
}

/** 1列目のIDで行を探し、渡した列だけを書き換える。 */
function updateById_(ss, name, id, patch) {
  var sh = ss.getSheetByName(name);
  var values = sh.getDataRange().getValues();
  var head = values[0];
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][0]) === String(id)) {
      Object.keys(patch).forEach(function (k) {
        var c = head.indexOf(k);
        if (c >= 0) values[i][c] = patch[k];
      });
      sh.getRange(i + 1, 1, 1, head.length).setValues([values[i]]);
      clearIndexCache_();
      return true;
    }
  }
  return false;
}

/** IDの採番：頭文字＋日付8桁＋'-'＋英数4桁（Artifact版と同じ形） */
function newId_(prefix, d) {
  var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', s = '';
  for (var i = 0; i < 4; i++) s += chars.charAt(Math.floor(Math.random() * chars.length));
  return prefix + Utilities.formatDate(d || new Date(), 'Asia/Tokyo', 'yyyyMMdd') + '-' + s;
}

/* ---- 今年度の索引のキャッシュ（CacheServiceは1件100KBまでなので分割して保存） ---- */
var CACHE_KEY = 'index_v1';
function getIndex_(fy) {
  var cache = CacheService.getScriptCache();
  var n = cache.get(CACHE_KEY + '_' + fy + '_n');
  if (n) {
    var keys = []; for (var i = 0; i < Number(n); i++) keys.push(CACHE_KEY + '_' + fy + '_' + i);
    var parts = cache.getAll(keys);
    if (Object.keys(parts).length === keys.length) return JSON.parse(keys.map(function (k) { return parts[k]; }).join(''));
  }
  var ss = getLedger_(fy, false);
  var idx = ss ? {
    仕入証憑: readTable_(ss, '仕入証憑'), 見積書: readTable_(ss, '見積書'),
    請求書: readTable_(ss, '請求書'), 紐付け: readTable_(ss, '紐付け')
  } : { 仕入証憑: [], 見積書: [], 請求書: [], 紐付け: [] };
  var json = JSON.stringify(idx), size = 90000, put = {}, cnt = Math.ceil(json.length / size) || 1;
  for (var j = 0; j < cnt; j++) put[CACHE_KEY + '_' + fy + '_' + j] = json.substr(j * size, size);
  put[CACHE_KEY + '_' + fy + '_n'] = String(cnt);
  try { cache.putAll(put, 21600); } catch (e) {}
  return idx;
}
function clearIndexCache_() {
  var fy = fiscalYear_(new Date());
  CacheService.getScriptCache().removeAll([CACHE_KEY + '_' + fy + '_n', CACHE_KEY + '_' + (fy - 1) + '_n']);
}
