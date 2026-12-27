'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { createContext, runInContext } = require('node:vm');

const read = file => readFileSync(join(__dirname, '../app/src/main/assets', file), 'utf8');
const app = read('app.js');
const slice = (a,b) => app.slice(app.indexOf(a), app.indexOf(b,app.indexOf(a)));
const lift = 'tmdb:tv:224377:1:2', vk = 'vk~-123_456~'+lift, rtId = 'c'.repeat(32);
const settle = () => new Promise(resolve => setImmediate(resolve));

function fixture({ player = true, playing = true } = {}) {
  const starts = [], commands = [], nodes = new Map(), timers = new Map();
  const document = {addEventListener(){}, createElement: node};
  let timer=0;
  function node() {
    return {
      classList:{add(){},remove(){},toggle(){}},style:{},setAttribute(){},append(){},remove(){},scrollIntoView(){},
      focus(){ document.activeElement=this; },
      set innerHTML(html) {
        this.buttons=Array.from(html.matchAll(/<button[^>]* (data-vod-([a-z]+)(?:="([^"]*)")?)[^>]*>/g), ([,attr,name,value]) => {
          const btn=node();
          btn.attr=attr;
          btn.dataset={['vod'+name[0].toUpperCase()+name.slice(1)]:value||''};
          btn.click=()=>this.onclick({target:{closest:()=>btn}});
          return btn;
        });
      }
    };
  }
  function $(selector,box) {
    if (box) return box.buttons.find(btn => selector==='button' || selector==='['+btn.attr+']');
    if (!nodes.has(selector)) nodes.set(selector,node());
    return nodes.get(selector);
  }
  const scope=createContext({
    window:{},document,$,$$:(_,box)=>box.buttons,LOGO:'<svg></svg>',esc:String,TYPES:{},save(){},toast(){},
    S:{history:[],progress:{[vk]:{t:310,d:3765},[lift]:{t:45,d:3765}},extra:{},seen:{}},
    NATIVE:{
      npCmd(cmd){commands.push(cmd);}, npStart(s){starts.push(JSON.parse(s));},npStop(){commands.push('stop');},
      npTracks:()=>JSON.stringify({speed:1.25})
    },
    setTimeout(fn,ms){timers.set(++timer,{fn,ms});return timer;},clearTimeout(i){timers.delete(i);},
    rtSearch:async()=>[{id:rtId,title:'Title',duration:4000}],
    rtPlayableUrl:async()=> 'https://rt.invalid/master.m3u8',
    VK_UA:'TV',vkPlayableUrl:async()=>'https://vk.invalid/master.m3u8',
    d:{_tmdb:true,kind:'tv',id:'tmdb:tv:224377',name:'Title',type:3,iframe_uri:'url',_lumaEpisodes:{1:[2]},
      _vk:{id:'-123_456',season:1,episode:2}},
    player,playing
  });
  const run=code=>runInContext(code,scope);
  run(slice('const brief =','\n') + '\n' + slice('function addHistory(','/* ================= карточки') +
      slice('function tmdbCardIdentity(','const mediaRouteId') + slice('function tmdbLumaPlayable(','const tmCache') +
      slice('window.lumaBack =','function exitDlg('));
  run(read('nplayer.js'));
  run(read('vod-sources.js'));
  run("npShow=npEnsureDom=npOsd=npApplyPrefs=npPaintPause=()=>{}; npEmbed=async()=>({}); npSource=()=>({hls:'https://lift.invalid/master.m3u8'}); " +
      "addHistory(d,1,2); rememberSource('vk',d._vk.id,d,1,2); NP.lastBtn='source'; " +
      "if(player){npMountVod(d,[],1,2);NP.st={p:3525123,d:3765000,w:playing,pl:playing,b:false};NP.vodRequest={url:'https://vk.invalid/original'};}");
  const open=()=>run('tvOpenVodSources(d,[],1,2,{player})');
  const menu=()=>run('tvVodMenu');
  const click=attr=>{const b=$('[data-vod-'+attr+']',menu().box);assert.ok(b,attr);b.click();};
  const key=key=>scope.window.tvVodKey({key,preventDefault(){}});
  const ready=(p=3525123,d=3765000)=>{
    scope.window.npEvent('ready');
    scope.window.npState({p,d,w:false,b:false,pl:false});
  };
  return {scope,document,run,starts,commands,open,menu,click,key,ready,timers,
    state:scope.S,np:run('NP'),back:scope.window.lumaBack};
}

