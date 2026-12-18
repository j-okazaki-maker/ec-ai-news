/**
 * 記事のカテゴリ判定・タグ付け・速報スコア算出。
 *
 * フィードのカテゴリ（source.category）を出発点に、本文中のキーワードで
 * EC / AI 両方にまたがる記事を 'both' に昇格させる。
 */

/**
 * 業界を名指しする語（strong）と、他業種の記事にも普通に出る語（weak）を分ける。
 * 分類にはどちらも使うが、プレスリリースのような雑多なフィードを絞り込むときは
 * strong に当たったものだけを拾う（「出店」「販売」だけの記事を弾くため）。
 */
const EC_STRONG = [
  'EC', 'Eコマース', 'eコマース', '電子商取引', 'ネット通販', '越境EC', 'ネットショップ',
  'オンラインストア', 'オンライン販売', '楽天市場', '楽天グループ', 'Amazon', 'アマゾン',
  'ZOZO', 'Shopify', 'メルカリ', 'Yahoo!ショッピング', 'PayPayモール', 'アスクル',
  'D2C', 'DtoC', 'OMO', 'ラストワンマイル', 'フルフィルメント', '受注管理',
  'ショッピングカート', 'マーケットプレイス', 'ネットスーパー', '通販サイト',
  'オンラインショップ', 'オンラインショッピング', 'ライブコマース', 'ソーシャルコマース',
  'クイックコマース', 'リテールメディア', '定期購入', '購買データ', 'ポイント経済圏',
  // EC の受け取り・配送まわり。流通や物流の専門媒体から業界ニュースを拾うため
  '置き配', '再配達', '当日配送', '宅配便', 'サプライチェーン', 'セルフレジ',
  'e-commerce', 'ecommerce', 'marketplace', 'checkout', 'fulfillment',
  'omnichannel', 'DTC', 'online retailer', 'online shopping',
];

const EC_WEAK = [
  '通販', '楽天', 'BASE', 'STORES', 'リテール', '小売', '物流', '決済', 'カート',
  '販売', '出店', '流通総額', 'commerce', 'retail', 'shopper',
];

const AI_STRONG = [
  'AI', '人工知能', '生成AI', '機械学習', 'ディープラーニング', '深層学習',
  'LLM', '大規模言語モデル', '基盤モデル', 'マルチモーダル', 'AIエージェント',
  'ChatGPT', 'GPT', 'Claude', 'Gemini', 'Copilot', 'Llama', 'Sora',
  'OpenAI', 'Anthropic', 'DeepSeek', 'Mistral', 'Hugging Face',
  'artificial intelligence', 'machine learning', 'deep learning',
  'generative ai', 'foundation model', 'transformer',
];

const AI_WEAK = [
  'エージェント', 'RAG', '推論', 'プロンプト', 'NVIDIA', 'GPU', '半導体',
  'neural', 'inference', 'model',
];

const EC_KEYWORDS = [...EC_STRONG, ...EC_WEAK];
const AI_KEYWORDS = [...AI_STRONG, ...AI_WEAK];

/**
 * 速報スコアの加点キーワード。値が大きいほど「注目」扱いされやすい。
 *
 * event: true は「企業・市場が実際に動いた」ことを示す語。プレスリリースの
 * ような雑多なフィードから、宣伝ではなく業界の動きだけを拾うのに使う。
 * 「発表」「新機能」はどんな宣伝リリースにも出てくるので event: false。
 */
const HOT_KEYWORDS = [
  { words: ['速報', '緊急', 'breaking'], weight: 30, event: true },
  { words: ['発表', '公開', 'リリース', 'launch', 'launches', 'unveil', 'announce'], weight: 12, event: false },
  {
    words: ['資金調達', '調達', '出資', 'funding', 'raises', 'series a', 'series b', 'ipo', '上場'],
    weight: 20,
    event: true,
  },
  {
    words: [
      '買収', '統合', '合併', '子会社化', '事業譲渡', 'acquisition', 'acquires', 'merger',
      '提携', '業務提携', '資本提携', '協業', 'partnership',
    ],
    weight: 18,
    event: true,
  },
  { words: ['決算', '売上', '過去最高', '業績', 'earnings', 'revenue', 'quarterly'], weight: 10, event: true },
  {
    words: ['障害', '不具合', '停止', 'outage', 'down', '流出', '漏えい', '漏洩', 'breach', 'hack'],
    weight: 25,
    event: true,
  },
  { words: ['規制', '法改正', '訴訟', 'lawsuit', 'regulation', 'ban', '行政指導'], weight: 15, event: true },
  // 単独の宣伝では出にくく、複数社が関わる動きを示す語
  {
    words: ['連携', '共同開発', '共同研究', '実証実験', '導入事例', '突破', 'pilot', 'partners with'],
    weight: 10,
    event: true,
  },
  { words: ['撤退', '閉鎖', '倒産', '参入', 'shutdown', 'layoff', '人員削減'], weight: 18, event: true },
  { words: ['新サービス', '新機能', '新モデル', 'new model', 'update', 'v2', 'ga提供'], weight: 8, event: false },
];

