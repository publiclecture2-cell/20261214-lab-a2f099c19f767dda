const width = 1080;
const height = 1350;
const api = '/admin/api';
const fonts = {sans:'system-ui,sans-serif',serif:'"Noto Serif CJK KR",serif',mono:'monospace'};
const field = id => document.getElementById(id);
let project;

const viewport = document.querySelector('#viewport');
const card = document.querySelector('#card');
const status = document.querySelector('#status');
const controls = Object.fromEntries(['size','color','align','bold','font'].map(key => [key,document.getElementById(key)]));
const history = [];
let defaults, deck, page = 0, selected = 'title', scale = 1;

function remember() {
  history.push({project:structuredClone(project),page,selected});
  if (history.length > 50) history.shift();
  document.querySelector('#undo').disabled = false;
}

function current() {
  return [...deck[page].boxes,...deck[page].images].find(box => box.id === selected);
}

function resizePreview() {
  scale = viewport.clientWidth / width;
  card.style.transform = `scale(${scale})`;
}

function select(id) {
  selected = id;
  for (const box of card.children) box.classList.toggle('active', box.dataset.id === id);
  for (const [key,control] of Object.entries(controls)) {
    const layer = current();
    control.disabled = !layer || !!layer.url;
    if (!layer || layer.url) continue;
    if (key === 'bold') control.checked = layer.bold;
    else control.value = layer[key];
  }
}

function position(node, box) {
  Object.assign(node.style, {
    left: `${box.x}px`, top: `${box.y}px`, width: `${box.w}px`, fontSize: `${box.size}px`,
    color:box.color, fontWeight:box.bold ? '800' : '400',textAlign:box.align,
    fontFamily:fonts[box.font],height:box.url ? `${box.h}px` : '',
  });
  if (!box.url && node.isConnected) {
    const copy=node.querySelector('.copy');
    while (copy.offsetHeight>height && box.size>16) {
      box.size-=2;
      node.style.fontSize=`${box.size}px`;
    }
    if (copy.offsetHeight>height) {
      box.w=width-box.x;
      node.style.width=`${box.w}px`;
    }
    box.y=Math.max(0,Math.min(box.y,height-copy.offsetHeight));
    node.style.top=`${box.y}px`;
  }
}

function drag(event, node, box, mode) {
  if (event.button !== 0) return;
  event.preventDefault();
  const handle = event.currentTarget;
  handle.setPointerCapture(event.pointerId);
  select(box.id);
  const from = {x:box.x,y:box.y,w:box.w,h:box.h};
  const start = {x:event.clientX,y:event.clientY};
  let moved = false;
  const clamp = (n, low, high) => Math.round(Math.min(high, Math.max(low, n)));
  function move(e) {
    const dx = (e.clientX - start.x) / scale;
    const dy = (e.clientY - start.y) / scale;
    if (!moved && Math.hypot(dx,dy) < 4) return;
    if (!moved) { remember(); moved = true; }
    if (mode === 'move') {
      box.x = clamp(from.x + dx,0,width - box.w);
      box.y = clamp(from.y + dy,0, Math.max(0,height - node.offsetHeight));
    } else {
      const limit = box.url ? Math.min(width-from.x,(height-from.y)*from.w/from.h) : width-from.x;
      box.w = clamp(from.w + dx,32,limit);
      if (box.url) box.h=Math.round(box.w*from.h/from.w);
    }
    position(node,box);
  }
  function stop() {
    handle.removeEventListener('pointermove',move);
    handle.removeEventListener('lostpointercapture',stop);
  }
  handle.addEventListener('pointermove',move);
  handle.addEventListener('lostpointercapture',stop);
}

