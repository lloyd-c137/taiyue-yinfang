// Node.js >= 18; run from any directory. No dependencies.
// A separate attendance-only Monte Carlo model with the same marginal attendance assumptions,
// not a byte-for-byte port of the original Python's joint interest/mall/attendance RNG sequence.
// Trial intervals for 2-class baseline scenarios are student bootstrap diagnostics ONLY.
// Time-varying shock sensitivity compares point errors, not valid cluster-level inference.
const fs = require("node:fs");
const path = require("node:path");
function simulate() {
  // Deterministic 32-bit PRNG; independent streams for each scenario.
  function rng(seed) {
    let s=seed>>>0;
    return () => {s=(s+0x6D2B79F5)>>>0;let t=s;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return ((t^(t>>>14))>>>0)/4294967296;};
  }
  function normal(r){return Math.sqrt(-2*Math.log(Math.max(r(),1e-12)))*Math.cos(2*Math.PI*r());}
  function gamma(a,r){const d=a-1/3,c=1/Math.sqrt(9*d);for(;;){let x=normal(r),v=1+c*x;if(v<=0)continue;v=v*v*v;let u=r();if(u<1-.0331*x**4||Math.log(u)<.5*x*x+d*(1-v+Math.log(v)))return d*v;}}
  function beta(r){let x=gamma(7.5,r),y=gamma(2.5,r);return x/(x+y);}
  const mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
  const clip=x=>Math.max(.05,Math.min(.98,x));
  const quant=(a,p)=>{let s=a.slice().sort((x,y)=>x-y),i=(s.length-1)*p,k=Math.floor(i);return s[k]+(s[Math.min(k+1,s.length-1)]-s[k])*(i-k);};
  function trial(r,rb,classes,effect,shockSD,boot){
    const a=[],b=[],truth=[],classChanges=[[],[]];
    for(let c=0;c<classes;c++){
      const g=c<classes/2?0:1, intercept=c%2===0?.02:-.02;
      // For the original 2-class design: A +.02, B -.02. Larger designs balance fixed offsets.
      const shock=shockSD===0?0:normal(r)*shockSD;
      const changes=[];
      for(let i=0;i<20;i++){
        let p=clip(beta(r)+intercept);
        let counter=clip(p+shock), post=clip(counter+(g===0?effect:0));
        if(g===0)truth.push(post-counter);
        let preCount=0,postCount=0;
        for(let j=0;j<8;j++)preCount+=r()<p?1:0;
        for(let j=0;j<4;j++)postCount+=r()<post?1:0;
        let delta=postCount/4-preCount/8;
        changes.push(delta);(g===0?a:b).push(delta);
      }
      classChanges[g].push(mean(changes));
    }
    const estimate=mean(classChanges[0])-mean(classChanges[1]), actual=mean(truth), error=estimate-actual;
    let lo=null,hi=null;
    if(boot){
      let v=[];
      for(let j=0;j<399;j++){
        let sa=0,sb=0;for(let i=0;i<a.length;i++){sa+=a[Math.floor(rb()*a.length)];sb+=b[Math.floor(rb()*b.length)];}
        v.push((sa-sb)/a.length);
      }
      lo=quant(v,.025);hi=quant(v,.975);
    }
    return {estimate,actual,error,lo,hi};
  }
  const configs=[
    {name:"base_null",classes:2,effect:0,shock:0,boot:true},
    {name:"base_6pp",classes:2,effect:.06,shock:0,boot:true},
    ...[2,4,8,16].map(classes=>({name:`shock_6pp_${classes}classes`,classes,effect:.06,shock:.05,boot:false}))
  ];
  const summaries=[], trials=[];
  for(let k=0;k<configs.length;k++){
    const c=configs[k], r=rng(20261208+k*1009), rb=rng(8092026+k*1009), a=[];
    for(let i=0;i<1000;i++){let t=trial(r,rb,c.classes,c.effect,c.shock,c.boot);a.push(t);trials.push({scenario:c.name,rep:i+1,...t});}
    const err=a.map(t=>t.error), est=a.map(t=>t.estimate);
    summaries.push({scenario:c.name,classes:c.classes,students:c.classes*20,poster_parameter_pp:c.effect*100,shock_sd_pp:c.shock*100,reps:a.length,bootstrap_reps:c.boot?399:0,mean_true_pp:100*mean(a.map(t=>t.actual)),mean_did_pp:100*mean(est),bias_pp:100*mean(err),rmse_pp:100*Math.sqrt(mean(err.map(x=>x*x))),p_abs_error_gt_10:mean(err.map(x=>Math.abs(x)>.1?1:0)),did_p025_pp:100*quant(est,.025),did_p975_pp:100*quant(est,.975),positive_interval_rate:c.boot?mean(a.map(t=>t.lo>0?1:0)):null,two_sided_rejection_rate:c.boot?mean(a.map(t=>t.lo>0||t.hi<0?1:0)):null,coverage:c.boot?mean(a.map(t=>t.lo<=t.actual&&t.hi>=t.actual?1:0)):null});
  }
  return {summaries,trials};
}
const result = simulate();
const fmt=x=>x===null?"":typeof x==="number"?x.toFixed(8):x;
function csvEncode(rows){const keys=Object.keys(rows[0]);return keys.join(",")+"\n"+rows.map(r=>keys.map(k=>fmt(r[k])).join(",")).join("\n")+"\n";}
fs.writeFileSync(path.join(__dirname,"monte_carlo_summary.csv"),csvEncode(result.summaries));
fs.writeFileSync(path.join(__dirname,"monte_carlo_trials.csv"),csvEncode(result.trials));
console.table(result.summaries);
