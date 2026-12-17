// Issue #33 notes core: description block format, protected metadata and the
// one-write save flow. Synthetic data only; no network, OAuth or browser.
import test from "node:test";
import assert from "node:assert/strict";
import * as core from "../youtube-notes-core.mjs";

const at="2026-12-16T00:00:00.000Z";
const noteA={id:"aaaaaaaa-0000-4000-8000-000000000001",timestamp_ms:5000,content:"メモA 🎮",created_at:at,updated_at:at};
const noteB={id:"bbbbbbbb-0000-4000-8000-000000000002",timestamp_ms:12000,content:"メモB\n二行目",created_at:at,updated_at:at};
const origin="SF6の試合動画です。\r\n二行目  ";
const VIDEO="A1_Offline0",CHANNEL="UC_fixture";
function video(description=origin,extra={}){
 return {kind:"youtube#video",etag:"e0",id:VIDEO,
  snippet:{channelId:CHANNEL,title:"合成",description,categoryId:"20",liveBroadcastContent:"none",
   defaultLanguage:"ja",defaultAudioLanguage:"ja",tags:["SF6"],localized:{title:"合成",description}},
  status:{uploadStatus:"processed",privacyStatus:"unlisted"},
  localizations:{ja:{title:"合成",description}},...extra};
}

test("description without a block has no notes and the origin is kept byte-exact",()=>{
 assert.deepEqual(core.parseDescription(origin),{origin,notes:[]});
 assert.deepEqual(core.parseDescription(""),{origin:"",notes:[]});
});

test("block round-trips multiple notes and matches the validated V1 format",()=>{
 const description=core.composeDescription(origin,[noteB,noteA]);
 assert.ok(description.startsWith(origin+"\n\n[[SF6-ISSUE33-NOTES-V1]]\n"));
 assert.ok(description.endsWith("\n[[/SF6-ISSUE33-NOTES-V1]]"));
 assert.match(description.slice(origin.length).split("\n")[3],/^[A-Za-z0-9_-]+$/);
 const parsed=core.parseDescription(description);
 assert.equal(parsed.origin,origin);
 assert.deepEqual(parsed.notes,[noteA,noteB]);
 const body=description.slice(origin.length).split("\n")[3];
 const json=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(body.replaceAll("-","+").replaceAll("_","/")),c=>c.charCodeAt(0))));
 assert.deepEqual(json,{version:1,notes:[noteA,noteB]});
 assert.equal(core.composeDescription(origin,[]),origin);
});

const b64=value=>{let s="";for(const b of new TextEncoder().encode(JSON.stringify(value)))s+=String.fromCharCode(b);return btoa(s).replace(/=+$/,"");};
test("ambiguous or tampered blocks fail closed",()=>{
 const good=core.composeDescription(origin,[noteA]);
 const cases={
  blockPosition:good+"\n後ろに追記",
  blockDuplicated:"[[SF6-ISSUE33-NOTES-V1]] 説明文"+good.slice(origin.length),
  blockEncoding:good.replace(/\n([A-Za-z0-9_-]+)\n/,"\n$1*\n"),
  blockVersion:origin+"\n\n"+core.NOTES_MARKER+"\n"+b64({version:2,notes:[]})+"\n"+core.NOTES_END,
  notesInvalid:origin+"\n\n"+core.NOTES_MARKER+"\n"+b64({version:1,notes:[{...noteA,extra:1}]})+"\n"+core.NOTES_END,
  markerOnly:"説明文 sf6-issue33-notes"
 };
 for(const [name,description] of Object.entries(cases)){
  assert.throws(()=>core.parseDescription(description),core.NotesFormatError,name);
 }
 assert.throws(()=>core.composeDescription("[[SF6-ISSUE33-NOTES-V1]]",[noteA]),{code:"originInvalid"});
});

test("note validation rejects duplicates, empty or long content and out-of-range times",()=>{
 assert.equal(core.validateNotes([noteA,noteB]),true);
 assert.equal(core.validateNotes([noteA,noteA]),false);
 for(const bad of [{content:"  "},{content:"x".repeat(501)},{timestamp_ms:-1},{timestamp_ms:1.5},
   {timestamp_ms:core.MAX_TIMESTAMP_MS+1},{id:"bad id"},{created_at:"yesterday"}]){
  assert.equal(core.validateNote({...noteA,...bad}),false,JSON.stringify(bad));
 }
 assert.equal(core.validateNotes(Array.from({length:101},(_v,i)=>({...noteA,id:"n"+i}))),false);
 assert.throws(()=>core.composeDescription("説".repeat(1600),[{...noteA,content:"x".repeat(500)}]),{code:"descriptionTooLong"});
});

