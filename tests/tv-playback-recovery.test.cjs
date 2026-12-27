'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { createContext, runInContext } = require('node:vm');

const assets = path.join(__dirname, '..', 'app', 'src', 'main', 'assets');
const read = name => readFileSync(path.join(assets, name), 'utf8');

function fixture() {
  const nodes = new Map(), timers = new Map();
  const document = { activeElement: null, addEventListener() {} };
  function node(hidden = false) {
    const classes = new Set(hidden ? ['hidden'] : []);
    return {
      style: {}, isConnected: true, paused: false, currentTime: 0,
      classList: {
        add: value => classes.add(value), remove: value => classes.delete(value),
        contains: value => classes.has(value),
        toggle(value, enabled = !classes.has(value)) { if (enabled) classes.add(value); else classes.delete(value); }
      },
      focus() { document.activeElement = this; },
      pause() { this.paused = true; },
      play() { this.paused = false; return Promise.resolve(); },
      load() { this.error = null; },
      removeAttribute(name) { delete this[name]; },
      click() { this.onclick?.(); },
      replaceChildren() { nodes.delete('#trlFrame'); },
      prepend(child) { nodes.set('#' + child.id, child); }
    };
  }
  document.createElement = () => Object.assign(node(), { contentWindow:{ postMessage() {} } });
  for (const selector of ['#tvp','#tvv','#tvst','#tvRetry','#tvNextCh','#tvOsd','#tvList','#tvProg','span','.spin','.o3','#trl','#trlStatus','#trlStatusText','#trlRetry','#ytExternal']) {
    nodes.set(selector, node(true));
  }
  const listeners = new Map();
  const window = { addEventListener: (event, callback) => listeners.set(event, callback) };
  let timer = 0;
  const scope = createContext({
    window, document, URL, btoa, AbortController, location:{origin:'https://liftw.ws'},
    $: selector => nodes.get(selector), route:{name:'details'}, S:{extra:{}},
    NATIVE:{}, localStorage:{getItem:()=>null,setItem(){}}, save(){}, toast(){}, tick(){},
    setTimeout(fn, ms) { timers.set(++timer, { fn, ms }); return timer; },
    clearTimeout(id) { timers.delete(id); },
    setInterval(fn, ms) { timers.set(++timer, { fn, ms }); return timer; },
    clearInterval(id) { timers.delete(id); }
  });
  return { scope, nodes, document, window, listeners,
    run: code => runInContext(code, scope),
    expire(ms) { for (const [id, timer] of [...timers]) if (timer.ms === ms) { timers.delete(id); timer.fn(); } }
  };
}

const first = { id:'pervy', tvg:'pervy', name:'Первый канал HD', sources:[{ url:'https://old.invalid/first.mpd' }] };
const direct = 'https://zabava-htlive.cdn.ngenix.net/hls/CH_1TVSD/variant.m3u8';
const officialRutube = 'c58f502c7bb34a8fcdd976b221fca292';
const sourceUrl = value => JSON.parse(Buffer.from(value.split('/').at(-1), 'base64url')).u;

