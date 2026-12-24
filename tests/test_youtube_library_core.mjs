import test from "node:test";
import assert from "node:assert/strict";
import {SCOPE,MAX_PAGES_PER_CHANNEL,isVideoId,isClientId,safeThumbnail,
  unlistedFromUploads,gatherOwnUnlisted,mockCollection,filterVideosByTitle} from "../youtube-library-core.mjs";
import {CHARACTER_DEFINITIONS,DEFAULT_CHARACTER_ID,buildCharacterDictionary,parseSelfCharacter,classifyVideos} from "../youtube-library-core.mjs";
import {FIXED_CHARACTER_DEFINITIONS as fixed} from "./youtube_character_fixtures.mjs";

test("only youtube.readonly and valid web OAuth client IDs",()=>{
 assert.equal(SCOPE,"https://www.googleapis.com/auth/youtube.readonly");
 assert.equal(MAX_PAGES_PER_CHANNEL,20);
 assert.ok(isClientId("1234567890-abcdef.apps.googleusercontent.com"));
 for(const x of ["","bad","abc.apps.googleusercontent.com","12345-abc.apps.googleusercontent.com.evil"])assert.equal(isClientId(x),false);
});
test("strict, HTTPS-only official thumbnail hosts, never unknown sites",()=>{
 for(const x of ["https://i.ytimg.com/vi/test/default.jpg","https://i3.ytimg.com/vi/test/default.jpg"])assert.equal(safeThumbnail(x),x);
 for(const x of ["","http://i.ytimg.com/a","https://i.ytimg.com.evil.com/a","javascript:alert(1)","https://evil.test/a"])assert.equal(safeThumbnail(x),"");
});
test("playlist yields own unlisted only, de-duplicates, sorts, handles absent fields",()=>{
 const rows=["AAAAAAAAAAA","BBBBBBBBBBB","AAAAAAAAAAA","CCCCCCCCCCC","DDDDDDDDDDD"].map(id=>({contentDetails:{videoId:id}}));
 const details=[
  {id:"AAAAAAAAAAA",status:{privacyStatus:"unlisted"},snippet:{title:"後",publishedAt:"2026-11-15T01:00:00Z"}},
  {id:"BBBBBBBBBBB",status:{privacyStatus:"private"},snippet:{title:"非公開"}},
  {id:"CCCCCCCCCCC",status:{privacyStatus:"unlisted"},snippet:{title:"前",publishedAt:"2026-11-14T01:00:00Z"}},
  {id:"DDDDDDDDDDD",status:{privacyStatus:"public"},snippet:{title:"公開"}}
 ];
 assert.deepEqual(unlistedFromUploads(rows,details).map(x=>x.id),["AAAAAAAAAAA","CCCCCCCCCCC"]);
 assert.equal(unlistedFromUploads(rows,details)[0].title,"後");
 assert.equal(unlistedFromUploads(rows,[]).length,0);
 assert.equal(isVideoId("AAAAAAAAAAA"),true);
 assert.equal(isVideoId("AAAA"),false);
});
test("mock list is local synthetic and contains no private or public entries",()=>{
 const v=mockCollection();
 assert.equal(v.length,2);assert.ok(v.every(x=>x.title.startsWith("モック：")));
});
test("paged uploads path reads channel-owned uploads then batch videos, without search API",async()=>{
 const log=[];
 const api=async(resource,params)=>{
  log.push({resource,params});
  if(resource==="channels")return {items:[{contentDetails:{relatedPlaylists:{uploads:"UUdemo123"}}}]};
  if(resource==="playlistItems")return params.pageToken
    ?{items:[{contentDetails:{videoId:"BBBBBBBBBBB"}}]}
    :{items:[{contentDetails:{videoId:"AAAAAAAAAAA"}}],nextPageToken:"NEXT"};
  if(resource==="videos")return {items:[
   {id:"AAAAAAAAAAA",status:{privacyStatus:"unlisted"},snippet:{title:"自分の限定公開",publishedAt:"2026-11-15T10:00:00Z"}},
   {id:"BBBBBBBBBBB",status:{privacyStatus:"public"},snippet:{title:"公開"}}]};
  throw Error("Unexpected resource");
 };
 const result=await gatherOwnUnlisted(api);
 assert.equal(result.candidateCount,2);
 assert.equal(result.items.length,1);
 assert.equal(result.items[0].title,"自分の限定公開");
 assert.equal(result.requests,4);
 assert.deepEqual(log.map(x=>x.resource),["channels","playlistItems","playlistItems","videos"]);
 assert.equal(log[0].params.mine,"true");
 assert.equal(log[3].params.part,"snippet,status,contentDetails");
});
test("pagination stops at cap and explicitly warns incomplete",async()=>{
 const api=async(resource,params)=>{
  if(resource==="channels")return {items:[{contentDetails:{relatedPlaylists:{uploads:"UUdemo"}}}]};
  if(resource==="playlistItems")return {items:[],nextPageToken:params.pageToken?"NEXT2":"NEXT1"};
  throw Error("No videos should be requested");
 };
 const x=await gatherOwnUnlisted(api,{maxPages:2});
 assert.equal(x.partial,true);assert.equal(x.requests,3);
 await assert.rejects(gatherOwnUnlisted(api,{maxPages:21}),/invalid page cap/);
});
test("looping page continuation token is rejected instead of indefinite fetching",async()=>{
 const api=async(resource)=>{
  if(resource==="channels")return {items:[{contentDetails:{relatedPlaylists:{uploads:"UUdemo"}}}]};
  return {items:[],nextPageToken:"REPEAT"};
 };
 await assert.rejects(gatherOwnUnlisted(api),/Repeated playlist continuation token/);
});
test("no uploads playlist returns an explicit absence, not mock data",async()=>{
 const api=async()=>({items:[{contentDetails:{relatedPlaylists:{}}}]});
 await assert.rejects(gatherOwnUnlisted(api),/No uploads playlist/);
});
test("invalid response fails closed",async()=>{
 const api=async()=>({error:{message:"invalid"}});
 await assert.rejects(gatherOwnUnlisted(api),/channels response invalid/);
});

