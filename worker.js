const maxImage = 8 * 1024 * 1024;
const mediaPath = /^\/admin\/api\/media\/((?:image|export)\/[a-f0-9]{64}\.(?:png|jpg|webp))$/;
const imageUrl = /^\/admin\/api\/media\/image\/[0-9a-f]{64}\.(?:png|jpg|webp)$/;
const staticImage = /^\/editor\/backgrounds\/0[1-4]\.png$/;
const identifier = /^[a-zA-Z0-9_-]{1,40}$/;
const color = /^#[a-f0-9]{6}$/i;

function response(body, status=200, headers={}) {
  return new Response(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
    'Content-Security-Policy':"frame-ancestors 'self'; object-src 'none'; base-uri 'self'",...headers}});
}

function json(value,status=200) {
  return response(JSON.stringify(value),status,{'Content-Type':'application/json; charset=utf-8'});
}

const encoder = new TextEncoder();
const sessionName = 'dongne_admin';
const sessionSeconds = 8 * 60 * 60;

async function safeEqual(left,right) {
  const hashes=await Promise.all([left,right].map(value=>crypto.subtle.digest('SHA-256',encoder.encode(value))));
  const first=new Uint8Array(hashes[0]), second=new Uint8Array(hashes[1]);
  let difference=0;
  for (let index=0;index<first.length;index++) difference |= first[index]^second[index];
  return difference===0;
}

async function sign(expires,password) {
  const key=await crypto.subtle.importKey('raw',encoder.encode(password),
    {name:'HMAC',hash:'SHA-256'},false,['sign']);
  const signature=await crypto.subtle.sign('HMAC',key,encoder.encode('dongne-admin:'+expires));
  return Array.from(new Uint8Array(signature),byte=>byte.toString(16).padStart(2,'0')).join('');
}

async function authorized(request,password) {
  const value=request.headers.get('Authorization') || '';
  if (value && await safeEqual(value,'Basic '+btoa('admin:'+password))) return true;
  const session=(request.headers.get('Cookie')||'').split(';').map(cookie=>cookie.trim())
    .find(cookie=>cookie.startsWith(sessionName+'='));
  const match=session?.match(/^dongne_admin=(\d{1,12})\.([a-f0-9]{64})$/);
  return !!match && Number(match[1])>Math.floor(Date.now()/1000) &&
    await safeEqual(match[2],await sign(match[1],password));
}

async function loginPage(url,env,failed=false) {
  const asset=await env.ASSETS.fetch(new URL('/editor/login.html',url));
  const markup=(await asset.text()).replace('%%ERROR%%',failed?
    '<p role="alert">사용자 이름 또는 비밀번호를 확인해 주세요.</p>':'');
  return response(markup,failed?401:200,{'Content-Type':'text/html; charset=utf-8'});
}

function integer(value,min,max) {
  return Number.isInteger(value) && value>=min && value<=max;
}

function validProject(data) {
  if (!data || typeof data.title!=='string' || data.title.length>300 ||
      typeof data.url!=='string' || data.url.length>1800 || !Array.isArray(data.cards) || data.cards.length!==4) return false;
  if (data.url) {
    try { if (!['https:','http:'].includes(new URL(data.url).protocol)) return false; }
    catch { return false; }
  }
  return data.cards.every(card=>{
    if (!card || typeof card.background!=='string' ||
        (card.background && !staticImage.test(card.background) && !imageUrl.test(card.background)) ||
        !color.test(card.backgroundColor) || !Array.isArray(card.boxes) || !Array.isArray(card.images) ||
        card.boxes.length>24 || card.images.length>12) return false;
    return card.boxes.every(box=>box && identifier.test(box.id) &&
      typeof box.text==='string' && box.text.length<=1500 &&
      integer(box.x,0,1079) && integer(box.y,0,1349) && integer(box.w,32,1080-box.x) &&
      integer(box.size,16,220) && color.test(box.color) && typeof box.bold==='boolean' &&
      ['left','center','right'].includes(box.align) && ['sans','serif','mono'].includes(box.font)) &&
      card.images.every(layer=>layer && identifier.test(layer.id) && imageUrl.test(layer.url) &&
      integer(layer.x,0,1079) && integer(layer.y,0,1349) &&
      integer(layer.w,1,1080-layer.x) && integer(layer.h,1,1350-layer.y));
  });
}

function mediaType(bytes) {
  const has = (signature, start=0) => signature.every((value,index)=>bytes[start+index]===value);
  if (has([137,80,78,71,13,10,26,10])) return ['png','image/png'];
  if (has([255,216,255])) return ['jpg','image/jpeg'];
  if (has([82,73,70,70]) && has([87,69,66,80],8)) return ['webp','image/webp'];
  return [];
}