test('VK to Luma changes the source only after a successful seek, preserving independent episode keys', async () => {
  const f=fixture();
  f.open();
  assert.equal(f.document.activeElement.dataset.vodSource,'vk');
  f.key('ArrowUp');
  f.key('Enter');
  await settle();
  assert.deepEqual(f.commands,['pause']);
  assert.equal(f.starts[0].startMs,3525123);
  assert.equal(f.starts[0].playing,false);
  assert.equal(f.starts[0].speed,1.25);
  assert.equal(f.np.key,vk);
  assert.equal(f.state.history[0].source,'vk');
  assert.equal(f.state.progress[vk].t,3525);
  assert.equal(f.state.progress[lift].t,45);
  f.ready();
  assert.equal(f.menu(),null);
  assert.equal(f.np.key,lift);
  assert.equal(f.np.d._vk,undefined);
  assert.equal(f.state.history[0].source,undefined);
  assert.equal(f.state.progress[lift].t,3525);
  assert.deepEqual(f.commands,['pause','play']);
});

test('Rutube inherits paused position and uses a separate key on the same episode', async () => {
  const f=fixture({playing:false});
  f.open();
  f.click('source="rutube"');
  await settle();
  f.click('video="0"');
  await settle();
  assert.equal(f.starts[0].startMs,3525123);
  f.ready();
  assert.equal(f.np.key,'rutube~'+rtId+'~'+lift);
  assert.equal(f.np.d._vk,undefined);
  assert.equal(f.np.d._rutube.id,rtId);
  assert.equal(f.state.history[0].source,'rutube');
  assert.equal(f.state.progress[vk].t,3525);
  assert.equal(f.state.progress[lift].t,45);
  assert.equal(f.state.progress[f.np.key].t,3525);
  assert.deepEqual(f.commands,[]);
});

test('Back from a pending search, then Back again, returns to the original player and ignores stale results', async () => {
  const f=fixture();
  let resolve;
  f.scope.rtSearch=()=>new Promise(r=>resolve=r);
  f.open();
  f.click('source="rutube"');
  assert.equal(f.back(),true);
  assert.equal(f.menu().page,'sources');
  assert.equal(f.back(),true);
  resolve([{id:rtId,title:'late'}]);
  await settle();
  assert.equal(f.menu(),null);
  assert.equal(f.np.mode,'ctl');
  assert.equal(f.np.key,vk);
  assert.deepEqual(f.commands,['pause','play']);
  assert.equal(f.starts.length,0);
});

test('A shorter result needs an explicit start option. Back returns to the result list', async () => {
  const f=fixture();
  f.scope.rtSearch=async()=>[{id:rtId,title:'Short',duration:1200}];
  f.open();
  f.click('source="rutube"');
  await settle();
  f.click('video="0"');
  assert.equal(f.menu().page,'position');
  assert.deepEqual(Object.keys(f.menu().starts),['zero']);
  f.key('ArrowLeft');
  assert.equal(f.menu().page,'results');
  f.key('Escape');
  assert.equal(f.menu().page,'sources');
  f.key('Backspace');
  assert.equal(f.menu(),null);
  assert.equal(f.starts.length,0);
});

test('Failed, cancelled or unsupported seeks restore the original playback request', async () => {
  for (const outcome of ['error','cancel','short','reset','timeout']) {
    const f=fixture();
    f.open();
    f.click('source="luma"');
    await settle();
    if (outcome==='error') f.scope.window.npEvent('error');
    if (outcome==='cancel') f.back();
    if (outcome==='short') f.ready(3525123,600000);
    if (outcome==='reset') f.ready(0);
    if (outcome==='timeout') [...f.timers.values()].find(x=>x.ms===25000).fn();
    assert.equal(f.menu(),null,outcome);
    assert.equal(f.starts[1].url,'https://vk.invalid/original');
    assert.equal(f.starts[1].startMs,3525123);
    assert.equal(f.starts[1].playing,true);
    assert.equal(f.np.key,vk);
    assert.equal(f.state.history[0].source,'vk');
    assert.equal(f.state.progress[lift].t,45);
  }
});

