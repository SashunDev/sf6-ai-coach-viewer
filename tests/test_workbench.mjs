// Behavioral regressions without network, credentials, or browser-layout claims.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM,VirtualConsole} from 'jsdom';
import * as library from '../youtube-library-core.mjs';
import * as seek from '../youtube-seek-core.mjs';
import * as cache from '../youtube-library-cache.mjs';
import * as studio from '../youtube-studio-support.mjs';
import * as controls from '../youtube-player-controls.mjs';
import * as notesCore from '../youtube-notes-core.mjs';
import {FIXED_CHARACTER_DEFINITIONS as fixedDefinitions} from './youtube_character_fixtures.mjs';

const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const module=readFileSync(new URL('../youtube-review.mjs',import.meta.url),'utf8')
 .replace(/^import \{([^}]+)\} from "\.\/([^\"]+)";/gm,(_line,names,file)=>
  'const {'+names+'}=window.__dependencies['+JSON.stringify(file)+'];');
// Issue #39: fixtures use the upload title format so they appear in the initial エド tab.
const videos=[{id:'AAAAAAAAAAA',title:'2026-11-15 09:00｜エド vs 合成相手A｜勝ち｜#01',publishedAt:'2026-11-15T00:00:00Z',thumbnail:''},
 {id:'BBBBBBBBBBB',title:'2026-11-14 09:00｜エド vs 合成相手B｜負け｜#02',publishedAt:'2026-11-14T00:00:00Z',thumbnail:''}];
const tick=()=>new Promise(resolve=>setTimeout(resolve,10));
test('Owner video button alternates pause and play using actual player state',async()=>{
 const t=setup();try{
  assert.equal(t.d.getElementById('youtubePause').disabled,true);
  t.click('youtubeOpen');t.d.querySelector('.youtube-card').click();await tick();
  const player=t.calls.players[0],button=t.d.getElementById('youtubePause');
  assert.equal(button.textContent,'再生');
  t.click('youtubePause');assert.equal(player.state,1);assert.equal(button.textContent,'一時停止');
  t.click('youtubePause');assert.equal(player.state,2);assert.equal(button.textContent,'再生');
  t.click('youtubeNext');assert.ok(player.requests.length>0);
  t.click('youtubePause');assert.equal(player.state,1);
  const prevCount=player.requests.length;t.click('youtubeNext');assert.equal(player.requests.length,prevCount);
  t.click('youtubeBack');assert.equal(button.disabled,true);
  assert.equal(t.errors.length,0);
 }finally{t.close();}
});
for(const transition of ['inline PLAYING','PLAYING before checkpoint','BUFFERING then PLAYING','PLAYING without event']){
 test('Owner restores paused seek after '+transition,async()=>{
  const t=setup({controlSeekTimers:true});try{
   t.click('youtubeOpen');t.d.querySelector('.youtube-card').click();await tick();
   const player=t.calls.players[0],toggle=t.d.getElementById('youtubePause');
   assert.equal(player.state,2);
   if(transition==='inline PLAYING')player.afterSeek=()=>player.emitState(1);
   t.click('youtubeNextTen');
   assert.ok(Math.abs(player.requests[0]-(42+10/30))<.00001);
   if(transition==='PLAYING before checkpoint')player.emitState(1);
   if(transition==='BUFFERING then PLAYING'){
    player.emitState(3);t.runSeekChecks();
    assert.equal(player.pauseCalls,0);
    player.emitState(1);
   }else if(transition==='PLAYING without event')player.state=1;
   t.runSeekChecks();
   assert.equal(player.pauseCalls,1);
   assert.equal(player.state,2);assert.equal(toggle.textContent,'再生');
   player.config.events.onStateChange({target:player,data:1});
   assert.equal(player.pauseCalls,1);
   assert.equal(t.errors.length,0);
  }finally{t.close();}
 });
}
test('Owner explicit Play invalidates all previous seek checks',async()=>{
 const t=setup({controlSeekTimers:true});try{
  t.click('youtubeOpen');t.d.querySelector('.youtube-card').click();await tick();
  const player=t.calls.players[0];
  t.click('youtubeNext');t.click('youtubeNextSec');
  assert.ok(Math.abs(player.requests[1]-(43+1/30))<.00001);
  t.click('youtubePause');t.runSeekChecks();
  assert.equal(player.playCalls,1);assert.equal(player.pauseCalls,0);
  assert.equal(player.state,1);
  assert.equal(t.d.getElementById('youtubePause').textContent,'一時停止');
  assert.equal(t.errors.length,0);
 }finally{t.close();}
});
test('Owner old seek checks cannot pause a switched video or an errored player',async()=>{
 const t=setup({controlSeekTimers:true});try{
  t.click('youtubeOpen');t.d.querySelector('.youtube-card').click();await tick();
  const player=t.calls.players[0];
  t.click('youtubeNext');t.d.querySelectorAll('.youtube-card')[1].click();
  player.emitState(1);t.runSeekChecks();
  assert.equal(player.pauseCalls,0);
  player.emitState(2);t.click('youtubeNext');
  player.config.events.onError({target:player,data:101});
  player.emitState(1);
  assert.equal(player.pauseCalls,0);
  assert.equal(t.d.getElementById('youtubePause').disabled,true);
  assert.equal(t.d.getElementById('youtubeNext').disabled,true);
  t.d.querySelectorAll('.youtube-card')[0].click();await tick();
  const replacement=t.calls.players[1];
  replacement.emitState(1);player.emitState(1);t.runSeekChecks();
  assert.equal(player.pauseCalls,0);assert.equal(replacement.pauseCalls,0);
  replacement.emitState(2);
  t.click('youtubeNext');t.click('youtubeClear');
  replacement.emitState(1);t.runSeekChecks();
  assert.equal(replacement.pauseCalls,0);
  assert.equal(t.errors.length,0);
 }finally{t.close();}
});
test('Studio support is disabled before selection, updates safely, and preserves playback and memo',async()=>{
 const t=setup();try{
  const saved=JSON.parse(t.w.localStorage.getItem(cache.CACHE_KEY));
  saved.items[0].title='2026-11-16 21:26｜エド vs Sample｜勝ち｜#01';
  saved.items[1].title='<img src=x onerror=alert(1)> Sample';
  t.w.localStorage.setItem(cache.CACHE_KEY,JSON.stringify(saved));
  assert.equal(t.d.getElementById('youtubeStudioOpen').disabled,true);
  t.click('youtubeOpen');assert.equal(t.d.getElementById('youtubeStudioOpen').disabled,true);
  t.d.querySelector('.youtube-card').click();await tick();
  const player=t.calls.players[0];player.state=1;
  t.d.getElementById('youtubeNote').value='keep this memo';
  const cacheBefore=t.w.localStorage.getItem(cache.CACHE_KEY);
  t.click('youtubeStudioOpen');
  assert.equal(t.d.getElementById('youtubeStudioDialog').open,true);
  assert.equal(t.d.getElementById('youtubeStudioKeyword').value,'2026-11-16 21:26');
  assert.equal(t.d.getElementById('youtubeStudioFullTitle').value,saved.items[0].title);
  t.click('youtubeStudioCopyKeyword');await tick();t.click('youtubeStudioCopyTitle');await tick();
  assert.deepEqual(t.calls.copies,['2026-11-16 21:26',saved.items[0].title]);
  assert.ok(t.d.getElementById('youtubeStudioStatus').textContent.includes('コピーしました'));
  assert.equal(player.state,1);assert.equal(player.time,42);
  assert.equal(t.d.getElementById('youtubeNote').value,'keep this memo');
  assert.equal(t.w.localStorage.getItem(cache.CACHE_KEY),cacheBefore);
  // A title outside the format stays reachable under その他 → 未分類.
  t.click('youtubeCharacter-other');t.d.querySelector('.youtube-card').click();await tick();
  assert.equal(t.d.getElementById('youtubeStudioFullTitle').value,saved.items[1].title);
  assert.equal(t.d.getElementById('youtubeStudioKeyword').value,saved.items[1].title);
  assert.equal(t.d.querySelector('#youtubeStudioDialog img'),null);
  assert.equal(t.d.getElementById('youtubeStudioStatus').textContent,'');
  assert.equal(t.d.getElementById('youtubeStudioLink').href,'https://studio.youtube.com/');
  Object.defineProperty(t.w.navigator,'clipboard',{value:{writeText:async()=>{throw Error('denied');}}});
  t.click('youtubeStudioCopyKeyword');await tick();
  const field=t.d.getElementById('youtubeStudioKeyword');
  assert.equal(t.d.activeElement,field);assert.equal(field.selectionStart,0);assert.equal(field.selectionEnd,field.value.length);
  assert.ok(t.d.getElementById('youtubeStudioStatus').textContent.includes('手動コピー'));
  t.d.querySelector('#youtubeStudioDialog [data-close-dialog]').click();
  assert.equal(t.d.getElementById('youtubeStudioDialog').open,false);
  assert.equal(t.d.body.dataset.reviewMode,'youtube');
  t.click('youtubeClear');assert.equal(t.d.getElementById('youtubeStudioOpen').disabled,true);
  assert.equal(t.d.getElementById('youtubeStudioFullTitle').value,'');
  assert.equal(t.errors.length,0);
 }finally{t.close();}
});
test('fine controls precede seconds and recovery is outside settings, hidden by default',()=>{
 const t=setup();try{
  const controls=t.d.querySelector('.ytr-seek-controls');
  assert.equal(controls.firstElementChild.className,'seek-fine');
  assert.equal(controls.lastElementChild.className,'seek-seconds');
  assert.equal(t.d.getElementById('youtubeRecovery').hidden,true);
  assert.equal(t.d.getElementById('youtubeLocalFallback').closest('dialog'),null);
 }finally{t.close();}
});