test('First Channel keeps its identity and source order by tab', async () => {
  const f = fixture();
  f.scope.first = first;
  f.scope.stored = JSON.stringify({ at:Date.now(), list:[first, { ...first, id:'cbackup:pervy' }] });
  f.scope.localStorage.getItem = key => key === 'luma.tv.ch2' ? f.scope.stored : null;
  f.scope.freeRutubeVideo = () => true;
  f.scope.fetch = async () => ({ ok:true, json:async () => ({ results:[
    { id:'a'.repeat(32), title:'Прямой эфир Первый канал', is_livestream:true, is_on_air:true },
    { id:officialRutube, title:'Прямой эфир Первый канал', is_livestream:true, is_on_air:true }
  ] }) });
  f.run(read('tv.js'));
  f.run('tvEpgRefresh = () => {}; tvOsd = () => {}');
  await f.run('tvLoad()');
  assert.equal(f.run('TVD.channels[0].sources[0].url'), direct);
  assert.equal(f.run('TVD.channels[1].sources[0].url'), first.sources[0].url);
  await f.run('tvAttachRutube()');
  assert.equal(f.run('TVD.channels.filter(c=>c.id==="pervy").length'), 1);
  assert.equal(f.run('TVD.channels.find(c=>c.id==="pervy").sources[0].id'), officialRutube);
  assert.equal(f.run('TVD.channels.find(c=>c.id==="rt:"+"a".repeat(32)).sources.length'), 1);
  f.scope.fetch = async () => ({ ok:true, json:async () => ({ results:[
    { id:'a'.repeat(32), title:'Прямой эфир Первый канал', is_livestream:true, is_on_air:true }
  ] }) });
  await f.run('tvAttachRutube(true)');
  assert.equal(f.run('TVD.channels.find(c=>c.id==="pervy").sources[0].id'), officialRutube);

  f.scope.fetch = async () => ({ ok:true, json:async () => ({ video_balancer:{m3u8:'https://bl.rutube.ru/example.m3u8'} }) });
  await f.run('TVD.scope="all"; tvPlay(tvChan("pervy"))');
  const video = f.nodes.get('#tvv');
  assert.equal(sourceUrl(video.src), direct);
  await f.run('TVD.scope="rutube"; tvPlay(tvChan("pervy"))');
  assert.equal(sourceUrl(video.src), 'https://bl.rutube.ru/example.m3u8');
  assert.equal(f.run('TVD.cur.sources[1].url'), direct);
});

test('Native failure and sustained buffering try the reserve once, then expose Retry', async () => {
  const f = fixture();
  f.scope.channel = { id:'test', tvg:'test', name:'Fixture', sources:[
    { url:'https://example.invalid/primary.mp4' }, { url:'https://example.invalid/reserve.mp4' }
  ] };
  f.run(read('tv.js'));
  f.run('tvOsd = () => {}');
  await f.run('tvPlay(channel)');
  const video = f.nodes.get('#tvv');
  video.error = {code:4}; video.onerror();
  assert.equal(sourceUrl(video.src), f.scope.channel.sources[1].url);
  video.error = {code:4}; video.onerror();
  assert.equal(f.nodes.get('span').textContent, 'Канал сейчас недоступен');
  assert.equal(f.document.activeElement, f.nodes.get('#tvRetry'));
  f.nodes.get('#tvRetry').click();
  assert.equal(sourceUrl(video.src), f.scope.channel.sources[0].url);
  video.onplaying();
  video.onwaiting(); video.oncanplay();
  f.expire(20000);
  assert.equal(sourceUrl(video.src), f.scope.channel.sources[0].url);
  video.onwaiting();
  f.expire(20000);
  assert.equal(sourceUrl(video.src), f.scope.channel.sources[1].url);
});

test('An ended live stream exposes the next channel on the remote', async () => {
  const f = fixture();
  f.scope.channels = [
    { id:'one', name:'В эфире', sources:[{ url:'https://example.invalid/one.mp4' }] },
    { id:'two', name:'Следующий', sources:[{ url:'https://example.invalid/two.mp4' }] }
  ];
  f.run(read('tv.js'));
  await f.run('tvOsd = () => {}; TVD.list = channels; tvPlay(channels[0]);');
  const video = f.nodes.get('#tvv');
  video.onplaying();
  video.onended();
  assert.equal(f.document.activeElement, f.nodes.get('#tvRetry'));
  assert.equal(f.nodes.get('#tvNextCh').classList.contains('hidden'), false);
  assert.equal(f.run('tvKey({ key:"ArrowRight", preventDefault(){} })'), true);
  assert.equal(f.document.activeElement, f.nodes.get('#tvNextCh'));
  assert.equal(f.run('tvKey({ key:"Enter", preventDefault(){} })'), true);
  assert.equal(sourceUrl(video.src), f.scope.channels[1].sources[0].url);
  assert.equal(f.nodes.get('#tvNextCh').classList.contains('hidden'), true);
});

