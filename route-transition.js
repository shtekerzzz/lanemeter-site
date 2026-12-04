// Each route renders its own loading state. Ready controls stay interactive during navigation.
export function createRouteTransition({view, title, status}) {
  return function openRoute(label, render, {focus = false} = {}) {
    title.textContent = label;
    status.textContent = 'Открываем «' + label + '»';
    render();
    if (focus && !document.querySelector('dialog[open]')) view.focus({preventScroll: true});
    status.textContent = '';
  };
}
