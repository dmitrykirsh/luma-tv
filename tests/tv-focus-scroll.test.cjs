'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');

const source = readFileSync(path.join(__dirname, '../app/src/main/assets/app.js'), 'utf8');
function part(start, end) {
  const i = source.indexOf(start), j = source.indexOf(end, i);
  assert.ok(i >= 0 && j > i, 'Missing app.js section ' + start);
  return source.slice(i, j);
}

// Run the actual D-pad and route handlers with a deterministic WebView frame clock.
function fixture(webAnimations = false) {
  const frames = new Map();
  let time = 0, id = 0;
  const document = { body: {}, activeElement: null, timeline: { get currentTime() { return time; } } };
  const window = { RENDER: { next() {} } };
  const stage = { getBoundingClientRect: () => ({ left: 8, top: 4 }) };
  const view = {
    isConnected: true, clientHeight: 1080, scrollHeight: 8000, scrollTop: 0,
    contains: el => el?.isConnected
  };
  const hidden = { classList: { contains: cls => cls === 'hidden' } };
  const api = runInNewContext([
    part('async function show(r, restore)', 'function focusRail('),
    part('const visible = (el)', "document.addEventListener('keydown'"),
    part('function hScroller(', "document.addEventListener('focusin'"),
    '({cardNeighbor, move, scrollFocusTo, stopFocusScroll, focusOffset, ensureVisible, show})'
  ].join('\n'), {
    document, stage, view, SC: 0.5, RAIL: 96, route: {name: 'home'}, renderToken: 1,
    window, queuedPosters:new Set(), paintTop() {}, focusFirst() {}, alive: () => true,
    $: () => hidden, $$: () => assert.fail('Card navigation scanned all focus targets'),
    performance: { now: () => time },
    requestAnimationFrame(fn) { frames.set(++id, fn); return id; },
    cancelAnimationFrame(key) { frames.delete(key); }
  });
  function advance(count = 1) {
    for (let i = 0; i < count; i++) {
      time += 1000 / 60;
      for (const [key, fn] of [...frames]) if (frames.delete(key)) fn(time);
    }
  }
  function settle() {
    for (let i = 0; i < 120 && frames.size; i++) advance();
    assert.equal(frames.size, 0, 'Scroll never settled');
  }

  // Keep the visual transform independent of focusOffset(). The effect reports
  // eased progress while the timeline itself can remain between frames.
  function layer(cls) {
    return {
      classList: { contains: name => name === cls },
      get firstElementChild() { return this.children?.[0]; },
      animate(keyframes) {
        const anim = {
          keyframes, progress: null, cancelled: false,
          effect: { getComputedTiming: () => ({progress: anim.progress}) },
          cancel() { this.cancelled = true; },
          finish() { this.progress = 1; this.onfinish?.(); }
        };
        this.animation = anim;
        return anim;
      }
    };
  }
  function displacement(box, axis) {
    const anim = box.firstElementChild?.animation;
    if (!anim || anim.cancelled) return 0;
    const points = anim.keyframes.map(({transform}) => {
      const xyz = /^translate3d\((.*)\)$/.exec(transform)[1].split(',');
      return parseFloat(xyz[axis]);
    });
    return points[0] + (points[1] - points[0]) * (anim.progress ?? 0);
  }
  function replacePage() {
    view.firstElementChild = layer('page');
    view.childElementCount = 1;
    return view.firstElementChild;
  }
  if (webAnimations) replacePage();
  function cards(count, { id = '', top = 118, shift = 0, previous, wrapped = false } = {}) {
    const section = id ? null : {
      offsetTop: top, matches: s => s === '.sec',
      querySelector: s => s === ':scope > .track' ? row : null,
      previousElementSibling: previous?.parentElement
    };
    if (previous) previous.parentElement.nextElementSibling = section;
    const row = {
      id, parentElement: section || view, isConnected: true,
      classList: { contains: cls => !id && cls === 'track' },
      clientWidth: 1824, scrollWidth: id ? 1824 : 96 + count * 244 - 24, scrollLeft: shift,
      get firstElementChild() { return this.children[0]; }
    };
    const items = wrapped ? Object.assign(layer('track-items'), {parentElement: row}) : row;
    if (wrapped) row.children = [items];
    const columns = !id ? count : id === 'dEps' ? 5 : 7;
    items.children = Array.from({length: count}, (_, i) => ({
      isConnected: true, parentElement: items, offsetParent: items, offsetLeft: (wrapped ? 0 : 48) + i % columns * 244,
      get nextElementSibling() { return items.children[i+1]; },
      get previousElementSibling() { return items.children[i-1]; },
      classList: { contains: cls => cls === 'f' || (id !== 'dEps' && cls === 'card') },
      matches(s) { return s === '.f' || (s === '.card.f' && id !== 'dEps'); },
      closest: s => s === '.sec' ? section : null,
      getClientRects() { return this.offsetParent ? [this.getBoundingClientRect()] : []; },
      getBoundingClientRect() {
        const x = 96 + (wrapped ? 48 : 0) + this.offsetLeft - row.scrollLeft + displacement(row, 0);
        const y = top + 60 + Math.floor(i / columns) * 460 - view.scrollTop + displacement(view, 1);
        return { left: 8 + x / 2, top: 4 + y / 2, width: 110, height: 210 };
      },
      focus(options) {
        assert.equal(options.preventScroll, true);
        document.activeElement = this;
        api.ensureVisible(this);
      }
    }));
    row.childElementCount = row.children.length;
    return row;
  }
  return { ...api, cards, view, document, window, frames, advance, settle, replacePage };
}

