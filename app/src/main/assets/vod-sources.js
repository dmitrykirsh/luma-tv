'use strict';

// One source menu per title. Keep the current player paused while the user
// searches. Only a prepared replacement may change the title or its history.
let tvVodMenu = null;
const tvVodNames = { luma: 'Luma', vk: 'VK Видео', rutube: 'Rutube' };
const tvVodName = provider => tvVodNames[provider];
const tvVodProvider = d => d?._vk ? 'vk' : d?._rutube ? 'rutube' : 'luma';
const tvVodSupported = d => !!d && !d._ao && ![6,7].includes(Number(d.type))
  && (/^[1-9]\d*$/.test(String(d.id)) || !!tmdbCardIdentity(d.id));
const tvVodVideoId = (d,provider) => provider === 'vk' ? d._vk?.id : d._rutube?.id;
const tvVodValidId = (provider,id) => (provider === 'vk' ? /^-?\d+_\d+$/ : /^[a-f\d]{32}$/i).test(String(id || ''));
const tvVodPositionFits = (seconds,duration,live=false) => seconds > 0 && (!duration || seconds < duration - (live ? 0 : 45));
const tvVodBusy = () => !!tvVodMenu;
window.tvVodBusy = tvVodBusy;

function tvVodIcon(provider) {
  return provider === 'luma' ? LOGO : '<img src="platforms/'+(provider === 'vk' ? 'vk-video' : 'rutube-icon')+'.svg" alt="">';
}
function tvVodSourceLabel(d,season,episode) {
  const provider = tvVodProvider(d);
  const known = provider !== 'luma' || (d.iframe_uri && tmdbLumaPlayable(d,season,episode));
  return (known ? tvVodIcon(provider)+tvVodName(provider) : 'Источник')+'<span aria-hidden="true">⌄</span>';
}
function tvVodSourceButton(d,season,episode) {
  return '<button class="btn f vod-source-btn" tabindex="-1" data-act="source" data-k="source" aria-haspopup="dialog" aria-expanded="false" aria-label="Выбрать источник">'+
    tvVodSourceLabel(d,season,episode)+'</button>';
}
function tvVodResume(c,provider,video) {
  return provider === 'luma' ? resumeInfo(c.d.id,c.season,c.episode)
    : sourceResumeInfo(provider,video.id,c.d.id,c.season,c.episode);
}
function tvVodSameEpisode(c,entry) {
  return String(c.d.id) === String(entry.id)
    && String(c.season ?? '') === String(entry.season ?? '')
    && String(c.episode ?? '') === String(entry.episode ?? '');
}
function tvVodPrevious(c,provider) {
  const idKey = provider === 'vk' ? 'vkId' : 'rutubeId';
  const recent = Object.values(S.extra?.sourceHistory || {})
    .filter(x => x && x.source === provider && tvVodSameEpisode(c,x) && tvVodValidId(provider,x[idKey]))
    .sort((a,b) => b.ts-a.ts)[0];
  const current = c.provider === provider && (c.d._vk || c.d._rutube);
  if (!current && !recent) return null;
  const id = current ? current.id : recent[idKey];
  return {id, title:'Последнее видео · '+tvVodName(provider), voice:current?.voice || recent?.voice || '',
    duration:sourceResumeInfo(provider,id,c.d.id,c.season,c.episode)?.d || current?.duration || recent?.rutubeDuration || 0};
}
function tvVodRow(attrs,title,detail='',icon='',active=false) {
  return '<button tabindex="-1" class="vod-row" '+attrs+'>'+icon+'<span><b>'+esc(title)+'</b>'+
    (detail ? '<small>'+esc(detail)+'</small>' : '')+'</span><i aria-hidden="true">'+(active ? '✓' : '›')+'</i></button>';
}
function tvVodScreen(c,heading,message,rows,focus) {
  if (tvVodMenu !== c) return;
  const before = c.episode != null ? 'Сезон '+c.season+' · серия '+c.episode : c.d.name;
  c.box.innerHTML = '<div class="vod-sheet" role="dialog" aria-modal="true" aria-labelledby="vodTitle">'+
    '<p class="vod-caption">'+esc(before)+(c.at ? ' · '+fmtTime(c.at/1000) : '')+'</p>'+
    '<h3 id="vodTitle">'+esc(heading)+'</h3>'+(message ? '<p class="vod-note" role="status">'+esc(message)+'</p>' : '')+
    '<div class="vod-list">'+rows+tvVodRow('data-vod-back',c.page === 'sources' || c.page === 'prepare' || c.automatic ? 'Отмена' : 'Назад')+'</div></div>';
  ((focus && $(focus,c.box)) || $('button',c.box))?.focus({preventScroll:true});
  document.activeElement?.scrollIntoView?.({block:'nearest'});
}
function tvVodProviders(c,message='') {
  ++c.sequence;
  c.automatic = false;
  c.page = 'sources';
  const rows = ['luma','vk','rutube'].map(provider => {
    const current = provider === c.provider;
    const saved = provider !== 'luma' && tvVodPrevious(c,provider);
    const pos = provider === 'luma' || saved ? tvVodResume(c,provider,saved) : null;
    const available = c.d.iframe_uri && tmdbLumaPlayable(c.d,c.season,c.episode);
    let note = provider === 'luma' ? available ? 'Основной плеер' : 'Проверить наличие' : 'Выбрать видео';
    if (pos) note = 'Сохранено · '+fmtTime(pos.t);
    if (current && c.player) note = provider === 'luma' ? 'Сейчас играет' : 'Сейчас играет · другие видео';
    return tvVodRow('data-vod-source="'+provider+'"',tvVodName(provider),note,tvVodIcon(provider),current && (available || provider !== 'luma'));
  }).join('');
  tvVodScreen(c,'Источник',message,rows,'[data-vod-source="'+c.provider+'"]');
}
function tvVodVideos(c,message='') {
  c.page = 'results';
  const rows = c.items.map((item,i) => {
    const pos = tvVodResume(c,c.target,item);
    const detail = [item.channel,item.voice,item.quality ? item.quality+'p' : '',item.duration ? fmtTime(item.duration) : '',
      pos ? 'Сохранено · '+fmtTime(pos.t) : '',item.extra ? 'Другой формат' : '',item.ambiguous ? 'Уточните название' : ''];
    return tvVodRow('data-vod-video="'+i+'"',item.title,detail.filter(Boolean).join(' · '),'',
      c.provider === c.target && item.id === tvVodVideoId(c.d,c.target));
  }).join('');
  tvVodScreen(c,tvVodName(c.target),message || (c.items.length ? 'Проверьте название и длительность' : 'Подходящие видео не найдены'),
    rows+tvVodRow('data-vod-retry','Обновить поиск'), '[data-vod-video="'+c.index+'"]');
}
async function tvVodSearch(c,provider) {
  c.target = provider; c.page = 'search'; c.index = 0;
  const seq = ++c.sequence;
  const previous = tvVodPrevious(c,provider);
  c.items = previous ? [previous] : [];
  tvVodScreen(c,tvVodName(provider),'Ищем видео…','');
  let message = '';
  try {
    const videos = await (provider === 'vk' ? vkSearch : rtSearch)(c.d,c.season,c.episode,'');
    if (tvVodMenu !== c || c.sequence !== seq) return;
    if (previous) {
      const match = videos.find(x=>x.id === previous.id);
      if (match) c.items[0] = {...match,title:'Последнее видео · '+match.title};
    }
    c.items.push(...videos.filter(x=>x.id !== previous?.id));
  } catch { message = 'Не удалось обновить результаты'; }
  if (tvVodMenu === c && c.sequence === seq) tvVodVideos(c,message);
}
async function tvVodLuma(c,automatic=false) {
  if (c.player && c.provider === 'luma') { tvVodCancel(c); return; }
  c.page = 'lookup'; c.automatic = automatic;
  const seq = ++c.sequence;
  tvVodScreen(c,'Luma','Проверяем источник…','');
  try {
    const d = c.d;
    if (d._tmdb && !d.iframe_uri) {
      const source = await (d._lumaLookup || tmdbLumaSource(d));
      if (tvVodMenu !== c || seq !== c.sequence) return;
      if (source) { d.iframe_uri=source.iframe_uri; d._lumaEpisodes=source.episodes; }
      else d._lumaLookup = null;
    }
    if (!d.iframe_uri || !tmdbLumaPlayable(d,c.season,c.episode)) {
      tvVodProviders(c,'В Luma пока нет этой версии. Можно проверить ещё раз или выбрать другой источник.');
      return;
    }
    if (automatic) {
      tvVodRelease(c);
      playItem(d,c.seasons,c.season,c.episode,{fromStart:c.fromStart});
      return;
    }
    const data = await npEmbed(d);
    if (tvVodMenu !== c || seq !== c.sequence) return;
    const src = npSource(data,c.season,c.episode);
    if (!src || !(src.hls || src.dash || src.dasha)) throw Error('NO_STREAM');
    tvVodChoose(c,{provider:'luma',src,data,duration:Number(src.duration)||0});
  } catch {
    if (tvVodMenu === c && seq === c.sequence) tvVodProviders(c,'Не удалось получить поток Luma. Попробуйте ещё раз.');
  }
}
function tvVodChoose(c,target) {
  c.choice = target;
  const own = tvVodResume(c,target.provider,target.video);
  const known = Number(target.duration) || 0;
  const transfer = tvVodPositionFits(c.at/1000,known,c.player);
  const saved = own && tvVodPositionFits(own.t,known);
  if (c.player && (!c.at || transfer)) return tvVodPrepare(c,c.at);
  if (!c.player && (!c.at || (saved && Math.floor(c.at/1000) === Math.floor(own.t)))) {
    return tvVodPrepare(c,!c.fromStart && saved ? Math.floor(own.t*1000) : 0);
  }
  c.page = 'position';
  c.starts = {zero:0};
  let rows = '';
  if (transfer) {
    c.starts.transfer = c.at;
    rows += tvVodRow('data-vod-start="transfer"','Продолжить с '+fmtTime(c.at/1000),'Перенести позицию из '+tvVodName(c.provider));
  }
  if (saved) {
    c.starts.resume = Math.floor(own.t*1000);
    rows += tvVodRow('data-vod-start="resume"','Сохранённая позиция · '+fmtTime(own.t));
  }
  rows += tvVodRow('data-vod-start="zero"','С начала');
  tvVodScreen(c,tvVodName(target.provider),transfer ? 'В разных версиях сцены могут быть смещены.' :
    'Эта версия заканчивается раньше или почти досмотрена. Выберите точку старта.',rows);
}
function tvVodCurrent(c) {
  return tvVodMenu === c && c.token === NP.token && c.player === NP.on;
}
async function tvVodPrepare(c,startMs) {
  const choice = c.choice, seq = ++c.sequence;
  c.page = 'prepare';
  tvVodScreen(c,tvVodName(choice.provider),'Подключаем видео…','');
  try {
    const config = choice.provider === 'luma' ? npLiftRequest(choice.src,startMs)
      : await npExternalRequest(choice.provider,choice.video.id,startMs);
    if (!tvVodCurrent(c) || seq !== c.sequence) return;
    if (!config) throw Error('NO_FORMAT');
    // Preserve the old model until the new stream has an actual, seekable duration.
    c.pending = {...config,subtitleShiftMs:0,playing:false,speed:c.speed};
    c.timer = setTimeout(()=>tvVodFailure(c,'Источник не ответил вовремя'),25000);
    NATIVE.npStart(JSON.stringify(c.pending));
  } catch {
    if (tvVodCurrent(c) && seq === c.sequence) tvVodFailure(c,'Не удалось открыть выбранное видео');
  }
}
function tvVodRelease(c) {
  clearTimeout(c.timer);
  tvVodMenu = null; ++c.sequence;
  c.box.remove();
  if (c.player) $('#np').classList.remove('vod-selecting');
  c.opener?.setAttribute('aria-expanded','false');
  c.opener?.focus({preventScroll:true});
}
function tvVodCancel(c) {
  const active = tvVodCurrent(c);
  tvVodRelease(c);
  if (!active) return;
  if (c.pending) {
    if (c.player) NATIVE.npStart(JSON.stringify({...c.request,startMs:c.at,speed:c.speed,playing:c.playing}));
    else NATIVE.npStop();
  } else if (c.player && c.playing) NATIVE.npCmd('play',0);
  if (c.player) closeNpMenu();
}
function tvVodFailure(c,reason) {
  if (!tvVodCurrent(c)) return;
  if (!c.pending) {
    if (c.choice?.video) tvVodVideos(c,reason);
    else tvVodProviders(c,reason);
    return;
  }
  tvVodCancel(c);
  toast(reason);
}
window.tvVodEvent = ev => {
  const c = tvVodMenu;
  if (!c?.pending) return false;
  if (ev === 'ready') c.ready = true;
  if (ev === 'error' || ev === 'ended' || ev === 'promoVerificationError') tvVodFailure(c,'Не удалось продолжить в этом источнике');
  return true;
};
window.tvVodState = state => {
  const c = tvVodMenu;
  if (!c?.pending) return false;
  if (!c.ready || state.b || !(state.d>0)) return true;
  if (!tvVodCurrent(c)) { tvVodRelease(c); return true; }
  if (c.pending.startMs && (!tvVodPositionFits(c.pending.startMs/1000,state.d/1000,c.player && c.pending.startMs === c.at) || Math.abs(state.p-c.pending.startMs)>5000)) {
    tvVodFailure(c,'Эта версия не поддерживает переход на выбранное время');
    return true;
  }
  const {provider,video,src,data} = c.choice;
  const d = npProviderTitle(c.d,provider,video,c.season,c.episode);
  tvVodRelease(c);
  npMountVod(d,c.seasons,c.season,c.episode,{fromStart:!c.pending.startMs});
  if (src) npSetLiftData(data,src);
  NP.vodRequest = c.pending;
  NP.st = state;
  NP.sourceHistoryRecorded = true;
  addHistory(d,c.season,c.episode);
  if (video) rememberSource(provider,video.id,d,c.season,c.episode);
  renderNpButtons();
  window.npEvent('ready');
  if (c.playing) NATIVE.npCmd('play',0);
  npOsd(4500);
  toast(tvVodName(provider)+(c.pending.startMs ? ' · '+fmtTime(c.pending.startMs/1000) : ' · с начала'));
  return false;
};

