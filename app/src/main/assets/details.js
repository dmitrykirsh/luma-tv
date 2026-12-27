'use strict';
/* ================= Страница фильма (как на десктопе): оценки с логотипами, вкладки, актёры, трейлеры ================= */
window.RENDER = window.RENDER || {};
const rateCls = (n) => (n >= 7 ? 'hi' : n >= 5.5 ? 'mid' : 'lo');
const dList = (a) => (Array.isArray(a) && a.length ? a.join(', ') : '');
const dFact = (k, v) => (v ? `<div class="fact"><small>${esc(k)}</small><b>${esc(v)}</b></div>` : '');
const SEC_BY_TYPE_TV = { 1: 'films', 2: 'cartoons', 3: 'series', 4: 'tvshows', 5: 'cartoons', 6: 'anime', 7: 'anime' };
const rateChip = (key, cls, val, title) => `<span class="rate ${cls}" title="${esc(title)}">${window.brandIcon ? window.brandIcon(key) : ''}<b>${val}</b></span>`;

/* ---------- Letterboxd (страница фильма по TMDB id; читаем рейтинг из разметки) ---------- */
let lbCache = {}; try { lbCache = JSON.parse(localStorage.getItem('luma.tv.lb') || '{}'); } catch {}
async function lbRating(tmdb) {
  if (!tmdb) return null;
  const c = lbCache[tmdb]; if (c && Date.now() - c.at < 6 * 3600e3) return c.v;
  try {
    const r = await fetch(tvPx('https://letterboxd.com/tmdb/' + tmdb + '/', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36', '', true));
    const text = await r.text();
    const v = text.match(/"ratingValue":\s*([\d.]+)/), n = text.match(/"ratingCount":\s*(\d+)/);
    const out = v ? { value: Number(v[1]), count: n ? Number(n[1]) : 0 } : null;
    lbCache[tmdb] = { at: Date.now(), v: out }; try { localStorage.setItem('luma.tv.lb', JSON.stringify(lbCache)); } catch {}
    return out;
  } catch { return null; }
}

/* ---------- трейлеры: TMDB (YouTube) + поиск Rutube с той же строгой проверкой, что на десктопе ---------- */
const trNrm = (x) => String(x || '').toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9]+/g, ' ').trim();
const trYears = (x) => [...String(x || '').matchAll(/\b(19\d\d|20\d\d)\b/g)].map((m) => Number(m[1]));
const TR_WORDS = /трейлер|trailer|тизер|teaser|official|официальн|ролик/i;
function trScore(t, v) {
  if(t.anime&&(!/(?:аниме|anime|анимац|animation|animated)/i.test(String(v.title||''))||/(?:live[ -]?action|игров(?:ой|ая|ого)|художественн(?:ый|ого) фильм)/i.test(String(v.title||'')+' '+String(v.description||''))))return 0;
  const title = trNrm(v.title);
  const names = [t.name, t.origin].map(trNrm).filter((n) => n.length >= 3);
  if (!names.some((n) => title.includes(n))) return 0;
  if (v.duration != null && (v.duration < 15 || v.duration > 420)) return 0;
  const yr = Number(t.year) || 0; let s = 1;
  if (yr) { const ys = trYears(v.title); if (ys.length && !ys.includes(yr)) return 0; if (ys.includes(yr)) s += 3; else if (trYears(v.description).includes(yr)) s += 1; else return 0; }
  if (TR_WORDS.test(v.title)) s += 3;
  if (v.duration != null && v.duration <= 240) s += 1;
  return s;
}
// YouTube в некоторых сетях недоступен (встроенный плеер остаётся чёрным), поэтому сначала проверяем доступность
let ytOk = null;
function ytReachable() {
  if (ytOk) return ytOk;
  ytOk = new Promise((res) => { const tm = setTimeout(() => res(false), 4000); fetch('https://www.youtube.com/generate_204', { mode: 'no-cors' }).then(() => { clearTimeout(tm); res(true); }).catch(() => { clearTimeout(tm); res(false); }); });
  return ytOk;
}
async function findTrailers(t) {
  const rutube = (async () => {
    const nm = t.name || '', or = t.origin || '', y = t.year || '';
    const qs = [`${nm} ${y} трейлер`, or && trNrm(or) !== trNrm(nm) ? `${or} ${y} trailer` : '', `${nm} ${y} официальный трейлер`].filter(Boolean);
    const seen = new Map();
    await Promise.all(qs.map(async (q) => {
      try {
        const r = await fetch(tvPx('https://rutube.ru/api/search/video/?query=' + encodeURIComponent(q), '', '', true), { signal: AbortSignal.timeout(6000) }); const j = await r.json();
        for (const v of j.results || []) { if (seen.has(v.id)) continue; const sc = trScore(t, { title: v.title, description: v.description, duration: v.duration }); if (sc) seen.set(v.id, { sc, item: { src: 'Rutube', id: v.id, title: v.title, thumb: v.thumbnail_url, backgroundEligible:TR_WORDS.test(v.title||'')&&freeRutubeVideo(v)&&!v.is_livestream, url: 'https://rutube.ru/play/embed/' + v.id + '?autoStart=1' } }); }
      } catch {}
    }));
    return [...seen.values()].sort((a, b) => b.sc - a.sc).slice(0, 6).map((x) => x.item);
  })();
  const yt = (async () => {
    try {
      const match = t.match ? await t.match() : t;
      const id = Number(match?.tmdb), kind = match?.kind;
      if (!Number.isSafeInteger(id) || id <= 0 || !['tv','movie'].includes(kind) || !tmHas()) return [];
      if (!NATIVE?.openYoutube && !(await ytReachable())) return [];
      const j = await tmdb(`/${kind}/${id}/videos`, { include_video_language: 'ru,en,null' });
      if (j.id != null && Number(j.id) !== id) return [];
      const seen = new Set();
      const vids = (j.results || []).filter(v => v?.site === 'YouTube' && /^(Trailer|Teaser)$/.test(v.type) && /^[\w-]{11}$/.test(v.key))
        .sort((a, b) => (b.official - a.official) || (a.iso_639_1 === 'ru' ? -1 : 0) - (b.iso_639_1 === 'ru' ? -1 : 0) || String(b.published_at).localeCompare(String(a.published_at)))
        .filter(v => !seen.has(v.key) && seen.add(v.key));
      return vids.slice(0, 4).map((v) => ({ src: 'YouTube', id: v.key, title: v.name, thumb: `https://i.ytimg.com/vi/${v.key}/hqdefault.jpg`, url: `https://www.youtube-nocookie.com/embed/${v.key}?autoplay=1&rel=0` }));
    } catch { return []; }
  })();
  const [a, b] = await Promise.all([rutube, yt]);
  return [...a, ...b];
}
function openTrailer(t) {
  if (t.src === 'YouTube') { openYoutubeTrailer(t.id); return; }
  if (t.src === 'Rutube' && NATIVE && NATIVE.npStart && typeof playTrailerNative === 'function') return playTrailerNative(t);
  openTrailerWeb(t);
}
window.trailerOpen = () => !!$('#trl') && !$('#trl').classList.contains('hidden');

let youtubeTrailer = null, youtubeTrailerSequence = 0;
const YOUTUBE_PREPARE_TIMEOUT = 8000, YOUTUBE_PLAY_TIMEOUT = 35000;
const YOUTUBE_EMBED_ORIGIN = 'https://www.youtube-nocookie.com';
const youtubeTrailerActive = state => youtubeTrailer === state && state.route === route && window.trailerOpen();

function trailerSurface() {
  window.pauseDetailBackground?.();
  let box = $('#trl');
  if (!box) {
    $('#stage').insertAdjacentHTML('beforeend', '<div id="trl" class="hidden"></div>');
    box = $('#trl');
  }
  box.classList.remove('hidden');
  box.replaceChildren();
  return box;
}

function trailerFrame(box) {
  const frame = document.createElement('iframe');
  frame.id = 'trlFrame';
  frame.title = 'Видеоплеер';
  frame.allow = 'autoplay; fullscreen; encrypted-media';
  frame.allowFullscreen = true;
  box.prepend(frame);
  return frame;
}

function openTrailerWeb(t) {
  if (t.src === 'YouTube') { openYoutubeTrailer(t.id); return; }
  if (window.trailerOpen()) closeTrailer();
  const frame = trailerFrame(trailerSurface());
  frame.onload = () => frame.focus();
  frame.src = t.url;
}

