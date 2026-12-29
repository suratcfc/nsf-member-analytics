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
function check(n,level){
  ctx.renderTris(n);
  const rows=nodes.trisRows.innerHTML;
  assert.equal((rows.match(/tris-row done/g)||[]).length,level);
  assert.equal((rows.match(/100%<\/small>/g)||[]).length,level);
  assert.equal((rows.match(/tris-row active/g)||[]).length,Number(level<5));
  assert.equal((rows.match(/<small>0%/g)||[]).length,Math.max(0,4-level));
  if(level===5) assert.match(nodes.trisStatus.textContent,/ระดับสูงสุด/);
  return rows;
}
for(const [i,n] of [106000,116000,126000,136000,146000].entries()){
  check(n-1,i);
  assert.match(nodes.trisStatus.textContent,/อีก 1 คน/);
  ctx.renderTris(n);
  assert.equal((nodes.trisRows.innerHTML.match(/tris-row done/g)||[]).length,i+1);
  assert.equal((nodes.trisRows.innerHTML.match(/<small>0%/g)||[]).length,4-i);
  check(n+1,i+1);
}
assert.match(check(104913,0),/98.97%/);
assert.equal(nodes.trisStatus.textContent,'กำลังเข้าสู่ระดับ 1 · อีก 1,087 คน');
assert.match(check(111000,1),/50.00%/);
ctx.renderTris(0);
assert.equal((nodes.trisRows.innerHTML.match(/<small>0%/g)||[]).length,5);
ctx.renderTris(null);
assert.match(nodes.trisStatus.textContent,/รอข้อมูล/);
console.log('TRIS passed');