test('The Luma site player fallback preserves starting over until there is new progress', async () => {
  const f = fixture(), calls = [];
  Object.assign(f.scope, {
    playItem: (...args) => calls.push(args),
    title: { id:42, name:'Фильм', type:'film' },
    TYPES:{ film:'Фильм' },
    progKey: id => String(id),
    resumeInfo: () => ({ t:500, d:7200 }),
    addHistory() {}
  });
  for (const selector of ['#np .np-load','#np .np-load span','#np .np-title b','#np .np-title span']) {
    f.nodes.set(selector, { textContent:'', classList:{ remove(){} } });
  }
  f.run(read('nplayer.js'));
  f.run(`npEnsureDom = npShow = closeNpMenu = npOsd = () => {}; npClose = () => { NP.on = false; };
    npEmbed = async () => { throw Error('fixture startup failure'); };`);
  await f.run('playItemNative(title, [], null, null, {fromStart:true})');
  assert.equal(calls.at(-1)[4].fromStart, true);

  f.run('NP.st = {p:15200, d:7200000}; npFail("fixture after playing")');
  assert.equal(calls.at(-1)[4].fromStart, false);

  await f.run('playItemNative(title, [], null, null)');
  assert.equal(calls.at(-1)[4].fromStart, false);
});

test('YouTube opens in Luma, ignores a stale callback, and offers retry and external playback', async () => {
  const f = fixture(), requested = [], external = [];
  let cleared = 0;
  Object.assign(f.scope.NATIVE, {
    prepareYoutubeTrailer(id, sequence) { requested.push({ id, sequence }); },
    clearYoutubeEmbed() { cleared++; },
    openYoutube(id) { external.push(id); }
  });
  f.run(read('details.js'));
  f.run('openTrailer({src:"YouTube", id:"Ox8ZLF6cGM0"})');
  assert.equal(requested.length, 1);
  assert.equal(external.length, 0);
  f.expire(8000);
  assert.equal(f.nodes.get('#trlRetry').classList.contains('hidden'), false);
  f.nodes.get('#trlRetry').click();
  f.window.lumaYoutubeEmbedReady(requested[0].id, true, requested[0].sequence);
  assert.equal(f.nodes.has('#trlFrame'), false);
  f.window.lumaYoutubeEmbedReady(requested[1].id, true, requested[1].sequence);
  await Promise.resolve();
  assert.match(f.nodes.get('#trlFrame').src, /^https:\/\/www\.youtube-nocookie\.com\/embed\/Ox8ZLF6cGM0/);
  f.window.lumaYoutubeNetworkError(requested[0].sequence);
  assert.equal(f.nodes.get('#trlRetry').classList.contains('hidden'), true);
  f.expire(35000);
  assert.equal(f.nodes.get('#trlRetry').classList.contains('hidden'), false);
  const message = f.listeners.get('message'), frame = f.nodes.get('#trlFrame');
  const data = JSON.stringify({event:'infoDelivery', info:{playerState:1,currentTime:1}});
  message({source:{}, origin:'https://www.youtube-nocookie.com', data});
  message({source:frame.contentWindow, origin:'https://example.invalid', data});
  assert.equal(f.nodes.get('#trlStatus').classList.contains('hidden'), false);
  message({source:frame.contentWindow, origin:'https://www.youtube-nocookie.com', data});
  assert.equal(f.nodes.get('#trlStatus').classList.contains('hidden'), true);
  f.nodes.get('#ytExternal').click();
  assert.deepEqual(external, [requested[0].id]);
  assert.ok(cleared > 0);
  assert.equal(f.window.trailerOpen(), false);
});
