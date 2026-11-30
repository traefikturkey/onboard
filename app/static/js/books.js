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

  const searchControl = filters.querySelector('.books-search-control');
  const search = filters.querySelector('#books-search');
  const toggle = filters.querySelector('#books-filter-toggle');
  const panel = filters.querySelector('#books-filter-panel');
  const filterCount = filters.querySelector('#books-filter-count');
  const folder = panel.querySelector('#books-folder');
  const clear = panel.querySelector('#books-clear');
  const removeFilter = filters.querySelector('#books-remove-filter');
  const status = filters.querySelector('#books-result-count');
  const empty = catalog.querySelector('#books-no-results');
  const nativePopover = typeof panel.showPopover === 'function';
  const panelIsOpen = () => nativePopover ? panel.matches(':popover-open') : !panel.hidden;
  const dismissPreview = initHoverPreview(catalog, panelIsOpen);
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
  const topics = Array.from(panel.querySelectorAll('[data-topic]'), input => ({
    input,
    key: input.dataset.topic,
    label: input.parentElement.querySelector('.books-topic-label').textContent,
    count: input.parentElement.querySelector('.books-topic-count'),
  }));
  const selected = new Set();
  let author;
  let primaryFilter;

  function setFallbackPanel(open) {
    panel.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    if (open) dismissPreview();
  }

  if (nativePopover) {
    panel.addEventListener('beforetoggle', event => {
      if (event.newState !== 'open') return;
      dismissPreview();
      if (!CSS.supports('top: anchor(bottom)')) {
        const { bottom, left } = searchControl.getBoundingClientRect();
        panel.style.top = `${bottom + 5}px`;
        panel.style.left = `${left}px`;
      }
    });
  } else {
    panel.removeAttribute('popover');
    setFallbackPanel(false);
    toggle.addEventListener('click', () => setFallbackPanel(panel.hidden));
  }

  function update() {
    const terms = normalize(search.value).trim().split(/\s+/).filter(Boolean);
    const selectedTopics = [...selected];
    const counts = new Map();
    let total = 0;
    for (const entry of entries) {
      const matches = (!folder.value || entry.folder === folder.value) &&
        (!author || entry.authors.has(author.value)) &&
        terms.every(term => entry.search.includes(term)) &&
        selectedTopics.every(topic => entry.topics.has(topic));
      entry.tile.hidden = !matches;
      if (!matches) continue;
      total += 1;
      // Adding a chip keeps only the current matches that also have its topic.
      for (const topic of entry.topics) counts.set(topic, (counts.get(topic) || 0) + 1);
    }

    for (const topic of topics) {
      const count = counts.get(topic.key) || 0;
      topic.input.checked = selected.has(topic.key);
      topic.input.disabled = !topic.input.checked && count === 0;
      topic.count.textContent = count;
    }
    status.textContent = `${total} ${total === 1 ? 'book' : 'books'}`;
    empty.hidden = total !== 0;

    const firstTopic = topics.find(topic => selected.has(topic.key));
    primaryFilter = author ? { kind: 'author', label: `Author: ${author.label}` } :
      folder.value ? { kind: 'folder', label: `Folder: ${folder.selectedOptions[0].textContent}` } :
      firstTopic ? { kind: 'topic', key: firstTopic.key, label: `Topic: ${firstTopic.label}` } :
      undefined;

    // Keep one removable filter on the row; the panel shows the full selection.
    const activeCount = Number(Boolean(author)) + Number(Boolean(folder.value)) + selected.size;
    filterCount.hidden = !activeCount;
    filterCount.textContent = activeCount;
    toggle.setAttribute('aria-label', activeCount ? `Filters, ${activeCount} active` : 'Filters');
    clear.hidden = !activeCount && !terms.length;
    removeFilter.hidden = !primaryFilter;
    if (primaryFilter) {
      const { label } = primaryFilter;
      removeFilter.firstElementChild.textContent = label;
      removeFilter.title = label;
      removeFilter.setAttribute('aria-label', `Remove filter: ${label}`);
    }
  }

  function resetFilters() {
    search.value = '';
    folder.value = '';
    selected.clear();
    author = undefined;
  }

  function clearFilters() {
    if (nativePopover) panel.hidePopover();
    else setFallbackPanel(false);
    resetFilters();
    update();
    search.focus();
  }

  search.addEventListener('input', () => {
    dismissPreview();
    update();
  });
  folder.addEventListener('change', update);
  for (const { input, key } of topics) {
    input.addEventListener('change', () => {
      if (input.checked) selected.add(key);
      else selected.delete(key);
      update();
    });
  }
  clear.addEventListener('click', clearFilters);
  removeFilter.addEventListener('click', () => {
    if (primaryFilter.kind === 'author') author = undefined;
    if (primaryFilter.kind === 'folder') folder.value = '';
    if (primaryFilter.kind === 'topic') selected.delete(primaryFilter.key);
    update();
    if (removeFilter.hidden) search.focus();
  });
  catalog.addEventListener('click', event => {
    const button = event.target.closest('[data-book-filter]');
    if (!button) return;
    dismissPreview();
    resetFilters();
    const { bookFilter: kind, value } = button.dataset;
    if (kind === 'author') author = { value, label: button.textContent.trim() };
    if (kind === 'folder') folder.value = value;
    if (kind === 'topic') selected.add(value);
    update();
    removeFilter.focus();
  });

  update();
  filters.hidden = false;

  function initHoverPreview(root, panelIsOpen) {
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
      if (panelIsOpen() || active === preview || link.closest('[hidden]')) return;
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
