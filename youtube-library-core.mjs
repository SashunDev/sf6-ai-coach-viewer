// B0 YouTube uploads -> own unlisted-video library. No secrets, OAuth, IO or storage here.
export const SCOPE = "https://www.googleapis.com/auth/youtube.readonly";
export const MAX_PAGES_PER_CHANNEL = 20;
export const MAX_CHANNELS = 5;
const videoIdRE = /^[A-Za-z0-9_-]{11}$/;
const playlistIdRE = /^[A-Za-z0-9_-]{1,100}$/;
export function isVideoId(value){return videoIdRE.test(String(value||""));}
export function isClientId(value){return /^[0-9]+-[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(String(value||"").trim());}
export function safeThumbnail(value){
  try {
    const u=new URL(String(value||""));
    return u.protocol==="https:" && /^(?:i\d*|img)\.ytimg\.com$/i.test(u.hostname) ? u.href : "";
  } catch{return "";}
}
export function unlistedFromUploads(entries,videos){
  const map=new Map((videos||[]).filter(v=>isVideoId(v?.id)).map(v=>[v.id,v]));
  const list=[],seen=new Set();
  for(const entry of entries||[]){
    const id=entry?.contentDetails?.videoId;
    if(!isVideoId(id)||seen.has(id))continue;
    seen.add(id);
    const v=map.get(id);
    if(v?.status?.privacyStatus!=="unlisted")continue;
    const s=v.snippet||{};
    const thumb=s.thumbnails?.medium?.url || s.thumbnails?.default?.url || "";
    list.push({id,title:String(s.title||"(タイトルなし)"),
      publishedAt:String(s.publishedAt||entry?.contentDetails?.videoPublishedAt||""),
      thumbnail:safeThumbnail(thumb),
      duration:String(v.contentDetails?.duration||""),
      channelTitle:String(s.channelTitle||"")});
  }
  list.sort((a,b)=>b.publishedAt.localeCompare(a.publishedAt));
  return list;
}
export async function gatherOwnUnlisted(api,{maxPages=MAX_PAGES_PER_CHANNEL,onProgress=()=>{}}={}){
  if(!Number.isInteger(maxPages)||maxPages<1||maxPages>MAX_PAGES_PER_CHANNEL)throw Error("invalid page cap");
  let calls=0;
  const call=async(resource,params)=>{calls++;return api(resource,params);};
  const ch=await call("channels",{part:"contentDetails",mine:"true",maxResults:50});
  if(!Array.isArray(ch?.items))throw Error("channels response invalid");
  const uploads=[...new Set(ch.items.map(x=>x?.contentDetails?.relatedPlaylists?.uploads).filter(x=>playlistIdRE.test(String(x||""))))];
  if(!uploads.length)throw Error("No uploads playlist for selected Google/YouTube channel");
  if(uploads.length>MAX_CHANNELS)throw Error("Too many channels for bounded diagnostic");
  const rows=[]; let partial=false;
  for(const playlistId of uploads){
    let token="",pages=0;
    const seenPageTokens=new Set();
    do{
      if(token && seenPageTokens.has(token))throw Error("Repeated playlist continuation token");
      if(token)seenPageTokens.add(token);
      const p=await call("playlistItems",{part:"contentDetails",playlistId,maxResults:50,...(token?{pageToken:token}:{})});
      if(!Array.isArray(p?.items))throw Error("playlistItems response invalid");
      rows.push(...p.items);
      token=String(p.nextPageToken||"");
      onProgress({candidateCount:rows.length,requests:calls});
      pages++;
    }while(token && pages<maxPages);
    if(token)partial=true;
  }
  const ids=[...new Set(rows.map(x=>x?.contentDetails?.videoId).filter(isVideoId))];
  const details=[];
  for(let i=0;i<ids.length;i+=50){
    const v=await call("videos",{part:"snippet,status,contentDetails",id:ids.slice(i,i+50).join(",")});
    if(!Array.isArray(v?.items))throw Error("videos response invalid");
    details.push(...v.items);
  }
  const items=unlistedFromUploads(rows,details);
  return {items,candidateCount:rows.length,uniqueCount:ids.length,partial,requests:calls,channelCount:uploads.length};
}
// Filter already loaded, owner-owned video titles locally. ASCII spaces separate AND terms.
export function filterVideosByTitle(videos,query){
  const terms=String(query??"").trim().toLocaleLowerCase("ja").split(/ +/).filter(Boolean);
  return (videos||[]).filter(video=>{
    const title=String(video?.title??"").toLocaleLowerCase("ja");
    return terms.every(term=>title.includes(term));
  });
}
// Issue #39: owner library tabs by the player's own character. Adding a character
// is one entry here (unique id, label, aliases, order); tabs and classification
// are derived from it, and titles are reclassified whenever a list is loaded.
export const CHARACTER_DEFINITIONS=Object.freeze([
  Object.freeze({id:"ed",label:"エド",aliases:Object.freeze(["エド"]),order:10}),
  Object.freeze({id:"honda",label:"本田",aliases:Object.freeze(["本田","エドモンド本田"]),order:20})
]);
export const DEFAULT_CHARACTER_ID="ed";
export const OTHER_TAB_ID="other";
const OTHER_TAB_LABEL="その他";
const UNDECIDED_NAMES=["不明","未分類"];
const characterKey=value=>String(value??"").normalize("NFC").replace(/[ \u3000]+/g," ").trim().toLocaleLowerCase("ja");
const isCharacterName=value=>/[\p{L}\p{N}]/u.test(value)&&!UNDECIDED_NAMES.includes(characterKey(value));
// Validate the definitions once. Throws on any ambiguity so the caller can fall
// back to the plain list instead of showing a wrong classification.
export function buildCharacterDictionary(definitions=CHARACTER_DEFINITIONS,defaultId=DEFAULT_CHARACTER_ID){
  const fail=reason=>{throw Error("invalid character definitions: "+reason);};
  if(!Array.isArray(definitions)||!definitions.length)fail("empty");
  const ids=new Set(),orders=new Set(),labels=new Set(),aliases=new Map();
  const reserved=[OTHER_TAB_LABEL,...UNDECIDED_NAMES].map(characterKey);
  for(const definition of definitions){
    const {id,label,order}=definition||{};
    if(typeof id!=="string"||!/^[a-z0-9-]+$/.test(id)||id===OTHER_TAB_ID||ids.has(id))fail("id");
    if(!Number.isInteger(order)||orders.has(order))fail("order");
    const labelKey=typeof label==="string"?characterKey(label):"";
    if(!labelKey||reserved.includes(labelKey)||labels.has(labelKey))fail("label");
    if(!Array.isArray(definition.aliases)||!definition.aliases.length)fail("aliases");
    for(const alias of definition.aliases){
      const key=typeof alias==="string"?characterKey(alias):"";
      if(!key||reserved.includes(key)||aliases.has(key))fail("alias");
      aliases.set(key,id);
    }
    ids.add(id);orders.add(order);labels.add(labelKey);
  }
  if(!ids.has(defaultId))fail("default id");
  const tabs=[...definitions].sort((a,b)=>a.order-b.order).map(({id,label})=>Object.freeze({id,label}));
  tabs.push(Object.freeze({id:OTHER_TAB_ID,label:OTHER_TAB_LABEL}));
  return Object.freeze({tabs:Object.freeze(tabs),aliases,defaultId});
}
// "YYYY-MM-DD HH:mm｜Self vs Opponent｜Result｜#N". Returns the normalized name
// left of "vs", or null when the title does not determine the player's character.
export function parseSelfCharacter(title){
  const fields=String(title??"").split("｜");
  if(fields.length!==4)return null;
  const [dateTime,card,result,number]=fields;
  const when=/^([0-9]{4})-([0-9]{2})-([0-9]{2}) ([0-9]{2}):([0-9]{2})$/.exec(dateTime);
  if(!when||!result.trim()||!/^#[0-9]+$/.test(number))return null;
  const [year,month,day,hour,minute]=when.slice(1).map(Number);
  const date=new Date(0);date.setUTCFullYear(year,month-1,day);
  if(date.getUTCMonth()!==month-1||date.getUTCDate()!==day||hour>23||minute>59)return null;
  const words=card.split(/\s+/).filter(Boolean);
  const versus=words.indexOf("vs");
  if(versus<0||words.lastIndexOf("vs")!==versus)return null;
  const self=words.slice(0,versus).join(" "),opponent=words.slice(versus+1).join(" ");
  return isCharacterName(self)&&isCharacterName(opponent)?characterKey(self):null;
}
// Group already loaded videos without copying or reordering them. "other" holds
// readable but unregistered characters; "unknown" holds undecidable titles.
export function classifyVideos(videos,dictionary){
  const characters=new Map(dictionary.tabs.filter(tab=>tab.id!==OTHER_TAB_ID).map(tab=>[tab.id,[]]));
  const other=[],unknown=[];
  for(const video of videos||[]){
    const name=parseSelfCharacter(video?.title);
    if(name===null)unknown.push(video);
    else (characters.get(dictionary.aliases.get(name))||other).push(video);
  }
  return {characters,other,unknown};
}
export function mockCollection(){
  const id1="AAAAAAAAAAA",id2="BBBBBBBBBBB",id3="CCCCCCCCCCC";
  const rows=[{contentDetails:{videoId:id1}},{contentDetails:{videoId:id2}},{contentDetails:{videoId:id3}}];
  const details=[
    {id:id1,status:{privacyStatus:"unlisted"},snippet:{title:"モック：エドの対空確認",publishedAt:"2026-11-14T10:00:00Z"}},
    {id:id2,status:{privacyStatus:"private"},snippet:{title:"モック：非公開（一覧に出ない）"}},
    {id:id3,status:{privacyStatus:"unlisted"},snippet:{title:"モック：起き攻めの確認",publishedAt:"2026-11-13T10:00:00Z"}}
  ];
  return unlistedFromUploads(rows,details);
}
