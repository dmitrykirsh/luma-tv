'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { runInNewContext } = require('node:vm');
const { readFileSync } = require('node:fs');
const app = readFileSync(require('node:path').join(__dirname, '../app/src/main/assets/app.js'), 'utf8');

test('empty details are evicted so Retry can load the same title', async () => {
  const cache = new Map([['/info/42', []]]);
  const info = runInNewContext(app.slice(app.indexOf('const info = async id =>'), app.indexOf('async function search(q)')) + 'info', {
    cache, tmdbCardIdentity: () => null, api: path => cache.get(path) || { id: 42, name: 'Title' }
  });
  await assert.rejects(info(42), /Invalid title details/);
  assert.equal((await info(42)).id, 42);
});

test('dialog closes onto its invoking control even after a list rerender', () => {
  let hidden = true, focused;
  const control = k => ({dataset:{k}, isConnected:true, focus(){ focused=this; }});
  const origin = control('sort'), replacement = control('sort'), menu = control('option');
  const modal = {dataset:{}, classList:{
    contains:()=>hidden, remove:()=>{hidden=false;}, add:()=>{hidden=true;}
  }};
  const window = {}, document = { activeElement:{closest:()=>origin} };
  const ctx = {window, document, playerOpen:()=>false, view:{}, $:s=>s==='#modal'?modal:menu, $$:()=>[replacement]};
  runInNewContext(app.slice(app.indexOf('let dialogOrigin ='), app.indexOf('window.lumaBack =')) + 'dlg("sort"); closeDlg()', ctx);
  assert.equal(focused,origin);
  origin.isConnected=false;
  runInNewContext('dlg("sort"); closeDlg()',ctx);
  assert.equal(focused,replacement);
});

test('first home waits for modules and handles launcher link after rendering', async () => {
  let start;
  const order = [];
  runInNewContext(app.slice(app.lastIndexOf("document.addEventListener('DOMContentLoaded'")), {
    document: {addEventListener(event, fn, options) {
      assert.equal(event,'DOMContentLoaded');
      assert.equal(options.once,true);
      start=fn;
    }},
    show:async r=>order.push(r.name), homeReady:false, introStarted:false,
    window:{lumaTakeLauncherLink:()=>order.push('link')}, feedPublish:()=>order.push('feed')
  });
  assert.deepEqual(order,[]);
  await start();
  assert.deepEqual(order,['home','link','feed']);
});
