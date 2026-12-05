function freeRutubeVideo(x){return !!x&&x.is_paid!==true&&x.is_club!==true&&!(Array.isArray(x.common_subscription_product_codes)&&x.common_subscription_product_codes.some(c=>typeof c==='string'&&c.trim()));}
'use strict';
let rtChoice=null,rtResults=[],rtSeq=0;
const rtClean=s=>String(s||'').replace(/\s*\[(?:ТВ|TV)[-\s]*\d+\]/gi,'').trim().slice(0,160);
const rtNorm=s=>String(s||'').toLowerCase().replace(/ё/g,'е').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const sourceExtra=(title,text)=>{const re=/реакц|reaction|обзор|пересказ|трейлер|trailer|нарезк|стрим|roblox|геймплей|gameplay|клип|фрагмент|опенинг|opening|\bamv\b/i;return re.test(text)&&!re.test(title)};
const sourceAmbiguous=(title,text,serial)=>{if(!serial||!title||!text)return false;const escaped=title.trim().replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replace(/\s+/g,'\\s+'),m=new RegExp(escaped+'\\s*:\\s*([^|\\[\\]()]+)','i').exec(text),part=m?.[1]?.trim();return !!part&&!/^(?:сезон|серия|эпизод|season|episode|\d)/i.test(part)};
async function rtSearch(d,season,episode,voice){
  const title=rtClean(d._ao?.franchise?.nodes?.find(x=>String(x.id)===String(d._ao.franchise.currentId))?.name||d.name),serial=Number(episode)>0;
  const query=[title,serial&&!String(d.id).startsWith('ao:')&&Number(season)>0?season+' сезон':'',serial?episode+' серия':'фильм',rtClean(voice)].filter(Boolean).join(' ');
  const r=await fetch(tvPx('https://rutube.ru/api/search/video/?query='+encodeURIComponent(query)+'&page=1','','',true));if(!r.ok)throw Error('HTTP');const j=await r.json(),words=rtNorm(title).split(' ').filter(w=>w.length>2&&!/^\d+$/.test(w));
  return (Array.isArray(j.results)?j.results:[]).filter(x=>/^[a-f0-9]{32}$/i.test(String(x.id||''))&&freeRutubeVideo(x)&&!x.is_livestream).map(x=>{
    const text=String(x.title||''),n=rtNorm(text),duration=Number(x.duration)||0,hits=words.filter(w=>n.includes(w)).length;
    const em=/(?:серия|серии|эпизод|episode)\s*[№#-]?\s*(\d+)/i.exec(text)||/(\d+)\s*[- ]*\s*(?:серия|серии|эпизод|episode)/i.exec(text),sm=/(\d+)\s*[- ]*\s*(?:сезон|season)/i.exec(text)||/(?:сезон|season)\s*[№#-]?\s*(\d+)/i.exec(text);
    const declaredSeason=String(d.name||'').match(/\[(?:ТВ|TV)[-\s]*(\d+)\]/i),expectedSeason=String(d.id).startsWith('ao:')?(declaredSeason?Number(declaredSeason[1]):null):Number(season)||null;
    const ep=em?Number(em[1]):null,sn=sm?Number(sm[1]):null,yearTag=text.match(/(?:аниме-сериал|аниме|сериал|фильм)[^\d]{0,8}((?:19|20)\d{2})/i),yearMismatch=yearTag&&Number(d.year)&&Math.abs(Number(yearTag[1])-Number(d.year))>1;
    const mismatch=(serial&&ep!==null&&ep!==Number(episode))||(serial&&expectedSeason!==null&&sn!==null&&sn!==expectedSeason)||!!yearMismatch;
    const studio=/anidub|anilibr(?:ia)?|anilibert(?:y)?|animevost|shiza|studio band|диди|дубляж|субтитр|lostfilm|newstudio|кубик|озвуч/i,channel=String(x.author?.name||'').slice(0,100);
    const bracket=[...text.matchAll(/\[([^\]]{2,60})\]|\(([^)]{2,60})\)/g)].map(m=>m[1]||m[2]).find(v=>studio.test(v));
    const dub=bracket||channel.match(/anidub|anilibr(?:ia)?|anilibert(?:y)?|animevost|shiza|lostfilm|newstudio/i)?.[0]||'';
    const extra=sourceExtra(title,text),ambiguous=sourceAmbiguous(title,text,serial),score=hits*10+(serial&&ep===Number(episode)?30:0)+(serial&&sn===Number(season)?15:0)+(duration>(serial?300:1800)?10:0)-(mismatch?100:0)-(extra?100:0)-(ambiguous?25:0);
    return {id:String(x.id),title:text.slice(0,220),channel,channelImage:String(x.author?.avatar_url||''),image:String(x.thumbnail_url||''),duration,voice:dub,score,hits,mismatch,extra,ambiguous};
  }).filter(x=>!x.mismatch&&words.length>0&&x.hits>=Math.min(2,words.length)&&(!voice||rtNorm(x.title+' '+x.channel).includes(rtNorm(voice)))).sort((a,b)=>b.score-a.score).slice(0,20);
}
function chooseRutube(d,seasons,season,episode){
  if(NP.on)npClose(true);rtChoice={d,seasons,season,episode,voice:''};go('rutubeChoice');
}
function tvVideoChoiceHeader(choice,source) {
  const rutube = source === 'rt', name = rutube ? 'Rutube' : 'VK Видео', icon = rutube ? 'rutube-icon.svg' : 'vk-video.svg';
  const logo = `<span class="tv-source-brand"><img src="platforms/${icon}" alt="">${name}</span>`;
  const isSeries = choice.seasons.some(x => String(x.season) === String(choice.season));
  const episode = rutube && choice.d._ao && choice.seasons.length === 1 ? `Серия ${choice.episode}` : `Сезон ${choice.season} · серия ${choice.episode}`;
  return `${tvUtilityHeader(choice.d.name,logo)}<div class="tv-video-choice-controls" role="group" aria-label="Параметры поиска видео">
    ${isSeries ? `<button class="chip f" tabindex="-1" data-${source}series="1" data-k="${source}:series">${esc(episode)} <i aria-hidden="true">⌄</i></button>` : ''}
    <button class="chip f" tabindex="-1" data-${source}voice="1" data-k="${source}:voice">${esc(choice.voice ? `Озвучка · ${choice.voice}` : 'Любая озвучка')} <i aria-hidden="true">⌄</i></button>
    <button class="btn f tv-video-choice-refresh" tabindex="-1" data-${source}reload="1" data-k="${source}:reload" aria-label="Обновить">${ico('restart')}</button></div>
    <div class="vk-results-head tv-video-choice-results"><div><h2>Найденные видео</h2><p>Проверьте название и продолжительность перед просмотром</p></div><span id="${source}Count" aria-live="polite"></span></div>`;
}
window.RENDER.rutubeChoice=async(_,token)=>{
  const c=rtChoice;if(!c){view.innerHTML='<div class="empty">Выберите фильм или серию</div>';return;}
  view.innerHTML = `<div class="page vk-page tv-source-choice">${tvVideoChoiceHeader(c,'rt')}<div id="rtResults" class="vk-results"><div class="empty"><div class="spin"></div></div></div></div>`;
  const seq=++rtSeq;try{const items=await rtSearch(c.d,c.season,c.episode,c.voice);if(!alive(token)||seq!==rtSeq)return;rtResults=items;$('#rtCount').textContent=items.length?String(items.length):'';$('#rtResults').innerHTML=items.length?items.map((x,i)=>`<button class="vk-result f" tabindex="-1" data-rtresult="${i}" data-k="rt:${x.id}"><span class="vk-result-art">${x.image?`<img loading="lazy" src="${esc(tvPx(x.image))}" alt="">`:'<span class="vk-art-empty">▶</span>'}<span class="vk-play">▶</span><span class="vk-quality" data-rtquality="${esc(x.id)}" hidden></span>${x.duration?`<span class="vk-duration">${esc(fmtTime(x.duration))}</span>`:''}</span><span class="vk-result-copy"><b>${esc(x.title)}</b><small>${x.channelImage?`<img src="${esc(tvPx(x.channelImage))}" alt="">`:''}${esc(x.channel||'Канал не указан')} · Rutube${x.voice?' · '+esc(x.voice):''}${x.extra?' · Другой формат':''}${x.ambiguous?' · Уточните название':''}</small>${sourceResumeInfo('rutube',x.id,c.d.id,c.season,c.episode)?`<em>Продолжить · ${esc(fmtTime(sourceResumeInfo('rutube',x.id,c.d.id,c.season,c.episode).t))}</em>`:''}</span></button>`).join(''):'<p class="sub vk-empty">Подходящие ролики не найдены. Попробуйте другую озвучку.</p>';rtPaintQualities(items,token,seq);}catch{if(alive(token)&&seq===rtSeq)$('#rtResults').innerHTML='<p class="sub vk-empty">Rutube временно недоступен. Попробуйте ещё раз.</p>';}

};
document.addEventListener('click',e=>{const el=e.target.closest('.f');if(!el||!rtChoice)return;
  if(el.dataset.rtseries){const c=rtChoice,options=c.seasons.flatMap(s=>s.episodes.map(ep=>({label:c.d._ao&&c.seasons.length===1?'Серия '+ep:'Сезон '+s.season+' · серия '+ep,v:s.season+':'+ep,on:String(s.season)===String(c.season)&&String(ep)===String(c.episode)})));pickDlg('Выберите серию',options,o=>{const [s,ep]=o.v.split(':');c.season=s;c.episode=ep;show({name:'rutubeChoice'});});}
  else if(el.dataset.rtvoice){const c=rtChoice;dlg('<h3>Озвучка или студия</h3><p class="sub">Введите название для поиска или оставьте поле пустым.</p><input class="f rt-input" id="rtVoiceInput" tabindex="-1" placeholder="Например, AniDUB" value="'+esc(c.voice)+'"><button class="btn primary f" tabindex="-1" data-rtvoiceapply="1" data-k="rt:apply">Найти</button>');$('#rtVoiceInput')?.focus({preventScroll:true});}
  else if(el.dataset.rtvoiceapply){rtChoice.voice=$('#rtVoiceInput')?.value.trim().slice(0,80)||'';closeDlg();show({name:'rutubeChoice'});}
  else if(el.dataset.rtreload)show({name:'rutubeChoice'});
  else if(el.dataset.rtresult){const c=rtChoice,x=rtResults[Number(el.dataset.rtresult)];if(x)playRutubeTitle(c.d,c.seasons,c.season,c.episode,x);}
});
async function playRutubeTitle(d,seasons,season,episode,video,opts={}){
  if(!/^[a-f0-9]{32}$/i.test(String(video.id||'')))return;
  npRememberPosition();
  const data={...d,_rutube:{id:video.id,voice:video.voice||'',duration:video.duration||0,season,episode}},key=sourceProgressKey('rutube',video.id,d.id,season,episode),resume=opts.fromStart?null:sourceResumeInfo('rutube',video.id,d.id,season,episode),token=++NP.token;
  delete data._vk;NP.kodik=null;NP.rutube=true;Object.assign(NP,{on:true,d:data,seasons,season,episode,key,tr:null,torr:false,secs:[],skipRequested:false,prev:null,scrub:null,qualityApplied:false,aoAudioIndex:null,mode:'play',menu:'',st:{p:0,d:0,pl:false,b:true,w:true},lastSave:0,subApplied:'',audioNames:[]});
  NP.sourceHistoryRecorded=false;NP.sourceHistoryEnabled=!opts.skipHistory;npEnsureDom();npShow();$('#np .np-load').classList.remove('hidden');$('#np .np-load span').textContent='Загружаем видео…';$('#np .np-title b').textContent=d.name;$('#np .np-title span').textContent=(season?(d._ao&&seasons.length===1?'Серия '+episode+' · ':'Сезон '+season+' · серия '+episode+' · '):'')+'Rutube';closeNpMenu(true);renderNpButtons();npOsd(5000);
  try{const r=await fetch(tvPx(`https://rutube.ru/api/play/options/${video.id}/?format=json`,'','',true));if(!r.ok)throw Error('HTTP');const o=await r.json();if(o.acl_access?.allowed===false)throw Error('ACCESS');const u=new URL(o.video_balancer?.m3u8);if(u.protocol!=='https:'||!(u.hostname==='bl.rutube.ru'||u.hostname.endsWith('.rtbcdn.ru')))throw Error('URL');if(token!==NP.token)return;NATIVE.npStart(JSON.stringify({subtitleShiftMs:npSubShift*1000,url:u.href,ua:NP_UA,referer:'https://rutube.ru/',startMs:resume?Math.floor(resume.t*1000):0,subs:[]}));}catch{if(token!==NP.token)return;npClose(true);toast('Не удалось открыть видео Rutube');}
}
async function fetchAnimeSkips(id,episode,duration){
  id=Number(id);episode=Number(episode);if(!Number.isSafeInteger(id)||id<1||!Number.isSafeInteger(episode)||episode<1||episode>9999)return;
  try{const url=`https://api.aniskip.com/v2/skip-times/${id}/${episode}?types=op&types=ed&episodeLength=${encodeURIComponent(duration)}`,controller=new AbortController(),timer=setTimeout(()=>controller.abort(),5000);let j;try{const r=await fetch(tvPx(url,'','',true),{signal:controller.signal});if(!r.ok)return [];j=await r.json();}finally{clearTimeout(timer);}return (j.results||[]).filter(x=>Number(x.episodeLength)>0&&Math.abs(Number(x.episodeLength)-duration)<=3&&['op','ed'].includes(x.skipType)).map(x=>({type:x.skipType,start:Number(x.interval?.startTime),end:Number(x.interval?.endTime)})).filter(x=>Number.isFinite(x.start)&&Number.isFinite(x.end)&&x.start>=0&&x.end>x.start&&x.end<=duration&&x.end-x.start<=300);}catch{return [];}
}
async function npFindAnimeSkips(id,episode,duration,token){const segments=await fetchAnimeSkips(id,episode,duration);if(NP.on&&NP.token===token)NP.secs=segments||[];}