test('embed error exposes direct MP4 picker and preserves owner state on return',async()=>{
 const t=setup();try{
  t.click('youtubeOpen');t.d.querySelector('.youtube-card').click();await tick();
  const player=t.calls.players[0];
  t.d.getElementById('youtubeClientId').value='12345-test.apps.googleusercontent.com';
  t.click('youtubeConnect');await tick();
  const saved=t.w.localStorage.getItem(cache.CACHE_KEY);
  assert.equal(t.calls.oauth,1);
  t.d.getElementById('youtubeNote').value='復旧中も残すメモ';
  assert.equal(t.d.getElementById('youtubeRecovery').hidden,true);
  player.config.events.onError({target:player,data:101});
  assert.equal(t.d.getElementById('youtubeRecovery').hidden,false);
  assert.equal(t.d.getElementById('youtubeSettings').open,false);
  let picker=0;t.d.getElementById('fileInput').click=()=>picker++;
  t.click('youtubeLocalFallback');
  assert.equal(t.d.body.dataset.reviewMode,'local');assert.equal(picker,1);
  assert.equal(t.w.localStorage.getItem(cache.CACHE_KEY),saved);
  t.click('youtubeOpen');
  assert.equal(t.d.getElementById('youtubeNote').value,'復旧中も残すメモ');
  assert.equal(player.time,42);assert.equal(player.state,2);
  t.click('youtubeRefresh');await tick();assert.equal(t.calls.oauth,1);
  assert.equal(t.d.querySelectorAll('.youtube-card').length,2);
  t.d.querySelectorAll('.youtube-card')[1].click();await tick();
  assert.equal(t.d.getElementById('youtubeRecovery').hidden,true);
  assert.equal(t.errors.length,0);
 }finally{t.close();}
});
function setup({saved=true,hash='',savedAt=Date.now()-1000,controlSeekTimers=false,list=videos,partial=false,definitions=fixedDefinitions}={}){
 const errors=[];const console=new VirtualConsole();console.on('jsdomError',e=>errors.push(e));
 const dom=new JSDOM(html,{url:'https://viewer.example/'+hash,runScripts:'dangerously',virtualConsole:console,
  beforeParse(w){w.scrollTo=()=>{};w.Element.prototype.scrollIntoView=()=>{};
   w.HTMLMediaElement.prototype.pause=function(){};w.HTMLMediaElement.prototype.load=function(){};
   w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
   w.HTMLDialogElement.prototype.close=function(){this.open=false;};
  }});
 const w=dom.window,d=w.document,calls={oauth:0,api:0,copies:[],players:[]};
 const seekChecks=[];
 if(controlSeekTimers){
  const schedule=w.setTimeout.bind(w);
  w.setTimeout=(fn,delay,...args)=>delay===1000
   ?seekChecks.push(()=>fn(...args)):schedule(fn,delay,...args);
 }
 // UI tests use fixed definitions through this test-side injection; definitions:null runs production ones.
 w.__dependencies={'youtube-library-core.mjs':definitions?{...library,CHARACTER_DEFINITIONS:definitions}:library,'youtube-seek-core.mjs':seek,'youtube-library-cache.mjs':cache,'youtube-studio-support.mjs':studio,'youtube-player-controls.mjs':controls,'youtube-notes-core.mjs':notesCore};
 if(saved)cache.writeCache(w.localStorage,list,partial,savedAt);
 w.google={accounts:{oauth2:{initTokenClient:({callback})=>({requestAccessToken:()=>{
  calls.oauth++;callback({access_token:'SYNTHETIC_ONLY'});
 }}),hasGrantedAllScopes:()=>true,revoke:(_token,cb)=>cb({successful:true})}}};
 w.YT={PlayerState:{PAUSED:2,PLAYING:1},Player:class{
  constructor(host,config){this.host=host;this.config=config;this.time=42;this.state=2;this.requests=[];this.pauseCalls=0;this.playCalls=0;
   calls.players.push(this);host.textContent='合成テストプレイヤー';
   w.setTimeout(()=>config.events.onReady({target:this}),0);
  }
  getCurrentTime(){return this.time;}getDuration(){return 130;}getPlayerState(){return this.state;}
  emitState(state){this.state=state;this.config.events.onStateChange({target:this,data:state});}
  playVideo(){this.playCalls++;this.emitState(1);}
  pauseVideo(){this.pauseCalls++;this.emitState(2);}
  seekTo(time){this.time=time;this.requests.push(time);this.afterSeek?.();}
  cueVideoById(){this.time=0;this.state=2;}destroy(){this.host.remove();}
 }};
 w.fetch=async url=>{calls.api++;const resource=new URL(url).pathname.split('/').at(-1);
  const data=resource==='channels'?{items:[{contentDetails:{relatedPlaylists:{uploads:'UUtest'}}}]}:
   resource==='playlistItems'?{items:list.map(v=>({contentDetails:{videoId:v.id}}))}:
    {items:list.map(v=>({id:v.id,status:{privacyStatus:'unlisted'},snippet:{title:v.title,publishedAt:v.publishedAt}}))};
  return new Response(JSON.stringify(data),{status:200});
 };
 Object.defineProperty(w.navigator,'clipboard',{configurable:true,value:{writeText:async text=>calls.copies.push(text)}});
 w.eval('(()=>{'+module+'\n})();');
 const click=id=>d.getElementById(id).click();
 return {dom,w,d,calls,errors,click,runSeekChecks:()=>seekChecks.splice(0).forEach(fn=>fn()),close:()=>dom.window.close()};
}

test('plain and cached visits always start at mode choice, without OAuth or API calls',()=>{
 for(const saved of [false,true]){
  const t=setup({saved});try{
   assert.equal(t.d.body.dataset.reviewMode,'home');assert.equal(t.calls.oauth,0);assert.equal(t.calls.api,0);
   assert.equal(t.d.querySelectorAll('.youtube-card').length,0);
   t.click('youtubeOpen');assert.equal(t.d.body.dataset.reviewMode,'youtube');
   assert.equal(t.d.querySelectorAll('.youtube-card').length,saved?2:0);
   assert.equal(t.calls.oauth,0);assert.equal(t.calls.api,0);assert.equal(t.errors.length,0);
  }finally{t.close();}
 }
});

test('expired cache is purged even when the visitor remains at mode choice',()=>{
 const t=setup({savedAt:Date.now()-31*24*60*60*1000});try{
  assert.equal(t.d.body.dataset.reviewMode,'home');
  assert.equal(t.w.localStorage.getItem(cache.CACHE_KEY),null);
  assert.equal(t.calls.oauth,0);assert.equal(t.calls.api,0);
 }finally{t.close();}
});

