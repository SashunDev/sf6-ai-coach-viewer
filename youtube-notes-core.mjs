// Issue #33: multiple timestamped notes per owner YouTube video, stored in a
// versioned block at the end of that video's description. No DOM, storage,
// OAuth or network here: the save flow receives injected API functions.
// The block format and the protected-metadata comparison are the ones that
// passed the live four-stage validation (add, edit, delete one, delete all).
export const NOTES_MARKER="[[SF6-ISSUE33-NOTES-V1]]";
export const NOTES_END="[[/SF6-ISSUE33-NOTES-V1]]";
export const WRITE_SCOPE="https://www.googleapis.com/auth/youtube.force-ssl";
export const VIDEO_PARTS="snippet,status,localizations";
export const MAX_NOTES=100;
export const MAX_NOTE_CHARS=500;
export const MAX_TIMESTAMP_MS=12*60*60*1000;
export const MAX_DESCRIPTION_BYTES=5000;
// Confirmation reads start about 3s after the PUT: YouTube was observed to need
// that long before a read reflects the write. At most three reads, no resend.
export const CONFIRM_SLOTS_MS=[3000,8000,12000];

const NOTE_KEYS=["content","created_at","id","timestamp_ms","updated_at"];
const ISO=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const NOTE_ID=/^[A-Za-z0-9-]{1,64}$/;
const BLOCK_TOKEN=/SF6-ISSUE33-NOTES/i;
const videoIdRE=/^[A-Za-z0-9_-]{11}$/;

export class NotesFormatError extends Error{
 constructor(code){super(code);this.name="NotesFormatError";this.code=code;}
}
const fail=code=>{throw new NotesFormatError(code);};
const plain=value=>value!==null&&typeof value==="object"&&!Array.isArray(value);

export function canonical(value){
 return JSON.stringify(value,(_key,entry)=>{
   if(!entry||typeof entry!=="object"||Array.isArray(entry))return entry;
   return Object.fromEntries(Object.keys(entry).sort().map(key=>[key,entry[key]]));
 });
}
export function snapshot(video){
 const stable=structuredClone(video);
 delete stable.etag;
 return stable;
}
export function sameVideo(a,b){return canonical(snapshot(a))===canonical(snapshot(b));}

export function validateNote(note){
 if(!plain(note)||canonical(Object.keys(note).sort())!==canonical(NOTE_KEYS))return false;
 return NOTE_ID.test(note.id)&&Number.isSafeInteger(note.timestamp_ms)&&
   note.timestamp_ms>=0&&note.timestamp_ms<=MAX_TIMESTAMP_MS&&
   typeof note.content==="string"&&note.content.trim().length>0&&
   Array.from(note.content).length<=MAX_NOTE_CHARS&&
   ISO.test(note.created_at)&&ISO.test(note.updated_at);
}
export function validateNotes(notes){
 if(!Array.isArray(notes)||notes.length>MAX_NOTES)return false;
 const ids=new Set();
 for(const note of notes){
   if(!validateNote(note)||ids.has(note.id))return false;
   ids.add(note.id);
 }
 return true;
}
export function sortNotes(notes){
 return [...notes].sort((a,b)=>a.timestamp_ms-b.timestamp_ms||a.created_at.localeCompare(b.created_at)||a.id.localeCompare(b.id));
}

function toBase64Url(text){
 const bytes=new TextEncoder().encode(text);
 let binary="";
 for(const byte of bytes)binary+=String.fromCharCode(byte);
 return btoa(binary).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
}
function fromBase64Url(body){
 if(!/^[A-Za-z0-9_-]+$/.test(body))fail("blockEncoding");
 let bytes;
 try{bytes=Uint8Array.from(atob(body.replaceAll("-","+").replaceAll("_","/")),c=>c.charCodeAt(0));}
 catch{fail("blockEncoding");}
 try{return new TextDecoder("utf-8",{fatal:true}).decode(bytes);}
 catch{fail("blockEncoding");}
}
export function encodeBlock(notes){
 return NOTES_MARKER+"\n"+toBase64Url(JSON.stringify({version:1,notes}))+"\n"+NOTES_END;
}

