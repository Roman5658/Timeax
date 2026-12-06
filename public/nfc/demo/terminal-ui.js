import { rehearsal } from './terminal-shift.js';
import { createTerminalSound } from './terminal-sound.js';
const get = id => document.getElementById(id);
const mode = new URLSearchParams(location.search).get('mode');
if (mode === 'terminal' || mode === 'worker') {
  const terminal = mode === 'terminal', model = rehearsal(mode);
  const sound = terminal ? createTerminalSound() : null;
  const idle = terminal ? 'Приложите карту работника.' : 'Приложите телефон к метке на площадке.';
  const modal = get('modal'), ledger = get('ledger');
  const container = terminal ? get('screen') : get('inside');
  container.append(get('controls').content.cloneNode(true));
  const status = container.querySelector('.status'), act = container.querySelector('.record');
  const format = t => new Intl.DateTimeFormat('ru', { timeZone:'Europe/Warsaw', hour:'2-digit', minute:'2-digit', second:'2-digit' }).format(t);
  const scans = (terminal ? [['anna', 'Имитировать карту Анны'], ['maks', 'Имитировать карту Макса']] : [['me','Имитировать касание метки']]).map(([id,label]) => {
    const b = document.createElement('button'); b.type='button'; b.textContent=label;
    b.onclick = () => {
      const enabled = sound?.unlock();
      const offer = model.scan(id);
      if (!offer) return;
      draw(offer);
      void enabled?.then(ok => { if (ok && model.current() === offer) sound.play('recognized'); });
    };
    container.querySelector('.actions').append(b);
    return b;
  });
  let timer, active;
  if (terminal) {
    const fail = document.createElement('button');
    fail.type = 'button';
    fail.textContent = '\u0418\u043c\u0438\u0442\u0438\u0440\u043e\u0432\u0430\u0442\u044c \u043e\u0448\u0438\u0431\u043a\u0443';
    fail.onclick = () => {
      const enabled = sound.unlock();
      model.clear();
      draw(null, '\u0414\u0435\u043c\u043e: \u043e\u0442\u043c\u0435\u0442\u043a\u0430 \u043d\u0435 \u0441\u043e\u0445\u0440\u0430\u043d\u0435\u043d\u0430.');
      void enabled.then(ok => { if (ok) sound.play('error'); });
    };
    container.querySelector('.actions').append(fail);
  }
  function draw(offer, message = '') {
    clearTimeout(timer); active = offer;
    status.textContent = offer ? offer.label + ' · касание подтверждено в демо' : (message ? message + ' ' : '') + idle;
    act.disabled = !offer;
    act.textContent = offer ? (offer.action === 'start' ? 'Начать смену' : 'Закончить смену') : 'Записать отметку';
    scans.forEach(b => { b.disabled = !!offer; });
    if (offer) timer = setTimeout(() => { model.clear(); sound?.play('error'); draw(null,'Время подтверждения истекло.'); }, Math.max(0,offer.expires-Date.now()));
    if (!terminal) {
      const { start, last } = model.shift('me');
      ledger.hidden = start === null && !last;
      ledger.textContent = start !== null ? 'Демо: начало в ' + format(start) : last ? 'Демо-смена: ' + format(last.start) + ' – ' + format(last.end) : '';
    }
  }
  act.onclick = () => {
    const enabled = sound?.unlock();
    const receipt = model.record(active?.revision);
    void enabled?.then(ok => { if (ok) sound.play(receipt ? 'saved' : 'error'); });
    draw(null,receipt ? 'Демо-отметка сохранена: ' + format(receipt.at) + '.' : 'Касание не подтверждено.');
  };
  document.addEventListener('visibilitychange',() => { if (document.hidden && active) { model.clear(); draw(null); } });
  get('menu').hidden = true;
  get('title').textContent = terminal ? 'Терминал на площадке' : 'Кабинет работника';
  get('intro').textContent = terminal ? 'Агентство Демо · Площадка А. Экран терминала не требует входа в кабинет агентства.' : 'Площадка А · Ручной ввод выключен. Для отметки открой NFC рядом с колокольчиком.';
  if (!terminal) {
    get('open').hidden = get('bell').hidden = false;
    get('bell').onclick = () => { get('intro').textContent = 'Демо: новых уведомлений нет. Для отметки открой NFC.'; };
    get('open').onclick = () => { draw(null); modal.showModal(); };
    get('close').onclick = () => modal.close();
    modal.addEventListener('close',() => { model.clear(); draw(null); });
  }
  draw(null);
}
