/*
 * Keeps every menu inside the window. Upstream's menus (Tippy, on Popper) open
 * below their button, or above it when there is no room below. With room in
 * neither direction they stay below and the window cuts off their last items
 * (usebruno/bruno#8117). Only in that case, this moves the menu up or down
 * until all of it shows, and beside its button, so that a second click on the
 * button does not land on a menu item. Any other menu stays where upstream
 * puts it. A menu taller than the window already scrolls (Dropdown's max-height).
 */
(function () {
  const PADDING = 4;

  // A Popper modifier, so it runs on every reposition: opening, scrolling,
  // resizing the window, a menu whose items change.
  const fitWindow = {
    name: 'bwFitWindow',
    enabled: true,
    phase: 'main',
    requires: ['popperOffsets', 'flip', 'preventOverflow'],
    fn: ({ state }) => {
      if (!/^(top|bottom)/.test(state.placement)) return; // sideways menus already slide along the window's edge
      const offsets = state.modifiersData.popperOffsets;
      const { reference, popper } = state.rects;
      const button = state.elements.reference.getBoundingClientRect();
      const { clientWidth, clientHeight } = document.documentElement;
      // Popper's coordinates may be relative to a container; these convert them to the window's.
      const dx = button.left - reference.x;
      const dy = button.top - reference.y;

      const top = offsets.y + dy;
      if (top >= 0 && top + popper.height <= clientHeight) return;
      // A button scrolled out of the window takes its menu along, as upstream has it.
      if (button.bottom < 0 || button.top > clientHeight) return;

      offsets.y = Math.max(PADDING, Math.min(top, clientHeight - PADDING - popper.height)) - dy;
      if (button.right + PADDING + popper.width <= clientWidth) offsets.x = button.right + PADDING - dx;
      else if (button.left - PADDING - popper.width >= 0) offsets.x = button.left - PADDING - popper.width - dx;
    }
  };

  const install = (root) => {
    const tippy = root._tippy;
    if (!tippy) return;
    const options = tippy.props.popperOptions || {};
    const modifiers = options.modifiers || [];
    if (modifiers.includes(fitWindow)) return;
    // @tippyjs/react keeps an instance's modifiers when it renders again.
    tippy.setProps({ popperOptions: { ...options, modifiers: [...modifiers, fitWindow] } });
  };

  // Tippy adds a menu's root element to the page each time the menu opens. The
  // observer runs before the next paint, so the menu never shows in the wrong place.
  new MutationObserver((records) => {
    for (const r of records) {
      for (const n of r.addedNodes) {
        if (n.nodeType === 1 && n.hasAttribute('data-tippy-root')) install(n);
      }
    }
  }).observe(document.documentElement, { childList: true, subtree: true });
})();