function youtubeTrailerMessage(state, data) {
  state.frame?.contentWindow?.postMessage(JSON.stringify({ ...data, id:'trlFrame', channel:'widget' }), YOUTUBE_EMBED_ORIGIN);
}

window.addEventListener('message', event => {
  const state = youtubeTrailer;
  if (!state?.frame || !youtubeTrailerActive(state) || event.source !== state.frame.contentWindow
      || event.origin !== YOUTUBE_EMBED_ORIGIN || state.phase === 'failed') return;
  let data = event.data;
  if (typeof data === 'string') { try { data = JSON.parse(data); } catch { return; } }
  if (['onReady', 'initialDelivery', 'infoDelivery'].includes(data?.event)) {
    clearInterval(state.sample);
    if (!state.subscribed) {
      state.subscribed = true;
      for (const name of ['onStateChange', 'onError', 'onAutoplayBlocked']) {
        youtubeTrailerMessage(state, { event:'command', func:'addEventListener', args:[name] });
      }
    }
  }
  if (data?.event === 'onError') {
    // Code 5 can reflect a media transport failure. A private video or a
    // disabled embed won't become available by changing the connection.
    youtubeAttemptFailed(state, 'YouTube не смог воспроизвести видео.', Number(data.info) === 5);
    return;
  }
  if (data?.event === 'onAutoplayBlocked' && state.phase === 'loading') {
    state.phase = 'tap';
    clearTimeout(state.timer); clearInterval(state.sample);
    youtubeTrailerStatus(state, 'Нажмите воспроизведение в плеере.');
  }
  if (data?.event === 'onStateChange' && Number.isInteger(data.info)) state.playerState = data.info;
  if (data?.event === 'infoDelivery' || data?.event === 'initialDelivery') {
    if (Number.isInteger(data.info?.playerState)) state.playerState = data.info.playerState;
    if (Number.isFinite(data.info?.currentTime)) state.currentTime = data.info.currentTime;
  }
  if (state.phase !== 'ready' && state.playerState === 1 && state.currentTime > 0.2
      && (!state.profiles || state.profiles.playing(state.currentTime))) {
    clearTimeout(state.timer); clearInterval(state.sample);
    state.phase = 'ready';
    if (document.activeElement === $('#trlRetry')) state.frame.focus();
    youtubeTrailerStatus(state, '');
  }
});

function youtubeTrailerStatus(state, message, failed = false) {
  if (!youtubeTrailerActive(state)) return;
  const status = $('#trlStatus');
  status.classList.toggle('hidden', !message);
  status.classList.toggle('failed', failed);
  $('#trlStatusText').textContent = message;
  $('#trlRetry').classList.toggle('hidden', !failed);
  if (failed) $('#trlRetry').focus({ preventScroll: true });
}

function openYoutubeTrailer(id, returnFocus = document.activeElement) {
  if (!/^[A-Za-z0-9_-]{11}$/.test(String(id || ''))) return;
  if (window.trailerOpen()) closeTrailer();
  const box = trailerSurface();
  const state = { id, route, returnFocus, profiles:window.lumaYoutubeProfiles?.(), timer:0, sample:0 };
  youtubeTrailer = state;
  box.innerHTML = `<div id="trlStatus" tabindex="-1"><span id="trlStatusText" role="status"></span><button type="button" id="trlRetry" class="btn f hidden">Повторить</button></div>
    ${NATIVE?.openYoutube ? '<button type="button" id="ytExternal" class="btn f">Открыть в YouTube</button>' : ''}`;
  $('#trlRetry').onclick = () => openYoutubeTrailer(id, returnFocus);
  const external = $('#ytExternal');
  if (external) external.onclick = () => { closeTrailer(); NATIVE.openYoutube(id); };
  box.onkeydown = event => {
    const retry = $('#trlRetry'), frame = $('#trlFrame');
    const targets = [frame, retry?.classList.contains('hidden') ? null : retry, external].filter(Boolean);
    if (!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(event.key) || !targets.length) return;
    const direction = ['ArrowLeft','ArrowUp'].includes(event.key) ? -1 : 1;
    const i = targets.indexOf(document.activeElement);
    targets[i < 0 ? 0 : (i + direction + targets.length) % targets.length].focus();
    event.preventDefault();
  };
  startYoutubeAttempt(state);
}

function youtubeAttemptFailed(state, message, transient = true) {
  if (!youtubeTrailerActive(state) || state.phase === 'failed') return;
  clearTimeout(state.timer); clearInterval(state.sample);
  if (transient && state.phase !== 'tap' && state.profiles?.next()) {
    startYoutubeAttempt(state);
    return;
  }
  state.phase = 'failed';
  NATIVE?.clearYoutubeEmbed?.();
  youtubeTrailerStatus(state, message, true);
}

function startYoutubeAttempt(state) {
  const { id, profiles } = state;
  const request = ++youtubeTrailerSequence;
  state.frame?.remove();
  Object.assign(state, { request, phase:'prepare', profile:profiles?.current ?? 0,
    frame:null, subscribed:false, playerState:null, currentTime:0 });
  state.connectText = profiles?.attempt > 1
    ? `Проверяем другое подключение · ${profiles.attempt} из ${profiles.count}` : '';
  youtubeTrailerStatus(state, state.connectText || 'Подключаем YouTube…');
  $('#trlStatus').focus({ preventScroll: true });
  state.timer = setTimeout(() => {
    if (request === state.request && state.phase === 'prepare')
      youtubeAttemptFailed(state, 'Не удалось подключить YouTube.');
  }, profiles?.timeout(YOUTUBE_PREPARE_TIMEOUT) ?? YOUTUBE_PREPARE_TIMEOUT);
  try {
    if (profiles) NATIVE.prepareYoutubeProfile(id, request, state.profile);
    else if (NATIVE?.prepareYoutubeTrailer) NATIVE.prepareYoutubeTrailer(id, request);
    else if (NATIVE?.prepareYoutubeEmbed) NATIVE.prepareYoutubeEmbed(id);
    else window.lumaYoutubeEmbedReady(id, false, request);
  } catch { window.lumaYoutubeEmbedReady(id, false, request); }
}

window.lumaYoutubeNetworkError = request => {
  const state = youtubeTrailer;
  if (!state || request !== state.request || !youtubeTrailerActive(state) || !['loading','slow'].includes(state.phase)) return;
  youtubeAttemptFailed(state, 'Не удалось загрузить плеер YouTube. Проверьте подключение и повторите попытку.');
};

window.lumaYoutubeEmbedReady = (id, ok, request) => {
  const state = youtubeTrailer;
  if (!state || state.id !== id || ((state.profiles || request) && request !== state.request) || state.phase !== 'prepare' || !youtubeTrailerActive(state)) return;
  clearTimeout(state.timer);
  if (!ok) return youtubeAttemptFailed(state, 'Не удалось подключить YouTube.');
  state.phase = 'loading';
  const frame = state.frame = trailerFrame($('#trl'));
  frame.title = 'YouTube';
  frame.onload = () => {
    if (!youtubeTrailerActive(state) || frame !== state.frame || state.phase === 'failed') return;
    if (state.phase === 'loading' && document.activeElement === $('#trlStatus')) frame.focus();
    youtubeTrailerMessage(state, { event:'listening' });
  };
  frame.src = `${YOUTUBE_EMBED_ORIGIN}/embed/${id}?autoplay=1&playsinline=1&rel=0&enablejsapi=1&origin=${encodeURIComponent(location.origin)}&luma_request=${state.request}`;
  state.sample = setInterval(() => youtubeTrailerMessage(state, { event:'listening' }), 500);
  youtubeTrailerStatus(state, state.connectText || 'Запускаем видео…');
  state.timer = setTimeout(() => {
    if (!youtubeTrailerActive(state) || state.phase !== 'loading' || frame !== state.frame) return;
    if (document.hidden) return youtubeAttemptFailed(state, 'Запуск видео приостановлен.', false);
    if (state.playerState === 2) {
      state.phase = 'tap';
      clearInterval(state.sample);
      youtubeTrailerStatus(state, 'Нажмите воспроизведение в плеере.');
      return;
    }
    if (state.profiles) return youtubeAttemptFailed(state, 'YouTube не начал воспроизведение. Повторите попытку.');
    clearInterval(state.sample);
    state.phase = 'slow';
    youtubeTrailerStatus(state, 'YouTube загружает видео дольше обычного. Можно подождать или повторить попытку.', true);
  }, state.profiles?.timeout(12000) ?? YOUTUBE_PLAY_TIMEOUT);
};

