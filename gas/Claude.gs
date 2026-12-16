/**
 * 証憑の読み取り（Claude API）。
 * テスト版では GAS から呼ぶ。キーはスクリプトプロパティ CLAUDE_API_KEY にだけ置く。
 * 本番では同じ処理を Xserver 側へ移す（全体設計書 4章・10章）。
 */
var CLAUDE = {
  URL: 'https://api.anthropic.com/v1/messages',
  MODEL: 'claude-opus-5-5',
  VERSION: '2023-06-01'
};

var EVIDENCE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['種類', '表題', '仕入れ先', 'インボイス番号', '発行日', '領収日', '発行番号', '税別合計', '消費税', '税込合計', '明細', '気づいた点'],
  properties: {
    '種類': { type: 'string', enum: ['見積書', '発注書', '請書', '納品書', '作業報告書', '検収書', '請求書', '領収書', 'レシート', 'その他'] },
    '表題': { type: 'string' },
    '仕入れ先': { type: 'string' },
    'インボイス番号': { type: 'string' },
    '発行日': { type: 'string' },
    '領収日': { type: 'string' },
    '発行番号': { type: 'string' },
    '税別合計': { type: ['number', 'null'] },
    '消費税': { type: ['number', 'null'] },
    '税込合計': { type: ['number', 'null'] },
    '明細': {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['商品', '数量', '単位', '単価', '金額', '税率', '税額'],
        properties: {
          '商品': { type: 'string' },
          '数量': { type: ['number', 'null'] },
          '単位': { type: 'string' },
          '単価': { type: ['number', 'null'] },
          '金額': { type: ['number', 'null'] },
          '税率': { type: ['number', 'null'] },
          '税額': { type: ['number', 'null'] }
        }
      }
    },
    '気づいた点': { type: 'string' }
  }
};

var READ_PROMPT = [
  'この書類は、有限会社ピース商会が仕入れ先から受け取った証憑です。書かれている内容を、そのまま写し取ってください。',
  '- 種類：書類の表題と内容から10種類のどれかを選ぶ。表題が「御請求書」なら請求書、「納品書」なら納品書、レジの感熱紙ならレシート。迷ったら「その他」。表題は書類に書かれたとおりに「表題」へ。',
  '- 仕入れ先：書類を発行した会社名（ピース商会ではない方）。',
  '- インボイス番号：T＋13桁の登録番号だけ。なければ空文字。',
  '- 発行日・領収日：YYYY-MM-DD。領収日は領収書・レシートの受領日。なければ空文字。和暦は西暦に直す。',
  '- 発行番号：書類番号（請求書No.など）。なければ空文字。',
  '- 金額・税額・合計は計算せず、書かれている数字を写す。書かれていなければ null。円記号やカンマは付けない。',
  '- 明細は1行ずつ。税率は 10 や 8 のように数字で。行ごとの税額がなければ null。',
  '- 気づいた点：読みにくい所、明細の合計と税別合計が合わない所、値引き・送料などがあれば短く書く。なければ空文字。'
].join('\n');

/** base64 のファイルを読み取り、下書き（オブジェクト）を返す。 */
function readEvidenceWithClaude_(base64, mimeType) {
  var key = prop_('CLAUDE_API_KEY');
  if (!key) throw new Error('Claude API のキーがまだです。スクリプトプロパティ CLAUDE_API_KEY に入れてください');
  var block;
  if (mimeType === 'application/pdf') {
    block = { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: base64 } };
  } else if (/^image\/(jpeg|png|gif|webp)$/.test(mimeType)) {
    block = { type: 'image', source: { type: 'base64', media_type: mimeType, data: base64 } };
  } else {
    throw new Error('読み取れる形式は PDF・JPEG・PNG・GIF・WebP です（' + mimeType + '）');
  }
  var body = {
    model: CLAUDE.MODEL,
    max_tokens: 16000,
    output_config: { effort: 'low', format: { type: 'json_schema', schema: EVIDENCE_SCHEMA } },
    // 安全のための判定で断られたとき、別のモデルで自動的にやり直す
    fallbacks: 'default',
    messages: [{ role: 'user', content: [block, { type: 'text', text: READ_PROMPT }] }]
  };
  var res = UrlFetchApp.fetch(CLAUDE.URL, {
    method: 'post',
    contentType: 'application/json',
    headers: {
      'x-api-key': key,
      'anthropic-version': CLAUDE.VERSION,
      'anthropic-beta': 'server-side-fallback-2026-07-01'
    },
    payload: JSON.stringify(body),
    muteHttpExceptions: true
  });
  var code = res.getResponseCode();
  var out = JSON.parse(res.getContentText() || '{}');
  if (code !== 200) {
    var msg = (out.error && out.error.message) || ('HTTP ' + code);
    throw new Error('読み取りに失敗しました：' + msg);
  }
  if (out.stop_reason === 'refusal') throw new Error('この書類は読み取りを断られました');
  if (out.stop_reason === 'max_tokens') throw new Error('明細が多すぎて途中で切れました');
  var text = (out.content || []).filter(function (b) { return b.type === 'text'; }).map(function (b) { return b.text; }).join('');
  var draft = JSON.parse(text);
  // インボイス番号は T＋13桁だけ採用（Artifact版のルール）
  if (!/^T\d{13}$/.test(String(draft['インボイス番号'] || '').replace(/[-\s]/g, ''))) draft['インボイス番号'] = '';
  else draft['インボイス番号'] = String(draft['インボイス番号']).replace(/[-\s]/g, '');
  return draft;
}