function show() {
  const item = deck[page];
  card.style.backgroundImage = item.background ? `url("${item.background}")` : 'none';
  card.style.backgroundColor = item.backgroundColor;
  card.style.backgroundSize = item.flat ? 'contain' : 'cover';
  card.classList.toggle('editorial',!!item.background && !item.flat);
  field('background-color').value=item.backgroundColor;
  field('article-title').value=project.title;
  field('article-url').value=project.url;
  card.replaceChildren();
  for (const box of [...item.images,...item.boxes]) {
    const node = document.createElement('div');
    node.className = 'box';
    node.dataset.id = box.id;
    position(node,box);
    const text = document.createElement('div');
    text.className = 'copy';
    if (box.url) {
      node.classList.add('layer-image');
      const image = document.createElement('img');
      image.src=box.url;
      image.alt='편집 이미지';
      node.append(image);
      node.addEventListener('pointerdown',event=>{
        if (!event.target.closest('.handle')) drag(event,node,box,'move');
      });
    } else {
    text.contentEditable = 'plaintext-only';
    text.setAttribute('role','textbox');
    text.setAttribute('aria-multiline','true');
    text.setAttribute('aria-label',({label:'머리말', title:'제목', body:'본문', credit:'삽화 표시',source:'출처'})[box.id] || '추가 글자');
    text.textContent = box.text;
    let editing = false;
    text.addEventListener('focus',()=>{editing=false;select(box.id);});
    text.addEventListener('beforeinput',()=>{
      if (!editing) {remember();editing=true;}
    });
    text.addEventListener('input',()=>{
      box.text=text.innerText.replace(/\r/g,'').slice(0,1500);
      if (text.innerText.length>1500) text.textContent=box.text;
      position(node,box);
    });
    node.append(text);
    }
    for (const [mode,label,symbol] of [['move','글자 상자 이동','↔'],['resize','글자 상자 너비','↔']]) {
      const handle = document.createElement('button');
      handle.className = 'handle '+mode;
      handle.setAttribute('aria-label',label);
      handle.textContent = symbol;
      handle.addEventListener('pointerdown',event=>drag(event,node,box,mode));
      handle.addEventListener('keydown',event=>{
        const movement = {ArrowLeft:[-12,0],ArrowRight:[12,0],ArrowUp:[0,-12],ArrowDown:[0,12]}[event.key];
        if (!movement) return;
        event.preventDefault();
        remember();
        const [dx,dy] = movement;
        if (mode === 'move') {
          box.x=Math.min(width-box.w,Math.max(0,box.x+dx));
          box.y=Math.min(height-node.offsetHeight,Math.max(45,box.y+dy));
        } else {
          const ratio=box.url ? box.h/box.w : 0;
          const limit=box.url ? Math.min(width-box.x,(height-box.y)/ratio) : width-box.x;
          box.w=Math.floor(Math.min(limit,Math.max(32,box.w+dx)));
          if (box.url) box.h=Math.max(1,Math.round(box.w*ratio));
        }
        position(node,box);
      });
      node.append(handle);
    }
    card.append(node);
    position(node,box);
  }
  if (!current()) selected=(item.boxes[0]||item.images[0])?.id;
  select(selected);
  document.querySelector('#page-count').textContent = `${page+1} / ${deck.length}`;
  document.querySelector('#prev').disabled = page===0;
  document.querySelector('#next').disabled = page===deck.length-1;
  document.querySelectorAll('.pages button').forEach((b,i)=>b.setAttribute('aria-current',i===page));
  document.querySelector('#undo').disabled=!history.length;
  resizePreview();
}

function changePage(index) {
  if (index<0 || index>=deck.length) return;
  page=index;
  selected='title';
  show();
}

for (const [key,control] of Object.entries(controls)) {
  control.addEventListener('change',()=>{
    const box=current();
    if (!box || (key==='size' && !control.value)) return;
    if (box.url) return;
    const value= key==='bold' ? control.checked
      : key==='size' ? Math.round(Math.max(16,Math.min(220,Number(control.value)))) : control.value;
    remember();
    box[key]=value;
    position(card.querySelector('.active'),box);
    select(selected);
  });
}

function linesFor(context, value, maxWidth) {
  const output=[];
  const segments=new Intl.Segmenter('ko',{granularity:'grapheme'});
  for (const paragraph of value.split('\n')) {
    let line='';
    for (const {segment} of segments.segment(paragraph)) {
      if (line && context.measureText(line+segment).width>maxWidth) {
        output.push(line.trimEnd());
        line=segment.trimStart();
      } else line+=segment;
    }
    output.push(line);
  }
  return output;
}

