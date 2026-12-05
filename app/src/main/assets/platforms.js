'use strict';
const TV_PLATFORMS=[{id:8,name:'Netflix',region:'US',logo:'netflix.svg'},{id:9,name:'Prime Video',region:'US',logo:'primevideo.svg'},{id:337,name:'Disney+',region:'US',logo:'disneyplus.svg'},{id:1899,name:'HBO Max',region:'US',logo:'hbo.svg'},{id:15,name:'Hulu',region:'US',logo:'hulu.svg'},{id:531,name:'Paramount+',region:'US',logo:'paramountplus.svg'},{id:350,name:'Apple TV+',region:'US',logo:'appletv.svg'},{id:283,name:'Crunchyroll',region:'US',logo:'crunchyroll.svg'},{id:117,name:'Кинопоиск',region:'RU',logo:'kinopoisk.svg'},{id:115,name:'Okko',region:'RU',logo:'okko.svg'},{id:570,name:'PREMIER',region:'RU',logo:'premier.png'}];
const TV_PLATFORM_ORIGINALS={8:{tv:213,movie:178464},9:{tv:1024,movie:210099},337:{tv:2739,movie:2},1899:{tv:49,movie:3268},15:{tv:453},531:{tv:4330},350:{tv:2552,movie:194232},283:{tv:1112,movie:198847},117:{tv:293648,movie:293648},115:{tv:175169,movie:175169},570:{tv:2859}};
const TV_PLATFORM_GENRES={all:[['','Все жанры'],['35','Комедия'],['18','Драма'],['16','Анимация']],movie:[['','Все жанры'],['28','Боевик'],['35','Комедия'],['18','Драма'],['27','Ужасы'],['10749','Мелодрама'],['16','Мультфильмы']],tv:[['','Все жанры'],['10759','Боевик и приключения'],['35','Комедия'],['18','Драма'],['10765','Фантастика и фэнтези'],['9648','Детектив'],['16','Мультсериалы']]};
const TV_PLATFORM_SORT=[['popularity.desc','Популярные'],['vote_average.desc','По рейтингу'],['date','Новинки']];
let tvPlatformState={id:0,kind:'all',genre:'',year:'',sort:'popularity.desc',page:0,busy:false,done:false,generation:0};
window.renderPlatformStrip=()=>{const target=$('#platformStrip');if(!target||target.childElementCount)return;target.innerHTML=`<section class="sec platform-strip-tv"><h2>Подборки платформ</h2><div class="track">${TV_PLATFORMS.map(p=>`<button class="platform-tile f" tabindex="-1" data-platform="${p.id}" data-k="platform:${p.id}" aria-label="Подборка ${esc(p.name)}"><img src="platforms/${esc(p.logo)}" alt="${esc(p.name)}"></button>`).join('')}</div></section>`;};
async function tvPlatformLoad(reset=false){
  const s=tvPlatformState;if((s.busy||s.done)&&!reset)return;const gen=++s.generation,token=renderToken,grid=$('#platformGrid');if(!grid)return;
  if(reset){s.pages={movie:{page:0,done:false},tv:{page:0,done:false}};s.seen=new Set();s.done=false;grid.innerHTML=skel(12);}s.busy=true;
  const p=TV_PLATFORMS.find(x=>x.id===s.id),kinds=s.kind==='all'?['movie','tv']:[s.kind];
  const results=await Promise.all(kinds.map(async kind=>{const state=s.pages[kind];if(state.done)return {kind,items:[]};
    const original=TV_PLATFORM_ORIGINALS[p.id]?.[kind],curated=window.LumaOriginals.supports(p.id,kind);if(!original&&!curated)return {kind,items:[],done:true};
    const sort=s.sort==='date'?(kind==='movie'?'primary_release_date.desc':'first_air_date.desc'):s.sort,params={...(original?{[kind==='tv'&&![117,115].includes(p.id)?'with_networks':'with_companies']:String(original)}:{}),sort_by:sort,page:String(state.page+1)};
    if(s.genre)params.with_genres=s.genre;if(s.year)params[kind==='movie'?'primary_release_year':'first_air_date_year']=s.year;if(sort==='vote_average.desc')params['vote_count.gte']='100';
    try{let data,items=[],attempts=0;do{data=curated?await window.LumaOriginals.query(p.id,kind,params,{search,info}):null;items=data?data.items.map(x=>x.item):(await tmRow('/discover/'+kind,params,kind)).map(x=>x.it);if(items.length||(data?!data.hasMore:Number(params.page)>=20))break;params.page=String(Number(params.page)+1);}while(++attempts<4);return {kind,items,page:Number(params.page),done:data?!data.hasMore:(!items.length||Number(params.page)>=20)};}catch{return {kind,error:true,items:[]};}
  }));
  if(!alive(token)||gen!==s.generation)return;s.busy=false;if(reset)grid.innerHTML='';grid.querySelector('.platform-load-error')?.remove();
  for(const r of results)if(!r.error){s.pages[r.kind].page=r.page||s.pages[r.kind].page;s.pages[r.kind].done=!!r.done;}
  const lists=results.map(r=>r.items),items=[];for(let i=0;i<Math.max(0,...lists.map(x=>x.length));i++)for(const list of lists){const it=list[i];if(it&&!s.seen.has(String(it.id))){s.seen.add(String(it.id));items.push(it);}}
  if(items.length){grid.querySelector('.empty')?.remove();grid.insertAdjacentHTML('beforeend',items.map(x=>cardHTML(x,'platform:'+x.id,{orig:true})).join(''));hookImages(grid);}
  const failed=results.some(x=>x.error);s.done=!failed&&kinds.every(k=>s.pages[k].done);if(failed)grid.insertAdjacentHTML('beforeend','<div class="empty platform-load-error">Не удалось загрузить часть коллекции. <button class="btn f" tabindex="-1" data-platformretry="1" data-k="plat:retry">Повторить</button></div>');else if(!grid.querySelector('.card'))grid.innerHTML=s.done?'<div class="empty">Совпадения не найдены. Попробуйте другие фильтры.</div>':'<div class="empty">В этой части списка совпадений нет. <button class="btn f" tabindex="-1" data-platformretry="1" data-k="plat:retry">Искать дальше</button></div>';
  const sub=$('.platform-source-tv');if(sub)sub.textContent='Источники: TMDB и открытые каталоги оригиналов. Списки могут быть неполными; порядок — в пределах загруженной страницы.';
}
window.RENDER.platform=async(r,token)=>{
  const p=TV_PLATFORMS.find(x=>x.id===Number(r.id));if(!p){view.innerHTML='<div class="empty">Подборка не найдена</div>';return;}const s=tvPlatformState;if(s.id!==p.id)Object.assign(s,{id:p.id,kind:'all',genre:'',year:'',sort:'popularity.desc',page:0});
  const genre=TV_PLATFORM_GENRES[s.kind].find(x=>x[0]===s.genre)?.[1]||'Все жанры',sort=TV_PLATFORM_SORT.find(x=>x[0]===s.sort)?.[1]||'Популярные';
  const brand = `<img class="platform-title-logo" src="platforms/${esc(p.logo)}" alt="" onerror="this.remove()">`;
  const types = [['all','Все'],['movie','Фильмы'],['tv','Сериалы']];
  view.innerHTML = `<div class="page platform-page-tv" data-platform-brand="${p.id}">${tvUtilityHeader(p.name,brand)}
    <div class="platform-toolbar-tv"><div class="platform-kind-tv" role="group" aria-label="Тип тайтла">${types.map(([kind,label]) => `<button class="chip f ${s.kind === kind ? 'on' : ''}" tabindex="-1" data-platformkind="${kind}" data-k="plat:${kind}" aria-pressed="${s.kind === kind}">${label}</button>`).join('')}</div>
      <div class="chips filters platform-filters-tv"><button class="chip fl f" tabindex="-1" data-platformfilter="genre" data-k="plat:genre">${esc(genre)}<i>⌄</i></button><button class="chip fl f" tabindex="-1" data-platformfilter="year" data-k="plat:year">${esc(s.year || 'Все годы')}<i>⌄</i></button><button class="chip fl f" tabindex="-1" data-platformfilter="sort" data-k="plat:sort">${esc(sort)}<i>⌄</i></button></div></div>
    <div class="grid" id="platformGrid"></div><p class="platform-source-tv">Загружаем коллекцию…</p></div>`;
  await tvPlatformLoad(true);
};
document.addEventListener('click',e=>{const el=e.target.closest('.f');if(!el)return;
  if(el.dataset.platform){go('platform',{id:Number(el.dataset.platform)});return;}
  if(el.dataset.platformkind&&route.name==='platform'){const s=tvPlatformState;if(s.kind!==el.dataset.platformkind){s.kind=el.dataset.platformkind;s.genre='';show({name:'platform',id:s.id},{scroll:0,focus:'plat:'+s.kind});}return;}
  if(el.dataset.platformretry){const token=renderToken,before=$$('#platformGrid .card').length;el.closest('.empty')?.remove();tvPlatformLoad().then(()=>{if(!alive(token)||route.name!=='platform'||(document.activeElement&&document.activeElement!==document.body&&document.activeElement.isConnected))return;const cards=$$('#platformGrid .card');(cards[before]||$('#platformGrid [data-platformretry]')||cards.at(-1)||$('#platformGrid .f'))?.focus({preventScroll:true});});return;}
  if(!el.dataset.platformfilter)return;const k=el.dataset.platformfilter,s=tvPlatformState,options=k==='kind'?[['movie','Фильмы'],['tv','Сериалы']]:k==='genre'?TV_PLATFORM_GENRES[s.kind]:k==='sort'?TV_PLATFORM_SORT:[['','Все годы'],...Array.from({length:30},(_,i)=>{const y=String(new Date().getFullYear()-i);return [y,y];})];
  pickDlg(k==='kind'?'Тип':k==='genre'?'Жанр':k==='sort'?'Сортировка':'Год',options.map(([v,label])=>({v,label,on:s[k]===v})),o=>{s[k]=o.v;if(k==='kind')s.genre='';show({name:'platform',id:s.id},{scroll:0,focus:'plat:'+k});});
});
document.addEventListener('focusin',e=>{const el=e.target.closest?.('#platformGrid .card');if(!el)return;const cards=$$('#platformGrid .card');if(cards.length-cards.indexOf(el)<=10)tvPlatformLoad();});