test('home, local mode, and mobile panes preserve selected YouTube video, time and note',async()=>{
 const t=setup();try{
  t.click('youtubeOpen');t.d.querySelector('.youtube-card').click();await tick();
  const player=t.calls.players[0];t.d.getElementById('youtubeNote').value='判断を見直したい';
  t.click('youtubeNextTen');const target=42+10/30;
  assert.ok(Math.abs(player.time-target)<.0001);
  t.click('youtubeLibraryTab');t.click('youtubeMemoTab');
  assert.equal(t.d.querySelector('.ytr-content').dataset.mobilePane,'memo');
  assert.equal(t.calls.players.length,1);assert.ok(Math.abs(player.time-target)<.0001);
  t.click('youtubeBack');assert.equal(t.d.body.dataset.reviewMode,'home');
  t.click('localOpen');assert.equal(t.d.body.dataset.reviewMode,'local');
  t.d.querySelector('[data-home]').click();t.click('youtubeOpen');
  assert.equal(t.calls.players.length,1);assert.equal(t.d.getElementById('youtubeNote').value,'判断を見直したい');
  assert.equal(t.d.getElementById('youtubeCurrentTitle').textContent,videos[0].title);
  assert.ok(Math.abs(player.time-target)<.0001);assert.equal(t.d.getElementById('youtubeNext').disabled,false);
  assert.equal(t.d.querySelector('.youtube-card[aria-pressed=true] strong').textContent,videos[0].title);
  assert.equal(t.errors.length,0);
 }finally{t.close();}
});

test('sharing and manual handoff keep separate payloads; copy denial exposes manual fallback',async()=>{
 const t=setup();try{
  t.click('youtubeOpen');t.d.querySelector('.youtube-card').click();await tick();
  t.d.getElementById('youtubeNote').value='非公開の振り返りメモ';
  t.click('workbenchShare');assert.equal(t.d.getElementById('youtubeShareDialog').open,true);
  t.click('youtubeShare');await tick();
  const link=t.d.getElementById('youtubeShareLink').value,url=new URL(link);
  assert.equal(url.pathname,'/youtube-share.html');assert.equal(url.searchParams.get('v'),videos[0].id);
  assert.equal(url.searchParams.get('t'),'42');assert.equal(url.searchParams.size,2);
  assert.ok(!link.includes('メモ'));assert.ok(!link.includes('SYNTHETIC_ONLY'));
  t.d.getElementById('youtubeShareDialog').close();
  Object.defineProperty(t.w.navigator,'clipboard',{value:{writeText:async()=>{throw Error('denied');}}});
  t.click('youtubeCopy');await tick();
  assert.equal(t.d.getElementById('youtubeHandoffFallback').open,true);
  assert.ok(t.d.getElementById('youtubeHandoff').value.includes('非公開の振り返りメモ'));
  assert.ok(t.d.getElementById('youtubeHandoff').value.includes('自動確認したわけではありません'));
  t.click('youtubeClear');assert.equal(t.w.localStorage.getItem(cache.CACHE_KEY),null);
  assert.equal(t.d.getElementById('youtubeNote').value,'');assert.equal(t.d.getElementById('youtubeShareLink').value,'');
  assert.equal(t.d.getElementById('workbenchShare').disabled,true);
  assert.equal(t.errors.length,0);
 }finally{t.close();}
});

test('initial connection still requires consent, refresh reuses the in-memory token and revoke clears cache',async()=>{
 const t=setup({saved:false});try{
  t.click('youtubeOpen');t.click('youtubeRefresh');
  assert.equal(t.calls.oauth,0);assert.equal(t.d.getElementById('youtubeSettings').open,true);
  t.d.getElementById('youtubeClientId').value='12345-test.apps.googleusercontent.com';
  t.d.getElementById('youtubeConsent').checked=true;t.d.getElementById('youtubeKeepList').checked=true;
  t.click('youtubeConnect');await tick();
  assert.equal(t.calls.oauth,1);assert.equal(t.calls.api,3);assert.equal(t.d.getElementById('youtubeSettings').open,false);
  assert.equal(t.d.querySelectorAll('.youtube-card').length,2);assert.ok(t.w.localStorage.getItem(cache.CACHE_KEY));
  t.click('youtubeRefresh');await tick();assert.equal(t.calls.oauth,1);assert.equal(t.calls.api,6);
  t.click('youtubeRevoke');assert.equal(t.w.localStorage.getItem(cache.CACHE_KEY),null);
  assert.equal(t.d.querySelectorAll('.youtube-card').length,0);assert.equal(t.errors.length,0);
 }finally{t.close();}
});

test('report deep links enter local mode and local playback shortcuts do not run in YouTube or home',()=>{
 const t=setup({hash:'#id=synthetic-test'});try{
  assert.equal(t.d.body.dataset.reviewMode,'local');
  // The fetch starts before test setup, so this fixture only verifies navigation.
  t.w.SF6Workbench.home();const time=t.d.getElementById('timeNow').textContent;
  t.d.dispatchEvent(new t.w.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));
  assert.equal(t.d.getElementById('timeNow').textContent,time);
  t.click('youtubeOpen');t.d.dispatchEvent(new t.w.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));
  assert.equal(t.d.getElementById('timeNow').textContent,time);
 }finally{t.close();}
});

// Issue #33: per-video notes stored in the selected video's description.
function notesYouTube(t,{description='合成の元説明欄',putStatus=200,channel='UC_owner'}={}){
 const at='2026-12-16T00:00:00.000Z';
 const seed=[{id:'aaaaaaaa-0000-4000-8000-000000000001',timestamp_ms:5000,content:'既存メモA',created_at:at,updated_at:at},
  {id:'bbbbbbbb-0000-4000-8000-000000000002',timestamp_ms:12000,content:'既存メモB',created_at:at,updated_at:at}];
 const first=description===null?'合成の元説明欄':notesCore.composeDescription(description,seed);
 const origin=description??'合成の元説明欄';
 const detail={kind:'youtube#video',etag:'e0',id:videos[0].id,status:{privacyStatus:'unlisted',uploadStatus:'processed'},
  snippet:{channelId:'UC_owner',title:videos[0].title,description:first,categoryId:'20',defaultLanguage:'ja',defaultAudioLanguage:'ja',
   localized:{title:videos[0].title,description:first}},localizations:{ja:{title:videos[0].title,description:first}}};
 const log=[];const yt={detail,log,seed,origin,puts:[]};
 t.w.fetch=async(url,init={})=>{
  const u=new URL(url),resource=u.pathname.split('/').at(-1),method=init.method||'GET';
  log.push(method+' '+resource+' '+(u.searchParams.get('part')||''));
  if(method==='PUT'){
   const body=JSON.parse(init.body);yt.puts.push(body);
   if(putStatus!==200)return new Response('{}',{status:putStatus});
   const d=body.snippet.description;
   yt.detail={...yt.detail,etag:'e'+yt.puts.length,snippet:{...yt.detail.snippet,...body.snippet,localized:{title:yt.detail.snippet.title,description:d}},
    localizations:{ja:{...yt.detail.localizations.ja,description:d}}};
   return new Response(JSON.stringify({id:yt.detail.id,snippet:yt.detail.snippet}),{status:200});
  }
  if(resource==='channels')return new Response(JSON.stringify(u.searchParams.get('part')==='id'?{items:[{id:channel}]}:
   {items:[{contentDetails:{relatedPlaylists:{uploads:'UUtest'}}}]}),{status:200});
  if(resource==='playlistItems')return new Response(JSON.stringify({items:videos.map(v=>({contentDetails:{videoId:v.id}}))}),{status:200});
  if(u.searchParams.get('part')===notesCore.VIDEO_PARTS){yt.reads=(yt.reads||0)+1;yt.onDetailRead?.(yt.reads);}
  if(u.searchParams.get('part')===notesCore.VIDEO_PARTS)return new Response(JSON.stringify({items:u.searchParams.get('id')===yt.detail.id?[yt.detail]:[]}),{status:200});
  return new Response(JSON.stringify({items:videos.map(v=>({id:v.id,status:{privacyStatus:'unlisted'},snippet:{title:v.title,publishedAt:v.publishedAt}}))}),{status:200});
 };
 // Confirmation readbacks wait 3s/8s/12s; run them immediately in this synthetic test.
 const schedule=t.w.setTimeout.bind(t.w);
 t.w.setTimeout=(fn,delay,...args)=>schedule(fn,delay>=3000?0:delay,...args);
 return yt;
}
async function connectAndSelect(t){
 t.click('youtubeOpen');
 t.d.getElementById('youtubeClientId').value='12345-test.apps.googleusercontent.com';
 t.click('youtubeConnect');await tick();await tick();
 t.d.querySelector('.youtube-card').click();await tick();await tick();
}
const noteTexts=t=>[...t.d.querySelectorAll('#youtubeNoteList .note-content')].map(n=>n.textContent);
const noteTimes=t=>[...t.d.querySelectorAll('#youtubeNoteList .note-time')].map(n=>n.textContent);

