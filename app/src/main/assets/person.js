'use strict';
/* ================= Страница человека: биография и фильмография из TMDB ================= */
window.RENDER = window.RENDER || {};
const ROLE_RU = { actor: 'Актёр', director: 'Режиссёр', crew: 'Съёмочная группа', acting: 'Актёр', directing: 'Режиссёр', writing: 'Сценарист', production: 'Продюсер' };
const plural = (n, a, b, c) => { const m = n % 100, d = n % 10; return m > 10 && m < 20 ? c : d === 1 ? a : d > 1 && d < 5 ? b : c; };
function ageText(b, d) {
  if (!b) return '';
  const born = new Date(b), end = d ? new Date(d) : new Date();
  let y = end.getFullYear() - born.getFullYear();
  if (end < new Date(end.getFullYear(), born.getMonth(), born.getDate())) y--;
  return `${born.toLocaleDateString('ru', { day: 'numeric', month: 'long', year: 'numeric' })}${d ? '' : ' · ' + y + ' ' + plural(y, 'год', 'года', 'лет')}`;
}
const PN_NOISE = (x) => (x.genre_ids || []).some((g) => [10767, 10763, 10764].includes(g)) || /self|himself|herself|archive|uncredited/i.test(x.character || '');
const pnUniq = (arr) => {
  const credits = new Map();
  for (const credit of arr) {
    const kind = credit.media_type, id = Number(credit.id);
    const key = kind + ':' + id;
    if (Number.isSafeInteger(id) && id > 0 && ['tv','movie'].includes(kind) && !credit.adult &&
        (credit.title || credit.name || credit.original_title || credit.original_name) && !credits.has(key)) credits.set(key,credit);
  }
  return [...credits.values()];
};
const pnByPop = (arr) => arr.sort((a, b) => (b.popularity || 0) - (a.popularity || 0));
const PN_KINDS = [['all','Все работы'],['film','Фильмы'],['tv','Сериалы']];
const PN_SORTS = [['popular','По популярности'],['new','Сначала новые'],['old','Сначала ранние']];

function pnWorks(credits, kind, sort) {
  const list = credits.filter(credit => kind === 'all' || credit.media_type === (kind === 'tv' ? 'tv' : 'movie'));
  if (sort === 'popular') return list;
  return list.sort((a,b) => {
    const first = a.release_date || a.first_air_date || '', second = b.release_date || b.first_air_date || '';
    return Number(!first) - Number(!second) || (sort === 'new' ? second.localeCompare(first) : first.localeCompare(second));
  });
}

async function personGet({ lift, tmdb: tid }) {
  let meta = null, tmdbId = Number(tid) || 0;
  if (lift) {
    const p = await api('/person/' + encodeURIComponent(lift), 3600000);
    if (!p || !p.id) throw new Error('NOT_FOUND');
    meta = { name: p.name, photo: p.photo_url || p.profile_url || '', photoTmdb: '', bio: p.biography || '', birthday: p.birthday || '', deathday: p.deathday || '', place: p.place_of_birth || '', roles: p.roles || [], counts: p.filmography?.status === 'ready' ? { actor: Number(p.filmography.actor) || 0, director: Number(p.filmography.director) || 0 } : null };
    tmdbId = Number(p.external_ids?.tmdb) || tmdbId;
    if (!tmdbId && tmHas() && nrm(meta.name)) {
      const matches = (await tmdb('/search/person',{query:meta.name}).catch(() => null))?.results || [];
      const exact = matches.filter(item => Number.isSafeInteger(Number(item.id)) && Number(item.id) > 0 && nrm(item.name) === nrm(meta.name));
      if (exact.length === 1) tmdbId = Number(exact[0].id);
    }
  }
  let credits = null;
  if (tmHas() && tmdbId) {
    const d = await tmdb('/person/' + tmdbId, { append_to_response: 'combined_credits,translations' }).catch(error => { if (!meta) throw error; return null; });
    if (d) {
      if (!meta) meta = { name: d.name, photo: '', photoTmdb: '', bio: '', birthday: d.birthday || '', deathday: d.deathday || '', place: d.place_of_birth || '', roles: [d.known_for_department], counts: null };
      if (!meta.photo) meta.photoTmdb = d.profile_path || '';
      meta.birthday ||= d.birthday || '';
      meta.deathday ||= d.deathday || '';
      meta.place ||= d.place_of_birth || '';
      meta.bio ||= d.biography || '';
      const cc = d.combined_credits || {};
      credits = {
        actor: pnByPop(pnUniq((cc.cast || []).filter((x) => !PN_NOISE(x)))),
        director: pnByPop(pnUniq((cc.crew || []).filter((x) => x.job === 'Director')))
      };
      const translations = d.translations?.translations || [];
      if (!meta.bio.trim()) meta.bio = ['ru','en'].map(lang => translations.find(x => x.iso_639_1 === lang && x.data?.biography?.trim())?.data.biography).find(Boolean) || '';
      if (!meta.bio.trim()) {
        const english = await tmdb('/person/' + tmdbId,{language:'en-US'}).catch(() => null);
        meta.bio = english?.biography || '';
      }
    }
  }
  if (!meta) throw new Error('NOT_FOUND');
  return { person: meta, credits };
}

