(() => {
  'use strict';
  const fromDisk = location.protocol === 'file:';
  function isPlainPrimaryClick(event) {
    return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
  }
  function writeLocation(url, mode) {
    if (!fromDisk) history[mode](null, '', url);
    else if (mode === 'replaceState') location.replace(url.hash);
    else location.hash = url.hash;
  }
  document.querySelectorAll('[data-js-only]').forEach((element) => { element.hidden = false; });
  document.querySelector('[data-search-jump]').hash = 'article-search';
  const announce = (message) => { document.querySelector('#global-status').textContent = message; };
  function onPreference(media, listener) {
    if (media.addEventListener) media.addEventListener('change', listener);
    else media.addListener(listener);
  }

  const edition = document.querySelector('[data-edition]');
  let stopKnock;
  if (edition) {
    const choices = [...edition.querySelectorAll('[data-light-choice]')];
    const caption = edition.querySelector('[data-scene-caption]');
    const prints = [...edition.querySelectorAll('[data-print]')];
    const systemDark = window.matchMedia('(prefers-color-scheme: dark)');
    let pendingPrint;
    function lightFromUrl() {
      const light = new URL(location.href).searchParams.get('light');
      if (light === 'dawn' || light === 'night') return light;
      if (fromDisk && ['#night', '#dawn'].includes(location.hash)) return location.hash.slice(1);
      return systemDark.matches ? 'night' : 'dawn';
    }
    function standby(print, idle) {
      const media = idle ? 'all' : 'not all';
      for (const source of print.querySelectorAll('[data-standby]')) if (source.media !== media) source.media = media;
    }
    function ready(print) {
      const [sky, boat] = print.querySelectorAll('img');
      return sky.complete && boat.complete && sky.naturalWidth > 1 && sky.naturalWidth === boat.naturalWidth;
    }
    function show(light) {
      pendingPrint?.abort();
      if (edition.dataset.light !== light) stopKnock?.();
      for (const print of prints) {
        print.hidden = print.dataset.print !== light;
        standby(print,print.hidden);
      }
      edition.dataset.light = light;
      caption.textContent = light === 'night' ? '扉画《稿纸船夜航》' : '扉画《纸船见晨光》';
      choices.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.lightChoice === light)));
    }
    function changeLight(light) {
      pendingPrint?.abort();
      const current = prints.find((print) => print.dataset.print === edition.dataset.light);
      const next = prints.find((print) => print.dataset.print === light);
      if (!current || current === next || !ready(current)) { show(light); return; }
      pendingPrint = new AbortController();
      const options = {capture:true,signal:pendingPrint.signal};
      const finish = () => { if (ready(next)) show(light); };
      next.addEventListener('load',finish,options);
      next.addEventListener('error',() => show(light),options);
      standby(next,false);
      finish();
    }
    choices.forEach((button) => button.addEventListener('click', () => {
      const light = button.dataset.lightChoice;
      const url = new URL(location.href);
      if (url.searchParams.get('light') === light) return;
      url.searchParams.set('light', light);
      if (fromDisk) {
        if (['#night', '#dawn'].includes(url.hash)) url.hash = '';
        location.assign(url.href);
        return;
      }
      history.pushState(null, '', url);
      changeLight(light);
    }));
    window.addEventListener('popstate', () => changeLight(lightFromUrl()));
    onPreference(systemDark, () => changeLight(lightFromUrl()));
    if (fromDisk) window.addEventListener('hashchange', () => changeLight(lightFromUrl()));
    changeLight(lightFromUrl());
    edition.querySelector('[data-cover-controls]').hidden = false;
  }

  const greeting = document.querySelector('[data-greet]');
  if (greeting) {
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const replies = ['嘎，很高兴你游到这里。', '轻一点，月亮也坐在船上。', '这一页，给你留着。'];
    const reply = document.querySelector('[data-duck-reply]');
    const [nearWake, farWake] = document.querySelectorAll('[data-echo] g');
    const playing = new Set();
    function stop() {
      for (const animation of playing) animation.cancel();
      playing.clear();
    }
    stopKnock = stop;
    function play(layer, frames, timing) {
      const animation = layer.animate(frames, timing);
      playing.add(animation);
      animation.onfinish = () => playing.delete(animation);
    }
    function wake(stroke, delay, duration, peak, spread) {
      play(stroke, [
        { opacity: 0, transform: 'scale(.58,.65)' },
        { opacity: peak, offset: .22 },
        { opacity: 0, transform: spread }
      ], { delay, duration, easing: 'ease-out' });
    }
    function knock() {
      stop();
      const boat = edition.querySelector('[data-print]:not([hidden]) .boat-ink');
      if (motion.matches || document.hidden || ![boat,nearWake,farWake].every((layer) => typeof layer?.animate === 'function')) return;
      play(boat, [
        { transform: 'none', easing: 'ease-out' },
        { offset: .14, transform: 'translateY(2px) rotate(1.1deg)', easing: 'ease-in-out' },
        { offset: .42, transform: 'translateY(-3px) rotate(-.85deg)', easing: 'ease-in-out' },
        { offset: .72, transform: 'translateY(1px) rotate(.28deg)', easing: 'ease-in-out' },
        { transform: 'none' }
      ], 720);
      wake(nearWake, 35, 570, .72, 'scale(1.12,1.25)');
      wake(farWake, 150, 790, .42, 'scale(1.44,1.65)');
    }
    let greetings = 0;
    let timer;
    greeting.addEventListener('click', () => {
      clearTimeout(timer);
      reply.textContent = replies[greetings % replies.length];
      greetings += 1;
      timer = setTimeout(() => { reply.textContent = ''; }, 4800);
      knock();
    });
    onPreference(motion, () => { if (motion.matches) stop(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
    window.addEventListener('pagehide', stop);
  }

  // Clipboard writes can settle out of order; only the latest click owns the feedback.
  let latestCopyRequest = 0;
  async function copyText(text, report) {
    const requestId = ++latestCopyRequest;
    let copied = false;
    try { await navigator.clipboard.writeText(text); copied = true; } catch {}
    if (requestId === latestCopyRequest) report(copied);
  }

  const feedAddress = document.querySelector('[data-feed-address]');
  if (feedAddress) {
    document.querySelector('[data-copy-feed]').addEventListener('click', () => copyText(feedAddress.value, (copied) => {
      const status = document.querySelector('[data-copy-status]');
      if (copied) {
        status.textContent = '地址已复制，粘贴到 RSS 阅读器就好。';
      } else {
        feedAddress.focus();
        feedAddress.select();
        status.textContent = '未能自动复制。地址已选中，请长按或使用复制快捷键。';
      }
    }));
  }

  document.querySelectorAll('[data-copy-code]').forEach((button) => {
    const code = button.closest('.code-wrap').querySelector('code');
    button.addEventListener('click', () => copyText(code.textContent, (copied) => {
      if (copied) {
        button.querySelector('span').textContent = '已复制';
        announce('代码已复制。');
      } else {
        button.querySelector('span').textContent = '复制代码';
        code.closest('pre').focus({ preventScroll: true });
        const selection = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(code);
        selection.removeAllRanges();
        selection.addRange(range);
        announce('未能自动复制。代码已选中，请使用复制快捷键。');
      }
    }));
  });

  const sections = [...document.querySelectorAll('.article-body h2[id]')];
  if (sections.length && 'IntersectionObserver' in window) {
    const links = [...document.querySelectorAll('.desktop-toc li a,.mobile-toc li a')];
    const passed = new Set();
    let currentId;
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting || entry.boundingClientRect.top < 0) passed.add(entry.target.id);
        else passed.delete(entry.target.id);
      }
      const current = sections.filter((section) => passed.has(section.id)).at(-1)?.id;
      if (current === currentId) return;
      currentId = current;
      for (const link of links) {
        if (link.hash === `#${current}`) link.setAttribute('aria-current', 'location');
        else link.removeAttribute('aria-current');
      }
    }, { rootMargin: '0px 0px -60% 0px' });
    function observeSections() {
      observer.disconnect();
      sections.forEach((section) => observer.observe(section));
    }
    observeSections();
    if ('ResizeObserver' in window) new ResizeObserver(observeSections).observe(document.querySelector('.article-body'));
    if ('onscrollend' in document) document.addEventListener('scrollend', observeSections);
    else {
      const scrollSettleMs = 140;
      let scrollTimer;
      document.addEventListener('scroll', () => {
        clearTimeout(scrollTimer);
        scrollTimer = setTimeout(observeSections, scrollSettleMs);
      }, { passive: true });
    }
  }
  document.querySelectorAll('.mobile-toc li a').forEach((link) => link.addEventListener('click', (event) => {
    if (event.defaultPrevented || !isPlainPrimaryClick(event)) return;
    link.closest('details').open = false;
  }));

  if (document.body.dataset.page !== 'articles') return;
  const form = document.querySelector('.article-search');
  const input = document.querySelector('#article-search');
  const sort = document.querySelector('#article-sort');
  const orderRadios = [];
  const [firstOrder, lastOrder] = [...sort.options].map(option => option.getBoundingClientRect());
  if (sort.clientWidth && (!firstOrder.width || !lastOrder.width || Math.abs(firstOrder.top - lastOrder.top) > 1 || lastOrder.left < firstOrder.right - 1)) {
    const label = sort.labels[0];
    label.id = 'order-label';
    const group = document.createElement('span');
    group.className = 'order-radios';
    group.setAttribute('role','radiogroup');
    group.setAttribute('aria-labelledby',label.id);
    for (const option of sort.options) {
      const choice = document.createElement('label');
      const radio = document.createElement('input');
      Object.assign(radio,{type:'radio',name:sort.name,value:option.value,id:'order-'+option.value});
      const text = document.createElement('span');
      text.id = radio.id+'-label';
      text.textContent = option.text;
      radio.setAttribute('aria-labelledby',text.id);
      radio.addEventListener('change', () => { sort.value = radio.value; sort.dispatchEvent(new Event('change')); });
      choice.append(radio,text); group.append(choice); orderRadios.push(radio);
    }
    sort.hidden = true;
    sort.after(group);
  }
  const list = document.querySelector('[data-post-list]');
  const cards = [...list.querySelectorAll('[data-post]')];
  const categories = [...document.querySelectorAll('[data-category-filter]')];
  const status = document.querySelector('[data-results-status]');
  const empty = document.querySelector('[data-empty]');
  const format = new Intl.NumberFormat('zh-CN');
  const normalize = (value) => value.normalize('NFKC').toLocaleLowerCase('zh-CN');
  const searchText = new Map(cards.map((card) => [card, normalize(card.dataset.search)]));
  const orders = new Map();
  const diskFilterPrefix = '#filters?';
  const searchDebounceMs = 140;
  let selectedCategory = 'all';
  let inputTimer;
  let renderedUrl;
  let renderedFilters;
  let replaceSearchEntry = false;
  let composing = false;
  let leavingComposition = false;

  function filterParams(category, query) {
    const params = new URLSearchParams(fromDisk ? '' : location.search);
    for (const key of ['category','q','sort']) params.delete(key);
    if (category !== 'all') params.set('category', category);
    if (query) params.set('q', query);
    if (sort.value === 'oldest') params.set('sort', 'oldest');
    return params;
  }

  function render({ historyMode = null } = {}) {
    for (const radio of orderRadios) {
      radio.checked = radio.value === sort.value;
      if (radio.checked) document.getElementById('order-label').htmlFor = radio.id;
    }
    const query = input.value.trim();
    const params = filterParams(selectedCategory, query);
    const filters = params.toString();
    if (historyMode && filters === renderedFilters) return;
    renderedFilters = filters;
    const terms = normalize(query).split(/\s+/u).filter(Boolean);
    const focused = document.activeElement;
    const focusedCard = focused?.closest('[data-post]');
    let visible = 0;
    const order = sort.value;
    if (!orders.has(order)) {
      const direction = order === 'oldest' ? 1 : -1;
      orders.set(order, [...cards].sort((first, second) => direction * first.dataset.date.localeCompare(second.dataset.date)));
    }
    orders.get(order).forEach((card, index) => {
      const matches = (selectedCategory === 'all' || card.dataset.category === selectedCategory) && terms.every((term) => searchText.get(card).includes(term));
      if (card.hidden !== !matches) card.hidden = !matches;
      visible += Number(matches);
      if (list.children[index] !== card) list.insertBefore(card,list.children[index]);
    });
    if (focusedCard?.hidden) input.focus();
    else if (focusedCard && document.activeElement !== focused) focused.focus({ preventScroll: true });
    categories.forEach((link) => {
      if (link.dataset.categoryFilter === selectedCategory) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
      link.search = filterParams(link.dataset.categoryFilter, query).toString();
    });
    empty.hidden = visible !== 0;
    document.querySelector('.archive-end').hidden = visible !== cards.length;
    status.textContent = query ? `找到 ${format.format(visible)} 篇与“${query}”有关的手记` : `共 ${format.format(visible)} 篇手记`;
    if (historyMode) {
      const url = new URL(location.href);
      if (fromDisk) url.hash = params.size || url.search ? `${diskFilterPrefix}${params}` : '';
      else url.search = filters;
      if (url.href !== location.href) writeLocation(url,historyMode);
    }
    renderedUrl = location.href;
  }

  function readLocation() {
    if (location.href === renderedUrl) return;
    clearPendingSearch();
    replaceSearchEntry = false;
    composing = false;
    leavingComposition = false;
    const params = new URLSearchParams(fromDisk && location.hash.startsWith(diskFilterPrefix) ? location.hash.slice(diskFilterPrefix.length) : location.search);
    const category = params.get('category');
    selectedCategory = categories.some((link) => link.dataset.categoryFilter === category) ? category : 'all';
    input.value = (params.get('q') || '').slice(0, input.maxLength).replace(/[\uD800-\uDBFF]$/u, '');
    sort.value = params.get('sort') === 'oldest' ? 'oldest' : 'newest';
    render();
  }

  function clearPendingSearch() {
    clearTimeout(inputTimer);
    window.removeEventListener('beforeunload', discardDraft);
  }
  function discardDraft() {
    clearPendingSearch();
    if (composing) leavingComposition = true;
  }
  function commit() {
    replaceSearchEntry = false;
    if (composing) return;
    clearPendingSearch();
    render({ historyMode: 'pushState' });
  }
  function search() {
    clearPendingSearch();
    const previous = location.href;
    render({ historyMode: replaceSearchEntry ? 'replaceState' : 'pushState' });
    if (location.href !== previous) replaceSearchEntry = true;
  }
  categories.forEach((link) => link.addEventListener('click', (event) => {
    if (!isPlainPrimaryClick(event)) return;
    event.preventDefault();
    selectedCategory = link.dataset.categoryFilter;
    commit();
  }));
  input.addEventListener('focus', () => { leavingComposition = false; });
  input.addEventListener('compositionstart', () => {
    // A timer from before composition would read the unfinished candidate from the field.
    clearTimeout(inputTimer);
    leavingComposition = false;
    composing = true;
    window.addEventListener('beforeunload', discardDraft);
  });
  input.addEventListener('input', (event) => {
    clearTimeout(inputTimer);
    if (!leavingComposition && !composing && !event.isComposing) {
      window.addEventListener('beforeunload', discardDraft);
      inputTimer = setTimeout(search, searchDebounceMs);
    }
  });
  input.addEventListener('compositionend', () => {
    clearPendingSearch();
    composing = false;
    if (!leavingComposition) search();
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!composing) commit();
  });
  sort.addEventListener('change', commit);
  document.querySelector('[data-reset]').addEventListener('click', (event) => {
    if (!isPlainPrimaryClick(event)) return;
    event.preventDefault();
    input.value = '';
    sort.value = 'newest';
    selectedCategory = 'all';
    commit();
    input.focus({ preventScroll: true });
  });
  window.addEventListener('popstate', readLocation);
  window.addEventListener('click', (event) => {
    if (event.defaultPrevented || !isPlainPrimaryClick(event)) return;
    const link = event.target.closest?.('a[href]');
    if (link && !link.hasAttribute('download') && (!link.target || link.target === '_self') && link.origin === location.origin &&
        (link.pathname !== location.pathname || link.search !== location.search || !link.href.includes('#'))) discardDraft();
  });
  window.addEventListener('pagehide', () => {
    // Back must restore this entry from its URL, not publish a draft from before the freeze.
    discardDraft();
    renderedUrl = undefined;
  });
  window.addEventListener('pageshow', (event) => { if (event.persisted) readLocation(); });
  if (fromDisk) {
    window.addEventListener('hashchange', readLocation);
    for (const link of document.querySelectorAll('a[href="#main"],a[href="#top"],[data-search-jump]')) {
      link.addEventListener('click', (event) => {
        if (!location.hash.startsWith(diskFilterPrefix) || !isPlainPrimaryClick(event)) return;
        event.preventDefault();
        const target = document.getElementById(link.hash.slice(1));
        (target === document.documentElement ? document.querySelector('.skip-link') : target).focus({ preventScroll: true });
        target.scrollIntoView();
      });
    }
  }
  readLocation();
})();
