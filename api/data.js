import { get, put, head } from '@vercel/blob';
const PATH='private/app-data.json';
const json=(res,status,data)=>{res.statusCode=status;res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store, private');res.end(JSON.stringify(data));};
export default async function handler(req,res){
 if(req.method==='GET'){try{const b=await get(PATH,{access:'private',useCache:false});if(!b)return json(res,200,{data:null,etag:null});const data=await new Response(b.stream).json();return json(res,200,{data,etag:b.blob.etag});}catch(e){if(String(e?.message||'').toLowerCase().includes('not found'))return json(res,200,{data:null,etag:null});console.error(e);return json(res,500,{error:'Veri okunamadı'});}}
 if(req.method==='POST'){try{const data=req.body;if(!data||!Array.isArray(data.products)||!Array.isArray(data.suppliers)||!Array.isArray(data.sales))return json(res,400,{error:'Geçersiz veri'});const expected=req.headers['if-match'];let current=null;try{current=await head(PATH,{access:'private'});}catch{}if(current&&expected&&expected!==current.etag)return json(res,409,{error:'Sürüm çakışması'});if(current&&!expected)return json(res,409,{error:'Yenileme gerekli'});const saved=await put(PATH,JSON.stringify(data),{access:'private',allowOverwrite:!!current,ifMatch:current?.etag,contentType:'application/json',cacheControlMaxAge:60});return json(res,200,{ok:true,etag:saved.etag});}catch(e){console.error(e);return json(res,500,{error:'Buluta kaydedilemedi'});}}
  res.setHeader('Allow','GET, POST');return json(res,405,{error:'Method not allowed'});
}