async function renderPerson(r, t) {
  view.innerHTML = '<div class="empty"><div class="spin"></div></div>';
  const {person:p,credits} = await personGet({lift:r.lift,tmdb:r.tmdb});
  if (!alive(t)) return;
  const photo = p.photo || (p.photoTmdb ? TMI(p.photoTmdb,'w342') : '');
  const modes = [['actor','Актёрские работы'],['director','Режиссура']].filter(([key]) => credits?.[key].length);
  const works = pnUniq([...(credits?.actor || []),...(credits?.director || [])]);
  const covers = works.filter(credit => credit.backdrop_path);
  const featured = covers.find(credit => credit.media_type==='movie') || covers[0];
  const roles = [...new Set([...(p.roles || []),...modes.map(([key]) => key)].map(role => ROLE_RU[String(role).toLowerCase()]).filter(Boolean))];
  const count = works.length;
  const cachedCredits = !credits && p.counts && (p.counts.actor || p.counts.director)
    ? `<p>${p.counts.actor} ${plural(p.counts.actor,'роль','роли','ролей')} · ${p.counts.director} ${plural(p.counts.director,'режиссёрская работа','режиссёрские работы','режиссёрских работ')}</p>` : '';
  const facts = [['Дата рождения',ageText(p.birthday,p.deathday)],['Место рождения',p.place],['Фильмография',count ? `${count} ${plural(count,'работа','работы','работ')}` : '']].filter(([,value]) => value);
  const bio = (p.bio || '').trim();
  const state = {
    pmode: modes.some(([key]) => key===r.personMode) ? r.personMode : modes[0]?.[0],
    pkind: r.personKind || 'all', psort: r.personSort || 'popular', playout: r.personLayout || 'grid'
  };
  const persist = {pmode:'personMode',pkind:'personKind',psort:'personSort',playout:'personLayout'};
  const chips = (group,choices) => choices.map(([value,label]) => `<button class="chip f" type="button" tabindex="-1" data-${group}="${value}" data-k="${group}:${value}" aria-pressed="false">${label}</button>`).join('');
  const filters = modes.length ? `<div class="person-catalog-controls">
      ${modes.length>1 ? `<div class="person-filter-group" role="group" aria-label="Роль">${chips('pmode',modes)}</div>` : ''}
      <div class="person-filter-group" role="group" aria-label="Тип работы">${chips('pkind',PN_KINDS)}</div>
      <div class="person-filter-group" role="group" aria-label="Сортировка">${chips('psort',PN_SORTS)}</div>
    </div><div class="grid person-credits" id="pGrid"></div>` : `<div class="empty"><b>Фильмография пока недоступна</b>${cachedCredits}
      ${!credits ? '<button class="btn f" type="button" tabindex="-1" data-person-retry data-k="person:retry">Повторить</button>' : ''}</div>`;
  const sidebar = facts.length || bio ? `<aside class="person-sidebar">
    ${facts.length ? `<dl class="person-facts">${facts.map(([label,value]) => `<div><dt>${label}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>` : ''}
    ${bio ? `<section class="person-bio-panel"><h2>Биография</h2><p id="pBio" class="person-bio-text${r.bioOpen ? ' open' : ''}">${esc(bio)}</p><button class="chip f" type="button" tabindex="-1" data-k="bio" data-act="bio" aria-controls="pBio" aria-expanded="${!!r.bioOpen}">${r.bioOpen ? 'Свернуть' : 'Читать полностью'}</button></section>` : ''}
    </aside>` : '';
  view.innerHTML = `<article class="page person-page">
    <header class="person-hero">
      ${featured ? `<img class="person-hero-art" src="${esc(TMI(featured.backdrop_path,'w1280'))}" alt="" decoding="async">` : ''}
      <div class="phead"><div class="pphoto"><span>${esc((p.name || '?')[0])}</span>${photo ? `<img src="${esc(photo)}" alt="" decoding="async">` : ''}</div>
        <div class="pinfo"><h1 class="pname">${esc(p.name)}</h1>${roles.length ? `<p class="person-roles">${esc(roles.join(' · '))}</p>` : ''}</div></div>
    </header>
    <div class="person-profile-layout">${sidebar}<section class="person-filmography" aria-labelledby="pCreditsTitle">
      <div class="person-section-head"><h2 id="pCreditsTitle">Фильмография</h2>${modes.length ? `<div class="person-filter-group" role="group" aria-label="Вид фильмографии">${chips('playout',[['grid','Сетка'],['list','Список']])}</div>` : ''}</div>
      ${filters}</section></div>
    </article>`;
  const page = $('.person-page',view), grid = $('#pGrid',page);
  for (const img of $$('.person-hero img',page)) {
    const remove = () => img.remove();
    if (img.complete && !img.naturalWidth) remove();
    else img.addEventListener('error',remove,{once:true});
  }
  const bioText = $('#pBio',page), bioButton = $('[data-act=bio]',page);
  if (bioText && !r.bioOpen && bioText.scrollHeight <= bioText.clientHeight) bioButton.classList.add('hidden');

  const updateChips = group => {
    for (const button of $$(`[data-${group}]`,page)) {
      const selected = button.dataset[group] === state[group];
      button.classList.toggle('on',selected);
      button.setAttribute('aria-pressed',String(selected));
    }
  };
  const paint = () => {
    grid.innerHTML = pnWorks(credits[state.pmode],state.pkind,state.psort).map(credit => {
      const item = tmdbCard(credit);
      const artwork = credit.backdrop_path ? TMI(credit.backdrop_path,'w780') : '';
      return cardHTML(item,'p:'+item.id,{artwork,lazy:true,sub:[item.year,TYPES[item.type],credit.character || credit.job].filter(Boolean).join(' · ')});
    }).join('') || '<div class="empty"><b>По этому фильтру ничего не найдено</b></div>';
    hookImages(grid);
  };
  if (grid) {
    for (const group of Object.keys(state)) updateChips(group);
    grid.dataset.layout = state.playout;
    paint();
  }
  page.addEventListener('click',e => {
    const button = e.target.closest('button.f');
    if (!button) return;
    if (button === bioButton) {
      r.bioOpen = bioText.classList.toggle('open');
      button.textContent = r.bioOpen ? 'Свернуть' : 'Читать полностью';
      button.setAttribute('aria-expanded',String(r.bioOpen));
      return;
    }
    if (button.hasAttribute('data-person-retry')) { show(r); return; }
    const group = Object.keys(state).find(key => button.dataset[key]);
    if (!group || state[group] === button.dataset[group]) return;
    r[persist[group]] = state[group] = button.dataset[group];
    updateChips(group);
    if (group === 'playout') grid.dataset.layout = state.playout;
    else paint();
  });
}

window.RENDER.person = renderPerson;

/* поиск людей (TMDB) для экрана поиска */
async function peopleSearch(q) {
  if (!tmHas()) return [];
  const j = await tmdb('/search/person', { query: q });
  return (j.results || []).filter((x) => x.profile_path || x.known_for?.length).slice(0, 12).map((x) => ({ id: x.id, name: x.name, photo: x.profile_path ? TMI(x.profile_path, 'w185') : '', dept: ROLE_RU[String(x.known_for_department || '').toLowerCase()] || '' }));
}