test('notes load from the description, seek and copy per note, and nothing is written before an explicit save',async()=>{
 const t=setup();try{
  const yt=notesYouTube(t);
  await connectAndSelect(t);
  assert.deepEqual(noteTexts(t),['既存メモA','既存メモB']);
  assert.deepEqual(noteTimes(t),['00:05.000','00:12.000']);
  assert.match(t.d.getElementById('youtubeNotesStatus').textContent,/2件のメモを読み込みました/);
  const player=t.calls.players[0];
  t.d.querySelectorAll('#youtubeNoteList .note-time')[1].click();
  assert.equal(player.time,12);
  [...t.d.querySelectorAll('#youtubeNoteList .note-item')][0].querySelectorAll('.note-actions button')[2].click();await tick();
  const copied=t.calls.copies.at(-1);
  assert.match(copied,/時刻: 00:05\.000/);assert.match(copied,/振り返り: 既存メモA/);assert.match(copied,/&t=5s/);
  // Existing whole-handoff copy keeps working with the draft text.
  t.d.getElementById('youtubeNote').value='下書きの振り返り';t.click('youtubeCopy');await tick();
  assert.match(t.calls.copies.at(-1),/振り返り: 下書きの振り返り/);
  assert.ok(yt.log.every(entry=>!entry.startsWith('PUT')));
  assert.equal(t.d.getElementById('youtubeNotesSave').disabled,true);
  assert.equal(t.errors.length,0);
 }finally{t.close();}
});

test('add, edit, delete and delete-all save once each after confirmation and restore the original description',async()=>{
 const t=setup();try{
  const yt=notesYouTube(t);
  await connectAndSelect(t);
  const player=t.calls.players[0];player.time=42.5;
  t.d.getElementById('youtubeNote').value='対空を出すべきだった';t.click('youtubeNoteAdd');
  assert.deepEqual(noteTimes(t),['00:05.000','00:12.000','00:42.500']);
  assert.equal(t.d.getElementById('youtubeNote').value,'');
  const items=()=>[...t.d.querySelectorAll('#youtubeNoteList .note-item')];
  items()[1].querySelector('.note-actions button').click();
  items()[1].querySelector('textarea').value='既存メモB（編集）';
  items()[1].querySelector('.note-actions button').click();
  items()[0].querySelectorAll('.note-actions button')[1].click();
  assert.deepEqual(noteTexts(t),['既存メモB（編集）','対空を出すべきだった']);
  assert.match(t.d.getElementById('youtubeNotesSave').textContent,/変更3件/);
  assert.equal(yt.puts.length,0);
  t.click('youtubeNotesSave');await tick();await tick();
  const dialog=t.d.getElementById('youtubeNotesConfirm');
  assert.equal(dialog.open,true);assert.equal(yt.puts.length,0);
  assert.equal(t.d.querySelectorAll('#youtubeNotesConfirmChanges li').length,3);
  t.click('youtubeNotesConfirmSave');for(let i=0;i<6;i++)await tick();
  assert.equal(yt.puts.length,1);
  const saved=notesCore.parseDescription(yt.detail.snippet.description);
  assert.equal(saved.origin,yt.origin);
  assert.deepEqual(saved.notes.map(n=>n.content),['既存メモB（編集）','対空を出すべきだった']);
  assert.deepEqual(saved.notes.map(n=>[n.id,n.timestamp_ms]).slice(0,1),[[yt.seed[1].id,12000]]);
  assert.equal(saved.notes[0].created_at,yt.seed[1].created_at);
  assert.match(t.d.getElementById('youtubeNotesStatus').textContent,/読み戻して一致を確認しました（2件）/);
  assert.deepEqual(yt.puts[0].snippet,{title:videos[0].title,categoryId:'20',description:yt.detail.snippet.description,defaultAudioLanguage:'ja',defaultLanguage:'ja'});
  // Before the PUT: fresh GET; after it: readback GET. Write scope was requested from the click.
  const order=yt.log.filter(e=>/videos snippet,status,localizations|PUT/.test(e));
  assert.deepEqual(order.slice(-3),['GET videos snippet,status,localizations','PUT videos snippet','GET videos snippet,status,localizations']);
  t.click('youtubeNotesClear');t.click('youtubeNotesSave');await tick();
  t.click('youtubeNotesConfirmSave');for(let i=0;i<6;i++)await tick();
  assert.equal(yt.puts.length,2);
  assert.equal(yt.detail.snippet.description,yt.origin);
  assert.deepEqual(noteTexts(t),[]);
  assert.equal(t.errors.length,0);
 }finally{t.close();}
});

test('the save confirmation discloses unset -> ja and the single PUT sends ja',async()=>{
 const t=setup();try{
  const yt=notesYouTube(t);
  delete yt.detail.snippet.defaultAudioLanguage;
  await connectAndSelect(t);
  t.calls.players[0].time=30;
  t.d.getElementById('youtubeNote').value='言語未設定の動画のメモ';t.click('youtubeNoteAdd');
  t.click('youtubeNotesSave');await tick();await tick();
  const notice=t.d.getElementById('youtubeNotesConfirmLanguage');
  assert.equal(t.d.getElementById('youtubeNotesConfirm').open,true);
  assert.equal(notice.hidden,false);
  assert.equal(notice.textContent,'動画の言語が未設定のため、日本語（ja）に設定します');
  assert.equal(yt.puts.length,0);
  t.click('youtubeNotesConfirmSave');for(let i=0;i<6;i++)await tick();
  assert.equal(yt.puts.length,1);
  assert.equal(yt.puts[0].snippet.defaultAudioLanguage,'ja');
  assert.match(t.d.getElementById('youtubeNotesStatus').textContent,/読み戻して一致を確認しました（3件）/);
  // After the readback the language is set, so the next confirmation shows no notice.
  t.click('youtubeNotesClear');t.click('youtubeNotesSave');await tick();
  assert.equal(notice.hidden,true);assert.equal(notice.textContent,'');
  assert.equal(t.errors.length,0);
 }finally{t.close();}
});

test('an unknown save result locks writes, keeps the draft and offers read-only reload',async()=>{
 const t=setup();try{
  const yt=notesYouTube(t,{putStatus:503});
  await connectAndSelect(t);
  t.calls.players[0].time=30;
  t.d.getElementById('youtubeNote').value='残すべき入力';t.click('youtubeNoteAdd');
  t.click('youtubeNotesSave');await tick();await tick();t.click('youtubeNotesConfirmSave');for(let i=0;i<6;i++)await tick();
  assert.equal(yt.puts.length,1);
  assert.match(t.d.getElementById('youtubeNotesStatus').textContent,/保存結果を確認できませんでした.*自動の再送はしません/);
  assert.ok(noteTexts(t).includes('残すべき入力'));
  assert.equal(t.d.getElementById('youtubeNotesSave').disabled,true);
  assert.equal(t.d.getElementById('youtubeNoteAdd').disabled,true);
  t.click('youtubeNotesReload');await tick();await tick();
  assert.equal(yt.puts.length,1);
  assert.ok(noteTexts(t).includes('残すべき入力'),'unsaved note survives reload');
  assert.equal(t.d.getElementById('youtubeNotesSave').disabled,false);
  assert.equal(t.errors.length,0);
 }finally{t.close();}
});