window.lumaYoutubePause = () => {
  const state = youtubeTrailer;
  if (!state || !youtubeTrailerActive(state)) return;
  if (state.phase === 'prepare' || state.phase === 'loading') {
    youtubeAttemptFailed(state, 'Запуск видео приостановлен.', false);
  } else youtubeTrailerMessage(state, {event:'command',func:'pauseVideo',args:[]});
};

function closeTrailer() {
  if (!window.trailerOpen()) return false;
  const box = $('#trl'), state = youtubeTrailer;
  youtubeTrailer = null;
  if (state) {
    clearTimeout(state.timer); clearInterval(state.sample);
    NATIVE?.clearYoutubeEmbed?.();
  }
  box.onkeydown = null;
  box.classList.add('hidden'); box.replaceChildren();
  if (state?.returnFocus?.isConnected) state.returnFocus.focus({ preventScroll: true });
  window.resumeDetailBackground?.();
  return true;
}
window.trailerBack = closeTrailer;

/* ---------- просмотр кадров на весь экран ---------- */
const LBX = { list: [], i: 0 };
function openLightbox(list, i) {
  LBX.list = list; LBX.i = i;
  let box = $('#lbx'); if (!box) { $('#stage').insertAdjacentHTML('beforeend', '<div id="lbx" class="hidden"><img id="lbxImg" alt=""><div id="lbxN"></div></div>'); box = $('#lbx'); }
  box.classList.remove('hidden'); lbxShow(0);
}
function lbxShow(d) { LBX.i = (LBX.i + d + LBX.list.length) % LBX.list.length; $('#lbxImg').src = LBX.list[LBX.i]; $('#lbxN').textContent = (LBX.i + 1) + ' / ' + LBX.list.length; }
window.lightboxOpen = () => !!$('#lbx') && !$('#lbx').classList.contains('hidden');
window.lightboxKey = (e) => { if (e.key === 'ArrowRight') lbxShow(1); else if (e.key === 'ArrowLeft') lbxShow(-1); else return false; e.preventDefault(); return true; };
window.lightboxBack = () => { const b = $('#lbx'); if (!b || b.classList.contains('hidden')) return false; b.classList.add('hidden'); return true; };

/* ---------- страница ---------- */
let DX = null;   // состояние открытой страницы
const preImg = (u) => new Promise((res) => { if (!u) return res(''); const i = new Image(); i.onload = () => res(u); i.onerror = () => res(''); i.src = u; });
function loadExactTitlePoster(art) {
  if (!art.exactTitlePoster) return Promise.resolve('');
  return art._titlePosterPromise ||= preImg(TMI(art.exactTitlePoster, 'w500')).then(url => {
    if (!url) delete art._titlePosterPromise;
    return url;
  });
}
async function cinemetaArt(imdb,kind) {
  if(!/^tt\d{5,12}$/.test(String(imdb||''))||!['tv','movie'].includes(kind))return null;
  try {const url='https://v3-cinemeta.strem.io/meta/'+(kind==='tv'?'series':'movie')+'/'+imdb+'.json',r=await fetch(tvPx(url,'Luma/2.16','',true),{signal:AbortSignal.timeout(6000)});if(!r.ok)return null;const m=(await r.json()).meta;if(m?.id!==imdb)return null;const safe=x=>{try{let u=new URL(x);return u.protocol==='https:'&&u.hostname==='images.metahub.space'?u.href:''}catch{return ''}};return {logo:safe(m.logo),background:safe(m.background)};}catch{return null;}
}
// данные TMDB, кадр, логотип и оценки грузятся заранее: страница показывается уже в готовом виде, но не дольше таймаута
async function detailsPrefetch(d) {
  if (!tmHas()) return null;
  const T = await tmFind(d).catch(() => null);
  if (!T) return null;
  if(T.imdb&&(!T.logo||!T.backdrop)){const art=await (T._cinemetaPromise ||= cinemetaArt(T.imdb,T.kind));T.cinemetaLogo=art?.logo||'';T.cinemetaBackdrop=art?.background||'';}
  if(T.logo)d._pauseLogo=TMI(T.logo,'w500');
  else if(T.cinemetaLogo)d._pauseLogo=T.cinemetaLogo;
  const [titlePoster] = await Promise.all([
    loadExactTitlePoster(T),
    preImg(T.backdrop ? TMI(T.backdrop, 'w1280') : T.cinemetaBackdrop||''), preImg(d._pauseLogo||''),
    T.kind === 'movie' ? lbRating(T.tmdb).catch(() => null) : null, omdbRatings(T.imdb).catch(() => null)
  ]);
  return titlePoster;
}
function tvEpisodeSources(d,seasons,season,episode,opts={}) {
  if (tvVodSupported(d)) {
    tvOpenVodSources(d,seasons,season,episode,{waitForLuma:true,fromStart:opts.fromStart});
    return;
  }
  pickDlg(episode ? `Сезон ${season} · серия ${episode}` : 'Источники просмотра', [
    {label:'VK Видео',open:() => chooseVk(d,seasons,season,episode)},
    {label:'Rutube',open:() => chooseRutube(d,seasons,season,episode)},
    {label:'Торренты',open:() => go('torrents',{id:d.id})}
  ], choice => choice.open());
}
function tvHasContinuity(record, kind) {
  return record && (record.external_ids?.wikidata_id ||
    (kind === 'movie' && record.belongs_to_collection?.id) ||
    (kind === 'tv' && record.seasons?.filter(season=>season.season_number > 0).length > 1));
}

const tvAnimeTitle = d => !!d._ao || [6,7].includes(Number(d.type));
const tvDetailsGenres = genres => [...new Set(Array.isArray(genres) ? genres.filter(genre => typeof genre === 'string' && genre.trim()).map(genre => genre.trim()) : [])]
  .map(genre => `<button class="chip genre f" tabindex="-1" data-genre="${esc(genre)}" data-k="g:${esc(genre)}">${esc(genre)}</button>`).join('');

function tvDetailsAnime(state) {
  if (!state.animeDetails) {
    state.animeDetails = tvAnimeOnTitle(state.d);
    state.animeDetails.then(detail => {
      if (!detail || DX !== state || !alive(state.token)) return;
      const host = $('#dGenres');
      if (host) {
        host.innerHTML = tvDetailsGenres(detail.genres);
        host.classList.toggle('hidden',!host.innerHTML);
      }
    },() => { state.animeDetails = null; });
  }
  return state.animeDetails;
}

