const pois=(k,l)=>{let p=Math.exp(-l);for(let i=1;i<=k;i++)p*=l/i;return p;};
function mat(lh,la,rho,N=10){const M=[];for(let i=0;i<=N;i++){M[i]=[];for(let j=0;j<=N;j++){let t=1;
if(i==0&&j==0)t=1-lh*la*rho;else if(i==0&&j==1)t=1+lh*rho;else if(i==1&&j==0)t=1+la*rho;else if(i==1&&j==1)t=1-rho;
M[i][j]=t*pois(i,lh)*pois(j,la);}}return M;}
function mk(M){const N=M.length-1;let s=0,h=0,d=0,a=0,o25=0,btts=0,hm1=0;const diff={};const tot={};
for(let i=0;i<=N;i++)for(let j=0;j<=N;j++){const p=M[i][j];s+=p;if(i>j)h+=p;else if(i==j)d+=p;else a+=p;if(i+j>2)o25+=p;if(i>0&&j>0)btts+=p;diff[i-j]=(diff[i-j]||0)+p;tot[i+j]=(tot[i+j]||0)+p;}
return {s,h,d,a,o25,btts,diff,tot,M};}
for(const rho of [0,-0.1]){const r=mk(mat(1.6,1.1,rho));
console.log(`rho=${rho} sum=${r.s.toFixed(6)} H=${r.h.toFixed(4)} D=${r.d.toFixed(4)} A=${r.a.toFixed(4)} O2.5=${r.o25.toFixed(4)} U2.5=${(r.s-r.o25).toFixed(4)} BTTS=${r.btts.toFixed(4)}`);
console.log(' 0-0',r.M[0][0].toFixed(4),'1-0',r.M[1][0].toFixed(4),'0-1',r.M[0][1].toFixed(4),'1-1',r.M[1][1].toFixed(4),'2-1',r.M[2][1].toFixed(4));
// renormalised
const S=r.s;console.log(' renorm H',(r.h/S).toFixed(4),'D',(r.d/S).toFixed(4),'A',(r.a/S).toFixed(4));
// DNB home
console.log(' DNB home',(r.h/(r.h+r.a)).toFixed(4),'1X',(r.h+r.d).toFixed(4),'X2',(r.d+r.a).toFixed(4),'12',(r.h+r.a).toFixed(4));
// totals: O2.0 win/push, O2.25, O3
const T=k=>r.tot[k]||0;let gt2=0,eq2=T(2);for(const k in r.tot)if(+k>2)gt2+=r.tot[k];
console.log(' O2.0: win',gt2.toFixed(4),'push',eq2.toFixed(4),'lose',(S-gt2-eq2).toFixed(4));
// AH home -0.5, -1, -0.75, -0.25
const D=k=>r.diff[k]||0;let gt0=0,gt1=0;for(const k in r.diff){if(+k>0)gt0+=r.diff[k];if(+k>1)gt1+=r.diff[k];}
console.log(' AH -1: win',gt1.toFixed(4),'push',D(1).toFixed(4),'lose',(S-gt1-D(1)).toFixed(4));
console.log(' AH -0.25 halves: -0 (win',gt0.toFixed(4),'push',D(0).toFixed(4),') -0.5 (win',gt0.toFixed(4),')');
// fair odds equation AH -0.75 : half at -0.5 and half at -1. Expected return at decimal odds o: 0.5*(gt0*o) + 0.5*(gt1*o + D(1)*1). Fair o: 0.5*gt0*o+0.5*gt1*o+0.5*D(1) = 1
const oF=(1-0.5*D(1))/(0.5*gt0+0.5*gt1);console.log(' AH -0.75 fair odds',oF.toFixed(4));
const o0=(1-D(0))/gt0;console.log(' AH 0 fair odds',o0.toFixed(4));
const o025=(1-0.5*D(0))/gt0;console.log(' AH -0.25 fair odds',o025.toFixed(4));
// team totals home over 1.5
let ho=0;for(let i=2;i<=10;i++)ho+=pois(i,1.6);console.log(' home O1.5 (indep marginal)',ho.toFixed(4));
let hoM=0;for(let i=2;i<=10;i++)for(let j=0;j<=10;j++)hoM+=r.M[i][j];console.log(' home O1.5 from matrix',hoM.toFixed(4));
console.log(' top CS', Object.entries(r.M.flatMap((row,i)=>row.map((p,j)=>[`${i}-${j}`,p]))).map(e=>e[1]).sort((a,b)=>b[1]-a[1]).slice(0,5).map(e=>e[0]+':'+e[1].toFixed(4)).join(' '));
}
