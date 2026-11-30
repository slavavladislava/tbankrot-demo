const priorityCities = ['Сыктывкар', 'Ухта', 'Коряжма', 'Нижегородская область'];
let regionalFeed;
let regionalFeedError = false;
let regionalLoading = false;
let regionalSignature = '';
let regionalRows = [];
const marketByLot = new Map();

function regionalStatus(item, now) {
  if (item.decision === 'excluded' || (item.endsAt && Date.parse(item.endsAt) <= now)) {
    return 'Не подходит';
  }
  const cadastral = /^\d{2}:\d{2}:\d+:\d+$/;
  const starts = Date.parse(item.startsAt);
  const ends = Date.parse(item.endsAt);
  const evidence = item.pzz || {};
  if (item.decision === 'match' && item.method === tradeMethod && item.privatization === true &&
      item.accepting === true && starts <= now && now < ends &&
      item.area >= 2400 && cadastral.test(item.landCad) && cadastral.test(item.buildingCad) &&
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
  const details = moscowText(parent, 'details', '');
  moscowText(details, 'summary', 'Сравнение с Авито');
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
  form.append(url, price, moscowText(form, 'button', 'Добавить'));
  const list = moscowText(details, 'ul', '');
  const output = moscowText(details, 'p', '');
  const update = () => {
    list.replaceChildren();
    for (const [link, value] of marketByLot.get(item.number) || []) {
      const row = moscowText(list, 'li', '');
      moscowLink(row, money(value), link);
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
  const details = moscowText(parent, 'details', '');
  details.id = 'regional-lot-' + index;
  const summary = moscowText(details, 'summary', 'Документы, кадастр и ПЗЗ');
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
  const list = moscowText(details, 'dl', '');
  for (const [label, value] of fields) {
    moscowText(list, 'dt', label);
    moscowText(list, 'dd', value || 'Требует подтверждения');
  }
  const links = moscowText(details, 'div', '');
  links.className = 'links';
  for (const [label, href] of [
    ['Извещение или карточка лота', item.source], ['Источник сверки', item.reference],
    ['Документ торгов', item.documentUrl], ['ЭТП', item.platformUrl],
    ['Границы участка', evidence.boundaryUrl], ['Карта ПЗЗ', evidence.mapUrl], ['Регламент ПЗЗ', evidence.regulationUrl]
  ]) moscowLink(links, label, href);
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

function regionalDecisionReason(item, status) {
  if (status !== 'Не подходит') return item.reason || '';
  if (item.decision === 'excluded' && item.reason) return item.reason;
  const end = regionalDate(item.endsAt);
  return end && Date.parse(item.endsAt) <= Date.now()
    ? 'Приём заявок завершился ' + end + '.'
    : item.reason || 'Основание исключения не указано в карточке.';
}

function renderStatus(parent, status, reason) {
  const badge = moscowText(parent, 'span', status);
  badge.className = status === 'Не подходит' ? 'status excluded' : 'status';
  if (status === 'Не подходит') moscowText(parent, 'p', reason);
}

function renderRegional(force = true) {
  if (!priorityCities.includes(city)) return;
  const now = Date.now();
  const group = regionalFeed?.territories[city];
  const checkedAt = Date.parse(group?.checkedAt);
  const stale = !Number.isFinite(checkedAt) || now - checkedAt > maxSnapshotAgeMs || checkedAt > now + 300000;
  const rows = (group?.lots || []).map(item => {
    const status = regionalStatus(item, now);
    const label = (stale || group.state === 'error') && status === 'Предварительно подходит' ? 'Ручная проверка' : status;
    return [item, label, regionalDecisionReason(item, label)];
  });
  const matches = rows.filter(([, status]) => status === 'Предварительно подходит');
  const review = rows.filter(([, status]) => status === 'Ручная проверка');
  const excluded = rows.filter(([, status]) => status === 'Не подходит');
  const signature = JSON.stringify([city, checkedAt, stale, regionalFeedError, ...rows.map(([item, status]) => [item.number, status])]);
  if (!force && regionalSignature === signature) return;
  regionalSignature = signature;
  regionalRows = qs('fit').checked ? matches : [...matches, ...review, ...excluded];
  qs('scope').textContent = city;
  qs('snapshot').textContent = regionalDate(group?.checkedAt) || 'Данных пока нет';
  qs('active-label').textContent = 'Предварительно подходят';
  qs('active-count').textContent = matches.length;
  qs('interest-count').textContent = matches.filter(([lot]) =>
    Math.round((regionalMarket(lot)?.difference || 0) * 100) > 100000000).length;
  qs('snapshot-mode').hidden = false;
  qs('moscow-mode').hidden = true;
  qs('lot-filters').hidden = false;
  qs('distribution').replaceChildren();
  qs('distribution-note').textContent = 'Ручная проверка · ' + review.length + ' / Отсечено · ' + excluded.length;
  qs('review-note').hidden = qs('fit').checked || review.length === 0;
  qs('regional-freshness').textContent = regionalFeedError ? 'Не удалось получить новый файл' :
    !group ? 'Загрузка данных…' : group.state === 'error' ? 'Источник временно недоступен' :
    stale ? 'Сверка устарела' : group.state === 'partial' ? 'Частичная сверка' : 'Источники сверены';
  qs('regional-note').textContent = group?.note || '';
  qs('count').textContent = 'В выдаче · ' + regionalRows.length;
  qs('export').disabled = regionalRows.length === 0;
  const results = qs('results');
  results.replaceChildren();
  if (!matches.length) moscowText(results, 'p', stale || group?.state !== 'ok'
    ? 'В текущей выборке нет подтверждённых лотов. Охват источников неполный.'
    : 'В проверенном источнике нет лотов, прошедших все условия.').className = 'empty';

  if (view === 'table' && regionalRows.length) {
    const wrap = moscowText(results, 'div', '');
    wrap.className = 'table-wrap';
    const table = moscowText(wrap, 'table', '');
    const head = moscowText(moscowText(table, 'thead', ''), 'tr', '');
    for (const label of ['Лот', 'Земля', 'Цена', 'Решение', 'Источники']) moscowText(head, 'th', label);
    const body = moscowText(table, 'tbody', '');
    for (const [index, [item, status, reason]] of regionalRows.entries()) {
      const row = moscowText(body, 'tr', '');
      const lot = moscowText(row, 'td', item.title);
      moscowText(lot, 'p', item.address).className = 'muted';
      moscowText(row, 'td', areaText(item.area));
      moscowText(row, 'td', Number.isFinite(item.price) ? money(item.price) : '—');
      renderStatus(moscowText(row, 'td', ''), status, reason);
      const cell = moscowText(row, 'td', '');
      cell.className = 'row-links';
      renderRegionalLot(cell, item, status, index, reason);
    }
    return;
  }

  for (const [index, [item, status, reason]] of regionalRows.entries()) {
    const record = moscowText(results, 'article', '');
    const heading = moscowText(record, 'div', '');
    heading.className = 'card-top';
    moscowText(heading, 'h2', item.title);
    renderStatus(moscowText(heading, 'div', ''), status, reason);
    moscowText(record, 'p', [item.address, item.number].filter(Boolean).join(' · ')).className = 'muted';
    moscowText(record, 'p', [Number.isFinite(item.price) ? money(item.price) : '',
      item.area == null ? '' : areaText(item.area), regionalDate(item.endsAt)].filter(Boolean).join(' · '));
    if (status !== 'Не подходит' && reason) moscowText(record, 'p', reason);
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
    if (data.version !== 1 || !priorityCities.every(name => Array.isArray(data.territories?.[name]?.lots))) {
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