test('another channel, a changed video, cached view and an unreadable block never write',async()=>{
 const other=setup();try{
  const yt=notesYouTube(other,{channel:'UC_someone_else'});
  await connectAndSelect(other);
  other.calls.players[0].time=3;other.d.getElementById('youtubeNote').value='x';other.click('youtubeNoteAdd');
  other.click('youtubeNotesSave');await tick();await tick();
  assert.equal(other.d.getElementById('youtubeNotesConfirm').open,false);
  assert.match(other.d.getElementById('youtubeNotesStatus').textContent,/所有チャンネルと一致しません/);
  assert.equal(yt.puts.length,0);
 }finally{other.close();}
 const changed=setup();try{
  const yt=notesYouTube(changed);
  await connectAndSelect(changed);
  changed.calls.players[0].time=3;changed.d.getElementById('youtubeNote').value='y';changed.click('youtubeNoteAdd');
  yt.detail={...yt.detail,snippet:{...yt.detail.snippet,title:'iPhoneで変更'}};
  changed.click('youtubeNotesSave');await tick();await tick();changed.click('youtubeNotesConfirmSave');for(let i=0;i<4;i++)await tick();
  assert.equal(yt.puts.length,0);
  assert.match(changed.d.getElementById('youtubeNotesStatus').textContent,/ほかの端末などで更新されています/);
  assert.ok(noteTexts(changed).includes('y'));
 }finally{changed.close();}
 const cached=setup();try{
  const yt=notesYouTube(cached);
  cached.click('youtubeOpen');cached.d.querySelector('.youtube-card').click();await tick();
  assert.match(cached.d.getElementById('youtubeNotesStatus').textContent,/Google接続が必要です/);
  assert.equal(cached.d.getElementById('youtubeNoteAdd').disabled,true);
  assert.deepEqual(yt.log,[]);
 }finally{cached.close();}
 const broken=setup();try{
  const yt=notesYouTube(broken);
  yt.detail.snippet.description+='\n手で追記';
  await connectAndSelect(broken);
  assert.match(broken.d.getElementById('youtubeNotesStatus').textContent,/安全に読み取れないため.*停止しました/);
  assert.equal(broken.d.getElementById('youtubeNoteAdd').disabled,true);
  assert.equal(broken.d.getElementById('youtubeNotesClear').disabled,true);
  assert.equal(yt.puts.length,0);
 }finally{broken.close();}
});
// Stale write authorization after a Google reconnect (PR #34 re-review).
async function stageNoteForSave(t){
 await connectAndSelect(t);
 t.calls.players[0].time=7;t.d.getElementById('youtubeNote').value='再接続テスト';t.click('youtubeNoteAdd');
}
const settle=async(n=6)=>{for(let i=0;i<n;i++)await tick();};

test('reconnecting discards the write token and a pending save approval; the next save asks Google again',async()=>{
 const t=setup();try{
  const yt=notesYouTube(t);
  await stageNoteForSave(t);
  t.click('youtubeNotesSave');await settle(2);
  assert.equal(t.d.getElementById('youtubeNotesConfirm').open,true);
  const oauthBefore=t.calls.oauth;
  t.d.getElementById('youtubeClientId').value='12345-test.apps.googleusercontent.com';
  t.click('youtubeConnect');await settle(2);
  assert.equal(t.d.getElementById('youtubeNotesConfirm').open,false);
  t.click('youtubeNotesConfirmSave');await settle();
  assert.equal(yt.puts.length,0,'stale approval cannot write');
  t.click('youtubeNotesSave');await settle(2);
  assert.equal(t.calls.oauth,oauthBefore+2,'reconnect plus a fresh write authorization request');
  assert.equal(t.d.getElementById('youtubeNotesConfirm').open,true);
  t.click('youtubeNotesConfirmSave');await settle();
  assert.equal(yt.puts.length,1);
  assert.equal(t.errors.length,0);
 }finally{t.close();}
});

test('a late write-authorization callback after reconnect does not restore authorization',async()=>{
 const t=setup();try{
  const yt=notesYouTube(t);
  await stageNoteForSave(t);
  const deferred=[];const oauth=t.w.google.accounts.oauth2;const original=oauth.initTokenClient;
  oauth.initTokenClient=config=>config.scope.includes('force-ssl')?
   {requestAccessToken:()=>{deferred.push(config.callback);}}:original(config);
  t.click('youtubeNotesSave');await settle(2);
  assert.equal(deferred.length,1);
  t.d.getElementById('youtubeClientId').value='12345-test.apps.googleusercontent.com';
  t.click('youtubeConnect');await settle(2);
  deferred[0]({access_token:'LATE_STALE_TOKEN'});await settle();
  assert.match(t.d.getElementById('youtubeNotesStatus').textContent,/Google接続が変わったため、保存用の権限を破棄しました/);
  assert.equal(t.d.getElementById('youtubeNotesConfirm').open,false);
  assert.ok(!yt.log.some(e=>e==='GET channels id'),'stale token is never used');
  t.click('youtubeNotesSave');await settle(2);
  assert.equal(deferred.length,2,'authorization is requested again');
  assert.equal(yt.puts.length,0);
  assert.equal(t.errors.length,0);
 }finally{t.close();}
});

test('a session change between approval and PUT stops before writing and keeps the input',async()=>{
 const t=setup();try{
  const yt=notesYouTube(t);
  await stageNoteForSave(t);
  t.click('youtubeNotesSave');await settle(2);
  const readsBefore=yt.reads;
  yt.onDetailRead=n=>{if(n===readsBefore+1){
   t.d.getElementById('youtubeClientId').value='12345-test.apps.googleusercontent.com';t.click('youtubeConnect');}};
  t.click('youtubeNotesConfirmSave');await settle(8);
  assert.equal(yt.puts.length,0);
  yt.onDetailRead=null;await settle(4);
  assert.ok(noteTexts(t).includes('再接続テスト'),'unsaved note is kept');
  assert.match(t.d.getElementById('youtubeNotesStatus').textContent,/未保存の変更が1件あります/);
  assert.equal(t.errors.length,0);
 }finally{t.close();}
});
// Issue #35: bulk copy of the saved notes of the selected video.
const copyAllButton=t=>t.d.getElementById('youtubeNotesCopyAll');
const copyAllStatusText=t=>t.d.getElementById('youtubeNotesCopyStatus').textContent;
const bulkHeader=title=>'SF6 AI Coach レビュー引き継ぎ\n動画名: '+title+'\n動画URL: https://www.youtube.com/watch?v='+videos[0].id+'\n';
const bulkFooter='\n\n※時刻は保存したメモの時刻（近似）です。URLの再生開始は秒単位です。\n※映像をChatGPTが自動確認したわけではありません。';
const bulkBlock=(n,time,sec,text)=>'【メモ'+n+'】\n時刻: '+time+'\n再生URL: https://www.youtube.com/watch?v='+videos[0].id+'&t='+sec+'s\n振り返り: '+text;

test('bulk copy outputs the saved notes in the exact format without extra API calls or PUT, and keeps per-note copy unchanged',async()=>{
 const t=setup();try{
  const yt=notesYouTube(t);
  assert.equal(copyAllButton(t).disabled,true);
  await connectAndSelect(t);
  assert.equal(copyAllButton(t).textContent,'全メモをChatGPT用にコピー');
  assert.equal(copyAllButton(t).disabled,false);
  const apiBefore=yt.log.length;
  t.click('youtubeNotesCopyAll');await tick();
  assert.equal(t.calls.copies.at(-1),bulkHeader(videos[0].title)+'メモ件数: 2件\n\n'+
   bulkBlock(1,'00:05.000',5,'既存メモA')+'\n\n'+bulkBlock(2,'00:12.000',12,'既存メモB')+bulkFooter);
  assert.equal(copyAllStatusText(t),'2件のメモをコピーしました。ChatGPTへの送信は手動です。');
  assert.equal(yt.log.length,apiBefore);
  // Individual copy output is unchanged.
  [...t.d.querySelectorAll('#youtubeNoteList .note-item')][0].querySelectorAll('.note-actions button')[2].click();await tick();
  assert.equal(t.calls.copies.at(-1),'SF6 AI Coach レビュー引き継ぎ\n動画名: '+videos[0].title+
   '\n動画URL: https://www.youtube.com/watch?v='+videos[0].id+'&t=5s（URLの再生開始は秒単位）\n時刻: 00:05.000（保存したメモの時刻・近似）\n振り返り: 既存メモA\n※映像をChatGPTが自動確認したわけではありません。');
  assert.equal(t.errors.length,0);
 }finally{t.close();}
});

