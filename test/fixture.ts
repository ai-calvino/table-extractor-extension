import { byId } from '../src/dom.ts';

const host = byId('shadow-host');
const shadow = host.attachShadow({ mode: 'open' });
shadow.innerHTML = '<table><caption>影子库存</caption><thead><tr><th>仓库</th><th>库存</th></tr></thead><tbody><tr><td>成都仓</td><td>42</td></tr><tr><td>杭州仓</td><td>17</td></tr></tbody></table>';

function addQuote(caption: string, name: string, price: string) {
  const table = document.createElement('table');
  const cap = document.createElement('caption');
  cap.textContent = caption;
  const head = document.createElement('thead');
  const headRow = document.createElement('tr');
  ['品名', '报价'].forEach(function (label) {
    const cell = document.createElement('th');
    cell.textContent = label;
    headRow.appendChild(cell);
  });
  head.appendChild(headRow);
  const body = document.createElement('tbody');
  const row = document.createElement('tr');
  [name, price].forEach(function (value) {
    const cell = document.createElement('td');
    cell.textContent = value;
    row.appendChild(cell);
  });
  body.appendChild(row);
  table.append(cap, head, body);
  byId('dynamic-slot').appendChild(table);
}
Object.assign(window, { addQuote });
byId('add-table').addEventListener('click', function () {
  addQuote('临时报价', '样品茶', '19.9');
});
byId('load-ajax').addEventListener('click', function () {
  window.setTimeout(function () {
    if (document.querySelector('#ajax-slot table')) return;
    const table = document.createElement('table');
    const cap = document.createElement('caption');
    cap.textContent = '异步到货';
    const head = document.createElement('thead');
    head.innerHTML = '<tr><th>批次</th><th>数量</th></tr>';
    const body = document.createElement('tbody');
    body.innerHTML = '<tr><td>B-19</td><td>40</td></tr><tr><td>B-20</td><td>15</td></tr>';
    table.append(cap, head, body);
    byId('ajax-slot').appendChild(table);
  }, 250);
});