test('Title card offers transferred, source-specific and zero time before starting', async () => {
  const f=fixture({player:false});
  f.open();
  f.click('source="luma"');
  await settle();
  assert.equal(f.menu().starts.transfer,310000);
  assert.equal(f.menu().starts.resume,45000);
  assert.equal(f.menu().starts.zero,0);
  f.click('start="transfer"');
  assert.equal(f.starts[0].startMs,310000);
  f.ready(310000);
  assert.equal(f.state.progress[lift].t,310);
  assert.equal(f.state.progress[vk].t,310);
  assert.equal(f.np.key,lift);
  assert.equal(f.np.on,true);
});

test('Menu excludes standalone players and anime, and never opens an unavailable TMDB episode',async () => {
  const f=fixture({player:false});
  for (const item of [{id:1,_ao:{}},{id:1,type:6},{id:'ao:test'},{id:'live:test'}]) {
    f.scope.item=item;
    assert.equal(f.run('tvVodSupported(item)'),false);
  }
  f.scope.d._lumaEpisodes={1:[1]};
  f.open();
  f.click('source="luma"');
  await settle();
  assert.equal(f.menu().page,'sources');
  assert.equal(f.starts.length,0);
  assert.equal(f.state.history[0].source,'vk');
});

test('Playback can transfer into the final 45 seconds. Historical resumes keep their usual cutoff', async () => {
  const f=fixture();
  f.np.st.p=3750123;
  f.open();
  f.click('source="luma"');
  await settle();
  assert.equal(f.starts[0].startMs,3750123);
  f.ready(3750123);
  assert.equal(f.np.key,lift);
  assert.deepEqual(f.commands,['pause','play']);
  assert.equal(f.run('resumeInfo(d.id,1,2)'),null);
});

test('Pending TMDB lookups support cancellation and cannot auto-start after Back', async () => {
  const f=fixture({player:false});
  let resolve;
  delete f.scope.d._vk;
  delete f.scope.d.iframe_uri;
  f.scope.d._lumaLookup=new Promise(r=>resolve=r);
  f.run('tvOpenVodSources(d,[],1,2,{waitForLuma:true})');
  assert.equal(f.menu().page,'lookup');
  assert.equal(f.back(),true);
  resolve({iframe_uri:'url',episodes:{1:[2]}});
  await settle();
  assert.equal(f.menu(),null);
  assert.deepEqual(f.starts,[]);
});

test('Switching back to the last VK result keeps the live Luma time even if a fresh search fails', async () => {
  const f=fixture();
  f.open();
  f.click('source="luma"');
  await settle();
  f.ready();
  f.scope.vkSearch=async()=>{ throw Error('offline'); };
  f.np.st.p=3610777;
  f.np.st.w=true;
  f.run('tvOpenVodSources(NP.d,NP.seasons,NP.season,NP.episode,{player:true})');
  f.click('source="vk"');
  await settle();
  assert.equal(f.menu().items.length,1);
  assert.equal(f.menu().items[0].id,'-123_456');
  f.click('video="0"');
  await settle();
  assert.equal(f.starts[1].startMs,3610777);
  f.ready(3610777);
  assert.equal(f.np.key,vk);
  assert.equal(f.state.history[0].source,'vk');
  assert.equal(f.state.progress[vk].t,3610);
  assert.equal(f.state.progress[lift].t,3610);
});

test('Starting over from a pending TMDB card ignores an alternate source bookmark', async () => {
  const f=fixture({player:false});
  delete f.scope.d._vk;
  delete f.scope.d.iframe_uri;
  f.scope.d._lumaLookup=Promise.resolve(null);
  f.scope.vkSearch=async()=>[];
  f.run('tvOpenVodSources(d,[],1,2,{waitForLuma:true,fromStart:true})');
  await settle();
  f.click('source="vk"');
  await settle();
  f.click('video="0"');
  await settle();
  assert.equal(f.starts[0].startMs,0);
  assert.equal(f.back(),true);
  assert.deepEqual(f.commands,['stop']);
  assert.equal(f.state.progress[vk].t,310);
});
