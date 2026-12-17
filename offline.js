/* RESONA · versão offline num só ficheiro
   Junta resona.html e os scripts de que precisa (schillinger.js, resposta.js) num único
   resona-offline.html, que abre com duplo clique no Chrome/Edge sem internet nem servidor.
   O worklet de captura já vem dentro do resona.html (cópia de reserva para file://). */
(function(){
  'use strict';
  const INLINE=['schillinger.js','resposta.js'];
  const get=async f=>{ const r=await fetch(f,{cache:'no-cache'}); if(!r.ok) throw new Error(f+' '+r.status); return r.text(); };
  async function build(){
    let html=await get('resona.html');
    for(const f of INLINE){
      const src=(await get(f)).replace(/<\/script/gi,'<\\/script');
      html=html.replace(`<script src="${f}"></script>`,()=>`<script>/* ${f} */\n${src}\n</script>`);
    }
    // a file can't install itself or run a service worker, and doesn't need this builder
    html=html.replace('<link rel="manifest" href="manifest.json">','').replace('<script src="offline.js"></script>','');
    html=await inlineFonts(html);
    const stamp=new Date().toISOString().slice(0,10);
    return html.replace('<head>',`<head>\n<!-- RESONA offline · ${stamp} · github.com/dferreiramarques/resona -->`);
  }
  // the Google fonts, embedded so the file looks the same without internet (falls back to system fonts if it can't)
  async function inlineFonts(html){
    const m=html.match(/<link[^>]+href="(https:\/\/fonts\.googleapis\.com\/css2[^"]+)"[^>]*>/);
    if(!m) return html;
    try{
      let css=await (await fetch(m[1].replace(/&amp;/g,'&'))).text();
      // keep the latin blocks only (Portuguese and English need nothing else)
      css=css.split(/(?=\/\*)/).filter(b=>!/^\/\*/.test(b)||/\/\* latin(-ext)? \*\//.test(b)).join('');
      const urls=[...new Set(css.match(/https:\/\/fonts\.gstatic\.com\/[^)'"]+/g)||[])];
      for(const u of urls){
        const buf=new Uint8Array(await (await fetch(u)).arrayBuffer());
        let bin=''; for(let i=0;i<buf.length;i+=8192) bin+=String.fromCharCode.apply(null,buf.subarray(i,i+8192));
        css=css.split(u).join('data:font/woff2;base64,'+btoa(bin));
      }
      return html.replace(m[0],()=>'<style>/* fonts */\n'+css+'</style>');
    }catch(e){ return html; }
  }
  async function download(btn){
    const label=btn&&btn.textContent;
    const reset=ms=>setTimeout(()=>{ if(btn){ btn.textContent=label; btn.disabled=false; } },ms);
    try{
      if(btn){ btn.disabled=true; btn.textContent='a preparar…'; }
      const html=await build();
      const a=document.createElement('a');
      a.href=URL.createObjectURL(new Blob([html],{type:'text/html'}));
      a.download='resona-offline.html'; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(()=>URL.revokeObjectURL(a.href),2000);
      if(btn) btn.textContent='descarregado ✓'; reset(2500);
    }catch(e){ if(btn) btn.textContent='falhou: '+e.message; reset(3500); }
  }
  window.ResonaOffline={build,download};
})();
