const pois=(k,l)=>Math.exp(-l)*l**k/[...Array(k).keys()].reduce((a,i)=>a*(i+1),1);
function probs(lh,la,rho=0){let H=0,D=0,A=0,U=0;for(let i=0;i<=10;i++)for(let j=0;j<=10;j++){let p=pois(i,lh)*pois(j,la);
 let t=1; if(i==0&&j==0)t=1-lh*la*rho; else if(i==0&&j==1)t=1+lh*rho; else if(i==1&&j==0)t=1+la*rho; else if(i==1&&j==1)t=1-rho; p*=t;
 if(i>j)H+=p;else if(i==j)D+=p;else A+=p; if(i+j<=2)U+=p;} return [H,D,A,1-U];}
// targets: power-method 1X2 + O/U 2.5 odds 1.90/1.95 proportional
const t1=[0.53744,0.25842,0.20415]; const ou=[1/1.90,1/1.95]; const s=ou[0]+ou[1]; const tOver=ou[0]/s;
console.log('target over',tOver.toFixed(4));
let best=[1e9];
for(let lh=0.5;lh<=3;lh+=0.005)for(let la=0.3;la<=2.5;la+=0.005){const p=probs(lh,la);
 const loss=(p[0]-t1[0])**2+(p[1]-t1[1])**2+(p[2]-t1[2])**2+(p[3]-tOver)**2; if(loss<best[0])best=[loss,lh,la,p];}
console.log('indep poisson lh,la',best[1].toFixed(3),best[2].toFixed(3),'fitted H/D/A/Over',best[3].map(x=>x.toFixed(4)).join(' '),'SSE',best[0].toExponential(2));
best=[1e9];
for(let lh=0.8;lh<=2.5;lh+=0.01)for(let la=0.4;la<=2;la+=0.01)for(let r=-0.2;r<=0.05;r+=0.01){const p=probs(lh,la,r);
 const loss=(p[0]-t1[0])**2+(p[1]-t1[1])**2+(p[2]-t1[2])**2+(p[3]-tOver)**2; if(loss<best[0])best=[loss,lh,la,p,r];}
console.log('DC lh,la,rho',best[1].toFixed(2),best[2].toFixed(2),best[4].toFixed(2),'fitted',best[3].map(x=>x.toFixed(4)).join(' '),'SSE',best[0].toExponential(2));
// RPS example
const rps=(p,o)=>{const a=[0,0,0];a[o]=1;let c1=p[0]-a[0],c2=p[0]+p[1]-a[0]-a[1];return (c1*c1+c2*c2)/2;};
console.log('RPS power probs if home win',rps(t1,0).toFixed(4),'draw',rps(t1,1).toFixed(4),'away',rps(t1,2).toFixed(4));
