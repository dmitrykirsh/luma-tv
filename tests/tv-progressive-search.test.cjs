'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const app = fs.readFileSync(path.join(__dirname, '../app/src/main/assets/app.js'), 'utf8');
const source = app.slice(app.indexOf('let searchSeq ='), app.indexOf('function seasonsOf('));
const flush = () => new Promise(resolve => setImmediate(resolve));

async function fixture() {
  const document = {activeElement:null}, requests = new Map();
  let groups = [], retry, spinner, timer;
  const target = (id) => ({id,dataset:{id},hidden:false,isConnected:true,
    focus() { document.activeElement = this; }, getBoundingClientRect() { return {top:0}; }, setAttribute(){}, removeAttribute(){}});
  const q = target('q'), ai = target('searchGoogle'), feedback = target('feedback');
  const cards = (html) => Array.from(html.matchAll(/data-(?:id|tmdbp)="([^"]+)"/g), ([, id]) => target(id));
  function section(name) {
    const row = {name, hidden:true, cards:[]};
    const body = {set innerHTML(html) { row.cards.forEach(card => { card.isConnected = false; }); row.cards = cards(html); }};
    row.querySelector = () => body;
    return row;
  }
  const results = {
    set innerHTML(html) {
      groups.forEach(group => group.cards.forEach(card => { card.isConnected = false; }));
      groups = Array.from(html.matchAll(/data-search-section="([^"]+)"/g), ([, name]) => section(name));
      retry = html.includes('data-search-retry') ? target('retry') : null;
      spinner = html.includes('role="status"') ? {hidden:false} : null;
      this.html = html;
    },
    get firstElementChild() { return groups[0]; },
    prepend(row) { groups = [row, ...groups.filter(group => group !== row)]; },
    contains(el) { return groups.some(group => group.cards.includes(el)); },
    querySelector(selector) {
      const name = /data-search-section="([^"]+)"/.exec(selector)?.[1];
      if (name) return groups.find(group => group.name === name);
      if (selector === '[role="status"]') return spinner;
      if (selector === '[data-search-retry]') return retry;
      if (selector === 'section:not([hidden]) .f:not([hidden])') return this.visible()[0] || null;
      return null;
    },
    visible() { return groups.filter(group => !group.hidden).flatMap(group => group.cards.filter(card => !card.hidden)); },
    addEventListener() {}
  };
  const elements = {'#q':q, '#sres':results, '#searchGoogle':ai, '#searchFeedback':feedback};
  const deferred = (provider, query) => new Promise((resolve,reject) => requests.set(`${provider}:${query}`, {resolve,reject}));
  const ctx = vm.createContext({
    document, window:{}, view:{scrollTop:0, contains:el=>Object.values(elements).includes(el) || results.contains(el)},
    alive:()=>true, $:selector=>elements[selector], $$:(_,root)=>root.cards, hookImages(){}, ensureVisible(){},
    setTimeout(fn) { timer = fn; return 1; }, clearTimeout(){ timer = null; },
    tmdb:(_path,{query})=>deferred('tmdb', query), tmdbCard:item=>item, aoCall:(_,query)=>deferred('anime', query), aoCompactToTv:item=>item,
    peopleSearch:query=>deferred('people', query), esc:String, cardHTML:item=>`<button data-id="${item.id}">${item.name}</button>`
  });
  await vm.runInContext(source + '\nrenderSearch({}, 1);',ctx);
  return {
    start(query) { q.value = query; q.focus(); q.onkeydown({key:'Enter',preventDefault(){}}); },
    type(query) { q.value = query; q.focus(); q.oninput(); timer(); },
    complete(provider, query, items) { requests.get(`${provider}:${query}`).resolve(provider === 'tmdb' ? {results:items} : items); },
    fail(provider, query) { requests.get(`${provider}:${query}`).reject(Error('offline')); },
    ids:() => results.visible().map(card => card.id), focus:() => document.activeElement, feedback:() => results.html, loading:()=>!!spinner && !spinner.hidden
  };
}

test('TMDB results appear before AnimeOn and retain the focused card when duplicates arrive', async () => {
  const ui = await fixture();
  ui.start('Дюна');
  ui.complete('tmdb','Дюна',[{id:'tmdb:tv:6',name:'Дюна',media_type:'tv',type:7,year:2016}]);
  await flush();
  assert.deepEqual(ui.ids(),['tmdb:tv:6']);
  const focused = ui.focus();
  assert.equal(focused.id,'tmdb:tv:6');
  ui.complete('anime','Дюна',[{id:'ao:dune',slug:'dune',name:'Дюна',year:2016}]);
  ui.complete('people','Дюна',[]);
  await flush();
  assert.deepEqual(ui.ids(),['tmdb:tv:6','ao:dune']);
  assert.equal(ui.focus(),focused);
});

test('typing can rank exact AnimeOn results ahead of TMDB without moving input focus', async () => {
  const ui = await fixture();
  ui.type('Моя серия');
  ui.complete('tmdb','Моя серия',[
    {id:'tmdb:tv:9',name:'Моя серия',media_type:'tv',type:7,year:2016},
    {id:'tmdb:movie:4',name:'С другой страницы',media_type:'movie'}
  ]);
  await flush();
  assert.deepEqual(ui.ids(),['tmdb:tv:9','tmdb:movie:4']);
  ui.complete('anime','Моя серия',[{id:'ao:series',slug:'series',name:'Моя серия',year:2016,type:7}]);
  ui.complete('people','Моя серия',[]);
  await flush();
  assert.deepEqual(ui.ids(),['ao:series','tmdb:movie:4']);
  assert.equal(ui.focus().id,'q');
});

test('an obsolete provider response cannot overwrite a newer search', async () => {
  const ui = await fixture();
  ui.start('Старый');
  ui.start('Новый');
  ui.complete('tmdb','Новый',[{id:'tmdb:movie:8',name:'Новый',media_type:'movie'}]);
  await flush();
  ui.complete('tmdb','Старый',[{id:'tmdb:movie:9',name:'Старый',media_type:'movie'}]);
  ui.complete('anime','Старый',[{id:'ao:old',slug:'old',name:'Старый'}]);
  ui.complete('people','Старый',[{id:7,name:'Старый'}]);
  await flush();
  assert.deepEqual(ui.ids(),['tmdb:movie:8']);
  assert.equal(ui.focus().id,'tmdb:movie:8');
});

test('empty and error messages wait for all providers and focus a useful action', async () => {
  const ui = await fixture();
  ui.start('Пусто');
  ui.complete('tmdb','Пусто',[]);
  ui.complete('anime','Пусто',[]);
  await flush();
  assert.equal(ui.loading(),true);
  ui.complete('people','Пусто',[]);
  await flush();
  assert.match(ui.feedback(),/Ничего не нашли/);
  assert.equal(ui.focus().id,'searchGoogle');
  ui.start('Связь');
  ui.fail('tmdb','Связь');
  ui.complete('anime','Связь',[]);
  ui.complete('people','Связь',[]);
  await flush();
  assert.match(ui.feedback(),/Поиск временно недоступен/);
  assert.equal(ui.focus().id,'retry');
});