async function download() {
  const item=structuredClone(deck[page]);
  const number=page+1;
  await document.fonts.ready;

  const canvas=document.createElement('canvas');
  canvas.width=width;
  canvas.height=height;
  const context=canvas.getContext('2d');
  context.fillStyle=item.backgroundColor;
  context.fillRect(0,0,width,height);
  if (item.background) {
    const image=await loadImage(item.background);
    const scale=(item.flat ? Math.min : Math.max)(width/image.width,height/image.height);
    const w=image.width*scale,h=image.height*scale;
    context.drawImage(image,(width-w)/2,(height-h)/2,w,h);
  }
  if (item.background && !item.flat) {
  const gradient=context.createLinearGradient(0,0,0,height);
  for (const [offset,color] of [[0,'#09122466'],[.49,'#09122444'],[.7,'#09122400'],[1,'#091224df']])
    gradient.addColorStop(offset,color);
  context.fillStyle=gradient;
  context.fillRect(0,0,width,height);
  }
  for (const layer of item.images) {
    const image=await loadImage(layer.url);
    context.drawImage(image,layer.x,layer.y,layer.w,layer.h);
  }
  context.textBaseline='middle';
  for (const box of item.boxes) {
    context.save();
    context.beginPath();
    context.rect(box.x-2,0,box.w+4,height);
    context.clip();
    context.font=`${box.bold?'800':'400'} ${box.size}px ${fonts[box.font]}`;
    context.fillStyle=box.color;
    context.textAlign=box.align;
    const x=box.x+(box.align==='right'?box.w:box.align==='center'?box.w/2:0);
    const step=box.size*1.18;
    linesFor(context,box.text,box.w).forEach((line,i)=>context.fillText(line,x,box.y+(i+.5)*step));
    context.restore();
  }
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
  if (!blob) throw Error('PNG');
  await upload(blob, 'export');
  const url=URL.createObjectURL(blob);
  const link=document.createElement('a');
  link.href=url;
  link.download=`동네일보-카드-${number}.png`;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}

document.querySelector('#save').addEventListener('click',async(event)=>{
  event.currentTarget.disabled=true;
  try {
    const snapshot=structuredClone(project);
    const promoted=new Map();
    for (const item of snapshot.cards) {
      const starter=item.background;
      if (!starter.startsWith('/editor/backgrounds/')) continue;
      if (!promoted.has(starter)) {
        const response=await fetch(starter);
        if (!response.ok) throw Error(response.status);
        promoted.set(starter,await upload(await response.blob()));
      }
      item.background=promoted.get(starter);
    }
    const response=await fetch(api+'/project',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(snapshot)});
    if (!response.ok) throw Error(response.status);
    status.textContent='편집 내용을 저장했습니다.';
  } catch { status.textContent='저장에 실패했습니다. 다시 시도해 주세요.'; }
  finally { document.querySelector('#save').disabled=false; }
});
document.querySelector('#download').addEventListener('click',()=>download().catch(()=>{status.textContent='PNG를 만들지 못했습니다.';}));
document.querySelector('#undo').addEventListener('click',()=>{
  const previous=history.pop();
  if (!previous) return;
  ({project,page,selected}=previous);
  deck=project.cards;
  show();
});
document.querySelector('#reset').addEventListener('click',()=>{
  remember();
  project=structuredClone(defaults);
  deck=project.cards;
  show();
  status.textContent='처음 배치로 돌아왔습니다. 적용하려면 저장하세요.';
});
document.querySelector('#prev').addEventListener('click',()=>changePage(page-1));
document.querySelector('#next').addEventListener('click',()=>changePage(page+1));
let swipe;
viewport.addEventListener('touchstart',e=>{
  if (!e.target.closest('.box')) swipe={x:e.touches[0].clientX,y:e.touches[0].clientY};
},{passive:true});
viewport.addEventListener('touchend',e=>{
  if (!swipe) return;
  const dx=e.changedTouches[0].clientX-swipe.x,dy=e.changedTouches[0].clientY-swipe.y;
  swipe=null;
  if (Math.abs(dx)>45 && Math.abs(dx)>Math.abs(dy)*1.2) changePage(page+(dx<0?1:-1));
},{passive:true});
new ResizeObserver(resizePreview).observe(viewport);

async function fetchJson(path) {
  const response=await fetch(path,{cache:'no-store'});
  if (!response.ok) throw Error(response.status);
  return response.json();
}

function replaceProject(model) {
  project=structuredClone(model);
  deck=project.cards;
  page=0;
  selected='title';
  show();
}

async function loadImage(url) {
  const image=new Image();
  image.src=url;
  await image.decode();
  return image;
}

async function upload(file, kind='image') {
  const response=await fetch(api+'/'+kind,{
    method:'POST',headers:{'Content-Type':file.type,'X-Editor-Upload':'1'},body:file
  });
  if (!response.ok) throw Error(response.status);
  return (await response.json()).url;
}

