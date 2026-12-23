# 公式リリースの収集

[Sync official releases](.github/workflows/releases.yml) は main で毎時37分に実行予定。動画の毎時17分とずらしている。GitHub 側の混雑で遅延やスキップが起こる場合がある。約6週間ごとの更新に加えて、期間中に追加される後半のガチャなどの新着記事を拾う。手動実行は既定で書き込みなし。game に [ゲームID](shared/games.json) を指定すると1本だけ確認できる。

定期・手動ともに、公式一覧を取得し、ゲームごとに未登録の URL だけを収集する。取得済みの記事は見出しや公開日時の変更、削除、画像の差し替えを追跡せず、再分類もしない。最初の画像取得に失敗しても次回以降の再確認は行わない。書き込みなしの手動実行は一覧への接続と件数のみを確認する。

13タイトルの一覧取得は通常1回21リクエスト。新着時は必要に応じて NTE と無限大ANANTA の新着記事ごとの本文取得、アズールプロミリアの一括取得が加わる。YouTube Data API は使用しない。Cloudflare API は通常、DB一覧、テーブル確認2回、各ゲームの読み取りで計16リクエストに加え、新着の保存や上限到達後の重複確認に使用する。[上限](https://developers.cloudflare.com/fundamentals/api/reference/limits/) は他の処理と共有する。

## 取得先

[取得コード](gazer/release_sources.py) は公式ページが使う日本語の一覧を直接読む。調査時にフィードを確認できたのはアズールプロミリアの Atom。その他は公式サイト上で RSS / Atom の案内を確認できず、HTML またはサイト内部の公開 API を採用した。仕様変更に注意。検索結果や第三者のニュース記事は収集しない。

| ゲーム | 公式の取得先と対象範囲 |
|---|---|
| 原神 | [HoYoLAB](https://www.hoyolab.com/home) gids=2。告知とニュース各50件。正式リリース記事に加え、個別イベントと祈願を確認 |
| 崩壊：スターレイル | HoYoLAB gids=6。更新記事、イベント跳躍、個別イベント |
| ゼンレスゾーンゼロ | HoYoLAB gids=8。アップデート詳細、期間限定チャンネル、イベント詳細 |
| 崩壊：ネクサスアニマ | HoYoLAB gids=9。調査時はテスト案内等 |
| プチプラネット | HoYoLAB gids=10。イベント説明、トラベルパスなど |
| アークナイツ：エンドフィールド | [お知らせ](https://endfield.gryphline.com/ja-jp/news) 初期表示の埋め込みデータから cid を取得。数字の版がない場合は記事名のバージョン名を利用 |
| NTE | [ニュース](https://nte.perfectworld.com/jp/article/news/gamenews/index.html) 3ページ、お知らせとイベント各1ページ。中間メンテナンスにも開催情報あり |
| アズールプロミリア | [Atom](https://azurpromilia.jp/news/feed.xml) の全項目。調査時は直近3件のみ |
| 白銀の城 | [ニュース](https://silverpalace.elementagames.com/ja-jp/news) の news_list。先頭ページの限定演目・モノローグ等 |
| カオスゼロナイトメア | [STOVE](https://page.onstove.com/chaoszeronightmare/jp) 日本チャンネル11035の先頭200投稿。運営権限を一覧で照合。原文言語が韓国語の日本語告知も対象 |
| 無限大ANANTA | [公式ニュース](https://www.anantagame.com/jp/news/) 先頭ページ。調査時は試遊や映像など |
| アストラエ・オラティオ | [公式ニュース](https://astraeoratio.plaync.com/ja-jp/news) の news_ja、notice_ja、event_ja 各18件まで。管理者記事のみ。CBT のイベントも含む |
| ファレイドリア | [ネクソンのお知らせ](https://jp.nexon.com/news/) 先頭ページで作品名のある見出しに限定。[公式発表例](https://jp.nexon.com/news/135974)。専用の更新一覧は未確認。調査時は対象なし |

## Release Shelf

[記事一覧](https://kanatafolt.github.io/data-gazer/release-shelf/all/) ・ [バージョン更新](https://kanatafolt.github.io/data-gazer/release-shelf/all/?kind=patch) ・ [スケジュール](https://kanatafolt.github.io/data-gazer/release-shelf/schedule/)

[分類規則](gazer/releases.py) は日本語の見出しだけを使う。更新まとめ、ガチャ、イベント、メンテナンス、その他の更新、お知らせの6区分。告知の文言次第で誤分類や見落としがあり、特に運営開始前のタイトルは更新まとめがない場合がある。時差付きの公開日時は日本時間に変換し、日付だけの情報はそのまま扱う。本文からの開催情報の抽出、開催期間の推定、AI、X API は利用しない。

画像は配信元の URL から直接表示する。アズールプロミリアは公式サイトのニュース API の本文、NTE と無限大ANANTA は各記事の本文から最初の画像 URL を取得する。NTE と無限大ANANTA で本文に画像がない場合は公式の共通画像を使う。本文や画像本体は保存しない。画像のない記事や画像取得失敗時はタイトル名のカードを表示する。原文リンクは新しいタブで開く。

## 保存と運用

[記事収集](gazer/release_sync.py) は既存の data-gazer-official 内の独立テーブル release_shelves を初回書き込み時に作成する。ゲームごとに1行、items に記事URL、見出し、公開日、画像URL、カテゴリを JSON 配列で保存し、checked_at に最終保存日時を記録する。新着がない場合は既存行を書き換えない。公開日の新しい順に各300件まで保持し、上限を超えて外れた記事は再登録防止用に release_retired にゲームIDと URL だけを残す。短い一覧は投稿集中時や長期停止時に取りこぼしがあり得る。取得エラー時はそのゲームの旧データを維持し、他ゲームは反映してジョブを失敗にする。

Worker で追加した読み取り専用の /releases.json は記事の専用テーブルを読み、Reel Shelf と共通のゲームアイコンと表示順を公開中のチャンネルから参照する。チャンネルがなくても記事は表示できる。HoYoLAB へのリンクには表示時に lang=ja-jp を指定する。ローカルでの確認には Python 3.12 を使用する。

~~~sh
python -m unittest test_releases
python -m gazer.release_sync --game endfield
python -m gazer.release_sync
~~~

保存時のみ --write と CLOUDFLARE_ACCOUNT_ID、CLOUDFLARE_API_TOKEN が必要。手動実行で保存するには dry_run をオフにする。

## 復旧

[導入直前のタグ](https://github.com/kanatafolt/data-gazer/tree/checkpoint/pre-release-shelf-cfdf017) を参照。停止のみの場合は Sync official releases を無効化する。導入を取り消す場合は PR #1 のマージコミットを main 上で git revert -m 1 し、通常のデプロイで Pages と Worker を戻す。以降の変更は保持する。専用テーブルは旧版から参照されず、動画テーブルを巻き戻す必要はない。

## 公開スケジュール

[ChatGPT 向けの抽出手順](docs/schedule-import.md) と [JSON Schema](docs/schedule-import.schema.json) はリポジトリ内の資料。Pages には含めない。記事収集から予定を自動登録する処理はない。

予定とクリア状況は D1 の schedules に保存する。GET /schedules.json は全員に公開し、PUT は Reel Shelf と共通の編集キーまたは有効なセッションで認証する。更新時の版が一致しなければ書き込まない。shared/schedule-initial.json は初回のみ使用する。以降の追加・変更・削除は管理画面で行う。

まとめ・期間表・管理表は未クリアが初期表示。日本時間で月曜始まり。今週には今日を含む。期間表の第1週は1日を含む週。スターレイルのみアカウントを区別する。プレイ可能な一覧は開始・終了日を含み、片方だけ指定したときはその境界だけを使う。日付なしは恒常・長期を掲載し、予想と予告番組は除く。

公開データはページを開いたとき、タブ復帰時、表示中は1分ごと、および更新ボタンで確認する。編集ダイアログを開いている間は自動更新を停止する。旧版のブラウザ内データは確認画面から任意で取り込める。旧形式の cleared 省略時は false。クリア状況以外が同じ項目を再登録しても、既存の記録は変えない。

管理表の変更は「まとめて保存」までメモリ内に保持する。検索・絞り込み中に隠れた行、削除予定の行、管理表から取り込んだ JSON の行も一括保存の対象。行の追加日は保存時に自動設定する。編集中は自動更新を止め、ページ離脱時はブラウザの警告を使用する。保存時は D1 のトランザクションで版の照合と追加・変更・削除をまとめて実行する。