test('bulk copy is disabled with zero notes, while loading, and after a read error',async()=>{
 const t=setup();try{
  const yt=notesYouTube(t,{description:'元説明欄'});
  yt.detail.snippet.description=yt.origin;yt.detail.snippet.localized.description=yt.origin;
  await connectAndSelect(t);
  assert.deepEqual(noteTexts(t),[]);
  assert.equal(copyAllButton(t).disabled,true);
  // Unsaved additions alone do not enable it.
  t.calls.players[0].time=3;t.d.getElementById('youtubeNote').value='未保存のみ';t.click('youtubeNoteAdd');
  assert.equal(copyAllButton(t).disabled,true);
 }finally{t.close();}
 const e=setup();try{
  notesYouTube(e);
  e.w.fetch=async()=>new Response('{}',{status:500});
  await connectAndSelect(e);
  assert.equal(copyAllButton(e).disabled,true);
 }finally{e.close();}
 const l=setup();try{
  notesYouTube(l);
  let release;const gate=new Promise(r=>{release=r;});
  const inner=l.w.fetch;
  l.w.fetch=async(url,init)=>{if(new URL(url).searchParams.get('part')===notesCore.VIDEO_PARTS)await gate;return inner(url,init);};
  await connectAndSelect(l);
  assert.equal(copyAllButton(l).disabled,true);
  release();await settle();
  assert.equal(copyAllButton(l).disabled,false);
 }finally{l.close();}
 // While a save is in flight (PUT held), the button is disabled; it returns afterwards.
 const s=setup();try{
  notesYouTube(s);
  await connectAndSelect(s);
  s.calls.players[0].time=9;s.d.getElementById('youtubeNote').value='保存中テスト';s.click('youtubeNoteAdd');
  assert.equal(copyAllButton(s).disabled,false);
  let releasePut;const putGate=new Promise(r=>{releasePut=r;});
  const inner=s.w.fetch;
  s.w.fetch=async(url,init={})=>{if(init.method==='PUT')await putGate;return inner(url,init);};
  s.click('youtubeNotesSave');await tick();await tick();
  s.click('youtubeNotesConfirmSave');await settle(4);
  assert.match(s.d.getElementById('youtubeNotesStatus').textContent,/保存中/);
  assert.equal(copyAllButton(s).disabled,true);
  releasePut();await settle(10);
  assert.equal(copyAllButton(s).disabled,false);
 }finally{s.close();}
 // After disconnecting, the button is disabled again.
 const u=setup();try{
  notesYouTube(u);
  await connectAndSelect(u);
  assert.equal(copyAllButton(u).disabled,false);
  u.click('youtubeRevoke');await settle();
  assert.equal(copyAllButton(u).disabled,true);
 }finally{u.close();}
});

test('bulk copy reflects the saved content right after add, edit and delete, and ignores unsaved changes meanwhile',async()=>{
 const t=setup();try{
  const yt=notesYouTube(t);
  await connectAndSelect(t);
  const items=()=>[...t.d.querySelectorAll('#youtubeNoteList .note-item')];
  // Unsaved add + edit + delete: the copy is the last saved content.
  t.calls.players[0].time=42.5;
  t.d.getElementById('youtubeNote').value='未保存の追加';t.click('youtubeNoteAdd');
  items()[1].querySelector('.note-actions button').click();
  items()[1].querySelector('textarea').value='未保存の編集';
  items()[1].querySelector('.note-actions button').click();
  items()[0].querySelectorAll('.note-actions button')[1].click();
  assert.deepEqual(noteTexts(t),['未保存の編集','未保存の追加']);
  t.click('youtubeNotesCopyAll');await tick();
  let copied=t.calls.copies.at(-1);
  assert.match(copied,/メモ件数: 2件/);assert.match(copied,/振り返り: 既存メモA/);assert.match(copied,/振り返り: 既存メモB/);
  assert.ok(!/未保存の/.test(copied));
  assert.match(copyAllStatusText(t),/2件のメモをコピーしました。（未保存の変更は含まれません）/);
  // Save, then the very next bulk copy shows exactly the newly saved notes.
  t.click('youtubeNotesSave');await tick();await tick();
  t.click('youtubeNotesConfirmSave');await settle(8);
  assert.equal(yt.puts.length,1);
  assert.equal(copyAllButton(t).disabled,false);
  t.click('youtubeNotesCopyAll');await tick();
  copied=t.calls.copies.at(-1);
  assert.match(copied,/メモ件数: 2件/);
  assert.ok(!/既存メモA/.test(copied));
  assert.ok(copied.indexOf('振り返り: 未保存の編集')<copied.indexOf('振り返り: 未保存の追加'));
  assert.match(copied,/時刻: 00:12\.000[\s\S]*時刻: 00:42\.500/);
  assert.equal(copyAllStatusText(t),'2件のメモをコピーしました。ChatGPTへの送信は手動です。');
  // Delete everything and save: nothing left to copy.
  t.click('youtubeNotesClear');t.click('youtubeNotesSave');await tick();
  t.click('youtubeNotesConfirmSave');await settle(8);
  assert.equal(copyAllButton(t).disabled,true);
  assert.equal(t.errors.length,0);
 }finally{t.close();}
});

test('bulk copy never mixes notes of another video after switching',async()=>{
 const t=setup();try{
  const yt=notesYouTube(t);
  await connectAndSelect(t);
  t.click('youtubeNotesCopyAll');await tick();
  assert.match(copyAllStatusText(t),/2件/);
  const other=JSON.parse(JSON.stringify(yt.detail));
  const at='2026-12-16T00:00:00.000Z';
  other.id=videos[1].id;other.snippet.title=videos[1].title;
  other.snippet.description=notesCore.composeDescription('別動画',[{id:'cccccccc-0000-4000-8000-000000000003',timestamp_ms:7000,content:'別動画のメモ',created_at:at,updated_at:at}]);
  other.snippet.localized.description=other.snippet.description;
  yt.detail=other;
  t.d.querySelectorAll('.youtube-card')[1].click();await settle();
  assert.deepEqual(noteTexts(t),['別動画のメモ']);
  assert.equal(copyAllStatusText(t),'');
  t.click('youtubeNotesCopyAll');await tick();
  const copied=t.calls.copies.at(-1);
  assert.ok(copied.includes('動画名: '+videos[1].title+'\n'));
  assert.match(copied,/動画URL: https:\/\/www\.youtube\.com\/watch\?v=BBBBBBBBBBB\n/);
  assert.match(copied,/メモ件数: 1件/);
  assert.ok(!/既存メモ/.test(copied)&&!copied.includes(videos[0].id));
  assert.equal(t.errors.length,0);
 }finally{t.close();}
});

test('bulk copy indents multi-line bodies and falls back to the manual field when the clipboard is denied',async()=>{
 const t=setup();try{
  const yt=notesYouTube(t);
  const at='2026-12-16T00:00:00.000Z';
  yt.detail.snippet.description=notesCore.composeDescription('元',[{id:'dddddddd-0000-4000-8000-000000000004',timestamp_ms:1234,content:'1行目\n【メモ9】紛らわしい行',created_at:at,updated_at:at}]);
  yt.detail.snippet.localized.description=yt.detail.snippet.description;
  await connectAndSelect(t);
  Object.defineProperty(t.w.navigator,'clipboard',{value:{writeText:async()=>{throw Error('denied');}}});
  t.click('youtubeNotesCopyAll');await tick();
  const text=t.d.getElementById('youtubeHandoff').value;
  assert.ok(text.includes('時刻: 00:01.234\n再生URL: https://www.youtube.com/watch?v=AAAAAAAAAAA&t=1s\n振り返り: 1行目\n  【メモ9】紛らわしい行'+bulkFooter));
  assert.equal(t.d.getElementById('youtubeHandoffFallback').open,true);
  assert.match(copyAllStatusText(t),/自動コピーできませんでした|自動コピーが制限/);
  assert.equal(t.errors.length,0);
 }finally{t.close();}
});