test("add, edit and diff keep note IDs, times and created_at",()=>{
 const added=core.newNote(" 新規 ",1234.6,{id:"cccccccc-0000-4000-8000-000000000003",now:Date.parse("2026-12-16T01:00:00Z")});
 assert.equal(added.timestamp_ms,1235);assert.equal(added.content,"新規");
 const edited=core.editNote(noteB,"編集後",Date.parse("2026-12-16T02:00:00Z"));
 assert.deepEqual([edited.id,edited.timestamp_ms,edited.created_at],[noteB.id,noteB.timestamp_ms,noteB.created_at]);
 assert.equal(edited.updated_at,"2026-12-16T02:00:00.000Z");
 const diff=core.diffNotes([noteA,noteB],[edited,added]);
 assert.deepEqual([diff.added.length,diff.edited.length,diff.removed.length,diff.changed],[1,1,1,true]);
 assert.equal(core.diffNotes([noteA],[noteA]).changed,false);
 assert.equal(core.editNote(noteA,"",0),null);
});

test("protected comparison accepts only the written description and its tracked copies",()=>{
 const base=video();
 const sent=core.composeDescription(origin,[noteA]);
 const after=video(sent,{etag:"e1"});
 assert.equal(core.protectedVideo(base,after,sent),true);
 const untracked=structuredClone(after);untracked.localizations.ja.description=origin;
 assert.equal(core.protectedVideo(base,untracked,sent),true);
 for(const change of [v=>{v.snippet.title="変更";},v=>{v.snippet.tags=[];},v=>{v.status.privacyStatus="public";},
   v=>{v.localizations.ja.title="T";},v=>{v.localizations.en={title:"E",description:sent};},
   v=>{v.snippet.defaultAudioLanguage="en";},v=>{v.snippet.description=sent+" ";}]){
  const candidate=structuredClone(after);change(candidate);
  assert.equal(core.protectedVideo(base,candidate,sent),false);
 }
});

test("writable body resends every writable snippet field",()=>{
 const body=core.writableBody(video(),"新しい説明");
 assert.deepEqual(body,{id:VIDEO,snippet:{title:"合成",categoryId:"20",description:"新しい説明",defaultAudioLanguage:"ja",tags:["SF6"],defaultLanguage:"ja"}});
});

test("an unset or empty audio language is written as ja and a set one is kept",()=>{
 for(const value of [undefined,""," "]){
  const unset=video();
  if(value===undefined)delete unset.snippet.defaultAudioLanguage;else unset.snippet.defaultAudioLanguage=value;
  assert.equal(core.writableBody(unset,"x").snippet.defaultAudioLanguage,"ja");
 }
 const english=video();english.snippet.defaultAudioLanguage="en";
 assert.equal(core.writableBody(english,"x").snippet.defaultAudioLanguage,"en");
});

test("protected comparison accepts unset -> ja only, never another language or a changed set value",()=>{
 const sent=core.composeDescription(origin,[noteA]);
 for(const value of [undefined,""]){
  const base=video();
  if(value===undefined)delete base.snippet.defaultAudioLanguage;else base.snippet.defaultAudioLanguage=value;
  const after=video(sent,{etag:"e1"});
  assert.equal(core.protectedVideo(base,after,sent),true);
  for(const other of ["en","ja-JP"]){
   after.snippet.defaultAudioLanguage=other;
   assert.equal(core.protectedVideo(base,after,sent),false);
  }
  after.snippet.defaultAudioLanguage="ja";after.snippet.title="変更";
  assert.equal(core.protectedVideo(base,after,sent),false);
 }
 const english=video();english.snippet.defaultAudioLanguage="en";
 const kept=video(sent);kept.snippet.defaultAudioLanguage="en";
 assert.equal(core.protectedVideo(english,kept,sent),true);
 for(const change of [v=>{v.snippet.defaultAudioLanguage="ja";},v=>{delete v.snippet.defaultAudioLanguage;}]){
  const candidate=structuredClone(kept);change(candidate);
  assert.equal(core.protectedVideo(english,candidate,sent),false);
 }
});

function youtube(initial,{stale=0,putStatus=200,putThrows=false,ack=true,afterPut}={}){
 let current=structuredClone(initial),previous=current;let pendingStale=0;
 const calls=[];
 return {calls,get current(){return current;},set current(v){current=v;},
  api:{
   async read(id){calls.push("GET");if(pendingStale>0){pendingStale--;return {http:200,video:structuredClone(previous)};}
    return {http:200,video:id===current.id?structuredClone(current):null};},
   async write(body){
    calls.push("PUT");
    if(putThrows)throw Error("network");
    if(putStatus!==200)return {http:putStatus};
    previous=current;pendingStale=stale;
    const description=body.snippet.description;
    current={...structuredClone(current),etag:"e"+calls.length,snippet:{...current.snippet,...body.snippet,localized:{title:current.snippet.title,description}},
     localizations:{ja:{...current.localizations.ja,description}}};
    afterPut?.(current);
    return {http:200,body:JSON.stringify({id:current.id,snippet:ack?current.snippet:{...current.snippet,description:"x"}})};
   }
  }};
}
const noSleep=()=>Promise.resolve();
const slept=[];
const recordSleep=ms=>{slept.push(ms);return Promise.resolve();};