for (const [id,key] of [['article-title','title'],['article-url','url']]) {
  field(id).addEventListener('change',event=>{
    remember();
    project[key]=event.target.value.trim();
  });
}
field('background-color').addEventListener('change',event=>{
  remember();
  deck[page].backgroundColor=event.target.value;
  show();
});
for (const [id,delta] of [['earlier',-1],['later',1]]) {
  field(id).addEventListener('click',()=>{
    const destination=page+delta;
    if (destination<0 || destination>=deck.length) return;
    remember();
    [deck[page],deck[destination]]=[deck[destination],deck[page]];
    page=destination;
    show();
  });
}
field('add-text').addEventListener('click',()=>{
  remember();
  selected='text-'+crypto.getRandomValues(new Uint32Array(1))[0];
  deck[page].boxes.push({id:selected,text:'새 글자',x:80,y:400,w:800,size:56,
    color:'#ffffff',bold:false,align:'left',font:'sans'});
  show();
});
field('remove-layer').addEventListener('click',()=>{
  const item=deck[page];
  if (!current()) return;
  remember();
  item.boxes=item.boxes.filter(layer=>layer.id!==selected);
  item.images=item.images.filter(layer=>layer.id!==selected);
  show();
});
for (const id of ['add-image','replace-image','flattened']) {
  field(id).addEventListener('change',async(event)=>{
    const file=event.target.files[0];
    event.target.value='';
    if (!file) return;
    const item=deck[page], layer=current();
    if (id==='replace-image' && !layer?.url) {
      status.textContent='교체할 이미지를 먼저 선택하세요.';
      return;
    }
    try {
      const url=await upload(file);
      const image=await loadImage(url);
      remember();
      if (id==='flattened') {
        item.background=url;
        item.flat=true;
        item.boxes=[];
        item.images=[];
      } else {
        const x=id==='replace-image' ? layer.x : 90;
        const y=id==='replace-image' ? layer.y : 650;
        const maxWidth=id==='replace-image' ? layer.w : 650;
        const ratio=Math.min(maxWidth/image.width,(height-y)/image.height);
        const resized={url,x,y,w:Math.max(1,Math.floor(image.width*ratio)),
          h:Math.max(1,Math.floor(image.height*ratio))};
        if (id==='replace-image') Object.assign(layer,resized);
        else {
          selected='image-'+crypto.getRandomValues(new Uint32Array(1))[0];
          item.images.push({id:selected,...resized});
        }
      }
      show();
      status.textContent='이미지를 올렸습니다. 카드에 반영하려면 저장하세요.';
    } catch {status.textContent='이미지를 올릴 수 없습니다. 8MB 이하의 PNG, JPEG 또는 WebP를 확인하세요.';}
  });
}

field('load-prior').addEventListener('click',()=>{remember();replaceProject(defaults);});
field('new-deck').addEventListener('click',()=>{
  remember();
  const cards=Array.from({length:4},()=>({background:'',backgroundColor:'#26334e',flat:false,images:[],
    boxes:[{id:'title',text:'카드 제목',x:80,y:150,w:920,size:84,color:'#ffffff',bold:true,align:'left',font:'sans'},
      {id:'body',text:'본문을 입력하세요',x:80,y:350,w:920,size:50,color:'#ffffff',bold:false,align:'left',font:'sans'}]}));
  replaceProject({title:'',url:'',cards});
});
field('reload').addEventListener('click',async()=>{
  try { const saved=await fetchJson(api+'/project'); remember(); replaceProject(saved||defaults); }
  catch {status.textContent='저장본을 열 수 없습니다.';}
});
field('delete-project').addEventListener('click',async()=>{
  if (!confirm('저장한 카드 편집 내용을 삭제하시겠습니까?')) return;
  try {
    const response=await fetch(api+'/project',{method:'DELETE'});
    if (!response.ok) throw Error(response.status);
    remember();replaceProject(defaults);
    status.textContent='저장본을 삭제했습니다.';
  } catch {status.textContent='저장본을 삭제할 수 없습니다.';}
});

async function start() {
  const [initial,saved]=await Promise.all([fetchJson('/editor/defaults.json'),fetchJson(api+'/project')]);
  defaults=initial;
  for(let index=0;index<4;index++){
    const b=document.createElement('button');
    b.textContent=String(index+1);
    b.addEventListener('click',()=>changePage(index));
    document.querySelector('.pages').append(b);
  }
  replaceProject(saved||defaults);
}
start().catch(()=>{status.textContent='카드뉴스 파일을 열 수 없습니다.';});
