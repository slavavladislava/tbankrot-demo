const priorityRegions = ['Республика Коми', 'Кировская область'];
let regionalFeed;
let regionalFeedError = false;
let regionalLoading = false;
let regionalSignature = '';
let regionalRows = [];
const marketByLot = new Map();
const cadastralNumber = /^\d{2}:\d{2}:\d+:\d+$/;

function regionalStatus(item, now) {
  if (item.decision === 'excluded' || (item.endsAt && Date.parse(item.endsAt) <= now)) {
    return 'Не подходит';
  }
  const buildings = String(item.buildingCad || '').split(',').map(value => value.trim());
  const starts = Date.parse(item.startsAt);
  const ends = Date.parse(item.endsAt);
  const evidence = item.pzz || {};
  if (item.decision === 'match' && item.method === tradeMethod && item.privatization === true &&
      item.accepting === true && starts <= now && now < ends &&
      Number.isFinite(item.area) && item.area >= 2400 && cadastralNumber.test(item.landCad) &&
      buildings.every(value => cadastralNumber.test(value)) &&
      Number.isFinite(item.price) && item.price >= 0 && item.source && safeLink(item.source) &&
      item.document && item.documentDate && item.excerpt && item.owner &&
      item.landCategory === 'Земли населённых пунктов' &&
      evidence.zone && evidence.revision && evidence.mapExcerpt && evidence.regulationExcerpt &&
      safeLink(evidence.boundaryUrl) && safeLink(evidence.mapUrl) && safeLink(evidence.regulationUrl) &&
      Array.isArray(evidence.primaryUses) && evidence.primaryUses.some(code => ['2.1', '2.2', '13.2'].includes(code))) {
    return 'Предварительно подходит';
  }
  return 'Ручная проверка';
}

function regionalMarket(item) {
  const prices = [...(marketByLot.get(item.number)?.values() || [])];
  if (!prices.length || !Number.isFinite(item.price)) return null;
  const average = prices.reduce((sum, price) => sum + price, 0) / prices.length;
  return {average, difference: average - item.price};
}

function addLotMarket(parent, item, status) {
  const details = appendText(parent, 'details', '');
  appendText(details, 'summary', 'Сравнение с Авито');
  const form = document.createElement('form');
  form.className = 'bar';
  details.append(form);
  const url = document.createElement('input');
  url.type = 'url';
  url.required = true;
  url.placeholder = 'Ссылка Авито';
  url.setAttribute('aria-label', 'Ссылка Авито');
  const price = document.createElement('input');
  price.type = 'number';
  price.min = '1';
  price.step = '0.01';
  price.required = true;
  price.placeholder = 'Цена, ₽';
  price.setAttribute('aria-label', 'Полная цена аналога в рублях');
  form.append(url, price, appendText(form, 'button', 'Добавить'));
  const list = appendText(details, 'ul', '');
  const output = appendText(details, 'p', '');
  const update = () => {
    list.replaceChildren();
    for (const [link, value] of marketByLot.get(item.number) || []) {
      const row = appendText(list, 'li', '');
      appendLink(row, money(value), link);
    }
    const market = regionalMarket(item);
    const interesting = status === 'Предварительно подходит' && market && Math.round(market.difference * 100) > 100000000;
    parent.closest('article')?.classList.toggle('interest-card', Boolean(interesting));
    output.textContent = market ? 'Средняя ' + money(market.average) + ' · разница ' + money(market.difference) +
      (interesting ? ' · Нам интересно' : '') : 'Добавьте сопоставимые объявления и полную цену каждого объекта.';
  };
  form.onsubmit = event => {
    event.preventDefault();
    const href = safeLink(url.value);
    if (!href || !['avito.ru', 'www.avito.ru'].includes(new URL(href).hostname) || new URL(href).pathname === '/') {
      output.textContent = 'Укажите HTTPS-ссылку на объявление Авито.';
      return;
    }
    const link = new URL(href);
    link.search = '';
    link.hash = '';
    link.hostname = 'www.avito.ru';
    link.pathname = link.pathname.replace(/\/$/, '');
    const offers = marketByLot.get(item.number) || new Map();
    offers.set(link.href, price.valueAsNumber);
    marketByLot.set(item.number, offers);
    form.reset();
    update();
    qs('interest-count').textContent = regionalRows.filter(([lot, decision]) =>
      decision === 'Предварительно подходит' && Math.round((regionalMarket(lot)?.difference || 0) * 100) > 100000000).length;
  };
  update();
}