// Split a description into the owner's text (origin) and the notes block.
// Anything ambiguous (a marker elsewhere, two blocks, unknown version, invalid
// notes) fails closed: the app shows it read-only and never writes.
export function parseDescription(description){
 if(typeof description!=="string")fail("descriptionMissing");
 if(!BLOCK_TOKEN.test(description))return {origin:description,notes:[]};
 const suffix="\n"+NOTES_END;
 const start=description.lastIndexOf("\n\n"+NOTES_MARKER+"\n");
 if(start<0||!description.endsWith(suffix))fail("blockPosition");
 const origin=description.slice(0,start);
 if(BLOCK_TOKEN.test(origin))fail("blockDuplicated");
 const body=description.slice(start+NOTES_MARKER.length+3,-suffix.length);
 let decoded;
 try{decoded=JSON.parse(fromBase64Url(body));}
 catch(error){if(error instanceof NotesFormatError)throw error;fail("blockJson");}
 if(!plain(decoded)||decoded.version!==1||canonical(Object.keys(decoded).sort())!==canonical(["notes","version"]))fail("blockVersion");
 if(!validateNotes(decoded.notes))fail("notesInvalid");
 return {origin,notes:decoded.notes};
}
export function composeDescription(origin,notes){
 if(typeof origin!=="string"||BLOCK_TOKEN.test(origin))fail("originInvalid");
 if(!validateNotes(notes))fail("notesInvalid");
 const description=notes.length?origin+"\n\n"+encodeBlock(sortNotes(notes)):origin;
 if(new TextEncoder().encode(description).length>MAX_DESCRIPTION_BYTES)fail("descriptionTooLong");
 return description;
}

// YouTube keeps localizations[defaultLanguage].description in step with
// snippet.description. Accept exactly that tracked value; every other field
// stays strictly compared.
function trackedLocalization(expected,actual,description){
 const language=expected.snippet?.defaultLanguage;
 if(typeof language!=="string"||!language||actual.snippet?.defaultLanguage!==language||
    !plain(expected.localizations)||!plain(actual.localizations)||
    !Object.hasOwn(expected.localizations,language)||!Object.hasOwn(actual.localizations,language))return false;
 const before=expected.localizations[language],now=actual.localizations[language];
 if(!plain(before)||!plain(now)||typeof before.description!=="string"||
    before.description!==expected.snippet.description||
    typeof now.description!=="string"||now.description!==description)return false;
 now.description=before.description;
 return true;
}
export function audioLanguageUnset(snippet){
 return typeof snippet?.defaultAudioLanguage!=="string"||!snippet.defaultAudioLanguage.trim();
}
// True when `after` equals `baseline` except for the written description and,
// only if the baseline had no audio language, the approved unset -> ja default.
export function protectedVideo(baseline,after,description){
 const expected=snapshot(baseline),actual=snapshot(after);
 if(!plain(actual.snippet))return false;
 if(audioLanguageUnset(expected.snippet)&&actual.snippet.defaultAudioLanguage==="ja")expected.snippet.defaultAudioLanguage="ja";
 if(expected.snippet.localized?.description===expected.snippet.description&&
    actual.snippet.localized?.description===description)actual.snippet.localized.description=expected.snippet.localized.description;
 trackedLocalization(expected,actual,description);
 expected.snippet.description=description;
 return canonical(expected)===canonical(actual);
}

// part=snippet replaces the whole snippet: resend every writable field as read.
export function writableBody(video,description){
 const snippet=video?.snippet;
 if(!plain(snippet)||typeof snippet.title!=="string"||snippet.categoryId===undefined)fail("snippetIncomplete");
 // Owner-approved exception (#33): an unset video language is saved as ja; a set one is kept.
 const body={title:snippet.title,categoryId:snippet.categoryId,description,defaultAudioLanguage:audioLanguageUnset(snippet)?"ja":snippet.defaultAudioLanguage};
 for(const field of ["tags","defaultLanguage"])if(Object.hasOwn(snippet,field))body[field]=snippet[field];
 return {id:video.id,snippet:body};
}