// Issue #39: character tabs in the owner library. Synthetic titles and IDs only.
const match=(n,card)=>({id:'TAB'+String(n).padStart(8,'0'),title:'2026-11-20 21:05｜'+card+'｜勝ち｜#01',
 publishedAt:'2026-11-'+String(20-n).padStart(2,'0')+'T00:00:00Z',thumbnail:''});
const roster=[match(1,'エド vs エドモンド本田'),match(2,'エドモンド本田 vs エド'),match(3,'本田 vs エド'),
 match(4,'合成キャラ vs エド'),{...match(5,''),title:'合成の定型外タイトル'},
 match(6,'エド vs 合成キャラ'),{...match(7,'エド vs 合成キャラ'),title:match(6,'エド vs 合成キャラ').title}];
const titlesOf=(...numbers)=>numbers.map(n=>roster[n-1].title);
const cardTitles=t=>[...t.d.querySelectorAll('#youtubeList .youtube-card strong')].map(n=>n.textContent);
const tabs=t=>[...t.d.querySelectorAll('#youtubeCharacterTabs [role=tab]')];
const tab=(t,id)=>t.d.getElementById('youtubeCharacter-'+id);
const selectedTab=t=>tabs(t).filter(b=>b.getAttribute('aria-selected')==='true').map(b=>b.textContent);
const listText=t=>t.d.getElementById('youtubeList').textContent;
const headings=t=>[...t.d.querySelectorAll('#youtubeList h3')].map(n=>n.textContent);
const countText=t=>t.d.getElementById('youtubeCount').textContent;
function search(t,value){const q=t.d.getElementById('youtubeQuery');q.value=value;q.dispatchEvent(new t.w.Event('input',{bubbles:true}));}
function connect(t){
 t.d.getElementById('youtubeClientId').value='12345-test.apps.googleusercontent.com';
 t.d.getElementById('youtubeConsent').checked=true;
 t.click('youtubeConnect');
}

test('エド is selected first; each tab lists its own character and その他 keeps both groups reachable',async()=>{
 const t=setup({list:roster});try{
  const before=tabs(t);
  assert.deepEqual(before.map(b=>b.textContent),['エド','本田','その他']);
  t.click('youtubeOpen');
  assert.deepEqual(selectedTab(t),['エド']);
  assert.deepEqual(cardTitles(t),titlesOf(1,6,7));
  assert.equal(countText(t),'前回保存 7件（エド：3件・絞り込み：3件）');
  t.click('youtubeCharacter-honda');
  assert.deepEqual(cardTitles(t),titlesOf(2,3));assert.deepEqual(headings(t),[]);
  t.click('youtubeCharacter-other');
  assert.deepEqual(headings(t),['ほかの使用キャラ','未分類']);
  assert.deepEqual(cardTitles(t),titlesOf(4,5));
  for(const index of [0,1]){
   t.d.querySelectorAll('.youtube-card')[index].click();await tick();
   assert.equal(t.d.getElementById('youtubeCurrentTitle').textContent,roster[3+index].title);
  }
  assert.ok(tabs(t).every((b,i)=>b===before[i]),'tabs are not recreated by renders');
  assert.equal(t.d.getElementById('youtubeCharacterNotice').hidden,true);
  assert.equal(t.errors.length,0);
 }finally{t.close();}
});

test('AND search applies to the selected tab, survives tab switches and reload of the list, and no-match differs from empty tab',async()=>{
 const t=setup({list:roster});try{
  t.click('youtubeOpen');
  search(t,'合成キャラ エド');
  assert.deepEqual(cardTitles(t),titlesOf(6,7));
  assert.equal(countText(t),'前回保存 7件（エド：3件・絞り込み：2件）');
  t.click('youtubeCharacter-honda');
  assert.equal(t.d.getElementById('youtubeQuery').value,'合成キャラ エド');
  assert.deepEqual(cardTitles(t),[]);assert.equal(listText(t),'検索条件に一致する動画はありません。');
  t.click('youtubeCharacter-other');
  assert.deepEqual(headings(t),['ほかの使用キャラ']);assert.deepEqual(cardTitles(t),titlesOf(4));
  search(t,'定型外');
  assert.deepEqual(headings(t),['未分類']);assert.deepEqual(cardTitles(t),titlesOf(5));
  t.click('youtubeLibraryTab');t.click('youtubeMemoTab');
  connect(t);await tick();
  // The list must really have been fetched again, not just left from the cache.
  assert.equal(t.calls.api,3);assert.ok(countText(t).startsWith('限定公開 '),countText(t));
  assert.equal(t.d.getElementById('youtubeQuery').value,'定型外');
  assert.deepEqual(selectedTab(t),['その他']);assert.deepEqual(cardTitles(t),titlesOf(5));
  t.click('youtubeClear');
  assert.equal(t.d.getElementById('youtubeQuery').value,'');assert.deepEqual(selectedTab(t),['エド']);
  assert.equal(countText(t),'限定公開動画の一覧は未取得です。');assert.equal(listText(t),'');
  assert.equal(t.d.getElementById('youtubeLibraryEmpty').hidden,false);
  assert.equal(t.errors.length,0);
 }finally{t.close();}
});

test('an empty character tab is worded by how complete the displayed list is',async()=>{
 const onlyEd=[roster[0]],none='本田の動画はまだありません',shown='表示中の一覧に本田の動画はありません';
 const honda=t=>{t.click('youtubeCharacter-honda');return listText(t);};
 const fresh=setup({saved:false,list:onlyEd});try{
  fresh.click('youtubeOpen');
  assert.equal(honda(fresh),'','not fetched: only the existing connection guide');
  assert.equal(fresh.d.getElementById('youtubeLibraryEmpty').hidden,false);
  connect(fresh);await tick();
  assert.equal(listText(fresh),none);
  search(fresh,'何か');assert.equal(listText(fresh),none,'an empty tab is not a search miss');
  // A failed refresh keeps the list but it is no longer the latest one.
  fresh.w.fetch=async()=>new Response('{}',{status:500});
  fresh.click('youtubeRefresh');await tick();
  assert.equal(listText(fresh),shown);
 }finally{fresh.close();}
 for(const options of [{list:onlyEd},{list:onlyEd,partial:true}]){
  const cached=setup(options);try{
   cached.click('youtubeOpen');assert.equal(honda(cached),shown);
   assert.match(cached.d.getElementById('youtubeCacheNotice').textContent,/最終同期/);
  }finally{cached.close();}
 }
 const partial=setup({saved:false,list:onlyEd});try{
  const inner=partial.w.fetch;let page=0;
  partial.w.fetch=async url=>new URL(url).pathname.endsWith('/playlistItems')
   ?new Response(JSON.stringify({items:page?[]:[{contentDetails:{videoId:onlyEd[0].id}}],nextPageToken:'P'+(++page)}),{status:200}):inner(url);
  partial.click('youtubeOpen');connect(partial);for(let i=0;i<5;i++)await tick();
  assert.equal(honda(partial),shown);assert.match(countText(partial),/上限到達：一部のみ/);
 }finally{partial.close();}
 const empty=setup({saved:false,list:[]});try{
  empty.click('youtubeOpen');connect(empty);await tick();
  assert.equal(listText(empty),'エドの動画はまだありません');
  assert.equal(empty.d.getElementById('youtubeLibraryEmpty').hidden,true);
  assert.equal(countText(empty),'限定公開 0件（エド：0件・絞り込み：0件）');
  assert.equal(empty.errors.length,0);
 }finally{empty.close();}
});