async function renderDetails2(r, t) {
  view.innerHTML = '<div class="empty"><div class="spin"></div></div>';
  const item = await info(r.id);
  if (!alive(t)) return;
  // Playback flags belong to this opening, never to the cached catalogue entry.
  const d = {...item};
  const titlePoster = await Promise.race([detailsPrefetch(d), wait(3500)]);
  if (!alive(t)) return;
  if (titlePoster) d.poster = titlePoster;
  const inf = d.info || {}, seasons = seasonsOf(d), serial = seasons.length > 0;
  const {last, s0, e0} = tvDetailStart(d, seasons);
  if(d._ao) { const pref=tvAoWatchPref(d); if(last?.source==='reserve' || (!last && pref.mode==='reserve')) d._aoSource='reserve'; d._aoSelectedVoice=last?.voice||pref.voice||''; }
  if(last?.source==='rutube'&&/^[a-f0-9]{32}$/i.test(last.rutubeId||''))d._rutube={id:last.rutubeId,duration:last.rutubeDuration||0,voice:last.voice||'',season:last.season,episode:last.episode};
  if(last?.source==='vk'&&/^-?\d+_\d+$/.test(last.vkId||''))d._vk={id:last.vkId,season:last.season,episode:last.episode};
  const rsm = d._vk?sourceResumeInfo('vk',d._vk.id,d.id,serial?s0:null,serial?e0:null):d._rutube?sourceResumeInfo('rutube',d._rutube.id,d.id,serial?s0:null,serial?e0:null):resumeInfo(d.id,serial?s0:null,serial?e0:null);
  const kp = Number(d.kp_rating) || 0, im = Number(d.imdb_rating) || 0, sh = Number(d._ao?.rating) || 0;
  det = { d, seasons, serial, s0, e0 };
  DX = { d, inf, T: null, trailers: null, shots: [], recs: null, tab: '', token: t };
  const watch = rsm || (serial && last) ? 'Продолжить' + (tvVodSupported(d) ? '' : d._vk?' · VK Видео':d._rutube?' · Rutube':d._aoSource==='reserve' ? ' · резерв' : '') + (serial ? (d._ao&&seasons.length===1?` · серия ${e0}`:` · С${s0} Э${e0}`) : '') + (rsm ? ' · ' + fmtTime(rsm.t) : '') : 'Смотреть';
  const people = d.people || {};
  const genres = tvDetailsGenres(tvAnimeTitle(d) ? d._ao?.genres : inf.genre);
  const tabs = [['about', [6,7].includes(Number(d.type)) ? 'Об аниме' : Number(d.type)===4 ? 'О шоу' : [3,5].includes(Number(d.type)) || serial ? 'О сериале' : 'О фильме']];
  if (serial) tabs.push(['eps', 'Серии']);
  if (tvAnimeTitle(d)) {
    if (!d._ao || d._ao.franchise?.nodes?.length > 1) tabs.push(['franchise','Порядок франшизы']);
  } else if (tvHasContinuity(d._tmdb,d.kind)) tabs.push(['filmSeries','Порядок франшизы']);
  if (d._ao?.shikimori) tabs.push(['characters','Персонажи']);
  tabs.push(['trailers', 'Трейлеры']);
  if ((people.actors || []).length || (people.directors || []).length) tabs.push(['cast', 'Актёры']);
  tabs.push(['more', 'Похожее']);
  view.innerHTML = `<div class="page"><div class="dbg" id="dbg"></div><div class="dshade"></div><div class="det"><div class="dp"><img src="${esc(titlePoster || posterOf(d))}" alt="" onerror="detPoster(this)"></div><div class="di">
    <div class="ty">${esc(TYPES[d.type] || '')}${inf.age ? ' · ' + esc(inf.age) + '+' : ''}</div>
    <h1 id="dTitle">${esc(d.name)}</h1>${d._ao && /\[(?:ТВ|TV)[^\]]+\]/i.test(d.name||'')?`<div class="anime-edition">${esc(d.name)}</div>`:''}<div class="orig">${esc(d.origin_name || inf.name_eng || '')}</div>
    <div class="meta"><span>${d.year || ''}</span>${inf.time ? `<span>•</span><span>${esc(inf.time)}</span>` : ''}${serial && !(d._ao&&seasons.length===1) ? `<span>•</span><span>${seasons.length} сез.</span>` : ''}
      ${(inf.country || []).slice(0, 2).map((c) => `<span class="c">${esc(c)}</span>`).join('')}${d.quality ? `<span class="c">${esc(d.quality)}</span>` : ''}</div>
    ${d._ao?.nextEpisodeAt && Date.parse(d._ao.nextEpisodeAt)>Date.now() ? '<div class="ao-air" id="aoAir"><b>Следующая серия</b><span></span></div>' : ''}
    ${serial&&!d._ao&&![6,7].includes(Number(d.type))?'<div id="dSeriesAir"></div>':''}
    <div class="genres${genres ? '' : ' hidden'}" id="dGenres">${genres}</div>
    <div class="rates" id="dRates">${kp ? rateChip('kp', rateCls(kp), kp.toFixed(1), 'Кинопоиск') : ''}${im ? rateChip('imdb', rateCls(im), im.toFixed(1), 'IMDb') : ''}${sh ? rateChip('shikimori', rateCls(sh), sh.toFixed(1), 'Shikimori') : ''}</div>
    <div class="btns"><button class="btn primary mini f" tabindex="-1" data-act="watch" data-k="watch">${ico('play')}<span class="lbl">${esc(watch)}</span></button>
      ${tvVodSupported(d) ? tvVodSourceButton(d,s0,e0) : ''}
      ${rsm ? `<button class="btn mini f" tabindex="-1" data-act="start" data-k="start">${ico('restart')}<span class="lbl">С начала</span></button>` : ''}
      ${d._ao && (d._aoSource==='reserve'||d._rutube||d._vk) && d._ao.selfHosted?.available ? '<button class="btn mini f" tabindex="-1" data-act="aoPrimary" data-k="ao-primary" aria-label="AnimeOn 2.0">' + ico('animePlayer') + '<span class="lbl">AnimeOn 2.0</span></button>' : ''}
      ${!tvVodSupported(d) && !d._ao && (!d._tmdb || d.iframe_uri) && (d._rutube||d._vk) ? '<button class="btn mini f" tabindex="-1" data-act="mainPlayer" data-k="main-player" aria-label="Основной плеер">' + ico('play') + '<span class="lbl">Основной плеер</span></button>' : ''}
      ${d._ao && d._ao.voiceNames?.length ? '<button class="btn mini f" tabindex="-1" data-act="aoReserve" data-k="reserve" aria-label="Резервный плеер">' + ico('reservePlayer') + '<span class="lbl">Резерв</span></button>' : ''}
      ${tvVodSupported(d) ? '' : `<button class="btn mini f" tabindex="-1" data-act="vk" data-k="vk" aria-label="VK Видео"><img class="rutube-logo" src="platforms/vk-video.svg" alt=""><span class="lbl">VK Видео</span></button>
      <button class="btn mini f" tabindex="-1" data-act="rutube" data-k="rutube" aria-label="Rutube"><img class="rutube-logo" src="platforms/rutube-icon.svg" alt=""><span class="lbl">Rutube</span></button>`}
      <button class="btn mini f" tabindex="-1" data-act="trailer" data-k="trailer">${ico('trailer')}<span class="lbl">Трейлер</span></button>
      <button class="btn mini f" tabindex="-1" data-act="torrents" data-k="torrents">${ico('torrent')}<span class="lbl">Торренты</span></button>
      <button class="btn mini f ${isFav(d.id) ? 'on' : ''}" tabindex="-1" data-act="fav" data-k="fav">${ico('heart')}<span class="lbl">${isFav(d.id) ? 'В избранном' : 'В избранное'}</span></button></div></div></div>
    <div class="dtabs" id="dTabs">${tabs.map(([k, l]) => `<button class="chip f" tabindex="-1" data-dtab="${k}" data-k="tab:${k}" aria-pressed="false">${l}</button>`).join('')}</div>
    <div id="dPanel" class="dpanel"></div></div>`;
  ($('[data-act=watch]') || $('.btns .f'))?.focus({ preventScroll: true });
  if (tvAnimeTitle(d) && !d._ao) tvDetailsAnime(DX);
  if($('#aoAir')) { const target=Date.parse(d._ao.nextEpisodeAt), tick=()=>{const el=$('#aoAir span');if(!alive(t)||!el){clearInterval(timer);return;}const n=Math.max(0,Math.ceil((target-Date.now())/1000));if(!n){el.textContent='Время выхода наступило';clearInterval(timer);return;}const days=Math.floor(n/86400),hours=Math.floor(n/3600)%24,mins=Math.floor(n/60)%60,secs=n%60;el.textContent=days+' д · '+String(hours).padStart(2,'0')+' ч · '+String(mins).padStart(2,'0')+' мин · '+String(secs).padStart(2,'0')+' сек';};const timer=setInterval(tick,1000);tick();}
  if($('#dSeriesAir')&&typeof tvSeriesSchedule==='function'){
    tvSeriesSchedule(d).then(next=>{if(!alive(t)||!DX||DX.token!==t||!next||next.none)return;const day=premiereDay(next.date),slot=$('#dSeriesAir');if(!slot||day===null||day<premiereToday())return;
      slot.innerHTML=`<div class="series-air-tv"><div><b>Следующая серия</b><span>${esc(next.season)} сезон · ${esc(next.episode)} серия · ${esc(new Date(day).toLocaleDateString('ru-RU',{day:'numeric',month:'long',year:'numeric'}))}</span><small>Дата эфира по TMDB · озвучка может появиться позже</small></div><strong></strong></div>`;
      const update=()=>{const el=$('#dSeriesAir strong');if(!alive(t)||!el){clearInterval(timer);return;}const days=Math.max(0,Math.round((day-premiereToday())/86400000));el.textContent=days?'Через '+days+' '+plural(days,'день','дня','дней'):'Сегодня';};const timer=setInterval(update,60000);update();
    }).catch(()=>{});
  }
  const enhancement=detailsEnhance(d, t);
  if (d._tmdb) {
    d._lumaLookup = tmdbLumaSource(d).catch(() => null);
    d._lumaLookup.then(source => {
      if (!source || !alive(t) || DX?.d !== d) return;
      d.iframe_uri = source.iframe_uri;
      d._lumaEpisodes = source.episodes;
      const button = $('[data-act=source]');
      if (button) button.innerHTML = tvVodSourceLabel(d,s0,e0);
    });
  }
  if(r.detailTab==='more'&&!d._ao){await enhancement;if(!alive(t)||!DX||DX.token!==t)return;}
  const requestedTab = tvAnimeTitle(d) && r.detailTab === 'filmSeries' ? 'franchise' : r.detailTab;
  const tabLoad=selectTab(tabs.some(([key])=>key===requestedTab) ? requestedTab : serial && last?.season ? 'eps' : 'about');
  if (r.autoplay) {
    delete r.autoplay;
    const button = $('[data-act=watch]');
    if (button) button.click();
  }
  if(window.startDetailBackground)window.startDetailBackground(d,t);
  if(r.detailTab && tabLoad?.then)await tabLoad;
}

