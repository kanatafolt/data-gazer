# 公式リリースの収集

[Sync official releases](.github/workflows/releases.yml) は main で日本時間 00:37、12:37 に実行予定。約6週間ごとの更新に加えて、期間中に追加される後半のガチャや訂正を拾う。手動実行は既定で書き込みなし。game に [ゲームID](shared/games.json) を指定すると1本だけ確認できる。

## 取得先

[取得コード](gazer/release_sources.py) は公式ページが使う日本語の一覧と詳細を直接読む。調査時にフィードを確認できたのはアズールプロミリアの Atom。その他は公式サイト上で RSS / Atom の案内を確認できず、HTML またはサイト内部の公開 API を採用した。仕様変更に注意。検索結果や第三者のニュース記事は収集しない。

| ゲーム | 公式の取得先と対象範囲 |
|---|---|
| 原神 | [HoYoLAB](https://www.hoyolab.com/home) gids=2。告知とニュース各50件。正式リリース記事に加え、個別イベントと祈願を確認 |
| 崩壊：スターレイル | HoYoLAB gids=6。更新記事、イベント跳躍、個別イベント |
| ゼンレスゾーンゼロ | HoYoLAB gids=8。アップデート詳細、期間限定チャンネル、イベント詳細 |
| 崩壊：ネクサスアニマ | HoYoLAB gids=9。調査時はテスト案内等で対象記事なし |
| プチプラネット | HoYoLAB gids=10。イベント説明、トラベルパスなど |
| アークナイツ：エンドフィールド | [お知らせ](https://endfield.gryphline.com/ja-jp/news) 初期表示の埋め込みデータから cid を取得。数字の版がない場合は記事名のバージョン名を利用 |
| NTE | [ニュース](https://nte.perfectworld.com/jp/article/news/gamenews/index.html) 3ページ、お知らせとイベント各1ページ。中間メンテナンスにも開催情報あり |
| アズールプロミリア | [Atom](https://azurpromilia.jp/news/feed.xml) の全項目から記事本文へ。調査時は直近3件のみ |
| 白銀の城 | [ニュース](https://silverpalace.elementagames.com/ja-jp/news) の news_list と news_detail。先頭ページの限定演目・モノローグ等 |
| カオスゼロナイトメア | [STOVE](https://page.onstove.com/chaoszeronightmare/jp) 日本チャンネル11035の先頭200投稿。運営権限を一覧と詳細で照合。原文言語が韓国語の日本語告知も対象 |
| 無限大ANANTA | [公式ニュース](https://www.anantagame.com/jp/news/) 先頭ページ。調査時は試遊や映像などで対象記事なし |
| アストラエ・オラティオ | [公式ニュース](https://astraeoratio.plaync.com/ja-jp/news) の news_ja、notice_ja、event_ja 各18件まで。管理者記事のみ。CBT のイベントも含む |
| ファレイドリア | [ネクソンのお知らせ](https://jp.nexon.com/news/) 先頭ページで作品名のある見出しに限定。[公式発表例](https://jp.nexon.com/news/135974)。専用の更新一覧は未確認。調査時は対象なし |

HoYoLAB は x-rpc-language を ja-jp にして getNewsList の type=1 を50件まで取得し、原神のみ type=3 も読む。一覧の本文は省略されるため getPostFull で詳細を取得する。本文が言語コードのみなら structured_content の文字列をつなぐ。

## 保存と検証

既存の Cloudflare アカウントとトークンを利用する。[同期処理](gazer/release_sync.py) が初回書き込み時に data-gazer-official に専用テーブルとビューを作る。動画の削除処理や Pages、Worker からは独立。ローカル確認は Python 3.12 の標準ライブラリで実行できる。

~~~sh
python -m unittest test_releases
python -m gazer.release_sync --game endfield
python -m gazer.release_sync
~~~

書き込み時だけ --write と CLOUDFLARE_ACCOUNT_ID、CLOUDFLARE_API_TOKEN が必要。ログの index は一覧候補数、articles は解析成功記事数、contents は記事内のコンテンツ候補数、review は要確認記事数。通信や形式のエラー時は成功した記事だけ反映して終了コードを失敗にする。

- release_articles は game と公式 URL が主キー。同じ記事は最新の解析結果で更新し、同一内容なら書き換えない。一覧から消えても記録は保持する。過去の全件取得や改訂履歴の保存は行わない。
- payload は記事タイトル、公開日時または日付、種別（patch / maintenance / event）、明記された版と版の期間、概要、章の抜粋、contents、needs_review を含む JSON。概要は本文の抜粋または見出し。全文や画像は保存しない。
- release_contents は各記事の候補を展開するビュー。同一イベントが更新記事と個別記事の両方に載ることがある。開始と終了は明示された年月日・時刻・対応する時間帯が揃った側だけ ISO 8601 にする。年省略、サーバー時間、更新直後、恒常、24時以降などは期間原文と分割できた両端の表記を残す。版の長さやサーバー時差は推測しない。
- needs_review は両端が確定しない候補、またはそのような候補を含む記事と候補ゼロの記事に付く。自動分類や名称が正しいことは保証しない。

~~~sql
SELECT game, version, name, category, series, overview, period, starts_at, ends_at, url
FROM release_contents WHERE game='endfield' ORDER BY published DESC;

SELECT game, json_extract(payload,'$.title') AS title, url
FROM release_articles WHERE json_extract(payload,'$.needs_review')=1;
~~~

## 静的解析の限界

調査時に13タイトルの一覧から146記事を選び、SQLite で352候補を確認した。うち284候補に期間原文があり、46候補で両端を時差付きに変換できた。ユニークな開催数や正解率ではない。見出しがない文章や表、画像だけの祈願日程、公式 X 限定の告知は取りこぼし得る。短い一覧は長期停止や投稿集中にも弱い。

まずは[抽出規則](gazer/releases.py)で継続する。次段階で要確認分を抽出し、画像にしかない日付には OCR、自由文の対応付けには AI を別ジョブで試す余地がある。出典と根拠箇所を残して人手確認し、訂正率や費用を測ってから自動反映を判断する。そもそも年・時差・終了条件が未発表なら AI でも確定しない。今回の処理では AI や X API に送信しない。