test('tabs and search keep the player, time, play state, memo input and share target without any request',async()=>{
 const t=setup({list:roster});try{
  t.click('youtubeOpen');connect(t);await tick();
  // Same title, different IDs: each card opens its own video.
  const opened=[];
  for(const index of [1,2]){
   t.d.querySelectorAll('.youtube-card')[index].click();await tick();
   t.click('youtubeShare');await tick();
   opened.push(new URL(t.d.getElementById('youtubeShareLink').value).searchParams.get('v'));
  }
  assert.deepEqual(opened,[roster[5].id,roster[6].id]);
  const player=t.calls.players[0],iframeHost=t.d.getElementById('youtubePlayer').firstChild;
  let cued=0;player.cueVideoById=()=>{cued++;};
  player.state=1;player.time=57.25;
  t.d.getElementById('youtubeNote').value='未保存のメモ入力';
  const before={api:t.calls.api,oauth:t.calls.oauth,requests:player.requests.length,pause:player.pauseCalls,play:player.playCalls,
   status:t.d.getElementById('youtubeNotesStatus').textContent,storage:JSON.stringify(t.w.localStorage)};
  for(const id of ['honda','other','ed','honda'])t.click('youtubeCharacter-'+id);
  search(t,'存在しない語');t.click('youtubeCharacter-ed');
  assert.equal(t.d.querySelectorAll('.youtube-card').length,0);
  // Empty the field first so a link left from an earlier share cannot pass.
  t.d.getElementById('youtubeShareLink').value='';
  t.click('youtubeShare');await tick();
  const filtered=new URL(t.d.getElementById('youtubeShareLink').value).searchParams;
  assert.equal(filtered.get('v'),roster[6].id);assert.equal(filtered.get('t'),'57');
  search(t,'');
  assert.deepEqual([...t.d.querySelectorAll('.youtube-card')].map(c=>c.getAttribute('aria-pressed')),['false','false','true']);
  assert.equal(t.calls.players.length,1);assert.equal(t.d.getElementById('youtubePlayer').firstChild,iframeHost);
  assert.equal(cued,0);assert.equal(player.time,57.25);assert.equal(player.state,1);
  assert.equal(t.d.getElementById('youtubeNote').value,'未保存のメモ入力');
  assert.equal(t.d.getElementById('youtubeCurrentTitle').textContent,roster[6].title);
  assert.deepEqual({api:t.calls.api,oauth:t.calls.oauth,requests:player.requests.length,pause:player.pauseCalls,play:player.playCalls,
   status:t.d.getElementById('youtubeNotesStatus').textContent,storage:JSON.stringify(t.w.localStorage)},before);
  assert.equal(t.errors.length,0);
 }finally{t.close();}
});

test('tab switches keep added but unsaved notes and never write them',async()=>{
 const t=setup();try{
  const yt=notesYouTube(t);
  await connectAndSelect(t);
  t.calls.players[0].time=42.5;t.d.getElementById('youtubeNote').value='未保存の追加';t.click('youtubeNoteAdd');
  const requests=yt.log.length;
  for(const id of ['honda','other','ed'])t.click('youtubeCharacter-'+id);
  search(t,'存在しない語');search(t,'');
  assert.deepEqual(noteTexts(t),['既存メモA','既存メモB','未保存の追加']);
  assert.match(t.d.getElementById('youtubeNotesStatus').textContent,/未保存の変更が1件/);
  assert.equal(yt.log.length,requests);assert.equal(yt.puts.length,0);
  assert.equal(t.errors.length,0);
 }finally{t.close();}
});

test('character tabs have their own tablist semantics and move with arrows, Home and End',()=>{
 const t=setup({list:roster});try{
  t.click('youtubeOpen');
  const list=t.d.getElementById('youtubeList'),row=t.d.getElementById('youtubeCharacterTabs');
  assert.equal(row.getAttribute('role'),'tablist');assert.equal(row.getAttribute('aria-label'),'使用キャラ');
  assert.equal(list.getAttribute('role'),'tabpanel');
  const press=(key,extra={})=>{const e=new t.w.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...extra});t.d.activeElement.dispatchEvent(e);return e.defaultPrevented;};
  const expect=id=>{
   assert.equal(t.d.activeElement,tab(t,id));
   assert.equal(list.getAttribute('aria-labelledby'),tab(t,id).id);
   for(const button of tabs(t)){
    assert.equal(button.getAttribute('aria-controls'),'youtubeList');
    assert.equal(button.getAttribute('aria-selected'),String(button===tab(t,id)));
    assert.equal(button.tabIndex,button===tab(t,id)?0:-1);
   }
  };
  tab(t,'ed').focus();expect('ed');
  for(const [key,id] of [['ArrowRight','honda'],['ArrowRight','other'],['ArrowRight','ed'],['ArrowLeft','other'],['Home','ed'],['End','other'],['ArrowLeft','honda']]){
   assert.equal(press(key),true,key);expect(id);
  }
  assert.deepEqual(cardTitles(t),titlesOf(2,3));
  assert.equal(press('ArrowLeft',{altKey:true}),false);assert.equal(press('ArrowDown'),false);expect('honda');
  // The mobile メモ／動画一覧 tabs are a separate set.
  assert.equal(t.d.querySelector('.ytr-content').dataset.mobilePane,'library');
  t.click('youtubeMemoTab');expect('honda');
  assert.equal(t.errors.length,0);
 }finally{t.close();}
});

test('production definitions start at エド and list エド and 本田 titles in their tabs',()=>{
 const t=setup({list:roster,definitions:null});try{
  t.click('youtubeOpen');
  assert.deepEqual(selectedTab(t),['エド']);assert.deepEqual(cardTitles(t),titlesOf(1,6,7));
  t.click('youtubeCharacter-honda');assert.deepEqual(cardTitles(t),titlesOf(2,3));
  assert.equal(t.d.getElementById('youtubeCharacterNotice').hidden,true);
  assert.equal(t.errors.length,0);
 }finally{t.close();}
});

test('one injected definition adds a tab and takes over its titles, with many characters in order',()=>{
 const extra=Array.from({length:12},(_,i)=>({id:'synthetic-'+i,label:'追加キャラ'+i,aliases:['追加キャラ'+i],order:100+i}));
 const added={id:'synthetic',label:'合成キャラ',aliases:['合成キャラ'],order:30};
 const definitions=[...fixedDefinitions,added,...extra];
 const t=setup({list:roster,definitions});try{
  t.click('youtubeOpen');
  assert.equal(tabs(t).length,definitions.length+1);
  assert.deepEqual(tabs(t).slice(0,3).map(b=>b.textContent),['エド','本田','合成キャラ']);
  assert.equal(tabs(t).at(-1).textContent,'その他');
  t.click('youtubeCharacter-synthetic');assert.deepEqual(cardTitles(t),titlesOf(4));
  t.click('youtubeCharacter-other');assert.deepEqual(headings(t),['未分類']);assert.deepEqual(cardTitles(t),titlesOf(5));
  assert.equal(t.errors.length,0);
 }finally{t.close();}
});

test('invalid definitions fall back to the whole list with search and selection intact',async()=>{
 const t=setup({list:roster,definitions:[...fixedDefinitions,{id:'dup',label:'重複',aliases:['エド'],order:30}]});try{
  t.click('youtubeOpen');
  assert.equal(t.d.getElementById('youtubeCharacterTabs').hidden,true);assert.equal(tabs(t).length,0);
  assert.equal(t.d.getElementById('youtubeCharacterNotice').hidden,false);
  assert.match(t.d.getElementById('youtubeCharacterNotice').textContent,/分類を利用できない/);
  assert.equal(t.d.getElementById('youtubeList').getAttribute('role'),null);
  assert.deepEqual(cardTitles(t),titlesOf(1,2,3,4,5,6,7));
  assert.equal(countText(t),'前回保存 7件（絞り込み：7件）');
  search(t,'本田');assert.deepEqual(cardTitles(t),titlesOf(1,2,3));
  search(t,'存在しない語');assert.equal(listText(t),'検索条件に一致する動画はありません。');
  search(t,'定型外');t.d.querySelector('.youtube-card').click();await tick();
  assert.equal(t.d.getElementById('youtubeCurrentTitle').textContent,roster[4].title);
  assert.equal(t.calls.players.length,1);assert.equal(t.errors.length,0);
 }finally{t.close();}
});