test("ASCII space-separated title keywords use case-insensitive, order-independent AND search",()=>{
 const videos=[
  {id:"a",title:"2026-11-21 Ed vs Cammy"},
  {id:"b",title:"エド vs 豪鬼"},
  {id:"c",title:"Cammy vs Alex"}
 ];
 const ids=q=>filterVideosByTitle(videos,q).map(v=>v.id);
 assert.deepEqual(ids(""),["a","b","c"]);
 assert.deepEqual(ids("    "),["a","b","c"]);
 assert.deepEqual(ids("ed"),["a"]);
 assert.deepEqual(ids("ED   cAMMy"),["a"]);
 assert.deepEqual(ids("   Cammy  ED  "),["a"]);
 assert.deepEqual(ids("エド 豪鬼"),["b"]);
 assert.deepEqual(ids("Cammy"),["a","c"]);
 assert.deepEqual(ids("ED ED"),["a"]);
 assert.deepEqual(ids("ed Alex"),[]);
 assert.deepEqual(ids("エド キャミィ"),[]);
 assert.deepEqual(ids("Ed\tCammy"),[]); // only ASCII spaces divide keywords
 assert.deepEqual(videos.map(v=>v.title),["2026-11-21 Ed vs Cammy","エド vs 豪鬼","Cammy vs Alex"]);
});