function renderRegionalLot(parent, item, status, index, reason) {
  const details = appendText(parent, 'details', '');
  details.id = 'regional-lot-' + index;
  const summary = appendText(details, 'summary', 'Документы, кадастр и ПЗЗ');
  const evidence = item.pzz || {};
  const fields = [
    ['Документ', [item.document, item.documentDate && formatMoscowDate(item.documentDate)].filter(Boolean).join(' · ')],
    ['Выдержка', item.excerpt], ['Способ продажи', item.method],
    ['Приём с', regionalDate(item.startsAt)], ['Приём до', regionalDate(item.endsAt)],
    ['Собственник', item.owner], ['Муниципалитет', item.municipality],
    ['Здание', item.buildingCad], ['Площадь здания', item.buildingArea == null ? '' : areaText(item.buildingArea)],
    ['Участок', item.landCad], ['Категория земли', item.landCategory],
    ['Зона / подзона', evidence.zone], ['Редакция ПЗЗ', evidence.revision],
    ['Фрагмент карты', evidence.mapExcerpt], ['Основные ВРИ', evidence.primaryUses?.join(', ')],
    ['Регламент, страница и выдержка', evidence.regulationExcerpt],
    ['Проверено', regionalDate(item.checkedAt)], ['Причина решения', reason]
  ];
  const list = appendText(details, 'dl', '');
  for (const [label, value] of fields) {
    appendText(list, 'dt', label);
    appendText(list, 'dd', value || 'Требует подтверждения');
  }
  const links = appendText(details, 'div', '');
  links.className = 'links';
  for (const [label, href] of [
    ['Извещение или карточка лота', item.source], ['Источник сверки', item.reference],
    ['Документ торгов', item.documentUrl], ['ЭТП', item.platformUrl],
    ['Границы участка', evidence.boundaryUrl], ['Карта ПЗЗ', evidence.mapUrl], ['Регламент ПЗЗ', evidence.regulationUrl]
  ]) appendLink(links, label, href);
  addLotMarket(details, item, status);
  return summary;
}

function formatMoscowDate(value) {
  return Number.isFinite(Date.parse(value))
    ? new Intl.DateTimeFormat('ru-RU', {timeZone: 'Europe/Moscow', dateStyle: 'medium'}).format(new Date(value))
    : value;
}

function regionalDate(value) {
  return Number.isFinite(Date.parse(value)) ? formatMoscow(value) : '';
}

function freshCheck(value, now) {
  const checkedAt = Date.parse(value);
  return Number.isFinite(checkedAt) && now - checkedAt <= maxSnapshotAgeMs && checkedAt <= now + 300000;
}

function regionalDecisionReason(item, status, now) {
  if (status !== 'Не подходит') return item.reason || '';
  if (item.decision === 'excluded' && item.reason) return item.reason;
  const end = regionalDate(item.endsAt);
  return end && Date.parse(item.endsAt) <= now
    ? 'Приём заявок завершился ' + end + '.'
    : item.reason || 'Основание исключения не указано в карточке.';
}

function renderStatus(parent, status, reason) {
  const badge = appendText(parent, 'span', status);
  badge.className = status === 'Не подходит' ? 'status excluded' : 'status';
  if (status === 'Не подходит') appendText(parent, 'p', reason);
}

