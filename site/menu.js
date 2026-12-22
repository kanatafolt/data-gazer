(() => {
  const privacy = document.querySelector('a.privacy');
  function setReturnPage() {
    const page = location.pathname.replace(/index[.]html$/, '').split('/').filter(Boolean).at(-1);
    privacy.hash = page + location.search + location.hash;
  }
  setReturnPage();
  // Both shelves change filters via history.pushState without a page load.
  for (const event of ['focus', 'pointerdown', 'click', 'contextmenu']) {
    privacy.addEventListener(event, setReturnPage);
  }
  const menu = document.getElementById('site-menu');
  const trigger = document.getElementById('menu-open');
  for (const link of menu.querySelectorAll('.menu-pages a')) {
    if (location.pathname.startsWith(link.pathname)) link.setAttribute('aria-current', 'page');
  }
  trigger.addEventListener('click', () => {
    menu.showModal();
    trigger.setAttribute('aria-expanded', 'true');
  });
  document.getElementById('menu-close').addEventListener('click', () => menu.close());
  menu.addEventListener('click', event => {
    if (event.target === menu && event.clientX >= menu.getBoundingClientRect().right) menu.close();
    if (event.target.closest('a')) menu.close();
  });
  menu.addEventListener('close', () => trigger.setAttribute('aria-expanded', 'false'));
})();