/* ---------------- 月次損益計算書の読み取り（2026-12-16 マスダさん指示） ---------------- */
// 管理画面「毎月の売上」の入力欄に入れる値を読み取る。保存はしない（マスダさんが確かめて保存ボタンを押す）
var PL_NUM = { type: ['number', 'null'] };
var PL_SCHEMA = {
  type: 'object',
  properties: {
    月別: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          年月: { type: 'string', description: 'YYYY-MM' },
          売上_物販: PL_NUM, 粗利_物販: PL_NUM,
          売上_委託: PL_NUM, 粗利_委託: PL_NUM,
          売上_土地建物: PL_NUM, 粗利_土地建物: PL_NUM
        },
        required: ['年月', '売上_物販', '粗利_物販', '売上_委託', '粗利_委託', '売上_土地建物', '粗利_土地建物'],
        additionalProperties: false
      }
    },
    読んだ科目: { type: 'string', description: 'どの科目・行をどの項目に当てたか' },
    気づいた点: { type: 'string' }
  },
  required: ['月別', '読んだ科目', '気づいた点'],
  additionalProperties: false
};

function plPrompt_(fy) {
  return [
    'これは有限会社ピース商会の月次損益計算書です。決算期は4月〜翌年3月で、今見ているのは' + fy + '年度（' + fy + '年4月〜' + (fy + 1) + '年3月）です。',
    '月ごとに、次の6つの値を読み取ってください（単位は円。千円単位の表なら円に直す）。',
    '- 売上_物販：物販収入（物品販売・商品売上など）の売上',
    '- 売上_委託：委託収入（委託手数料・受託収入など）の売上',
    '- 売上_土地建物：土地建物売買収入（不動産売上など）の売上',
    '- 粗利_○○：その科目の売上から、その科目に対応する売上原価を引いた額。科目ごとの売上原価が書かれていなければ、その粗利は null。原価のない収入（手数料など）は売上と同じ額。',
    '- 書かれていない値は null。0 と書かれていれば 0。数字は書かれているものを写し、勝手に按分しない。',
    '- 年月は YYYY-MM。表に「4月」「5月」のように月だけなら、上の年度の年を当てる（4〜12月は' + fy + '年、1〜3月は' + (fy + 1) + '年）。年度の累計や合計の列は月に入れない。',
    '- 読んだ科目：どの科目名（行）をどの項目に当てたかを短く書く。',
    '- 気づいた点：当てはめに迷った科目、読みにくい所、売上原価が分かれていない等を短く。なければ空文字。'
  ].join('\n');
}

/** p: { base64, mimeType } か { text }（Excel・CSV は画面で文字にして送る）, fy */
function readPL_(p) {
  var key = prop_('CLAUDE_API_KEY');
  if (!key) throw new Error('Claude API のキーがまだです。スクリプトプロパティ CLAUDE_API_KEY に入れてください');
  var fy = Number(p.fy) || fiscalYear_(new Date()), blocks = [];
  if (p.text) {
    blocks.push({ type: 'text', text: '<損益計算書>\n' + String(p.text).slice(0, 400000) + '\n</損益計算書>' });
  } else if (p.mimeType === 'application/pdf') {
    blocks.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: p.base64 } });
  } else if (/^image\/(jpeg|png|gif|webp)$/.test(p.mimeType)) {
    blocks.push({ type: 'image', source: { type: 'base64', media_type: p.mimeType, data: p.base64 } });
  } else {
    throw new Error('読み取れる形式は PDF・画像（JPEG・PNG）・Excel・CSV です');
  }
  blocks.push({ type: 'text', text: plPrompt_(fy) });
  var body = {
    model: CLAUDE.MODEL, max_tokens: 16000,
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: PL_SCHEMA } },
    fallbacks: 'default',
    messages: [{ role: 'user', content: blocks }]
  };
  var res = UrlFetchApp.fetch(CLAUDE.URL, {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true, payload: JSON.stringify(body),
    headers: { 'x-api-key': key, 'anthropic-version': CLAUDE.VERSION, 'anthropic-beta': 'server-side-fallback-2026-07-01' }
  });
  var code = res.getResponseCode(), out = JSON.parse(res.getContentText() || '{}');
  if (code !== 200) throw new Error('読み取りに失敗しました：' + ((out.error && out.error.message) || ('HTTP ' + code)));
  if (out.stop_reason === 'refusal') throw new Error('この書類は読み取りを断られました');
  if (out.stop_reason === 'max_tokens') throw new Error('表が大きすぎて途中で切れました');
  var text = (out.content || []).filter(function (b) { return b.type === 'text'; }).map(function (b) { return b.text; }).join('');
  var r = JSON.parse(text);
  r['月別'] = (r['月別'] || []).filter(function (m) { return /^\d{4}-\d{2}$/.test(m['年月']); });
  return r;
}
