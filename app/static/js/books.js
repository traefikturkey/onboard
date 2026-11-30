(() => {
  const catalog = document.querySelector('.books-catalog');
  if (!catalog) return;

  catalog.addEventListener('error', event => {
    if (event.target.matches('.book-cover-image')) event.target.hidden = true;
  }, true);
  // Cached failures can finish before the listener is attached.
  for (const image of catalog.querySelectorAll('.book-cover-image')) {
    if (image.complete && !image.naturalWidth) image.hidden = true;
  }

  const filters = catalog.querySelector('.books-filters');
  if (!filters) return;

  const search = filters.querySelector('#books-search');
  const folder = filters.querySelector('#books-folder');
  const clear = filters.querySelector('#books-clear');
  const removeAuthor = filters.querySelector('#books-remove-author');
  const status = filters.querySelector('#books-result-count');
  const empty = catalog.querySelector('#books-no-results');
  const dismissPreview = initHoverPreview(catalog);
  const normalize = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const entries = Array.from(catalog.querySelectorAll('.book-tile'), tile => {
    const topics = JSON.parse(tile.dataset.topics);
    return {
      tile,
      folder: tile.dataset.folder,
      search: normalize(tile.dataset.search),
      topics: new Set(topics.length ? topics : ['']),
      authors: new Set(JSON.parse(tile.dataset.authors)),
    };
  });
  const topics = new Map(Array.from(filters.querySelectorAll('[data-topic]'), button => [button.dataset.topic, button]));
  const selected = new Set();
  let author;

  function update() {
    const terms = normalize(search.value).trim().split(/\s+/).filter(Boolean);
    const selectedTopics = [...selected];
    const available = new Set();
    let total = 0;
    for (const entry of entries) {
      const matches = (!folder.value || entry.folder === folder.value) &&
        (!author || entry.authors.has(author.value)) &&
        terms.every(term => entry.search.includes(term)) &&
        selectedTopics.every(topic => entry.topics.has(topic));
      entry.tile.hidden = !matches;
      if (!matches) continue;
      total += 1;
      for (const topic of entry.topics) available.add(topic);
    }

    for (const [key, button] of topics) {
      const pressed = selected.has(key);
      button.setAttribute('aria-pressed', String(pressed));
      button.disabled = !pressed && !available.has(key);
    }
    status.textContent = `${total} ${total === 1 ? 'book' : 'books'}`;
    empty.hidden = total !== 0;
    folder.classList.toggle('is-filtered', Boolean(folder.value));
    clear.hidden = !author && !folder.value && !selected.size && !terms.length;
    removeAuthor.hidden = !author;
    if (author) {
      const label = `Author: ${author.label}`;
      removeAuthor.firstElementChild.textContent = label;
      removeAuthor.title = label;
      removeAuthor.setAttribute('aria-label', `Remove filter: ${label}`);
    }
  }

  function resetFilters() {
    search.value = '';
    folder.value = '';
    selected.clear();
    author = undefined;
  }

  function applyFilters() {
    dismissPreview();
    update();
  }

  search.addEventListener('input', applyFilters);
  folder.addEventListener('change', applyFilters);
  for (const [key, button] of topics) {
    button.addEventListener('click', () => {
      if (selected.has(key)) selected.delete(key);
      else selected.add(key);
      applyFilters();
      if (button.disabled) search.focus();
    });
  }
  clear.addEventListener('click', () => {
    resetFilters();
    applyFilters();
    search.focus();
  });
  removeAuthor.addEventListener('click', () => {
    author = undefined;
    applyFilters();
    search.focus();
  });
  catalog.addEventListener('click', event => {
    const button = event.target.closest('[data-book-filter]');
    if (!button) return;
    resetFilters();
    const { bookFilter: kind, value } = button.dataset;
    if (kind === 'author') author = { value, label: button.textContent.trim() };
    if (kind === 'folder') folder.value = value;
    if (kind === 'topic') selected.add(value);
    applyFilters();
    (kind === 'author' ? removeAuthor : kind === 'folder' ? folder : topics.get(value) || search).focus();
  });

  update();
  filters.hidden = false;

  function initHoverPreview(root) {
    if (!HTMLElement.prototype.showPopover) return () => {};
    const desktop = matchMedia('(hover: hover) and (pointer: fine)');
    const margin = 8;
    let active;
    let openTimer;
    let closeTimer;
    let warmUntil = 0;
    let pointerPosition;
    let dismissedPosition;

    const positionOf = event => `${event.clientX},${event.clientY}`;
    root.addEventListener('pointermove', event => {
      pointerPosition = positionOf(event);
    });

    function hide() {
      active?.hidePopover();
      active = undefined;
    }

    function dismiss() {
      clearTimeout(openTimer);
      clearTimeout(closeTimer);
      warmUntil = 0;
      // Filtering can put another cover under a stationary pointer.
      dismissedPosition = pointerPosition;
      hide();
    }

    function show(link, preview) {
      if (active === preview || link.closest('[hidden]')) return;
      hide();
      const anchor = link.getBoundingClientRect();
      const { clientWidth, clientHeight } = document.documentElement;
      preview.style.removeProperty('--book-preview-space');
      preview.showPopover();
      const width = preview.offsetWidth;
      let left = anchor.right;
      let top = anchor.top;
      if (left + width + margin > clientWidth) {
        left = anchor.left - width;
        if (left < margin) {
          // In a narrow desktop window, keep the panel next to the link vertically.
          left = Math.max(margin, Math.min(anchor.left, clientWidth - width - margin));
          const below = clientHeight - anchor.bottom - margin;
          const above = anchor.top - margin;
          const openBelow = below >= above;
          preview.style.setProperty('--book-preview-space', `${Math.max(0, below, above)}px`);
          top = openBelow ? anchor.bottom : anchor.top - preview.offsetHeight;
        }
      }
      preview.style.left = `${left}px`;
      preview.style.top = `${Math.max(margin, Math.min(top, clientHeight - preview.offsetHeight - margin))}px`;
      active = preview;
    }

    function leave(link, preview) {
      clearTimeout(openTimer);
      if (active !== preview || preview.matches(':hover, :focus-within') ||
          link.matches(':focus-visible')) return;
      warmUntil = performance.now() + 300;
      clearTimeout(closeTimer);
      closeTimer = setTimeout(hide, 180);
    }

    for (const link of root.querySelectorAll('.book-link')) {
      const tile = link.closest('.book-tile');
      const preview = tile.querySelector('.book-details');
      link.addEventListener('pointerenter', event => {
        if (!desktop.matches || !['mouse', 'pen'].includes(event.pointerType) ||
            positionOf(event) === dismissedPosition) return;
        dismissedPosition = undefined;
        clearTimeout(openTimer);
        clearTimeout(closeTimer);
        openTimer = setTimeout(() => {
          if (link.matches(':hover')) show(link, preview);
        }, performance.now() < warmUntil ? 0 : 300);
      });
      link.addEventListener('pointerleave', () => leave(link, preview));
      link.addEventListener('focus', () => {
        if (link.matches(':focus-visible')) {
          clearTimeout(closeTimer);
          show(link, preview);
        }
      });
      preview.addEventListener('pointerenter', () => clearTimeout(closeTimer));
      preview.addEventListener('pointerleave', () => leave(link, preview));
      tile.addEventListener('focusout', event => {
        if (active === preview && !tile.contains(event.relatedTarget)) dismiss();
      });
    }
    document.addEventListener('pointerdown', event => {
      if (!active?.contains(event.target)) dismiss();
    }, true);
    document.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return;
      if (active?.contains(document.activeElement)) {
        active.closest('.book-tile').querySelector('.book-link').focus();
      }
      dismiss();
    });
    document.addEventListener('visibilitychange', dismiss);
    window.addEventListener('scroll', event => {
      if (event.target !== active) dismiss();
    }, { capture: true, passive: true });
    window.addEventListener('resize', dismiss);
    window.addEventListener('blur', dismiss);
    desktop.addEventListener('change', dismiss);
    return dismiss;
  }
})();