test('Grid shortcuts respect row edges and clamp down to the last card of a short row', () => {
  const { cardNeighbor, cards } = fixture();
  for (const [id, width] of [['grid', 7], ['platformGrid', 7], ['dEps', 5]]) {
    const items = cards(width + 2, {id}).children;
    assert.equal(cardNeighbor(items[0], 'up'), null);
    assert.equal(cardNeighbor(items[width-1], 'right'), null);
    assert.equal(cardNeighbor(items[width], 'left'), null);
    assert.equal(cardNeighbor(items[width], 'right'), items[width+1]);
    assert.equal(cardNeighbor(items[width-1], 'down'), items[width+1]);
    assert.equal(cardNeighbor(items[width+1], 'up'), items[1]);
    assert.equal(cardNeighbor(items[width], 'down'), null);
    items[1].offsetParent = null;
    assert.equal(cardNeighbor(items[0], 'right'), null);
  }
});

test('Adjacent tracks preserve the on-screen column and leave headers to spatial navigation', () => {
  const { cardNeighbor, cards } = fixture();
  const a = cards(16, {shift: 4 * 244});
  const b = cards(16, {shift: 244, previous: a});
  const c = cards(2, {previous: b});
  assert.equal(cardNeighbor(a.children[0], 'left'), null);
  assert.equal(cardNeighbor(a.children[15], 'right'), null);
  assert.equal(cardNeighbor(a.children[6], 'right'), a.children[7]);
  assert.equal(cardNeighbor(a.children[6], 'down'), b.children[3]);
  assert.equal(cardNeighbor(b.children[3], 'up'), a.children[6]);
  assert.equal(cardNeighbor(b.children[3], 'down'), c.children[1]);
  b.parentElement.querySelector = s => s === ':scope > .f' ? {} : b;
  assert.equal(cardNeighbor(a.children[6], 'down'), null);
  assert.equal(cardNeighbor(b.children[3], 'up'), null);
});

test('Held Down keeps the focused row in view and reversing never completes a stale scroll', () => {
  const f = fixture();
  const rows = [f.cards(14)];
  for (let i = 1; i < 10; i++) rows.push(f.cards(14, {top: 118 + i * 540, previous: rows[i-1]}));
  rows[0].children[3].focus({preventScroll: true});
  for (let i = 1; i < rows.length; i++) {
    const before = f.view.scrollTop;
    f.move('down');
    assert.equal(f.document.activeElement, rows[i].children[3]);
    assert.equal(f.frames.size, 1);
    f.advance(4);
    assert.ok(f.view.scrollTop > before);
    const r = f.document.activeElement.getBoundingClientRect();
    assert.ok(r.top >= 4 && r.top + r.height <= 544, 'Focus fell behind repeated key presses');
  }
  const before = f.view.scrollTop;
  f.move('up');
  f.advance();
  assert.ok(f.view.scrollTop < before);
  f.move('up');
  f.settle();
  assert.equal(f.document.activeElement, rows[7].children[3]);
  assert.equal(f.view.scrollTop, 7 * 540);
});

