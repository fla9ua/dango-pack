# 変更履歴

このプロジェクトの主な変更を記録します。形式は
[Keep a Changelog](https://keepachangelog.com/ja/1.1.0/) に準拠し、
[セマンティックバージョニング](https://semver.org/lang/ja/) を採用します。

## [Unreleased]

## [0.7.0] - 2026-12-29
### Added
- Claude Code のプラグインとして入れられます。`claude plugin marketplace add fla9ua/dango-pack` のあと
  `claude plugin install dango-pack@dango-pack`(進行役は `dango-pack-lead@dango-pack`)。`install.mjs` と両方で入れると役が二重になります。
- `dango-review` が、全角英数字・半角カナ・機種依存文字・全角スペース・元号の決め打ちの
  候補を、最初にスクリプトで拾うようになりました(読み取りのみ。AI が前後を読んで判断します)。
- `dango-legal`: 点検の前に、使っている条文が e-Gov の現行版と同じかを確かめるようにしました。つながらないときは
  「最新か未確認」と出ます。結果には、根拠の条文と版、確かめられなかったこと、専門家に確認すべき点が必ず載ります。

### Changed
- README を「Claude Code に足す、日本語と日本の実務の専門家」として書き直し、入れ方、Banto との併用、法務チェックの範囲を分かりやすくしました。
- 指定なしのインストールは専門家の6役だけになりました。進行役(`dango-run`・`dango-plan`・`dango-ship`)は `--all` か `--only` で追加します。導入済みの進行役は残ります。`uninstall.mjs --only=` で個別に外せます。

### Fixed
- インストーラーが同名の自作スキルを消さず、飛ばして知らせるようになりました。`CLAUDE.md` のマーカーの外側も変えません。
- `dango-legal`: 条文と突き合わせ、返品の8日ルール(サービスは対象外)、ステマと課徴金(対象外)、
  外国の事業者へのデータ提供(委託でも原則は同意が必要)などの誤った説明を直しました。

## [0.6.0] - 2026-12-04
### Added
- 新役割 `dango-pr`(日本語PRレビュー役)。日本の開発コミュニティで定着した
  `[must]/[imo]/[nits]/[ask]/[fyi]` ラベル慣習とクッション言葉を使い、PRの
  レビューコメントを柔らかいトーンで生成/投稿する。指摘内容の発見(バグハント)は
  `/code-review` や `dango-review` に譲り、**伝え方(ラベル・トーン)** に専念する。
  `sections/label-taxonomy.md`(5ラベルの使い分け)・`sections/cushion-phrases.md`
  (前置き・褒め・質問・クローズの言い回し集)・`templates/pr-review.md`
  (出力テンプレート)を含む。`dango-seo`/`dango-legal` と同様、`dango-run` の
  ゲートには接続しない(単発利用が主軸)。

## [0.5.0] - 2026-12-04
### Added
- `dango-review` の点検観点を5→9に拡充。新規4観点を追加:
  - **敬語・文体**(`sections/keigo-buntai.md`) — ですます/だ・である調の混在、
    二重敬語、CTA・エラーメッセージのトーン崩れ。
  - **アクセシビリティ**(`sections/accessibility.md`) — JIS X 8341-3 準拠対象の
    判定、ふりがな・ルビ、alt/aria-label の日本語品質、文字拡大時の崩れ。
  - **通貨・数値フォーマット**(`sections/currency-number.md`) — 桁区切り・
    ロケール明示・税込/税抜表記・負数表記(`▲`/`-`)の統一。
  - **機種依存文字**(`sections/kishu-izon-moji.md`) — 丸数字・単位合字・
    `㈱㍻` 等、メール/CSV/帳票をまたぐ経路での文字化け。
  既存の `zenkaku-hankaku.md` にあった機種依存文字の簡易記述は
  `kishu-izon-moji.md` に統合し、重複を解消。`SKILL.md` の観点表と
  `templates/review.md` の出力枠も9観点に合わせて更新。

## [0.4.0] - 2026-07-20
### Added
- 新役割 `dango-seo`(SEO/AIO担当)。メタ情報・OGP、構造化データ(JSON-LD)、
  クロール/インデックス制御(robots.txt・sitemap.xml)に加え、AIクローラ対応
  (llms.txt、GPTBot/ClaudeBot/PerplexityBot等のUA別許可方針、回答ファースト構成)
  の5観点を点検/雛形生成する。`dango-review`(日本語UI)・`dango-legal`(法的表記)
  とは独立し、`dango-run` のゲートには接続しない(単発利用が主軸)。
- `bin/install.mjs` にスキル選択機能。`--only=dango-review,dango-seo` で導入対象を
  指定できるほか、TTYで引数無し実行時は番号選択の対話プロンプトが出る(非対話環境
  では従来どおり全スキルを導入)。選択したスキルだけが `~/.claude/CLAUDE.md` の
  役割ガイドにも反映されるよう、注入テンプレートを行単位でフィルタする。

## [0.3.0] - 2026-07-06
### Changed
- `dango-legal` の法的表記チェックを **e-Gov 法令検索の条文ベース**に厳密化。特商法・
  インボイス・個人情報保護法・景表法の各 `sections/*.md` を条文に紐づけて再構成し、
  チェックリストの各項目と雛形に根拠条文を付与。各セクション冒頭に法令ID・引用条文・
  施行日を明記(特商法は 2026-05-21 施行版)。
### Added
- 特商法に **最終確認画面(第12条の6=定期購入・ダークパターン規制)** の点検項目、
  返品(第15条の3)・メール広告オプトイン(第12条の3)を追加。
- 個人情報保護法に **第32条＋施行令10条の公表必須事項**、第27/28条(委託・共同利用・
  越境移転)、電気通信事業法27条の12(外部送信規律)を整理。
- インボイスに消費税法57条の4(適格請求書/簡易請求書/修正・保存)、景表法にステマ告示
  (令和5年内閣府告示第19号)を反映。

## [0.2.0] - 2026-06-21
### Added
- ゲートの実機化: `bin/dango-state.mjs` に `check --<name> pass|fail` を追加し、
  ビルド/起動/スモークの合否を `check.json` に記録。`gate` は「レビュー『高』が残る」
  **または**「実機チェックに `fail` がある」を阻害要因として `continue|loop-back|escalate`
  を判定する(文書だけでなく動作で関門を閉じる)。`check` 未記録時は従来どおりレビューのみで判定。
- `dango-run` に **autoplan(計画一気通し)モード**。計画フェーズ(`dango-plan`→`dango-spec`
  →自己レビュー)を無確認で連鎖し、実装(`Edit`)の手前で人間に渡す。
### Changed
- `gate --reset` が往復カウンタに加えて前回の `check.json` も初期化(feature 跨ぎの誤ブロック防止)。
- `decisions.log` のゲート行に `checks_failed=` を追記。

## [0.1.3] - 2026-06-17
### Added
- OSS 運用の環境整備: `CODE_OF_CONDUCT.md`、`SECURITY.md`、Issue/PR テンプレート、
  GitHub Actions CI(`bin/validate.mjs` による SKILL.md 体裁・sections 参照検証)。
- README にバッジ、CONTRIBUTING に開発フロー(ブランチ+PR / rebase のみ)とリリース手順。
### Fixed
- `LICENSE` と `.gitignore` に残っていた旧名 `wagumi` の表記を修正。

## [0.1.2] - 2026-06-17
### Added
- `bin/install.mjs` が `~/.claude/CLAUDE.md` に役割ガイドを自動注入するように
  (スキルが確実に発火するようにするため)。`bin/uninstall.mjs` で除去できる。
- 本 `CHANGELOG.md` を追加。

## [0.1.1] - 2026-06-17
### Added
- 障害報告・ポストモーテム役 `dango-incident`(日本企業フォーマットの障害報告書 +
  非難なし(blameless)のポストモーテム)。

## [0.1.0] - 2026-06-17
### Added
- 初回公開。6役割: `dango-run` / `dango-plan` / `dango-spec` / `dango-review` /
  `dango-legal` / `dango-ship`。
- 核となる日本語レビュー役(全角半角・和暦・禁則・郵便番号/住所・IME/組版)。
- インストール/アンインストール、状態・決定ログ helper(Node・ビルド不要)。

[Unreleased]: https://github.com/fla9ua/dango-pack/compare/v0.7.0...HEAD
[0.7.0]: https://github.com/fla9ua/dango-pack/releases/tag/v0.7.0
[0.2.0]: https://github.com/fla9ua/dango-pack/compare/v0.1.3...v0.2.0
[0.1.3]: https://github.com/fla9ua/dango-pack/compare/v0.1.2...v0.1.3
[0.1.2]: https://github.com/fla9ua/dango-pack/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/fla9ua/dango-pack/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/fla9ua/dango-pack/releases/tag/v0.1.0
