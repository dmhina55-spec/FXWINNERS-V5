/* FXWINNERS V5: deterministic local sample candles for chart UI and replay testing. No network connections. */
(function () {
  const STEP = { '1': 60, '5': 300, '15': 900, '30': 1800, '60': 3600, '240': 14400, D: 86400, W: 604800 };
  const BASE = 1700000000000;
  function seedOf(s) { let h=2166136261; for (const c of s) h=Math.imul(h^c.charCodeAt(0),16777619); return h>>>0; }
  function bars(symbol, resolution, before) {
    const step=(STEP[resolution]||900)*1000, count=500;
    const end=before ? Math.floor((before-1)/step)*step : BASE+count*step;
    const start=end-(count-1)*step; let p=1.05+(seedOf(symbol)%900)/1000, out=[];
    for(let i=0;i<count;i++){
      const t=start+i*step, n=seedOf(symbol+':'+Math.floor(t/step));
      const drift=((n%2001)-1000)/100000, wave=Math.sin((i+(n%31))/13)*0.0015;
      const o=p, c=Math.max(0.0001,o+drift+wave), spread=0.0004+(n%70)/100000;
      out.push({timestamp:t,open:o,high:Math.max(o,c)+spread,low:Math.min(o,c)-spread,close:c,volume:100+(n%900)}); p=c;
    }
    return out;
  }
  window.FXWFeed={connect(onState){onState('Offline sample / replay');},async history(symbol,resolution,before){return {bars:bars(symbol,resolution,before),hasMore:false};},subscribe(){},unsubscribe(){}};
})();