function selectTab(k) {
  if (!DX || DX.tab === k) return;
  DX.tab = k;
  $$('#dTabs .chip').forEach((b) => {const on=b.dataset.dtab===k;b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on));});
  const p = $('#dPanel'); if (!p) return;
  return (PANELS[k] || PANELS.about)(p);
}

// Данные постера могут ещё загружаться. Поиск Rutube запускаем сразу, а для
// YouTube ждём то же сопоставление TMDB, которое уже запрошено карточкой.
function detailTrailers(state) {
  if (state.trailers) return state.trailers;
  const {d,inf} = state;
  state.trailers = findTrailers({
    name:d.name, origin:d.origin_name || inf.name_eng, year:d.year, anime:!!d._ao || [6,7].includes(Number(d.type)),
    match() {
      const card = tmdbCardIdentity(d.id);
      if (card) return {tmdb:card.id,kind:card.kind};
      return state.T?.tmdb ? state.T : tmFind(d);
    }
  }).then(items => {
    // Временный сбой TMDB не должен прятать YouTube до закрытия карточки.
    if (!items.some(item => item.src === 'YouTube')) state.trailers = null;
    return items;
  });
  return state.trailers;
}

const PANELS = {
  async characters(p) {
    const token=DX.token,id=String(DX.d._ao?.shikimori||'');p.innerHTML='<div class="empty"><div class="spin"></div></div>';
    try {
      if(!/^\d{1,9}$/.test(id))throw Error('id');
      const r=await fetch(tvPx('https://shikimori.io/api/animes/'+id+'/roles','Luma/1.0','',true),{signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error('http');const data=await r.json();if(!Array.isArray(data))throw Error('data');
      if(!DX||DX.token!==token||DX.tab!=='characters')return;
      DX.characters=data.filter(x=>x.character?.id).map(x=>({id:x.character.id,name:x.character.russian||x.character.name,image:x.character.image?.preview&&!/\/assets\/globals\/missing_/i.test(x.character.image.preview)?'https://shikimori.io'+x.character.image.preview:'',role:(x.roles||[]).includes('Main')?'Главный персонаж':'Персонаж'}));
      p.innerHTML=DX.characters.length?'<div class="tv-detail-section"><span class="person-kicker">SHIKIMORI</span><h2>Персонажи</h2><small>'+DX.characters.length+' '+plural(DX.characters.length,'персонаж','персонажа','персонажей')+'</small></div><div class="tv-character-grid">'+DX.characters.map((x,i)=>`<button class="tv-character f" tabindex="-1" data-character="${i}" data-k="character:${i}"><span class="tv-character-art"><span class="tv-character-placeholder">Нет изображения</span>${x.image?`<img loading="lazy" src="${esc(tvPx(x.image))}" alt="" onerror="this.remove()">`:''}</span><b>${esc(x.name||'Персонаж')}</b><small>${esc(x.role)}</small></button>`).join('')+'</div>':'<div class="empty">Персонажей пока нет</div>';
    }catch{if(DX&&DX.token===token&&DX.tab==='characters')p.innerHTML='<div class="empty">Не удалось загрузить персонажей Shikimori. Попробуйте позже.</div>';}
  },
  async franchise(p) {
    const state = DX;
    let f = state.d._ao?.franchise;
    if (!state.d._ao) {
      p.innerHTML = '<div class="empty"><div class="spin"></div></div>';
      const inPanel = () => DX === state && alive(state.token) && state.tab === 'franchise';
      try {
        f = (await tvDetailsAnime(state))?.franchise;
      } catch {
        if (inPanel()) p.innerHTML = '<div class="empty"><b>Не удалось загрузить франшизу AnimeOn</b><button class="btn f" tabindex="-1" data-anime-franchise-retry="1" data-k="franchise:anime-retry">Повторить</button></div>';
        return;
      }
      if (!inPanel()) return;
    }
    const nodes=(f?.nodes||[]).filter(x=>x.id!=null).slice().sort((a,b)=>(Number(a.date)||Infinity)-(Number(b.date)||Infinity)||(Number(a.year)||Infinity)-(Number(b.year)||Infinity));
    if(nodes.length < 2){p.innerHTML='<div class="empty">В AnimeOn нет связанных частей</div>';return;}
    const byId=new Map(nodes.map(x=>[String(x.id),x])), edges=new Map(nodes.map(x=>[String(x.id),new Set()]));
    for(const link of f.links||[]){let from=String(link.sourceId),to=String(link.targetId);if(link.relation==='prequel')[from,to]=[to,from];else if(link.relation!=='sequel')continue;if(byId.has(from)&&byId.has(to))edges.get(from).add(to);}
    const connected=new Set([String(f.currentId)]);let changed=true;
    while(changed){changed=false;for(const [from,targets] of edges)for(const to of targets)if(connected.has(from)||connected.has(to)){if(!connected.has(from)||!connected.has(to))changed=true;connected.add(from);connected.add(to);}}
    const remaining=nodes.filter(x=>connected.has(String(x.id))), primary=[];
    while(remaining.length){const ids=new Set(remaining.map(x=>String(x.id)));const next=remaining.find(x=>![...ids].some(id=>edges.get(id)?.has(String(x.id))))||remaining[0];primary.push(next);remaining.splice(remaining.indexOf(next),1);}
    const side=nodes.filter(x=>!connected.has(String(x.id))),done=S.extra?.done||{};
    const progress=x=>{if(!x.slug)return {total:0,count:0,started:false,finished:false};const id='ao:'+x.slug,total=Math.max(0,Math.floor(Number(x.eps)||0));const linked=(S.history||[]).filter(h=>h.aoSlug===x.slug||String(h.id)===id);const entries=[done[id+':1'],...linked.filter(h=>h.id!=null&&h.season).map(h=>done[h.id+':'+h.season])];const count=new Set(entries.flatMap(a=>Array.isArray(a)?a:[]).map(Number).filter(n=>Number.isInteger(n)&&n>0&&(!total||n<=total))).size;return {total,count,started:linked.length>0,finished:total>0&&count>=total};};
    const label=x=>{const v=progress(x);return v.finished?'Все доступные серии просмотрены · '+v.count+' из '+v.total:v.count?(v.total?'Досмотрено серий: '+v.count+' из '+v.total:'Досмотрено серий: '+v.count):v.started?'Начато':'';};
    const trackable=nodes.filter(x=>x.inBase&&x.slug&&Number(x.eps)>0),finished=trackable.filter(x=>progress(x).finished).length;
    const kinds = {tv:'ТВ-сериал',movie:'Фильм',ova:'OVA',ona:'ONA',special:'Спецвыпуск',tv_special:'Спецвыпуск',music:'Клип'};
    const cards = items => items.map(x => {
      const meta = [x.year,kinds[x.kind],String(x.id) === String(f.currentId) ? 'Вы здесь' : ''];
      if (x.inBase && x.slug) return cardHTML({id:'ao:'+x.slug,type:/^(movie|music)$/i.test(x.kind)?6:7,name:x.name,poster:x.poster,year:x.year},'franchise:'+x.id,{sub:[...meta,label(x)].filter(Boolean).join(' · ')});
      return `<div class="card franchise-unavailable"><div class="poster">${x.poster?`<img loading="lazy" src="${esc(x.poster)}" alt="">`:''}<div class="ph">Нет на AnimeOn</div></div><div class="t">${esc(x.name||'Без названия')}</div><div class="s">${esc([...meta,'Нет на AnimeOn'].filter(Boolean).join(' · '))}</div></div>`;
    }).join('');
    p.innerHTML=`<h3 class="ph3">Франшиза</h3><p class="sub">${nodes.length} ${plural(nodes.length,'тайтл','тайтла','тайтлов')} · AnimeOn${trackable.length?' · все доступные серии просмотрены: '+finished+' из '+trackable.length+' частей':''}</p>`+(primary.length?'<h3 class="ph3">Связанные продолжения</h3><div class="track">'+cards(primary)+'</div>':'')+(side.length?'<h3 class="ph3">Другие части франшизы</h3><div class="track">'+cards(side)+'</div>':'')+'<p class="sub">Порядок продолжений основан на связях AnimeOn. Прогресс учитывает досмотренные доступные серии; другие части могут быть ответвлениями.</p>';hookImages(p);
  },
  about(p) {
    const { d, inf } = DX;
    const facts = [dFact('Премьера', inf.premier_rus || inf.premier), dFact('Режиссёр', dList(inf.director)), dFact('Сценарий', dList(inf.screenwriter)), dFact('Продюсеры', dList(inf.producer).slice(0, 120)), dFact('Оператор', dList(inf.operator)), dFact('Композитор', dList(inf.composer)), dFact('Бюджет', inf.budget), dFact('Рейтинг MPAA', inf.rate_mpaa)].join('');
    p.innerHTML = `<div class="blk f" tabindex="-1" data-k="abt"><p class="desc2">${esc(inf.description || DX.T?.overview || 'Описание пока не добавили.')}</p></div>
      ${facts ? `<div class="facts f" tabindex="-1" data-k="facts">${facts}</div>` : ''}
      ${(d._ao?.highlights || []).length ? `<h3 class="ph3">Особенности</h3><div class="ao-highlights">${d._ao.highlights.map(x=>`<div class="ao-highlight"><i></i><span>${esc(x)}</span></div>`).join('')}</div>` : ''}
      ${(d._ao?.faq || []).length ? `<h3 class="ph3">Частые вопросы</h3><div class="ao-faq">${d._ao.faq.map((x,i)=>`<div class="ao-faq-item"><button class="ao-faq-question f" tabindex="-1" data-aofaq="${i}" data-k="aofaq:${i}" aria-expanded="false"><span>${esc(x.question)}</span><i>⌄</i></button><div class="ao-faq-answer hidden">${esc(x.answer)}</div></div>`).join('')}</div>` : ''}
      ${(inf.trivia || []).length ? `<h3 class="ph3">Интересные факты</h3>${inf.trivia.slice(0, 6).map((x, i) => `<div class="blk triv f" tabindex="-1" data-k="tv${i}">${esc(x)}</div>`).join('')}` : ''}`;
  },
  eps(p) {
    p.innerHTML = '<div class="tv-detail-section"><span class="person-kicker">ДЛЯ ПРОСМОТРА</span><h2>Серии</h2></div><div class="eps2"><div class="seasons" id="dSeasons"></div><div class="epgrid" id="dEps"></div></div>';
    paintEps($('#dSeasons'), $('#dEps'), det.s0, 'd');
  },
  async trailers(p) {
    p.innerHTML = '<div class="empty" style="padding:40px"><div class="spin"></div></div>';
    const state = DX, render = state.trailerRender = Symbol();
    const list = await detailTrailers(state);
    if (DX !== state || !alive(state.token) || state.tab !== 'trailers' || state.trailerRender !== render) return;
    state.trList = list;
    p.innerHTML = list.length ? `<div class="trailers">${list.map((x, i) => `<div class="tr f" tabindex="-1" data-trailer="${i}" data-k="tr${i}"><div class="th"><img loading="lazy" src="${esc(x.thumb)}" alt=""><i>▶</i></div><b>${esc(x.title)}</b><small>${esc(x.src)}</small></div>`).join('')}</div>` : '<div class="empty" style="padding:50px 0;text-align:left"><b>Трейлеров пока нет</b></div>';
  },
  cast(p) {
    const people = DX.d.people || {};
    const row = (list, heading, type, layout) => list.length ? `<section class="tv-cast-section"><h2>${heading}</h2><div class="${layout}">${list.map(x => `<button class="tv-cast-card f" tabindex="-1" ${x.tmdb?'data-tmdbp':'data-pid'}="${esc(x.id)}" data-k="cast:${type}:${esc(x.id)}"><span class="tv-cast-art">${x.avatar_url?`<img loading="lazy" src="${esc(x.avatar_url)}" alt="">`:`<span>${esc((x.name||'?')[0])}</span>`}</span><span class="tv-cast-copy"><b>${esc(x.name)}</b>${x.characters?.length ? `<small>${esc(x.characters.join(', '))}</small>` : ''}</span></button>`).join('')}</div></section>` : '';
    p.innerHTML = row(people.directors || [],'Режиссёры','director','track tv-directors') + row(people.actors || [],'Актёры','actor','tv-cast-grid');
  },
  async filmSeries(p) {
    const state = DX, source = state.d._tmdb || state.T?.record;
    const kind = state.d.kind || state.T?.kind;
    if (!source || !['movie','tv'].includes(kind)) return;
    const record = { ...source, media_type: kind };
    const here = 'tmdb:' + kind + ':' + record.id;
    const inPanel = () => alive(state.token) && DX === state && state.tab === 'filmSeries';
    const seasonList = (record.seasons || []).filter(season => season.season_number > 0 &&
      det.seasons.some(item => Number(item.season) === season.season_number)).sort((a,b) => a.season_number-b.season_number);
    const seasonArt = (season, current) => {
      const year = String(season.air_date || '').slice(0,4);
      const image = season.poster_path ? TMI(season.poster_path,'w342') : posterOf(state.d);
      return `<button class="card f tv-continuity-season${current ? ' tv-continuity-current' : ''}" type="button" tabindex="-1" data-franchise-season="${season.season_number}" data-k="franchise:season:${season.season_number}"><span class="poster">${image ? `<img src="${esc(image)}" alt="" loading="lazy">` : ''}<span class="tv-continuity-order">${season.season_number}</span></span><span class="t">${esc(season.name || 'Сезон ' + season.season_number)}</span><small class="s">${esc([year, season.episode_count ? plural(season.episode_count,'серия','серии','серий') : ''].filter(Boolean).join(' · '))}</small></button>`;
    };
    const writeSection = (name, body, label = '') => body ? `<section class="tv-continuity-section"><div class="tv-continuity-title"><h2>${esc(name)}</h2>${label ? `<span>${esc(label)}</span>` : ''}</div><div class="track">${body}</div></section>` : '';
    const groupCards = (items, numbered = true) => items.map((item,index) =>
      `<div class="tv-continuity-entry${item.id === here ? ' tv-continuity-current' : ''}">${numbered ? `<span class="tv-continuity-order">${index+1}</span>` : ''}${cardHTML(item,'franchise:' + item.id,{sub:[item.year,item.id === here ? 'Вы здесь' : ''].filter(Boolean).join(' · ')})}</div>`).join('');
    const foundations = writeSection('Сезоны по порядку',seasonList.map(season=>seasonArt(season,Number(det.s0)===season.season_number)).join(''));
    p.innerHTML = foundations + '<div id="tvContinuityCore"></div><div id="tvContinuityRelated"><div class="empty"><div class="spin"></div></div></div>';
    const load = options => window.lumaContinuity.load(record,tmdb,tmdbCard,options);
    try {
      const base = await (state.continuityCore ||= load({ includeRelated:false }));
      if (!inPanel()) return;
      if (base.core?.items.length > 1) $('#tvContinuityCore',p).innerHTML = writeSection(base.core.name || 'Порядок выхода',groupCards(base.core.items),base.core.label);
      const data = await (state.continuity ||= load());
      if (!inPanel()) return;
      const groups = data.groups.map(group => writeSection(group.name || 'Отдельная серия фильмов',groupCards(group.items),group.label)).join('');
      const related = writeSection('Связанные фильмы и сериалы',groupCards(data.related.map(x=>x.item),false));
      $('#tvContinuityRelated',p).innerHTML = groups || related ? `<h2 class="tv-continuity-heading">Параллельные проекты</h2>${groups}${related}` : (!foundations && !$('#tvContinuityCore',p).innerHTML ? '<div class="empty">Подтверждённых частей пока нет</div>' : '');
      hookImages(p);
    } catch {
      state.continuityCore = state.continuity = null;
      if (inPanel()) $('#tvContinuityRelated',p).innerHTML = '<div class="empty"><b>Не удалось загрузить франшизу</b><button class="btn f" tabindex="-1" data-franchise-retry="1" data-k="franchise:retry">Повторить</button></div>';
    }
  },
  async more(p) {
    const { d, inf } = DX, tok = DX.token;
    if(d._ao){
      p.innerHTML='<div class="empty"><div class="spin"></div></div>';
      let result;try{result=await aoCall('similar',d._ao.shikimori);}catch{result={error:'NETWORK'};}
      if(!DX||DX.token!==tok||DX.tab!=='more')return;
      if(result?.error && result.error!=='BAD_ID'){p.innerHTML='<div class="empty"><b>Не удалось загрузить похожее аниме</b><button class="btn f" tabindex="-1" data-more-retry="1" data-k="more:retry">Повторить</button></div>';return;}
      const parts=new Set([d._ao.slug,...(d._ao.franchise?.nodes||[]).map(x=>x.slug)].filter(Boolean));
      const items=(result?.items||[]).filter(x=>!parts.has(x.slug)).map(aoCompactToTv);
      p.innerHTML=items.length?`<h3 class="ph3">Похожие аниме · Shikimori</h3><div class="track">${items.map(x=>cardHTML(x,'sm:'+x.id,{orig:true})).join('')}</div>`:'<div class="empty">Похожих аниме пока не найдено</div>';
      hookImages(p);return;
    }
    p.innerHTML = '<div id="partsWrap"></div><div id="simWrap"><div class="empty" style="padding:40px"><div class="spin"></div></div></div>';
    const parts = (d.parts || []).filter((id) => id !== d.id);
    if (parts.length) {
      Promise.all(parts.map((id) => info(id).catch(() => null))).then((arr) => {
        const w = $('#partsWrap'); const list = arr.filter(Boolean); if (!w || !DX || DX.token !== tok || !list.length) return;
        w.innerHTML = `<h3 class="ph3">Другие части</h3><div class="track">${list.map((x) => cardHTML(x, 'pt:' + x.id)).join('')}</div>`; hookImages(w);
      });
    }
    // рекомендации TMDB, если их достаточно; иначе подбираем по жанрам, рейтингу и году
    const recs = await (DX.recsP || Promise.resolve(null));
    if (!DX || DX.token !== tok || DX.tab !== 'more') return;
    const w = $('#simWrap'); if (!w) return;
    if (recs?.length) { w.innerHTML = `<h3 class="ph3">Рекомендуют зрители</h3><div class="track">${recs.map((x) => cardHTML(x, 'rc:' + x.id)).join('')}</div>`; hookImages(w); return; }
    if (d._tmdb) { w.innerHTML = '<div class="empty">Похожих работ в TMDB пока нет</div>'; return; }
    const cats = { 1: 'films', 2: 'cartoons', 3: 'series', 4: 'tvshows', 5: 'cartoon_series', 6: 'anime_films', 7: 'anime_series' }[d.type] || 'films';
    const gens = (inf.genre || []).slice(0, 3).map((g) => g[0].toUpperCase() + g.slice(1));
    let pool = [];
    try {
      const lists = await Promise.all((gens.length ? gens : ['']).map((g) => catalog({ cat: cats, limit: 60, sort: 'kp', genre: g }).catch(() => [])));
      const byId = new Map();
      for (const l of lists) for (const x of l) { const o = byId.get(x.id); if (o) o.hits++; else byId.set(x.id, { x, hits: 1 }); }
      const kp0 = Number(d.kp_rating) || Number(d.imdb_rating) || 7, y0 = Number(d.year) || 2000;
      pool = [...byId.values()].map(({ x, hits }) => { const kp = Number(x.kp_rating) || Number(x.imdb_rating) || 0; return { x, score: hits * 3 - Math.abs(kp - kp0) * 1.5 - Math.abs((x.year || y0) - y0) / 8 - (kp ? 0 : 3) }; }).sort((a, b) => b.score - a.score).map((q) => q.x);
    } catch {}
    const sim = pool.filter((x) => x.id !== d.id && !parts.includes(x.id)).slice(0, 18);
    if (!DX || DX.token !== tok || DX.tab !== 'more') return;
    w.innerHTML = sim.length ? `<h3 class="ph3">Вам может понравиться</h3><div class="track">${sim.map((x) => cardHTML(x, 'sm:' + x.id)).join('')}</div>` : '';
    hookImages(w);
  }
};

/* дополнительные данные: кадры, логотип, оценки, рекомендации */
async function detailsEnhance(d, t) {
  if (!tmHas()) { DX.recsP = Promise.resolve(null); return; }
  let T; try { T = await tmFind(d); } catch { T = null; }
  if (!DX || DX.token !== t || !alive(t)) return;
  if (!T) { DX.recsP = Promise.resolve(null); return; }
  if(T.imdb&&(!T.logo||!T.backdrop)){const art=await (T._cinemetaPromise ||= cinemetaArt(T.imdb,T.kind));if (!DX || DX.token !== t || !alive(t)) return;T.cinemetaLogo=art?.logo||'';T.cinemetaBackdrop=art?.background||'';}
  DX.T = T; DX.shots = T.shots || [];
  loadExactTitlePoster(T).then(url => {
    if (!url || DX?.d !== d || !alive(t)) return;
    d.poster = url;
    const poster = $('.det .dp img');
    if (poster && poster.src !== url) poster.src = url;
  });
  if (!tvAnimeTitle(d) && tvHasContinuity(T.record,T.kind) && !$('[data-dtab=filmSeries]')) {
    $('#dTabs [data-dtab=trailers]')?.insertAdjacentHTML('beforebegin','<button class="chip f" tabindex="-1" data-dtab="filmSeries" data-k="tab:filmSeries" aria-pressed="false">Порядок франшизы</button>');
    if (route.detailTab === 'filmSeries') selectTab('filmSeries');
  }
  if(DX.tab==='about'&&!DX.inf.description&&T.overview){const panel=$('#dPanel .desc2');if(panel)panel.textContent=T.overview;}
  if (T.backdrop || T.cinemetaBackdrop) { const u = T.backdrop ? TMI(T.backdrop, 'w1280') : T.cinemetaBackdrop, im = new Image(); im.onload = () => { const b = $('#dbg'); if (b && alive(t)) { b.style.backgroundImage = `url("${u}")`; b.classList.add('on'); } }; im.src = u; }
  if (T.logo || T.cinemetaLogo) { d._pauseLogo=T.logo?TMI(T.logo,'w500'):T.cinemetaLogo;if(window.npActive?.()&&String(NP.d?.id)===String(d.id)){NP.d._pauseLogo=d._pauseLogo;npPaintPause(NP.st);}if(playerOpen()&&String(playing?.d?.id)===String(d.id)){playing.d._pauseLogo=d._pauseLogo;window.sendReservePauseInfo?.();} const h = $('#dTitle'); if (h) { const img = new Image(); img.className = 'logo-img'; img.alt = d.name; img.onload = () => { if (alive(t)) { h.textContent = ''; h.appendChild(img); h.classList.add('has-logo'); } }; img.src = d._pauseLogo; } }
  // вкладка «Кадры» появляется, когда есть что показать
  if (DX.shots.length > 1 && !$('[data-dtab=shots]')) {
    $('#dTabs [data-dtab=more]')?.insertAdjacentHTML('beforebegin', '<button class="chip f" tabindex="-1" data-dtab="shots" data-k="tab:shots" aria-pressed="false">Кадры</button>');
    PANELS.shots = (p) => { p.innerHTML = `<div class="track shots2">${DX.shots.map((b, i) => `<div class="shot f" role="button" aria-label="Кадр ${i + 1} из ${DX.shots.length}" tabindex="-1" data-shotbig="${i}" data-k="sh${i}"><img loading="lazy" src="${esc(TMI(b, 'w780'))}" alt=""></div>`).join('')}</div>`; $$('.shots2 img').forEach((im) => { im.onerror = () => { if (!im.dataset.r) { im.dataset.r = 1; setTimeout(() => { im.src = im.src; }, 2500); } else im.closest('.shot')?.remove(); }; }); };
  }
  DX.recsP = Promise.resolve((T.recs || []).filter(x => x.poster_path).map(x => tmdbCard(x,T.kind)).filter(x => x && x.id !== d.id && Number(x.tmdbId) !== T.tmdb));
  // оценки: TMDB, Letterboxd, Rotten Tomatoes, Metacritic
  const box = () => ($('#dRates') && alive(t) ? $('#dRates') : null);
  if (T.vote) box()?.insertAdjacentHTML('beforeend', rateChip('tmdb', rateCls(T.vote), T.vote.toFixed(1), 'TMDB'));
  if (T.kind === 'movie') lbRating(T.tmdb).then((o) => { if (o && box()) box().insertAdjacentHTML('beforeend', rateChip('lb', rateCls(o.value * 2), o.value.toFixed(1), 'Letterboxd')); });
  omdbRatings(T.imdb).then((o) => {
    if (!o || !box()) return;
    if (o.rt) box().insertAdjacentHTML('beforeend', rateChip('rt', o.rt >= 60 ? 'hi' : 'lo', o.rt + '%', 'Rotten Tomatoes'));
    if (o.mc) box().insertAdjacentHTML('beforeend', rateChip('mc', o.mc >= 61 ? 'hi' : o.mc >= 40 ? 'mid' : 'lo', o.mc, 'Metacritic'));
  }).catch(() => {});
}

/* ---------- клики и фокус ---------- */
document.addEventListener('click', (e) => {
  const el = e.target.closest('.f'); if (!el || route.name !== 'details') return;
  if (el.dataset.franchiseSeason) {
    const {s0, e0} = tvDetailStart(det.d, det.seasons, el.dataset.franchiseSeason);
    det.s0 = s0;
    det.e0 = e0;
    selectTab('eps');
    $('[data-dtab="eps"]')?.focus({preventScroll:true});
    return;
  }
  if (el.dataset.franchiseRetry) { DX.tab = ''; selectTab('filmSeries'); return; }
  if (el.dataset.animeFranchiseRetry) { $('[data-dtab=franchise]')?.focus({preventScroll:true}); DX.tab = ''; selectTab('franchise'); return; }
  if(el.dataset.moreRetry){$('[data-dtab="more"]')?.focus({preventScroll:true});DX.tab='';selectTab('more');return;}
  if (el.dataset.dtab) { selectTab(el.dataset.dtab); return; }
  if (el.dataset.character !== undefined && DX.tab==='characters') { openTvCharacter(Number(el.dataset.character)); return; }
  if (el.dataset.genre) { topLevel('section', { sec: SEC_BY_TYPE_TV[DX.d.type] || 'films', genre: el.dataset.genre }); return; }
  if (el.dataset.pid) { go('person', { lift: el.dataset.pid }); return; }
  if (el.dataset.trailer) { const x = DX.trList?.[+el.dataset.trailer]; if (x) openTrailer(x); return; }
  if (el.dataset.shotbig) { openLightbox(DX.shots.map((b) => TMI(b, 'w1280')), +el.dataset.shotbig); return; }
  if (el.dataset.act === 'torrents') { go('torrents', { id: DX.d.id }); return; }
  if (el.dataset.act === 'trailer') {
    const state = DX, tab = state?.tab;
    if (!state || state.openingTrailer) return;
    state.openingTrailer = true;
    el.style.opacity = .6;
    detailTrailers(state).then(list => {
      state.openingTrailer = false;
      el.style.opacity = 1;
      if (DX !== state || !alive(state.token) || state.tab !== tab || !el.isConnected) return;
      if (list.length) openTrailer(list[0]);
      else toast('Трейлера пока нет');
    });
  }
});
let tabT = 0;
document.addEventListener('focusin', (e) => {
  const el = e.target.closest?.('.f'); if (!el || route.name !== 'details') return;
  // вкладка открывается только по OK: раньше она переключалась сама, пока курсор просто проезжал по вкладкам (и грузила трейлеры из сети)
  if (el.dataset.dtab) clearTimeout(tabT);
});
window.RENDER.details = renderDetails2;

async function openTvCharacter(index) {
  const item=DX?.characters?.[index];if(!item)return;const key=String(item.id);
  dlg(`<div class="tv-character-detail" data-character-detail="${esc(key)}"><div class="tv-character-detail-art"><span class="tv-character-placeholder">Нет изображения</span>${item.image?`<img src="${esc(tvPx(item.image.replace('/preview/','/original/')))}" alt="" onerror="this.remove()">`:''}</div><div class="tv-character-main"><div class="tv-character-header"><p class="tv-character-label">ПЕРСОНАЖ · SHIKIMORI</p><h2>${esc(item.name||'Персонаж')}</h2></div><div class="tv-character-desc f" tabindex="-1" data-k="character:description">Загружаем описание…</div><div class="tv-character-footer"><span>Описание может содержать спойлеры<br><i class="tv-character-scroll-hint" hidden>↑↓ Прокрутить описание</i></span><button class="btn f" tabindex="-1" data-character-close="1" data-k="character:close">Закрыть</button></div></div></div>`);
  $('#modal').dataset.returnCharacter=String(index);
  $('[data-character-close]')?.focus({preventScroll:true});
  try {const r=await fetch(tvPx('https://shikimori.io/api/characters/'+encodeURIComponent(key),'Luma/1.0','',true),{signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error('http');const x=await r.json(),root=$('[data-character-detail="'+key+'"]');if(!root||$('#modal').classList.contains('hidden'))return;const parsed=new DOMParser().parseFromString(x.description_html||x.description||'','text/html');parsed.querySelectorAll('.b-spoiler_block,.b-spoiler').forEach(y=>y.remove());parsed.querySelectorAll('br').forEach(y=>y.replaceWith('\n'));const text=parsed.body.textContent.trim(),desc=$('.tv-character-desc',root);desc.textContent=text||'Описание пока недоступно.';$('.tv-character-scroll-hint',root).hidden=desc.scrollHeight<=desc.clientHeight+1;}catch{const root=$('[data-character-detail="'+key+'"]');if(root)$('.tv-character-desc',root).textContent='Описание сейчас недоступно.';}
}
document.addEventListener('click',e=>{if(!e.target.closest('[data-character-close]'))return;closeDlg();});
document.addEventListener('keydown',e=>{const el=e.target.closest?.('.tv-character-desc');if(!el||!['ArrowDown','ArrowUp'].includes(e.key)||el.scrollHeight<=el.clientHeight)return;const down=e.key==='ArrowDown';if((down&&el.scrollTop<el.scrollHeight-el.clientHeight-1)||(!down&&el.scrollTop>0)){el.scrollTop+=down?110:-110;e.preventDefault();e.stopImmediatePropagation();}},true);

// постер на странице фильма не загрузился: запасной (страница фильма, затем TMDB)
window.detPoster = async (img) => {
  img.onerror = null; if (!DX || !DX.d) return;
  const d = DX.d, failedSrc = img.src, url = await findPoster(d.id, d.name, d.year, failedSrc, d.type);
  if (url && DX?.d === d && img.isConnected && img.src === failedSrc) { posterFix[d.id] = url; try { localStorage.setItem('luma.tv.pfix', JSON.stringify(posterFix)); } catch {} img.src = url; feedPublish(); }
};

document.addEventListener('click',e=>{const b=e.target.closest('[data-aofaq]');if(!b)return;const answer=b.parentElement.querySelector('.ao-faq-answer'),open=b.getAttribute('aria-expanded')==='true';b.setAttribute('aria-expanded',String(!open));answer.classList.toggle('hidden',open);});