function renderRegional(force = true) {
  if (!priorityRegions.includes(city)) return;
  const now = Date.now();
  const group = regionalFeed?.territories[city];
  const stale = !freshCheck(group?.checkedAt, now);
  const rows = (group?.lots || []).map(item => {
    const status = regionalStatus(item, now);
    if (status === 'Предварительно подходит' &&
        (stale || regionalFeedError || group.state === 'error' || !freshCheck(item.checkedAt, now))) {
      return [item, 'Ручная проверка', 'Нужна свежая сверка статуса приёма и документов.'];
    }
    return [item, status, regionalDecisionReason(item, status, now)];
  });
  const matches = rows.filter(([, status]) => status === 'Предварительно подходит');
  const review = rows.filter(([, status]) => status === 'Ручная проверка');
  const excluded = rows.filter(([, status]) => status === 'Не подходит');
  const signature = JSON.stringify([city, group?.checkedAt, stale, regionalFeedError,
    ...rows.map(([item, status]) => [item.number, status])]);
  if (!force && regionalSignature === signature) return;
  regionalSignature = signature;
  const filter = qs('status-filter').value;
  regionalRows = {match: matches, review, excluded, all: [...matches, ...review, ...excluded]}[filter] || [];
  qs('scope').textContent = city;
  qs('snapshot').textContent = regionalDate(group?.checkedAt) || 'Данных пока нет';
  qs('active-label').textContent = 'Предварительно подходят';
  qs('active-count').textContent = matches.length;
  qs('interest-count').textContent = matches.filter(([lot]) =>
    Math.round((regionalMarket(lot)?.difference || 0) * 100) > 100000000).length;
  qs('snapshot-mode').hidden = false;
  qs('lot-filters').hidden = false;
  qs('distribution').replaceChildren();
  qs('distribution-note').textContent = 'Ручная проверка · ' + review.length + ' / Отсечено · ' + excluded.length;
  qs('review-note').hidden = review.length === 0 || !['review', 'all'].includes(filter);
  for (const option of qs('status-filter').options) {
    const labels = {match: ['Подходят', matches.length], review: ['На проверке', review.length],
      excluded: ['Не подходят', excluded.length], all: ['Все лоты', rows.length]};
    const [label, count] = labels[option.value];
    option.textContent = label + ' (' + count + ')';
  }
  qs('regional-freshness').textContent = regionalFeedError ? 'Не удалось получить новый файл' :
    !group ? 'Загрузка данных…' : group.state === 'error' ? 'Источник временно недоступен' :
    stale ? 'Сверка устарела' : group.state === 'partial' ? 'Частичная сверка' : 'Источники сверены';
  qs('regional-note').textContent = group?.note || '';
  qs('count').textContent = 'В выдаче · ' + regionalRows.length;
  qs('export').disabled = regionalRows.length === 0;
  const results = qs('results');
  results.replaceChildren();
  if (!group) {
    appendText(results, 'p', regionalFeedError ? 'Не удалось загрузить подборку.' : 'Загрузка подборки…').className = 'empty';
    return;
  }
  if (!regionalRows.length) {
    const messages = {
      match: stale || regionalFeedError || group.state !== 'ok'
        ? 'Подтверждённых совпадений в текущей выборке нет. Сверка источников неполная или устарела.'
        : 'В проверенной выдаче нет лотов, прошедших все условия.',
      review: 'В этом регионе сейчас нет карточек на проверке.',
      excluded: 'В этом регионе сейчас нет исключённых карточек.',
      all: 'В текущей выборке пока нет карточек.'
    };
    appendText(results, 'p', messages[filter] || messages.all).className = 'empty';
    return;
  }

  if (view === 'table' && regionalRows.length) {
    const wrap = appendText(results, 'div', '');
    wrap.className = 'table-wrap';
    const table = appendText(wrap, 'table', '');
    const head = appendText(appendText(table, 'thead', ''), 'tr', '');
    for (const label of ['Лот', 'Земля', 'Цена', 'Решение', 'Источники']) appendText(head, 'th', label);
    const body = appendText(table, 'tbody', '');
    for (const [index, [item, status, reason]] of regionalRows.entries()) {
      const row = appendText(body, 'tr', '');
      const lot = appendText(row, 'td', item.title);
      appendText(lot, 'p', item.address).className = 'muted';
      appendText(row, 'td', areaText(item.area));
      appendText(row, 'td', Number.isFinite(item.price) ? money(item.price) : '—');
      renderStatus(appendText(row, 'td', ''), status, reason);
      const cell = appendText(row, 'td', '');
      cell.className = 'row-links';
      renderRegionalLot(cell, item, status, index, reason);
    }
    return;
  }

  for (const [index, [item, status, reason]] of regionalRows.entries()) {
    const record = appendText(results, 'article', '');
    const heading = appendText(record, 'div', '');
    heading.className = 'card-top';
    appendText(heading, 'h2', item.title);
    renderStatus(appendText(heading, 'div', ''), status, reason);
    appendText(record, 'p', [item.address, item.number].filter(Boolean).join(' · ')).className = 'muted';
    appendText(record, 'p', [Number.isFinite(item.price) ? money(item.price) : '',
      item.area == null ? '' : areaText(item.area), regionalDate(item.endsAt)].filter(Boolean).join(' · '));
    if (status !== 'Не подходит' && reason) appendText(record, 'p', reason);
    renderRegionalLot(record, item, status, index, reason);
  }
}

function regionalExportRows() {
  return [
    ['Территория', 'Лот', 'Номер', 'Адрес', 'Статус', 'Причина', 'Цена, ₽', 'Земля, м²', 'Приём до', 'КН здания',
      'КН земли', 'Собственник', 'Категория земли', 'Документ', 'Дата документа', 'Выдержка', 'Источники', 'Зона',
      'Карта', 'Регламент', 'Основные ВРИ', 'Проверено', 'Средняя цена аналогов', 'Разница'],
    ...regionalRows.map(([item, status, reason]) => {
      const market = regionalMarket(item);
      return [city, item.title, item.number, item.address, status, reason, item.price, item.area, regionalDate(item.endsAt),
        item.buildingCad, item.landCad, item.owner, item.landCategory, item.document, item.documentDate, item.excerpt,
        [item.source, item.reference, item.documentUrl].filter(Boolean).join(' '), item.pzz?.zone, item.pzz?.mapUrl,
        item.pzz?.regulationUrl, item.pzz?.primaryUses?.join(', '), regionalDate(item.checkedAt), market?.average, market?.difference]
        .map(value => value ?? '');
    })
  ];
}

async function refreshRegional() {
  if (regionalLoading) return;
  regionalLoading = true;
  try {
    const response = await fetch('./regional-lots.json', {cache: 'no-store'});
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const data = await response.json();
    if (data.version !== 1 || !priorityRegions.every(name => Array.isArray(data.territories?.[name]?.lots))) {
      throw new Error('Неверный формат данных');
    }
    regionalFeed = data;
    regionalFeedError = false;
  } catch {
    regionalFeedError = true;
  } finally {
    regionalLoading = false;
    renderRegional();
  }
}
