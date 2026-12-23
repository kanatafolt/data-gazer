const colors = ['#476fc4','#7655b2','#ce505b','#97701b','#317886','#4481ae',
                '#596582','#21836f','#a94866','#af5188','#5652be']
function element(tag, text, className) {
  const node = document.createElement(tag)
  if (text) node.textContent = text
  if (className) node.className = className
  return node
}

function link(row) {
  const a = element('a')
  const url = new URL(row.url)
  // The same HoYoLAB post ID serves different translations by browser locale.
  if (url.hostname === 'www.hoyolab.com') url.searchParams.set('lang','ja-jp')
  a.href = url.href
  a.rel = 'noopener noreferrer'
  a.target = '_blank'
  a.title = games[row.game] + ' ｜ ' + row.title
  a.dataset.kind = row.kind
  return a
}

function image(src) {
  const img = new Image()
  img.alt = ''
  img.loading = 'lazy'
  img.onerror = () => img.remove()
  img.src = src
  return img
}

function badge(c) {
  const node = element('span',games[c.game].split('：').at(-1).slice(0,2),'badge')
  node.style.backgroundColor = c.color
  node.setAttribute('aria-hidden','true')
  if (c.icon) node.append(image(c.icon))
  return node
}
