// Static copy: links and forms do nothing, except the designer tab.
(function () {
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[data-inert]');
    if (a) e.preventDefault();
  }, true);
  document.addEventListener('submit', function (e) { e.preventDefault(); }, true);

  // A shared design link (/dizainers/#d=...) is passed on to the designer.
  document.addEventListener('DOMContentLoaded', function () {
    var f = document.querySelector('.dz-frame');
    if (f && /^#d=/.test(location.hash)) {
      f.src = '../app/?back=1' + location.hash;
      history.replaceState(null, '', location.pathname);
    }
  });

  // Size the designer frame to the visible screen.
  function fit() {
    var f = document.querySelector('.dz-frame');
    if (f) f.style.height = Math.max(420, window.innerHeight - f.getBoundingClientRect().top - window.scrollY) + 'px';
  }
  window.addEventListener('resize', fit);
  window.addEventListener('load', fit);
  document.addEventListener('DOMContentLoaded', fit);
})();