/**
 * 消費者向けの商品PR（セール告知・新商品紹介）を示す語。
 * Googleニュース検索や総合ITメディアは「Amazon」「楽天市場」という語だけで
 * こうした記事を大量に拾ってくるため、業界ニュースと切り分ける。
 */
const PROMO_WORDS = new RegExp(
  [
    '新発売|発売|販売開始|予約受付|予約開始|新商品|先行販売|好評発売中|新登場|登場！',
    'セール|感謝祭|週末祭|クーポンを利用|キャンペーン|プレゼント|クラウドファンディング|抽選販売',
    // 年末商戦の買い物記事。「年末」「年始」だけでは配送体制のお知らせまで
    // 落ちてしまうので、買い物をうながす言い方に絞る
    'ブラックフライデー|サイバーマンデー|プライムデー|お買い物マラソン|福袋|福箱|初売り',
    'まとめ買い|ほしいもの|買っとく|買い忘れ|買っておこう|買っておく|確保！',
    // 「みかん7選」「ルームウェア3選」のような買い物まとめ記事
    '[0-9０-９]+\\s*選',
    // 値引き表現。「22％オフ」「50%OFF」「最大21％オフ」「半額」など
    '[％%]\\s*(?:オフ|OFF|off)|[0-9０-９]+\\s*[％%]\\s*引き|割引|半額|お買い得|お得|値引き|激安|タイムセール',
    'ポイント[0-9０-９]+倍|送料無料|税込|数量限定|Amazon限定|楽天限定|限定で登場|[0-9０-９]+台限定',
    // 見出しに出てくる商品の値段。「10万9800円」「2万円台」「1068円オフ」
    '[0-9０-９][,，.0-9０-９]*\\s*[万億兆]?\\s*円',
  ].join('|'),
);

/** 企業・市場が動いたことを示す語。これがあれば商品PRとは見なさない。 */
const BUSINESS_WORDS =
  /出店|オープン|提供|新機能|導入|参入|提携|連携|買収|資金調達|調達|決算|調査|戦略|事業|流通総額|売上|出資|上場|業績|市場規模|経営|業界|値上げ|需要|統合/;

/**
 * 「業界ニュースではなく、消費者向けの商品PR」かどうか。
 * @param {string} title 見出し
 */
/**
 * 見出しの頭に付く広告表記。物流・流通の媒体は記事と同じ形で広告を配信するため、
 * 配信元を問わず落とす。
 */
const AD_PREFIX = /^\s*(?:[【\[（(]\s*)?(?:PR|AD|ＰＲ|広告|スポンサード|タイアップ|提供)\s*(?:[】\])）]|[:：])/i;

/** 広告記事の見出しかどうか。 */
export function isAdTitle(title) {
  return AD_PREFIX.test(String(title || ''));
}

/**
 * アダルト向けの見出し。Googleニュースの「生成AI」検索には、この種の
 * ツール紹介を量産するSEOスパムが大量に紛れ込む。配信元の名前は次々に
 * 変わるので、名指しの除外だけでなく語そのものでも落とす。
 */
const ADULT_WORDS =
  // 「ピエロ」「ヒエログリフ」に当たらないよう、エロの前の1文字を見る
  /(?<![ピヒ])エロ|NSFW|AI彼女|AI彼氏|AI恋人|AIコンパニオン|\bporn|ポルノ|アダルト|18禁|R-?18|成人向け|官能|ヌード|AV女優|出会い系|風俗|えっち/i;

/** アダルト向けの見出しかどうか。 */
export function isAdultContent(title) {
  return ADULT_WORDS.test(String(title || ''));
}

/**
 * 機械生成の市場調査レポート記事。「○○市場は2026年から2033年の予測期間に
 * 年平均成長率（CAGR）○%で…」の形で、同じ文面が量産されている。
 */
const MARKET_REPORT = new RegExp(
  [
    '年平均成長率|CAGR|予測期間',
    // 「2026年〜2033年：売上高、市場シェア、競争環境」の形
    '20[0-9]{2}\\s*年?\\s*[-–—～〜]\\s*20[0-9]{2}\\s*年.{0,30}(?:予測|成長率|市場規模|売上高|市場シェア|競争環境)',
    '市場シェア.{0,12}(?:予測|統計|競争環境|上位)',
  ].join('|'),
);

/** 機械生成の市場調査レポート記事かどうか。 */
export function isMarketReportSpam(title) {
  return MARKET_REPORT.test(String(title || ''));
}

/**
 * 記事ではないページの見出し。Googleニュースは写真ギャラリーの1枚や
 * SNSのプロフィールページも記事として流してくる。
 */
