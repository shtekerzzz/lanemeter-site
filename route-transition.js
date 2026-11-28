const MINIMUM_REVEAL = 285;
const LOADER_LIMIT = 1450;
const BUSY_CONTENT = '[aria-busy="true"]';

export function createRouteTransition({stage, view, title, status}) {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let cancelCurrent = () => {};

  return function openRoute(label, render, {focus = false} = {}) {
    cancelCurrent();
    const initialFocus = document.activeElement;
    let active = true;
    let canReveal = reducedMotion.matches;
    let minimumTimer;
    let limitTimer;
    const observer = new MutationObserver(check);

    function cancel() {
      active = false;
      clearTimeout(minimumTimer);
      clearTimeout(limitTimer);
      observer.disconnect();
    }

    function reveal() {
      if (!active) return;
      cancel();
      stage.removeAttribute('data-route-loading');
      view.removeAttribute('aria-busy');
      view.inert = false;
      status.textContent = '';
      if (focus && !document.querySelector('dialog[open]')
        && [document.body, initialFocus].includes(document.activeElement)) view.focus({preventScroll: true});
    }

    function check() {
      if (canReveal && !view.querySelector(BUSY_CONTENT)) reveal();
    }

    cancelCurrent = cancel;
    title.textContent = label;
    status.textContent = 'Открываем «' + label + '»';
    stage.setAttribute('data-route-loading', '');
    view.inert = true;
    view.setAttribute('aria-busy', 'true');
    try {
      render();
    } catch (error) {
      reveal();
      throw error;
    }

    observer.observe(view, {childList: true, subtree: true, attributes: true, attributeFilter: ['aria-busy']});
    if (!canReveal) minimumTimer = setTimeout(() => { canReveal = true; check(); }, MINIMUM_REVEAL);
    limitTimer = setTimeout(reveal, LOADER_LIMIT);
    check();
  };
}
