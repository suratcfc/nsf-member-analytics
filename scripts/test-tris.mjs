import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
assert.doesNotMatch(html,/trisTotal|trisStatus/);
const nodes={};
const ctx=vm.createContext({document:{getElementById:id=>nodes[id]??={}}});
ctx.isNew=false;
vm.runInContext(html.match(/var thresholds = .*?;/)[0],ctx);
for(const name of ['nf','renderTris']){
  const i=html.indexOf('  function '+name+'(');
  assert.ok(i>=0);
  vm.runInContext(html.slice(i,name==='nf'?html.indexOf('\n',i):html.indexOf('\n  }',i)+4),ctx);
}
const plain=id=>nodes[id].innerHTML.replace(/<[^>]+>/g,'');
function check(n,level,width){
  ctx.renderTris(n);
  assert.deepEqual(Object.keys(nodes),['trisGauge']);
  const gauge=nodes.trisGauge.innerHTML;
  const labels = ctx.isNew ? ['102,600','115,100','127,600','140,100','152,600'] : ['106,000','116,000','126,000','136,000','146,000'];
  assert.equal(plain('trisGauge'),labels.map((label,i)=>label+'ระดับ '+(i+1)).join(''));
  assert.equal((gauge.match(/tris-mark done/g)||[]).length,level);
  assert.equal((gauge.match(/tris-mark/g)||[]).length,5);
  const fill=Number(gauge.match(/width:([\d.]+)%/)[1]);
  assert.ok(Math.abs(fill-width)<1e-7);
}
for(const [i,n] of [106000,116000,126000,136000,146000].entries()){
  const x=(i+1)*20;
  check(n-1,i,x-.002);
  check(n,i+1,x);
  check(n+1,i+1,Math.min(100,x+.002));
}
check(104913,0,17.826);
assert.doesNotMatch(plain('trisGauge'),/สเกล/);
check(111000,1,30);
check(0,0,0);
check(53000,0,10);
check(96000,0,0);
check(null,0,0);
ctx.isNew=true;
vm.runInContext(html.match(/var thresholds = .*?;/)[0],ctx);
for(const [i,n] of [102600,115100,127600,140100,152600].entries()){
  const x=(i+1)*20;
  check(n-1,i,x-20/(i?12500:102600));
  check(n,i+1,x);
  check(n+1,i+1,Math.min(100,x+20/12500));
}
check(null,0,0);
check(51300,0,10);
console.log('TRIS passed for 2569 and 2570');