const rtQualityCache=new Map();
async function rtQuality(id){if(rtQualityCache.has(id))return rtQualityCache.get(id);try{const x=await fetch(tvPx('https://rutube.ru/api/play/options/'+id+'/?format=json','','',true),{signal:AbortSignal.timeout(8000)});if(!x.ok)return 0;const j=await x.json();if(j.acl_access?.allowed===false)return 0;const u=new URL(j.video_balancer?.m3u8||'');if(u.protocol!=='https:'||!(u.hostname==='bl.rutube.ru'||u.hostname.endsWith('.rtbcdn.ru')))return 0;const r=await fetch(tvPx(u.href,'','https://rutube.ru/',true),{signal:AbortSignal.timeout(8000)});if(!r.ok)return 0;const txt=(await r.text()).slice(0,300000),heights=[...txt.matchAll(/RESOLUTION=\d+x(\d+)/gi)].map(m=>Number(m[1])).filter(x=>x>0&&x<=4320),h=Math.max(0,...heights);if(h)rtQualityCache.set(id,h);return h;}catch{return 0;}}
async function rtPaintQualities(items,token,seq){let next=0;await Promise.all(Array.from({length:Math.min(3,items.length)},async()=>{while(next<items.length&&alive(token)&&seq===rtSeq){const x=items[next++],q=await rtQuality(x.id);if(!alive(token)||seq!==rtSeq)return;const el=view.querySelector(`[data-rtquality="${x.id}"]`);if(el&&q){el.textContent='до '+q+'p';el.hidden=false;}}}));}
