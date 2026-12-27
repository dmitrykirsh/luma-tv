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
      remove() {
        this.isConnected = false;
        if (nodes.get('#' + this.id) === this) nodes.delete('#' + this.id);
      },
      replaceChildren() { nodes.get('#trlFrame')?.remove(); },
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
  return { scope, nodes, document, window, listeners, timers,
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

function youtubeFixture(saved) {
  const f = fixture(), requests = [], writes = [], commands = [];
  const key = 'luma.youtube.profile.v1';
  const env = f.scope;
  let now = 0, cleared = 0;
  env.Date = class extends Date { static now() { return now; } };
  env.navigator = { onLine:true };
  env.localStorage.getItem = name => name === key ? saved ?? null : null;
  env.localStorage.setItem = (name, value) => {
    if (name === key) { saved = String(value); writes.push(saved); }
  };
  env.NATIVE.prepareYoutubeProfile = (id, request, profile) => requests.push({ id, request, profile });
  env.NATIVE.clearYoutubeEmbed = () => { cleared++; };
  f.run(read('youtube-profiles.js'));
  f.run(read('details.js'));
  const state = () => f.run('youtubeTrailer');
  const current = () => requests.at(-1);
  function ready(attempt = current(), ok = true) {
    env.window.lumaYoutubeEmbedReady(attempt.id, ok, attempt.request);
    const frame = state()?.frame;
    if (frame) frame.contentWindow.postMessage = data => commands.push(JSON.parse(data).func);
    return frame;
  }
  function send(event, info, frame = state().frame) {
    f.listeners.get('message')({
      source:frame.contentWindow, origin:'https://www.youtube-nocookie.com',
      data:JSON.stringify({ event, info })
    });
  }
  return {
    ...f, env, requests, writes, commands, ready, state, send, cleared:() => cleared,
    open:() => f.run('openTrailer({src:"YouTube",id:"Ox8ZLF6cGM0"})'),
    close:() => f.run('closeTrailer()'),
    advance:ms => { now += ms; },
    profiles:() => requests.map(attempt => attempt.profile),
    retry:() => f.nodes.get('#trlRetry'),
    network:(attempt = current()) => env.window.lumaYoutubeNetworkError(attempt.request),
    time:(currentTime, frame) => send('infoDelivery', { playerState:1, currentTime }, frame)
  };
}

test('YouTube advances on network failure and playback timeout, then remembers only a moving trailer', () => {
  const f = youtubeFixture();
  f.open();
  const firstFrame = f.ready(), oldTimer = f.timers.get(f.state().timer).fn;
  f.time(0.3); // A later profile must collect both samples from its own frame.
  assert.deepEqual(f.writes, []);
  f.network();
  assert.equal(firstFrame.isConnected, false);
  assert.deepEqual(f.profiles(), [0, 1]);
  f.ready(f.requests[0]);
  assert.equal(f.state().frame, null);
  const secondFrame = f.ready();
  f.network(f.requests[0]);
  oldTimer();
  f.time(0.9, firstFrame);
  f.send('onError', 5, firstFrame);
  assert.equal(f.state().frame, secondFrame);
  assert.equal(f.state().phase, 'loading');
  f.expire(12000);
  assert.equal(secondFrame.isConnected, false);
  assert.deepEqual(f.profiles(), [0, 1, 2]);
  assert.equal(new Set(f.requests.map(a => a.request)).size, 3);
  assert.ok(f.requests.every(a => a.id === 'Ox8ZLF6cGM0'));
  const last = f.ready();
  assert.equal(new URL(last.src).searchParams.get('luma_request'), String(f.requests[2].request));
  f.time(0.4);
  f.time(0.4);
  f.send('onStateChange', 1);
  assert.deepEqual(f.writes, []);
  assert.equal(f.state().phase, 'loading');
  f.time(0.9);
  assert.equal(f.state().phase, 'ready');
  f.time(1.4);
  f.network();
  f.expire(12000);
  assert.deepEqual(f.writes, ['2']);
  assert.deepEqual(f.profiles(), [0, 1, 2]);
  f.env.window.lumaYoutubePause();
  assert.equal(f.commands.at(-1), 'pauseVideo');
  f.close();
  assert.equal(last.isConnected, false);
  f.open();
  assert.deepEqual(f.profiles(), [0, 1, 2, 2]);
  f.ready();
  f.time(4, last);
  f.time(5, last);
  assert.equal(f.state().phase, 'loading');
  assert.deepEqual(f.writes, ['2']);
  f.close();
});

test('YouTube exhausts three distinct profiles and requires manual retry to start a new queue', () => {
  const f = youtubeFixture('1');
  f.open();
  f.expire(8000);
  f.ready(f.requests[1], false);
  assert.deepEqual(f.profiles(), [1, 0, 2]);
  f.ready();
  f.send('onError', 5);
  assert.equal(f.state().phase, 'failed');
  assert.equal(f.retry().classList.contains('hidden'), false);
  f.network();
  f.time(0.4);
  f.time(0.9);
  f.expire(8000);
  f.expire(12000);
  assert.equal(f.timers.size, 0);
  assert.deepEqual(f.writes, []);
  assert.deepEqual(f.profiles(), [1, 0, 2]);
  f.retry().onclick();
  assert.deepEqual(f.profiles(), [1, 0, 2, 1]);
  f.close();
});

test('YouTube respects the shared deadline, offline state and hidden page', () => {
  const f = youtubeFixture();
  f.open();
  f.advance(33000);
  f.ready();
  assert.equal(f.timers.get(f.state().timer).ms, 6000);
  f.advance(6000);
  f.expire(6000);
  assert.equal(f.state().phase, 'failed');
  assert.deepEqual(f.profiles(), [0]);
  for (const condition of ['hidden', 'offline']) {
    const g = youtubeFixture();
    g.open();
    g.ready();
    if (condition === 'hidden') g.env.document.hidden = true;
    else g.env.navigator.onLine = false;
    g.network();
    assert.equal(g.state().phase, 'failed');
    assert.deepEqual(g.profiles(), [0]);
    assert.deepEqual(g.writes, []);
  }
});

test('YouTube does not cycle profiles on a removed video, embed refusal or autoplay block', () => {
  for (const code of [100, 101, 150]) {
    const f = youtubeFixture();
    f.open();
    f.ready();
    f.send('onError', code);
    f.expire(12000);
    assert.equal(f.state().phase, 'failed');
    assert.equal(f.retry().classList.contains('hidden'), false);
    assert.deepEqual(f.profiles(), [0]);
    assert.deepEqual(f.writes, []);
  }
  const f = youtubeFixture();
  f.open();
  f.ready();
  f.send('onAutoplayBlocked');
  f.expire(12000);
  f.network();
  assert.equal(f.state().phase, 'tap');
  assert.deepEqual(f.profiles(), [0]);
  assert.deepEqual(f.writes, []);
  f.time(0.4);
  f.time(0.9);
  assert.equal(f.state().phase, 'ready');
  assert.deepEqual(f.writes, ['0']);
});

test('YouTube pause or close cancels pending startup and ignores late callbacks', () => {
  for (const loading of [false, true]) {
    for (const pause of [false, true]) {
      const f = youtubeFixture();
      f.open();
      const frame = loading && f.ready();
      if (pause) f.env.window.lumaYoutubePause();
      else f.close();
      f.ready();
      f.network();
      if (frame) { f.time(0.4, frame); f.time(0.9, frame); }
      f.expire(8000);
      f.expire(12000);
      assert.equal(f.state()?.phase, pause ? 'failed' : undefined);
      assert.deepEqual(f.profiles(), [0]);
      assert.deepEqual(f.writes, []);
      assert.ok(f.cleared() > 0);
      assert.equal(f.timers.size, 0);
    }
  }
});