test('Grid visibility follows the latest focus even if it reverses before a frame', () => {
  const f = fixture();
  const {children} = f.cards(91, {id: 'grid'});
  children[2].focus({preventScroll: true});
  for (let i = 0; i < 7; i++) {
    f.move('down');
    f.advance(4);
  }
  assert.equal(f.document.activeElement, children[51]);
  assert.ok(f.view.scrollTop > 0);
  // The target advances again before the previous scroll is finished.
  f.move('down');
  for (let i = 0; i < 4; i++) f.move('up');
  f.settle();
  const selected = f.document.activeElement;
  assert.equal(selected, children[30]);
  const r = selected.getBoundingClientRect();
  assert.ok(r.top >= 4 + 104 / 2 && r.top + r.height <= 544);
});

test('Horizontal scroll has an independent target and instant restore cancels both axes', () => {
  const f = fixture(), track = f.cards(18, {top: 658});
  const card = track.children[12];
  f.ensureVisible(card);
  assert.equal(f.frames.size, 2);
  f.advance();
  const queued = [...f.frames.keys()];
  f.ensureVisible(card);
  assert.deepEqual([...f.frames.keys()], queued, 'Repeated focus restarted the same motion');
  f.ensureVisible(track.children[0], true);
  assert.equal(f.frames.size, 0);
  f.advance(30);
  assert.equal(f.view.scrollTop, 540);
  assert.equal(track.scrollLeft, 0);
  f.scrollFocusTo(track, 99999, true);
  assert.equal(track.scrollLeft, track.scrollWidth - track.clientWidth);
});

test('Stopping, replacing a page, or detaching a track discards pending frame writes', async () => {
  const f = fixture();
  f.scrollFocusTo(f.view, 2000);
  f.advance();
  const stopped = f.view.scrollTop;
  f.stopFocusScroll(f.view);
  f.settle();
  assert.equal(f.view.scrollTop, stopped);
  const track = f.cards(18);
  f.scrollFocusTo(track, 500);
  track.isConnected = false;
  f.scrollFocusTo(f.view, 3000);
  await f.show({name: 'next'});
  f.settle();
  assert.equal(f.view.scrollTop, 0);
  assert.equal(track.scrollLeft, 0);
  f.scrollFocusTo(f.view, 3000);
  await f.show({name: 'next'}, {scroll: 731});
  f.settle();
  assert.equal(f.view.scrollTop, 731);
});

test('Web Animations retarget from eased progress and ignore a former animation finishing late', () => {
  const f = fixture(true), page = f.view.firstElementChild;
  const card = f.cards(21, {id:'grid'}).children[7];
  const top = () => card.getBoundingClientRect().top;
  const initial = top();
  f.scrollFocusTo(f.view, 500);
  const first = page.animation;
  assert.equal(first.startTime, f.document.timeline.currentTime);
  assert.equal(f.frames.size, 0);
  assert.equal(f.view.scrollTop, 500);
  assert.equal(f.focusOffset(f.view), 500);
  assert.equal(top(), initial);
  f.advance();
  first.progress = 0.75;
  assert.equal(f.focusOffset(f.view), 125);
  f.scrollFocusTo(f.view, 500);
  assert.equal(page.animation, first, 'Same goal restarted the animation');
  const atRepeat = top();
  f.scrollFocusTo(f.view, 975);
  assert.ok(first.cancelled);
  assert.equal(top(), atRepeat);
  const second = page.animation;
  second.progress = 0.5;
  first.finish();
  assert.equal(f.focusOffset(f.view), 300);
  const atReverse = top();
  f.scrollFocusTo(f.view, 175);
  assert.ok(second.cancelled);
  assert.equal(top(), atReverse, 'Changing direction jumped to the previous goal');
  assert.equal(f.focusOffset(f.view), -500);
  page.animation.finish();
  assert.equal(f.focusOffset(f.view), 0);
  assert.equal(top(), initial - 175 / 2);
});

