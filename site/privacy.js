// Restore only routes belonging to this notice, including filters and detail links.
const back = document.getElementById('back')
const state = location.hash.slice(1)
const match = /^(latest|official|guides|all|media|versions)([?#].*)?$/.exec(state)
if (match && back.dataset.pages.split(' ').includes(match[1])) {
  back.href = new URL('../' + match[1] + '/' + (match[2] || ''), back.href).href
}
