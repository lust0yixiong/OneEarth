type Fraction = readonly [numerator: bigint, denominator: bigint];
const zero: Fraction = [0n, 1n];
const one: Fraction = [1n, 1n];

function fraction(numerator: bigint, denominator: bigint): Fraction {
 if(numerator===0n)return zero;
 if(denominator<0n){numerator=-numerator;denominator=-denominator;}
 let a=numerator<0n?-numerator:numerator, b=denominator;
 while(b!==0n){const remainder=a%b; a=b; b=remainder;}
 return [numerator/a,denominator/a];
}
const add=(a:Fraction,b:Fraction)=>fraction(a[0]*b[1]+b[0]*a[1],a[1]*b[1]);
const times=(a:Fraction,b:Fraction)=>fraction(a[0]*b[0],a[1]*b[1]);
const negate=([a,b]:Fraction)=>fraction(-a,b);
const divide=(a:Fraction,b:Fraction)=>fraction(a[0]*b[1],a[1]*b[0]);
const nonzero=(a:Fraction)=>a[0]!==0n;
const show=([a,b]:Fraction)=>b===1n?String(a):a+"/"+b;
const dot=(a:Fraction[],b:Fraction[])=>a.reduce((sum,value,column)=>add(sum,times(value,b[column])),zero);

function boundedDecimal(input:unknown):Fraction {
 if(typeof input!=="number"||!Number.isFinite(input)||Math.abs(input)>1_000_000)throw Error("bounded-decimal-required");
 const str=String(input);
 if(!/^-?\d+(?:\.\d{1,6})?$/u.test(str))throw Error("bounded-decimal-required");
 return fraction(BigInt(str.replace(".","")),10n**BigInt(str.split(".")[1]?.length??0));
}
function vector(input:unknown,size:number):Fraction[] {
 if(!Array.isArray(input)||input.length!==size)throw Error("inconsistent-linear-dimensions");
 return input.map(boundedDecimal);
}

/** Computes identifiability under the supplied exact linear equalities only. */
export function identifyLinearTarget(coefficients:unknown, observed:unknown, target:unknown) {
 if(!Array.isArray(target)||target.length<1||target.length>6||
    !Array.isArray(coefficients)||coefficients.length<1||coefficients.length>10)
  throw Error("unsupported-linear-dimensions");
 const size=target.length, values=vector(observed,coefficients.length);
 const targetVector=vector(target,size);
 if(!targetVector.some(nonzero))throw Error("nonzero-target-required");
 const rows=coefficients.map((row,index)=>[...vector(row,size),values[index]]);
 const pivots:number[]=[];
 // Reduced row echelon form gives both a particular solution and a nullspace basis.
 for(let column=0;column<size;column++){
  const selected=rows.findIndex((row,index)=>index>=pivots.length&&nonzero(row[column]));
  if(selected<0)continue;
  const index=pivots.length;
  [rows[index],rows[selected]]=[rows[selected],rows[index]];
  const pivot=rows[index][column];
  const normalized=rows[index].map(entry=>divide(entry,pivot));
  rows[index]=normalized;
  for(let other=0;other<rows.length;other++){
   const factor=rows[other][column];
   if(other!==index&&nonzero(factor))
    rows[other]=rows[other].map((entry,cell)=>add(entry,negate(times(factor,normalized[cell]))));
  }
  pivots.push(column);
 }
 const rank=pivots.length;
 if(rows.slice(rank).some(row=>nonzero(row[size])))return {status:"inconsistent" as const,rank};
 const solution=Array<Fraction>(size).fill(zero);
 pivots.forEach((column,index)=>{solution[column]=rows[index][size];});
 const value=dot(targetVector,solution);
 for(let free=0;free<size;free++){
  if(pivots.includes(free))continue;
  const variation=Array<Fraction>(size).fill(zero);
  variation[free]=one;
  pivots.forEach((column,index)=>{variation[column]=negate(rows[index][free]);});
  const difference=dot(targetVector,variation);
  if(nonzero(difference)){
   const alternative=solution.map((entry,column)=>add(entry,variation[column]));
   return {status:"underdetermined" as const,rank,oneSolution:solution.map(show),
    alternateSolution:alternative.map(show),targetValues:[show(value),show(add(value,difference))]};
  }
 }
 return {status:"identified" as const,rank,value:show(value),oneSolution:solution.map(show)};
}
