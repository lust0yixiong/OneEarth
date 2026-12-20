// Data coverage weighting from the OneEarth L prototype. Input is deduplicated per cell.
globalThis.OneEarthCoverage=(()=>{
 const palette=Array.from({length:72},(_,n)=>{
 const ramp=[[216,237,236],[168,222,201],[95,192,162],[31,154,128],[8,115,118],[19,91,129],[13,51,136]];
 const f=n/71*6,j=Math.min(5,Math.floor(f));
 return 'rgb('+ramp[j].map((c,i)=>Math.round(c+(ramp[j+1][i]-c)*(f-j))).join(',')+')';
});

 function band(entries){
   let intensity=0;
   for(const {cells,regional} of entries){
     if(!Number.isInteger(cells)||cells<1)continue;
     intensity+=(regional ? 0.42 : 1)/Math.sqrt(cells);
   }
   return intensity>0?Math.min(71,Math.round(71*Math.log1p(intensity*1.8)/Math.log(26))):-1;
 }
 return Object.freeze({band,color:entries=>palette[band(entries)]??null});
})();