// Summarize changes for the explicit save confirmation.
export function diffNotes(saved,working){
 const before=new Map(saved.map(note=>[note.id,note]));
 const after=new Map(working.map(note=>[note.id,note]));
 const added=working.filter(note=>!before.has(note.id));
 const removed=saved.filter(note=>!after.has(note.id));
 const edited=working.filter(note=>before.has(note.id)&&canonical(before.get(note.id))!==canonical(note));
 return {added,edited,removed,changed:added.length+edited.length+removed.length>0};
}

export function newNote(content,timestampMs,{id,now}){
 const at=new Date(now).toISOString();
 const note={id,timestamp_ms:Math.round(timestampMs),content:String(content).trim(),created_at:at,updated_at:at};
 return validateNote(note)?note:null;
}
export function editNote(note,content,now){
 const next={...note,content:String(content).trim(),updated_at:new Date(now).toISOString()};
 return validateNote(next)?next:null;
}

// One explicit save: fresh read and strict comparison before the PUT, a single
// PUT, then bounded readback. Returns written:false only when the PUT was
// certainly not applied; "unknown" results must lock further writes.
// api.read(videoId) -> {http, video?}; api.write(body) -> {http, body?}
// guard() is checked immediately before the PUT; false stops without writing.
export async function saveNotes({api,videoId,channelId,base,notes,sleep,slots=CONFIRM_SLOTS_MS,guard=()=>true}){
 const stop=(status,reason,written=false)=>({status,reason,written});
 if(!videoIdRE.test(String(videoId||""))||base?.id!==videoId)return stop("invalid","videoMismatch");
 if(typeof channelId!=="string"||!channelId||base.snippet?.channelId!==channelId)return stop("invalid","channelMismatch");
 let description,body;
 try{
   const {origin}=parseDescription(base.snippet.description);
   description=composeDescription(origin,notes);
   body=writableBody(base,description);
 }catch(error){return stop("invalid",error?.code||"invalid");}
 let fresh;
 try{fresh=await api.read(videoId);}catch{return stop("conflict","readFailed");}
 if(fresh?.http!==200||!fresh.video)return stop("conflict","readFailed");
 if(fresh.video.id!==videoId||fresh.video.snippet?.channelId!==channelId||!sameVideo(fresh.video,base))
   return stop("conflict","changedElsewhere");
 if(description===base.snippet.description)return {status:"unchanged",written:false,video:base};
 if(!guard())return stop("cancelled","sessionChanged");
 let put;
 try{put=await api.write(body);}catch{return stop("unknown","writeNoResponse","unknown");}
 if(put?.http>=400&&put.http<500)return stop("rejected","http"+put.http);
 if(put?.http!==200)return stop("unknown","writeStatus"+String(put?.http??"none"),"unknown");
 let ack;
 try{ack=JSON.parse(put.body);}catch{return stop("unknown","acknowledgementInvalid","unknown");}
 if(ack?.id!==videoId||ack?.snippet?.description!==description)return stop("unknown","acknowledgementMismatch","unknown");
 let waited=0;
 for(const slot of slots){
   await sleep(slot-waited);waited=slot;
   let read;
   try{read=await api.read(videoId);}catch{continue;}
   if(read?.http!==200||!read.video)continue;
   if(read.video.snippet?.description===base.snippet.description&&sameVideo(read.video,base))continue; // not yet visible
   if(protectedVideo(base,read.video,description))return {status:"saved",written:true,video:read.video};
   return stop("mismatch","unexpectedDifference","unknown");
 }
 return stop("unknown","readbackTimeout","unknown");
}
