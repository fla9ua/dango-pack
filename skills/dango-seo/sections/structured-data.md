# 観点: 構造化データ(JSON-LD)

検索結果のリッチリザルトと、AI検索(SGE/Perplexity等)が答えを組み立てる際の
一次情報になる。無いと「情報はあるのに機械が読み取れない」状態になる。

## 検出パターン

### 1. JSON-LD の有無
- `<script type="application/ld+json">` がページに存在するか。
- Grep 例: `rg 'application/ld\+json'`

### 2. サイト種別ごとの必須スキーマ
- コーポレート/LP: `Organization`(name/url/logo/sameAs)、`WebSite`
  (searchAction があれば検索ボックスのサイトリンクに寄与)。
- 記事/ブログ: `Article` or `BlogPosting`(headline/datePublished/
  dateModified/author/image は必須級)。
- FAQ・ヘルプページ: `FAQPage`(mainEntity 配下に Question/Answer)。
  AI検索が「一問一答」を丸ごと引用しやすくなる観点でも重要。
- パンくず: `BreadcrumbList`。
- EC/課金あり: `Product`(price/availability)、レビューがあれば
  `AggregateRating`(景表法上、根拠のない評価点の表示は `dango-legal` の
  観点にも抵触しうるので実データに基づくことを確認)。

### 3. 必須プロパティの欠落・型不一致
- 日付が ISO 8601(`2026-07-20`)になっているか、価格が数値/通貨コード付きか。
- `image` が絶対URLか、`author` がオブジェクトか単純文字列で済ませていないか。

### 4. 検証手段
- 構文エラーは `JSON.parse` で機械的に検出できる。プロジェクト内の
  JSON-LD 文字列を抽出して parse を試すのが早い。
- Google の Rich Results Test 相当のチェックはツール依存のため、ここでは
  「必須プロパティの有無」までをコードレビューの範囲とし、実際の検証は
  公開後にユーザー側で行うよう案内する。

## 直し方の指針
- ページテンプレート単位で JSON-LD 生成関数を共通化し、抜け漏れを防ぐ。
- 記事系は CMS のフィールド(公開日・更新日・著者)をそのまま流用できる設計に。
- 「情報が無いのに埋める」のは禁止(構造化データの虚偽記載はスパム扱いされる
  リスクがある)。無い項目は該当プロパティごと省略する。
