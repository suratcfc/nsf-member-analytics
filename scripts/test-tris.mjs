import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const nodes={};
const ctx=vm.createContext({document:{getElementById:id=>nodes[id]??={}}});
for(const name of ['nf','renderTris']){
  const i=html.indexOf('  function '+name+'(');
  assert.ok(i>=0);
  vm.runInContext(html.slice(i,name==='nf'?html.indexOf('\n',i):html.indexOf('\n  }',i)+4),ctx);
}
const plain=id=>nodes[id].innerHTML.replace(/<[^>]+>/g,'');
function check(n,level,width){
  ctx.renderTris(n);
  const gauge=nodes.trisGauge.innerHTML;
  assert.equal((gauge.match(/tris-mark done/g)||[]).length,level);
  assert.equal((gauge.match(/tris-mark/g)||[]).length,5);
  const fill=Number(gauge.match(/width:([\d.]+)%/)[1]);
  assert.ok(Math.abs(fill-width)<1e-7);
  if(level===5) assert.match(plain('trisStatus'),/ระดับสูงสุด/);
}
for(const [i,n] of [106000,116000,126000,136000,146000].entries()){
  const x=(i+1)*20;
  check(n-1,i,x-.002);
  assert.match(plain('trisStatus'),/อีก 1 คน/);
  check(n,i+1,x);
  check(n+1,i+1,Math.min(100,x+.002));
}
check(104913,0,17.826);
assert.equal(plain('trisTotal'),'สมาชิกใหม่ 104,913 คน');
assert.doesNotMatch(plain('trisGauge'),/สเกล/);
assert.match(nodes.trisStatus.innerHTML,/<strong>1,087<\/strong>/);
assert.equal(plain('trisStatus'),'กำลังเข้าสู่ระดับ 1 · อีก 1,087 คน');
check(111000,1,30);
check(0,0,0);
check(53000,0,10);
check(96000,0,0);
check(null,0,0);
assert.match(plain('trisStatus'),/รอข้อมูล/);
console.log('TRIS passed');