const GALLERY_TITLE = [
  /^[＜<]?\s*画像\s*\d+\s*[/／]\s*\d+/, // 「画像294 / 315＞…」
  /^\s*画像・写真\s*[|｜]/, // オリコンなど「画像・写真 | …」
  /^\s*[【[]\s*(?:画像|写真|フォト|動画|漫画|マンガ)\s*[\]】]/, // 「【画像】…」
  /画像ページ\s*\d+/, // 「…（画像ページ1 / 11」
  /\s\d+\s*枚目\s*$/, // 「… 18枚目」
  /\s\d{1,3}\s*[/／]\s*\d{1,3}\s*$/, // 「… 1/5」（ページ送り）
  /^\s*(?:フォト|写真)(?:ギャラリー|特集)/,
];
const SNS_PROFILE_TITLE = /\(@[A-Za-z0-9_]+\)\s*on\s*(X|Twitter|Instagram)$/i;

/** 記事ではないページ（写真ギャラリー・SNSプロフィール）の見出しかどうか。 */
export function isNonArticle(title) {
  const t = String(title || '');
  return GALLERY_TITLE.some((re) => re.test(t)) || SNS_PROFILE_TITLE.test(t);
}

/**
 * キャラクター・アーティストとのコラボグッズ告知。同じ1件が何社にも
 * 転載されるため、配信元を名指しするより語で落とすほうが確実。
 */
const MERCH_COLLAB = /コラボ(?:アイテム|グッズ|商品|コレクション)|グッズ受注|描き下ろし/;

/** コラボグッズの告知かどうか。 */
export function isMerchCollab(title) {
  return MERCH_COLLAB.test(String(title || ''));
}

/**
 * 芸能ゴシップの見出し。EC・AIの業界ニュースには出てこない語だけを並べる。
 * 検索フィードが本文中の「通販」などに反応して拾ってしまうため。
 */
const GOSSIP_WORDS = /グラビア|写真集|熱愛/;

/** 芸能ゴシップの見出しかどうか。 */
export function isGossipTitle(title) {
  return GOSSIP_WORDS.test(String(title || ''));
}

export function isConsumerPromo(title) {
  const t = String(title || '');
  return PROMO_WORDS.test(t) && !BUSINESS_WORDS.test(t);
}

const norm = (s) => (s || '').toLowerCase();

function countHits(haystack, keywords) {
  const lower = norm(haystack);
  const hits = [];
  for (const kw of keywords) {
    const k = norm(kw);
    if (!k) continue;
    // 英字のみの短いキーワードは単語境界で判定（"ai" が "said" に当たるのを防ぐ）
    if (/^[a-z0-9.\- ]+$/.test(k) && k.length <= 4) {
      const re = new RegExp(`(^|[^a-z0-9])${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`);
      if (re.test(lower)) hits.push(kw);
    } else if (lower.includes(k)) {
      hits.push(kw);
    }
  }
  return hits;
}

/**
 * @param {{title?:string, summary?:string}} item
 * @param {'ec'|'ai'} baseCategory ソース側のカテゴリ
 * @returns {{category:'ec'|'ai'|'both', tags:string[], score:number, hot:boolean}}
 */
export function classify(item, baseCategory) {
  const text = `${item.title || ''} ${item.summary || ''}`;

  const ecStrong = countHits(text, EC_STRONG);
  const aiStrong = countHits(text, AI_STRONG);
  const ecHits = [...ecStrong, ...countHits(text, EC_WEAK)];
  const aiHits = [...aiStrong, ...countHits(text, AI_WEAK)];

  let category = baseCategory === 'ai' ? 'ai' : 'ec';
  if (ecHits.length > 0 && aiHits.length > 0) {
    category = 'both';
  } else if (baseCategory === 'ec' && ecHits.length === 0 && aiHits.length > 0) {
    category = 'ai';
  } else if (baseCategory === 'ai' && aiHits.length === 0 && ecHits.length > 0) {
    category = 'ec';
  }

  let score = 0;
  let eventHits = 0;
  const tags = new Set();
  for (const { words, weight, event } of HOT_KEYWORDS) {
    const hits = countHits(text, words);
    if (hits.length > 0) {
      score += weight;
      tags.add(hits[0]);
      if (event) eventHits += 1;
    }
  }
  // EC × AI の交差記事はこのアプリの主題なので底上げする
  if (category === 'both') {
    score += 15;
    tags.add('EC×AI');
  }

  return {
    category,
    tags: [...tags].slice(0, 4),
    score,
    hot: score >= 25,
    // 総合ニュースのフィードから EC/AI の記事だけを拾うときに使う。
    // strong は業界を名指しする語だけを数えたもの
    matches: { ec: ecHits.length, ai: aiHits.length },
    strong: { ec: ecStrong.length, ai: aiStrong.length },
    // 企業・市場が動いた記事か（宣伝リリースを落とすのに使う）
    events: eventHits,
  };
}

export const __testing = { EC_KEYWORDS, AI_KEYWORDS, countHits };
