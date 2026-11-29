// v24.0 (Path 2): Self-hosted DOMPurify integrity guard & boot error latch (zero external CDNs, zero @babel/standalone).
function _hasDomPurify(){
  return Boolean(window.DOMPurify&&typeof window.DOMPurify.sanitize==='function'&&window.DOMPurify.isSupported);
}
function _renderSanitizerHaltBanner(){
  window.__latteBootFailed=true;
  if(typeof document==='undefined'||document.getElementById('latte-sanitizer-halt'))return;
  const bs=document.getElementById('boot-status');if(bs)bs.style.display='none';
  const box=document.createElement('div');box.id='latte-sanitizer-halt';
  box.setAttribute('style','font-family:system-ui,sans-serif;max-width:560px;margin:80px auto;padding:26px 30px;background:#fff8e5;color:#694d0a;border:1px solid #d5b667;border-radius:12px;line-height:1.65');
  const hd=document.createElement('div');hd.setAttribute('style','font-size:17px;font-weight:700;margin-bottom:10px');
  hd.textContent='\u26a0 P-LATE Study Suite stopped before loading';
  const bd=document.createElement('div');
  bd.textContent='The bundled HTML sanitizer (DOMPurify) is unavailable in this browser environment. The app halted instead of rendering model output unsanitized. Reload or try a current Chromium/Firefox/Safari browser \u2014 nothing was lost.';
  box.appendChild(hd);box.appendChild(bd);
  const mount=()=>(document.body||document.documentElement)?.appendChild(box);
  if(document.body)mount();else document.addEventListener('DOMContentLoaded',mount,{once:true});
}
(function(){
  function bootFail(message){
    if(window.__latteBootFailed)return;
    window.__latteBootFailed=true;
    var root=document.getElementById('root');
    if(!root)return;
    // v24.0: render boot errors strictly via DOM textContent instead of innerHTML so uncaught startup error strings can never inject HTML/XSS.
    var text='P-LATE Study Suite failed to start. '+String(message||'A required bundled library did not initialize.');
    if(typeof document.createElement!=='function'||typeof root.appendChild!=='function'){
      root.textContent=text;
      return;
    }
    var box=document.createElement('div');
    box.setAttribute('role','alert');
    box.setAttribute('style','max-width:720px;margin:60px auto;padding:24px;color:var(--accent-red);background:var(--bg-card);border:1px solid var(--border);border-radius:10px;font-family:var(--font-ui);font-size:13px;line-height:1.6');
    var title=document.createElement('b');
    title.textContent='P-LATE Study Suite failed to start.';
    var detail=document.createElement('div');
    detail.setAttribute('style','margin-top:6px');
    detail.textContent=String(message||'A required bundled library did not initialize.');
    var hint=document.createElement('div');
    hint.setAttribute('style','margin-top:6px;color:var(--text-dim)');
    hint.textContent='Reload the page to retry. If offline in the hosted PWA, reconnect once so the service worker refreshes the bundle.';
    box.appendChild(title);box.appendChild(detail);box.appendChild(hint);
    while(root.firstChild&&typeof root.removeChild==='function')root.removeChild(root.firstChild);
    root.appendChild(box);
  }
  window.__latteBootFail=bootFail;
  window.addEventListener('error',function(e){if(!window.__latteMounted&&!window.__latteBootFailed)bootFail(e.message||'Startup script error.');});
  if(!_hasDomPurify()){_renderSanitizerHaltBanner();return;}
  if(!window.React||!window.ReactDOM||!window.marked||!window.pdfjsLib){bootFail('One or more bundled runtime libraries (React, marked, PDF.js) failed to initialize.');}
  setTimeout(function(){if(!window.__latteMounted&&!window.__latteBootFailed)bootFail('Startup timed out before the workspace mounted.');},12000);
})();
