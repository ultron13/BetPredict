const odds=[1.80,3.60,4.50];
const pi=odds.map(o=>1/o); const B=pi.reduce((a,b)=>a+b,0); const n=odds.length;
const f=a=>a.map(x=>x.toFixed(5)).join(' / ');
console.log('raw',f(pi),'booksum',B.toFixed(5),'margin',(B-1).toFixed(5));
console.log('proportional',f(pi.map(p=>p/B)));
console.log('additive',f(pi.map(p=>p-(B-1)/n)));
// bisection helper
function solve(g,lo,hi){for(let i=0;i<200;i++){const m=(lo+hi)/2; if(g(lo)*g(m)<=0) hi=m; else lo=m;} return (lo+hi)/2;}
// Shin
const shinP=z=>pi.map(p=>(Math.sqrt(z*z+4*(1-z)*p*p/B)-z)/(2*(1-z)));
const z=solve(z=>shinP(z).reduce((a,b)=>a+b,0)-1,0,0.4);
console.log('shin z',z.toFixed(6),f(shinP(z)));
// power p_i = pi^k
const k=solve(k=>pi.reduce((a,p)=>a+p**k,0)-1,1,3);
console.log('power k',k.toFixed(6),f(pi.map(p=>p**k)));
// odds ratio: pi = c*p/(1-p+c*p) -> p = pi/(c - c*pi + pi)... solve: p_i/(1-p_i)*c = pi/(1-pi)
const orP=c=>pi.map(p=>{const o=p/(1-p)/c; return o/(1+o);});
const c=solve(c=>orP(c).reduce((a,b)=>a+b,0)-1,1,5);
console.log('odds-ratio c',c.toFixed(6),f(orP(c)));
// logarithmic (= power method is "log" in some lit; penaltyblog 'logarithmic': p=pi^(1/k)?) compute logit-shift: logit(p)=logit(pi)-d? that's odds-ratio. 
// Balanced book / "differential margin weighting" (penaltyblog): p_i = (n - (B-1)*o_i... ) Joseph Buchdahl margin proportional to odds: p_i = (n*pi - (B-1))/n ... compute MPTO
const mpto=odds.map(o=>(n-(B-1)*o)/(n*o));
console.log('MPTO (margin prop. to odds)',f(mpto));
// fair odds
for (const [name,p] of [['prop',pi.map(p=>p/B)],['shin',shinP(z)],['power',pi.map(p=>p**k)],['or',orP(c)]]) console.log(name,'fair odds',p.map(x=>(1/x).toFixed(3)).join(' / '));
