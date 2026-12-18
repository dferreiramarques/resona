/* RESONA · pergunta e resposta
   AltGr (ou um pedal) começa a ouvir; AltGr outra vez para e o Resona responde à frase
   com os procedimentos de Joseph Schillinger (schillinger.js): inversão, retrógrado,
   intervalos multiplicados, ritmos de interferência, sempre a acabar na tónica.
   Entradas: voz / instrumento agudo, baixo, teclado MIDI. Tudo corre no browser. */
(function(){
  'use strict';
  const S=window.Schillinger; if(!S) return;
  const $=id=>document.getElementById(id);
  const say=(t,err)=>{ if(window.resonaSay) window.resonaSay(t,err); };

  const R_DEFAULT={on:false,input:'voice',mode:'auto',length:1,chain:1,voice:'resona',contour:'brisa',vol:0.7,octave:0,v:2};
  const saved=store.get('resp',{}), R=Object.assign({},R_DEFAULT,saved);
  if(saved.voice&&saved.v!==2){ R.voice='resona'; R.contour='brisa'; R.v=2; store.set('resp',R); }   // new default: the Resona's own sound, as a breeze
  const saveR=()=>store.set('resp',R);

  const INPUTS={voice:{label:'voz / agudo',lo:80,hi:1200,win:2048,dec:2,clar:0.8},
                bass:{label:'baixo',lo:38,hi:420,win:4096,dec:4,clar:0.72},
                midi:{label:'teclado MIDI'}};
  const MODES={auto:'variar (escolhe)',mirror:'inversão',retro:'retrógrado',retroMirror:'retrógrado invertido',expand:'intervalos ×',interfere:'ritmo de interferência',rotate:'rotação'};

  /* ---------- state ---------- */
  let state='idle';            // idle | listening | answering
  let take=null;               // {t0, frames, notes, cur}
  let sr=48000, hist=null, histN=0;
  let respBus=null, playingUntil=0, chainLeft=0, lastPhrase=null, seed=Date.now()&0xffff;

  /* ---------- pitch: McLeod NSDF on the main thread, tuned per input ---------- */
  function detect(buf,cfg){
    const N=buf.length; let rms=0; for(let i=0;i<N;i++) rms+=buf[i]*buf[i]; rms=Math.sqrt(rms/N);
    if(rms<0.002) return {f0:0,clarity:0,rms};
    const D=cfg.dec, n=(N/D)|0, b=new Float32Array(n);
    for(let i=0;i<n;i++){ let s=0; for(let k=0;k<D;k++) s+=buf[i*D+k]; b[i]=s/D; }
    const sr2=sr/D, minLag=Math.max(2,Math.floor(sr2/cfg.hi)), maxLag=Math.min(n>>1,Math.ceil(sr2/cfg.lo));
    const nsdf=new Float32Array(maxLag+2); let m=0; for(let i=0;i<n;i++) m+=2*b[i]*b[i];
    if(m<=0) return {f0:0,clarity:0,rms};
    for(let lag=0;lag<=maxLag+1;lag++){
      if(lag>0) m-=b[lag-1]*b[lag-1]+b[n-lag]*b[n-lag];
      let acf=0; for(let j=0;j<n-lag;j++) acf+=b[j]*b[j+lag];
      nsdf[lag]=m>0?2*acf/m:0;
    }
    const peaks=[]; let lag=1; while(lag<=maxLag&&nsdf[lag]>0) lag++;
    let inL=false,lL=-1,lV=-1,best=-1;
    for(;lag<=maxLag;lag++){ const v=nsdf[lag];
      if(v>0){ if(!inL){inL=true;lV=-1;} if(v>lV&&lag>=minLag){lV=v;lL=lag;} }
      else if(inL){ inL=false; if(lV>0){peaks.push({lag:lL,v:lV}); if(lV>best) best=lV;} } }
    if(inL&&lV>0){peaks.push({lag:lL,v:lV}); if(lV>best) best=lV;}
    if(!peaks.length) return {f0:0,clarity:0,rms};
    let pick=peaks[0].lag; for(const p of peaks) if(p.v>=0.86*best){ pick=p.lag; break; }
    const a=nsdf[pick-1],c=nsdf[pick],d=nsdf[pick+1],den=a-2*c+d, sh=den!==0?0.5*(a-d)/den:0;
    return {f0:sr2/(pick+sh),clarity:c,rms};
  }

  /* ---------- note segmentation from the pitch track ---------- */
  const median=a=>{ const s=a.slice().sort((x,y)=>x-y); return s[s.length>>1]; };
  function frame(t,f){
    const cfg=INPUTS[R.input], gate=Math.max(0.006,(typeof noiseFloor==='number'?noiseFloor:0.002)*3);
    const voiced=f.f0>0&&f.clarity>=cfg.clar&&f.rms>gate;
    const midi=voiced?69+12*Math.log2(f.f0/440):null;
    const cur=take.cur;
    // the analysis window lags behind: a change heard now began about half a window ago
    const lag=0.5*cfg.win/sr, blk=1024/sr;
    if(voiced){
      take.silent=0;
      const reattack=cur&&f.rms>take.prevRms*2.4&&f.rms>gate*2;
      if(!cur||reattack){ startNote(t-lag,midi,f.rms); }
      else {
        const m=median(cur.p.slice(-6));
        if(Math.abs(midi-m)>0.8){ take.jump=(take.jump||0)+1; if(take.jump>=2){ startNote(t-blk-lag,midi,f.rms); } }
        else { take.jump=0; cur.p.push(midi); cur.peak=Math.max(cur.peak,f.rms); }
      }
    } else if(cur){ take.silent=(take.silent||0)+1; if(take.silent>=3) endNote(t-2*blk-lag); }
    take.prevRms=f.rms;
  }
  function startNote(t,midi,rms){ if(take.cur) endNote(t); take.cur={start:t,p:[midi],peak:rms}; take.jump=0; }
  function endNote(t){
    const c=take.cur; take.cur=null; if(!c) return;
    if(t-c.start<0.05||c.p.length<2) return;                          // too short to be a note
    take.notes.push({note:Math.round(median(c.p)),start:c.start,dur:t-c.start,vel:Math.min(127,40+Math.round(c.peak*900))});
    showStatus();
  }

  /* called by resona.html for every captured block (1024 samples) */
  function block(samples,t){
    if(sampling&&sampling.on){ sampling.chunks.push(samples.slice(0)); if(sampling.chunks.length*samples.length>sr*4) sampleUp(); }
    if(state!=='listening'||R.input==='midi') return;
    const cfg=INPUTS[R.input];
    if(!hist||hist.length!==cfg.win){ hist=new Float32Array(cfg.win); histN=0; }
    const n=samples.length;
    hist.copyWithin(0,n); hist.set(samples,hist.length-n); histN+=n;
    if(histN<hist.length) return;
    frame(t,detect(hist,cfg));
  }

  /* ---------- MIDI: keyboard notes and a pedal on CC64 ---------- */
  let midiAccess=null; const held=new Map();
  async function initMidi(){
    if(midiAccess||!navigator.requestMIDIAccess) return;
    try{ midiAccess=await navigator.requestMIDIAccess(); }catch(e){ return; }
    const hook=()=>midiAccess.inputs.forEach(i=>i.onmidimessage=onMidi);
    hook(); midiAccess.onstatechange=hook;
  }
  function onMidi(e){
    const [s,n,v]=e.data, type=s&0xF0;
    if(type===0xB0&&n===64){ if(v>=64&&!onMidi.down){ onMidi.down=true; toggle(); } else if(v<64) onMidi.down=false; return; }
    if(state!=='listening'||R.input!=='midi'||!ctx) return;
    const t=ctx.currentTime;
    if(type===0x90&&v>0) held.set(n,{note:n,start:t,vel:v});
    else if((type===0x80||type===0x90)&&held.has(n)){ const h=held.get(n); held.delete(n); h.dur=Math.max(0.05,t-h.start); take.notes.push(h); showStatus(); }
  }

  /* ---------- listen → answer ---------- */
  function unitSec(notes){
    if(P.tempo) return 15/P.bpm;                                       // the sixteenth of Resona's grid
    const st=notes.map(n=>n.start).sort((a,b)=>a-b), ioi=[];
    for(let i=1;i<st.length;i++) if(st[i]-st[i-1]>0.06) ioi.push(st[i]-st[i-1]);
    if(!ioi.length) return 0.18;
    const min=Math.min(...ioi), small=ioi.filter(x=>x<min*1.5);
    let u=small.reduce((a,b)=>a+b,0)/small.length; while(u>0.4) u/=2; while(u<0.09) u*=2;
    return u;
  }
  function begin(){
    if(!running||!ctx){ say('liga o Resona primeiro (botão ligar)',true); return; }
    if(R.input==='midi') initMidi();
    sr=ctx.sampleRate; hist=null; histN=0; held.clear();
    take={t0:ctx.currentTime,notes:[],cur:null,prevRms:0,silent:0};
    chainLeft=0; state='listening'; showStatus();
  }
  function finish(){
    const t=ctx.currentTime;
    if(take.cur) endNote(t);
    held.forEach(h=>{ h.dur=Math.max(0.05,t-h.start); take.notes.push(h); }); held.clear();
    const notes=take.notes.slice().sort((a,b)=>a.start-b.start); take=null; lastRaw=notes;
    if(notes.length<2){ state='idle'; showStatus(); say('não ouvi notas suficientes (precisa de 2 ou mais)',true); return; }
    const u=unitSec(notes);
    const phrase=S.analyze(notes.map(n=>({note:n.note,start:n.start/u,dur:n.dur/u,vel:n.vel})),{grid:1,root:P.root,scale:SCALES[P.scale]});
    phrase.unit=u; lastPhrase=phrase; chainLeft=R.chain;
    answer(phrase,P.tempo?barLine(ctx.currentTime,1):ctx.currentTime+0.15);
  }
  function answer(phrase,when){
    const res=S.respond(phrase,{mode:R.mode,seed:seed++,length:R.length});
    if(!res){ state='idle'; showStatus(); return; }
    ensureBus(); loadSavedSample();
    const breezy=R.contour==='brisa';
    if(breezy){
      // a breeze: half the distance from the tonic, so the line rises and falls gently
      const ax=res.events.length?res.events[res.events.length-1].step:0;
      for(const e of res.events){ e.step=Math.round(ax+(e.step-ax)*0.5); e.note=S.toMidi(e.step,phrase.scale,phrase.rootNote); }
      res.log.push('contorno estreito');
    }
    const u=phrase.unit*(breezy?1.5:1);                                 // and slower than the call
    const useSample=R.voice==='amostra'&&sample;
    if(R.voice==='amostra'&&!sample) say('ainda não há amostra: segura Ctrl e toca uma nota · respondo com o som do Resona');
    if(useSample) samplePlay(res.events,when,u,breezy);
    else if(R.voice==='resona'||R.voice==='amostra') breeze(res.events,when,u);
    else for(const e of res.events){
      const midi=e.note+12*R.octave;
      voice(midi,when+e.start*u,Math.max(0.08,e.dur*u*(breezy?1.1:0.92)),(e.vel||100)/127);
    }
    const len=res.events.reduce((s,e)=>Math.max(s,e.start+e.dur),0)*u;
    playingUntil=when+len; state='answering';
    lastAnswer={mode:res.mode,log:res.log,notes:res.events.map(e=>e.note+12*R.octave),when,len};
    showStatus();
    if(typeof pushEvent==='function') pushEvent({t:'chord'});
    clearTimeout(answer.t);
    answer.t=setTimeout(()=>{
      chainLeft--;
      if(chainLeft>0&&state==='answering'){
        // the answer becomes the next call: a chain of answers
        const next={...phrase,steps:res.events.map(e=>e.step),durs:res.events.map(e=>e.dur),vel:res.events.map(e=>e.vel||100)};
        next.total=next.durs.reduce((a,b)=>a+b,0);
        answer(next,playingUntil+0.05);
      } else if(state==='answering'){ state='idle'; showStatus(); }
    },Math.max(0,(playingUntil-ctx.currentTime)*1000-40));
  }
  let lastAnswer=null, lastRaw=null;
  function toggle(){
    if(!R.on) return false;
    if(state==='listening') finish();
    else { if(state==='answering'){ clearTimeout(answer.t); } begin(); }
    return true;
  }

  /* ---------- the answer's voice: its own bus into the effects, before the reverb ---------- */
  function ensureBus(){
    if(respBus&&respBus.context===ctx) { respBus.gain.setTargetAtTime(R.vol*1.4,ctx.currentTime,0.05); return; }
    respBus=ctx.createGain(); respBus.gain.value=R.vol*1.4; respBus.connect(wetPre);
  }
  /* ---------- a sampled note: hold Ctrl, play one note, let go ---------- */
  let sample=null, sampling=null, ctrlTimer=0;
  const SAMPLE_CFG={lo:38,hi:1200,win:4096,dec:2,clar:0.7};
  function sampleDown(){
    if(!running||!ctx){ say('liga o Resona primeiro (botão ligar)',true); return; }
    sr=ctx.sampleRate; sampling={on:true,chunks:[]}; showStatus();
  }
  function sampleCancel(){ if(sampling){ sampling=null; showStatus(); } }
  function sampleUp(){
    if(!sampling||!sampling.on) return;
    const chunks=sampling.chunks; sampling=null;
    let n=0; for(const c of chunks) n+=c.length;
    const x=new Float32Array(n); let o=0; for(const c of chunks){ x.set(c,o); o+=c.length; }
    // trim the silence around the note
    const F=256, fr=Math.floor(n/F), rms=new Float32Array(fr); let peak=0;
    for(let i=0;i<fr;i++){ let a=0; for(let k=0;k<F;k++){ const v=x[i*F+k]; a+=v*v; } rms[i]=Math.sqrt(a/F); peak=Math.max(peak,rms[i]); }
    const th=Math.max(0.006,peak*0.08); let a=0,b=fr-1;
    while(a<fr&&rms[a]<th) a++; while(b>a&&rms[b]<th) b--;
    const start=Math.max(0,(a-2)*F), end=Math.min(n,(b+4)*F);
    if(peak<0.004||end-start<sr*0.08){ showStatus(); say('a amostra ficou vazia ou curta demais: segura Ctrl enquanto tocas a nota',true); return; }
    const y=x.slice(start,end);
    // its pitch: median of the clear frames in the first two thirds
    const fs=[]; for(let i=0;i+SAMPLE_CFG.win<=y.length*0.67;i+=1024){ const r=detect(y.subarray(i,i+SAMPLE_CFG.win),SAMPLE_CFG); if(r.f0>0&&r.clarity>=SAMPLE_CFG.clar) fs.push(r.f0); }
    const pitched=fs.length>=2, base=pitched?69+12*Math.log2(median(fs)/440):48+P.root;
    let pk=0; for(const v of y) pk=Math.max(pk,Math.abs(v));
    const g=0.9/(pk||1), fi=Math.floor(sr*0.004), fo=Math.floor(sr*0.03);
    for(let i=0;i<y.length;i++){ let e=g; if(i<fi) e*=i/fi; if(i>y.length-fo) e*=(y.length-i)/fo; y[i]*=e; }
    setSample(y,sr,base,pitched,true);
    if(R.voice!=='amostra'){ R.voice='amostra'; saveR(); const v=$('respVoice'); if(v) v.value='amostra'; }
    showStatus();
    say(`amostra gravada · ${(y.length/sr).toFixed(2)} s · ${pitched?nn(Math.round(base)):'sem altura definida (tocada na tónica)'} · a resposta passa a usá-la`);
  }
  function setSample(data,rate,base,pitched,persist){
    const buf=ctx.createBuffer(1,data.length,rate); buf.copyToChannel(data,0);
    sample={buf,base,pitched};
    if(persist){ try{                                      // kept for next time, as 16-bit
      const i16=new Int16Array(data.length); for(let i=0;i<data.length;i++) i16[i]=Math.max(-32767,Math.min(32767,Math.round(data[i]*32767)));
      let bin=''; const u8=new Uint8Array(i16.buffer); for(let i=0;i<u8.length;i+=8192) bin+=String.fromCharCode.apply(null,u8.subarray(i,i+8192));
      localStorage.setItem('resona.respSample',JSON.stringify({rate,base,pitched,pcm:btoa(bin)}));
    }catch(e){} }
    syncSampleInfo();
  }
  function loadSavedSample(){
    if(sample||!ctx) return;
    try{ const j=JSON.parse(localStorage.getItem('resona.respSample')||'null'); if(!j) return;
      const bin=atob(j.pcm), u8=new Uint8Array(bin.length); for(let i=0;i<bin.length;i++) u8[i]=bin.charCodeAt(i);
      const i16=new Int16Array(u8.buffer), f=new Float32Array(i16.length); for(let i=0;i<f.length;i++) f[i]=i16[i]/32767;
      setSample(f,j.rate,j.base,j.pitched,false);
    }catch(e){}
  }
  function clearSample(){ sample=null; try{ localStorage.removeItem('resona.respSample'); }catch(e){} if(R.voice==='amostra'){ R.voice='resona'; saveR(); const v=$('respVoice'); if(v) v.value='resona'; } syncSampleInfo(); say('amostra apagada'); }
  function syncSampleInfo(){
    const el=$('respSampleInfo'); if(!el) return;
    let m=sample?{dur:sample.buf.duration,base:sample.base,pitched:sample.pitched}:null;
    if(!m) try{ const j=JSON.parse(localStorage.getItem('resona.respSample')||'null'); if(j) m={dur:atob(j.pcm).length/2/j.rate,base:j.base,pitched:j.pitched}; }catch(e){}
    el.textContent=m?`amostra: ${m.dur.toFixed(2)} s · ${m.pitched?nn(Math.round(m.base)):'sem altura'}`:'sem amostra · segura Ctrl e toca uma nota';
    const c=$('respSampleClear'); if(c) c.hidden=!m;
  }
  // the answer's notes played with the sample, re-pitched; long notes loop its middle
  function samplePlay(events,when,u,breezy){
    const dest=(typeof gA!=='undefined'&&gA)?gA:respBus, b=sample.buf, peak=1.5*R.vol;
    for(const e of events){
      const t=when+e.start*u, d=Math.max(0.08,e.dur*u), midi=e.note+12*R.octave;
      const src=ctx.createBufferSource(), g=ctx.createGain();
      src.buffer=b; src.playbackRate.value=Math.pow(2,(midi-sample.base)/12);
      const heard=b.duration/src.playbackRate.value;
      if(d>heard*0.85&&b.duration>0.25){ src.loop=true; src.loopStart=b.duration*0.35; src.loopEnd=b.duration*0.8; }
      const v=peak*(0.6+0.4*(e.vel||100)/127), atk=breezy?Math.min(0.3,d*0.4):0.004, rel=breezy?0.35:0.06;
      g.gain.setValueAtTime(0.0001,t); g.gain.linearRampToValueAtTime(v,t+atk); g.gain.setTargetAtTime(0.0001,t+d,rel);
      src.connect(g); g.connect(dest);
      src.start(t); src.stop(t+d+rel*6);
      src.onended=()=>{ try{src.disconnect();g.disconnect();}catch(err){} };
    }
  }

  /* the Resona's own sound: one drone voice like the pad, gliding from note to note,
     sent into engine A's path so it goes through the character, chorus, echo and reverb */
  function breeze(events,when,u){
    if(!events.length) return;
    const dest=(typeof gA!=='undefined'&&gA)?gA:respBus;
    const g=ctx.createGain(), lp=ctx.createBiquadFilter(), oscs=[];
    lp.type='lowpass'; lp.Q.value=0.8; lp.connect(g); g.connect(dest);
    const lfo=ctx.createOscillator(), lfg=ctx.createGain(); lfo.frequency.value=0.13; lfg.gain.value=160; lfo.connect(lfg); lfg.connect(lp.frequency); oscs.push(lfo);
    for(const [type,det,lvl,mul] of [['sawtooth',-8,0.3,1],['sawtooth',8,0.3,1],['sine',0,0.45,0.5]]){
      const o=ctx.createOscillator(), og=ctx.createGain(); o.type=type; o.detune.value=det; o.f=mul; og.gain.value=lvl; o.connect(og); og.connect(lp); oscs.push(o);
    }
    const peak=0.95*R.vol, end=when+events.reduce((s,e)=>Math.max(s,e.start+e.dur),0)*u;
    g.gain.setValueAtTime(0.0001,when); g.gain.linearRampToValueAtTime(peak*0.6,when+Math.min(0.8,(end-when)*0.3));
    events.forEach((e,i)=>{
      const t=when+e.start*u, f=mtof(e.note+12*R.octave), d=e.dur*u, glide=Math.min(0.4,Math.max(0.08,d*0.35));
      for(const o of oscs.slice(1)){ if(i===0) o.frequency.setValueAtTime(f*o.f,t); else o.frequency.setTargetAtTime(f*o.f,t,glide); }
      if(i===0) lp.frequency.setValueAtTime(Math.min(2400,f*2.2),t); else lp.frequency.setTargetAtTime(Math.min(2400,f*2.2),t,glide*1.5);
      // each note swells a little instead of striking
      g.gain.setTargetAtTime(peak*(0.55+0.45*(e.vel||100)/127),t,Math.max(0.12,d*0.3));
    });
    g.gain.setTargetAtTime(0.0001,end,0.9);
    oscs.forEach(o=>{ o.start(when); o.stop(end+5); });
    oscs[0].onended=()=>{ [...oscs,lp,lfg,g].forEach(x=>{try{x.disconnect();}catch(e){}}); };
  }
  function voice(midi,when,dur,vel){
    const f=mtof(midi), g=ctx.createGain(), out=[g];
    g.connect(respBus);
    if(R.voice==='gotas'){
      const o=ctx.createOscillator(); o.type='sine'; o.frequency.value=f; o.connect(g); out.push(o);
      g.gain.setValueAtTime(0.0001,when); g.gain.exponentialRampToValueAtTime(0.5*vel,when+0.006); g.gain.exponentialRampToValueAtTime(0.0005,when+Math.max(0.3,dur*1.6));
      o.start(when); o.stop(when+Math.max(0.3,dur*1.6)+0.05); o.onended=()=>out.forEach(x=>{try{x.disconnect();}catch(e){}});
      return;
    }
    const soft=R.voice==='sopro';
    const o1=ctx.createOscillator(), o2=ctx.createOscillator(), lp=ctx.createBiquadFilter();
    o1.type=soft?'triangle':'sawtooth'; o2.type='triangle'; o1.frequency.value=f; o2.frequency.value=f; o2.detune.value=6;
    lp.type='lowpass'; lp.Q.value=soft?0.7:2;
    lp.frequency.setValueAtTime(Math.min(14000,f*(soft?3:8)),when); lp.frequency.exponentialRampToValueAtTime(Math.max(200,f*1.5),when+dur+0.2);
    const atk=soft?0.06:0.006;
    g.gain.setValueAtTime(0.0001,when); g.gain.exponentialRampToValueAtTime(0.3*vel,when+atk);
    g.gain.setTargetAtTime(0.0001,when+dur,soft?0.12:0.06);
    o1.connect(lp); o2.connect(lp); lp.connect(g); out.push(o1,o2,lp);
    o1.start(when); o2.start(when); o1.stop(when+dur+0.8); o2.stop(when+dur+0.8);
    o1.onended=()=>out.forEach(x=>{try{x.disconnect();}catch(e){}});
  }

  /* ---------- on-screen status ---------- */
  const pill=document.createElement('div'); pill.id='respPill';
  const css=document.createElement('style');
  css.textContent=`#respPill{position:fixed;left:50%;top:calc(env(safe-area-inset-top) + 64px);transform:translateX(-50%);z-index:6;font:500 11px var(--mono);letter-spacing:1px;
    padding:8px 14px;border-radius:999px;border:1px solid var(--line);background:rgba(6,12,14,.85);color:var(--txt-dim);pointer-events:none;transition:opacity .3s;text-align:center;max-width:90vw}
    #respPill[hidden]{display:none} #respPill.listen{border-color:var(--red,#f66);color:var(--txt)} #respPill.answer{border-color:var(--cyan);color:var(--cyan)}
    #respPill .dot{display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--red,#f66);margin-right:8px;animation:respblink 1s infinite}
    @keyframes respblink{50%{opacity:.2}} body.projector #respPill{display:none}`;
  document.head.appendChild(css); document.body.appendChild(pill);
  const PT=[[/^inversion$/,'inversão'],[/^retrograde in pitch and time$/,'retrógrado'],[/^retrograde inversion$/,'retrógrado invertido'],
    [/^rhythm rotated (-?\d+)$/,'ritmo rodado $1'],[/^rhythm rotated$/,'ritmo rodado'],[/^intervals × (.+)$/,'intervalos × $1'],[/^ends on the tonic$/,'acaba na tónica'],
    [/^rhythm r\((.+)\)$/,'ritmo r($1)'],[/^contorno estreito$/,'brisa'],[/^original pitches$/,'alturas originais'],[/^pitch rotated (-?\d+), rhythm rotated (-?\d+)$/,'alturas rodadas $1, ritmo $2']];
  const pt=s=>{ for(const [re,r] of PT) if(re.test(s)) return s.replace(re,r); return s; };
  const NN=['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'], nn=m=>NN[((m%12)+12)%12]+(Math.floor(m/12)-1);
  function showStatus(){
    pill.hidden=!R.on; pill.className='';
    if(!R.on) return;
    if(sampling&&sampling.on){
      pill.classList.add('listen');
      pill.innerHTML='<span class="dot"></span>a gravar amostra · toca uma nota e larga o Ctrl';
    } else if(state==='listening'){
      pill.classList.add('listen');
      const k=take?take.notes.length:0;
      pill.innerHTML=`<span class="dot"></span>a ouvir · ${INPUTS[R.input].label} · ${k} nota${k===1?'':'s'} — AltGr responde`;
    } else if(state==='answering'&&lastAnswer){
      pill.classList.add('answer');
      pill.textContent=`resposta · ${lastAnswer.log.map(pt).join(' · ')} · ${lastAnswer.notes.map(nn).join(' ')}`;
    } else pill.textContent='pergunta e resposta · AltGr começa a ouvir';
  }

  /* ---------- settings ---------- */
  function buildSettings(){
    const sheet=$('sheet'); if(!sheet) return;
    const anchor=[...sheet.querySelectorAll('.sub-h')].find(h=>/snapshots/i.test(h.textContent));
    const wrap=document.createElement('div');
    wrap.innerHTML=`<div class="sub-h">pergunta e resposta · Schillinger</div>
      <div class="arprow"><button class="tog" id="respOn" title="AltGr passa a ouvir e responder (o pedal também)"></button>
        <label class="rng"><span>volume da resposta</span><input type="range" id="respVol" min="0" max="1.5" step="0.01"></label></div>
      <div class="fields">
        <label>ouvir<select id="respIn">${Object.entries(INPUTS).map(([k,v])=>`<option value="${k}">${v.label}</option>`).join('')}</select></label>
        <label>resposta<select id="respMode">${Object.entries(MODES).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select></label>
        <label>comprimento<select id="respLen"><option value="1">igual à frase</option><option value="2">o dobro</option><option value="0.5">metade</option></select></label>
        <label>respostas seguidas<select id="respChain"><option value="1">1</option><option value="2">2</option><option value="4">4</option><option value="8">8</option></select></label>
        <label>voz<select id="respVoice"><option value="resona">o som do Resona</option><option value="amostra">amostra (Ctrl)</option><option value="corda">corda</option><option value="sopro">sopro</option><option value="gotas">gotas</option></select></label>
        <label>movimento<select id="respContour"><option value="brisa">brisa</option><option value="frase">como foi tocado</option></select></label>
        <label>oitava<select id="respOct"><option value="-1">−1</option><option value="0">0</option><option value="1">+1</option><option value="2">+2</option></select></label>
      </div>
      <div class="arprow"><span class="help" id="respSampleInfo" style="margin:0;flex:1"></span><button class="tog" id="respSampleClear" hidden>apagar amostra</button></div>
      <div class="arprow"><button class="tog" id="respCtl" hidden title="o pedal monco-ctl (fx.monco.io) por USB: on/off = Ctrl, pedal = AltGr"></button></div>
      <p class="help" style="margin:0 0 6px"><b>Ctrl</b> (segurar) grava uma amostra: toca uma nota enquanto o seguras; a resposta passa a tocar as notas com esse som. <b>AltGr</b> começa a ouvir; <b>AltGr</b> outra vez para e o Resona responde na escala e tónica de cima (com tempo, na barra seguinte). Um pedal que envie AltGr (ESP32 como teclado Bluetooth, tecla Alt direita) ou CC64 por MIDI faz o mesmo; o pedal monco-ctl por USB faz os dois: on/off = Ctrl, pedal = AltGr.</p>`;
    if(anchor) sheet.insertBefore(wrap,anchor); else sheet.appendChild(wrap);
    const on=$('respOn');
    const sync=()=>{ on.textContent=R.on?'ligado':'desligado'; on.classList.toggle('on',R.on); on.setAttribute('aria-pressed',String(R.on));
      $('respIn').value=R.input; $('respMode').value=R.mode; $('respLen').value=String(R.length); $('respChain').value=String(R.chain);
      $('respVoice').value=R.voice; $('respContour').value=R.contour; $('respOct').value=String(R.octave); $('respVol').value=R.vol; };
    on.addEventListener('click',()=>{ R.on=!R.on; if(!R.on&&state==='listening'){ take=null; state='idle'; } saveR(); sync(); showStatus();
      if(R.on&&R.input==='midi') initMidi(); say(R.on?'pergunta e resposta ligado · AltGr começa a ouvir':'pergunta e resposta desligado'); });
    const bindSel=(id,key,num)=>$(id).addEventListener('change',e=>{ R[key]=num?+e.target.value:e.target.value; saveR(); if(key==='input'&&R.input==='midi') initMidi(); showStatus(); });
    bindSel('respIn','input'); bindSel('respMode','mode'); bindSel('respLen','length',true); bindSel('respChain','chain',true); bindSel('respVoice','voice'); bindSel('respContour','contour'); bindSel('respOct','octave',true);
    $('respVol').addEventListener('input',e=>{ R.vol=+e.target.value; saveR(); if(respBus&&ctx) respBus.gain.setTargetAtTime(R.vol*1.4,ctx.currentTime,0.05); });
    $('respSampleClear').addEventListener('click',clearSample);
    sync(); syncSampleInfo();
  }
  buildSettings(); showStatus();

  /* Ctrl held = sampling. On Windows AltGr also sends Ctrl first, and Ctrl+key are shortcuts:
     sampling only starts if Ctrl is still alone after a moment, and any other key cancels it. */
  const isCtrl=e=>e.code==='ControlLeft'||e.code==='ControlRight';
  // with the mode off, the two keys say so instead of doing nothing (settings are kept per web address)
  const hintOff=()=>say('pergunta e resposta está desligado neste endereço · liga-o no ⚙ (as definições guardam-se por site)',true);
  addEventListener('keydown',e=>{
    if((typeof IS_PROJ!=='undefined'&&IS_PROJ)||/^(SELECT|INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
    if(!R.on){
      if((e.code==='AltRight'||e.key==='AltGraph')&&!e.repeat){ if(ctrlTimer){ clearTimeout(ctrlTimer); ctrlTimer=0; } hintOff(); }
      else if(isCtrl(e)&&!e.repeat&&!ctrlTimer) ctrlTimer=setTimeout(()=>{ ctrlTimer=0; hintOff(); },400);
      else if(ctrlTimer){ clearTimeout(ctrlTimer); ctrlTimer=0; }
      return;
    }
    if(isCtrl(e)){ if(e.repeat||sampling||ctrlTimer) return;
      if(e.getModifierState&&e.getModifierState('AltGraph')) return;
      ctrlTimer=setTimeout(()=>{ ctrlTimer=0; loadSavedSample(); sampleDown(); },120); return; }
    if(ctrlTimer){ clearTimeout(ctrlTimer); ctrlTimer=0; }
    if(sampling) sampleCancel();
  },true);
  addEventListener('keyup',e=>{ if(!isCtrl(e)) return; if(ctrlTimer){ clearTimeout(ctrlTimer); ctrlTimer=0; } if(sampling) sampleUp(); },true);
  addEventListener('blur',()=>{ if(ctrlTimer){ clearTimeout(ctrlTimer); ctrlTimer=0; } sampleCancel(); });
  if(R.on&&R.input==='midi') initMidi();

  /* ---------- monco-ctl footswitch (an ESP32 on USB, fx.monco.io) ----------
     Its on/off switch acts as Ctrl (held = sampling), the pedal switch as AltGr (listen / answer).
     A board already allowed once is opened by itself, also when it is plugged in later; the
     ⚙ button asks for it the first time. Its LED is lit while Resona samples or listens. */
  const CTL_USB=0x303A;                                   // Espressif's USB vendor id
  let ctlPort=null, ctlWriter=null, ctlLed=-1, ctlPing=0;
  const ctlSend=s=>{ if(ctlWriter) ctlWriter.write(new TextEncoder().encode(s+'\n')).catch(()=>{}); };
  const ctlIsOurs=p=>{ const i=p.getInfo?p.getInfo():{}; return i.usbVendorId===CTL_USB; };
  function ctlLedSync(){
    const lit=(sampling&&sampling.on)||state==='listening'?1:0;
    if(lit!==ctlLed){ ctlLed=lit; ctlSend('on 0 '+lit); }
  }
  function ctlLine(l){
    if(typeof IS_PROJ!=='undefined'&&IS_PROJ) return;
    if(l==='hello'){ ctlSend('chain 0\nsel 0\non 0 '+Math.max(0,ctlLed)+'\nbypass 0\nend'); return; }
    if(l==='sw on 1'){ if(!R.on){ hintOff(); return; } if(!sampling){ loadSavedSample(); sampleDown(); } }
    else if(l==='sw on 0') sampleUp();
    else if(l==='sw nav 1'){ if(!toggle()) hintOff(); }
    else return;
    ctlLedSync();
  }
  async function ctlOpen(port){
    if(ctlPort) return;
    try{
      await port.open({baudRate:115200});
      await port.setSignals({dataTerminalReady:false,requestToSend:false}).catch(()=>{});   // high DTR/RTS reset the board
    }catch(e){ return; }                                  // busy: the Pedalboard in a DAW has it
    ctlPort=port; ctlWriter=port.writable.getWriter(); ctlLed=-1;
    ctlSend('hello'); ctlLine('hello'); ctlLedSync();
    ctlPing=setInterval(()=>{ ctlSend('ping'); ctlLedSync(); },1000);   // the board drops the link after 3 s of silence
    syncCtl(); say('pedal monco-ctl ligado · on/off = Ctrl, pedal = AltGr');
    const dec=new TextDecoder(); let buf='';
    // a framing or break error (the board resetting as the port opens) ends one reader, not the port:
    // port.readable comes back, so keep reading until the port is really gone or closed
    while(ctlPort===port&&port.readable){
      const rd=port.readable.getReader(); ctlOpen.reader=rd;
      try{
        for(;;){
          const {value,done}=await rd.read(); if(done) break;
          buf+=dec.decode(value,{stream:true});
          let i; while((i=buf.indexOf('\n'))>=0){ const l=buf.slice(0,i).replace(/\r$/,''); buf=buf.slice(i+1); ctlLine(l); }
          if(buf.length>4096) buf='';
        }
      }catch(e){ buf=''; }
      finally{ try{ rd.releaseLock(); }catch(e){} }
      if(ctlPort!==port) break;
      await new Promise(r=>setTimeout(r,100));
    }
    if(ctlPort===port) ctlClose();
  }
  async function ctlClose(){
    clearInterval(ctlPing); ctlPing=0;
    const p=ctlPort; ctlPort=null;
    try{ if(ctlOpen.reader) await ctlOpen.reader.cancel(); }catch(e){}
    try{ if(ctlWriter) ctlWriter.releaseLock(); }catch(e){}
    ctlWriter=null; ctlOpen.reader=null;
    try{ if(p) await p.close(); }catch(e){}
    syncCtl();
  }
  function syncCtl(){
    const b=$('respCtl'); if(!b) return;
    b.textContent=ctlPort?'pedal monco-ctl ligado':'ligar pedal monco-ctl (USB)';
    b.classList.toggle('on',!!ctlPort); b.setAttribute('aria-pressed',String(!!ctlPort));
  }
  if(navigator.serial&&!(typeof IS_PROJ!=='undefined'&&IS_PROJ)){
    const auto=()=>navigator.serial.getPorts().then(ps=>{ const p=ps.find(ctlIsOurs); if(p) ctlOpen(p); }).catch(()=>{});
    auto();
    navigator.serial.addEventListener('connect',auto);
    const b=$('respCtl');
    if(b){ b.hidden=false; syncCtl();
      b.addEventListener('click',async()=>{
        if(ctlPort){ ctlClose(); return; }
        try{ const p=await navigator.serial.requestPort({filters:[{usbVendorId:CTL_USB}]}); await ctlOpen(p);
          if(!ctlPort) say('não consegui abrir o pedal · fecha o DAW ou outra app que o esteja a usar',true); }catch(e){}
      }); }
  }

  window.Resposta={block,toggle,active:()=>R.on,get state(){return state;},
    // for tests: feed notes as if played
    _feed(notes){ if(state!=='listening') begin(); if(take) take.notes.push(...notes); },
    _finish:()=>finish(), get sample(){ return sample; }, get lastPhrase(){ return lastPhrase; }, get lastRaw(){ return lastRaw; }};
})();
