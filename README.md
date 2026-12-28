<div align="center">

<img src="assets/logo.png" width="96" alt="dango-pack のロゴ。串に刺した三色団子">

# dango-pack(団子パック)

Claude Code に足す、日本語と日本の実務の専門家

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE) ![version](https://img.shields.io/badge/version-0.7.0-blue.svg) [![CI](https://github.com/fla9ua/dango-pack/actions/workflows/ci.yml/badge.svg)](https://github.com/fla9ua/dango-pack/actions/workflows/ci.yml)

[入れ方](#入れ方) · [専門家の6役](#専門家の6役) · [Banto と一緒に使う](#banto-と一緒に使う) · [法務チェックの範囲](#法務チェックでできることできないこと)

</div>

日本向けのアプリやサイトを Claude Code で作る人のためのプラグインです。日本語の画面の点検、日本の法的表記の確認、設計書や障害報告書の作成を頼めるようになります。進行は普段のやり方のままでも、[Banto](https://github.com/fla9ua/banto) などに任せてもかまいません。

たとえば日本語レビュー(`dango-review`)は、まずスクリプトで次のような候補を拾います(`□` は全角スペース)。

```
src/SignupForm.html:2:10 半角カナ ﾌﾘｶﾞﾅ
src/SignupForm.html:2:15 全角スペース □
src/SignupForm.html:3:25 全角英数字 １２３
src/SignupForm.html:4:6 機種依存文字 ㈱
src/date.ts:1:32 元号の決め打ち 令和${
```

これは指摘ではなく候補で、Claude が前後を読んで判断します。禁則、郵便番号・住所の入力、IME 変換中の Enter、敬語・文体、アクセシビリティ、金額や数値の書き方なども点検します。

## 入れ方

Claude Code、git、Node.js 18 以上を用意して、ターミナルで次の2行を実行します。

```bash
claude plugin marketplace add fla9ua/dango-pack
claude plugin install dango-pack@dango-pack
```

Claude Code を開き直したら、普通の日本語で頼めます。

```
会員登録画面の日本語をレビューして
この有料プランを公開する前に、特商法とプライバシーポリシーを点検して
今回の障害の報告書を、社外向けに下書きして
```

役を指定するときは `/dango-pack:dango-review` のように入力します。

1つのプロジェクトだけに入れるには、そのフォルダで `install` に `--scope local`(自分だけ)か `--scope project`(設定をコミットして共有)を付けます。

更新と削除のコマンドです。`--scope` を付けて入れた場合は、同じ指定を付けます。

```bash
# 更新(このあと Claude Code を開き直す)
claude plugin marketplace update dango-pack
claude plugin update dango-pack@dango-pack
# 削除
claude plugin uninstall dango-pack@dango-pack
claude plugin marketplace remove dango-pack
```

## 専門家の6役

| 役 | 何をするか | いつ使うか |
|---|---|---|
| `dango-review` | 全角半角、和暦、禁則、住所、IME・組版、敬語・文体、アクセシビリティ、通貨・数値、機種依存文字の9観点を点検 | 日本語の画面や帳票を変えたとき |
| `dango-legal` | 特商法表記、プライバシーポリシー、インボイス、景表法・ステマ規制の点検と雛形 | 課金、個人情報、広告の文言があるとき |
| `dango-seo` | メタ情報、構造化データ、robots・sitemap、AIクローラ対応(llms.txt など)の点検と生成 | 公開ページを作ったり大きく直したりしたとき |
| `dango-spec` | 要件定義書、基本設計書、詳細設計書の作成と更新 | 着手前や引き継ぎで設計書が要るとき |
| `dango-pr` | `[must]` `[imo]` `[nits]` `[ask]` `[fyi]` を付けた、やわらかいレビューコメントの作成と投稿(投稿前に確認) | プルリクエストにコメントするとき |
| `dango-incident` | 社外・社内向けの障害報告書と、個人を責めないポストモーテム | 障害が収まったあと |

点検の中身は、各スキルの `sections/`(例: [dango-review の観点](skills/dango-review/sections/))で読めます。

## Banto と一緒に使う

[Banto](https://github.com/fla9ua/banto) は、依頼を GitHub Issue に分けて計画・実装・レビューを進めるプラグインです。dango-pack は日本語と日本の実務の点検を受け持ちます。両方を入れて、次のように頼んでください。

```
/banto:banto 会員登録に住所入力を追加して。画面を変えた Issue は、マージ前に dango-review で点検して。
```

```
/banto:banto 有料プランを追加して。料金ページと申込画面の Issue は、マージ前に dango-legal と dango-review で点検して。
```

自動で連携するわけではないので、点検してほしいことは依頼か `CLAUDE.md` に書きます。Banto は確認なしでマージまで進めることがあるので、先に [Banto の README](https://github.com/fla9ua/banto#readme) を読んでください。

## 進行役(任意)

別の進行役を使わない人向けに、計画から出荷までを順に進める3役があります。

```bash
claude plugin install dango-pack-lead@dango-pack
```

| 役 | 何をするか |
|---|---|
| `dango-run` | 計画、実装、日本語レビュー、出荷を順に回す。Codex CLI があれば実装の一部を任せられる |
| `dango-plan` | 要望を要件、受け入れ条件、作業分解にする |
| `dango-ship` | 日本語のコミットメッセージと PR 本文を整える |

呼ぶときは `/dango-pack-lead:dango-run` のように入力します。更新と削除は、上のコマンドの `dango-pack@dango-pack` を `dango-pack-lead@dango-pack` に置き換えます。両方削除するときは、進行役を先に削除してください。

## 法務チェックでできること・できないこと

`dango-legal` は適法かどうかを保証しません。一般的な情報提供で、弁護士や税理士の代わりにはなりません。できるのは次の範囲です。

- 必要な表記が見当たらない箇所を指摘する
- 根拠の条文と、その確認日を示す
- 記録してある法令の版が e-Gov の現行版と違えば知らせる
- 確かめられなかったことと、専門家に確認すべき点を結果に書く

告示やガイドラインの改定は自動では分かりません。版を比べるスクリプト(`law-check.mjs`)が e-Gov に送るのは法令IDだけです。これとは別に、点検のために Claude が読んだファイルの内容は、普段の Claude Code と同じように Claude に渡ります。

## clone して使う

`~/.claude/skills/` にリンクする方法です。プラグインと両方で入れると役が二重になるので、片方にしてください。

<details>
<summary>clone での入れ方、更新、削除、切り替え</summary>

```bash
git clone https://github.com/fla9ua/dango-pack.git
cd dango-pack
node bin/install.mjs                     # 専門家の6役(端末で実行すると番号で選べる)
node bin/install.mjs --all               # 進行役も含めて全部
node bin/install.mjs --only=dango-run    # 指定した役を追加
```

このフォルダで Claude Code に「インストールして」と頼んでも入ります。スキル名は `/dango-review` のように接頭辞なしです。`install.mjs` は、役を提案するための案内を `~/.claude/CLAUDE.md` に追記します。

```bash
git pull && node bin/install.mjs         # 更新
node bin/uninstall.mjs                   # 全部外す
node bin/uninstall.mjs --only=dango-run  # 指定した役だけ外す
```

プラグインに切り替えるときは、先に `node bin/uninstall.mjs` を実行してから、[入れ方](#入れ方)の2行を実行します。clone に戻すときは、先にプラグインを削除します。

</details>

## うまくいかないとき

| 症状 | 対処 |
|---|---|
| スキルが候補に出ない | Claude Code を完全に開き直す。`claude plugin list`(clone なら `ls ~/.claude/skills/`)で入っているか確かめる |
| 同じ役が2つ出る | プラグインと clone の両方で入っています。`node bin/uninstall.mjs` で clone 側を外す |
| `install.mjs` が役を飛ばす | 同じ名前のスキルがあります。表示された場所を退避してから再実行する |
| スクリプトが動かない | `node --version` が 18 以上か確かめる |

## 成果物の保存先

レビューや法務チェックの結果、設計書などは `~/.dango-pack/projects/{リポジトリ名}/` に保存します。プラグインを削除しても、このフォルダは残ります。

## ロードマップと貢献

今後の予定は [ROADMAP.md](ROADMAP.md)、役の追加方法は [CONTRIBUTING.md](CONTRIBUTING.md) を見てください。提案や不具合は [Issue](https://github.com/fla9ua/dango-pack/issues) へどうぞ。ライセンスは [MIT](LICENSE) です。