async function editor(request, env, url) {
  if (!env.ADMIN_PASSWORD) return response('관리자 설정이 필요합니다.',503);
  const method=request.method;
  const origin=request.headers.get('Origin');
  if (['POST','DELETE'].includes(method) && origin!==url.origin)
    return json({error:'동일한 사이트에서 요청해야 합니다.'},403);
  if (url.pathname==='/admin/login' && method==='POST') {
    if (!request.headers.get('Content-Type')?.startsWith('application/x-www-form-urlencoded') ||
        Number(request.headers.get('Content-Length'))>4096) return response(null,400);
    const raw=await request.text();
    if(raw.length>4096) return response(null,400);
    const form=new URLSearchParams(raw);
    if (!await safeEqual(form.get('username')||'','admin') ||
        !await safeEqual(form.get('password')||'',env.ADMIN_PASSWORD)) return loginPage(url,env,true);
    const expires=String(Math.floor(Date.now()/1000)+sessionSeconds);
    const cookie=`${sessionName}=${expires}.${await sign(expires,env.ADMIN_PASSWORD)}`;
    return response(null,303,{'Location':'/admin','Set-Cookie':
      cookie+`; Path=/; Max-Age=${sessionSeconds}; HttpOnly; Secure; SameSite=Lax`});
  }
  if (!await authorized(request,env.ADMIN_PASSWORD)) {
    if (method==='GET' && ['/admin','/admin/'].includes(url.pathname)) return loginPage(url,env);
    return json({error:'관리자 로그인이 필요합니다.'},401);
  }
  if (url.pathname==='/admin/logout' && method==='POST') {
    return response(null,303,{'Location':'/admin','Set-Cookie':
      sessionName+'=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax'});
  }
  if (url.pathname==='/admin' || url.pathname==='/admin/' || url.pathname.startsWith('/editor/')) {
    if (method!=='GET' && method!=='HEAD') return response(null,405);
    const assetUrl=new URL(url);
    if (url.pathname.startsWith('/admin')) assetUrl.pathname='/editor/index.html';
    const asset=await env.ASSETS.fetch(new Request(assetUrl,{method}));
    const headers=new Headers(asset.headers);
    headers.set('Cache-Control','no-store');
    headers.set('Content-Security-Policy',"frame-ancestors 'self'; object-src 'none'; base-uri 'self'");
    return new Response(asset.body,{status:asset.status,headers});
  }

  if (url.pathname==='/admin/api/project') {
    if (method==='GET') {
      const row=await env.CARDS.prepare('SELECT payload FROM editor_project WHERE id=1').first();
      return json(row ? JSON.parse(row.payload) : null);
    }
    if (method==='POST') {
      if (!request.headers.get('Content-Type')?.startsWith('application/json')) return json({error:'JSON 필요'},415);
      const raw=await request.text();
      if (raw.length>200000) return json({error:'저장 한도 초과'},413);
      let data;
      try { data=JSON.parse(raw); } catch { return json({error:'잘못된 JSON'},400); }
      if (!validProject(data)) return json({error:'카드 데이터 확인 필요'},400);
      await env.CARDS.prepare(`INSERT INTO editor_project (id,payload) VALUES (1,?)
        ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,updated_at=CURRENT_TIMESTAMP`)
        .bind(JSON.stringify(data)).run();
      return json({saved:true});
    }
    if (method==='DELETE') {
      await env.CARDS.prepare('DELETE FROM editor_project WHERE id=1').run();
      return json({deleted:true});
    }
    return response(null,405);
  }

  const object = mediaPath.exec(url.pathname);
  if (object && (method==='GET' || method==='HEAD')) {
    const file=await env.MEDIA.get(object[1]);
    if (!file) return response(null,404);
    return response(method==='HEAD'?null:file.body,200,{'Content-Type':file.httpMetadata.contentType});
  }
  if (method==='POST' && ['/admin/api/image','/admin/api/export'].includes(url.pathname)) {
    if (request.headers.get('X-Editor-Upload')!=='1') return response(null,403);
    const declared=Number(request.headers.get('Content-Length'));
    if (declared>maxImage) return json({error:'이미지 한도 초과'},413);
    const buffer=await request.arrayBuffer();
    if (buffer.byteLength>maxImage) return json({error:'이미지 한도 초과'},413);
    const [ext,type]=mediaType(new Uint8Array(buffer));
    const kind=url.pathname.endsWith('/export')?'export':'image';
    if (!type || (kind==='export' && ext!=='png')) return json({error:'이미지 형식 확인 필요'},415);
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buffer)),
      byte=>byte.toString(16).padStart(2,'0')).join('');
    const key=`${kind}/${hash}.${ext}`;
    await env.MEDIA.put(key,buffer,{httpMetadata:{contentType:type}});
    return json({url:'/admin/api/media/'+key},201);
  }
  return response(null,404);
}

export default {
  async fetch(request, env) {
    const url=new URL(request.url);
    if (url.pathname==='/') {
      url.pathname='/index.html';
      return env.ASSETS.fetch(new Request(url,request));
    }
    if (!/^\/(?:admin|editor)(?:\/|$)/.test(url.pathname)) return env.ASSETS.fetch(request);
    try { return await editor(request,env,url); }
    catch (error) {
      console.error('Editor operation failed',error);
      return json({error:'관리자 작업에 실패했습니다.'},500);
    }
  },
};