test('Wrapped tracks keep the same screen column and scroll only the row of the focused card', () => {
  const f = fixture(true);
  const a = f.cards(18, {wrapped:true, shift:4 * 244});
  const b = f.cards(18, {wrapped:true, shift:244, previous:a, top:658});
  const row = a.firstElementChild, items = row.children;
  assert.equal(f.cardNeighbor(items[0], 'left'), null);
  assert.equal(f.cardNeighbor(items[17], 'right'), null);
  items[6].focus({preventScroll:true});
  f.move('down');
  assert.equal(f.document.activeElement, b.firstElementChild.children[3]);
  f.move('up');
  assert.equal(f.document.activeElement, items[6]);
  items[10].focus({preventScroll:true});
  f.move('right');
  assert.equal(f.document.activeElement, items[11]);
  const first = row.animation;
  first.progress = 0.5;
  const left = items[11].getBoundingClientRect().left;
  f.move('right');
  assert.equal(f.document.activeElement, items[12]);
  assert.ok(first.cancelled);
  assert.equal(items[11].getBoundingClientRect().left, left);
  row.animation.finish();
  const r = items[12].getBoundingClientRect();
  assert.ok(r.left + r.width <= 8 + 1920 / 2 && r.left >= 8 + 96 / 2);
  const direct = f.cards(18, {wrapped:true});
  f.ensureVisible(direct.firstElementChild.children[12], true);
  assert.equal(a.scrollLeft, direct.scrollLeft, 'A partial transform altered the final column');
  f.move('left');
  assert.equal(f.document.activeElement, items[11]);
  f.ensureVisible(items[0]);
  assert.ok(f.focusOffset(a) < 0);
  const reverse = row.animation;
  f.ensureVisible(items[0], true);
  assert.ok(reverse.cancelled);
  assert.equal(a.scrollLeft, 0);
  assert.equal(f.focusOffset(a), 0);
  assert.equal(b.scrollLeft, 244);
  assert.equal(b.firstElementChild.animation, undefined);
  assert.equal(f.frames.size, 0);
});

test('Rapid D-pad steps keep the animated page visible and the grid aligned without accumulating transforms', () => {
  const f = fixture(true), page = f.view.firstElementChild;
  const rows = [f.cards(14, {wrapped:true})];
  for (let i = 1; i < 9; i++) rows.push(f.cards(14, {wrapped:true, previous:rows[i-1], top:118 + i * 540}));
  rows[0].firstElementChild.children[2].focus({preventScroll:true});
  for (const row of rows.slice(1)) {
    f.move('down');
    page.animation.progress = 0.75;
    assert.equal(f.document.activeElement, row.firstElementChild.children[2]);
    const r = f.document.activeElement.getBoundingClientRect();
    assert.ok(r.top >= 4 + 104 / 2 && r.top + r.height <= 544);
    f.advance();
  }
  f.ensureVisible(rows[0].firstElementChild.children[0], true);
  assert.ok(page.animation.cancelled);
  assert.equal(f.view.scrollTop, 0);
  const grid = f.cards(70, {id:'grid'});
  grid.children[0].focus({preventScroll:true});
  for (let i = 0; i < 6; i++) {
    f.move('down');
    page.animation.progress = 0.625;
  }
  page.animation.finish();
  const selected = f.document.activeElement;
  assert.equal(selected, grid.children[42]);
  const r = selected.getBoundingClientRect(), end = f.view.scrollTop;
  assert.ok(r.top >= 4 + 104 / 2 && r.top + r.height <= 544);
  f.scrollFocusTo(f.view, 0, true);
  f.ensureVisible(selected, true);
  assert.equal(end, f.view.scrollTop, 'Small steps and an instant jump must reach the same row');
  assert.equal(f.frames.size, 0);
});

test('Stopping and restoring a route release Web Animations on the old and new page', async () => {
  const f = fixture(true);
  f.scrollFocusTo(f.view, 700);
  const stopped = f.view.firstElementChild.animation;
  f.stopFocusScroll(f.view);
  assert.ok(stopped.cancelled);
  assert.equal(f.focusOffset(f.view), 0);
  f.scrollFocusTo(f.view, 1200);
  const old = f.view.firstElementChild.animation;
  f.window.RENDER.next = () => { f.replacePage(); f.scrollFocusTo(f.view, 900); };
  await f.show({name:'next'}, {scroll:331});
  assert.ok(old.cancelled);
  assert.ok(f.view.firstElementChild.animation.cancelled);
  const current = f.view.firstElementChild.animation;
  old.finish();
  current.finish();
  assert.equal(f.view.scrollTop, 331);
  assert.equal(f.focusOffset(f.view), 0);
});