test("all four operations save with one PUT each and restore the exact original at the end",async()=>{
 const yt=youtube(video(),{stale:1});
 let base=yt.current;
 const steps=[[noteA,noteB],[noteA,core.editNote(noteB,"Bを編集",Date.parse("2026-12-16T03:00:00Z"))],null,[]];
 steps[2]=[steps[1][1]];
 for(const notes of steps){
  slept.length=0;
  const result=await core.saveNotes({api:yt.api,videoId:VIDEO,channelId:CHANNEL,base,notes,sleep:recordSleep});
  assert.equal(result.status,"saved",JSON.stringify(result));
  assert.deepEqual(slept,[3000,5000],"first readback waits 3s; stale read retried at 8s");
  assert.deepEqual(core.parseDescription(result.video.snippet.description).notes,core.sortNotes(notes));
  base=result.video;
 }
 assert.equal(base.snippet.description,origin);
 assert.equal(yt.calls.filter(c=>c==="PUT").length,4);
 const {etag:_a,...restored}=base;const {etag:_b,...initial}=video();
 assert.deepEqual(restored,initial);
});

test("a change elsewhere, another channel or video stops before any PUT",async()=>{
 const base=video();
 const changed=youtube(video());changed.current.snippet.title="他の端末で変更";
 const r1=await core.saveNotes({api:changed.api,videoId:VIDEO,channelId:CHANNEL,base,notes:[noteA],sleep:noSleep});
 assert.deepEqual([r1.status,r1.reason,r1.written],["conflict","changedElsewhere",false]);
 assert.deepEqual(changed.calls,["GET"]);
 const yt=youtube(video());
 const r2=await core.saveNotes({api:yt.api,videoId:VIDEO,channelId:"UC_other",base,notes:[noteA],sleep:noSleep});
 assert.deepEqual([r2.status,r2.reason],["invalid","channelMismatch"]);
 const r3=await core.saveNotes({api:yt.api,videoId:"B1_Offline0",channelId:CHANNEL,base,notes:[noteA],sleep:noSleep});
 assert.deepEqual([r3.status,r3.reason],["invalid","videoMismatch"]);
 const tampered=video(origin+"\n\n"+core.NOTES_MARKER+"\n%%\n"+core.NOTES_END);
 const r4=await core.saveNotes({api:yt.api,videoId:VIDEO,channelId:CHANNEL,base:tampered,notes:[noteA],sleep:noSleep});
 assert.deepEqual([r4.status,r4.reason],["invalid","blockEncoding"]);
 assert.deepEqual(yt.calls,[]);
});

test("unknown outcomes never resend and report the write as unknown",async()=>{
 const cases=[
  [{putThrows:true},"writeNoResponse"],[{putStatus:503},"writeStatus503"],[{ack:false},"acknowledgementMismatch"],
  [{stale:3},"readbackTimeout"],[{afterPut:v=>{v.snippet.title="競合";}},"unexpectedDifference"]
 ];
 for(const [options,reason] of cases){
  const yt=youtube(video(),options);
  const result=await core.saveNotes({api:yt.api,videoId:VIDEO,channelId:CHANNEL,base:video(),notes:[noteA],sleep:noSleep});
  assert.equal(result.reason,reason);assert.equal(result.written,"unknown");
  assert.equal(yt.calls.filter(c=>c==="PUT").length,1,reason);
  assert.ok(yt.calls.filter(c=>c==="GET").length<=4,reason);
 }
 const rejected=youtube(video(),{putStatus:403});
 const r=await core.saveNotes({api:rejected.api,videoId:VIDEO,channelId:CHANNEL,base:video(),notes:[noteA],sleep:noSleep});
 assert.deepEqual([r.status,r.reason,r.written],["rejected","http403",false]);
});

test("saving the unchanged notes performs no PUT",async()=>{
 const base=video(core.composeDescription(origin,[noteA]));
 const yt=youtube(base);
 const result=await core.saveNotes({api:yt.api,videoId:VIDEO,channelId:CHANNEL,base,notes:[noteA],sleep:noSleep});
 assert.equal(result.status,"unchanged");assert.deepEqual(yt.calls,["GET"]);
});

test("a failed session guard stops right before the PUT without writing",async()=>{
 const yt=youtube(video());
 const result=await core.saveNotes({api:yt.api,videoId:VIDEO,channelId:CHANNEL,base:video(),notes:[noteA],sleep:noSleep,guard:()=>false});
 assert.deepEqual([result.status,result.reason,result.written],["cancelled","sessionChanged",false]);
 assert.deepEqual(yt.calls,["GET"]);
});