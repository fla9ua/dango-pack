# 観点: メタ情報・OGP

検索結果・SNS・チャットでの見え方を決める一次情報。抜け漏れがあると
クリック率だけでなく「そもそも表示が崩れる/存在しないページに見える」。

## 検出パターン

### 1. title / meta description
- `<title>` が全ページで同一・空・テンプレート丸出し(`{{page.title}}` が
  未置換のまま等)になっていないか。
- 日本語の表示目安: title は全角換算で30字前後、description は70〜120字前後
  (Google は概ねピクセル幅で切るため厳密ではないが、大幅超過は要注意)。
- Grep 例: `rg '<title>' --glob '*.{html,tsx,vue}'` で件数と内容を確認し、
  重複が無いか突き合わせる。

### 2. canonical
- `<link rel="canonical">` が無い、または相対パス・httpのまま・別ページを
  指しているなど不整合がないか。
- クエリパラメータ違い(`?utm_source=...` 等)で別URL扱いになり重複コンテンツ
  化していないか。

### 3. OGP(Open Graph Protocol)
- `og:title` `og:description` `og:image` `og:url` `og:type` の必須5点セット。
- `og:image` が絶対URL・実サイズ(1200x630目安)で存在するか(相対パスや
  存在しないファイルへの参照は SNS/チャットプレビューが崩れる)。
- 日本圏の共有導線として **LINE**(og:image比率に敏感)・X(Twitter Card:
  `twitter:card` `summary_large_image` 等)も個別に確認。
- Grep 例: `rg 'property="og:' --glob '*.{html,tsx,vue}'`

### 4. hreflang / lang
- 多言語対応があるなら `hreflang="ja"` と `<html lang="ja">` が一致しているか。
- 日本語のみのサイトでも `<html lang="ja">` の欠落は地味に多い。
- Grep 例: `rg '<html' --glob '*.{html,tsx}'`

### 5. 動的生成(SPA/CSR)での抜け
- クライアントサイドレンダリングのみで meta タグを注入している場合、
  クローラ/SNSボットが初期HTMLしか見ずに空のメタ情報を拾っていないか
  (SSR/SSG、または `next/head` 等のフレームワーク機能で解決しているか確認)。

## 直し方の指針
- ページ単位で title/description をユニークに生成する仕組みがあるか確認。
- OGP画像はビルド時に検証(存在チェック)する仕組みを推奨。
- SPAは可能な限り SSR/SSG、無理なら prerender でクローラ向けに静的HTMLを出す。