// Issue #39: character tabs. All titles below are synthetic.
const titled=(card,extra={})=>({id:card,title:"2026-11-20 21:05｜"+card+"｜勝ち｜#01",...extra});
const grouped=(videos,dictionary=buildCharacterDictionary(fixed))=>{
 const result=classifyVideos(videos,dictionary),ids=list=>list.map(v=>v.id);
 return {...Object.fromEntries([...result.characters].map(([id,list])=>[id,ids(list)])),other:ids(result.other),unknown:ids(result.unknown)};
};
test("classifies by the name left of vs, including mirrors and both honda aliases",()=>{
 const videos=["エド vs エドモンド本田","エドモンド本田 vs エド","本田 vs エド","エド vs エド","本田 vs エドモンド本田","合成キャラ vs エド","合成キャラ vs 本田","エドモンド vs 本田","エド本田 vs エド","エドワード vs エド"].map(card=>titled(card));
 const before=JSON.stringify(videos);
 assert.deepEqual(grouped(videos),{
  ed:["エド vs エドモンド本田","エド vs エド"],
  honda:["エドモンド本田 vs エド","本田 vs エド","本田 vs エドモンド本田"],
  other:["合成キャラ vs エド","合成キャラ vs 本田","エドモンド vs 本田","エド本田 vs エド","エドワード vs エド"],
  unknown:[]});
 assert.equal(JSON.stringify(videos),before,"input is not rewritten or reordered");
 assert.equal(classifyVideos(videos,buildCharacterDictionary(fixed)).characters.get("ed")[0],videos[0],"same video objects");
});
test("title format is checked strictly and undecidable titles are never guessed",()=>{
 assert.equal(parseSelfCharacter("2026-11-20 21:05｜エド vs 合成キャラ｜負け｜#100"),"エド");
 assert.equal(parseSelfCharacter("2028-02-29 00:00｜ エド\u3000vs\u3000C. 合成 ｜結果｜#1"),"エド");
 assert.equal(parseSelfCharacter("2026-11-20 21:05｜合成\u3000\u3000 Fighter vs エド｜勝ち｜#01"),"合成 fighter");
 assert.equal(parseSelfCharacter("2026-11-20 21:05｜カ\u3099 vs エド｜勝ち｜#01"),"ガ","NFC");
 for(const title of [
  "","モック：エドの対空確認",undefined,
  "2026-11-20 21:05｜エド vs 本田｜勝ち",
  "2026-11-20 21:05｜エド vs 本田｜勝ち｜#01｜追記",
  "2026-11-20 21:05|エド vs 本田|勝ち|#01",
  "2026/11/20 21:05｜エド vs 本田｜勝ち｜#01",
  "2026-02-29 21:05｜エド vs 本田｜勝ち｜#01",
  "2026-13-01 21:05｜エド vs 本田｜勝ち｜#01",
  "2026-11-20 24:00｜エド vs 本田｜勝ち｜#01",
  "2026-11-20 21:60｜エド vs 本田｜勝ち｜#01",
  "2026-11-20 9:05｜エド vs 本田｜勝ち｜#01",
  "2026-11-20 21:05｜エド vs 本田｜ ｜#01",
  "2026-11-20 21:05｜エド vs 本田｜勝ち｜01",
  "2026-11-20 21:05｜エド vs 本田｜勝ち｜#",
  "2026-11-20 21:05｜エド vs 本田｜勝ち｜#０１",
  "2026-11-20 21:05｜エドvs本田｜勝ち｜#01",
  "2026-11-20 21:05｜エド 対 本田｜勝ち｜#01",
  "2026-11-20 21:05｜エド vs 本田 vs エド｜勝ち｜#01",
  "2026-11-20 21:05｜ vs 本田｜勝ち｜#01",
  "2026-11-20 21:05｜エド vs ｜勝ち｜#01",
  "2026-11-20 21:05｜--- vs 本田｜勝ち｜#01",
  "2026-11-20 21:05｜不明 vs 本田｜勝ち｜#01",
  "2026-11-20 21:05｜未分類 vs 本田｜勝ち｜#01",
  "2026-11-20 21:05｜エド vs 不明｜勝ち｜#01",
 ])assert.equal(parseSelfCharacter(title),null,String(title));
 assert.deepEqual(grouped([{id:"x",title:"定型外"}]).unknown,["x"]);
});
test("production definitions are frozen, keep エド / 本田, start at エド and end with その他",()=>{
 assert.ok(Object.isFrozen(CHARACTER_DEFINITIONS)&&CHARACTER_DEFINITIONS.every(d=>Object.isFrozen(d)&&Object.isFrozen(d.aliases)));
 assert.equal(DEFAULT_CHARACTER_ID,"ed");
 for(const expected of fixed)assert.deepEqual(CHARACTER_DEFINITIONS.find(d=>d.id===expected.id),expected);
 const dictionary=buildCharacterDictionary(),ids=dictionary.tabs.map(t=>t.id);
 assert.equal(ids.length,CHARACTER_DEFINITIONS.length+1);
 assert.ok(ids.indexOf("ed")<ids.indexOf("honda"));
 assert.deepEqual(dictionary.tabs.at(-1),{id:"other",label:"その他"});
 const videos=["エド vs エドモンド本田","エドモンド本田 vs エド","本田 vs エド","エド vs エド"].map(card=>titled(card));
 const {characters}=classifyVideos(videos,dictionary);
 assert.deepEqual(characters.get("ed"),[videos[0],videos[3]]);
 assert.deepEqual(characters.get("honda"),[videos[1],videos[2]]);
});
test("adding one definition creates its tab and reclassifies matching titles",()=>{
 const videos=[titled("テストキャラ vs エド"),titled("エド vs テストキャラ")];
 assert.deepEqual(grouped(videos).other,["テストキャラ vs エド"]);
 const dictionary=buildCharacterDictionary([...fixed,{id:"test-chara",label:"テストキャラ",aliases:["テストキャラ"],order:15}]);
 assert.deepEqual(dictionary.tabs.map(t=>t.id),["ed","test-chara","honda","other"]);
 assert.deepEqual(grouped(videos,dictionary),{ed:["エド vs テストキャラ"],"test-chara":["テストキャラ vs エド"],honda:[],other:[],unknown:[]});
});
test("ambiguous or incomplete definitions are rejected",()=>{
 const added={id:"test",label:"テスト",aliases:["テスト"],order:30};
 const withAdded=patch=>[...fixed,{...added,...patch}];
 assert.doesNotThrow(()=>buildCharacterDictionary(withAdded({})));
 for(const patch of [{id:"ed"},{id:"other"},{id:"Test"},{id:""},{id:undefined},{order:10},{order:1.5},{order:"30"},
  {label:"エド"},{label:" "},{label:"その他"},{label:"未分類"},{aliases:[]},{aliases:"テスト"},{aliases:[" \u3000"]},
  {aliases:["エド"]},{aliases:["　本田　"]},{aliases:["Abc","abc"]},{aliases:["不明"]}])
  assert.throws(()=>buildCharacterDictionary(withAdded(patch)),/invalid character definitions/,JSON.stringify(patch));
 assert.throws(()=>buildCharacterDictionary([]),/empty/);
 assert.throws(()=>buildCharacterDictionary(fixed,"missing"),/default id/);
});
