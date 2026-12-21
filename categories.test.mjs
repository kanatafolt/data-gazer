import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

// Exercise the Pages matcher with the same rules deployed to D1.
const rules = JSON.parse(execFileSync('python', ['-c', `
import json
from gazer.categories import category_rules
from shared.games import GAMES
print(json.dumps({g:category_rules(g) for g in GAMES}))
`]))
const compile = runInNewContext(readFileSync('site/reel-shelf/editor.js','utf8')+'\ncompileRules', {
  window:{addEventListener(){}},
  normalize:s=>s.normalize('NFKC').toLowerCase().trim()
})

test('guide titles prioritize content, respect aliases and split combined equipment guides', () => {
  for (const [game,title,category] of [
    ['genshin','Ver7.2 幽境の激戦 おすすめ編成','幽境の激戦'],
    ['genshin','聖遺物切り替えのアプデ情報','アップデート・予告番組'],
    ['genshin','新聖遺物の厳選','聖遺物・厳選'],
    ['genshin','夜蘭の武器・聖遺物ガイド','装備・ビルド総合'],
    ['star-rail','裏庭でホタルの編成を試す','混沌の記憶（裏庭）'],
    ['star-rail','マネウォ攻略','マネーウォーズ'],
    ['star-rail','遺物と光円錐','装備・ビルド総合'],
    ['star-rail','今日は雑談','その他'],
    ['zenless-zone-zero','激変ノード 式興防衛線','式輿防衛戦（激変）'],
    ['zenless-zone-zero','評価が激変','その他'],
    ['endfield','戦争の残響 ティフォロス単騎','戦争残響'],
    ['endfield','武陵工場の装備部品図面','工業・工場図面'],
    ['nte','バトルバンケット 高難易度イベント','バトルバンケット'],
    ['chaos-zero-nightmare','大亀裂の先発隊おすすめデッキ','大亀裂'],
    ['nexus-anima','ＰｖＰで最高ランク','闘技場・PvP']
  ]) {
    const match = compile(rules[game],{lists:[]},false)
    assert.equal(match({title})[0],category,title)
  }
})

test('custom terms and disabled rules affect the existing category preview', () => {
  const match = compile(rules.genshin,{
    lists:[['深境螺旋',null],['custom','テスト']],
    conditions:{custom:{terms:['螺旋']},'装備・ビルド総合':{terms:[],builtin:false}}
  },false)
  assert.equal(match({title:'螺旋'})[0],'custom')
  assert.equal(match({title:'武器と聖遺物'})[0],'聖遺物・厳選')
})