function tvOpenVodSources(d,seasons,season,episode,opts={}) {
  if (tvVodMenu || !tvVodSupported(d)) return;
  const player = !!opts.player;
  if (player && (!NP.vodRequest || !NP.st?.d)) { toast('Дождитесь загрузки видео'); return; }
  const c = {d,seasons,season,episode,player,token:NP.token,provider:tvVodProvider(d),sequence:0,opener:document.activeElement,
    speed:1,playing:true,fromStart:!!opts.fromStart,box:document.createElement('div')};
  if (player) {
    const current = npPlaybackState();
    c.at = Math.floor(current.startMs); c.speed = current.speed; c.playing = current.playing;
    c.request = {...NP.vodRequest,subtitleShiftMs:npSubShift*1000};
    npRememberPosition();
    if (c.playing) NATIVE.npCmd('pause',0);
    NP.mode='menu'; clearTimeout(NP.ctlT);
    $('#np').classList.add('vod-selecting');
  } else {
    const resume = tvVodResume(c,c.provider,d._vk || d._rutube);
    c.at = opts.fromStart ? 0 : Math.floor((resume?.t || 0)*1000);
  }
  tvVodMenu = c;
  c.box.id = 'tvVodMenu';
  c.box.className = player ? 'vod-in-player' : 'vod-on-card';
  c.opener?.setAttribute('aria-expanded','true');
  $('#stage').append(c.box);
  c.box.onclick = event => {
    const el = event.target.closest('button');
    if (event.target === c.box) { tvVodCancel(c); return; }
    if (!el || !tvVodCurrent(c)) return;
    const a=el.dataset;
    if (a.vodBack != null) window.tvVodBack();
    else if (a.vodSource === 'luma') tvVodLuma(c);
    else if (a.vodSource) tvVodSearch(c,a.vodSource);
    else if (a.vodRetry != null) tvVodSearch(c,c.target);
    else if (a.vodVideo != null) {
      c.index = Number(a.vodVideo);
      const video = c.items[c.index];
      if (video && tvVodValidId(c.target,video.id)) tvVodChoose(c,{provider:c.target,video,duration:video.duration});
    } else if (a.vodStart && Object.prototype.hasOwnProperty.call(c.starts,a.vodStart)) tvVodPrepare(c,c.starts[a.vodStart]);
  };
  if (opts.waitForLuma) tvVodLuma(c,true);
  else tvVodProviders(c);
}
window.tvVodBack = () => {
  const c = tvVodMenu;
  if (!c) return false;
  if (c.page === 'position' && c.choice.video) tvVodVideos(c);
  else if (c.page !== 'sources' && c.page !== 'prepare' && !c.automatic) tvVodProviders(c);
  else tvVodCancel(c);
  return true;
};
window.tvVodDismiss = () => {
  if (tvVodMenu) tvVodCancel(tvVodMenu);
};
window.tvVodKey = e => {
  const c = tvVodMenu;
  if (!c) return false;
  e.preventDefault();
  const buttons = $$('button',c.box);
  const index = buttons.indexOf(document.activeElement);
  if (e.key === 'Backspace' || e.key === 'Escape' || e.key === 'ArrowLeft') window.tvVodBack();
  else if (e.key === 'Enter' || e.key === 'ArrowRight') { if (!e.repeat) buttons[Math.max(0,index)]?.click(); }
  else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    const el = buttons[Math.max(0,Math.min(buttons.length - 1,index + (e.key === 'ArrowUp' ? -1 : 1)))];
    el?.focus({preventScroll:true});
    el?.scrollIntoView({block:'nearest'});
  }
  return true;
};
