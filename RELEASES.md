# 公式リリースの収集

[Sync official releases](.github/workflows/releases.yml) は main で毎時37分に実行予定。動画の毎時17分とずらしている。GitHub 側の混雑で遅延やスキップが起こる場合がある。約6週間ごとの更新に加えて、期間中に追加される後半のガチャなどの新着記事を拾う。手動実行は既定で書き込みなし。game に [ゲームID](shared/games.json) を指定すると1本だけ確認できる。

定期・手動ともに、公式一覧を取得し、ゲームごとに未登録の URL だけを収集する。取得済みの記事は見出しや公開日時の変更、削除、画像の差し替えを追跡せず、再分類もしない。最初の画像取得に失敗しても次回以降の再確認は行わない。書き込みなしの手動実行は一覧への接続と件数のみを確認する。

13タイトルの一覧取得は通常1回21リクエスト。新着時は必要に応じて NTE と無限大ANANTA の新着記事ごとの本文取得、アズールプロミリアの一括取得が加わる。YouTube Data API は使用しない。Cloudflare API は通常、DB一覧、テーブル確認2回、各ゲームの読み取りで計16リクエストに加え、新着の保存や上限到達後の重複確認に使用する。[上限](https://developers.cloudflare.com/fundamentals/api/reference/limits/) は他の処理と共有する。

## 取得先

[取得コード](gazer/release_sources.py) は公式ページが使う日本語の一覧を直接読む。調査時にフィードを確認できたのはアズールプロミリアの Atom。その他は公式サイト上で RSS / Atom の案内を確認できず、HTML またはサイト内部の公開 API を採用した。仕様変更に注意。公式記事の一覧には検索結果や第三者のニュース記事を掲載しない。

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

[記事一覧](https://kanatafolt.github.io/data-gazer/release-shelf/all/) ・ [バージョン更新](https://kanatafolt.github.io/data-gazer/release-shelf/all/?kind=patch) ・ [バージョン情報](https://kanatafolt.github.io/data-gazer/release-shelf/versions/)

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

## バージョン情報

[履歴](shared/versions.json) は正式サービス開始からの主要バージョンを対象に、ゲームID、更新日（日本時間）、番号、名称を記録する。公式パッチノートのURLと概要は任意。記事一覧の保持件数から外れても履歴は残る。カレンダーと履歴のリンク先には公式の記事と動画だけを使う。

### 更新週の照合資料

2026年12月24日時点の履歴は次の資料を公式告知と照合した。攻略サイトは履歴を補うための参照先で、定期収集の対象には含めない。

- [原神 時系列データ](https://wikiwiki.jp/genshinwiki/時系列データ) の Luna I〜VIII は 6.0〜6.7 に対応する。
- [崩壊：スターレイル アップデート履歴](https://wikiwiki.jp/star-rail/アップデート履歴)
- [ゼンレスゾーンゼロ アップデート履歴](https://wikiwiki.jp/zenless/アップデート履歴)
- エンドフィールドは [Game8 更新情報](https://game8.jp/arknights-endfield/759280)、[Game8 の履歴](https://game8.jp/arknights-endfield/779446)、[Prydwen](https://www.prydwen.gg/arknights-endfield/banners/) を参照。番号のない告知は名称で照合する。1.4 と 1.5 は実装キャラクターと公式EP公開時期から週を推定したため、weekOnly を付け、日付は週の判定だけに使う。
- [NTE GameWith](https://gamewith.jp/nte/560488)

### 番組と更新の表示

Worker の /programs.json は Reel Shelf と同じ有効期間内の動画とライブから番組候補を読み出す。YouTube API の追加呼び出しや動画情報の別保存は行わない。[照合処理](shared/weeks.mjs) でタイトル、番号、名称、更新週との距離を確認し、切り抜きや直前放送は除外する。実際のライブ開始、配信予定、動画公開の順に日本時間の週を求める。配信障害による再公開が確認できた場合は元の放送週から再公開版にリンクする。

週は月曜から日曜まで。収集記事から新しいバージョンを検出した時点では公開週を仮採用し、履歴に登録した更新日を優先する。最新の更新週から6週間隔で3回先まで予想する。予告番組の未発表分は更新の2週間前とし、過去の更新に対して予想を補わない。左右ボタンで前月・翌月の1日を含む週へ移動する。

番号は1系では1.6、2系以降では各系の .8 まで順に予想する。続く回は同じ系のもう1回と次の系の .0 を「/」で併記し、その先も両候補を進める。公式の番号が判明したらそこから再計算する。

## 公式X

[対象の13アカウントと分類語](shared/x.json) は日本向け公式サイトと公式チャンネルの概要欄をもとに設定。アカウント変更の確認には手動の Check official X profile links を利用できる。直近の通常動画各6件までを YouTube Data API で照合する。13タイトルで最大2回の videos.list が必要。結果は候補で、自動で登録先を変更しない。

[Sync official X](.github/workflows/x.yml) は毎時52分に実行予定。無料の標準処理では、[リンク探索](gazer/x_discovery.py) が AUTOMATON、電ファミニコゲーマー、インサイド、4Gamer の公開RSSでゲーム名を含む新着を調べ、リンクされた公式投稿の候補だけを拾う。発見元の記事や見出しは掲載・保存しない。[手動で補えるリンク一覧](shared/x_links.json) に追加されたURLも同じ処理に通す。Xの [oEmbed](https://publish.twitter.com/) が返した投稿IDと投稿者を照合した後、投稿の内容を分類する。外部のページからリンクされない投稿はこの方法では自動収集できない。

記念イラストは画像付きの誕生日・壁紙・描き下ろしなどを対象とする。イラスト募集や抽選のみの告知を除外する。無料の取得ではメディアリンクから画像の有無を推定するため動画や引用との取り違えもあり得る。D1 の x_posts はゲームごとに直近100件の投稿ID・ゲーム・カテゴリだけを保存し、本文や画像は X の埋め込みから表示する。x_discovery には取得済みの探索元URLのハッシュと手動追加のIDを最大1000件残す。削除や非公開化で表示できなくなった投稿のIDは自動削除されない。削除依頼の際は x_posts から該当IDを削除し、手動リンクも除去する。

### 任意のX API直接検索

[従量課金](https://docs.x.com/x-api/getting-started/pricing) のため初期状態は無効。直接検索を使う場合は X Developer Console で利用上限を設定し、GitHub Actions の Secret に `X_BEARER_TOKEN`、Variable に `X_SYNC_ENABLED=true` を設定する。Variable を削除すれば無料の探索だけに戻る。

[直接検索](gazer/x_sync.py) は13アカウントを1クエリにまとめ、返信・リポストを除き、画像付きまたは告知キーワードに一致する投稿を1実行最大100件取得する。初回は過去24時間、次回からは since_id 以降。長期停止後は6日分まで。100件を超えた場合は古い候補が漏れる。料金は選別前の読み取り件数に応じて発生し、投稿以外に投稿者などの取得も課金対象になり得る。サイト上の更新ボタンは D1 を再読込するだけで、直接検索を呼び出さない。
