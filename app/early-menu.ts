/**
 * Mobile opening/closing is the native details/summary control, even before
 * scripts load. This small delegated handler adds dismissal only; it never
 * competes with the native toggle, and never locks the page's scroll.
 */
export const EARLY_MENU_SCRIPT = `(function(){
  if (window.__dpMenu) return;
  window.__dpMenu = true;
  function closeMenus(restoreFocus) {
    document.querySelectorAll(".dp-mobile-menu[open]").forEach(function(menu) {
      menu.removeAttribute("open");
      if (restoreFocus) {
        var summary = menu.querySelector("summary");
        if (summary) summary.focus({preventScroll: true});
      }
    });
  }
  document.addEventListener("click", function(event) {
    var target = event.target;
    if (!target || !target.closest) return;
    // Never intercept summary's native click. Links and outside clicks dismiss.
    var menu = target.closest(".dp-mobile-menu");
    if (!menu || target.closest(".dp-nav-mobile a")) closeMenus(false);
  });
  document.addEventListener("keydown", function(event) {
    if (event.key === "Escape" && document.querySelector(".dp-mobile-menu[open]")) {
      event.preventDefault();
      closeMenus(true);
    }
  });
  var desktop = window.matchMedia("(min-width: 1181px)");
  function resized(event) { if (event.matches) closeMenus(false); }
  if (desktop.addEventListener) desktop.addEventListener("change", resized);
  else if (desktop.addListener) desktop.addListener(resized);
  window.addEventListener("pagehide", function() { closeMenus(false); });
  window.addEventListener("pageshow", function(event) { if (event.persisted) closeMenus(false); });
})();`;
